import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import * as api from "./api";
import { lastCallExpired } from "./orderingPolicy";
import { cartTotals, genConfirmCode, lineUnitPrice, nid, orderCode, orderPrefixFromSlug } from "./format";
import { demoCafe, demoCategories, demoItems, demoOrders } from "./seed";
import type {
  CafeProfile,
  CartLine,
  DietaryTag,
  DiningOption,
  GuestSession,
  MenuCategory,
  MenuItem,
  MilkOption,
  ModifierSelection,
  Order,
  OrderStatus,
  PaymentMethod,
  MenuLang,
  ServiceCall,
  ServiceCallKind,
  TableBill,
} from "./types";
import { selectionsKey } from "./modifiers";
import { OWNER_PIN, STAFF_PIN, surchargeDefaults } from "./types";

export type StoreResult = { ok: true } | { ok: false; error: string };

function errMsg(e: unknown, fallback = "Request failed"): string {
  if (e && typeof e === "object" && "message" in e && typeof (e as any).message === "string") {
    return (e as any).message || fallback;
  }
  return fallback;
}

// Same storage key the guest site always used, so carts and guest names survive the move to one site.
const KEY = "cafeqr-customer-v2";
/** Guest's menu language, kept apart so a menu reload never resets it. */
const LANG_KEY = "cafes-lang";
const DEFAULT_SLUG = "velvet-bean";

function newClientKey(): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(20);
  const c: any = (globalThis as any).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

/** Worth trying again: no answer, a timeout, or the server briefly failing. */
function isRetryable(e: unknown): boolean {
  const err = e as { code?: string; status?: number } | null;
  if (!err) return false;
  if (err.code === "NETWORK" || err.code === "TIMEOUT") return true;
  return typeof err.status === "number" && err.status >= 500;
}

interface Persist {
  cafe: CafeProfile;
  categories: MenuCategory[];
  items: MenuItem[];
  cart: CartLine[];
  cartTable: string | null;
  guest: GuestSession;
  orders: Order[];
  cafeSlug: string;
}

const emptyGuest: GuestSession = { phone: "", name: "", welcomedTables: [] };

function localDefaults(slug = DEFAULT_SLUG): Persist {
  return {
    cafe: { ...demoCafe, slug },
    categories: demoCategories.map((c) => ({ ...c })),
    items: demoItems.map((i) => ({ ...i, tags: [...i.tags] as DietaryTag[], available: i.available !== false })),
    cart: [],
    cartTable: null,
    guest: { ...emptyGuest },
    orders: demoOrders(),
    cafeSlug: slug,
  };
}

function mapApiCafe(c: {
  slug: string;
  name: string;
  tagline: string;
  accentColor: string;
  hours: string;
  address: string;
  tableCount: number;
  cashOnly: boolean;
  currency: string;
  country?: string;
  taxName?: string;
  taxRate?: number;
  altMilkPrice?: number;
  extraShotPrice?: number;
  orderingEnabled?: boolean;
  headerMessages?: string[];
  guestStatusEnabled?: boolean;
  lastCallEnabled?: boolean;
  lastCallMessage?: string;
  lastCallEndsAt?: number | null;
  upiId?: string;
  updatedAt?: number;
  acceptOrders?: boolean;
  payAtEnd?: boolean;
  gstin?: string;
  fssai?: string;
  reviewUrl?: string;
  logoUrl?: string;
  stampsGoal?: number;
  rewardMax?: number;
  happyHour?: CafeProfile["happyHour"];
}): CafeProfile {
  const currency = (c.currency === "INR" || c.currency === "NPR" || c.currency === "USD" ? c.currency : "USD") as CafeProfile["currency"];
  const taxRate =
    typeof c.taxRate === "number" && Number.isFinite(c.taxRate)
      ? c.taxRate
      : currency === "INR"
        ? 0.05
        : currency === "NPR"
          ? 0.13
          : 0.08;
  const taxName =
    (c.taxName && String(c.taxName).trim()) ||
    (currency === "INR" ? "GST" : currency === "NPR" ? "VAT" : "Tax");
  const sur = surchargeDefaults(currency);
  const altMilkPrice =
    typeof c.altMilkPrice === "number" && Number.isFinite(c.altMilkPrice) ? c.altMilkPrice : sur.altMilk;
  const extraShotPrice =
    typeof c.extraShotPrice === "number" && Number.isFinite(c.extraShotPrice) ? c.extraShotPrice : sur.extraShot;
  return {
    upiId: c.upiId || "",
    slug: c.slug,
    name: c.name,
    tagline: c.tagline,
    accentColor: c.accentColor,
    hours: c.hours,
    address: c.address,
    tableCount: c.tableCount,
    cashOnly: c.cashOnly,
    currency,
    country: (c.country && String(c.country).toUpperCase()) || (currency === "INR" ? "IN" : currency === "NPR" ? "NP" : "US"),
    taxName,
    taxRate,
    altMilkPrice,
    extraShotPrice,
    orderingEnabled: c.orderingEnabled !== false,
    headerMessages: Array.isArray(c.headerMessages)
      ? c.headerMessages.map((s) => String(s || "").trim()).filter(Boolean)
      : [],
    guestStatusEnabled: !!c.guestStatusEnabled,
    lastCallEnabled: !!c.lastCallEnabled,
    lastCallMessage: c.lastCallMessage ? String(c.lastCallMessage) : "",
    lastCallEndsAt:
      c.lastCallEndsAt === undefined || c.lastCallEndsAt === null || c.lastCallEndsAt === ("" as any)
        ? null
        : Number(c.lastCallEndsAt),
    updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : undefined,
    acceptOrders: c.acceptOrders !== false,
    payAtEnd: c.payAtEnd === true,
    gstin: c.gstin || "",
    fssai: c.fssai || "",
    reviewUrl: c.reviewUrl || "",
    logoUrl: c.logoUrl || "",
    stampsGoal: Number(c.stampsGoal) || 0,
    rewardMax: Number(c.rewardMax) || 0,
    happyHour: c.happyHour && typeof c.happyHour === "object" ? c.happyHour : undefined,
  };
}

function mapApiItem(i: {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  prepMinutes: number;
  tags: string[];
  image: string;
  hasMilk: boolean;
  hasExtraShot: boolean;
  modifiers?: MenuItem["modifiers"];
  available?: boolean;
  nameHi?: string | null;
  descriptionHi?: string | null;
  includes?: string[];
}): MenuItem {
  return {
    id: i.id,
    categoryId: i.categoryId,
    name: i.name,
    description: i.description,
    price: i.price,
    prepMinutes: i.prepMinutes,
    tags: (i.tags || []) as DietaryTag[],
    image: i.image,
    hasMilk: i.hasMilk,
    hasExtraShot: i.hasExtraShot,
    modifiers: Array.isArray(i.modifiers) ? i.modifiers : [],
    available: i.available !== false,
    nameHi: i.nameHi || "",
    descriptionHi: i.descriptionHi || "",
    includes: Array.isArray(i.includes) ? i.includes.map(String) : [],
  };
}

function mapApiOrder(o: any): Order {
  return {
    id: o.id,
    table: o.table,
    guestName: o.guestName,
    phone: o.phone || "",
    notes: o.notes || "",
    items: o.items || [],
    subtotal: o.subtotal,
    tax: o.tax,
    total: o.total,
    status: o.status,
    createdAt: o.createdAt,
    estimatedWait: o.estimatedWait,
    payCash: o.payCash !== false,
    confirmCode: o.confirmCode || "",
    diningOption: o.diningOption === "takeaway" ? "takeaway" : "dine_in",
    taxName: o.taxName || "",
    statusAt: Number(o.statusAt) || undefined,
    canUndoUntil: Number(o.canUndoUntil) || undefined,
    cancelReason: o.cancelReason || "",
    cancelledBy: o.cancelledBy || "",
    updatedAt: Number(o.updatedAt) || undefined,
    paidAt: Number(o.paidAt) || undefined,
    paymentMethod: o.paymentMethod || undefined,
    acceptedAt: Number(o.acceptedAt) || 0,
    invoiceNo: o.invoiceNo || "",
    discount: Number(o.discount) || 0,
    promoCode: o.promoCode || "",
    rewardUsed: !!o.rewardUsed,
    whatsappOptIn: !!o.whatsappOptIn,
    tabId: o.tabId || undefined,
    tabCode: o.tabCode || undefined,
  };
}

