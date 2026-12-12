"use strict";

/**
 * Owner reports: daily and range sales summary, and the orders CSV export.
 * Moved out of index.js; behaviour unchanged.
 */
function register(app, store, d) {
  const { buildReport, localDayStart, ordersCsv, requireOwner, wrap } = d;

  /**
   * Owner reports for a date range. Query: from, to (ms, to is exclusive) and
   * tz (minutes ahead of UTC, default 330 for India). With no range, today.
   */
  function reportRange(q) {
    const tz = Number.isFinite(Number(q.tz)) ? Math.max(-720, Math.min(840, Math.round(Number(q.tz)))) : 330;
    const now = Date.now();
    let from = Number(q.from) || 0;
    let to = Number(q.to) || 0;
    if (!from) from = localDayStart(now, tz);
    if (!to || to <= from) to = from + 24 * 60 * 60 * 1000;
    // Keep one report to a year at most.
    to = Math.min(to, from + 366 * 24 * 60 * 60 * 1000);
    return { from, to, tz };
  }

  app.get(
    "/cafes/:slug/reports",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const { from, to, tz } = reportRange(req.query || {});
      const week = 7 * 24 * 60 * 60 * 1000;
      const [orders, prevOrders, items, menu, categories, earlier] = await Promise.all([
        store.listOrders(cafe.id, { from, to, all: true }),
        store.listOrders(cafe.id, { from: from - week, to: to - week, all: true }),
        store.listOrderItems(cafe.id, { from, to }),
        store.listItems(cafe.id),
        store.listCategories(cafe.id),
        store.listOrders(cafe.id, { to: from, all: true }),
      ]);
      const earlierPhones = new Set(
        earlier.map((o) => String(o.phone || "").replace(/\D/g, "")).filter((p) => p.length >= 8)
      );
      res.set("Cache-Control", "no-store");
      res.json(
        buildReport({ cafe, from, to, tzOffsetMin: tz, orders, prevOrders, items, menu, categories, earlierPhones })
      );
    })
  );

  app.get(
    "/cafes/:slug/reports/orders.csv",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const { from, to, tz } = reportRange(req.query || {});
      const [orders, items] = await Promise.all([
        store.listOrders(cafe.id, { from, to, all: true }),
        store.listOrderItems(cafe.id, { from, to }),
      ]);
      const day = new Date(from + tz * 60 * 1000).toISOString().slice(0, 10);
      res.set("Cache-Control", "no-store");
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="${cafe.slug}-orders-${day}.csv"`);
      res.send(ordersCsv(orders, items, tz));
    })
  );
}

module.exports = { register };
