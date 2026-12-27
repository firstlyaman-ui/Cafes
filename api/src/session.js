/**
 * Short-lived sign-in tokens, so the app stops sending raw PINs on every request,
 * plus PIN hashing and a database-backed lockout after repeated wrong PINs.
 */
const crypto = require("crypto");
const { safeEqualStr } = require("./security");
const { hashPassword, verifyPassword } = require("./auth");

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // one shift
const LOCK_MAX_TRIES = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

const SESSION_SECRET_MIN_BYTES = 32;

/** Production (NODE_ENV=production or Vercel) must use its own SESSION_SECRET. */
function isProductionEnv() {
  return process.env.NODE_ENV === "production" || !!process.env.VERCEL;
}

let cachedSecret = null;
function sessionSecret() {
  if (cachedSecret) return cachedSecret;
  const fromEnv = process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim();
  if (isProductionEnv()) {
    // Never derive the signing key from DATABASE_URL in production: anyone who
    // learns the database URL could otherwise forge staff/owner sign-ins.
    if (!fromEnv || Buffer.byteLength(fromEnv, "utf8") < SESSION_SECRET_MIN_BYTES) {
      const err = new Error("SESSION_SECRET must be set to at least 32 bytes in production");
      err.status = 503;
      err.code = "SESSION_SECRET_REQUIRED";
      throw err;
    }
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  if (fromEnv && fromEnv.length >= 16) {
    cachedSecret = fromEnv;
  } else if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
    // Stable across serverless cold starts without a new setting; SESSION_SECRET is preferred.
    cachedSecret = crypto
      .createHash("sha256")
      .update(`cafeqred-session:${process.env.DATABASE_URL || process.env.POSTGRES_URL}`)
      .digest("hex");
  } else {
    cachedSecret = crypto.randomBytes(32).toString("hex");
  }
  return cachedSecret;
}

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(s) {
  return Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/** Changes whenever the stored PIN changes, so a new PIN signs everyone out. */
function pinVersion(storedPin) {
  return crypto.createHash("sha256").update(String(storedPin || "")).digest("hex").slice(0, 12);
}

/**
 * Changes whenever the stored PIN or password of that role changes, so a new
 * PIN or a new password signs that role's older sessions out.
 */
function credentialVersion(storedPin, storedPassword) {
  return crypto
    .createHash("sha256")
    .update(String(storedPin || ""))
    .update("\u0000")
    .update(String(storedPassword || ""))
    .digest("hex")
    .slice(0, 16);
}

function sign(payloadStr) {
  return b64url(crypto.createHmac("sha256", sessionSecret()).update(payloadStr).digest());
}

function issueToken({ slug, role, storedPin, storedPassword, now = Date.now(), ttlMs = TOKEN_TTL_MS }) {
  const v = storedPassword === undefined ? pinVersion(storedPin) : credentialVersion(storedPin, storedPassword);
  const payload = JSON.stringify({ s: slug, r: role, e: now + ttlMs, v });
  const body = b64url(payload);
  return { token: `v1.${body}.${sign(body)}`, expiresAt: now + ttlMs };
}

/** Returns { slug, role, exp, pv } for a good, unexpired token, else null. */
function readToken(token, now = Date.now()) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  if (!safeEqualStr(sign(parts[1]), parts[2])) return null;
  let p;
  try {
    p = JSON.parse(fromB64url(parts[1]).toString("utf8"));
  } catch {
    return null;
  }
  if (!p || typeof p !== "object" || !(Number(p.e) > now)) return null;
  if (p.r !== "owner" && p.r !== "staff") return null;
  return { slug: String(p.s), role: p.r, exp: Number(p.e), pv: String(p.v || "") };
}

function bearerToken(req) {
  const h = String(req.header("Authorization") || "");
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1] : "";
}

function isHashedPin(stored) {
  return String(stored || "").startsWith("scrypt$");
}

function hashPin(pin) {
  return hashPassword(String(pin));
}

