const { test, before, after } = require("node:test");
const assert = require("node:assert");
const { startServer } = require("./helpers/server");

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv.close();
});

async function ownerHeaders(_srv, ip) {
  const r = await srv.call("POST", "/cafes/velvet-bean/verify-owner", { body: { pin: "1234" }, headers: { "X-Forwarded-For": ip } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  return { "X-Forwarded-For": ip, Authorization: `Bearer ${r.data.token}` };
}

test("promo code: owner makes it, guest checks it, order gets the discount before tax", async () => {
  {
    const h = await ownerHeaders(srv, "10.9.6.1");
    const made = await srv.call("POST", "/cafes/velvet-bean/promos", {
      body: { code: "insta10", kind: "percent", value: 10, maxUses: 1 },
      headers: h,
    });
    assert.strictEqual(made.status, 201, JSON.stringify(made.data));
    assert.strictEqual(made.data.code, "INSTA10");

    const g = { "X-Forwarded-For": "10.9.6.2" };
    const check = await srv.call("POST", "/cafes/velvet-bean/promos/check", { body: { code: "Insta10", subtotal: 100 }, headers: g });
    assert.strictEqual(check.status, 200);
    assert.strictEqual(check.data.discount, 10);

    const line = [{ itemId: "vb-flat-white", qty: 2 }];
    const plain = await srv.call("POST", "/cafes/velvet-bean/orders", { body: { table: "04", items: line }, headers: g });
    const withCode = await srv.call("POST", "/cafes/velvet-bean/orders", {
      body: { table: "04", items: line, promoCode: "insta10" },
      headers: g,
    });
    assert.strictEqual(withCode.status, 201, JSON.stringify(withCode.data));
    assert.strictEqual(withCode.data.subtotal, plain.data.subtotal);
    assert.ok(Math.abs(withCode.data.discount - plain.data.subtotal * 0.1) < 0.011);
    assert.ok(withCode.data.tax < plain.data.tax, "tax is on the discounted amount");
    assert.ok(withCode.data.total < plain.data.total);
    assert.strictEqual(withCode.data.promoCode, "INSTA10");

    const again = await srv.call("POST", "/cafes/velvet-bean/orders", {
      body: { table: "04", items: line, promoCode: "insta10" },
      headers: g,
    });
    assert.strictEqual(again.status, 400);
    assert.match(again.data.error?.message || JSON.stringify(again.data), /used up/);

    const list = await srv.call("GET", "/cafes/velvet-bean/promos", { headers: h });
    assert.strictEqual(list.data[0].uses, 1);

    const bad = await srv.call("POST", "/cafes/velvet-bean/promos/check", { body: { code: "NOPE", subtotal: 100 }, headers: g });
    assert.strictEqual(bad.status, 400);
  }
});

test("stamp card: paid orders earn stamps and the reward gives the cheapest item free once", async () => {
  {
    const h = await ownerHeaders(srv, "10.9.6.3");
    const set = await srv.call("PATCH", "/cafes/velvet-bean", { body: { stampsGoal: 2 }, headers: h });
    assert.strictEqual(set.status, 200, JSON.stringify(set.data));
    assert.strictEqual(set.data.stampsGoal ?? set.data.cafe?.stampsGoal, 2);

    const g = { "X-Forwarded-For": "10.9.6.4" };
    const phone = "+91 98765 11111";
    const line = [{ itemId: "vb-flat-white", qty: 1 }];

    const early = await srv.call("POST", "/cafes/velvet-bean/orders", { body: { table: "04", items: line, phone, useReward: true }, headers: g });
    assert.strictEqual(early.status, 400);

    for (let i = 0; i < 2; i++) {
      const o = await srv.call("POST", "/cafes/velvet-bean/orders", { body: { table: "04", items: line, phone }, headers: g });
      assert.strictEqual(o.status, 201);
      await srv.call("PATCH", `/cafes/velvet-bean/orders/${o.data.id}`, { body: { accept: true }, headers: h });
      const paid = await srv.call("PATCH", `/cafes/velvet-bean/orders/${o.data.id}`, { body: { status: "preparing", paymentMethod: "cash" }, headers: h });
      assert.strictEqual(paid.status, 200, JSON.stringify(paid.data));
    }

    const st = await srv.call("GET", `/cafes/velvet-bean/stamps?phone=${encodeURIComponent("9876511111")}`, { headers: g });
    assert.deepStrictEqual([st.data.stamps, st.data.goal, st.data.rewardReady], [2, 2, true]);

    const free = await srv.call("POST", "/cafes/velvet-bean/orders", { body: { table: "04", items: line, phone, useReward: true }, headers: g });
    assert.strictEqual(free.status, 201, JSON.stringify(free.data));
    assert.strictEqual(free.data.rewardUsed, true);
    assert.strictEqual(free.data.total, 0);

    const twice = await srv.call("POST", "/cafes/velvet-bean/orders", { body: { table: "04", items: line, phone, useReward: true }, headers: g });
    assert.strictEqual(twice.status, 400, "the same reward can't be used again");
  }
});
