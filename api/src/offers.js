/**
 * Offers that bring guests back: promo codes and a phone-based stamp card.
 *
 * - Promo codes: the owner makes codes (percent or flat off, minimum bill,
 *   use limit, end date). Guests type one at checkout; the server checks it
 *   and works out the discount. Uses are counted so the owner sees which
 *   code brought sales.
 * - Stamp card: every paid order with a mobile number earns one stamp.
 *   When a guest has `stamps_goal` stamps, their next order can take the
 *   cheapest item free (up to `reward_max`, if set).
 *
 * Discounts come off before tax, as GST rules expect, and only one offer
 * applies to an order.
 */
const { z } = require("zod");
const { sendError, fromZod } = require("./errors");
const { roundMoney, computeTax } = require("./pricing");

const PAID_STATUSES = ["preparing", "ready", "paid"];

/** Last 10 digits of a mobile number, or "" if it is too short to be one. */
function phoneKey(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
}

function normCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

const promoSchema = z.object({
  code: z
    .string()
    .trim()
    .transform(normCode)
    .refine((v) => /^[A-Z0-9_-]{3,20}$/.test(v), "Use 3 to 20 letters or digits"),
  kind: z.enum(["percent", "flat"]),
  value: z.number().positive(),
  minSubtotal: z.number().min(0).optional(),
  maxUses: z.number().int().min(0).max(1_000_000).optional(),
  endsAt: z.union([z.number().int().min(0), z.null()]).optional(),
  active: z.boolean().optional(),
});

const promoPatchSchema = z.object({
  active: z.boolean().optional(),
  maxUses: z.number().int().min(0).max(1_000_000).optional(),
  endsAt: z.union([z.number().int().min(0), z.null()]).optional(),
});

function mapPromo(row) {
  return {
    id: String(row.id),
    code: row.code,
    kind: row.kind,
    value: Number(row.value) || 0,
    minSubtotal: Number(row.min_subtotal) || 0,
    maxUses: Number(row.max_uses) || 0,
    uses: Number(row.uses) || 0,
    endsAt: Number(row.ends_at) || 0,
    active: !!Number(row.active),
    createdAt: Number(row.created_at) || 0,
  };
}

function promoLabel(p) {
  return p.kind === "percent" ? `${p.code}: ${Number(p.value)}% off` : `${p.code}: ${Number(p.value)} off`;
}

/** Why a code can't be used now, or "" if it can. */
function promoProblem(row, subtotal, now) {
  if (!row || !Number(row.active)) return "That code isn't valid here";
  if (Number(row.ends_at) && now > Number(row.ends_at)) return "That code has ended";
  if (Number(row.max_uses) && Number(row.uses) >= Number(row.max_uses)) return "That code has been used up";
  if (subtotal < (Number(row.min_subtotal) || 0)) return `Add a little more: this code needs a bill of ${Number(row.min_subtotal)}`;
  return "";
}

function promoDiscount(row, subtotal) {
  const v = Number(row.value) || 0;
  const d = row.kind === "percent" ? roundMoney((subtotal * Math.min(v, 100)) / 100) : roundMoney(v);
  return Math.max(0, Math.min(d, subtotal));
}

/** Stamps a phone has right now, and whether a free item is ready. */
async function stampState(store, cafe, key) {
  const goal = Number(cafe.stamps_goal) || 0;
  if (!goal || !key) return { goal, stamps: 0, rewardReady: false };
  // Paid orders earn stamps. A free item counts as used from the moment it is
  // ordered (even before paying), so one reward can't be claimed twice.
  const inPaid = PAID_STATUSES.map(() => "?").join(", ");
  const rows = await store.offersDb.all(
    `SELECT COALESCE(SUM(CASE WHEN status IN (${inPaid}) THEN 1 ELSE 0 END), 0) AS n,
            COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN reward_used ELSE 0 END), 0) AS used
       FROM orders WHERE cafe_id = ? AND phone_key = ?`,
    [...PAID_STATUSES, cafe.id, key]
  );
  const earned = Number(rows[0]?.n) || 0;
  const used = Number(rows[0]?.used) || 0;
  const stamps = Math.max(0, earned - used * goal);
  return { goal, stamps, rewardReady: stamps >= goal };
}

/** Minutes since local midnight and weekday (0 Sunday) at a time, in India. */
function localClock(now, tzOffsetMin = 330) {
  const d = new Date(now + tzOffsetMin * 60 * 1000);
  return { minutes: d.getUTCHours() * 60 + d.getUTCMinutes(), day: d.getUTCDay() };
}

