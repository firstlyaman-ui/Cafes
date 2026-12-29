import { retryRead } from "./readRetry";
import { CUSTOMER_URL } from "./appRole";
const DEV_DEFAULT = "http://localhost:8787";
const PROD_DEFAULT = "https://cafeqr-api.vercel.app";

function resolveApiBase(): string {
  const fromEnv =
    typeof process !== "undefined" ? process.env.EXPO_PUBLIC_API_URL?.trim() : undefined;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  // Expo production / static export: never bake localhost
  if (typeof __DEV__ !== "undefined" && __DEV__) return DEV_DEFAULT;
  return PROD_DEFAULT;
}

export const API_BASE = resolveApiBase();

export type ApiCafeListItem = {
  slug: string;
  name: string;
  tagline: string;
  currency?: string;
  country?: string;
  taxName?: string;
  taxRate?: number;
  accentColor?: string;
};

export type ApiCafe = {
  id?: number;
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
};

export type ApiItem = {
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
  active?: boolean;
  available?: boolean;
};

export type ApiErrorBody = {
  error?: string | { code?: string; message?: string };
};

export class ApiError extends Error {
  status: number;
  code: string;
  data: unknown;

  constructor(message: string, opts: { status: number; code?: string; data?: unknown }) {
    super(message);
    this.name = "ApiError";
    this.status = opts.status;
    this.code = opts.code || "HTTP_ERROR";
    this.data = opts.data;
  }
}

function extractError(data: any, status: number): { message: string; code: string } {
  if (data && typeof data.error === "object" && data.error) {
    return {
      message: String(data.error.message || data.error.code || `HTTP ${status}`),
      code: String(data.error.code || "HTTP_ERROR"),
    };
  }
  if (data && typeof data.error === "string") {
    return { message: data.error, code: "HTTP_ERROR" };
  }
  return { message: `HTTP ${status}`, code: "HTTP_ERROR" };
}

const DEFAULT_TIMEOUT_MS = 12000;

export function isSessionToken(v: string | undefined | null): boolean {
  return typeof v === "string" && v.startsWith("v1.");
}

export type SignInResult = { ok: boolean; role?: string; token?: string; expiresAt?: number };

async function req<T>(
  path: string,
  opts: RequestInit & {
    ownerPin?: string;
    staffPin?: string;
    adminToken?: string;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(opts.body ? { "Content-Type": "application/json" } : {}),
    ...(opts.headers as Record<string, string>),
  };
  // After sign-in the app holds a token, not the PIN; tokens go in the Authorization header.
  const cred = opts.ownerPin || opts.staffPin;
  if (cred && isSessionToken(cred)) {
    headers.Authorization = `Bearer ${cred}`;
  } else {
    if (opts.ownerPin) headers["X-Owner-Pin"] = opts.ownerPin;
    if (opts.staffPin) headers["X-Staff-Pin"] = opts.staffPin;
  }
  if (opts.adminToken) headers["X-Admin-Token"] = opts.adminToken;
  const { ownerPin: _o, staffPin: _s, adminToken: _a, timeoutMs, ...rest } = opts;

  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const ms = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      ...rest,
      headers,
      signal: ctrl?.signal ?? rest.signal,
    });
    text = await res.text();
  } catch (e: any) {
    if (timer) clearTimeout(timer);
    const aborted = e?.name === "AbortError";
    throw new ApiError(aborted ? "Request timed out — check your connection" : "Network error — API unreachable", {
      status: 0,
      code: aborted ? "TIMEOUT" : "NETWORK",
      data: e,
    });
  }
  if (timer) clearTimeout(timer);

  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const { message, code } = extractError(data, res.status);
    throw new ApiError(message, { status: res.status, code, data });
  }
  return data as T;
}

export type HealthStatus = {
  ok: boolean;
  db?: "up" | "down";
  driver?: string;
  version?: string;
};

export async function healthCheck(): Promise<boolean> {
  try {
    const h = await getHealth();
    return !!h.ok;
  } catch {
    return false;
  }
}

export async function getHealth(): Promise<HealthStatus> {
  return req<HealthStatus>("/health", { timeoutMs: DEFAULT_TIMEOUT_MS });
}

export function listCafes() {
  return retryRead(() => req<ApiCafeListItem[]>("/cafes"));
}

export function getCafe(slug: string) {
  return retryRead(() => req<{
    cafe: ApiCafe;
    categories: { id: string; name: string; sort: number }[];
    items: ApiItem[];
    bestsellers?: string[];
  }>(`/cafes/${encodeURIComponent(slug)}`));
}

