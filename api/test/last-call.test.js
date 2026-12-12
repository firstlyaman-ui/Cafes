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
const IP = (n) => ({ "X-Forwarded-For": `10.0.9.${n}` });

async function ownerToken() {
  const r = await srv.call("POST", `/cafes/${SLUG}/verify-owner`, { body: { pin: "1234" }, headers: IP(1) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
}
const order = (n) =>
  srv.call("POST", `/cafes/${SLUG}/orders`, { body: { table: "3", items: [{ itemId: "vb-flat-white", qty: 1 }] }, headers: IP(n) });

describe("last call", () => {
  it("blocks orders just after it ends, and reopens the next day", async () => {
    const t = await ownerToken();
    const auth = { Authorization: `Bearer ${t}`, ...IP(1) };

    const recent = await srv.call("PATCH", `/cafes/${SLUG}`, {
      body: { lastCallEnabled: true, lastCallEndsAt: Date.now() - 60_000 },
      headers: auth,
    });
    assert.equal(recent.status, 200, JSON.stringify(recent.data));
    const blocked = await order(20);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code || blocked.data.error?.code, "LAST_CALL_ENDED");

    const old = await srv.call("PATCH", `/cafes/${SLUG}`, {
      body: { lastCallEnabled: true, lastCallEndsAt: Date.now() - 11 * 60 * 60 * 1000 },
      headers: auth,
    });
    assert.equal(old.status, 200, JSON.stringify(old.data));
    const ok = await order(21);
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
  });
});
