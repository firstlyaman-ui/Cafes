const { z } = require("zod");

const modifierOptionSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  price: z.union([z.number(), z.string()]).optional(),
}).passthrough();

const modifierGroupSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  required: z.boolean().optional(),
  max: z.union([z.number(), z.string()]).optional(),
  options: z.array(modifierOptionSchema).optional(),
}).passthrough();

const createCafeSchema = z.object({
  name: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  tagline: z.string().optional(),
  accentColor: z.string().optional(),
  accent_color: z.string().optional(),
  hours: z.string().optional(),
  address: z.string().optional(),
  tableCount: z.union([z.number(), z.string()]).optional(),
  table_count: z.union([z.number(), z.string()]).optional(),
  cashOnly: z.boolean().optional(),
  cash_only: z.union([z.number(), z.boolean()]).optional(),
  currency: z.enum(["USD", "INR", "NPR"]).optional(),
  country: z.string().max(8).optional(),
  taxName: z.string().max(64).optional(),
  tax_name: z.string().max(64).optional(),
  taxRate: z.union([z.number(), z.string()]).optional(),
  tax_rate: z.union([z.number(), z.string()]).optional(),
  altMilkPrice: z.union([z.number(), z.string()]).optional(),
  alt_milk_price: z.union([z.number(), z.string()]).optional(),
  extraShotPrice: z.union([z.number(), z.string()]).optional(),
  extra_shot_price: z.union([z.number(), z.string()]).optional(),
  ownerPin: z.string().min(4).optional(),
  owner_pin: z.string().min(4).optional(),
  staffPin: z.string().min(4).optional(),
  staff_pin: z.string().min(4).optional(),
  /** Required by the route: 8+ characters, not the demo password. */
  ownerPassword: z.string().max(128).optional(),
  owner_password: z.string().max(128).optional(),
  staffPassword: z.string().max(128).optional(),
  staff_password: z.string().max(128).optional(),
  ownerUser: z.string().max(64).optional(),
  owner_user: z.string().max(64).optional(),
  staffUser: z.string().max(64).optional(),
  staff_user: z.string().max(64).optional(),
  orderingEnabled: z.boolean().optional(),
  ordering_enabled: z.union([z.number(), z.boolean()]).optional(),
}).refine((b) => !!(b.slug || b.name), { message: "slug or name required" })
  .refine((b) => !!(b.ownerPin || b.owner_pin), { message: "ownerPin required" })
  .refine((b) => !!(b.staffPin || b.staff_pin), { message: "staffPin required" });

