"use strict";

/**
 * Table calls: guests call a waiter or ask for the bill; staff see and clear them.
 * Moved out of index.js; behaviour unchanged.
 */
function register(app, store, d) {
  const { CALL_KINDS, rateLimitOrders, requireStaff, sendError, wrap } = d;

  function mapCall(row) {
    if (!row) return null;
    return {
      id: Number(row.id),
      table: String(row.table_no || ""),
      kind: row.kind === "bill" ? "bill" : "waiter",
      createdAt: Number(row.created_at) || 0,
      doneAt: Number(row.done_at) || 0,
    };
  }

  /** A guest at a table asks for a waiter or the bill. Repeats while one is open return that one. */
  app.post(
    "/cafes/:slug/calls",
    (req, res, next) => rateLimitOrders(req, res, next),
    wrap(async (req, res) => {
      const cafe = await store.getCafeBySlug(req.params.slug);
      if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
      const kind = String(req.body?.kind || "");
      if (!CALL_KINDS.includes(kind)) return sendError(res, 400, "VALIDATION_ERROR", "kind must be waiter or bill");
      const raw = String(req.body?.table ?? "");
      const n = Number(raw);
      const tables = Math.max(1, Number(cafe.table_count) || 8);
      if (!/^\d{1,3}$/.test(raw) || !Number.isInteger(n) || n < 1 || n > tables) {
        return sendError(res, 400, "VALIDATION_ERROR", "Choose your table number");
      }
      const tableNo = String(n).padStart(2, "0");
      const { call, created } = await store.openServiceCall(cafe.id, tableNo, kind, Date.now());
      res.status(created ? 201 : 200).json({ ...mapCall(call), again: !created });
    })
  );

  /** Staff: open calls from tables, oldest first. */
  app.get(
    "/cafes/:slug/calls",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      res.set("Cache-Control", "no-store");
      res.json((await store.listServiceCalls(cafe.id, { openOnly: true })).map(mapCall));
    })
  );

  /** Staff: mark a call handled. */
  app.patch(
    "/cafes/:slug/calls/:id",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      const row = await store.getServiceCall(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "CALL_NOT_FOUND", "Call not found");
      if (Number(row.done_at)) return res.json(mapCall(row));
      res.json(mapCall(await store.closeServiceCall(row.id, cafe.id, "staff", Date.now())));
    })
  );
}

module.exports = { register };
