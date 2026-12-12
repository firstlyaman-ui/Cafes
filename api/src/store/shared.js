/**
 * Store methods that read the same on SQLite and Postgres. Each store passes a
 * small driver: all(sql, args) → rows, run(sql, args) → number of rows changed.
 * SQL uses "?" placeholders; the Postgres driver turns them into $1, $2…
 */

/** Cafe settings added after the first release, saved one column at a time. */
const CAFE_EXTRA_COLS = ["accept_orders", "upi_id", "gstin", "fssai", "review_url", "logo_url"];

const CALL_KINDS = ["waiter", "bill"];

function addSharedMethods(store, db) {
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

module.exports = { addSharedMethods, CAFE_EXTRA_COLS, CALL_KINDS };
