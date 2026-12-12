const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");
const { financialYear, billPrefix } = require("../src/store/shared");

let srv;
after(async () => srv && srv.close());

test("financial year runs April to March in India", () => {
  assert.equal(financialYear(Date.UTC(2026, 2, 31, 12)), "25-26");
  assert.equal(financialYear(Date.UTC(2026, 3, 1, 12)), "26-27");
  // 31 March 19:00 UTC is already 1 April in India.
  assert.equal(financialYear(Date.UTC(2026, 2, 31, 19)), "26-27");
  assert.equal(financialYear(Date.UTC(2099, 11, 1)), "99-00");
});

test("bill prefix comes from the cafe's web name", () => {
  assert.equal(billPrefix("velvet-bean"), "VB");
  assert.equal(billPrefix(""), "INV");
});

test("paid orders get bill numbers in order, and keep them", async () => {
  srv = await startServer();
  const ip = { "X-Forwarded-For": "10.9.8.7" };
  const staff = await srv.call("POST", "/cafes/velvet-bean/verify-staff", { body: { pin: "1234" }, headers: ip });
  const auth = { ...ip, Authorization: `Bearer ${staff.data.token}` };
  const place = async (n) => {
    const r = await srv.call("POST", "/cafes/velvet-bean/orders", {
      // Takeaway pays first, so each order gets its own bill number.
      body: { table: "03", diningOption: "takeaway", items: [{ itemId: "vb-flat-white", qty: 1 }] },
      headers: { "X-Forwarded-For": `10.9.9.${n}` },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  };
  const patch = (id, body) => srv.call("PATCH", `/cafes/velvet-bean/orders/${id}`, { body, headers: auth });
  const a = await place(1);
  const b = await place(2);
  assert.equal(a.invoiceNo, "");
  const pa = await patch(a.id, { status: "preparing", paymentMethod: "cash" });
  assert.equal(pa.status, 200, JSON.stringify(pa.data));
  assert.match(pa.data.invoiceNo, /^VB\/\d{2}-\d{2}\/\d{5}$/);
  const pb = await patch(b.id, { status: "ready", paymentMethod: "upi" });
  assert.equal(Number(pb.data.invoiceNo.slice(-5)), Number(pa.data.invoiceNo.slice(-5)) + 1);
  const ra = await patch(a.id, { status: "ready" });
  assert.equal(ra.data.invoiceNo, pa.data.invoiceNo);
  assert.ok(pa.data.invoiceNo.length <= 16);
});
