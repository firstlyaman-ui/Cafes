/**
 * Store methods that read the same on SQLite and Postgres. Each store passes a
 * small driver: all(sql, args) → rows, run(sql, args) → number of rows changed.
 * SQL uses "?" placeholders; the Postgres driver turns them into $1, $2…
 */

/** Cafe settings added after the first release, saved one column at a time. */
const CAFE_EXTRA_COLS = ["accept_orders", "upi_id", "gstin", "fssai", "review_url", "logo_url", "stamps_goal", "reward_max", "hh_percent", "hh_from", "hh_to", "hh_days", "hh_category", "pay_at_end"];

const CALL_KINDS = ["waiter", "bill"];

/** Indian financial year (April to March) for a time, as "26-27". */
function financialYear(now) {
  const d = new Date(now + 330 * 60 * 1000); // IST
  const y = d.getUTCFullYear() % 100;
  const start = d.getUTCMonth() >= 3 ? y : (y + 99) % 100;
  const two = (n) => String(n).padStart(2, "0");
  return `${two(start)}-${two((start + 1) % 100)}`;
}

/** Short bill prefix from the cafe's web name: "velvet-bean" gives "VB". */
function billPrefix(slug) {
  const p = String(slug || "")
    .split(/[^a-z0-9]+/i)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 4);
  return p || "INV";
}

