/**
 * AI menu photo scanner (merged from the CafeQR AI Studio app, "cafe-").
 *
 * The owner uploads a photo of a paper menu; Gemini reads it and returns
 * draft items. Nothing is saved here: the owner app shows the drafts and
 * only the items the owner ticks are created through the normal item API.
 *
 * Uses the Gemini REST API with plain fetch, so no extra npm package.
 * Env: GEMINI_API_KEY (required), GEMINI_MODEL (optional, comma-separated
 * list tried in order).
 */

const DEFAULT_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
/** ~4 MB of base64 ≈ 3 MB image; Vercel functions cap request bodies at 4.5 MB. */
const MAX_BASE64_CHARS = 4_000_000;
const MAX_ITEMS = 120;

const PROMPT = `Extract every food and drink item from this photo of a cafe or restaurant menu.
Group each item under the heading it appears under on the menu (for example "Coffee", "Tea", "Snacks", "Desserts").
If there is no heading, pick a short sensible category name.
For each item return:
- category: string
- name: string (as written, keep Hindi or other scripts as they are)
- description: string (short; empty if none is printed)
- price: number (digits only, e.g. "Rs 120/-" -> 120, "$4.50" -> 4.5; 0 if no price is shown)
Return only JSON.`;

const RESPONSE_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      category: { type: "STRING" },
      name: { type: "STRING" },
      description: { type: "STRING" },
      price: { type: "NUMBER" },
    },
    required: ["category", "name", "price"],
  },
};

function modelList(env = process.env) {
  const raw = String(env.GEMINI_MODEL || "").trim();
  const fromEnv = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : DEFAULT_MODELS;
}

/** Validate the request body. Returns { ok, imageBase64, mimeType } or { ok:false, code, message }. */
function validateScanInput(body) {
  const b = body || {};
  let data = typeof b.imageBase64 === "string" ? b.imageBase64.trim() : "";
  let mime = typeof b.mimeType === "string" ? b.mimeType.trim().toLowerCase() : "";
  // Accept a full data URL too.
  const m = /^data:([^;]+);base64,(.*)$/s.exec(data);
  if (m) {
    mime = mime || m[1].toLowerCase();
    data = m[2];
  }
  if (!data) return { ok: false, code: "VALIDATION_ERROR", message: "imageBase64 is required" };
  if (!ALLOWED_MIME.has(mime)) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Use a JPG, PNG or WEBP photo" };
  }
  if (data.length > MAX_BASE64_CHARS) {
    return { ok: false, code: "IMAGE_TOO_LARGE", message: "Photo is too large — try a smaller one" };
  }
  if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) {
    return { ok: false, code: "VALIDATION_ERROR", message: "imageBase64 is not valid base64" };
  }
  return { ok: true, imageBase64: data.replace(/\s+/g, ""), mimeType: mime };
}

function stripFence(text) {
  let t = String(text || "").trim();
  t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return t;
}

function toPrice(v) {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : 0;
  const n = parseFloat(String(v || "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

function clean(s, max) {
  return String(s == null ? "" : s)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Turn whatever the model returned into a safe, de-duplicated draft list. */
function normalizeScannedItems(raw) {
  let arr = raw;
  if (typeof arr === "string") {
    try {
      arr = JSON.parse(stripFence(arr));
    } catch {
      return [];
    }
  }
  if (arr && !Array.isArray(arr) && Array.isArray(arr.items)) arr = arr.items;
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const it of arr) {
    if (!it || typeof it !== "object") continue;
    const name = clean(it.name, 80);
    if (!name) continue;
    const category = clean(it.category, 40) || "Menu";
    const key = `${category.toLowerCase()}|${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      category,
      name,
      description: clean(it.description, 240),
      price: toPrice(it.price),
    });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

async function callGemini({ apiKey, model, imageBase64, mimeType, fetchImpl }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ inline_data: { mime_type: mimeType, data: imageBase64 } }, { text: PROMPT }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0.1,
      },
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (json && json.error && json.error.message) || `Gemini HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const text =
    json &&
    json.candidates &&
    json.candidates[0] &&
    json.candidates[0].content &&
    Array.isArray(json.candidates[0].content.parts)
      ? json.candidates[0].content.parts.map((p) => p.text || "").join("")
      : "";
  return normalizeScannedItems(text);
}

/**
 * Scan a menu photo. Returns { ok:true, items, model } or { ok:false, status, code, message }.
 * fetchImpl is injectable for tests.
 */
async function scanMenuImage(input, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const apiKey = String(env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: "Menu scanning is off — add GEMINI_API_KEY to the API project on Vercel",
    };
  }
  const v = validateScanInput(input);
  if (!v.ok) return { ok: false, status: v.code === "IMAGE_TOO_LARGE" ? 413 : 400, code: v.code, message: v.message };

  let lastErr = null;
  for (const model of modelList(env)) {
    try {
      const items = await callGemini({ apiKey, model, imageBase64: v.imageBase64, mimeType: v.mimeType, fetchImpl });
      if (items.length) return { ok: true, items, model };
      lastErr = new Error("No menu items found in the photo");
    } catch (e) {
      lastErr = e;
      // Bad key / permission: no point trying other models.
      if (e && (e.status === 401 || e.status === 403)) break;
    }
  }
  return {
    ok: false,
    status: 502,
    code: "SCAN_FAILED",
    message: (lastErr && lastErr.message) || "Could not read the menu photo",
  };
}

module.exports = { scanMenuImage, normalizeScannedItems, validateScanInput, modelList };
