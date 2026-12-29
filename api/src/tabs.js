"use strict";

/**
 * Pay at the end: every dine-in order joins its table's one open bill (a "tab").
 * Guests keep ordering on it from any phone, staff close it once, when the table
 * pays, and only then do its orders count as paid.
 */
const crypto = require("crypto");

const UNDO_MS = 60 * 1000;
// No 0/O, 1/I/L: easy to read out loud.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function newCode(len = 6) {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  return s;
}

/** True when this cafe takes payment at the end of a dine-in visit. On unless the owner turned it off. */
function payAtEndOn(cafe) {
  const v = cafe && cafe.pay_at_end;
  return v === undefined || v === null ? true : !!Number(v);
}

function isUniqueClash(e) {
  const msg = String((e && e.message) || "");
  return (e && e.code === "23505") || /UNIQUE constraint failed|duplicate key/i.test(msg);
}

async function getTab(store, id, cafeId) {
  const rows = await store.offersDb.all("SELECT * FROM tabs WHERE id = ? AND cafe_id = ?", [id, cafeId]);
  return rows[0] || null;
}

async function openTabFor(store, cafeId, tableNo) {
  const rows = await store.offersDb.all(
    "SELECT * FROM tabs WHERE cafe_id = ? AND table_no = ? AND status = 'open' LIMIT 1",
    [cafeId, tableNo]
  );
  return rows[0] || null;
}

/** The table's open bill, opening one if there is none. Safe when two phones order at once. */
async function getOrOpenTab(store, cafeId, tableNo, now) {
  for (let i = 0; i < 3; i++) {
    const open = await openTabFor(store, cafeId, tableNo);
    if (open) return open;
    const id = `TB-${newCode(8)}`;
    try {
      await store.offersDb.run(
        "INSERT INTO tabs (id, cafe_id, table_no, code, status, opened_at) VALUES (?, ?, ?, ?, 'open', ?)",
        [id, cafeId, tableNo, newCode(6), now]
      );
      return getTab(store, id, cafeId);
    } catch (e) {
      // Another phone opened it a moment earlier: use theirs.
      if (!isUniqueClash(e)) throw e;
    }
  }
  return openTabFor(store, cafeId, tableNo);
}

/**
 * Put a new dine-in order on its table's open bill. If staff closed that bill in the
 * same moment, the order moves to a fresh bill so it is never left on a paid one.
 */
async function attachToTab(store, cafe, orderId, tableNo, now) {
  for (let i = 0; i < 3; i++) {
    const tab = await getOrOpenTab(store, cafe.id, tableNo, now);
    if (!tab) break;
    await store.offersDb.run("UPDATE orders SET tab_id = ?, tab_code = ? WHERE id = ? AND cafe_id = ?", [
      tab.id,
      tab.code,
      orderId,
      cafe.id,
    ]);
    const still = await getTab(store, tab.id, cafe.id);
    if (still && still.status === "open") return still;
  }
  return null;
}

async function tabOrders(store, tabId, cafeId) {
  return store.offersDb.all("SELECT * FROM orders WHERE tab_id = ? AND cafe_id = ? ORDER BY created_at ASC", [
    tabId,
    cafeId,
  ]);
}

const round2 = (n) => Math.round(n * 100) / 100;

/** A bill with its orders and totals. Guests see no phone numbers or other guests' PINs. */
function mapTab(tab, rows, mapOrder, { forGuest = false } = {}) {
  const orders = rows.map(mapOrder).map((o) =>
    forGuest
      ? {
          id: o.id, table: o.table, status: o.status,
          guestName: "Guest", // compatibility for old guest UIs; never the actual name
          phone: "", confirmCode: "", whatsappOptIn: false, tabCode: "",
          items: o.items.map((line) => ({ name: line.name, qty: line.qty, unitPrice: line.unitPrice })),
          subtotal: o.subtotal, discount: o.discount, tax: o.tax, total: o.total,
        }
      : o
  );
  const live = orders.filter((o) => o.status !== "cancelled");
  const sum = (k) => round2(live.reduce((n, o) => n + (Number(o[k]) || 0), 0));
  const notServed = live.filter((o) => o.status === "new" || o.status === "preparing").length;
  return {
    id: tab.id,
    table: String(tab.table_no),
    code: forGuest ? undefined : tab.code,
    status: tab.status,
    openedAt: Number(tab.opened_at) || 0,
    closedAt: Number(tab.closed_at) || 0,
    paymentMethod: tab.payment_method || "",
    invoiceNo: tab.invoice_no || "",
    canUndoUntil: tab.status === "closed" && Number(tab.closed_at) ? Number(tab.closed_at) + UNDO_MS : 0,
    orders,
    subtotal: sum("subtotal"),
    discount: sum("discount"),
    tax: sum("tax"),
    total: sum("total"),
    notServed,
  };
}

