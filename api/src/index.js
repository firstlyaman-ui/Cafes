const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const { getStore } = require("./store");
const { CALL_KINDS } = require("./store/shared");
const { seed, resetCafe } = require("./seed");
const { sendError, fromZod } = require("./errors");
const {
  createCafeSchema,
  patchCafeSchema,
  categorySchema,
  itemSchema,
  placeOrderSchema,
  patchOrderSchema,
  pinBodySchema,
  loginSchema,
  credentialsSchema,
} = require("./validate");
const { safeEqualStr, validateNewPin, createRateLimiter } = require("./security");
const { scanMenuImage } = require("./menuScan");
const { hashPassword, verifyPassword, defaultCredsForSlug, DEMO_PASS, DEMO_USERS } = require("./auth");
const session = require("./session");
const tabs = require("./tabs");
const { buildReport, ordersCsv, localDayStart } = require("./reports");
const offers = require("./offers");
const {
  defaultSurcharges,
  cafeAltMilkPrice,
  cafeExtraShotPrice,
  cafeTaxRate,
  cafeTaxName,
  priceLine,
  recomputeOrder,
} = require("./pricing");
const {
  parseModifiers,
  serializeModifiers,
  deriveFlagsFromModifiers,
  modifiersFromFlags,
} = require("./modifiers");

const PORT = process.env.PORT || 8787;
const VERSION =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GIT_SHA ||
  process.env.npm_package_version ||
  "1.0.0";

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

function orderPrefix(slug) {
  const parts = String(slug).split("-").filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(slug).slice(0, 2).toUpperCase() || "CQ";
}

const STATUS_ORDER = ["new", "preparing", "ready", "paid"];
const UNDO_WINDOW_MS = 60 * 1000;
const CONFIRM_MAX_TRIES = 10;
const MAX_ORDER_LINES = 50;
const MAX_LINE_QTY = 99;

// No 0/O, 1/I/L: easy to read out at the counter.
const CONFIRM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomOrderSuffix(len) {
  let out = "";
  for (let i = 0; i < len; i++) out += CONFIRM_ALPHABET[crypto.randomInt(CONFIRM_ALPHABET.length)];
  return out;
}

function genConfirmCode() {
  let out = "";
  for (let i = 0; i < 6; i++) out += CONFIRM_ALPHABET[crypto.randomInt(CONFIRM_ALPHABET.length)];
  return out;
}


function parseHeaderMessages(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 12);
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw || "[]");
      if (Array.isArray(p)) return parseHeaderMessages(p);
    } catch (_) {}
  }
  return [];
}

function serializeHeaderMessages(msgs) {
  return JSON.stringify(parseHeaderMessages(msgs));
}

function mapCafe(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline || "",
    accentColor: row.accent_color || "#E8B62C",
    hours: row.hours || "",
    address: row.address || "",
    tableCount: row.table_count || 8,
    cashOnly: !!row.cash_only,
    currency: row.currency || "USD",
    country: row.country || "US",
    taxName: cafeTaxName(row),
    taxRate: cafeTaxRate(row),
    altMilkPrice: cafeAltMilkPrice(row),
    extraShotPrice: cafeExtraShotPrice(row),
    orderingEnabled:
      row.ordering_enabled === undefined || row.ordering_enabled === null ? true : !!row.ordering_enabled,
    headerMessages: parseHeaderMessages(row.header_messages),
    guestStatusEnabled: !!Number(row.guest_status_enabled || 0),
    lastCallEnabled: !!Number(row.last_call_enabled || 0),
    lastCallMessage: row.last_call_message || "",
    lastCallEndsAt:
      row.last_call_ends_at === undefined || row.last_call_ends_at === null || row.last_call_ends_at === ""
        ? null
        : Number(row.last_call_ends_at),
    upiId: row.upi_id || "",
    acceptOrders: row.accept_orders === undefined || row.accept_orders === null ? true : !!Number(row.accept_orders),
    payAtEnd: tabs.payAtEndOn(row),
    gstin: row.gstin || "",
    fssai: row.fssai || "",
    reviewUrl: row.review_url || "",
    logoUrl: row.logo_url || "",
    stampsGoal: Number(row.stamps_goal) || 0,
    rewardMax: Number(row.reward_max) || 0,
    happyHour: {
      percent: Number(row.hh_percent) || 0,
      from: row.hh_from || "16:00",
      to: row.hh_to || "18:00",
      days: row.hh_days === undefined || row.hh_days === null ? "12345" : String(row.hh_days),
      categoryId: row.hh_category || "",
    },
    updatedAt: row.updated_at === undefined || row.updated_at === null ? 0 : Number(row.updated_at),
    createdAt: row.created_at,
  };
}

function mapCategory(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, nameHi: row.name_hi || "", sort: row.sort };
}

/** What the item costs the cafe: owner views only, never in the guest menu. */
function itemCost(row) {
  return row.cost === undefined || row.cost === null || row.cost === "" ? null : Number(row.cost);
}

function mapItem(row, { withCost = false } = {}) {
  let tags = [];
  try {
    tags = JSON.parse(row.tags || "[]");
  } catch (_) {}
  const modifiers = parseModifiers(row.modifiers);
  return {
    id: row.id,
    categoryId: row.category_id,
    name: row.name,
    description: row.description || "",
    nameHi: row.name_hi || "",
    descriptionHi: row.description_hi || "",
    price: row.price,
    prepMinutes: row.prep_minutes,
    tags,
    image: row.image || "",
    hasMilk: !!row.has_milk,
    hasExtraShot: !!row.has_extra_shot,
    modifiers,
    active: row.active === undefined ? true : !!row.active,
    available: row.available === undefined || row.available === null ? true : !!row.available,
    includes: parseIncludes(row.includes),
    ...(withCost ? { cost: itemCost(row) } : {}),
  };
}

function parseIncludes(raw) {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch (_) {
    return [];
  }
}

/** Keeps only ids of this cafe's other items. */
async function cleanIncludes(store, cafeId, selfId, ids) {
  const out = [];
  for (const raw of ids || []) {
    const id = String(raw);
    if (id === String(selfId) || out.includes(id)) continue;
    if (await store.getItem(id, cafeId)) out.push(id);
  }
  return out;
}

