const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");

const SLUG = "velvet-bean";
let srv;
let staffH;
let ownerH;

before(async () => {
  srv = await startServer();
  const s = await srv.call("POST", `/cafes/${SLUG}/verify-staff`, { body: { pin: "1234" }, headers: { "X-Forwarded-For": "10.7.0.1" } });
  staffH = { "X-Forwarded-For": "10.7.0.1", Authorization: `Bearer ${s.data.token}` };
  const o = await srv.call("POST", `/cafes/${SLUG}/verify-owner`, { body: { pin: "1234" }, headers: { "X-Forwarded-For": "10.7.0.2" } });
  ownerH = { "X-Forwarded-For": "10.7.0.2", Authorization: `Bearer ${o.data.token}` };
  // This suite deliberately uses distinct tables 21–28. Configure its fictional cafe accordingly.
  assert.equal((await srv.call("PATCH", `/cafes/${SLUG}`, {body: {tableCount: 30}, headers: ownerH})).status, 200);
});
after(async () => srv && srv.close());

let ip = 10;
async function order(table, extra = {}) {
  const r = await srv.call("POST", `/cafes/${SLUG}/orders`, {
    body: { table, items: [{ itemId: "vb-flat-white", qty: 1 }], ...extra },
    headers: { "X-Forwarded-For": `10.7.1.${ip++}` },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}
const move = (id, status) => srv.call("PATCH", `/cafes/${SLUG}/orders/${id}`, { body: { status }, headers: staffH });

test("dine-in orders at one table share one open bill; takeaway pays on its own", async () => {
  const a = await order("21");
  const b = await order("21", { guestName: "Second phone" });
  const c = await order("22");
  const t = await order("21", { diningOption: "takeaway" });
  assert.ok(a.tabId && a.tabCode);
  assert.equal(b.tabId, a.tabId);
  assert.equal(b.tabCode, a.tabCode);
  assert.notEqual(c.tabId, a.tabId);
  assert.equal(t.tabId, "");
});

test("starting an order on a bill takes no payment, and it can't be marked paid alone", async () => {
  const a = await order("23");
  const p = await move(a.id, "preparing");
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(p.data.paidAt, 0);
  assert.equal(p.data.invoiceNo, "");
  const r = await move(a.id, "ready");
  assert.equal(r.status, 200);
  const paid = await move(a.id, "paid");
  assert.equal(paid.status, 409);
  assert.equal(paid.data.error?.code ?? paid.data.code, "TAB_ORDER");
});

test("guests see the bill with its code, without phone numbers; staff see all open bills", async () => {
  const a = await order("24", { phone: "+91 98765 22222" });
  await order("24");
  const g = await srv.call("GET", `/cafes/${SLUG}/tabs/${a.tabId}?code=${a.tabCode}`, { headers: { "X-Forwarded-For": "10.7.2.1" } });
  assert.equal(g.status, 200, JSON.stringify(g.data));
  assert.equal(g.data.orders.length, 2);
  assert.equal(g.data.code, undefined);
  assert.ok(g.data.orders.every((o) => o.phone === "" && o.confirmCode === ""));
  assert.equal(g.data.total, Math.round(a.total * 2 * 100) / 100);

  const bad = await srv.call("GET", `/cafes/${SLUG}/tabs/${a.tabId}?code=WRONG1`, { headers: { "X-Forwarded-For": "10.7.2.2" } });
  assert.equal(bad.status, 401);

  const list = await srv.call("GET", `/cafes/${SLUG}/tabs`, { headers: staffH });
  assert.equal(list.status, 200);
  assert.ok(list.data.some((t) => t.id === a.tabId && t.orders.length === 2 && t.code === a.tabCode));
  const noStaff = await srv.call("GET", `/cafes/${SLUG}/tabs`, { headers: { "X-Forwarded-For": "10.7.2.3" } });
  assert.equal(noStaff.status, 401);
});

test("closing a bill waits for every order to be served, then pays them all at once", async () => {
  const a = await order("25");
  const b = await order("25");
  const early = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/close`, { body: { paymentMethod: "upi" }, headers: staffH });
  assert.equal(early.status, 409);
  assert.equal(early.data.error?.code ?? early.data.code, "TAB_NOT_READY");

  await move(a.id, "ready");
  // A guest's order that staff cancel drops off the bill.
  const cx = await srv.call("PATCH", `/cafes/${SLUG}/orders/${b.id}`, { body: { status: "cancelled", reason: "Out of milk" }, headers: staffH });
  assert.equal(cx.status, 200);

  const closed = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/close`, { body: { paymentMethod: "upi" }, headers: staffH });
  assert.equal(closed.status, 200, JSON.stringify(closed.data));
  assert.equal(closed.data.status, "closed");
  assert.equal(closed.data.paymentMethod, "upi");
  assert.match(closed.data.invoiceNo, /^VB\/\d\d-\d\d\/\d{5}$/);
  assert.equal(closed.data.total, a.total);
  const paidA = closed.data.orders.find((o) => o.id === a.id);
  assert.equal(paidA.status, "paid");
  assert.ok(paidA.paidAt > 0);
  assert.equal(paidA.paymentMethod, "upi");

  const twice = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/close`, { body: {}, headers: staffH });
  assert.equal(twice.status, 409);

  // The next guest at that table starts a fresh bill.
  const next = await order("25");
  assert.notEqual(next.tabId, a.tabId);
});

test("staff can undo a close within a minute, unless the table already started a new bill", async () => {
  const a = await order("26");
  await move(a.id, "ready");
  const closed = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/close`, { body: { paymentMethod: "cash" }, headers: staffH });
  assert.equal(closed.status, 200);
  const re = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/reopen`, { body: {}, headers: staffH });
  assert.equal(re.status, 200, JSON.stringify(re.data));
  assert.equal(re.data.status, "open");
  const back = re.data.orders.find((o) => o.id === a.id);
  assert.equal(back.status, "ready");
  assert.equal(back.paidAt, 0);

  await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/close`, { body: { paymentMethod: "cash" }, headers: staffH });
  await order("26");
  const clash = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/reopen`, { body: {}, headers: staffH });
  assert.equal(clash.status, 409);
});

test("stamps count once the table's bill is paid, not before", async () => {
  const set = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { stampsGoal: 1 }, headers: ownerH });
  assert.equal(set.status, 200);
  const phone = "+91 98765 33333";
  const a = await order("27", { phone });
  await move(a.id, "ready");
  const early = await srv.call("POST", `/cafes/${SLUG}/orders`, {
    body: { table: "27", phone, useReward: true, items: [{ itemId: "vb-flat-white", qty: 1 }] },
    headers: { "X-Forwarded-For": "10.7.3.1" },
  });
  assert.equal(early.status, 400);
  const closed = await srv.call("POST", `/cafes/${SLUG}/tabs/${a.tabId}/close`, { body: {}, headers: staffH });
  assert.equal(closed.status, 200);
  const free = await order("27", { phone, useReward: true });
  assert.ok(free.discount > 0);
  await srv.call("PATCH", `/cafes/${SLUG}`, { body: { stampsGoal: 0 }, headers: ownerH });
});

test("an owner can switch back to paying first", async () => {
  const off = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { payAtEnd: false }, headers: ownerH });
  assert.equal(off.status, 200);
  assert.equal(off.data.payAtEnd ?? off.data.cafe?.payAtEnd, false);
  const a = await order("28");
  assert.equal(a.tabId, "");
  const p = await move(a.id, "preparing");
  assert.ok(p.data.paidAt > 0);
  await srv.call("PATCH", `/cafes/${SLUG}`, { body: { payAtEnd: true }, headers: ownerH });
});
