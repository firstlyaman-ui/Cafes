const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");
const { buildReport, ordersCsv } = require("../src/reports");
const { runMigrations } = require("../src/migrations");

let srv;
let owner;
let staff;
before(async () => {
  srv = await startServer();
  const o = await srv.call("POST", `/cafes/${SLUG}/verify-owner`, { body: { pin: "1234" }, headers: IP(80) });
  owner = o.data.token;
  const s = await srv.call("POST", `/cafes/${SLUG}/verify-staff`, { body: { pin: "1234" }, headers: IP(81) });
  staff = s.data.token;
  // These tests cover paying first; table bills (pay at the end) are tested in tabs.test.js.
  const set = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { payAtEnd: false }, headers: asOwner() });
  assert.equal(set.status, 200);
});
after(async () => {
  await srv.close();
});

const SLUG = "velvet-bean";
const IP = (n) => ({ "X-Forwarded-For": `10.0.1.${n}` });
const asOwner = () => ({ Authorization: `Bearer ${owner}`, ...IP(80) });
const asStaff = () => ({ Authorization: `Bearer ${staff}`, ...IP(81) });

async function order(extra = {}) {
  const r = await srv.call("POST", `/cafes/${SLUG}/orders`, {
    body: { table: "4", items: [{ itemId: "vb-flat-white", qty: 2 }], ...extra },
  });
  assert.equal(r.status, 201);
  return r.data;
}

describe("payment details on orders", () => {
  it("records when and how an order was paid, and undo clears it", async () => {
    const o = await order();
    const p = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, {
      body: { status: "preparing", paymentMethod: "upi" },
      headers: asStaff(),
    });
    assert.equal(p.status, 200);
    assert.equal(p.data.paymentMethod, "upi");
    assert.ok(p.data.paidAt > 0);
    const u = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { undo: true }, headers: asStaff() });
    assert.equal(u.data.status, "new");
    assert.ok(!u.data.paidAt);
    assert.ok(!u.data.paymentMethod);
  });

  it("refuses an unknown payment method", async () => {
    const o = await order();
    const p = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, {
      body: { status: "preparing", paymentMethod: "gold" },
      headers: asStaff(),
    });
    assert.equal(p.status, 400);
  });
});

describe("item costs", () => {
  it("keeps what an item costs away from guests", async () => {
    const set = await srv.call("PATCH", `/cafes/${SLUG}/items/vb-flat-white`, { body: { cost: 60 }, headers: asOwner() });
    assert.equal(set.status, 200);
    assert.equal(set.data.cost, 60);
    const guest = await srv.call("GET", `/cafes/${SLUG}`);
    const fw = guest.data.items.find((i) => i.id === "vb-flat-white");
    assert.equal(fw.cost, undefined);
    const costs = await srv.call("GET", `/cafes/${SLUG}/item-costs`, { headers: asOwner() });
    assert.equal(costs.data["vb-flat-white"], 60);
    const noStaff = await srv.call("GET", `/cafes/${SLUG}/item-costs`, { headers: asStaff() });
    assert.notEqual(noStaff.status, 200);
  });
});

describe("owner reports", () => {
  it("adds up today's paid orders and splits cash and UPI", async () => {
    const before = await srv.call("GET", `/cafes/${SLUG}/reports`, { headers: asOwner() });
    assert.equal(before.status, 200);
    const a = await order({ phone: "9876543210", guestName: "Riya" });
    const b = await order();
    const c = await order();
    await srv.call("PATCH", `/cafes/${SLUG}/orders/${a.id}`, { body: { status: "preparing", paymentMethod: "upi" }, headers: asStaff() });
    await srv.call("PATCH", `/cafes/${SLUG}/orders/${b.id}`, { body: { status: "preparing" }, headers: asStaff() });
    await srv.call("PATCH", `/cafes/${SLUG}/orders/${c.id}`, { body: { status: "cancelled", cancelReason: "Guest left" }, headers: asStaff() });
    const r = await srv.call("GET", `/cafes/${SLUG}/reports`, { headers: asOwner() });
    assert.equal(r.status, 200);
    const t = r.data.today;
    assert.equal(t.orders - before.data.today.orders, 2);
    assert.ok(Math.abs(t.upi - before.data.today.upi - a.total) < 0.01);
    assert.ok(Math.abs(t.cash - before.data.today.cash - b.total) < 0.01);
    assert.ok(t.cancelledOrders > before.data.today.cancelledOrders);
    const fw = r.data.items.find((i) => i.itemId === "vb-flat-white");
    assert.ok(fw && fw.qty >= 4);
    assert.equal(r.data.byDay.length, 1);
    assert.equal(r.data.heatmap.length, 7);
    assert.ok(r.data.guests.withPhone >= 1);
  });

  it("is for the owner only", async () => {
    const s = await srv.call("GET", `/cafes/${SLUG}/reports`, { headers: asStaff() });
    assert.notEqual(s.status, 200);
    const g = await srv.call("GET", `/cafes/${SLUG}/reports`);
    assert.notEqual(g.status, 200);
  });

  it("exports the day's orders as a spreadsheet file", async () => {
    const res = await fetch(`${srv.base}/cafes/${SLUG}/reports/orders.csv`, { headers: asOwner() });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/csv/);
    const text = await res.text();
    assert.match(text, /Order,Date,Time,Table/);
    assert.match(text, /Flat White/i);
  });
});

