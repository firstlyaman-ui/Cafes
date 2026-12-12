
export interface ModifierOption {
  id: string;
  name: string;
  price: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  required?: boolean;
  max?: number;
  options: ModifierOption[];
}

export interface ModifierSelection {
  groupId: string;
  optionId: string;
}

export type DietaryTag = "popular" | "veg" | "vegan" | "gf" | "nonveg";

export type MilkOption = "whole" | "oat" | "almond" | "skim";

export type OrderStatus = "new" | "preparing" | "ready" | "paid" | "cancelled";

export type DietaryFilter = "all" | "veg" | "nonveg" | "vegan" | "gf";

export type CurrencyCode = "USD" | "INR" | "NPR";

export type DiningOption = "dine_in" | "takeaway";

/** A code the owner hands out, e.g. on Instagram or a flyer. */
export interface PromoCode {
  id: string;
  code: string;
  kind: "percent" | "flat";
  value: number;
  minSubtotal: number;
  maxUses: number;
  uses: number;
  endsAt: number;
  active: boolean;
  createdAt: number;
}

export interface CafeProfile {
  /** Stamp card: paid orders needed for a free item. 0 is off. */
  stampsGoal?: number;
  /** Most a free item can be worth. 0 means any item. */
  rewardMax?: number;
  happyHour?: HappyHour;
  /** UPI ID guests can pay to (India), like name@okhdfcbank. */
  upiId?: string;
  /** Item ids that sold most lately, for a Bestseller badge. */
  bestsellers?: string[];
  slug: string;
  name: string;
  tagline: string;
  accentColor: string;
  hours: string;
  tableCount: number;
  cashOnly: boolean;
  currency: CurrencyCode;
  country: string;
  taxName: string;
  /** Fraction, e.g. 0.13 for 13% VAT */
  taxRate: number;
  /** Alt-milk surcharge (currency units). Defaults by currency if unset. */
  altMilkPrice: number;
  /** Extra-shot surcharge (currency units). Defaults by currency if unset. */
  extraShotPrice: number;
  address: string;
  orderingEnabled: boolean;
  /** Rotating ticker lines under cafe name (owner-set) */
  headerMessages: string[];
  /** When false, guest order status page hides live detail */
  guestStatusEnabled: boolean;
  lastCallEnabled: boolean;
  lastCallMessage: string;
  /** Epoch ms when last-call window ends; null if unset */
  lastCallEndsAt: number | null;
  /** Epoch ms; bumps on profile/menu changes for guest live refresh */
  updatedAt?: number;
  /** Staff accept each new order before the kitchen starts it (on by default). */
  acceptOrders?: boolean;
  /** Dine-in guests pay once at the end of the visit (one open bill per table). */
  payAtEnd?: boolean;
  /** GST registration number, printed on the bill. */
  gstin?: string;
  /** FSSAI licence number, shown on the menu and the bill. */
  fssai?: string;
  /** The cafe's Google review page, offered to happy guests. */
  reviewUrl?: string;
  /** Logo image (https link). */
  logoUrl?: string;
}

export interface MenuCategory {
  id: string;
  name: string;
  /** Hindi name; guests who pick हिंदी see it, else the English name. */
  nameHi?: string;
  sort: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  nameHi?: string;
  descriptionHi?: string;
  price: number;
  prepMinutes: number;
  tags: DietaryTag[];
  image: string;
  hasMilk: boolean;
  hasExtraShot: boolean;
  /** Structured customisations; empty → guest falls back to hasMilk/hasExtraShot */
  modifiers?: ModifierGroup[];
  available: boolean;
  /** What one plate costs to make. Owner only, never shown to guests. */
  cost?: number | null;
  /** For a combo: ids of the items it includes. */
  includes?: string[];
}

export interface HappyHour {
  /** Percent off; 0 means off. */
  percent: number;
  /** Local times as HH:MM. */
  from: string;
  to: string;
  /** Days as digits, 0 Sunday to 6 Saturday. */
  days: string;
  /** One category, or "" for the whole menu. */
  categoryId: string;
}

export interface CartLine {
  lineId: string;
  itemId: string;
  qty: number;
  milk?: MilkOption;
  extraShot?: boolean;
  selections?: ModifierSelection[];
}