function parseCost(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

function mapOrder(row) {
  if (!row) return null;
  let items = [];
  try {
    if (typeof row.items === "string") items = JSON.parse(row.items || "[]");
    else if (Array.isArray(row.items)) items = row.items;
  } catch (_) {
    items = [];
  }
  if (!Array.isArray(items)) items = [];
  const dining = String(row.dining_option || row.diningOption || "dine_in").toLowerCase();
  return {
    id: row.id,
    table: String(row.table_no || row.table || ""),
    guestName: row.guest_name || row.guestName || "Guest",
    phone: row.phone || "",
    notes: row.notes || "",
    items,
    subtotal: Number(row.subtotal) || 0,
    tax: Number(row.tax) || 0,
    taxName: row.tax_name || row.taxName || "",
    total: Number(row.total) || 0,
    status: row.status || "new",
    createdAt: Number(row.created_at ?? row.createdAt) || 0,
    updatedAt: Number(row.updated_at ?? row.updatedAt) || 0,
    estimatedWait: Number(row.estimated_wait ?? row.estimatedWait) || 0,
    payCash: true,
    confirmCode: row.confirm_code || row.confirmCode || "",
    diningOption: dining === "takeaway" || dining === "take_away" ? "takeaway" : "dine_in",
    statusAt: Number(row.status_at) || Number(row.updated_at ?? row.updatedAt) || 0,
    canUndoUntil:
      row.prev_status && Number(row.status_at) ? Number(row.status_at) + 60 * 1000 : 0,
    cancelReason: row.cancel_reason || "",
    cancelledBy: row.cancelled_by || "",
    taxRate: row.tax_rate === undefined || row.tax_rate === null ? null : Number(row.tax_rate),
    paidAt: Number(row.paid_at) || 0,
    paymentMethod: row.payment_method || "",
    readyAt: Number(row.ready_at) || 0,
    closedAt: Number(row.closed_at) || 0,
    cancelledAt: Number(row.cancelled_at) || 0,
    // 0 while the order waits for staff to accept it.
    acceptedAt: Number(row.accepted_at) || 0,
    invoiceNo: row.invoice_no || "",
    discount: Number(row.discount) || 0,
    promoCode: row.promo_code || "",
    rewardUsed: !!Number(row.reward_used),
    whatsappOptIn: !!Number(row.whatsapp_opt_in),
    // Set when the order is on its table's open bill (pay at the end).
    tabId: row.tab_id || "",
    tabCode: row.tab_code || "",
  };
}

/**
 * Timestamps and payment details that go with moving an order to a status,
 * and the ones to clear when that move is undone.
 */
function statusStamps(next, now, extra = {}) {
  if (next === "preparing") {
    // On a table bill the guest pays at the end, so starting the order takes no payment.
    if (extra.onTab) return {};
    return { paid_at: now, payment_method: extra.paymentMethod || "cash", paid_by: extra.by || "staff" };
  }
  if (next === "ready") return { ready_at: now };
  if (next === "paid") return { closed_at: now };
  if (next === "cancelled") return { cancelled_at: now };
  return {};
}

function clearStamps(undone) {
  if (undone === "preparing") return { paid_at: null, payment_method: "", paid_by: "" };
  if (undone === "ready") return { ready_at: null };
  if (undone === "paid") return { closed_at: null };
  if (undone === "cancelled") return { cancelled_at: null };
  return {};
}

function resolveItemModifiersAndFlags(b, row, cafe) {
  const currency = cafe?.currency;
  let modifiers = row ? parseModifiers(row.modifiers) : [];

  if (b.modifiers !== undefined) {
    modifiers = parseModifiers(b.modifiers);
    const flags = deriveFlagsFromModifiers(modifiers);
    return { modifiers, has_milk: flags.has_milk, has_extra_shot: flags.has_extra_shot };
  }

  const toggled =
    b.hasMilk !== undefined ||
    b.hasExtraShot !== undefined ||
    b.has_milk !== undefined ||
    b.has_extra_shot !== undefined;

  let hasMilk =
    b.hasMilk !== undefined
      ? b.hasMilk
        ? 1
        : 0
      : b.has_milk !== undefined
        ? b.has_milk
          ? 1
          : 0
        : row
          ? row.has_milk
          : 0;
  let hasExtraShot =
    b.hasExtraShot !== undefined
      ? b.hasExtraShot
        ? 1
        : 0
      : b.has_extra_shot !== undefined
        ? b.has_extra_shot
          ? 1
          : 0
        : row
          ? row.has_extra_shot
          : 0;

  if (toggled) {
    const custom = modifiers.filter(
      (g) => !(g.id === "milk" || /milk/i.test(g.name) || g.id === "extra-shot" || /extra\s*shot/i.test(g.name))
    );
    modifiers = [...modifiersFromFlags(!!hasMilk, !!hasExtraShot, currency), ...custom];
  } else if (!modifiers.length && (hasMilk || hasExtraShot)) {
    modifiers = modifiersFromFlags(!!hasMilk, !!hasExtraShot, currency);
  } else if (modifiers.length) {
    const flags = deriveFlagsFromModifiers(modifiers);
    hasMilk = flags.has_milk;
    hasExtraShot = flags.has_extra_shot;
  }

  return { modifiers, has_milk: hasMilk ? 1 : 0, has_extra_shot: hasExtraShot ? 1 : 0 };
}

function storedPinFor(cafe, role) {
  return role === "owner" ? cafe.owner_pin : cafe.staff_pin;
}

function storedPasswordFor(cafe, role) {
  return role === "owner" ? cafe.owner_password : cafe.staff_password;
}

function isHashedSecret(stored) {
  return String(stored || "").startsWith("scrypt$");
}

/** Passwords saved in plain text by older versions are hashed the first time they're used to sign in. */
async function upgradePasswordIfPlain(store, cafe, role, password) {
  const stored = storedPasswordFor(cafe, role);
  if (!stored || isHashedSecret(stored)) return cafe;
  try {
    await store.updateCafeCredentials(
      cafe.id,
      role === "owner" ? { owner_password: hashPassword(password) } : { staff_password: hashPassword(password) }
    );
    return (await store.getCafeBySlug(cafe.slug)) || cafe;
  } catch (_) {
    return cafe;
  }
}

/** Demo cafes and demo passwords are only created automatically outside production, unless ALLOW_DEMO_SEED=true. */
function demoSeedAllowed() {
  const prod = process.env.NODE_ENV === "production" || !!process.env.VERCEL;
  return !prod || process.env.ALLOW_DEMO_SEED === "true";
}

const MIN_NEW_PASSWORD_LENGTH = 8;
/** New cafes need an explicit password of 8+ characters that isn't the demo password. */
function newPasswordProblem(password, label) {
  const p = password === undefined || password === null ? "" : String(password);
  if (!p) return label + " is required";
  if (p.length < MIN_NEW_PASSWORD_LENGTH) return label + " must be at least " + MIN_NEW_PASSWORD_LENGTH + " characters";
  if (p === DEMO_PASS) return label + " cannot be the demo password";
  return null;
}

/** Plain-text PINs left from older versions are hashed the first time they're used. */
async function upgradePinIfPlain(store, cafe, role, pin) {
  if (session.isHashedPin(storedPinFor(cafe, role))) return cafe;
  try {
    await store.updateCafeCredentials(cafe.id, role === "owner" ? { owner_pin: session.hashPin(pin) } : { staff_pin: session.hashPin(pin) });
    return (await store.getCafeBySlug(cafe.slug)) || cafe;
  } catch (_) {
    return cafe;
  }
}

/**
 * Checks a sign-in for one role. A sign-in token (Authorization: Bearer) is preferred;
 * the old PIN headers still work so apps already out there keep running, and count
 * toward the wrong-PIN lockout. The owner's sign-in also opens staff screens.
 * Returns { ok: true, role } or { ok: false, status, code, message }.
 */
async function checkRole(store, req, cafe, role) {
  const token = session.bearerToken(req);
  if (token) {
    const t = session.readToken(token);
    const roleOk = t && (t.role === role || (role === "staff" && t.role === "owner"));
    if (roleOk && t.slug === cafe.slug && t.pv === session.credentialVersion(storedPinFor(cafe, t.role), storedPasswordFor(cafe, t.role))) {
      return { ok: true, role: t.role };
    }
    return { ok: false, status: 401, code: "SESSION_EXPIRED", message: "Please sign in again" };
  }
  // Staged retirement of legacy PIN-only clients. Leave compatibility on until
  // installed clients are verified migrated; current web clients use bearer tokens.
  if (process.env.ALLOW_LEGACY_PIN_AUTH === "false") {
    return { ok: false, status: 401, code: "SESSION_REQUIRED", message: "Sign in with your café user ID, password and PIN." };
  }
  const pin = String(req.header(role === "owner" ? "X-Owner-Pin" : "X-Staff-Pin") || "");
  if (!pin) {
    return {
      ok: false,
      status: 401,
      code: role === "owner" ? "INVALID_OWNER_PIN" : "INVALID_STAFF_PIN",
      message: role === "owner" ? "Owner sign-in required" : "Staff sign-in required",
    };
  }
  const keys = session.lockKeys(req, cafe.slug, role);
  const wait = await session.lockedFor(store, keys);
  if (wait > 0) return lockedResult(wait);
  if (!session.verifyPin(pin, storedPinFor(cafe, role))) {
    await session.recordFailure(store, keys);
    return {
      ok: false,
      status: 401,
      code: role === "owner" ? "INVALID_OWNER_PIN" : "INVALID_STAFF_PIN",
      message: role === "owner" ? "Invalid owner PIN" : "Invalid staff PIN",
    };
  }
  await session.clearFailures(store, keys);
  await upgradePinIfPlain(store, cafe, role, pin);
  return { ok: true, role };
}

function lockedResult(waitMs) {
  const mins = Math.max(1, Math.ceil(waitMs / 60000));
  return {
    ok: false,
    status: 429,
    code: "PIN_LOCKED",
    message: `Too many wrong tries. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`,
  };
}

async function requireRole(store, req, res, slug, role) {
  const cafe = await store.getCafeBySlug(slug);
  if (!cafe) {
    sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
    return null;
  }
  const r = await checkRole(store, req, cafe, role);
  if (!r.ok) {
    sendError(res, r.status, r.code, r.message);
    return null;
  }
  return cafe;
}

function requireOwner(store, req, res, slug) {
  return requireRole(store, req, res, slug, "owner");
}

function requireStaff(store, req, res, slug) {
  return requireRole(store, req, res, slug, "staff");
}

function requireAdmin(req, res) {
  const token = (process.env.CAFEQR_ADMIN_TOKEN || "").trim();
  const allowPublic = process.env.CAFEQR_ALLOW_PUBLIC_CREATE === "1";
  const onVercel = !!process.env.VERCEL;
  const isProd = process.env.NODE_ENV === "production" || onVercel;

  if (!token) {
    if (allowPublic && !isProd) return true;
    if (isProd) {
      sendError(
        res,
        503,
        "ADMIN_NOT_CONFIGURED",
        "CAFEQR_ADMIN_TOKEN is not configured — cafe create is disabled"
      );
      return false;
    }
    sendError(res, 401, "ADMIN_REQUIRED", "X-Admin-Token required (or set CAFEQR_ALLOW_PUBLIC_CREATE=1 for local)");
    return false;
  }

  const provided = req.header("X-Admin-Token") || "";
  if (!safeEqualStr(provided, token)) {
    sendError(res, 401, "INVALID_ADMIN_TOKEN", "Invalid admin token");
    return false;
  }
  return true;
}

function nid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseCorsOrigins() {
  const raw =
    process.env.CORS_ORIGINS ||
    process.env.CORS_ORIGIN ||
    "https://cafes.vercel.app,https://cafeqred.vercel.app,https://cafeqred-owner.vercel.app,https://cafeqred-staff.vercel.app,https://cafeqred-api.vercel.app,https://cafeqr-five.vercel.app,https://cafeqr-staff.vercel.app,https://cafeqr-owner.vercel.app,https://cafeqr-api.vercel.app,http://localhost:8081,http://localhost:19006,http://localhost:3000,http://127.0.0.1:8081";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .concat("https://cafes.kedialabs.com");
}

/** Advisory in-memory rate limits (per isolate on serverless — not a global KV). */
const rateLimitOrders = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.ORDER_RATE_LIMIT || 30),
});
const rateLimitScan = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.SCAN_RATE_LIMIT || 6),
});
// Guests poll their table bill every 6 s (about 10 reads a minute), so bill reads
// get their own, higher limit instead of the menu scanner's 6 a minute.
const rateLimitBill = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.BILL_RATE_LIMIT || 40),
});
const rateLimitPin = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.PIN_RATE_LIMIT || 20),
});