export function mapApiTab(t: any): TableBill {
  return {
    id: String(t.id),
    table: String(t.table || ""),
    code: t.code || undefined,
    status: t.status === "closed" ? "closed" : "open",
    openedAt: Number(t.openedAt) || 0,
    closedAt: Number(t.closedAt) || undefined,
    paymentMethod: t.paymentMethod || undefined,
    invoiceNo: t.invoiceNo || "",
    canUndoUntil: Number(t.canUndoUntil) || undefined,
    orders: Array.isArray(t.orders) ? t.orders.map(mapApiOrder) : [],
    subtotal: Number(t.subtotal) || 0,
    discount: Number(t.discount) || 0,
    tax: Number(t.tax) || 0,
    total: Number(t.total) || 0,
    notServed: Number(t.notServed) || 0,
  };
}

/** How far back the staff board looks on first load: covers a late shift and orders left open overnight. */
const ORDERS_LOOKBACK_MS = 36 * 60 * 60 * 1000;

/** Merge changed orders into the list, newest first, dropping closed orders older than the lookback. */
function mergeOrders(prev: Order[], changed: Order[]): Order[] {
  const byId = new Map(prev.map((o) => [o.id, o]));
  for (const o of changed) byId.set(o.id, o);
  const cutoff = Date.now() - ORDERS_LOOKBACK_MS;
  return Array.from(byId.values())
    .filter((o) => !(o.status === "paid" || o.status === "cancelled") || (o.createdAt || 0) >= cutoff)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

interface Store extends Persist {
  ready: boolean;
  apiOnline: boolean;
  staffLastSync: number;
  cafeList: api.ApiCafeListItem[];
  ownerOk: boolean;
  staffOk: boolean;
  ownerPin: string;
  staffPin: string;
  setOwnerOk: (v: boolean) => void;
  setStaffOk: (v: boolean) => void;
  setOwnerPin: (p: string) => void;
  setStaffPin: (p: string) => void;
  loadCafe: (slug: string) => Promise<void>;
  /** Cheap check for menu changes; downloads the menu only when it changed. */
  refreshCafeIfChanged: (slug: string) => Promise<void>;
  refreshOrders: () => Promise<void>;
  refreshCafeList: () => Promise<void>;
  saveCafe: (p: Partial<CafeProfile>) => Promise<StoreResult>;
  addCategory: (name: string) => Promise<StoreResult & { id?: string }>;
  renameCategory: (id: string, name: string, opts?: { immediate?: boolean }) => Promise<StoreResult>;
  deleteCategory: (id: string) => Promise<StoreResult>;
  upsertItem: (item: MenuItem) => Promise<StoreResult>;
  deleteItem: (id: string) => Promise<StoreResult>;
  restoreDemo: () => Promise<StoreResult>;
  markWelcomed: (table: string) => void;
  setGuest: (g: Partial<GuestSession>) => void;
  addToCart: (itemId: string, opts?: { milk?: MilkOption | string; extraShot?: boolean; selections?: ModifierSelection[] }, table?: string) => void;
  setQty: (lineId: string, qty: number) => void;
  removeLine: (lineId: string) => void;
  /** Change a bag line's options and quantity in place; merges into an identical line if one exists. */
  updateLine: (lineId: string, opts: { milk?: MilkOption | string; extraShot?: boolean; selections?: ModifierSelection[] }, qty: number) => void;
  clearCart: () => void;
  placeOrder: (input: {
    table: string;
    guestName: string;
    phone: string;
    notes: string;
    diningOption?: DiningOption;
    whatsappOptIn?: boolean;
    promoCode?: string;
    useReward?: boolean;
    expectedTotal?: number;
  }) => Promise<Order | null>;
  setOrderStatus: (id: string, status: OrderStatus, paymentMethod?: PaymentMethod) => Promise<{ ok: true } | { ok: false; error: string }>;
  undoOrderStatus: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Why the last PIN check failed (locked out, offline); empty when it was just a wrong PIN. */
  authError: string;
  mustChangePassword: boolean;
  setMustChangePassword: (v: boolean) => void;
  fetchGuestOrder: (id: string, confirm?: string) => Promise<{ ok: true; order: Order } | { ok: false; error: string; status?: number }>;
  rejectOrder: (id: string, reason?: string) => Promise<StoreResult>;
  /** Staff accept a new order so the kitchen can start it. */
  acceptOrder: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Guest asks for a waiter or the bill. */
  callStaff: (table: string, kind: ServiceCallKind) => Promise<{ ok: true; again: boolean } | { ok: false; error: string }>;
  /** Open calls from tables (staff board). */
  calls: ServiceCall[];
  refreshCalls: () => Promise<void>;
  closeCall: (id: number) => Promise<void>;
  /** Open table bills (staff board, pay at the end). */
  tabs: TableBill[];
  refreshTabs: () => Promise<void>;
  closeTab: (id: string, method: PaymentMethod) => Promise<{ ok: true } | { ok: false; error: string }>;
  reopenTab: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Guest: read a table's shared bill with its code. */
  fetchTableBill: (id: string, code: string) => Promise<{ ok: true; bill: TableBill } | { ok: false; error: string; status?: number }>;
  /** Guest menu language. */
  lang: MenuLang;
  setLang: (l: MenuLang) => void;
  /** Save a category's Hindi name. */
  setCategoryHindi: (id: string, nameHi: string) => Promise<StoreResult>;
  cancelGuestOrder: (id: string, confirm?: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  verifyOwnerPin: (pin: string) => Promise<boolean>;
  verifyStaffPin: (pin: string) => Promise<boolean>;
  loginWithCredentials: (input: { role: "owner" | "staff"; userId: string; password: string; pin: string }) => Promise<{ ok: true; slug: string; cafeName: string } | { ok: false; error: string }>;
  saveCafeCredentials: (body: Record<string, unknown>) => Promise<{ ok: true; ownerUser: string; staffUser: string } | { ok: false; error: string }>;
  loadCafeCredentials: () => Promise<{ ownerUser: string; staffUser: string } | null>;
}

const Ctx = createContext<Store | null>(null);
// Local simulations are permitted only in an explicit development build.
const OFFLINE_DEMO = typeof __DEV__ !== "undefined" && __DEV__ && process.env.EXPO_PUBLIC_OFFLINE_DEMO === "true";

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Persist>(() => localDefaults());
  const [ready, setReady] = useState(false);
  const [apiOnline, setApiOnline] = useState(false);
  const [cafeList, setCafeList] = useState<api.ApiCafeListItem[]>([]);
  const [ownerOk, setOwnerOk] = useState(false);
  const [staffOk, setStaffOk] = useState(false);
  const [staffLastSync, setStaffLastSync] = useState(0);
  const lastOrdersSync = useRef(0);
  const pollScope = useRef({ orders: "", calls: "", tabs: "" });
  const loadSequence = useRef(0);
  const menuLoad = useRef<{ slug: string; promise: Promise<void> } | null>(null);
  const [ownerPin, setOwnerPin] = useState(OWNER_PIN);
  const [staffPin, setStaffPin] = useState(STAFF_PIN);
  /** The owner signed in with the starting password; the owner screen asks them to change it. */
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const apiOnlineRef = useRef(apiOnline);
  /** True once this cafe's menu came from the server; only the offline demo may keep orders on the phone. */
  const cafeFromApiRef = useRef(false);
  /** One key per cart: a retry after a dropped connection can't make a second order. */
  const pendingOrderRef = useRef<{ sig: string; key: string } | null>(null);
  apiOnlineRef.current = apiOnline;
  const ownerPinRef = useRef(ownerPin);
  ownerPinRef.current = ownerPin;
  const staffPinRef = useRef(staffPin);
  staffPinRef.current = staffPin;
  const ownerOkRef = useRef(ownerOk);
  ownerOkRef.current = ownerOk;
  const staffOkRef = useRef(staffOk);
  staffOkRef.current = staffOk;

  const applyCafePayload = useCallback(
    (slug: string, cafe: CafeProfile, categories: MenuCategory[], items: MenuItem[], keepOrders = false) => {
      setState((s) => ({
        ...s,
        cafeSlug: slug,
        cafe,
        categories,
        items,
        cart: s.cafeSlug === slug ? s.cart : [],
        cartTable: s.cafeSlug === slug ? s.cartTable : null,
        orders: keepOrders ? s.orders : s.cafeSlug === slug ? s.orders : [],
      }));
    },
    [],
  );

  const loadCafe = useCallback(
    (slug: string): Promise<void> => {
      if (menuLoad.current?.slug === slug) return menuLoad.current.promise;
      const seq = ++loadSequence.current;
      const promise = (async () => {
      // The actual menu response is the readiness signal; a slow diagnostic probe
      // must not stop an otherwise healthy café from serving its menu.
      try {
        const data = await api.getCafe(slug);
        if (seq !== loadSequence.current) return;
        applyCafePayload(
          slug,
          { ...mapApiCafe(data.cafe), bestsellers: data.bestsellers || [] },
          data.categories,
          data.items.map(mapApiItem),
          false,
        );
        cafeFromApiRef.current = true;
        apiOnlineRef.current = true;
        setApiOnline(true);
        return;
      } catch (e) {
        console.warn("[cafes] loadCafe API failed", e);
      }
      if (seq !== loadSequence.current) return;
      apiOnlineRef.current = false;
      setApiOnline(false);
      if (cafeFromApiRef.current && stateRef.current.cafeSlug === slug) {
        setState((s) => ({ ...s, cafe: { ...s.cafe, orderingEnabled: false } }));
        return;
      }
      // Never substitute demo credentials or writable seed data for a failed live café.
      cafeFromApiRef.current = false;
      if (OFFLINE_DEMO && (slug === DEFAULT_SLUG || slug === demoCafe.slug)) {
        const d = localDefaults(DEFAULT_SLUG);
        applyCafePayload(DEFAULT_SLUG, d.cafe, d.categories, d.items, false);
        setState((s) => ({ ...s, orders: demoOrders() }));
      } else {
        // keep trying local empty shell so UI doesn't crash
        applyCafePayload(
          slug,
          {
            slug,
            name: slug,
            tagline: "Connection unavailable. Try again or ask café staff.",
            accentColor: "#E8B62C",
            hours: "",
            address: "",
            tableCount: 8,
            cashOnly: true,
            currency: "USD",
            country: "US",
            taxName: "Tax",
            taxRate: 0.08,
            altMilkPrice: 0.5,
            extraShotPrice: 0.75,
            orderingEnabled: false,
            headerMessages: [],
            guestStatusEnabled: false,
            lastCallEnabled: false,
            lastCallMessage: "",
            lastCallEndsAt: null,
          },
          [],
          [],
          false,
        );
      }
      })().finally(() => {
        if (seq === loadSequence.current) menuLoad.current = null;
      });
      menuLoad.current = { slug, promise };
      return promise;
    },
    [applyCafePayload],
  );

  const refreshCafeIfChanged = useCallback(
    async (slug: string) => {
      const cur = stateRef.current.cafe;
      if (menuLoad.current) return;
      const seq = loadSequence.current;
      const since = cur?.slug === slug && cafeFromApiRef.current && apiOnlineRef.current ? cur.updatedAt || 0 : 0;
      if (!since) {
        await loadCafe(slug);
        return;
      }
      try {
        const data = await api.getCafeIfChanged(slug, since);
        if (seq !== loadSequence.current || stateRef.current.cafeSlug !== slug) return;
        if ("unchanged" in data && data.unchanged) return;
        const full = data as Exclude<typeof data, { unchanged: true }>;
        applyCafePayload(slug, { ...mapApiCafe(full.cafe), bestsellers: full.bestsellers || [] }, full.categories, full.items.map(mapApiItem), false);
      } catch (e) {
        console.warn("[cafes] menu check failed", e);
        if (seq === loadSequence.current && stateRef.current.cafeSlug === slug) {
          apiOnlineRef.current = false;
          setApiOnline(false);
          setState((s) => ({ ...s, cafe: { ...s.cafe, orderingEnabled: false } }));
        }
      }
    },
    [loadCafe, applyCafePayload],
  );

  /** Signed-in staff or owner: only the session cafe, never a multi-cafe picker list. */
  const scopeListToSession = useCallback((list: api.ApiCafeListItem[], slug?: string) => {
    if (!(ownerOkRef.current || staffOkRef.current)) return list;
    const s = (slug || stateRef.current.cafeSlug || "").trim();
    if (!s) return list;
    const hit = list.filter((c) => c.slug === s);
    if (hit.length) return hit;
    // Never empty the list after login (missed slug / race) — keep a session stub so ownerOk stays usable.
    const cafe = stateRef.current.cafe;
    return [
      {
        slug: s,
        name: cafe?.name || s,
        tagline: cafe?.tagline || "",
        currency: cafe?.currency,
        country: cafe?.country,
        taxName: cafe?.taxName,
        taxRate: cafe?.taxRate,
        accentColor: cafe?.accentColor,
      },
    ];
  }, []);

  const refreshCafeList = useCallback(async () => {
    try {
      const list = await api.listCafes();
      setCafeList(scopeListToSession(list));
    } catch {
      // Retain already loaded entries. Do not fabricate a café or change
      // the selected menu's connection status based on a list request.
      setCafeList((list) => scopeListToSession(list));
    }
  }, [scopeListToSession]);

  /** Where the staff board's last order check reached, so the next one asks only for changes. */
  const ordersCursorRef = useRef<{ key: string; since: number } | null>(null);

  const refreshOrders = useCallback(async () => {
    const s = stateRef.current;
    if (!apiOnlineRef.current || !staffOkRef.current) return;
    const key = `${s.cafeSlug}|${staffPinRef.current}`;
    if (pollScope.current.orders) return;
    pollScope.current.orders = key;
    const cur = ordersCursorRef.current && ordersCursorRef.current.key === key ? ordersCursorRef.current : null;
    try {
      const rows = (
        await api.listOrders(
          s.cafeSlug,
          staffPinRef.current,
          cur ? { since: cur.since } : { from: Date.now() - ORDERS_LOOKBACK_MS },
        )
      ).map(mapApiOrder);
      if (!staffOkRef.current || key !== `${stateRef.current.cafeSlug}|${staffPinRef.current}`) return;
      lastOrdersSync.current = Date.now();
      setStaffLastSync(lastOrdersSync.current);
      const newest = rows.reduce((m, o) => Math.max(m, o.updatedAt || 0), cur?.since || 0);
      // A little overlap so a change saved in the same instant isn't missed; repeats merge by id.
      ordersCursorRef.current = { key, since: Math.max(0, newest - 2000) };
      setState((prev) => ({ ...prev, orders: cur ? mergeOrders(prev.orders, rows) : mergeOrders([], rows) }));
    } catch (e: any) {
      console.warn("[cafes] refreshOrders failed", e);
      if (key === `${stateRef.current.cafeSlug}|${staffPinRef.current}` && e?.code === "SESSION_EXPIRED") {
        setStaffOk(false);
        staffOkRef.current = false;
      }
    } finally {
      if (pollScope.current.orders === key) pollScope.current.orders = "";
    }
  }, []);

  useEffect(() => {
    (async () => {
      let savedSlug = DEFAULT_SLUG;
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<Persist> & { cafe?: CafeProfile };
          savedSlug = parsed.cafeSlug || parsed.cafe?.slug || DEFAULT_SLUG;
          // Never restore cafe profile / menu from AsyncStorage — API loadCafe is source of truth
          // for name and other profile fields (avoids stale cafe.name winning after owner rename).
          setState((s) => ({
            ...s,
            guest: { ...emptyGuest, ...(parsed.guest || {}) },
            cart: parsed.cart || [],
            cartTable: parsed.cartTable ?? null,
            cafeSlug: savedSlug,
          }));
        }
      } catch {
        // ignore
      }
      void refreshCafeList();
      await loadCafe(savedSlug);
      setReady(true);
    })();
  }, [loadCafe, refreshCafeList]);

  useEffect(() => {
    if (!ready) return;
    const slim = {
      cafeSlug: state.cafeSlug,
      guest: state.guest,
      cart: state.cart,
      cartTable: state.cartTable,
    };
    AsyncStorage.setItem(KEY, JSON.stringify(slim)).catch(() => {});
  }, [state.cafeSlug, state.guest, state.cart, state.cartTable, ready]);

  const patch = useCallback((fn: (s: Persist) => Persist) => {
    setState((s) => fn(s));
  }, []);

  const renameTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const mergeCafeListEntry = useCallback((slug: string, cafe: CafeProfile) => {
    setCafeList((list) => {
      const entry = {
        slug: cafe.slug || slug,
        name: cafe.name,
        tagline: cafe.tagline,
        currency: cafe.currency,
        country: cafe.country,
        taxName: cafe.taxName,
        taxRate: cafe.taxRate,
        accentColor: cafe.accentColor,
      };
      // Staff/owner session: keep only the logged-in cafe in the list
      if (ownerOkRef.current || staffOkRef.current) {
        return [entry];
      }
      if (!list.length) return [entry];
      let found = false;
      const next = list.map((c) => {
        if (c.slug !== slug) return c;
        found = true;
        return { ...c, ...entry };
      });
      return found ? next : [...next, entry];
    });
  }, []);

  const saveCafe = useCallback(
    async (p: Partial<CafeProfile>): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
      const s = stateRef.current;
      const next = { ...s.cafe, ...p };
      // Optimistic: profile + cafe list (landing / switchers) so rename shows everywhere immediately
      setState((prev) => ({ ...prev, cafe: next }));
      mergeCafeListEntry(s.cafeSlug, next);
      if (apiOnlineRef.current) {
        try {
          const updated = (await api.patchCafe(s.cafeSlug, p, ownerPinRef.current)) as api.ApiCafe;
          if (updated && typeof updated === "object" && updated.name) {
            const mapped = mapApiCafe(updated);
            setState((prev) => ({ ...prev, cafe: { ...prev.cafe, ...mapped, bestsellers: prev.cafe.bestsellers } }));
            mergeCafeListEntry(s.cafeSlug, mapped);
          }
          // Quick refresh so list order / other sessions' fields stay authoritative
          await refreshCafeList();
          return { ok: true };
        } catch (e) {
          console.warn("[cafes] saveCafe API failed", e);
          try {
            await loadCafe(s.cafeSlug);
            await refreshCafeList();
          } catch {
            /* ignore */
          }
          return { ok: false, error: errMsg(e, "Could not save café profile") };
        }
      }
      return { ok: true };
    },
    [loadCafe, mergeCafeListEntry, refreshCafeList],
  );

  const addCategory = useCallback(async (name: string): Promise<StoreResult & { id?: string }> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, error: "Category name is required" };
    const s = stateRef.current;
    if (apiOnlineRef.current) {
      try {
        const cat = (await api.postCategory(s.cafeSlug, trimmed, ownerPinRef.current)) as MenuCategory;
        setState((prev) => ({ ...prev, categories: [...prev.categories, cat] }));
        return { ok: true, id: cat.id };
      } catch (e) {
        console.warn(e);
        return { ok: false, error: errMsg(e, "Could not add category") };
      }
    }
    const id = nid("cat");
    patch((prev) => ({
      ...prev,
      categories: [...prev.categories, { id, name: trimmed, sort: prev.categories.length + 1 }],
    }));
    return { ok: true, id };
  }, [patch]);

  const renameCategory = useCallback(
    async (id: string, name: string, opts?: { immediate?: boolean }): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
      const trimmed = name;
      patch((s) => ({
        ...s,
        categories: s.categories.map((c) => (c.id === id ? { ...c, name: trimmed } : c)),
      }));
      if (!apiOnlineRef.current) return { ok: true };

      const flush = async (): Promise<StoreResult> => {
        try {
          await api.patchCategory(
            stateRef.current.cafeSlug,
            id,
            { name: trimmed.trim() || "Category" },
            ownerPinRef.current,
          );
          return { ok: true };
        } catch (e) {
          console.warn(e);
          return { ok: false, error: errMsg(e, "Could not rename category") };
        }
      };

      if (opts?.immediate) {
        const prev = renameTimers.current[id];
        if (prev) clearTimeout(prev);
        delete renameTimers.current[id];
        // Wait for flush — do not claim ok before API confirms
        return flush();
      }

      const prev = renameTimers.current[id];
      if (prev) clearTimeout(prev);
      // Debounced path: UI already updated; callers using immediate:true wait for flush.
      renameTimers.current[id] = setTimeout(() => {
        void flush();
        delete renameTimers.current[id];
      }, 450);
      return { ok: true };
    },
    [patch],
  );

  const deleteCategory = useCallback(
    async (id: string): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
      const snap = stateRef.current;
      const removedCats = snap.categories.filter((c) => c.id === id);
      const removedItems = snap.items.filter((i) => i.categoryId === id);
      patch((s) => ({
        ...s,
        categories: s.categories.filter((c) => c.id !== id),
        items: s.items.filter((i) => i.categoryId !== id),
      }));
      if (apiOnlineRef.current) {
        try {
          await api.deleteCategory(stateRef.current.cafeSlug, id, ownerPinRef.current);
          return { ok: true };
        } catch (e) {
          console.warn(e);
          // restore on failure
          setState((s) => ({
            ...s,
            categories: [...s.categories, ...removedCats].sort((a, b) => a.sort - b.sort),
            items: [...s.items, ...removedItems],
          }));
          return { ok: false, error: errMsg(e, "Could not delete category") };
        }
      }
      return { ok: true };
    },
    [patch],
  );

  const upsertItem = useCallback(
    async (item: MenuItem): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
      if (!item.name.trim()) return { ok: false, error: "Item name is required" };
      if (!item.categoryId) return { ok: false, error: "Pick a category" };
      const price = Number(item.price);
      if (!Number.isFinite(price) || price < 0) return { ok: false, error: "Enter a valid price" };
      const prep = Number(item.prepMinutes);
      if (!Number.isFinite(prep) || prep < 0) return { ok: false, error: "Enter valid prep minutes" };
      const clean: MenuItem = {
        id: item.id,
        categoryId: item.categoryId,
        name: item.name.trim(),
        description: item.description || "",
        price,
        prepMinutes: prep || 5,
        image: (item.image || "").trim(),
        tags: Array.isArray(item.tags) ? item.tags : [],
        hasMilk: !!item.hasMilk,
        hasExtraShot: !!item.hasExtraShot,
        modifiers: Array.isArray(item.modifiers) ? item.modifiers : [],
        available: item.available !== false,
        nameHi: (item.nameHi || "").trim(),
        descriptionHi: (item.descriptionHi || "").trim(),
        includes: Array.isArray(item.includes) ? item.includes.filter((x) => x && x !== item.id) : [],
      };
      // Cost goes to the server only when the owner set it; it never stays in the shared menu state.
      const body: Record<string, unknown> = { ...clean };
      if (item.cost !== undefined) body.cost = item.cost;
      const s = stateRef.current;
      const exists = s.items.some((i) => i.id === clean.id);
      // optimistic
      patch((prev) => ({
        ...prev,
        items: exists ? prev.items.map((i) => (i.id === clean.id ? clean : i)) : [...prev.items, clean],
      }));
      if (apiOnlineRef.current) {
        try {
          if (exists) {
            const updated = await api.patchItem(s.cafeSlug, clean.id, body, ownerPinRef.current);
            const mapped = mapApiItem(updated as any);
            setState((prev) => ({
              ...prev,
              items: prev.items.map((i) => (i.id === clean.id ? mapped : i)),
            }));
          } else {
            const created = await api.postItem(s.cafeSlug, body, ownerPinRef.current);
            const mapped = mapApiItem(created as any);
            setState((prev) => ({
              ...prev,
              items: prev.items.some((i) => i.id === clean.id)
                ? prev.items.map((i) => (i.id === clean.id ? mapped : i))
                : [...prev.items.filter((i) => i.id !== clean.id), mapped],
            }));
          }
          return { ok: true };
        } catch (e) {
          console.warn(e);
          // reload to avoid stale optimistic state
          try {
            await loadCafe(s.cafeSlug);
          } catch {
            /* ignore */
          }
          return { ok: false, error: errMsg(e, "Could not save item") };
        }
      }
      return { ok: true };
    },
    [patch, loadCafe],
  );

  const deleteItem = useCallback(
    async (id: string): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
      const snap = stateRef.current;
      const removed = snap.items.find((i) => i.id === id);
      patch((s) => ({ ...s, items: s.items.filter((i) => i.id !== id) }));
      if (apiOnlineRef.current) {
        try {
          await api.deleteItem(stateRef.current.cafeSlug, id, ownerPinRef.current);
          return { ok: true };
        } catch (e) {
          console.warn(e);
          if (removed) {
            setState((s) => ({ ...s, items: [...s.items, removed] }));
          }
          return { ok: false, error: errMsg(e, "Could not delete item") };
        }
      }
      return { ok: true };
    },
    [patch],
  );

  const restoreDemo = useCallback(async (): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
    const slug = stateRef.current.cafeSlug || DEFAULT_SLUG;
    if (apiOnlineRef.current) {
      try {
        const data = await api.restoreDemoCafe(slug, ownerPinRef.current);
        applyCafePayload(
          slug,
          mapApiCafe(data.cafe),
          data.categories,
          data.items.map(mapApiItem),
          false,
        );
        setState((s) => ({ ...s, orders: [] }));
        return { ok: true };
      } catch (e) {
        console.warn(e);
        return { ok: false, error: errMsg(e, "Could not restore demo menu") };
      }
    }
    const d = localDefaults(DEFAULT_SLUG);
    applyCafePayload(DEFAULT_SLUG, d.cafe, d.categories, d.items, false);
    setState((s) => ({ ...s, orders: demoOrders() }));
    return { ok: true };
  }, [applyCafePayload]);

  const markWelcomed = useCallback(
    (table: string) =>
      patch((s) => {
        if (s.guest.welcomedTables.includes(table)) return s;
        return { ...s, guest: { ...s.guest, welcomedTables: [...s.guest.welcomedTables, table] } };
      }),
    [patch],
  );

  const setGuest = useCallback(
    (g: Partial<GuestSession>) => patch((s) => ({ ...s, guest: { ...s.guest, ...g } })),
    [patch],
  );

  const addToCart = useCallback(
    (itemId: string, opts?: { milk?: MilkOption | string; extraShot?: boolean; selections?: ModifierSelection[] }, table?: string) =>
      patch((s) => {
        let cart = s.cart;
        let cartTable = s.cartTable;
        if (table && cartTable && cartTable !== table) cart = [];
        if (table) cartTable = table;
        const selKey = selectionsKey(opts?.selections);
        const match = cart.find(
          (l) =>
            l.itemId === itemId &&
            selectionsKey(l.selections) === selKey &&
            l.milk === opts?.milk &&
            Boolean(l.extraShot) === Boolean(opts?.extraShot),
        );
        if (match) {
          return {
            ...s,
            cartTable,
            cart: cart.map((l) => (l.lineId === match.lineId ? { ...l, qty: l.qty + 1 } : l)),
          };
        }
        return {
          ...s,
          cartTable,
          cart: [
            ...cart,
            {
              lineId: nid("ln"),
              itemId,
              qty: 1,
              milk: opts?.milk as MilkOption | undefined,
              extraShot: opts?.extraShot,
              selections: opts?.selections,
            },
          ],
        };
      }),
    [patch],
  );

  const setQty = useCallback(
    (lineId: string, qty: number) =>
      patch((s) => ({
        ...s,
        cart:
          qty <= 0
            ? s.cart.filter((l) => l.lineId !== lineId)
            : s.cart.map((l) => (l.lineId === lineId ? { ...l, qty } : l)),
      })),
    [patch],
  );

  const removeLine = useCallback(
    (lineId: string) => patch((s) => ({ ...s, cart: s.cart.filter((l) => l.lineId !== lineId) })),
    [patch],
  );

  const updateLine = useCallback(
    (lineId: string, opts: { milk?: MilkOption | string; extraShot?: boolean; selections?: ModifierSelection[] }, qty: number) =>
      patch((s) => {
        const line = s.cart.find((l) => l.lineId === lineId);
        if (!line) return s;
        if (qty <= 0) return { ...s, cart: s.cart.filter((l) => l.lineId !== lineId) };
        const selKey = selectionsKey(opts.selections);
        const twin = s.cart.find(
          (l) =>
            l.lineId !== lineId &&
            l.itemId === line.itemId &&
            selectionsKey(l.selections) === selKey &&
            l.milk === opts.milk &&
            Boolean(l.extraShot) === Boolean(opts.extraShot),
        );
        if (twin) {
          return {
            ...s,
            cart: s.cart
              .filter((l) => l.lineId !== lineId)
              .map((l) => (l.lineId === twin.lineId ? { ...l, qty: l.qty + qty } : l)),
          };
        }
        return {
          ...s,
          cart: s.cart.map((l) =>
            l.lineId === lineId
              ? { ...l, qty, milk: opts.milk as MilkOption | undefined, extraShot: opts.extraShot, selections: opts.selections }
              : l,
          ),
        };
      }),
    [patch],
  );

  const clearCart = useCallback(() => patch((s) => ({ ...s, cart: [], cartTable: null })), [patch]);

  const placeOrder = useCallback(
    async (input: {
      table: string;
      guestName: string;
      phone: string;
      notes: string;
      diningOption?: DiningOption;
      whatsappOptIn?: boolean;
      promoCode?: string;
      useReward?: boolean;
      expectedTotal?: number;
    }) => {
      const s = stateRef.current;
      if (!OFFLINE_DEMO && (!cafeFromApiRef.current || !apiOnlineRef.current)) {
        throw new api.ApiError("Connection unavailable. Reconnect and review your bag before ordering.", { status: 0, code: "NETWORK" });
      }
      if (!s.cart.length) throw new api.ApiError("Your bag is empty.", { status: 400, code: "BAG_EMPTY" });
      if (s.cafe.orderingEnabled === false) throw new api.ApiError("Ordering is paused. Ask café staff.", { status: 403, code: "ORDERING_PAUSED" });
      if (lastCallExpired(s.cafe)) throw new api.ApiError(s.cafe.lastCallMessage || "Last call ended. Ordering is closed for now.", { status: 403, code: "LAST_CALL_ENDED" });
      // Never place a different order than the guest reviewed.
      const sellable = s.cart.filter((line) => {
        const item = s.items.find((i) => i.id === line.itemId);
        return item && item.available !== false;
      });
      if (sellable.length !== s.cart.length) throw new Error("One or more items are no longer available. Review your bag and remove unavailable items before ordering.");
      if (!sellable.length) return null;
      const totals = cartTotals(sellable, s.items, s.cafe);
      const items = sellable
        .map((line) => {
          const item = s.items.find((i) => i.id === line.itemId);
          if (!item) return null;
          return {
            itemId: item.id,
            name: item.name,
            qty: line.qty,
            unitPrice: lineUnitPrice(item, { milk: line.milk, extraShot: line.extraShot, selections: line.selections }, undefined, s.cafe),
            milk: line.milk,
            extraShot: line.extraShot,
            selections: line.selections,
          };
        })
        .filter(Boolean) as Order["items"];

      const diningOption: DiningOption = input.diningOption === "takeaway" ? "takeaway" : "dine_in";
      const confirmCode = genConfirmCode();

      const localOrder: Order = {
        id: orderCode(orderPrefixFromSlug(s.cafeSlug)),
        table: input.table,
        guestName: input.guestName.trim() || "Guest",
        phone: input.phone.trim(),
        notes: input.notes.trim(),
        items,
        subtotal: totals.subtotal,
        tax: totals.tax,
        taxName: s.cafe.taxName || totals.taxName,
        total: totals.total,
        status: "new",
        createdAt: Date.now(),
        estimatedWait: Math.max(4, totals.wait),
        payCash: s.cafe.cashOnly,
        confirmCode,
        diningOption,
      };

      // Only the offline demo (menu never reached the server) keeps an order on the phone.
      // A real cafe's order must reach the server, or the guest is told it didn't.
      const offlineDemo =
        OFFLINE_DEMO && !cafeFromApiRef.current && (s.cafeSlug === DEFAULT_SLUG || s.cafeSlug === demoCafe.slug);

      if (!offlineDemo) {
        const sig = JSON.stringify([s.cafeSlug, input.table, diningOption, input.guestName.trim(), input.phone.trim(), input.notes.trim(), input.whatsappOptIn === true, input.promoCode || "", input.useReward === true, input.expectedTotal, sellable.map((l) => [l.itemId, l.qty, l.milk, l.extraShot, selectionsKey(l.selections || [])])]);
        if (pendingOrderRef.current && pendingOrderRef.current.sig !== sig) {
          throw new Error("An earlier order has not been confirmed yet. Check with staff before changing or sending another order.");
        }
        if (!pendingOrderRef.current) pendingOrderRef.current = { sig, key: newClientKey() };
        const clientKey = pendingOrderRef.current.key;
        const body = {
          clientKey,
          table: input.table,
          guestName: localOrder.guestName,
          phone: localOrder.phone,
          notes: localOrder.notes,
          items,
          diningOption,
          expectedTotal: input.expectedTotal,
          whatsappOptIn: input.whatsappOptIn === true && !!localOrder.phone,
          ...(input.useReward ? { useReward: true } : input.promoCode ? { promoCode: input.promoCode } : {}),
        };
        let created: any = null;
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            created = await api.placeOrderApi(s.cafeSlug, body);
            break;
          } catch (e) {
            lastErr = e;
            if (!isRetryable(e)) break;
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          }
        }
        if (!created) {
          console.warn("[cafes] placeOrder failed", lastErr);
          if (isRetryable(lastErr)) {
            throw new Error(
              "The cafe has not confirmed your order yet. Check with staff before sending another order.",
            );
          }
          if ((lastErr as {code?: string})?.code !== "IDEMPOTENCY_CONFLICT") pendingOrderRef.current = null;
          throw lastErr instanceof Error ? lastErr : new Error("Could not place order. Please try again.");
        }
        pendingOrderRef.current = null;
        const order = mapApiOrder(created);
        setApiOnline(true);
        setState({
          ...s,
          cart: [],
          guest: {
            ...s.guest,
            name: input.guestName.trim() || s.guest.name,
            phone: input.phone.trim() || s.guest.phone,
          },
          orders: [order, ...s.orders.filter((o) => o.id !== order.id)],
        });
        return order;
      }

      setState({
        ...s,
        cart: [],
        guest: {
          ...s.guest,
          name: input.guestName.trim() || s.guest.name,
          phone: input.phone.trim() || s.guest.phone,
        },
        orders: [localOrder, ...s.orders],
      });
      return localOrder;
    },
    [],
  );

  const setOrderStatus = useCallback(async (id: string, status: OrderStatus, paymentMethod?: PaymentMethod) => {
    if (!apiOnlineRef.current || Date.now() - lastOrdersSync.current > 30000) return { ok: false as const, error: "Order board is not up to date. Wait for sync before changing status." };
    const prevStatus = stateRef.current.orders.find((o) => o.id === id)?.status;
    patch((s) => ({
      ...s,
      orders: s.orders.map((o) =>
        o.id === id ? { ...o, status, canUndoUntil: Date.now() + 60_000 } : o,
      ),
    }));
    if (apiOnlineRef.current) {
      try {
        const updated = mapApiOrder(
          await api.patchOrder(stateRef.current.cafeSlug, id, status, staffPinRef.current, paymentMethod),
        );
        patch((s) => ({ ...s, orders: s.orders.map((o) => (o.id === id ? updated : o)) }));
      } catch (e) {
        console.warn(e);
        if (prevStatus) {
          patch((s) => ({
            ...s,
            orders: s.orders.map((o) => (o.id === id ? { ...o, status: prevStatus } : o)),
          }));
        }
        return { ok: false as const, error: errMsg(e, "Could not update the order") };
      }
    }
    return { ok: true as const };
  }, [patch]);

  /** Put an order back one step (within a minute of the last change). */
  const undoOrderStatus = useCallback(async (id: string) => {
    if (!apiOnlineRef.current) return { ok: false as const, error: "Can't undo while offline" };
    try {
      const updated = mapApiOrder(
        await api.undoOrderStatus(stateRef.current.cafeSlug, id, staffPinRef.current),
      );
      patch((s) => ({ ...s, orders: s.orders.map((o) => (o.id === id ? updated : o)) }));
      return { ok: true as const };
    } catch (e) {
      return { ok: false as const, error: errMsg(e, "Could not undo") };
    }
  }, [patch]);


  const fetchGuestOrder = useCallback(async (id: string, confirm?: string) => {
    try {
      const code = confirm || stateRef.current.orders.find((o) => o.id === id)?.confirmCode || "";
      const raw = await api.getOrder(stateRef.current.cafeSlug, id, { confirm: code || undefined });
      const order = mapApiOrder(raw);
      setState((s) => {
        const others = s.orders.filter((o) => o.id !== order.id);
        return { ...s, orders: [order, ...others] };
      });
      return { ok: true as const, order };
    } catch (e: any) {
      const status = typeof e?.status === "number" ? e.status : undefined;
      return { ok: false as const, error: errMsg(e, status === 401 ? "Confirm code required" : "Could not load order"), status };
    }
  }, []);

  const rejectOrder = useCallback(async (id: string, reason?: string): Promise<StoreResult> => {
    if (!apiOnlineRef.current || Date.now() - lastOrdersSync.current > 30000) return { ok: false, error: "Board not up to date. Wait for sync before cancelling." };
    try {
      const updated = mapApiOrder(await api.cancelOrderApi(stateRef.current.cafeSlug, id, { staffPin: staffPinRef.current, reason }));
      patch((s) => ({ ...s, orders: s.orders.map((o) => o.id === id ? updated : o) }));
      return {ok: true};
    } catch (e) { return { ok: false, error: errMsg(e, "Could not cancel order") }; }
  }, [patch]);

  const acceptOrder = useCallback(async (id: string) => {
    if (!apiOnlineRef.current || Date.now() - lastOrdersSync.current > 30000) return { ok: false as const, error: "Order board is not up to date. Wait for sync before accepting." };
    const prev = stateRef.current.orders.find((o) => o.id === id);
    patch((s) => ({
      ...s,
      orders: s.orders.map((o) => (o.id === id ? { ...o, acceptedAt: Date.now() } : o)),
    }));
    try {
      const updated = mapApiOrder(
        await api.acceptOrderApi(stateRef.current.cafeSlug, id, staffPinRef.current),
      );
      patch((s) => ({ ...s, orders: s.orders.map((o) => (o.id === id ? updated : o)) }));
      return { ok: true as const };
    } catch (e) {
      if (prev) patch((s) => ({ ...s, orders: s.orders.map((o) => (o.id === id ? prev : o)) }));
      return { ok: false as const, error: errMsg(e, "Could not accept the order") };
    }
  }, [patch]);

  const [calls, setCalls] = useState<ServiceCall[]>([]);
  const refreshCalls = useCallback(async () => {
    if (!apiOnlineRef.current || !staffOkRef.current) return;
    try {
      const slug = stateRef.current.cafeSlug, cred = staffPinRef.current;
      const key = `${slug}|${cred}`;
      if (pollScope.current.calls) return;
      pollScope.current.calls = key;
      try {
        const list = await api.listCallsApi(slug, cred);
        if (staffOkRef.current && key === `${stateRef.current.cafeSlug}|${staffPinRef.current}`) setCalls(Array.isArray(list) ? (list as ServiceCall[]) : []);
      } finally { if (pollScope.current.calls === key) pollScope.current.calls = ""; }
    } catch (e) {
      console.warn(e);
    }
  }, []);
  const closeCall = useCallback(async (id: number) => {
    setCalls((c) => c.filter((x) => x.id !== id));
    if (!apiOnlineRef.current) return;
    try {
      await api.closeCallApi(stateRef.current.cafeSlug, id, staffPinRef.current);
    } catch (e) {
      console.warn(e);
      refreshCalls();
    }
  }, [refreshCalls]);
  const [tabs, setTabs] = useState<TableBill[]>([]);
  const refreshTabs = useCallback(async () => {
    if (!apiOnlineRef.current || !staffOkRef.current) return;
    try {
      const slug = stateRef.current.cafeSlug, cred = staffPinRef.current;
      const key = `${slug}|${cred}`;
      if (pollScope.current.tabs) return;
      pollScope.current.tabs = key;
      try {
        const list = await api.listTabsApi(slug, cred);
        if (staffOkRef.current && key === `${stateRef.current.cafeSlug}|${staffPinRef.current}`) setTabs(Array.isArray(list) ? list.map(mapApiTab) : []);
      } finally { if (pollScope.current.tabs === key) pollScope.current.tabs = ""; }
    } catch (e) {
      console.warn(e);
    }
  }, []);
  useEffect(() => {
    setCalls([]);
    setTabs([]);
    ordersCursorRef.current = null;
    lastOrdersSync.current = 0;
    setStaffLastSync(0);
    if (!staffOk) {
      // Do not retain staff order data in a signed-out customer view.
      setState((s) => ({ ...s, orders: [] }));
    }
  }, [staffOk, state.cafeSlug, staffPin]);
  const closeTab = useCallback(async (id: string, method: PaymentMethod) => {
    if (!apiOnlineRef.current || Date.now()-lastOrdersSync.current > 30000) return { ok: false as const, error: "Board not up to date. Wait for sync before closing bills." };
    try {
      const t = await api.closeTabApi(stateRef.current.cafeSlug, id, method, staffPinRef.current);
      const bill = mapApiTab(t);
      setTabs((list) => list.map((x) => (x.id === id ? bill : x)));
      refreshOrders();
      return { ok: true as const };
    } catch (e) {
      refreshTabs();
      return { ok: false as const, error: errMsg(e, "Could not close the bill") };
    }
  }, [refreshTabs, refreshOrders]);
  const reopenTab = useCallback(async (id: string) => {
    if (!apiOnlineRef.current) return { ok: false as const, error: "No connection. Try again in a moment." };
    try {
      const t = await api.reopenTabApi(stateRef.current.cafeSlug, id, staffPinRef.current);
      const bill = mapApiTab(t);
      setTabs((list) => list.map((x) => (x.id === id ? bill : x)));
      refreshOrders();
      return { ok: true as const };
    } catch (e) {
      refreshTabs();
      return { ok: false as const, error: errMsg(e, "Could not reopen the bill") };
    }
  }, [refreshTabs, refreshOrders]);
  const fetchTableBill = useCallback(async (id: string, code: string) => {
    try {
      const t = await api.getTabApi(stateRef.current.cafeSlug, id, { code });
      return { ok: true as const, bill: mapApiTab(t) };
    } catch (e: any) {
      return { ok: false as const, error: errMsg(e, "Could not load the bill"), status: e?.status };
    }
  }, []);

  const callStaff = useCallback(async (table: string, kind: ServiceCallKind) => {
    if (!apiOnlineRef.current) return { ok: false as const, error: "No connection. Please wave to the staff." };
    try {
      const r = await api.callStaffApi(stateRef.current.cafeSlug, table, kind);
      return { ok: true as const, again: !!(r && r.again) };
    } catch (e) {
      return { ok: false as const, error: errMsg(e, "Could not reach the staff") };
    }
  }, []);

  const [lang, setLangState] = useState<MenuLang>("en");
  useEffect(() => {
    AsyncStorage.getItem(LANG_KEY)
      .then((v) => {
        if (v === "hi" || v === "en") setLangState(v);
      })
      .catch(() => {});
  }, []);
  const setLang = useCallback((l: MenuLang) => {
    setLangState(l);
    AsyncStorage.setItem(LANG_KEY, l).catch(() => {});
  }, []);

  const setCategoryHindi = useCallback(async (id: string, nameHi: string): Promise<StoreResult> => {
      if (!apiOnlineRef.current && !OFFLINE_DEMO) return {ok: false, error: "Connection unavailable. No live changes were saved."};
    const v = nameHi.trim();
    patch((s) => ({ ...s, categories: s.categories.map((c) => (c.id === id ? { ...c, nameHi: v } : c)) }));
    if (!apiOnlineRef.current) return { ok: true };
    try {
      await api.patchCategory(stateRef.current.cafeSlug, id, { nameHi: v }, ownerPinRef.current);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: errMsg(e, "Could not save the Hindi name") };
    }
  }, [patch]);

  const cancelGuestOrder = useCallback(async (id: string, confirm?: string) => {
    if (!apiOnlineRef.current) return {ok: false as const, error: "No connection. Cancellation has not been confirmed; ask staff."};
    const prev = stateRef.current.orders.find((o) => o.id === id);
    const code = confirm || prev?.confirmCode || "";
    if (prev && prev.status !== "new") {
      return { ok: false as const, error: "Your order is already being made. Please ask staff." };
    }
    patch((s) => ({
      ...s,
      orders: s.orders.map((o) => (o.id === id ? { ...o, status: "cancelled" as OrderStatus } : o)),
    }));
    if (apiOnlineRef.current) {
      try {
        await api.cancelOrderApi(stateRef.current.cafeSlug, id, { confirm: code || undefined });
        return { ok: true as const };
      } catch (e: any) {
        if (prev) {
          patch((s) => ({
            ...s,
            orders: s.orders.map((o) => (o.id === id ? { ...o, status: prev.status } : o)),
          }));
        }
        return { ok: false as const, error: errMsg(e, "Could not cancel order") };
      }
    }
    return { ok: true as const };
  }, [patch]);

  const [authError, setAuthError] = useState("");

  /** Only the offline demo (menu never reached the server) may use the built-in demo PIN. */
  const offlineDemoNow = () =>
    OFFLINE_DEMO && !cafeFromApiRef.current &&
    (stateRef.current.cafeSlug === DEFAULT_SLUG || stateRef.current.cafeSlug === demoCafe.slug);

  const verifyOwnerPin = useCallback(async (pin: string) => {
    setAuthError("");
    if (offlineDemoNow()) return pin === OWNER_PIN;
    try {
      const r = await api.verifyOwner(stateRef.current.cafeSlug, pin);
      if (r.ok) {
        const cred = r.token || pin;
        setOwnerPin(cred);
        // One sign-in: the owner can open the staff board too.
        setStaffPin(cred);
        ordersCursorRef.current = null;
      }
      return r.ok;
    } catch (e) {
      setAuthError(errMsg(e, "Could not check the PIN. Check your connection."));
      return false;
    }
  }, []);

  const verifyStaffPin = useCallback(async (pin: string) => {
    setAuthError("");
    if (offlineDemoNow()) return pin === STAFF_PIN;
    try {
      const r = await api.verifyStaff(stateRef.current.cafeSlug, pin);
      if (r.ok) {
        setStaffPin(r.token || pin);
        ordersCursorRef.current = null;
      }
      return r.ok;
    } catch (e) {
      setAuthError(errMsg(e, "Could not check the PIN. Check your connection."));
      return false;
    }
  }, []);

  const loginWithCredentials = useCallback(
    async (input: { role: "owner" | "staff"; userId: string; password: string; pin: string }) => {
      try {
        if (!apiOnlineRef.current && OFFLINE_DEMO) {
          // Offline demo: cafe1/2/3 + pass + 1234 map to seeded slugs
          const map: Record<string, string> = {
            cafe1: "velvet-bean",
            cafe2: "spice-lane",
            cafe3: "himalayan-beans",
          };
          const slug = map[input.userId.trim().toLowerCase()];
          if (!slug || input.password !== "pass" || input.pin !== "1234") {
            return { ok: false as const, error: "Invalid login (offline demo needs cafe1–3 / pass / 1234)" };
          }
          await loadCafe(slug);
          if (input.role === "owner") {
            setOwnerPin(input.pin);
            setOwnerOk(true);
            ownerOkRef.current = true;
          } else {
            setStaffPin(input.pin);
            setStaffOk(true);
            staffOkRef.current = true;
          }
          const cafeName = stateRef.current.cafe?.name || slug;
          setCafeList([
            {
              slug,
              name: cafeName,
              tagline: stateRef.current.cafe?.tagline,
              currency: stateRef.current.cafe?.currency,
              country: stateRef.current.cafe?.country,
              taxName: stateRef.current.cafe?.taxName,
              taxRate: stateRef.current.cafe?.taxRate,
              accentColor: stateRef.current.cafe?.accentColor,
            },
          ]);
          return { ok: true as const, slug, cafeName };
        }
        const r = await api.loginCafe(input);
        if (!r.ok) return { ok: false as const, error: "Invalid login" };
        await loadCafe(r.slug);
        const cred = r.token || input.pin;
        ordersCursorRef.current = null;
        if (input.role === "owner") {
          setOwnerPin(cred);
          setOwnerOk(true);
          ownerOkRef.current = true;
          // One sign-in: the owner can open the staff board too.
          setStaffPin(cred);
          setStaffOk(true);
          staffOkRef.current = true;
          setMustChangePassword(!!r.mustChangePassword);
        } else {
          setStaffPin(cred);
          setStaffOk(true);
          staffOkRef.current = true;
        }
        setCafeList([
          {
            slug: r.slug,
            name: r.cafeName || stateRef.current.cafe?.name || r.slug,
            tagline: stateRef.current.cafe?.tagline,
            currency: stateRef.current.cafe?.currency,
            country: stateRef.current.cafe?.country,
            taxName: stateRef.current.cafe?.taxName,
            taxRate: stateRef.current.cafe?.taxRate,
            accentColor: stateRef.current.cafe?.accentColor,
          },
        ]);
        return { ok: true as const, slug: r.slug, cafeName: r.cafeName };
      } catch (e: any) {
        return { ok: false as const, error: errMsg(e, "Login failed") };
      }
    },
    [loadCafe, setOwnerOk, setStaffOk, setOwnerPin, setStaffPin],
  );

  const saveCafeCredentials = useCallback(
    async (body: Record<string, unknown>) => {
      try {
        const r = await api.saveCredentials(stateRef.current.cafeSlug, body, ownerPinRef.current);
        if (r.token) {
          setOwnerPin(r.token);
          setStaffPin(r.token);
        }
        if (body.ownerPassword || body.owner_password) setMustChangePassword(false);
        return { ok: true as const, ownerUser: r.ownerUser, staffUser: r.staffUser };
      } catch (e: any) {
        return { ok: false as const, error: errMsg(e, "Could not save credentials") };
      }
    },
    [setOwnerPin, setStaffPin],
  );

  const loadCafeCredentials = useCallback(async () => {
    try {
      return await api.getCredentials(stateRef.current.cafeSlug, ownerPinRef.current);
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<Store>(
    () => ({
      ...state,
      ready,
      apiOnline,
      staffLastSync,
      cafeList,
      ownerOk,
      staffOk,
      ownerPin,
      staffPin,
      setOwnerOk,
      setStaffOk,
      setOwnerPin,
      setStaffPin,
      loadCafe,
      refreshCafeIfChanged,
      refreshOrders,
      refreshCafeList,
      saveCafe,
      addCategory,
      renameCategory,
      deleteCategory,
      upsertItem,
      deleteItem,
      restoreDemo,
      markWelcomed,
      setGuest,
      addToCart,
      setQty,
      removeLine,
      updateLine,
      clearCart,
      placeOrder,
      setOrderStatus,
      fetchGuestOrder,
      rejectOrder,
      acceptOrder,
      callStaff,
      calls,
      refreshCalls,
      closeCall,
      tabs,
      refreshTabs,
      closeTab,
      reopenTab,
      fetchTableBill,
      lang,
      setLang,
      setCategoryHindi,
      cancelGuestOrder,
      undoOrderStatus,
      authError,
      mustChangePassword,
      setMustChangePassword,
      verifyOwnerPin,
      verifyStaffPin,
      loginWithCredentials,
      saveCafeCredentials,
      loadCafeCredentials,
    }),
    [
      state,
      ready,
      apiOnline,
      staffLastSync,
      cafeList,
      ownerOk,
      staffOk,
      ownerPin,
      staffPin,
      loadCafe,
      refreshCafeIfChanged,
      refreshOrders,
      refreshCafeList,
      saveCafe,
      addCategory,
      renameCategory,
      deleteCategory,
      upsertItem,
      deleteItem,
      restoreDemo,
      markWelcomed,
      setGuest,
      addToCart,
      setQty,
      removeLine,
      updateLine,
      clearCart,
      placeOrder,
      setOrderStatus,
      fetchGuestOrder,
      rejectOrder,
      acceptOrder,
      callStaff,
      calls,
      refreshCalls,
      closeCall,
      tabs,
      refreshTabs,
      closeTab,
      reopenTab,
      fetchTableBill,
      lang,
      setLang,
      setCategoryHindi,
      cancelGuestOrder,
      undoOrderStatus,
      authError,
      mustChangePassword,
      setMustChangePassword,
      verifyOwnerPin,
      verifyStaffPin,
      loginWithCredentials,
      saveCafeCredentials,
      loadCafeCredentials,
      setOwnerOk,
      setStaffOk,
      setOwnerPin,
      setStaffPin,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside provider");
  return s;
}

export function emptyItem(categoryId: string): MenuItem {
  return {
    id: nid("item"),
    categoryId,
    name: "",
    description: "",
    price: 0,
    prepMinutes: 5,
    tags: [] as DietaryTag[],
    image:
      "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=80",
    hasMilk: false,
    hasExtraShot: false,
    modifiers: [],
    available: true,
  };
}