export interface GuestSession {
  phone: string;
  name: string;
  welcomedTables: string[];
}

export interface OrderLine {
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  milk?: MilkOption;
  extraShot?: boolean;
  selections?: ModifierSelection[];
}

export interface Order {
  id: string;
  table: string;
  guestName: string;
  phone: string;
  notes: string;
  items: OrderLine[];
  subtotal: number;
  tax: number;
  /** Snapshot of cafe tax label at order time */
  taxName?: string;
  total: number;
  status: OrderStatus;
  createdAt: number;
  estimatedWait: number;
  payCash: boolean;
  confirmCode: string;
  diningOption: DiningOption;
  /** When the status last changed (server time). */
  statusAt?: number;
  /** Staff can undo the last status change until this time. */
  canUndoUntil?: number;
  cancelReason?: string;
  cancelledBy?: string;
  /** 0 or missing while the order waits for staff to accept it. */
  acceptedAt?: number;
  /** GST bill number, given when payment is taken, e.g. VB/26-27/00042. */
  invoiceNo?: string;
  /** Money off before tax, from a promo code or a stamp card reward. */
  discount?: number;
  promoCode?: string;
  rewardUsed?: boolean;
  whatsappOptIn?: boolean;
  updatedAt?: number;
  /** When staff took payment, and how. */
  paidAt?: number;
  paymentMethod?: PaymentMethod;
  /** Set when a dine-in order joined its table's open bill (pay at the end). */
  tabId?: string;
  /** Code that lets anyone at the table see the shared bill. Only on the guest's own order. */
  tabCode?: string;
}

/** One open bill per table: guests keep ordering and pay once at the end. */
export interface TableBill {
  id: string;
  table: string;
  /** Only staff see the code. */
  code?: string;
  status: "open" | "closed";
  openedAt: number;
  closedAt?: number;
  paymentMethod?: PaymentMethod;
  invoiceNo?: string;
  /** Staff can reopen a closed bill until this time. */
  canUndoUntil?: number;
  orders: Order[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  /** Orders still new or being made. The bill can close only at 0. */
  notServed: number;
}

export type PaymentMethod = "cash" | "upi" | "card";

/** @deprecated Prefer cafe.taxRate */
export const TAX_RATE = 0.08;
/** @deprecated Prefer cafe.taxRate */
export const INR_GST_RATE = 0.05;

export type CountryCode = "NP" | "IN" | "US";

export const COUNTRY_TAX_DEFAULTS: Record<
  CountryCode,
  { currency: CurrencyCode; taxName: string; taxRate: number; label: string }
> = {
  NP: { currency: "NPR", taxName: "VAT", taxRate: 0.13, label: "Nepal" },
  IN: { currency: "INR", taxName: "GST", taxRate: 0.05, label: "India" },
  US: { currency: "USD", taxName: "Tax", taxRate: 0.08, label: "United States" },
};
/** @deprecated Prefer cafe.extraShotPrice / surchargeFor(currency) */
export const EXTRA_SHOT_PRICE = 0.75;
/** @deprecated Prefer cafe.altMilkPrice / surchargeFor(currency) */
export const ALT_MILK_PRICE = 0.5;

export function surchargeDefaults(currency?: string): { altMilk: number; extraShot: number } {
  const c = String(currency || "USD").toUpperCase();
  if (c === "NPR") return { altMilk: 25, extraShot: 40 };
  if (c === "INR") return { altMilk: 20, extraShot: 30 };
  return { altMilk: 0.5, extraShot: 0.75 };
}

/** Demo seed cafes only — new cafes cannot use 1234 via API. */
export const OWNER_PIN = "1234";
export const STAFF_PIN = "1234";
export const MILK_LABELS: Record<MilkOption, string> = {
  whole: "Whole milk",
  oat: "Oat milk",
  almond: "Almond milk",
  skim: "Skim milk",
};

export type ServiceCallKind = "waiter" | "bill";

export interface ServiceCall {
  id: number;
  table: string;
  kind: ServiceCallKind;
  createdAt: number;
  doneAt: number;
}

export type MenuLang = "en" | "hi";
