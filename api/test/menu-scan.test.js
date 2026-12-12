const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scanMenuImage, normalizeScannedItems, validateScanInput } = require("../src/menuScan");

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function fakeFetch(payload, status = 200) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    };
  };
  fn.calls = calls;
  return fn;
}

describe("menu scan: input checks", () => {
  it("accepts a data URL and keeps its mime type", () => {
    const r = validateScanInput({ imageBase64: `data:image/png;base64,${PNG_1PX}` });
    assert.equal(r.ok, true);
    assert.equal(r.mimeType, "image/png");
    assert.equal(r.imageBase64, PNG_1PX);
  });

  it("rejects non-image types and junk", () => {
    assert.equal(validateScanInput({ imageBase64: PNG_1PX, mimeType: "application/pdf" }).ok, false);
    assert.equal(validateScanInput({ imageBase64: "<script>", mimeType: "image/png" }).ok, false);
    assert.equal(validateScanInput({}).ok, false);
  });

  it("rejects photos that are too large", () => {
    const r = validateScanInput({ imageBase64: "A".repeat(4_000_001), mimeType: "image/jpeg" });
    assert.equal(r.ok, false);
    assert.equal(r.code, "IMAGE_TOO_LARGE");
  });
});

describe("menu scan: cleaning model output", () => {
  it("parses fenced JSON, fixes prices, drops blanks and duplicates", () => {
    const text =
      '```json\n[{"category":"Coffee","name":"Cappuccino","price":"Rs 120/-"},' +
      '{"category":"coffee","name":"cappuccino","price":130},' +
      '{"category":"","name":"Samosa","description":"  crisp  ","price":30},' +
      '{"category":"Tea","name":"  ","price":10}]\n```';
    const items = normalizeScannedItems(text);
    assert.deepEqual(items, [
      { category: "Coffee", name: "Cappuccino", description: "", price: 120 },
      { category: "Menu", name: "Samosa", description: "crisp", price: 30 },
    ]);
  });

  it("returns an empty list for unreadable output", () => {
    assert.deepEqual(normalizeScannedItems("not json"), []);
    assert.deepEqual(normalizeScannedItems(null), []);
  });
});

describe("menu scan: calling Gemini", () => {
  it("is switched off without GEMINI_API_KEY", async () => {
    const r = await scanMenuImage({ imageBase64: PNG_1PX, mimeType: "image/png" }, { env: {}, fetchImpl: fakeFetch({}) });
    assert.equal(r.ok, false);
    assert.equal(r.status, 503);
    assert.equal(r.code, "AI_NOT_CONFIGURED");
  });

  it("sends the key in a header, not the URL, and returns items", async () => {
    const f = fakeFetch({
      candidates: [{ content: { parts: [{ text: '[{"category":"Chai","name":"Masala chai","price":25}]' }] } }],
    });
    const r = await scanMenuImage(
      { imageBase64: PNG_1PX, mimeType: "image/png" },
      { env: { GEMINI_API_KEY: "k-test", GEMINI_MODEL: "m1" }, fetchImpl: f }
    );
    assert.equal(r.ok, true);
    assert.equal(r.model, "m1");
    assert.deepEqual(r.items, [{ category: "Chai", name: "Masala chai", description: "", price: 25 }]);
    assert.equal(f.calls.length, 1);
    assert.ok(!f.calls[0].url.includes("k-test"));
    assert.equal(f.calls[0].init.headers["x-goog-api-key"], "k-test");
  });

  it("stops after a bad key instead of trying every model", async () => {
    const f = fakeFetch({ error: { message: "API key not valid" } }, 403);
    const r = await scanMenuImage(
      { imageBase64: PNG_1PX, mimeType: "image/png" },
      { env: { GEMINI_API_KEY: "bad", GEMINI_MODEL: "m1,m2" }, fetchImpl: f }
    );
    assert.equal(r.ok, false);
    assert.equal(r.code, "SCAN_FAILED");
    assert.equal(f.calls.length, 1);
  });
});