function hhmm(s) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(s || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Whether the cafe's happy hour is on now. A window past midnight (22:00 to 01:00) works. */
function happyHourOn(cafe, now) {
  const pct = Number(cafe.hh_percent) || 0;
  if (pct <= 0) return false;
  const from = hhmm(cafe.hh_from || "16:00");
  const to = hhmm(cafe.hh_to || "18:00");
  if (from === null || to === null || from === to) return false;
  const days = cafe.hh_days === undefined || cafe.hh_days === null ? "12345" : String(cafe.hh_days);
  const { minutes, day } = localClock(now);
  if (from < to) return days.includes(String(day)) && minutes >= from && minutes < to;
  // Past midnight: the part after midnight belongs to the day before.
  if (minutes >= from) return days.includes(String(day));
  if (minutes < to) return days.includes(String((day + 6) % 7));
  return false;
}

/** Happy hour discount on the lines it covers (all, or one category). */
function happyHourDiscount(cafe, lines, lineCategories, now) {
  if (!happyHourOn(cafe, now)) return 0;
  const cat = cafe.hh_category ? String(cafe.hh_category) : "";
  let base = 0;
  lines.forEach((l, i) => {
    if (!cat || String((lineCategories || [])[i] ?? "") === cat) base += (Number(l.unitPrice) || 0) * (Number(l.qty) || 0);
  });
  return roundMoney((base * (Number(cafe.hh_percent) || 0)) / 100);
}

/**
 * Works out the one offer for an order. Returns { discount, promoCode, promoId,
 * rewardUsed, error }. `error` is a guest-facing message when a code was typed
 * but can't be used.
 */
async function pickOffer(store, cafe, { promoCode, useReward, phone, subtotal, lines, lineCategories, now }) {
  const none = { discount: 0, promoCode: "", promoId: null, rewardUsed: false, error: "" };
  const hh = Math.min(subtotal, happyHourDiscount(cafe, lines, lineCategories, now));
  const happy = hh > 0 ? { ...none, discount: hh, promoCode: HAPPY_HOUR } : none;
  if (useReward) {
    const st = await stampState(store, cafe, phoneKey(phone));
    if (!st.rewardReady) return { ...none, error: "No free item is ready for this number yet" };
    const cheapest = Math.min(...lines.map((l) => Number(l.unitPrice) || 0));
    const cap = Number(cafe.reward_max) || 0;
    const discount = Math.max(0, Math.min(cap > 0 ? Math.min(cheapest, cap) : cheapest, subtotal));
    return { ...none, discount: roundMoney(discount), rewardUsed: true };
  }
  const code = normCode(promoCode);
  if (!code) return happy;
  const rows = await store.offersDb.all("SELECT * FROM promo_codes WHERE cafe_id = ? AND code = ?", [cafe.id, code]);
  const row = rows[0];
  const problem = promoProblem(row, subtotal, now);
  if (problem) return { ...none, error: problem };
  const viaCode = promoDiscount(row, subtotal);
  // One offer per order: the guest gets whichever saves more.
  if (happy.discount > viaCode) return happy;
  return { ...none, discount: viaCode, promoCode: code, promoId: row.id };
}

/** Totals after a discount: tax is charged on what the guest pays for. */
function applyDiscount(priced, discount) {
  if (!discount) return { ...priced, discount: 0 };
  const taxable = roundMoney(priced.subtotal - discount);
  const tax = computeTax(taxable, priced.taxRate);
  return { ...priced, discount, tax, total: roundMoney(taxable + tax) };
}

/** Counts one use; false if the code ran out in the meantime. */
async function usePromo(store, promoId) {
  const changed = await store.offersDb.run(
    "UPDATE promo_codes SET uses = uses + 1 WHERE id = ? AND active = 1 AND (max_uses = 0 OR uses < max_uses)",
    [promoId]
  );
  return changed > 0;
}

async function saveOrderOffer(store, orderId, cafeId, { discount, promoCode, rewardUsed, phone }) {
  await store.offersDb.run(
    "UPDATE orders SET discount = ?, promo_code = ?, reward_used = ?, phone_key = ? WHERE id = ? AND cafe_id = ?",
    [discount || 0, promoCode || null, rewardUsed ? 1 : 0, phoneKey(phone) || null, orderId, cafeId]
  );
}

function registerOfferRoutes(app, store, { wrap, requireOwner, rateLimit }) {
  async function guestCafe(req, res) {
    const cafe = await store.getCafeBySlug(req.params.slug);
    if (!cafe) {
      sendError(res, 404, "CAFE_NOT_FOUND", "Cafe not found");
      return null;
    }
    return cafe;
  }

  app.get(
    "/cafes/:slug/promos",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const rows = await store.offersDb.all("SELECT * FROM promo_codes WHERE cafe_id = ? ORDER BY created_at DESC", [cafe.id]);
      res.json(rows.map(mapPromo));
    })
  );

  app.post(
    "/cafes/:slug/promos",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = promoSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const p = parsed.data;
      if (p.kind === "percent" && p.value > 90) return sendError(res, 400, "VALIDATION_ERROR", "Keep percent codes at 90% or less");
      const dup = await store.offersDb.all("SELECT id FROM promo_codes WHERE cafe_id = ? AND code = ?", [cafe.id, p.code]);
      if (dup.length) return sendError(res, 409, "PROMO_EXISTS", "You already have a code with that name");
      const now = Date.now();
      await store.offersDb.run(
        `INSERT INTO promo_codes (cafe_id, code, kind, value, min_subtotal, max_uses, uses, active, ends_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [cafe.id, p.code, p.kind, p.value, p.minSubtotal || 0, p.maxUses || 0, p.active === false ? 0 : 1, p.endsAt || 0, now]
      );
      const rows = await store.offersDb.all("SELECT * FROM promo_codes WHERE cafe_id = ? AND code = ?", [cafe.id, p.code]);
      res.status(201).json(mapPromo(rows[0]));
    })
  );

  app.patch(
    "/cafes/:slug/promos/:id",
    wrap(async (req, res) => {
      const cafe = await requireOwner(store, req, res, req.params.slug);
      if (!cafe) return;
      const parsed = promoPatchSchema.safeParse(req.body || {});
      if (!parsed.success) return fromZod(res, parsed.error);
      const p = parsed.data;
      const sets = [];
      const args = [];
      if (p.active !== undefined) (sets.push("active = ?"), args.push(p.active ? 1 : 0));
      if (p.maxUses !== undefined) (sets.push("max_uses = ?"), args.push(p.maxUses));
      if (p.endsAt !== undefined) (sets.push("ends_at = ?"), args.push(p.endsAt || 0));
      if (sets.length) {
        await store.offersDb.run(`UPDATE promo_codes SET ${sets.join(", ")} WHERE id = ? AND cafe_id = ?`, [
          ...args,
          Number(req.params.id),
          cafe.id,
        ]);
      }
      const rows = await store.offersDb.all("SELECT * FROM promo_codes WHERE id = ? AND cafe_id = ?", [Number(req.params.id), cafe.id]);
      if (!rows[0]) return sendError(res, 404, "PROMO_NOT_FOUND", "Code not found");
      res.json(mapPromo(rows[0]));
    })
  );

  // Guest checks a code before ordering. The order route checks it again.
  app.post(
    "/cafes/:slug/promos/check",
    (req, res, next) => rateLimit(req, res, next),
    wrap(async (req, res) => {
      const cafe = await guestCafe(req, res);
      if (!cafe) return;
      const code = normCode(req.body?.code);
      const subtotal = Math.max(0, Number(req.body?.subtotal) || 0);
      if (!code) return sendError(res, 400, "VALIDATION_ERROR", "Enter a code");
      const rows = await store.offersDb.all("SELECT * FROM promo_codes WHERE cafe_id = ? AND code = ?", [cafe.id, code]);
      const problem = promoProblem(rows[0], subtotal, Date.now());
      if (problem) return sendError(res, 400, "PROMO_INVALID", problem);
      res.json({ code, label: promoLabel(rows[0]), discount: promoDiscount(rows[0], subtotal) });
    })
  );

  // Guest sees their stamps. Shows only a count, never past orders.
  app.get(
    "/cafes/:slug/stamps",
    (req, res, next) => rateLimit(req, res, next),
    wrap(async (req, res) => {
      const cafe = await guestCafe(req, res);
      if (!cafe) return;
      const st = await stampState(store, cafe, phoneKey(req.query.phone));
      res.json({ ...st, rewardMax: Number(cafe.reward_max) || 0 });
    })
  );
}

const HAPPY_HOUR = "HAPPY HOUR";

module.exports = {
  HAPPY_HOUR,
  happyHourOn,
  happyHourDiscount,
  phoneKey,
  normCode,
  pickOffer,
  applyDiscount,
  usePromo,
  saveOrderOffer,
  stampState,
  registerOfferRoutes,
};
