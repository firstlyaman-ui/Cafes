const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");
const session = require("../src/session");

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv.close();
});

const SLUG = "velvet-bean";
const IP = (n) => ({ "X-Forwarded-For": `10.0.0.${n}` });

async function staffToken(ipN = 1) {
  const r = await srv.call("POST", `/cafes/${SLUG}/verify-staff`, { body: { pin: "1234" }, headers: IP(ipN) });
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  return r.data.token;
}
async function newOrder() {
  const r = await srv.call("POST", `/cafes/${SLUG}/orders`, {
    body: { table: "2", items: [{ itemId: "vb-flat-white", qty: 1 }] },
  });
  assert.equal(r.status, 201);
  return r.data;
}
const bearer = (t, ip = 1) => ({ Authorization: `Bearer ${t}`, ...IP(ip) });

describe("PIN rules", () => {
  it("rejects weak PINs", () => {
    assert.ok(session.weakPinReason("1234"));
    assert.ok(session.weakPinReason("4321"));
    assert.ok(session.weakPinReason("0000"));
    assert.ok(session.weakPinReason("12a4"));
    assert.equal(session.weakPinReason("4827"), null);
  });

  it("hashes PINs and still accepts the right one", () => {
    const h = session.hashPin("4827");
    assert.ok(h.startsWith("scrypt$"));
    assert.equal(session.verifyPin("4827", h), true);
    assert.equal(session.verifyPin("4828", h), false);
  });

  it("rejects a tampered or expired token", () => {
    const { token } = session.issueToken({ slug: "x", role: "staff", storedPin: "p", now: Date.now() });
    assert.ok(session.readToken(token));
    assert.equal(session.readToken(token.slice(0, -2) + "xx"), null);
    const old = session.issueToken({ slug: "x", role: "staff", storedPin: "p", now: Date.now() - 13 * 3600e3 });
    assert.equal(session.readToken(old.token), null);
  });
});

describe("sign-in", () => {
  it("gives a token that opens the staff board", async () => {
    const t = await staffToken(1);
    const r = await srv.call("GET", `/cafes/${SLUG}/orders`, { headers: bearer(t) });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.data));
  });

  it("does not let a staff token do owner things", async () => {
    const t = await staffToken(1);
    const r = await srv.call("GET", `/cafes/${SLUG}/credentials`, { headers: bearer(t) });
    assert.equal(r.status, 401);
  });

  it("lets the owner's token open the staff board", async () => {
    const r = await srv.call("POST", `/cafes/${SLUG}/verify-owner`, { body: { pin: "1234" }, headers: IP(2) });
    const o = await srv.call("GET", `/cafes/${SLUG}/orders`, { headers: bearer(r.data.token, 2) });
    assert.equal(o.status, 200);
  });

  it("locks a phone out after 5 wrong PINs, even with the right one", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await srv.call("POST", `/cafes/${SLUG}/verify-staff`, { body: { pin: "9999" }, headers: IP(50) });
      assert.equal(r.data.ok, false);
    }
    const locked = await srv.call("POST", `/cafes/${SLUG}/verify-staff`, { body: { pin: "1234" }, headers: IP(50) });
    assert.equal(locked.status, 429);
    assert.equal(locked.data.error.code, "PIN_LOCKED");
    // Another phone is not locked out.
    await staffToken(51);
  });

  it("stores PINs hashed after start-up", async () => {
    const { getStore } = require("../src/store");
    const store = await getStore();
    const cafe = await store.getCafeBySlug(SLUG);
    assert.ok(cafe.staff_pin.startsWith("scrypt$"));
    assert.ok(cafe.owner_pin.startsWith("scrypt$"));
  });
});