/** Cheap check: the server answers { unchanged: true } when the menu is the same as `since`. */
export function getCafeIfChanged(slug: string, since: number) {
  return req<
    | { unchanged: true; updatedAt: number }
    | {
        unchanged?: false;
        cafe: ApiCafe;
        categories: { id: string; name: string; sort: number }[];
        items: ApiItem[];
        bestsellers?: string[];
      }
  >(`/cafes/${encodeURIComponent(slug)}?since=${encodeURIComponent(String(since || 0))}`, { timeoutMs: 8000 });
}

export function createCafe(body: Record<string, unknown>, adminToken?: string) {
  return req("/cafes", { method: "POST", body: JSON.stringify(body), adminToken });
}

export function patchCafe(slug: string, body: Record<string, unknown>, ownerPin: string) {
  return req<ApiCafe>(`/cafes/${encodeURIComponent(slug)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    ownerPin,
  });
}

export function verifyOwner(slug: string, pin: string) {
  return req<SignInResult>(`/cafes/${encodeURIComponent(slug)}/verify-owner`, {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}

export function verifyStaff(slug: string, pin: string) {
  return req<SignInResult>(`/cafes/${encodeURIComponent(slug)}/verify-staff`, {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}

export function loginCafe(body: { role: "owner" | "staff"; userId: string; password: string; pin: string }) {
  return req<{
    ok: boolean;
    role: string;
    slug: string;
    cafeName: string;
    userId: string;
    token?: string;
    expiresAt?: number;
    mustChangePassword?: boolean;
  }>("/auth/login", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getCredentials(slug: string, ownerPin: string) {
  return req<{ ownerUser: string; staffUser: string }>(`/cafes/${encodeURIComponent(slug)}/credentials`, {
    ownerPin,
  });
}

export function saveCredentials(slug: string, body: Record<string, unknown>, ownerPin: string) {
  return req<{ ok: boolean; ownerUser: string; staffUser: string; token?: string; expiresAt?: number }>(
    `/cafes/${encodeURIComponent(slug)}/credentials`,
    {
      method: "POST",
      body: JSON.stringify(body),
      ownerPin,
    },
  );
}

export function postCategory(slug: string, name: string, ownerPin: string) {
  return req(`/cafes/${encodeURIComponent(slug)}/categories`, {
    method: "POST",
    body: JSON.stringify({ name }),
    ownerPin,
  });
}

export type ScannedMenuItem = { category: string; name: string; description: string; price: number };

/** Owner only: read a photo of a paper menu and return draft items (nothing is saved). */
export function scanMenuPhoto(
  slug: string,
  body: { imageBase64: string; mimeType: string },
  ownerPin: string,
) {
  return req<{ items: ScannedMenuItem[]; model: string }>(`/cafes/${encodeURIComponent(slug)}/menu/scan`, {
    method: "POST",
    body: JSON.stringify(body),
    ownerPin,
    timeoutMs: 60000,
  });
}

export function patchCategory(slug: string, id: string, body: Record<string, unknown>, ownerPin: string) {
  return req(`/cafes/${encodeURIComponent(slug)}/categories/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    ownerPin,
  });
}

export function deleteCategory(slug: string, id: string, ownerPin: string) {
  return req(`/cafes/${encodeURIComponent(slug)}/categories/${encodeURIComponent(id)}`, {
    method: "DELETE",
    ownerPin,
  });
}

export function postItem(slug: string, body: Record<string, unknown>, ownerPin: string) {
  return req(`/cafes/${encodeURIComponent(slug)}/items`, {
    method: "POST",
    body: JSON.stringify(body),
    ownerPin,
  });
}

