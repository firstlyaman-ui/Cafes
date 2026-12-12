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
    const set = await srv.call("PATCH", "/cafes/velvet-bean", { body: { stampsGoal: 2, payAtEnd: false }, headers: h });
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

test("happy hour: owner sets it, coffee gets cheaper, tea doesn't, a smaller code loses", async () => {
  const h = await ownerHeaders(srv, "10.9.6.20");
  const set = await srv.call("PATCH", "/cafes/velvet-bean", {
    body: { happyHour: { percent: 20, from: "00:00", to: "23:59", days: "0123456", categoryId: "vb-coffee" } },
    headers: h,
  });
  assert.strictEqual(set.status, 200, JSON.stringify(set.data));
  const hh = set.data.happyHour ?? set.data.cafe?.happyHour;
  assert.strictEqual(hh.percent, 20);
  assert.strictEqual(hh.categoryId, "vb-coffee");

  const g = { "X-Forwarded-For": "10.9.6.21" };
  const coffee = await srv.call("POST", "/cafes/velvet-bean/orders", {
    body: { table: "07", items: [{ itemId: "vb-flat-white", qty: 1 }] },
    headers: g,
  });
  assert.strictEqual(coffee.status, 201, JSON.stringify(coffee.data));
  assert.strictEqual(coffee.data.promoCode, "HAPPY HOUR");
  assert.ok(Math.abs(coffee.data.discount - coffee.data.subtotal * 0.2) < 0.011);

  const tea = await srv.call("POST", "/cafes/velvet-bean/orders", {
    body: { table: "07", items: [{ itemId: "vb-matcha", qty: 1 }] },
    headers: g,
  });
  assert.strictEqual(tea.status, 201, JSON.stringify(tea.data));
  assert.strictEqual(tea.data.discount || 0, 0);

  await srv.call("POST", "/cafes/velvet-bean/promos", { body: { code: "small5", kind: "percent", value: 5 }, headers: h });
  const withCode = await srv.call("POST", "/cafes/velvet-bean/orders", {
    body: { table: "07", items: [{ itemId: "vb-flat-white", qty: 1 }], promoCode: "small5" },
    headers: g,
  });
  assert.strictEqual(withCode.status, 201);
  assert.strictEqual(withCode.data.promoCode, "HAPPY HOUR", "the bigger saving wins");

  const off = await srv.call("PATCH", "/cafes/velvet-bean", {
    body: { happyHour: { percent: 0, from: "16:00", to: "18:00", days: "12345" } },
    headers: h,
  });
  assert.strictEqual(off.status, 200);
});

test("combo: owner lists what it includes, other cafes' items are dropped", async () => {
  const h = await ownerHeaders(srv, "10.9.6.30");
  const made = await srv.call("POST", "/cafes/velvet-bean/items", {
    body: { categoryId: "vb-coffee", name: "Coffee and croissant", price: 300, includes: ["vb-flat-white", "vb-croissant", "nope-123", "vb-flat-white"] },
    headers: h,
  });
  assert.strictEqual(made.status, 201, JSON.stringify(made.data));
  assert.deepStrictEqual(made.data.includes, ["vb-flat-white", "vb-croissant"]);

  const cleared = await srv.call("PATCH", `/cafes/velvet-bean/items/${made.data.id}`, { body: { includes: [] }, headers: h });
  assert.strictEqual(cleared.status, 200);
  assert.deepStrictEqual(cleared.data.includes, []);
});

test("happy hour clock: India time, windows past midnight, chosen days only", () => {
  const { happyHourOn } = require("../src/offers");
  // 2026-12-14 is a Monday. 17:00 IST = 11:30 UTC.
  const monFivePm = Date.UTC(2026, 11, 14, 11, 30);
  const cafe = { hh_percent: 10, hh_from: "16:00", hh_to: "18:00", hh_days: "12345" };
  assert.strictEqual(happyHourOn(cafe, monFivePm), true);
  assert.strictEqual(happyHourOn({ ...cafe, hh_days: "06" }, monFivePm), false);
  assert.strictEqual(happyHourOn({ ...cafe, hh_percent: 0 }, monFivePm), false);
  // 00:30 IST Tuesday belongs to Monday's 22:00 to 01:00 window.
  const tueHalfPastMidnight = Date.UTC(2026, 11, 14, 19, 0);
  const late = { hh_percent: 10, hh_from: "22:00", hh_to: "01:00", hh_days: "1" };
  assert.strictEqual(happyHourOn(late, tueHalfPastMidnight), true);
  assert.strictEqual(happyHourOn({ ...late, hh_days: "2" }, tueHalfPastMidnight), false);
});
