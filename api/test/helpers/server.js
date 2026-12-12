// Starts the real API on a throwaway SQLite database for integration tests.
const fs = require("fs");
const os = require("os");
const path = require("path");

let started = null;

async function startServer() {
  if (started) return started;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cafeqr-test-"));
  process.env.CAFEQR_DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  process.env.NODE_ENV = "test";
  const { createApp } = require("../../src/index");
  const app = await createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(method, url, { body, headers } = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { "Content-Type": "application/json", ...(headers || {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  started = {
    base,
    call,
    close: () => new Promise((r) => server.close(() => r())),
  };
  return started;
}

module.exports = { startServer };