function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=(), payment=(), usb=()");
  next();
}

/** Async route wrapper — forwards rejections to error middleware. */
function wrap(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * True when a retried order (same clientKey) asks for the same thing as the saved one:
 * same table, dining option, guest name, phone, notes and the same items with quantities.
 */
function sameOrderPayload(existing, body) {
  const rawTable = String(body.table ?? body.table_no ?? "01");
  if (!/^\d{1,3}$/.test(rawTable)) return false;
  const tableNo = String(Number(rawTable)).padStart(2, "0");
  if (tableNo !== String(existing.table_no || "")) return false;
  const diningRaw = String(body.diningOption || body.dining_option || "dine_in").toLowerCase();
  const dining = diningRaw === "takeaway" || diningRaw === "take_away" ? "takeaway" : "dine_in";
  const savedDining = String(existing.dining_option || "dine_in").toLowerCase();
  if (dining !== (savedDining === "takeaway" || savedDining === "take_away" ? "takeaway" : "dine_in")) return false;
  const guest = String(body.guestName || body.guest_name || "Guest").trim() || "Guest";
  if (guest !== String(existing.guest_name || "Guest")) return false;
  if (String(body.phone || "").trim() !== String(existing.phone || "")) return false;
  if (String(body.notes || "").trim() !== String(existing.notes || "")) return false;
  let saved = [];
  try {
    saved = typeof existing.items === "string" ? JSON.parse(existing.items || "[]") : existing.items || [];
  } catch (_) {
    saved = [];
  }
  const want = Array.isArray(body.items) ? body.items : [];
  if (!Array.isArray(saved) || saved.length !== want.length) return false;
  for (let i = 0; i < want.length; i++) {
    const a = want[i] || {};
    const b = saved[i] || {};
    if (String(a.itemId || a.item_id || "") !== String(b.itemId || b.item_id || "")) return false;
    const qa = Math.max(1, Math.min(MAX_LINE_QTY, Math.floor(Number(a.qty) || 1)));
    if (qa !== Number(b.qty)) return false;
  }
  return true;
}

let cachedApp = null;

/** One-time upgrade: PINs saved in plain text by older versions are stored hashed. */
async function hashPlainPins(store) {
  try {
    const list = await store.listCafes();
    for (const c of list) {
      const cafe = await store.getCafeBySlug(c.slug);
      if (!cafe) continue;
      const fields = {};
      if (cafe.owner_pin && !session.isHashedPin(cafe.owner_pin)) fields.owner_pin = session.hashPin(cafe.owner_pin);
      if (cafe.staff_pin && !session.isHashedPin(cafe.staff_pin)) fields.staff_pin = session.hashPin(cafe.staff_pin);
      if (Object.keys(fields).length) await store.updateCafeCredentials(cafe.id, fields);
    }
  } catch (e) {
    console.warn("[cafes] PIN upgrade skipped:", e?.message || e);
  }
}

async function createApp() {
  if (cachedApp) return cachedApp;
  const store = await getStore();
  if (demoSeedAllowed()) {
    await seed();
  } else {
    console.log("[cafes] production: automatic demo seeding is off (set ALLOW_DEMO_SEED=true to allow it)");
  }
  // Fail fast when production has no dedicated SESSION_SECRET.
  if (session.isProductionEnv()) session.issueToken({ slug: "_", role: "staff", storedPin: "", storedPassword: "" });
  // Rewriting saved PINs would lock staff out if the site is rolled back to an
  // older version, so it only runs once HASH_PLAIN_PINS=1 is set. PINs typed in
  // are checked either way, and any new PIN is saved hashed.
  if (process.env.HASH_PLAIN_PINS === "1") await hashPlainPins(store);

  const app = express();
  const origins = parseCorsOrigins();
  const corsProd = process.env.NODE_ENV === "production" || !!process.env.VERCEL;
  const corsWildcard = origins.includes("*");
  if (corsProd && corsWildcard) {
    console.warn("[cafes] CORS_ORIGINS contains * in production; the wildcard is ignored and only listed origins are allowed");
  }
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) return cb(null, true);
        if (origins.includes(origin)) return cb(null, true);
        if (corsWildcard && !corsProd) return cb(null, true);
        // Branch previews of this team's cafes site only, not any *.vercel.app name.
        if (/^https:\/\/(cafes|cafeqred)-(git-[a-z0-9-]+|[a-z0-9]{9})-aman-42f1\.vercel\.app$/.test(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: false,
    })
  );
  app.use(securityHeaders);
  // Menu photos are bigger than normal JSON bodies; only that route gets the higher limit.
  app.use("/cafes/:slug/menu/scan", express.json({ limit: "5mb" }));
  app.use(express.json({ limit: "2mb" }));
  offers.registerOfferRoutes(app, store, { wrap, requireOwner, rateLimit: rateLimitPin });

  app.get(
    "/health",
    wrap(async (_req, res) => {
      const dbUp = await store.ping();
      res.status(dbUp ? 200 : 503).json({
        ok: dbUp,
        db: dbUp ? "up" : "down",
        driver: store.driver,
        version: String(VERSION).slice(0, 40),
        time: Date.now(),
        service: "cafes-api",
      });
    })
  );

  app.get("/version", (_req, res) => {
    res.json({ version: String(VERSION).slice(0, 40), service: "cafes-api", driver: store.driver });
  });

  app.get("/", (_req, res) => {
    res.json({
      ok: true,
      service: "cafes-api",
      health: "/health",
      docs: "GET /health · GET /version · GET /cafes · GET /cafes/:slug · POST /cafes/:slug/menu/scan (owner)",
    });
  });

  app.get(
    "/cafes",
    wrap(async (_req, res) => {
      res.set("Cache-Control", "no-store");
      const rows = await store.listCafes();
      res.json(
        rows.map((r) => ({
          slug: r.slug,
          name: r.name,
          tagline: r.tagline,
          currency: r.currency,
          country: r.country || undefined,
          taxName: r.tax_name || undefined,
          taxRate: r.tax_rate !== undefined && r.tax_rate !== null ? Number(r.tax_rate) : undefined,
          accentColor: r.accent_color,
        }))
      );
    })
  );

  app.post(
    "/cafes",
    wrap(async (req, res) => {
      if (!requireAdmin(req, res)) return;
      const parsed = createCafeSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const body = parsed.data;
      let slug = slugify(body.slug || body.name);
      if (!slug) return sendError(res, 400, "VALIDATION_ERROR", "slug or name required");
      if (await store.getCafeBySlug(slug)) return sendError(res, 409, "SLUG_TAKEN", "Slug already taken");

      const ownerPin = body.ownerPin || body.owner_pin;
      const staffPin = body.staffPin || body.staff_pin;
      const ownerErr = validateNewPin(ownerPin, "ownerPin") || session.weakPinReason(ownerPin);
      if (ownerErr) return sendError(res, 400, "WEAK_PIN", `Owner ${ownerErr.replace(/^ownerPin |^PIN /, "PIN ")}`);
      const staffErr = validateNewPin(staffPin, "staffPin") || session.weakPinReason(staffPin);
      if (staffErr) return sendError(res, 400, "WEAK_PIN", `Staff ${staffErr.replace(/^staffPin |^PIN /, "PIN ")}`);
      if (String(ownerPin) === String(staffPin)) {
        return sendError(res, 400, "WEAK_PIN", "Owner and staff PINs must be different");
      }
      const ownerPasswordIn = body.ownerPassword ?? body.owner_password;
      const staffPasswordIn = body.staffPassword ?? body.staff_password;
      const ownerPassErr = newPasswordProblem(ownerPasswordIn, "ownerPassword");
      if (ownerPassErr) return sendError(res, 400, "WEAK_PASSWORD", ownerPassErr);
      const staffPassErr = newPasswordProblem(staffPasswordIn, "staffPassword");
      if (staffPassErr) return sendError(res, 400, "WEAK_PASSWORD", staffPassErr);

      const currency = body.currency || "USD";
      const sur = defaultSurcharges(currency);
      const altMilk =
        body.altMilkPrice !== undefined
          ? Number(body.altMilkPrice)
          : body.alt_milk_price !== undefined
            ? Number(body.alt_milk_price)
            : sur.altMilk;
      const extraShot =
        body.extraShotPrice !== undefined
          ? Number(body.extraShotPrice)
          : body.extra_shot_price !== undefined
            ? Number(body.extra_shot_price)
            : sur.extraShot;

      const name = (body.name || slug).trim();
      const cafe = await store.createCafe({
        slug,
        name,
        tagline: body.tagline || "",
        accent_color: body.accentColor || body.accent_color || "#E8B62C",
        hours: body.hours || "",
        address: body.address || "",
        table_count: Math.max(1, Math.min(48, Number(body.tableCount || body.table_count) || 8)),
        cash_only: body.cashOnly === false || body.cash_only === 0 ? 0 : 1,
        currency,
        country: (body.country || "US").toUpperCase().slice(0, 8),
        tax_name: body.taxName || body.tax_name || "Tax",
        tax_rate: (() => {
          const n = Number(body.taxRate ?? body.tax_rate);
          return Number.isFinite(n) && n >= 0 ? Math.min(1, n) : 0.08;
        })(),
        alt_milk_price: Number.isFinite(altMilk) && altMilk >= 0 ? altMilk : sur.altMilk,
        extra_shot_price: Number.isFinite(extraShot) && extraShot >= 0 ? extraShot : sur.extraShot,
        owner_pin: session.hashPin(ownerPin),
        staff_pin: session.hashPin(staffPin),
        ...(() => {
          const creds = defaultCredsForSlug(slug);
          const ou = String(body.ownerUser || body.owner_user || creds.owner_user).trim();
          const su = String(body.staffUser || body.staff_user || creds.staff_user).trim();
          return {
            owner_user: ou,
            owner_password: hashPassword(ownerPasswordIn),
            staff_user: su,
            staff_password: hashPassword(staffPasswordIn),
          };
        })(),
        ordering_enabled: body.orderingEnabled === false || body.ordering_enabled === 0 ? 0 : 1,
      });
      await store.createCategory({ id: nid("cat"), cafe_id: cafe.id, name: "Menu", sort: 1 });
      res.status(201).json(mapCafe(cafe));
    })
  );

  /**
   * Up to three items that sold most in the last 14 days, for a "Bestseller"
   * badge. An item needs at least 3 sold to count, so a quiet week shows none.
   */
  const bestsellerCache = new Map();
  async function bestsellerIds(cafeId, items) {
    const hit = bestsellerCache.get(cafeId);
    if (hit && hit.at > Date.now() - 10 * 60 * 1000) return hit.ids;
    let ids = [];
    try {
      const rows = await store.listOrderItems(cafeId, { from: Date.now() - 14 * 24 * 60 * 60 * 1000 });
      const live = new Set(items.map((i) => i.id));
      const qty = new Map();
      for (const r of rows) if (live.has(r.item_id)) qty.set(r.item_id, (qty.get(r.item_id) || 0) + Number(r.qty || 0));
      ids = [...qty.entries()]
        .filter(([, q]) => q >= 3)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([id]) => id);
    } catch (e) {
      console.warn("[bestsellers]", e.message);
    }
    bestsellerCache.set(cafeId, { at: Date.now(), ids });
    return ids;
  }

  app.get(
    "/cafes/:slug",
    wrap(async (req, res) => {
      const cafe = await store.getCafeBySlug(req.params.slug);
      if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
      res.set("Cache-Control", "no-store");
      // ?since=<updatedAt the app already has>: a tiny answer when nothing changed,
      // so guest phones can check often without downloading the whole menu.
      const since = Number(req.query.since) || 0;
      const updatedAt = Number(cafe.updated_at) || 0;
      if (since && updatedAt && updatedAt <= since) {
        return res.json({ unchanged: true, updatedAt });
      }
      const categories = (await store.listCategories(cafe.id)).map(mapCategory);
      const items = (await store.listItems(cafe.id, { activeOnly: true })).map(mapItem);
      const bestsellers = await bestsellerIds(cafe.id, items);
      res.set("Cache-Control", "no-store");
      res.json({ cafe: mapCafe(cafe), categories, items, bestsellers });
    })
  );

  app.patch(
    "/cafes/:slug",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = patchCafeSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const b = parsed.data;
      let orderingEnabled = null;
      if (b.orderingEnabled !== undefined) orderingEnabled = b.orderingEnabled ? 1 : 0;
      else if (b.ordering_enabled !== undefined) orderingEnabled = Number(b.ordering_enabled) ? 1 : 0;

      if (b.upiId !== undefined) await store.setCafeUpi(cafe.id, String(b.upiId).trim());
      {
        const extras = {};
        if (b.acceptOrders !== undefined) extras.accept_orders = b.acceptOrders ? 1 : 0;
        if (b.payAtEnd !== undefined) extras.pay_at_end = b.payAtEnd ? 1 : 0;
        if (b.gstin !== undefined) extras.gstin = b.gstin || null;
        if (b.fssai !== undefined) extras.fssai = b.fssai || null;
        if (b.reviewUrl !== undefined) extras.review_url = b.reviewUrl || null;
        if (b.logoUrl !== undefined) extras.logo_url = b.logoUrl || null;
        if (b.stampsGoal !== undefined) extras.stamps_goal = b.stampsGoal;
        if (b.rewardMax !== undefined) extras.reward_max = b.rewardMax;
        if (b.happyHour !== undefined) {
          extras.hh_percent = b.happyHour.percent;
          extras.hh_from = b.happyHour.from;
          extras.hh_to = b.happyHour.to;
          extras.hh_days = b.happyHour.days;
          extras.hh_category = b.happyHour.categoryId ? String(b.happyHour.categoryId) : null;
        }
        await store.setCafeExtras(cafe.id, extras);
      }
      const updated = await store.updateCafe(cafe.id, {
        name: b.name !== undefined ? String(b.name) : null,
        tagline: b.tagline !== undefined ? String(b.tagline) : null,
        accent_color:
          b.accentColor !== undefined
            ? String(b.accentColor)
            : b.accent_color !== undefined
              ? String(b.accent_color)
              : null,
        hours: b.hours !== undefined ? String(b.hours) : null,
        address: b.address !== undefined ? String(b.address) : null,
        table_count:
          b.tableCount !== undefined
            ? Number(b.tableCount)
            : b.table_count !== undefined
              ? Number(b.table_count)
              : null,
        cash_only:
          b.cashOnly !== undefined
            ? b.cashOnly
              ? 1
              : 0
            : b.cash_only !== undefined
              ? Number(b.cash_only)
              : null,
        currency: b.currency !== undefined ? String(b.currency) : null,
        country: b.country !== undefined ? String(b.country).toUpperCase().slice(0, 8) : null,
        tax_name:
          b.taxName !== undefined
            ? String(b.taxName)
            : b.tax_name !== undefined
              ? String(b.tax_name)
              : null,
        tax_rate: (() => {
          if (b.taxRate !== undefined) {
            const n = Number(b.taxRate);
            return Number.isFinite(n) && n >= 0 ? Math.min(1, n) : null;
          }
          if (b.tax_rate !== undefined) {
            const n = Number(b.tax_rate);
            return Number.isFinite(n) && n >= 0 ? Math.min(1, n) : null;
          }
          return null;
        })(),
        alt_milk_price: (() => {
          if (b.altMilkPrice !== undefined) {
            const n = Number(b.altMilkPrice);
            return Number.isFinite(n) && n >= 0 ? n : null;
          }
          if (b.alt_milk_price !== undefined) {
            const n = Number(b.alt_milk_price);
            return Number.isFinite(n) && n >= 0 ? n : null;
          }
          return null;
        })(),
        extra_shot_price: (() => {
          if (b.extraShotPrice !== undefined) {
            const n = Number(b.extraShotPrice);
            return Number.isFinite(n) && n >= 0 ? n : null;
          }
          if (b.extra_shot_price !== undefined) {
            const n = Number(b.extra_shot_price);
            return Number.isFinite(n) && n >= 0 ? n : null;
          }
          return null;
        })(),
        ordering_enabled: orderingEnabled,
        header_messages: (() => {
          if (b.headerMessages !== undefined) return serializeHeaderMessages(b.headerMessages);
          if (b.header_messages !== undefined) return serializeHeaderMessages(b.header_messages);
          return null;
        })(),
        guest_status_enabled: (() => {
          if (b.guestStatusEnabled !== undefined) return b.guestStatusEnabled ? 1 : 0;
          if (b.guest_status_enabled !== undefined) return Number(b.guest_status_enabled) ? 1 : 0;
          return null;
        })(),
        last_call_enabled: (() => {
          if (b.lastCallEnabled !== undefined) return b.lastCallEnabled ? 1 : 0;
          if (b.last_call_enabled !== undefined) return Number(b.last_call_enabled) ? 1 : 0;
          return null;
        })(),
        last_call_message: (() => {
          if (b.lastCallMessage !== undefined) return String(b.lastCallMessage);
          if (b.last_call_message !== undefined) return String(b.last_call_message);
          return null;
        })(),
        ...(() => {
          const minsRaw = b.lastCallMinutes ?? b.last_call_minutes;
          if (minsRaw !== undefined && minsRaw !== null && String(minsRaw) !== "") {
            const mins = Number(minsRaw);
            if (Number.isFinite(mins) && mins > 0) {
              return {
                last_call_enabled: 1,
                last_call_ends_at: Date.now() + Math.min(24 * 60, mins) * 60_000,
              };
            }
          }
          if (b.lastCallEndsAt !== undefined || b.last_call_ends_at !== undefined) {
            const raw = b.lastCallEndsAt !== undefined ? b.lastCallEndsAt : b.last_call_ends_at;
            if (raw === null || raw === "") return { last_call_ends_at: null };
            const n = Number(raw);
            return { last_call_ends_at: Number.isFinite(n) ? n : null };
          }
          if (b.lastCallEnabled === false || b.last_call_enabled === 0 || b.last_call_enabled === false) {
            return { last_call_ends_at: null };
          }
          return {};
        })(),
      });
      res.json(mapCafe(updated));
    })
  );

  /** PIN sign-in for one role. A good PIN returns a sign-in token for this shift. */
  async function verifyRolePin(req, res, role) {
    if (process.env.ALLOW_LEGACY_PIN_AUTH === "false") {
      return sendError(res, 401, "SESSION_REQUIRED", "Sign in with your café user ID, password and PIN.");
    }
    const cafe = await store.getCafeBySlug(req.params.slug);
    if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
    const parsed = pinBodySchema.safeParse(req.body || {});
    if (!parsed.success) return fromZod(res, parsed.error);
    const keys = session.lockKeys(req, cafe.slug, role);
    const wait = await session.lockedFor(store, keys);
    if (wait > 0) {
      const r = lockedResult(wait);
      return sendError(res, r.status, r.code, r.message);
    }
    if (!session.verifyPin(parsed.data.pin, storedPinFor(cafe, role))) {
      await session.recordFailure(store, keys);
      return res.json({ ok: false });
    }
    await session.clearFailures(store, keys);
    const fresh = await upgradePinIfPlain(store, cafe, role, parsed.data.pin);
    const { token, expiresAt } = session.issueToken({ slug: fresh.slug, role, storedPin: storedPinFor(fresh, role), storedPassword: storedPasswordFor(fresh, role) });
    res.json({ ok: true, role, token, expiresAt });
  }

  app.post(
    "/cafes/:slug/verify-owner",
    (req, res, next) => rateLimitPin(req, res, next, { keyExtra: `owner:${req.params.slug}` }),
    wrap((req, res) => verifyRolePin(req, res, "owner"))
  );

  app.post(
    "/cafes/:slug/verify-staff",
    (req, res, next) => rateLimitPin(req, res, next, { keyExtra: `staff:${req.params.slug}` }),
    wrap((req, res) => verifyRolePin(req, res, "staff"))
  );

  /** Login by unique cafe userid + password + pin. Resolves cafe slug for the role. */
  app.post(
    "/auth/login",
    (req, res, next) => rateLimitPin(req, res, next, { keyExtra: "login" }),
    wrap(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const { role, userId, password, pin } = parsed.data;
      const userKey = String(userId).trim().toLowerCase().slice(0, 64);
      const keys = [`login:${userKey}:${role}:ip:${session.clientIp(req)}`, `login:${userKey}:${role}:all`];
      const wait = await session.lockedFor(store, keys);
      if (wait > 0) {
        const r = lockedResult(wait);
        return sendError(res, r.status, r.code, r.message);
      }
      const cafe = await store.getCafeByLoginUser(userId, role);
      const passOk = !!cafe && verifyPassword(password, role === "owner" ? cafe.owner_password : cafe.staff_password);
      const pinOk = !!cafe && session.verifyPin(pin, storedPinFor(cafe, role));
      if (!passOk || !pinOk) {
        await session.recordFailure(store, keys);
        // Same answer for an unknown user id, so ids can't be discovered by guessing.
        return sendError(res, 401, "INVALID_LOGIN", "Wrong user id, password or PIN");
      }
      await session.clearFailures(store, keys);
      const freshPin = await upgradePinIfPlain(store, cafe, role, pin);
      const fresh = await upgradePasswordIfPlain(store, freshPin, role, password);
      const { token, expiresAt } = session.issueToken({ slug: fresh.slug, role, storedPin: storedPinFor(fresh, role), storedPassword: storedPasswordFor(fresh, role) });
      const isDemoCafe = Object.prototype.hasOwnProperty.call(DEMO_USERS, fresh.slug);
      res.json({
        ok: true,
        role,
        slug: fresh.slug,
        cafeName: fresh.name,
        userId: role === "owner" ? fresh.owner_user : fresh.staff_user,
        token,
        expiresAt,
        // The owner is still on the starting password: the app asks them to change it.
        mustChangePassword: role === "owner" && !isDemoCafe && password === DEMO_PASS,
      });
    })
  );

  /** Owner updates cafe credentials (userid/password/PIN for owner and/or staff). */
  app.post(
    "/cafes/:slug/credentials",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = credentialsSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const b = parsed.data;
      const ownerUser = (b.ownerUser || b.owner_user || "").trim();
      const staffUser = (b.staffUser || b.staff_user || "").trim();
      const ownerPassword = b.ownerPassword || b.owner_password;
      const staffPassword = b.staffPassword || b.staff_password;
      const ownerPin = b.ownerPin || b.owner_pin;
      const staffPin = b.staffPin || b.staff_pin;

      if (ownerUser) {
        const clash = await store.findCafeUsingUserId(ownerUser, cafe.id);
        if (clash) return sendError(res, 409, "USER_TAKEN", "Owner user id already in use");
      }
      if (staffUser) {
        const clash = await store.findCafeUsingUserId(staffUser, cafe.id);
        if (clash) return sendError(res, 409, "USER_TAKEN", "Staff user id already in use");
      }
      if (ownerPin) {
        const why = session.weakPinReason(ownerPin);
        if (why) return sendError(res, 400, "WEAK_PIN", `Owner ${why.replace(/^PIN/, "PIN")}`);
      }
      if (staffPin) {
        const why = session.weakPinReason(staffPin);
        if (why) return sendError(res, 400, "WEAK_PIN", `Staff ${why.replace(/^PIN/, "PIN")}`);
      }
      const nextOwnerSame = ownerPin && (staffPin ? String(ownerPin) === String(staffPin) : session.verifyPin(ownerPin, cafe.staff_pin));
      const nextStaffSame = staffPin && !ownerPin && session.verifyPin(staffPin, cafe.owner_pin);
      if (nextOwnerSame || nextStaffSame) {
        return sendError(res, 400, "WEAK_PIN", "Owner and staff PINs must be different");
      }
      if (ownerPassword !== undefined && String(ownerPassword).length < 8) {
        return sendError(res, 400, "WEAK_PASSWORD", "Owner password must be at least 8 characters");
      }
      if (staffPassword !== undefined && String(staffPassword).length < 8) {
        return sendError(res, 400, "WEAK_PASSWORD", "Staff password must be at least 8 characters");
      }

      const updated = await store.updateCafeCredentials(cafe.id, {
        owner_user: ownerUser || null,
        owner_password: ownerPassword ? hashPassword(ownerPassword) : null,
        owner_pin: ownerPin ? session.hashPin(ownerPin) : null,
        staff_user: staffUser || null,
        staff_password: staffPassword ? hashPassword(staffPassword) : null,
        staff_pin: staffPin ? session.hashPin(staffPin) : null,
      });
      // A new owner PIN ends old owner sessions, so hand the owner a fresh one.
      let fresh = null;
      // A new owner PIN or password ends old owner sessions, so hand the owner a fresh one.
      if (ownerPin || ownerPassword) {
        const again = await store.getCafeBySlug(cafe.slug);
        fresh = session.issueToken({ slug: again.slug, role: "owner", storedPin: storedPinFor(again, "owner"), storedPassword: storedPasswordFor(again, "owner") });
      }
      res.json({
        ok: true,
        ownerUser: updated.owner_user,
        staffUser: updated.staff_user,
        ...(fresh ? { token: fresh.token, expiresAt: fresh.expiresAt } : {}),
      });
    })
  );

  app.get(
    "/cafes/:slug/credentials",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      res.json({
        ownerUser: cafe.owner_user || "",
        staffUser: cafe.staff_user || "",
        // never return password hashes
      });
    })
  );

  // AI menu photo scanner (owner only). Returns draft items; saves nothing.
  app.post(
    "/cafes/:slug/menu/scan",
    (req, res, next) => rateLimitScan(req, res, next),
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const r = await scanMenuImage(req.body || {});
      if (!r.ok) return sendError(res, r.status, r.code, r.message);
      res.json({ items: r.items, model: r.model });
    })
  );

  const routeDeps = {
    CALL_KINDS,
    buildReport,
    categorySchema,
    cleanIncludes,
    fromZod,
    itemCost,
    itemSchema,
    localDayStart,
    mapCategory,
    mapItem,
    nid,
    ordersCsv,
    parseCost,
    rateLimitOrders,
    requireOwner,
    requireStaff,
    resolveItemModifiersAndFlags,
    sendError,
    serializeModifiers,
    wrap,
  };

  require("./routes/menu").register(app, store, routeDeps);

  app.get(
    "/cafes/:slug/orders",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      // ?since=<ms>: only orders changed after then (the staff board polls with this).
      // ?from=<ms>: only orders placed after then. ?limit=<n>: newest n.
      const since = Number(req.query.since) || 0;
      const from = Number(req.query.from) || 0;
      const limit = Number(req.query.limit) || 0;
      const serverTime = Date.now();
      const rows = (await store.listOrders(cafe.id, { since, from, limit })).map(mapOrder);
      res.set("X-Server-Time", String(serverTime));
      res.json(rows);
    })
  );

  app.post(
    "/cafes/:slug/orders",
    (req, res, next) => rateLimitOrders(req, res, next),
    wrap(async (req, res) => {
      const cafe = await store.getCafeBySlug(req.params.slug);
      if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");

      // A retry of an order that already reached us returns that order, never a second one.
      const clientKey =
        typeof req.body?.clientKey === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(req.body.clientKey)
          ? req.body.clientKey
          : null;
      if (clientKey) {
        const existing = await store.getOrderByClientKey(cafe.id, clientKey);
        if (existing) {
          // Same key, same order: a retry. Same key with a different order is refused,
          // so a reused key can't hand back (or hide) someone else's order.
          if (!sameOrderPayload(existing, req.body || {})) {
            return sendError(res, 409, "IDEMPOTENCY_CONFLICT", "This order key was already used for a different order");
          }
          return res.status(200).json(mapOrder(existing));
        }
      }

      const orderingOn =
        cafe.ordering_enabled === undefined || cafe.ordering_enabled === null
          ? true
          : !!cafe.ordering_enabled;
      if (!orderingOn) return sendError(res, 403, "ORDERING_PAUSED", "Ordering paused — please call staff");

      const lastCallOn = !!Number(cafe.last_call_enabled || 0);
      const endsAt =
        cafe.last_call_ends_at === undefined || cafe.last_call_ends_at === null || cafe.last_call_ends_at === ""
          ? null
          : Number(cafe.last_call_ends_at);
      // A last call closes ordering only until the next day (10 hours after it ends),
      // so one left on overnight doesn't keep the cafe closed. The app uses the same rule.
      const LAST_CALL_HOLD_MS = 10 * 60 * 60 * 1000;
      if (lastCallOn && endsAt && endsAt <= Date.now() && Date.now() - endsAt < LAST_CALL_HOLD_MS) {
        const msg =
          (cafe.last_call_message && String(cafe.last_call_message).trim()) ||
          "Last call — kitchen is closed for new orders";
        return sendError(res, 403, "LAST_CALL_ENDED", msg);
      }

      const parsed = placeOrderSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const b = parsed.data;
      const rawTable = String(b.table ?? b.table_no ?? "01");
      const tableNumber = Number(rawTable);
      if (!/^\d{1,3}$/.test(rawTable) || !Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > Math.max(1, Number(cafe.table_count) || 8)) {
        return sendError(res, 400, "VALIDATION_ERROR", "Choose a valid table number");
      }
      const lines = b.items;
      if (lines.length > MAX_ORDER_LINES) {
        return sendError(res, 400, "VALIDATION_ERROR", "An order can have at most " + MAX_ORDER_LINES + " lines");
      }
      for (const line of lines) {
        if (line.qty !== undefined && line.qty !== null && line.qty !== "") {
          const q = Number(line.qty);
          if (!Number.isInteger(q) || q < 1 || q > MAX_LINE_QTY) {
            return sendError(res, 400, "VALIDATION_ERROR", "Quantity must be a whole number from 1 to " + MAX_LINE_QTY);
          }
        }
      }

      const pricedLines = [];
      const lineCategories = [];
      const prepList = [];
      for (const line of lines) {
        const itemId = line.itemId || line.item_id;
        if (!itemId) return sendError(res, 400, "VALIDATION_ERROR", "itemId required on each line");
        const row = await store.getItem(itemId, cafe.id);
        if (!row || row.active === 0 || row.active === false) {
          return sendError(res, 400, "ITEM_UNAVAILABLE", "Item not found or inactive");
        }
        if (row.available === 0 || row.available === false) {
          return sendError(res, 400, "SOLD_OUT", `${row.name || "Item"} is sold out`);
        }
        try {
          pricedLines.push(priceLine(row, line, cafe));
        } catch (e) {
          if (e && e.code === "OPTION_RULES") return sendError(res, 400, "VALIDATION_ERROR", e.message);
          throw e;
        }
        prepList.push(row.prep_minutes);
        lineCategories.push(String(row.category_id ?? ""));
      }

      // Server recomputes — client subtotal/tax/total/unitPrice ignored
      const base = recomputeOrder(pricedLines, cafe, prepList);
      const offer = await offers.pickOffer(store, cafe, {
        promoCode: b.promoCode,
        useReward: b.useReward === true,
        phone: b.phone,
        subtotal: base.subtotal,
        lines: pricedLines,
        lineCategories,
        now: Date.now(),
      });
      if (offer.error) return sendError(res, 400, "OFFER_INVALID", offer.error);
      const priced = offers.applyDiscount(base, offer.discount);
      // Optional compatibility-safe quote assertion; old clients still work.
      // Never consume a coupon or create an order when the reviewed total changed.
      if (b.expectedTotal !== undefined && Math.round(b.expectedTotal * 100) !== Math.round(priced.total * 100)) {
        return sendError(res, 409, "PRICE_CHANGED", "The menu or offer price changed. Review the refreshed order total before ordering.");
      }
      if (offer.promoId && !(await offers.usePromo(store, offer.promoId))) {
        return sendError(res, 400, "OFFER_INVALID", "That code has been used up");
      }
      const clientWait = Number(b.estimatedWait || b.estimated_wait);
      const wait = Number.isFinite(clientWait) && clientWait > 0
        ? Math.max(priced.estimatedWait, Math.min(120, clientWait))
        : priced.estimatedWait;

      const prefix = orderPrefix(cafe.slug);
      let id = null;
      {
        // 8 characters from a 31-letter alphabet (~40 bits) instead of a 4-digit
        // number, so order ids can't be walked through. Same "XX-..." shape as before.
        for (let i = 0; i < 8; i++) {
          const candidate = `${prefix}-${randomOrderSuffix(8)}`;
          if (!(await store.orderIdExists(candidate))) {
            id = candidate;
            break;
          }
        }
        if (!id) id = `${prefix}-${randomOrderSuffix(12)}`;
      }

      const now = Date.now();
      const tableNo = String(tableNumber).padStart(2, "0");
      const diningRaw = String(b.diningOption || b.dining_option || "dine_in").toLowerCase();
      const diningOption = diningRaw === "takeaway" || diningRaw === "take_away" ? "takeaway" : "dine_in";
      // Always mint confirm code server-side (ignore client-supplied to avoid collisions / guessing)
      const confirmCode = genConfirmCode();

      let row;
      try {
        row = await store.createOrder({
        id,
        client_key: clientKey,
        cafe_id: cafe.id,
        table_no: tableNo,
        guest_name: (b.guestName || b.guest_name || "Guest").trim() || "Guest",
        phone: (b.phone || "").trim(),
        notes: (b.notes || "").trim(),
        items: priced.lines,
        subtotal: priced.subtotal,
        tax: priced.tax,
        tax_name: priced.taxName,
        tax_rate: priced.taxRate,
        total: priced.total,
        status: "new",
        estimated_wait: Math.max(2, wait),
        confirm_code: confirmCode,
        dining_option: diningOption,
        created_at: now,
        updated_at: now,
      });
      } catch (e) {
        // Two copies of the same retry raced each other: hand back the one that won.
        if (clientKey) {
          const existing = await store.getOrderByClientKey(cafe.id, clientKey);
          if (existing) return res.status(200).json(mapOrder(existing));
        }
        throw e;
      }
      if (offer.discount || offers.phoneKey(b.phone)) {
        await offers.saveOrderOffer(store, row.id, cafe.id, {
          discount: offer.discount,
          promoCode: offer.promoCode,
          rewardUsed: offer.rewardUsed,
          phone: b.phone,
        });
        row = { ...row, discount: offer.discount, promo_code: offer.promoCode || null, reward_used: offer.rewardUsed ? 1 : 0 };
      }
      const phoneDigits = String(b.phone || "").replace(/\D/g, "");
      if (b.whatsappOptIn === true && phoneDigits.length >= 10) {
        await store.setWhatsappOptIn(row.id, cafe.id, true);
        row = { ...row, whatsapp_opt_in: 1 };
      }
      if (diningOption === "dine_in" && tabs.payAtEndOn(cafe)) {
        const tab = await tabs.attachToTab(store, cafe, row.id, tableNo, now);
        if (tab) row = { ...row, tab_id: tab.id, tab_code: tab.code };
      }
      const acceptOn = cafe.accept_orders === undefined || cafe.accept_orders === null ? true : !!Number(cafe.accept_orders);
      if (!acceptOn) row = (await store.acceptOrder(row.id, cafe.id, "auto", now)) || row;
      res.status(201).json(mapOrder(row));
    })
  );

  /**
   * Guest confirm code check with a per-order try limit, so codes can't be guessed.
   * Returns "ok", "none" (no code given), "bad" or "locked".
   */
  async function checkConfirm(row, cafeId, code) {
    if (!code) return "none";
    if ((Number(row.confirm_tries) || 0) >= CONFIRM_MAX_TRIES) return "locked";
    if (safeEqualStr(code.toUpperCase(), String(row.confirm_code || "").toUpperCase())) return "ok";
    const tries = await store.bumpConfirmTries(row.id, cafeId);
    return tries >= CONFIRM_MAX_TRIES ? "locked" : "bad";
  }

  /** Two people tapped at once: the first tap won, this one changes nothing. */
  function orderChanged(res) {
    return sendError(res, 409, "ORDER_CHANGED", "Someone just updated this order. Refresh to see where it is.");
  }

  app.patch(
    "/cafes/:slug/orders/:id",
    wrap(async (req, res) => {
      const cafe = await store.getCafeBySlug(req.params.slug);
      if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
      const row = await store.getOrder(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "ORDER_NOT_FOUND", "Order not found");
      const parsed = patchOrderSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const body = parsed.data;
      const now = Date.now();
      const current = String(row.status || "new");

      const hasStaffCreds = !!(session.bearerToken(req) || req.header("X-Staff-Pin"));
      let staff = null;
      if (hasStaffCreds) {
        staff = await checkRole(store, req, cafe, "staff");
        if (!staff.ok && staff.code === "PIN_LOCKED") return sendError(res, staff.status, staff.code, staff.message);
      }
      const okStaff = !!(staff && staff.ok);

      // Undo: staff only, back one step, within a minute.
      if (body.undo) {
        if (!okStaff) return sendError(res, 401, "INVALID_STAFF_PIN", "Staff sign-in required");
        const prev = String(row.prev_status || "");
        const statusAt = Number(row.status_at) || 0;
        if (row.tab_id && current === "paid") {
          return sendError(res, 409, "TAB_ORDER", "This order was paid with its table's bill. Undo it on the bill.");
        }
        if (!prev || now - statusAt > UNDO_WINDOW_MS) {
          return sendError(res, 409, "UNDO_EXPIRED", "Too late to undo. Ask the owner to fix it.");
        }
        const updated = await store.setOrderStatus(row.id, cafe.id, {
          status: prev,
          prev_status: "",
          status_at: now,
          cancel_reason: prev === "cancelled" ? row.cancel_reason : "",
          cancelled_by: prev === "cancelled" ? row.cancelled_by : "",
          updated_at: now,
          ...clearStamps(current),
        }, current);
        if (!updated) return orderChanged(res);
        return res.json(mapOrder(updated));
      }

      // Accept: staff confirm a new order is real before the kitchen starts it.
      if (body.accept) {
        if (!okStaff) {
          if (hasStaffCreds) return sendError(res, staff.status, staff.code, staff.message);
          return sendError(res, 401, "INVALID_STAFF_PIN", "Staff sign-in required");
        }
        if (Number(row.accepted_at)) return res.json(mapOrder(row));
        if (current !== "new") return orderChanged(res);
        const accepted = await store.acceptOrder(row.id, cafe.id, staff.role || "staff", now);
        if (!accepted) return orderChanged(res);
        return res.json(mapOrder(accepted));
      }

      const next = body.status;
      if (next === current) {
        // Asking for the status the order already has changes nothing, but the reply
        // holds guest details and codes, so it needs the same sign-in as reading the order.
        if (okStaff) return res.json(mapOrder(row));
        const code = String(body.confirm || body.confirmCode || body.confirm_code || req.query.confirm || "").trim();
        const c = await checkConfirm(row, cafe.id, code);
        if (c === "ok") return res.json(mapOrder(row));
        if (c === "locked") return sendError(res, 403, "CONFIRM_LOCKED", "Too many wrong codes. Please ask staff.");
        if (hasStaffCreds) return sendError(res, staff.status, staff.code, staff.message);
        return sendError(res, 401, "ORDER_AUTH_REQUIRED", "Provide confirm code or staff sign-in");
      }
      if (current === "cancelled" || current === "paid") {
        return sendError(res, 409, "ORDER_CLOSED", "This order is already closed");
      }

      if (next === "cancelled") {
        let by = "";
        if (okStaff) {
          by = "staff";
        } else {
          const code = String(body.confirm || body.confirmCode || body.confirm_code || req.query.confirm || "").trim();
          const c = await checkConfirm(row, cafe.id, code);
          if (c === "locked") return sendError(res, 403, "CONFIRM_LOCKED", "Too many wrong codes. Please ask staff.");
          if (c !== "ok") {
            return sendError(res, 401, "ORDER_AUTH_REQUIRED", hasStaffCreds ? staff.message : "Provide confirm code or staff sign-in");
          }
          // A guest can only cancel before paying; after that, staff handle it (and any refund).
          if (current !== "new") {
            return sendError(res, 403, "CANCEL_NOT_ALLOWED", "Your order is already being made. Please ask staff.");
          }
          by = "guest";
        }
        const reason = String(body.reason || "").trim().slice(0, 200) || (by === "guest" ? "Cancelled by guest" : "Cancelled by staff");
        const updated = await store.setOrderStatus(row.id, cafe.id, {
          status: "cancelled",
          prev_status: current,
          status_at: now,
          cancel_reason: reason,
          cancelled_by: by,
          updated_at: now,
          ...statusStamps("cancelled", now),
        }, current);
        if (!updated) return orderChanged(res);
        return res.json(mapOrder(updated));
      }

      if (!okStaff) {
        if (hasStaffCreds) return sendError(res, staff.status, staff.code, staff.message);
        return sendError(res, 401, "INVALID_STAFF_PIN", "Staff sign-in required");
      }
      if (row.tab_id && next === "paid") {
        return sendError(res, 409, "TAB_ORDER", "This order is on its table's bill. Close the bill when the table pays.");
      }
      // Orders only move forward; a slip is fixed with undo.
      if (STATUS_ORDER.indexOf(next) <= STATUS_ORDER.indexOf(current)) {
        return sendError(res, 409, "STATUS_BACKWARD", "Orders only move forward. Use undo within a minute.");
      }
      // Skipping a step (e.g. new straight to ready) still records that payment was taken.
      const stamps = {};
      // Moving a new order on also accepts it.
      if (!Number(row.accepted_at)) {
        stamps.accepted_at = now;
        stamps.accepted_by = staff.role || "staff";
      }
      for (const s of STATUS_ORDER.slice(STATUS_ORDER.indexOf(current) + 1, STATUS_ORDER.indexOf(next) + 1)) {
        Object.assign(stamps, statusStamps(s, now, { paymentMethod: body.paymentMethod, by: staff.role || "staff", onTab: !!row.tab_id }));
      }
      const updated = await store.setOrderStatus(row.id, cafe.id, {
        status: next,
        prev_status: current,
        status_at: now,
        cancel_reason: "",
        cancelled_by: "",
        updated_at: now,
        ...stamps,
      }, current);
      if (!updated) return orderChanged(res);
      // Payment taken: the order gets its GST bill number now. A table bill gets one number when it closes.
      if (current === "new" && !row.tab_id) {
        await store.assignInvoiceNo(row.id, cafe.id, cafe.slug, now);
        return res.json(mapOrder(await store.getOrder(row.id, cafe.id)));
      }
      res.json(mapOrder(updated));
    })
  );

  /** Kept for older apps: an order is never erased, it's cancelled and kept on record. */
  app.delete(
    "/cafes/:slug/orders/:id",
    wrap(async (req, res) => {
      const cafe = await requireStaff(store, req, res, req.params.slug);
      if (!cafe) return;
      const row = await store.getOrder(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "ORDER_NOT_FOUND", "Order not found");
      const current = String(row.status || "new");
      if (current !== "cancelled" && current !== "paid") {
        const now = Date.now();
        await store.setOrderStatus(row.id, cafe.id, {
          status: "cancelled",
          prev_status: current,
          status_at: now,
          cancel_reason: "Removed by staff",
          cancelled_by: "staff",
          updated_at: now,
          ...statusStamps("cancelled", now),
        }, current);
      }
      res.json({ ok: true, kept: true });
    })
  );

  app.get(
    "/cafes/:slug/orders/:id",
    wrap(async (req, res) => {
      const cafe = await store.getCafeBySlug(req.params.slug);
      if (!cafe) return sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
      const row = await store.getOrder(req.params.id, cafe.id);
      if (!row) return sendError(res, 404, "ORDER_NOT_FOUND", "Order not found");

      if (session.bearerToken(req) || req.header("X-Staff-Pin")) {
        const staff = await checkRole(store, req, cafe, "staff");
        if (staff.ok) return res.json(mapOrder(row));
        return sendError(res, staff.status, staff.code, staff.message);
      }
      const c = await checkConfirm(row, cafe.id, String(req.query.confirm || "").trim());
      if (c === "locked") return sendError(res, 403, "CONFIRM_LOCKED", "Too many wrong codes. Please ask staff.");
      if (c !== "ok") return sendError(res, 401, "ORDER_AUTH_REQUIRED", "Provide ?confirm= code or staff sign-in");
      res.json(mapOrder(row));
    })
  );

  require("./routes/calls").register(app, store, routeDeps);

  tabs.register(app, store, { ...routeDeps, checkRole, mapOrder, safeEqualStr, rateLimitBill, session });

  require("./routes/reports").register(app, store, routeDeps);

  app.post(
    "/cafes/:slug/restore-demo",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      try {
        await resetCafe(cafe.slug);
        await store.touchCafe(cafe.id);
        const refreshed = await store.getCafeBySlug(cafe.slug);
        const categories = (await store.listCategories(refreshed.id)).map(mapCategory);
        const items = (await store.listItems(refreshed.id, { activeOnly: true })).map(mapItem);
        res.json({ ok: true, cafe: mapCafe(refreshed), categories, items });
      } catch (e) {
        const status = e && e.status ? e.status : 500;
        sendError(res, status, "RESTORE_FAILED", e.message || "Restore failed");
      }
    })
  );

  app.use((_req, res) => sendError(res, 404, "NOT_FOUND", "Not found"));

  // Final error middleware (after wrap() rejections)
  app.use((err, _req, res, _next) => {
    console.error("API request failed", { status: Number(err.status || 500), code: String(err.code || "INTERNAL") });
    if (res.headersSent) return;
    const status = err.status || err.statusCode || 500;
    sendError(res, status, status >= 500 ? "INTERNAL" : (err.code || "INTERNAL"), status >= 500 ? "Internal error" : (err.message || "Request failed"));
  });

  cachedApp = app;
  return app;
}

async function main() {
  const app = await createApp();
  app.listen(PORT, () => {
    console.log(`Cafes API listening on http://localhost:${PORT}`);
    console.log(`Health: GET /health · Cafes: GET /cafes · Demo: GET /cafes/velvet-bean`);
  });
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { createApp, mapOrder };