export function patchItem(slug: string, id: string, body: Record<string, unknown>, ownerPin: string) {
  return req(`/cafes/${encodeURIComponent(slug)}/items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    ownerPin,
  });
}

export function deleteItem(slug: string, id: string, ownerPin: string) {
  return req(`/cafes/${encodeURIComponent(slug)}/items/${encodeURIComponent(id)}`, {
    method: "DELETE",
    ownerPin,
  });
}

/** Owner only: what each item costs to make, by item id. */
export function getItemCosts(slug: string, ownerPin: string) {
  return req<Record<string, number | null>>(`/cafes/${encodeURIComponent(slug)}/item-costs`, { ownerPin });
}

export type ReportItem = {
  itemId: string;
  name: string;
  category: string;
  qty: number;
  revenue: number;
  share: number;
  marginPerUnit: number | null;
  matrix: "star" | "plowhorse" | "puzzle" | "dog" | null;
};

export type Report = {
  range: { from: number; to: number; tzOffsetMin: number };
  currency: string;
  today: {
    sales: number;
    orders: number;
    averageBill: number;
    tax: number;
    cash: number;
    upi: number;
    card: number;
    openOrders: number;
    cancelledOrders: number;
    cancelledValue: number;
    vsLastWeek: { sales: number | null; orders: number | null; averageBill: number | null };
    lastWeek: { sales: number; orders: number; averageBill: number };
  };
  byDay: { date: string; sales: number; orders: number }[];
  heatmap: { weekday: string; hours: number[] }[];
  items: ReportItem[];
  unsoldItems: { itemId: string; name: string; category: string }[];
  menuMatrix: { averageMargin: number; costsMissing: number };
  addOnRate: number;
  categoryMix: { name: string; sales: number; share: number }[];
  offers?: { orders: number; discountGiven: number; stampRewards: number; salesWithOffer: number };
  dining: { dineIn: number; takeaway: number };
  guests: {
    withPhone: number;
    newGuests: number;
    returning: number;
    repeatRate: number;
    top: { name: string; phoneEnd: string; visits: number; spent: number }[];
  };
  operations: {
    averagePrepMinutes: number;
    averageOrderToCashMinutes: number;
    lateOrders: number;
    latePercent: number;
    cancellations: { reason: string; count: number }[];
    byTable: { table: string; orders: number; sales: number }[];
  };
  close: {
    cashExpected: number;
    upi: number;
    card: number;
    taxName: string;
    taxRate: number;
    taxCollected: number;
    cgst: number | null;
    sgst: number | null;
    sales: number;
    orders: number;
  };
};

function reportQuery(range: { from: number; to: number }) {
  const tz = -new Date().getTimezoneOffset();
  return `from=${range.from}&to=${range.to}&tz=${tz}`;
}

/** Owner only: sales, items, guests and the daily close for a date range. */
export function getReport(slug: string, range: { from: number; to: number }, ownerPin: string) {
  return req<Report>(`/cafes/${encodeURIComponent(slug)}/reports?${reportQuery(range)}`, { ownerPin, timeoutMs: 30000 });
}

/** Owner only: the orders in a range as a CSV file's text. */
export async function getReportCsv(slug: string, range: { from: number; to: number }, ownerPin: string) {
  const headers: Record<string, string> = isSessionToken(ownerPin)
    ? { Authorization: `Bearer ${ownerPin}` }
    : { "X-Owner-Pin": ownerPin };
  const res = await fetch(`${API_BASE}/cafes/${encodeURIComponent(slug)}/reports/orders.csv?${reportQuery(range)}`, {
    headers,
    cache: "no-store",
  });
  if (!res.ok) throw new ApiError("Could not download the orders file", { status: res.status, code: "CSV", data: null });
  return res.text();
}

export function restoreDemoCafe(slug: string, ownerPin: string) {
  return req<{
    ok: boolean;
    cafe: ApiCafe;
    categories: { id: string; name: string; sort: number }[];
    items: ApiItem[];
  }>(`/cafes/${encodeURIComponent(slug)}/restore-demo`, {
    method: "POST",
    body: JSON.stringify({}),
    ownerPin,
  });
}

export function listOrders(slug: string, staffPin: string, opts: { since?: number; from?: number } = {}) {
  const q = new URLSearchParams();
  if (opts.since) q.set("since", String(opts.since));
  if (opts.from) q.set("from", String(opts.from));
  const qs = q.toString();
  return req<any[]>(`/cafes/${encodeURIComponent(slug)}/orders${qs ? `?${qs}` : ""}`, { staffPin });
}

/** Put an order back to its previous status (staff, within a minute). */
export function undoOrderStatus(slug: string, id: string, staffPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/orders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ undo: true }),
    staffPin,
  });
}

export function placeOrderApi(slug: string, body: Record<string, unknown>) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/orders`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchOrder(slug: string, id: string, status: string, staffPin: string, paymentMethod?: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/orders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(paymentMethod ? { status, paymentMethod } : { status }),
    staffPin,
  });
}

/** Staff accept a new order so the kitchen can start it. */
export function acceptOrderApi(slug: string, id: string, staffPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/orders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ accept: true }),
    staffPin,
  });
}