describe("order status", () => {
  it("lets a guest cancel only before paying", async () => {
    const t = await staffToken(3);
    const o = await newOrder();
    const paid = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { status: "preparing" }, headers: bearer(t, 3) });
    assert.equal(paid.status, 200);
    const g = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { status: "cancelled", confirm: o.confirmCode } });
    assert.equal(g.status, 403);

    const o2 = await newOrder();
    const g2 = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o2.id}`, { body: { status: "cancelled", confirm: o2.confirmCode } });
    assert.equal(g2.status, 200);
    assert.equal(g2.data.status, "cancelled");
    assert.equal(g2.data.cancelledBy, "guest");
  });

  it("moves orders forward only, with a one-minute undo", async () => {
    const t = await staffToken(4);
    const o = await newOrder();
    const a = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { status: "preparing" }, headers: bearer(t, 4) });
    assert.equal(a.data.status, "preparing");
    const back = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { status: "new" }, headers: bearer(t, 4) });
    assert.equal(back.status, 409);
    const undo = await srv.call("PATCH", `/cafes/${SLUG}/orders/${o.id}`, { body: { undo: true }, headers: bearer(t, 4) });
    assert.equal(undo.status, 200);
    assert.equal(undo.data.status, "new");
  });

  it("keeps a removed order on record as cancelled", async () => {
    const t = await staffToken(5);
    const o = await newOrder();
    const d = await srv.call("DELETE", `/cafes/${SLUG}/orders/${o.id}`, { headers: bearer(t, 5) });
    assert.equal(d.status, 200);
    const g = await srv.call("GET", `/cafes/${SLUG}/orders/${o.id}`, { headers: bearer(t, 5) });
    assert.equal(g.data.status, "cancelled");
    assert.equal(g.data.cancelReason, "Removed by staff");
  });

  it("stops guessing a guest's confirm code after 10 tries", async () => {
    const o = await newOrder();
    for (let i = 0; i < 10; i++) {
      await srv.call("GET", `/cafes/${SLUG}/orders/${o.id}?confirm=WRONG${i}`);
    }
    const r = await srv.call("GET", `/cafes/${SLUG}/orders/${o.id}?confirm=${o.confirmCode}`);
    assert.equal(r.status, 403);
  });

  it("only sends orders changed since the last check", async () => {
    const t = await staffToken(6);
    const first = await srv.call("GET", `/cafes/${SLUG}/orders`, { headers: bearer(t, 6) });
    const since = Date.now();
    await new Promise((r) => setTimeout(r, 5));
    const o = await newOrder();
    const later = await srv.call("GET", `/cafes/${SLUG}/orders?since=${since}`, { headers: bearer(t, 6) });
    assert.ok(first.data.length >= 1);
    assert.deepEqual(later.data.map((x) => x.id), [o.id]);
  });
});

describe("menu check", () => {
  it("answers 'unchanged' when the menu hasn't changed", async () => {
    const full = await srv.call("GET", `/cafes/${SLUG}`);
    const r = await srv.call("GET", `/cafes/${SLUG}?since=${full.data.cafe.updatedAt}`);
    assert.equal(r.data.unchanged, true);
  });
});

describe("changing the owner PIN", () => {
  it("ends old owner sessions and hands back a fresh one", async () => {
    const r = await srv.call("POST", `/cafes/${SLUG}/verify-owner`, { body: { pin: "1234" }, headers: IP(60) });
    const old = r.data.token;
    const weak = await srv.call("POST", `/cafes/${SLUG}/credentials`, { body: { ownerPin: "1111" }, headers: bearer(old, 60) });
    assert.equal(weak.status, 400);
    const ok = await srv.call("POST", `/cafes/${SLUG}/credentials`, { body: { ownerPin: "4827" }, headers: bearer(old, 60) });
    assert.equal(ok.status, 200);
    assert.ok(ok.data.token);
    const stale = await srv.call("GET", `/cafes/${SLUG}/credentials`, { headers: bearer(old, 60) });
    assert.equal(stale.status, 401);
    const fresh = await srv.call("GET", `/cafes/${SLUG}/credentials`, { headers: bearer(ok.data.token, 60) });
    assert.equal(fresh.status, 200);
  });
});

describe("staged legacy PIN authentication retirement", () => {
  it("requires full credentials in strict mode and retains valid scoped tokens", async () => {
    const old = process.env.ALLOW_LEGACY_PIN_AUTH;
    try {
      process.env.ALLOW_LEGACY_PIN_AUTH = "false";
      const denied = await srv.call("POST", `/cafes/${SLUG}/verify-staff`, {body:{pin:"1234"},headers:IP(221)});
      assert.equal(denied.status,401);
      assert.equal(denied.data.error.code,"SESSION_REQUIRED");
      const legacy = await srv.call("GET", `/cafes/${SLUG}/orders`, {headers:{"X-Staff-Pin":"1234",...IP(221)}});
      assert.equal(legacy.status,401);
      assert.equal(legacy.data.error.code,"SESSION_REQUIRED");
      const login = await srv.call("POST","/auth/login",{body:{role:"staff",userId:"cafe1",password:"pass",pin:"1234"},headers:IP(222)});
      assert.equal(login.status,200);
      assert.ok(login.data.token);
      const opened=await srv.call("GET",`/cafes/${SLUG}/orders`,{headers:bearer(login.data.token,222)});
      assert.equal(opened.status,200);
      const cross=await srv.call("GET","/cafes/spice-lane/orders",{headers:bearer(login.data.token,222)});
      assert.equal(cross.status,401);
    } finally {
      if (old === undefined) delete process.env.ALLOW_LEGACY_PIN_AUTH;
      else process.env.ALLOW_LEGACY_PIN_AUTH = old;
    }
  });
});