describe("report maths", () => {
  const cafe = { tax_rate: 0.05, tax_name: "GST", currency: "INR" };
  const from = Date.UTC(2026, 11, 10, 18, 30); // Dec 11, 00:00 in India
  const to = from + 24 * 3600e3;
  const row = (id, total, extra = {}) => ({
    id,
    created_at: from + 3600e3,
    status: "paid",
    paid_at: from + 3600e3,
    total,
    tax: total / 21,
    total_minor: Math.round(total * 100),
    tax_minor: Math.round((total / 21) * 100),
    payment_method: "cash",
    table_no: "1",
    ...extra,
  });

  it("splits GST into equal CGST and SGST", () => {
    const rep = buildReport({ cafe, from, to, orders: [row("A", 210)] });
    assert.equal(rep.close.cgst + rep.close.sgst, rep.close.taxCollected);
    assert.equal(rep.close.cgst, 5);
    assert.equal(rep.close.taxRate, 5);
  });

  it("compares with the same day last week", () => {
    const rep = buildReport({
      cafe,
      from,
      to,
      orders: [row("A", 200), row("B", 100)],
      prevOrders: [row("C", 150, { created_at: from - 6 * 24 * 3600e3 })],
    });
    assert.equal(rep.today.sales, 300);
    assert.equal(rep.today.vsLastWeek.sales, 100);
  });

  it("sorts items into the menu matrix when costs are known", () => {
    const items = [
      { order_id: "A", item_id: "x", name: "X", qty: 10, line_total_minor: 20000, unit_cost_minor: 500 },
      { order_id: "A", item_id: "y", name: "Y", qty: 1, line_total_minor: 2000, unit_cost_minor: 1900 },
      { order_id: "A", item_id: "z", name: "Z", qty: 1, line_total_minor: 3000, unit_cost_minor: null },
    ];
    const rep = buildReport({ cafe, from, to, orders: [row("A", 250)], items });
    const byId = Object.fromEntries(rep.items.map((i) => [i.itemId, i.matrix]));
    assert.equal(byId.x, "star");
    assert.equal(byId.y, "dog");
    assert.equal(byId.z, null);
  });

  it("stops a spreadsheet from running a guest's text as a formula", () => {
    const csv = ordersCsv([row("A", 100, { cancel_reason: "=HYPERLINK(1)" })], []);
    assert.match(csv, /'=HYPERLINK/);
  });
});

describe("migrations", () => {
  it("runs each change once", async () => {
    const ran = [];
    const rows = [];
    const driver = {
      dialect: "sqlite",
      exec: async (sql) => ran.push(sql),
      all: async () => rows,
      run: async (_sql, args) => rows.push({ version: args[0] }),
    };
    await runMigrations(driver);
    const first = ran.length;
    await runMigrations(driver);
    assert.ok(first > 0);
    assert.equal(ran.length, first + 1); // only the CREATE TABLE IF NOT EXISTS for the log
  });
});

describe("guest extras", () => {
  it("saves the cafe's UPI ID and refuses one that isn't", async () => {
    const bad = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { upiId: "not a upi" }, headers: asOwner() });
    assert.equal(bad.status, 400);
    const ok = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { upiId: "velvetbean@okhdfcbank" }, headers: asOwner() });
    assert.equal(ok.status, 200);
    const g = await srv.call("GET", `/cafes/${SLUG}`);
    assert.equal(g.data.cafe.upiId, "velvetbean@okhdfcbank");
  });

  it("lists bestsellers with the menu", async () => {
    const g = await srv.call("GET", `/cafes/${SLUG}`);
    assert.ok(Array.isArray(g.data.bestsellers));
  });
});