const patchCafeSchema = z.object({
  name: z.string().optional(),
  tagline: z.string().optional(),
  accentColor: z.string().optional(),
  accent_color: z.string().optional(),
  hours: z.string().optional(),
  address: z.string().optional(),
  tableCount: z.union([z.number(), z.string()]).optional(),
  table_count: z.union([z.number(), z.string()]).optional(),
  cashOnly: z.boolean().optional(),
  cash_only: z.union([z.number(), z.boolean()]).optional(),
  currency: z.enum(["USD", "INR", "NPR"]).optional(),
  country: z.string().max(8).optional(),
  taxName: z.string().max(64).optional(),
  tax_name: z.string().max(64).optional(),
  taxRate: z.union([z.number(), z.string()]).optional(),
  tax_rate: z.union([z.number(), z.string()]).optional(),
  altMilkPrice: z.union([z.number(), z.string()]).optional(),
  alt_milk_price: z.union([z.number(), z.string()]).optional(),
  extraShotPrice: z.union([z.number(), z.string()]).optional(),
  extra_shot_price: z.union([z.number(), z.string()]).optional(),
  orderingEnabled: z.boolean().optional(),
  ordering_enabled: z.union([z.number(), z.boolean()]).optional(),
  headerMessages: z.array(z.string()).optional(),
  header_messages: z.union([z.array(z.string()), z.string()]).optional(),
  guestStatusEnabled: z.boolean().optional(),
  guest_status_enabled: z.union([z.number(), z.boolean()]).optional(),
  lastCallEnabled: z.boolean().optional(),
  last_call_enabled: z.union([z.number(), z.boolean()]).optional(),
  lastCallMessage: z.string().max(280).optional(),
  last_call_message: z.string().max(280).optional(),
  lastCallEndsAt: z.union([z.number(), z.string(), z.null()]).optional(),
  last_call_ends_at: z.union([z.number(), z.string(), z.null()]).optional(),
  lastCallMinutes: z.union([z.number(), z.string()]).optional(),
  last_call_minutes: z.union([z.number(), z.string()]).optional(),
  // A UPI ID looks like name@bank. Empty string clears it.
  acceptOrders: z.boolean().optional(),
  // Dine-in guests pay once at the end of their visit, on one bill per table.
  payAtEnd: z.boolean().optional(),
  // Stamp card: 0 turns it off; otherwise paid orders needed for a free item.
  stampsGoal: z.number().int().min(0).max(30).optional(),
  // Most a free item can be worth; 0 means any item.
  rewardMax: z.number().min(0).max(100000).optional(),
  // Happy hour: percent off (0 turns it off), local times as HH:MM, days as digits 0 (Sunday) to 6.
  happyHour: z
    .object({
      percent: z.number().int().min(0).max(50),
      from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      days: z.string().regex(/^[0-6]{0,7}$/),
      categoryId: z.union([z.string().max(80), z.number()]).optional(),
    })
    .optional(),
  // 15-character GSTIN, e.g. 09AAACH7409R1ZZ. Empty string clears it.
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === "" || /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/.test(v), "Enter a 15-character GSTIN")
    .optional(),
  // 14-digit FSSAI licence number.
  fssai: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[0-9]{14}$/.test(v), "Enter the 14-digit FSSAI licence number")
    .optional(),
  reviewUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "Enter a link that starts with https://")
    .optional(),
  logoUrl: z
    .string()
    .trim()
    .max(2048)
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "Enter a link that starts with https://")
    .optional(),
  upiId: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === "" || /^[A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9]{1,40}$/.test(v), "Enter a UPI ID like name@okhdfcbank")
    .optional(),
}).passthrough();

const categorySchema = z.object({
  name: z.string().min(1).optional(),
  nameHi: z.string().max(120).optional(),
  sort: z.union([z.number(), z.string()]).optional(),
});

