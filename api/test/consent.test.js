const { test } = require("node:test");
const assert = require("node:assert");
const { startServer } = require("./helpers/server");

test("WhatsApp offers are saved only when the guest ticks the box and gives a number", async () => {
  const srv = await startServer();
  try {
    const h = { "X-Forwarded-For": "10.9.5.1" };
    const line = [{ itemId: "vb-flat-white", qty: 1 }];
    const ticked = await srv.call("POST", "/cafes/velvet-bean/orders", {
      body: { table: "04", phone: "98765 43210", whatsappOptIn: true, items: line },
      headers: h,
    });
    assert.strictEqual(ticked.status, 201);
    assert.strictEqual(ticked.data.whatsappOptIn, true);

    const unticked = await srv.call("POST", "/cafes/velvet-bean/orders", {
      body: { table: "04", phone: "98765 43210", items: line },
      headers: h,
    });
    assert.strictEqual(unticked.data.whatsappOptIn, false);

    const noPhone = await srv.call("POST", "/cafes/velvet-bean/orders", {
      body: { table: "04", whatsappOptIn: true, items: line },
      headers: h,
    });
    assert.strictEqual(noPhone.data.whatsappOptIn, false);
  } finally {
    await srv.close();
  }
});
