/**
 * Build-time app role.
 * "all" is the one CafeQred site: guest menu, staff board (/staff) and owner
 * setup (/owner) on one address. "staff" and "owner" are the old separate
 * sites; they now only forward visitors to the same page on the one site.
 */

export type AppRole = "all" | "staff" | "owner";

/**
 * Expo/Metro only inlines *static* `process.env.EXPO_PUBLIC_*` access.
 * Dynamic `process.env[name]` stays as a runtime lookup and is empty in the
 * browser — which previously made every role build behave as "customer".
 */
function normalizeRole(raw: string | undefined): AppRole {
  const r = (raw || "all").toLowerCase().replace(/_/g, "-");
  if (r === "staff" || r === "cafeqr-staff" || r === "cafeqred-staff") return "staff";
  if (r === "owner" || r === "cafeqr-owner" || r === "cafeqred-owner") return "owner";
  return "all";
}

export const APP_ROLE: AppRole = normalizeRole(
  typeof process !== "undefined" ? process.env.EXPO_PUBLIC_APP_ROLE : undefined,
);

/** True on an old staff or owner address that should send people to the one site. */
export const IS_LEGACY_FORWARDER = APP_ROLE !== "all";

export const CUSTOMER_URL = (
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_CUSTOMER_URL : undefined) ||
  "https://cafeqred.vercel.app"
).replace(/\/$/, "");

/** Staff board and owner setup live on the one site, at /staff and /owner. */
export const STAFF_URL = CUSTOMER_URL;

export const OWNER_URL = CUSTOMER_URL;

/** The one site serves guests, staff and owners. */
export function isCustomerApp() {
  return APP_ROLE === "all";
}
export function isStaffApp() {
  return APP_ROLE === "staff";
}
export function isOwnerApp() {
  return APP_ROLE === "owner";
}

/** Initial route for this build. */
export function roleHomePath(): string {
  if (APP_ROLE === "staff") return "/staff";
  if (APP_ROLE === "owner") return "/owner";
  return "/";
}

/** Every page is served by the one site; old sites forward everything. */
export function pathAllowedForRole(_pathname: string): boolean {
  return APP_ROLE === "all";
}

/** Same page on the one site, for an old staff or owner address. */
export function forwardUrl(pathname: string, search = ""): string {
  let p = pathname && pathname !== "/" ? pathname : roleHomePath();
  if (!p.startsWith("/")) p = `/${p}`;
  return `${CUSTOMER_URL}${p}${search || ""}`;
}

/** In-site paths, for buttons that move between guest, staff and owner. */
export function staffBoardPath(slug?: string) {
  return slug ? `/staff?slug=${encodeURIComponent(slug)}` : "/staff";
}
export function ownerSetupPath(slug?: string) {
  return slug ? `/owner?slug=${encodeURIComponent(slug)}` : "/owner";
}

export function staffBoardUrl(slug?: string) {
  const q = slug ? `?slug=${encodeURIComponent(slug)}` : "";
  return `${STAFF_URL}/staff${q}`;
}

export function ownerSetupUrl(slug?: string) {
  const q = slug ? `?slug=${encodeURIComponent(slug)}` : "";
  return `${OWNER_URL}/owner${q}`;
}

export function customerTableUrl(slug: string, table = "04") {
  const t = String(table).replace(/\D/g, "").padStart(2, "0") || "01";
  return `${CUSTOMER_URL}/c/${encodeURIComponent(slug)}/t/${t}`;
}

export function openExternal(url: string) {
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Linking = require("expo-linking");
    void Linking.openURL(url);
  } catch {
    // no-op
  }
}
