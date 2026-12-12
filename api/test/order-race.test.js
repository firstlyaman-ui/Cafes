const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");

// Two staff phones tapping the same order at once: only the first tap may change it.
describe("order status compare-and-set", () => {
  let store;
  let cafe;
  let order;
  let srv;

  before(async () => {
    srv = await startServer();
    const { getStore } = require("../src/store");
    store = await getStore();
    cafe = await store.getCafeBySlug("velvet-bean");
    const placed = await srv.call("POST", "/cafes/velvet-bean/orders", {
      body: { table: "3", items: [{ itemId: "vb-flat-white", qty: 1 }] },
      headers: { "X-Forwarded-For": "10.0.9.1" },
    });
    assert.equal(placed.status, 201, JSON.stringify(placed.data));
    order = placed.data;
  });

  after(async () => {
    await srv.close();
  });

  it("writes when the order is still in the expected status", async () => {
    const now = Date.now();
    const out = await store.setOrderStatus(order.id, cafe.id, { status: "preparing", prev_status: "new", status_at: now, updated_at: now }, "new");
    assert.ok(out);
    assert.equal(out.status, "preparing");
  });

  it("changes nothing when someone else moved it first", async () => {
    const now = Date.now();
    const out = await store.setOrderStatus(order.id, cafe.id, { status: "cancelled", prev_status: "new", status_at: now, updated_at: now }, "new");
    assert.equal(out, null);
    const row = await store.getOrder(order.id, cafe.id);
    assert.equal(row.status, "preparing");
  });
});