function register(app, store, d) {
  const { wrap, sendError, requireStaff, checkRole, mapOrder, safeEqualStr, rateLimitBill, session } = d;

  // Staff: every open table bill, plus ones closed in the last minute (so a slip can be undone).
  app.get(
    "/cafes/:slug/tabs",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      const tabs = await store.offersDb.all(
        `SELECT * FROM tabs WHERE cafe_id = ? AND (status = 'open' OR (status = 'closed' AND closed_at > ?))
          ORDER BY opened_at ASC`,
        [cafe.id, Date.now() - UNDO_MS]
      );
      const out = [];
      for (const t of tabs) out.push(mapTab(t, await tabOrders(store, t.id, cafe.id), mapOrder));
      res.json(out);
    })
  );

  // One bill: staff, or a guest at the table with the bill's code.
  app.get(
    "/cafes/:slug/tabs/:id",
    (req, res, next) => rateLimitBill(req, res, next),
    wrap(async (req, res) => {
      const cafe = await store.getCafeBySlug(req.params.slug);
      if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
      const tab = await getTab(store, req.params.id, cafe.id);
      if (!tab) return sendError(res, 404, "TAB_NOT_FOUND", "Bill not found");
      let forGuest = true;
      if (session.bearerToken(req) || req.header("X-Staff-Pin")) {
        const staff = await checkRole(store, req, cafe, "staff");
        if (!staff.ok) return sendError(res, staff.status, staff.code, staff.message);
        forGuest = false;
      } else {
        const code = String(req.query.code || "").trim().toUpperCase();
        if (!code || !safeEqualStr(code, String(tab.code).toUpperCase())) {
          return sendError(res, 401, "TAB_CODE_REQUIRED", "Open the bill from the link a guest at your table shared.");
        }
      }
      res.json(mapTab(tab, await tabOrders(store, tab.id, cafe.id), mapOrder, { forGuest }));
    })
  );

  // Staff: the table has paid. Every served order on the bill becomes paid at once.
  app.post(
    "/cafes/:slug/tabs/:id/close",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      const tab = await getTab(store, req.params.id, cafe.id);
      if (!tab) return sendError(res, 404, "TAB_NOT_FOUND", "Bill not found");
      if (tab.status !== "open") return sendError(res, 409, "TAB_CLOSED", "This bill is already closed");
      const method = ["cash", "upi", "card"].includes(req.body && req.body.paymentMethod) ? req.body.paymentMethod : "cash";
      const rows = await tabOrders(store, tab.id, cafe.id);
      const live = rows.filter((r) => r.status !== "cancelled");
      if (!live.length) return sendError(res, 409, "TAB_EMPTY", "This bill has no orders to pay for");
      const waiting = live.filter((r) => r.status === "new" || r.status === "preparing").length;
      if (waiting) {
        return sendError(
          res,
          409,
          "TAB_NOT_READY",
          `${waiting} order${waiting === 1 ? " isn't" : "s aren't"} served yet. Mark ${waiting === 1 ? "it" : "them"} ready or cancel ${waiting === 1 ? "it" : "them"} first.`
        );
      }
      const now = Date.now();
      // Only the first of two taps closes it.
      const changed = await store.offersDb.run(
        "UPDATE tabs SET status = 'closed', closed_at = ?, payment_method = ?, closed_by = ? WHERE id = ? AND cafe_id = ? AND status = 'open'",
        [now, method, "staff", tab.id, cafe.id]
      );
      if (!changed) return sendError(res, 409, "ORDER_CHANGED", "Someone just updated this bill. Refresh to see where it is.");
      await store.offersDb.run(
        `UPDATE orders SET prev_status = status, status = 'paid', status_at = ?, paid_at = ?, payment_method = ?,
            paid_by = 'staff', closed_at = ?, updated_at = ?
          WHERE tab_id = ? AND cafe_id = ? AND status = 'ready'`,
        [now, now, method, now, now, tab.id, cafe.id]
      );
      if (!tab.invoice_no) {
        const no = await store.nextInvoiceNo(cafe.id, cafe.slug, now);
        await store.offersDb.run("UPDATE tabs SET invoice_no = ? WHERE id = ? AND cafe_id = ?", [no, tab.id, cafe.id]);
      }
      await store.touchCafe(cafe.id).catch(() => {});
      const after = await getTab(store, tab.id, cafe.id);
      res.json(mapTab(after, await tabOrders(store, tab.id, cafe.id), mapOrder));
    })
  );

  // Staff: undo a close within a minute, if the table hasn't started a new bill since.
  app.post(
    "/cafes/:slug/tabs/:id/reopen",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      const tab = await getTab(store, req.params.id, cafe.id);
      if (!tab) return sendError(res, 404, "TAB_NOT_FOUND", "Bill not found");
      if (tab.status !== "closed") return sendError(res, 409, "TAB_OPEN", "This bill is still open");
      const closedAt = Number(tab.closed_at) || 0;
      if (Date.now() - closedAt > UNDO_MS) {
        return sendError(res, 409, "UNDO_EXPIRED", "Too late to undo. Ask the owner to fix it.");
      }
      let changed = 0;
      try {
        changed = await store.offersDb.run(
          "UPDATE tabs SET status = 'open', closed_at = NULL, payment_method = NULL, closed_by = NULL WHERE id = ? AND cafe_id = ? AND status = 'closed'",
          [tab.id, cafe.id]
        );
      } catch (e) {
        if (!isUniqueClash(e)) throw e;
        return sendError(res, 409, "TAB_NEWER", "This table has already started a new bill.");
      }
      if (!changed) return sendError(res, 409, "ORDER_CHANGED", "Someone just updated this bill. Refresh to see where it is.");
      const now = Date.now();
      await store.offersDb.run(
        `UPDATE orders SET status = prev_status, prev_status = '', status_at = ?, paid_at = NULL, payment_method = '',
            paid_by = '', closed_at = NULL, updated_at = ?
          WHERE tab_id = ? AND cafe_id = ? AND status = 'paid' AND closed_at = ?`,
        [now, now, tab.id, cafe.id, closedAt]
      );
      await store.touchCafe(cafe.id).catch(() => {});
      const after = await getTab(store, tab.id, cafe.id);
      res.json(mapTab(after, await tabOrders(store, tab.id, cafe.id), mapOrder));
    })
  );
}

module.exports = { register, payAtEndOn, attachToTab, mapTab, UNDO_MS };