function addSharedMethods(store, db) {
  /** Plain query helpers for modules like offers.js that keep their own SQL. */
  store.offersDb = db;
  /** Saves the guest's own tick for WhatsApp offers. Off unless they ticked it. */
  store.setWhatsappOptIn = async (orderId, cafeId, on) => {
    await db.run("UPDATE orders SET whatsapp_opt_in = ? WHERE id = ? AND cafe_id = ?", [on ? 1 : 0, orderId, cafeId]);
  };

  /**
   * Give a paid order its GST bill number, the next in this cafe's financial year,
   * e.g. VB/26-27/00042 (16 characters at most, as GST rules ask). Keeps an existing number.
   */
  /** The next GST bill number for this cafe and financial year. */
  store.nextInvoiceNo = async (cafeId, slug, now) => {
    const fy = financialYear(now);
    const rows = await db.all(
      `INSERT INTO invoice_counters (cafe_id, fy, last) VALUES (?, ?, 1)
        ON CONFLICT (cafe_id, fy) DO UPDATE SET last = invoice_counters.last + 1
        RETURNING last`,
      [cafeId, fy]
    );
    const n = Number(rows[0] && rows[0].last) || 1;
    return `${billPrefix(slug)}/${fy}/${String(n).padStart(5, "0")}`.slice(0, 16);
  };

  store.assignInvoiceNo = async (orderId, cafeId, slug, now) => {
    const have = await db.all("SELECT invoice_no FROM orders WHERE id = ? AND cafe_id = ?", [orderId, cafeId]);
    if (!have[0]) return null;
    if (have[0].invoice_no) return have[0].invoice_no;
    const fy = financialYear(now);
    const rows = await db.all(
      `INSERT INTO invoice_counters (cafe_id, fy, last) VALUES (?, ?, 1)
        ON CONFLICT (cafe_id, fy) DO UPDATE SET last = invoice_counters.last + 1
        RETURNING last`,
      [cafeId, fy]
    );
    const n = Number(rows[0] && rows[0].last) || 1;
    const no = `${billPrefix(slug)}/${fy}/${String(n).padStart(5, "0")}`.slice(0, 16);
    await db.run(
      "UPDATE orders SET invoice_no = ? WHERE id = ? AND cafe_id = ? AND (invoice_no IS NULL OR invoice_no = '')",
      [no, orderId, cafeId]
    );
    const after = await db.all("SELECT invoice_no FROM orders WHERE id = ? AND cafe_id = ?", [orderId, cafeId]);
    return (after[0] && after[0].invoice_no) || no;
  };

  store.setCafeExtras = async (cafeId, fields) => {
    const cols = CAFE_EXTRA_COLS.filter((c) => Object.prototype.hasOwnProperty.call(fields, c));
    if (!cols.length) return;
    await db.run(
      `UPDATE cafes SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`,
      [...cols.map((c) => (fields[c] === undefined ? null : fields[c])), Date.now(), cafeId]
    );
  };

  /** Staff accept a new order. Returns null if it was already accepted or moved on. */
  store.acceptOrder = async (id, cafeId, by, now) => {
    const changed = await db.run(
      `UPDATE orders SET accepted_at = ?, accepted_by = ?, updated_at = ?
        WHERE id = ? AND cafe_id = ? AND status = 'new' AND (accepted_at IS NULL OR accepted_at = 0)`,
      [now, by || "staff", now, id, cafeId]
    );
    if (!changed) return null;
    return store.getOrder(id, cafeId);
  };

  /** Hindi name and description for an item or category. Empty string clears it. */
  store.setHindi = async (table, id, cafeId, fields) => {
    const cols = (table === "items" ? ["name_hi", "description_hi"] : ["name_hi"]).filter((c) =>
      Object.prototype.hasOwnProperty.call(fields, c)
    );
    if (!cols.length) return;
    await db.run(
      `UPDATE ${table === "items" ? "items" : "categories"} SET ${cols.map((c) => `${c} = ?`).join(", ")}
        WHERE id = ? AND cafe_id = ?`,
      [...cols.map((c) => (fields[c] ? String(fields[c]) : null)), id, cafeId]
    );
  };

  /** Items a combo is made of (list of item ids). Empty list makes it a plain item. */
  store.setItemIncludes = async (id, cafeId, ids) => {
    await db.run("UPDATE items SET includes = ? WHERE id = ? AND cafe_id = ?", [
      ids && ids.length ? JSON.stringify(ids.map(String)) : null,
      id,
      cafeId,
    ]);
  };

  /** A table asks for a waiter or the bill. One open call per table and kind. */
  store.openServiceCall = async (cafeId, tableNo, kind, now) => {
    const open = await db.all(
      "SELECT * FROM service_calls WHERE cafe_id = ? AND table_no = ? AND kind = ? AND done_at IS NULL LIMIT 1",
      [cafeId, tableNo, kind]
    );
    if (open[0]) return { call: open[0], created: false };
    await db.run("INSERT INTO service_calls (cafe_id, table_no, kind, created_at) VALUES (?, ?, ?, ?)", [
      cafeId,
      tableNo,
      kind,
      now,
    ]);
    const rows = await db.all(
      "SELECT * FROM service_calls WHERE cafe_id = ? AND table_no = ? AND kind = ? AND done_at IS NULL ORDER BY id DESC LIMIT 1",
      [cafeId, tableNo, kind]
    );
    return { call: rows[0], created: true };
  };

  store.listServiceCalls = async (cafeId, { openOnly = true, since = 0 } = {}) => {
    if (openOnly) {
      return db.all("SELECT * FROM service_calls WHERE cafe_id = ? AND done_at IS NULL ORDER BY created_at ASC", [
        cafeId,
      ]);
    }
    return db.all(
      "SELECT * FROM service_calls WHERE cafe_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 200",
      [cafeId, since]
    );
  };

  store.getServiceCall = async (id, cafeId) => {
    const rows = await db.all("SELECT * FROM service_calls WHERE id = ? AND cafe_id = ?", [Number(id) || 0, cafeId]);
    return rows[0] || null;
  };

  store.closeServiceCall = async (id, cafeId, by, now) => {
    await db.run("UPDATE service_calls SET done_at = ?, done_by = ? WHERE id = ? AND cafe_id = ? AND done_at IS NULL", [
      now,
      by || "staff",
      Number(id) || 0,
      cafeId,
    ]);
    return store.getServiceCall(id, cafeId);
  };

  return store;
}

module.exports = { financialYear, billPrefix, addSharedMethods, CAFE_EXTRA_COLS, CALL_KINDS };