/** A guest asks for a waiter or the bill from their table. */
export function callStaffApi(slug: string, table: string, kind: "waiter" | "bill") {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/calls`, {
    method: "POST",
    body: JSON.stringify({ table, kind }),
  });
}

/** Staff: open calls from tables. */
export function listCallsApi(slug: string, staffPin: string) {
  return req<any[]>(`/cafes/${encodeURIComponent(slug)}/calls`, { staffPin });
}

/** Staff: mark a call handled. */
export function closeCallApi(slug: string, id: number, staffPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/calls/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: JSON.stringify({ done: true }),
    staffPin,
  });
}

/** Staff: open table bills, plus ones closed in the last minute (for undo). */
export function listTabsApi(slug: string, staffPin: string) {
  return req<any[]>(`/cafes/${encodeURIComponent(slug)}/tabs`, { staffPin });
}

/** A table's bill. Guests pass the bill code; staff pass their PIN. */
export function getTabApi(slug: string, id: string, opts: { code?: string; staffPin?: string } = {}) {
  const q = opts.code ? `?code=${encodeURIComponent(opts.code)}` : "";
  return req<any>(`/cafes/${encodeURIComponent(slug)}/tabs/${encodeURIComponent(id)}${q}`, {
    staffPin: opts.staffPin,
  });
}

/** Staff: table paid, close the bill. */
export function closeTabApi(slug: string, id: string, paymentMethod: string, staffPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/tabs/${encodeURIComponent(id)}/close`, {
    method: "POST",
    body: JSON.stringify({ paymentMethod }),
    staffPin,
  });
}

/** Staff: undo a close within a minute. */
export function reopenTabApi(slug: string, id: string, staffPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/tabs/${encodeURIComponent(id)}/reopen`, {
    method: "POST",
    body: "{}",
    staffPin,
  });
}

/** Guest cancel (or staff) — status cancelled. Guest must pass confirm code. */
export function cancelOrderApi(
  slug: string,
  id: string,
  opts: { confirm?: string; staffPin?: string; reason?: string } = {},
) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/orders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "cancelled", confirm: opts.confirm || undefined, reason: opts.reason || undefined }),
    staffPin: opts.staffPin,
  });
}

export function deleteOrder(slug: string, id: string, staffPin: string) {
  return req<{ ok: boolean }>(`/cafes/${encodeURIComponent(slug)}/orders/${encodeURIComponent(id)}`, {
    method: "DELETE",
    staffPin,
  });
}

export function getOrder(
  slug: string,
  id: string,
  opts: { confirm?: string; staffPin?: string } = {},
) {
  const q = opts.confirm ? `?confirm=${encodeURIComponent(opts.confirm)}` : "";
  return req<any>(`/cafes/${encodeURIComponent(slug)}/orders/${encodeURIComponent(id)}${q}`, {
    staffPin: opts.staffPin,
  });
}

export function guestPath(slug: string, table: string) {
  const t = String(table).replace(/\D/g, "").padStart(2, "0") || "01";
  return `/c/${slug}/t/${t}`;
}

/** Public web origin baked into printable QR payloads. */
export const PUBLIC_WEB_ORIGIN = CUSTOMER_URL;

export function tableUrlFor(slug: string, table: number | string) {
  const path = guestPath(slug, String(table));
  // Printed / shared QR codes must always open the customer app, never staff/owner origins.
  if (typeof window !== "undefined" && window.location?.origin) {
    const origin = window.location.origin.replace(/\/$/, "");
    if (/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(origin)) {
      return `${PUBLIC_WEB_ORIGIN}${path}`;
    }
    // If this build is already the customer app, same-origin is fine.
    if (origin === PUBLIC_WEB_ORIGIN || /cafeqred\.vercel\.app$/i.test(origin) || /cafeqr-five\.vercel\.app$/i.test(origin)) {
      return `${origin}${path}`;
    }
  }
  return `${PUBLIC_WEB_ORIGIN}${path}`;
}

/** Owner: list, make and switch promo codes. */
export function listPromosApi(slug: string, ownerPin: string) {
  return req<any[]>(`/cafes/${encodeURIComponent(slug)}/promos`, { ownerPin });
}
export function createPromoApi(slug: string, body: Record<string, unknown>, ownerPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/promos`, { method: "POST", body: JSON.stringify(body), ownerPin });
}
export function patchPromoApi(slug: string, id: string, body: Record<string, unknown>, ownerPin: string) {
  return req<any>(`/cafes/${encodeURIComponent(slug)}/promos/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    ownerPin,
  });
}
/** Guest: check a code against the bag before ordering. */
export function checkPromoApi(slug: string, code: string, subtotal: number) {
  return req<{ code: string; label: string; discount: number }>(`/cafes/${encodeURIComponent(slug)}/promos/check`, {
    method: "POST",
    body: JSON.stringify({ code, subtotal }),
  });
}
/** Guest: stamps for a mobile number (a count only). */
export function stampsApi(slug: string, phone: string) {
  return req<{ goal: number; stamps: number; rewardReady: boolean; rewardMax: number }>(
    `/cafes/${encodeURIComponent(slug)}/stamps?phone=${encodeURIComponent(phone)}`,
  );
}
