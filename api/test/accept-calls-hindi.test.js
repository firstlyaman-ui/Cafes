const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv.close();
});

const SLUG = "velvet-bean";
const IP = (n) => ({ "X-Forwarded-For": `10.0.7.${n}` });
const bearer = (t, ip = 1) => ({ Authorization: `Bearer ${t}`, ...IP(ip) });

async function token(role, ipN) {
  const r = await srv.call("POST", `/cafes/${SLUG}/verify-${role}`, { body: { pin: "1234" }, headers: IP(ipN) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
}
async function newOrder(ipN = 30) {
  const r = await srv.call("POST", `/cafes/${SLUG}/orders`, {
    body: { table: "5", items: [{ itemId: "vb-flat-white", qty: 1 }] },
    headers: IP(ipN),
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

describe("staff accept step", () => {
  it("new orders wait for staff to accept them", async () => {
    const o = await newOrder();
    assert.equal(o.acceptedAt, 0);
  });

  it("only staff can accept, and accepting twice is harmless", async () => {
    const o = await newOrder();
    const guest = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { accept: true }, headers: IP(31) });
    assert.equal(guest.status, 401);
    const t = await token("staff", 1);
    const a = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { accept: true }, headers: bearer(t, 1) });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.ok(a.data.acceptedAt > 0);
    assert.equal(a.data.status, "new");
    const again = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { accept: true }, headers: bearer(t, 1) });
    assert.equal(again.status, 200);
    assert.equal(again.data.acceptedAt, a.data.acceptedAt);
  });

  it("taking payment on an unaccepted order also accepts it", async () => {
    const o = await newOrder();
    const t = await token("staff", 2);
    const r = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, {
      body: { status: "preparing", paymentMethod: "upi" },
      headers: bearer(t, 2),
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.ok(r.data.acceptedAt > 0);
  });

  it("rejecting is a cancel with a reason, kept on record", async () => {
    const o = await newOrder();
    const t = await token("staff", 3);
    const r = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, {
      body: { status: "cancelled", reason: "No one at this table" },
      headers: bearer(t, 3),
    });
    assert.equal(r.status, 200);
    assert.equal(r.data.cancelReason, "No one at this table");
  });

  it("a cafe can turn the accept step off", async () => {
    const owner = await token("owner", 4);
    const p = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { acceptOrders: false }, headers: bearer(owner, 4) });
    assert.equal(p.status, 200, JSON.stringify(p.data));
    const o = await newOrder(32);
    assert.ok(o.acceptedAt > 0);
    await srv.call("PATCH", `/cafes/${SLUG}`, { body: { acceptOrders: true }, headers: bearer(owner, 4) });
  });
});

describe("call waiter and ask for the bill", () => {
  it("a table can call, repeats return the same open call", async () => {
    const a = await srv.call("POST", `/cafes/${SLUG}/calls`, { body: { table: "4", kind: "bill" }, headers: IP(40) });
    assert.equal(a.status, 201, JSON.stringify(a.data));
    assert.equal(a.data.table, "04");
    const b = await srv.call("POST", `/cafes/${SLUG}/calls`, { body: { table: "04", kind: "bill" }, headers: IP(40) });
    assert.equal(b.status, 200);
    assert.equal(b.data.id, a.data.id);
  });

  it("rejects a bad kind or table", async () => {
    const k = await srv.call("POST", `/cafes/${SLUG}/calls`, { body: { table: "4", kind: "pizza" }, headers: IP(41) });
    assert.equal(k.status, 400);
    const t = await srv.call("POST", `/cafes/${SLUG}/calls`, { body: { table: "0", kind: "waiter" }, headers: IP(41) });
    assert.equal(t.status, 400);
  });

  it("staff see open calls and can close them; guests can't list them", async () => {
    await srv.call("POST", `/cafes/${SLUG}/calls`, { body: { table: "7", kind: "waiter" }, headers: IP(42) });
    const guest = await srv.call("GET", `/cafes/${SLUG}/calls`, { headers: IP(42) });
    assert.equal(guest.status, 401);
    const t = await token("staff", 5);
    const list = await srv.call("GET", `/cafes/${SLUG}/calls`, { headers: bearer(t, 5) });
    assert.equal(list.status, 200);
    const call = list.data.find((c) => c.table === "07" && c.kind === "waiter");
    assert.ok(call);
    const done = await srv.call("PATCH", `/cafes/${SLUG}/calls/${call.id}`, { body: { done: true }, headers: bearer(t, 5) });
    assert.equal(done.status, 200);
    assert.ok(done.data.doneAt > 0);
    const after = await srv.call("GET", `/cafes/${SLUG}/calls`, { headers: bearer(t, 5) });
    assert.ok(!after.data.find((c) => c.id === call.id));
  });
});

describe("Hindi menu text", () => {
  it("owner can save Hindi names, and guests get them in the menu", async () => {
    const owner = await token("owner", 6);
    const r = await srv.call("PATCH", `/cafes/${SLUG}/items/vb-flat-white`, {
      body: { nameHi: "फ्लैट व्हाइट", descriptionHi: "दूध वाली कॉफ़ी" },
      headers: bearer(owner, 6),
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.nameHi, "फ्लैट व्हाइट");
    const menu = await srv.call("GET", `/cafes/${SLUG}`, { headers: IP(43) });
    const item = (menu.data.items || []).find((i) => i.id === "vb-flat-white");
    assert.equal(item.nameHi, "फ्लैट व्हाइट");
    assert.equal(item.descriptionHi, "दूध वाली कॉफ़ी");
  });

  it("rejects a GSTIN that isn't 15 characters", async () => {
    const owner = await token("owner", 7);
    const bad = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { gstin: "12345" }, headers: bearer(owner, 7) });
    assert.equal(bad.status, 400);
    const ok = await srv.call("PATCH", `/cafes/${SLUG}`, { body: { gstin: "09aaach7409r1zz" }, headers: bearer(owner, 7) });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal(ok.data.gstin || ok.data.cafe?.gstin, "09AAACH7409R1ZZ");
  });
});
