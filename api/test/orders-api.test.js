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
function orderBody(extra = {}) {
  return {
    table: "3",
    guestName: "Test",
    items: [{ itemId: "vb-flat-white", qty: 1 }],
    ...extra,
  };
}

describe("placing orders", () => {
  it("returns the same order when a retry sends the same key", async () => {
    const key = "retry-key-0001";
    const a = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody({ clientKey: key }) });
    assert.equal(a.status, 201);
    const b = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody({ clientKey: key }) });
    assert.equal(b.status, 200);
    assert.equal(b.data.id, a.data.id);
  });

  it("makes a new order for a new key", async () => {
    const a = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody({ clientKey: "key-aaaaaaaa" }) });
    const b = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody({ clientKey: "key-bbbbbbbb" }) });
    assert.notEqual(a.data.id, b.data.id);
  });

  it("ignores an order number chosen by the phone", async () => {
    const a = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody({ id: "HACK-1" }) });
    assert.equal(a.status, 201);
    assert.notEqual(a.data.id, "HACK-1");
  });

  it("gives a 6-character confirm code", async () => {
    const a = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody() });
    assert.match(a.data.confirmCode, /^[A-HJ-NP-Z2-9]{6}$/);
  });

  it("does not charge an extra shot nobody picked", async () => {
    const a = await srv.call("POST", `/cafes/${SLUG}/orders`, { body: orderBody() });
    assert.equal(a.data.items[0].extraShot, undefined);
  });
});