const itemSchema = z.object({
  id: z.string().optional(),
  categoryId: z.string().optional(),
  category_id: z.string().optional(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  nameHi: z.string().max(120).optional(),
  descriptionHi: z.string().max(500).optional(),
  // Combo: the items it includes. Empty list makes it a plain item.
  includes: z.array(z.union([z.string().max(80), z.number()])).max(8).optional(),
  price: z.union([z.number(), z.string()]).optional(),
  prepMinutes: z.union([z.number(), z.string()]).optional(),
  prep_minutes: z.union([z.number(), z.string()]).optional(),
  tags: z.array(z.string()).optional(),
  image: z.string().max(2048, "image URL too long").optional(),
  hasMilk: z.boolean().optional(),
  has_milk: z.union([z.boolean(), z.number()]).optional(),
  hasExtraShot: z.boolean().optional(),
  has_extra_shot: z.union([z.boolean(), z.number()]).optional(),
  modifiers: z.array(modifierGroupSchema).optional(),
  active: z.boolean().optional(),
  available: z.union([z.boolean(), z.number()]).optional(),
  /** What the item costs the cafe to make (owner only, never shown to guests). Null clears it. */
  cost: z.union([z.number(), z.string(), z.null()]).optional(),
}).passthrough();

const orderLineSchema = z.object({
  itemId: z.string().optional(),
  item_id: z.string().optional(),
  name: z.string().optional(),
  qty: z.union([z.number(), z.string()]).optional(),
  unitPrice: z.union([z.number(), z.string()]).optional(),
  milk: z.string().optional(),
  extraShot: z.union([z.boolean(), z.number()]).optional(),
  extra_shot: z.union([z.boolean(), z.number()]).optional(),
  selections: z.array(z.object({
    groupId: z.string().optional(),
    group_id: z.string().optional(),
    optionId: z.string().optional(),
    option_id: z.string().optional(),
  }).passthrough()).optional(),
}).passthrough();

const placeOrderSchema = z.object({
  /** Ignored: the server always picks the order number. */
  id: z.string().optional(),
  /** Same key on a retry returns the first order instead of making a second one. */
  clientKey: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/, "clientKey must be 8-64 letters, digits, - or _")
    .optional(),
  table: z.union([z.string(), z.number()]).optional(),
  table_no: z.union([z.string(), z.number()]).optional(),
  guestName: z.string().optional(),
  guest_name: z.string().optional(),
  phone: z.string().max(20).optional(),
  /** Only true when the guest ticked the WhatsApp offers box themselves. */
  whatsappOptIn: z.boolean().optional(),
  promoCode: z.string().max(30).optional(),
  useReward: z.boolean().optional(),
  notes: z.string().optional(),
  items: z.array(orderLineSchema).min(1, "items required"),
  subtotal: z.union([z.number(), z.string()]).optional(),
  tax: z.union([z.number(), z.string()]).optional(),
  expectedTotal: z.number().finite().nonnegative().optional(),
  total: z.union([z.number(), z.string()]).optional(),
  estimatedWait: z.union([z.number(), z.string()]).optional(),
  estimated_wait: z.union([z.number(), z.string()]).optional(),
  confirmCode: z.string().optional(),
  confirm_code: z.string().optional(),
  diningOption: z.string().optional(),
  dining_option: z.string().optional(),
});

const patchOrderSchema = z
  .object({
    status: z.enum(["new", "preparing", "ready", "paid", "cancelled"]).optional(),
    /** Staff only: put the order back to where it was, within a minute of the last change. */
    undo: z.boolean().optional(),
    /** Staff only: confirm a new order is real before the kitchen starts it. */
    accept: z.boolean().optional(),
    /** Why it was cancelled (staff); kept on the order. */
    reason: z.string().max(200).optional(),
    confirm: z.string().optional(),
    confirmCode: z.string().optional(),
    confirm_code: z.string().optional(),
    /** How the guest paid, recorded when staff take payment (new → preparing). */
    paymentMethod: z.enum(["cash", "upi", "card"]).optional(),
  })
  .refine((v) => v.undo === true || v.accept === true || !!v.status, { message: "status, accept or undo required", path: ["status"] });

const pinBodySchema = z.object({
  pin: z.string().min(1),
});

const loginSchema = z.object({
  role: z.enum(["owner", "staff"]),
  userId: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
  pin: z.string().min(4).max(12),
});

const credentialsSchema = z.object({
  ownerUser: z.string().min(1).max(64).optional(),
  owner_user: z.string().min(1).max(64).optional(),
  ownerPassword: z.string().min(1).max(128).optional(),
  owner_password: z.string().min(1).max(128).optional(),
  ownerPin: z.string().min(4).max(12).optional(),
  owner_pin: z.string().min(4).max(12).optional(),
  staffUser: z.string().min(1).max(64).optional(),
  staff_user: z.string().min(1).max(64).optional(),
  staffPassword: z.string().min(1).max(128).optional(),
  staff_password: z.string().min(1).max(128).optional(),
  staffPin: z.string().min(4).max(12).optional(),
  staff_pin: z.string().min(4).max(12).optional(),
});

module.exports = {
  createCafeSchema,
  patchCafeSchema,
  categorySchema,
  itemSchema,
  placeOrderSchema,
  patchOrderSchema,
  pinBodySchema,
  loginSchema,
  credentialsSchema,
};