// scrypt is slow on purpose; remember recent good matches so older app versions
// that still send the PIN on every poll don't pay for it every 2 seconds.
const goodPinCache = new Map();
function verifyPin(input, stored) {
  const pin = String(input ?? "");
  if (!pin || !stored) return false;
  if (!isHashedPin(stored)) return safeEqualStr(pin, stored);
  const key = crypto.createHash("sha256").update(`${stored}\u0000${pin}`).digest("hex");
  const hit = goodPinCache.get(key);
  if (hit && hit > Date.now()) return true;
  const ok = verifyPassword(pin, stored);
  if (ok) {
    if (goodPinCache.size > 500) goodPinCache.clear();
    goodPinCache.set(key, Date.now() + 10 * 60 * 1000);
  }
  return ok;
}

/** Strong-PIN rule for new PINs: 4-12 digits, not all the same, not a straight run, not a known weak PIN. */
function weakPinReason(pin) {
  const p = String(pin ?? "");
  if (!/^\d{4,12}$/.test(p)) return "PIN must be 4 to 12 digits";
  if (/^(\d)\1+$/.test(p)) return "PIN can't be one digit repeated";
  const digits = p.split("").map(Number);
  const up = digits.every((d, i) => i === 0 || d === (digits[i - 1] + 1) % 10);
  const down = digits.every((d, i) => i === 0 || d === (digits[i - 1] + 9) % 10);
  if (up || down) return "PIN can't be a straight run like 1234 or 4321";
  if (["1212", "6969", "2580", "0852", "1122", "1004", "2000", "1010", "4545"].includes(p)) {
    return "That PIN is too easy to guess";
  }
  return null;
}

function clientIp(req) {
  return (
    String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown"
  );
}

/** Lockout keys: one per phone/IP, plus a cafe-wide cap so many IPs can't guess together. */
function lockKeys(req, slug, role) {
  return [`${slug}:${role}:ip:${clientIp(req)}`, `${slug}:${role}:all`];
}

const memFailures = new Map();
async function getFail(store, key) {
  if (typeof store.getAuthFailure === "function") return store.getAuthFailure(key);
  return memFailures.get(key) || null;
}
async function putFail(store, row) {
  if (typeof store.putAuthFailure === "function") return store.putAuthFailure(row);
  memFailures.set(row.key, row);
}
async function clearFail(store, key) {
  if (typeof store.clearAuthFailure === "function") return store.clearAuthFailure(key);
  memFailures.delete(key);
}

/** Returns ms until unlock if any key is locked, else 0. */
async function lockedFor(store, keys, now = Date.now()) {
  let wait = 0;
  for (const key of keys) {
    const r = await getFail(store, key);
    if (r && Number(r.locked_until) > now) wait = Math.max(wait, Number(r.locked_until) - now);
  }
  return wait;
}

async function recordFailure(store, keys, now = Date.now()) {
  for (const key of keys) {
    const cafeWide = key.endsWith(":all");
    const max = cafeWide ? LOCK_MAX_TRIES * 10 : LOCK_MAX_TRIES;
    const r = (await getFail(store, key)) || { key, count: 0, window_start: now, locked_until: 0 };
    const fresh = now - Number(r.window_start) > LOCK_WINDOW_MS;
    const count = fresh ? 1 : Number(r.count) + 1;
    await putFail(store, {
      key,
      count,
      window_start: fresh ? now : Number(r.window_start),
      locked_until: count >= max ? now + LOCK_MS : Number(r.locked_until) || 0,
    });
  }
}

async function clearFailures(store, keys) {
  // Only the caller's own key: a good PIN from one phone shouldn't reset the cafe-wide count.
  await clearFail(store, keys[0]);
}

module.exports = {
  TOKEN_TTL_MS,
  LOCK_MAX_TRIES,
  LOCK_MS,
  issueToken,
  readToken,
  bearerToken,
  pinVersion,
  credentialVersion,
  isProductionEnv,
  SESSION_SECRET_MIN_BYTES,
  isHashedPin,
  hashPin,
  verifyPin,
  weakPinReason,
  lockKeys,
  lockedFor,
  recordFailure,
  clearFailures,
  clientIp,
};
