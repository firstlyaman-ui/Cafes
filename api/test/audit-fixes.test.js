const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("path");
const { startServer } = require("./helpers/server");

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv.close();
});

const SLUG = "velvet-bean";
const orderBody = (extra = {}) => ({ table: "5", guestName: "Audit Guest", phone: "9999900000", items: [{ itemId: "vb-flat-white", qty: 1 }], ...extra });
const ordersUrl = "/cafes/" + SLUG + "/orders";

describe("audit fixes", () => {
  it("does not reveal an order on a no-op PATCH without sign-in", async () => {
    const o = await srv.call("POST", ordersUrl, { body: orderBody() });
    assert.equal(o.status, 201);
    const leak = await srv.call("PATCH", ordersUrl + "/" + o.data.id, { body: { status: o.data.status } });
    assert.equal(leak.status, 401);
    assert.equal(leak.data.guestName, undefined);
    assert.equal(leak.data.confirmCode, undefined);
    const guest = await srv.call("PATCH", ordersUrl + "/" + o.data.id, { body: { status: o.data.status, confirm: o.data.confirmCode } });
    assert.equal(guest.status, 200);
    assert.equal(guest.data.id, o.data.id);
  });

  it("gives new orders longer public ids", async () => {
    const o = await srv.call("POST", ordersUrl, { body: orderBody() });
    assert.match(o.data.id, /^[A-Z]{2}-[A-HJ-NP-Z2-9]{8}$/);
  });

  it("refuses a reused order key with a different order", async () => {
    const key = "audit-idem-key-0001";
    const a = await srv.call("POST", ordersUrl, { body: orderBody({ clientKey: key }) });
    assert.equal(a.status, 201);
    const same = await srv.call("POST", ordersUrl, { body: orderBody({ clientKey: key }) });
    assert.equal(same.status, 200);
    assert.equal(same.data.id, a.data.id);
    const diff = await srv.call("POST", ordersUrl, { body: orderBody({ clientKey: key, items: [{ itemId: "vb-flat-white", qty: 3 }] }) });
    assert.equal(diff.status, 409);
  });

  it("bounds order lines and quantities", async () => {
    const many = await srv.call("POST", ordersUrl, { body: orderBody({ items: Array.from({ length: 51 }, () => ({ itemId: "vb-flat-white", qty: 1 })) }) });
    assert.equal(many.status, 400);
    const qty = await srv.call("POST", ordersUrl, { body: orderBody({ items: [{ itemId: "vb-flat-white", qty: 500 }] }) });
    assert.equal(qty.status, 400);
  });

  it("requires SESSION_SECRET of 32+ bytes in production", () => {
    const script = "const s=require('./src/session'); try { s.issueToken({slug:'a',role:'staff',storedPin:'1',storedPassword:'x'}); console.log('ISSUED'); } catch (e) { console.log('ERR ' + e.code); }";
    const run = (env) => spawnSync(process.execPath, ["-e", script], { cwd: path.join(__dirname, ".."), env: { ...process.env, NODE_ENV: "production", VERCEL: "", DATABASE_URL: "postgres://u:p@localhost/db", ...env }, encoding: "utf8" }).stdout.trim();
    assert.equal(run({ SESSION_SECRET: "" }), "ERR SESSION_SECRET_REQUIRED");
    assert.equal(run({ SESSION_SECRET: "short-secret" }), "ERR SESSION_SECRET_REQUIRED");
    assert.equal(run({ SESSION_SECRET: "x".repeat(32) }), "ISSUED");
  });

  it("changes the session version when the password changes", () => {
    const s = require("../src/session");
    assert.notEqual(s.credentialVersion("pin", "old"), s.credentialVersion("pin", "new"));
    assert.equal(s.credentialVersion("pin", "old"), s.credentialVersion("pin", "old"));
  });
});
