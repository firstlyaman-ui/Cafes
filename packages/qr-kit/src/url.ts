import { normalizeSlug, padTable } from "./pad.js";

export type GuestUrlInput = {
  /** Origin of the CafeQR customer app, e.g. https://cafeqred.vercel.app */
  customerOrigin: string;
  /** Cafe slug, e.g. velvet-bean */
  slug: string;
  /** Table number or padded id, e.g. 4 or "04" */
  table: string | number;
};

export type GuestPathParts = {
  slug: string;
  table: string;
};

/**
 * Build a CafeQR guest table URL:
 * `{origin}/c/{slug}/t/{table}` with table zero-padded to 2 digits.
 */
export function buildGuestUrl(input: GuestUrlInput): string {
  const origin = String(input.customerOrigin || "").replace(/\/+$/, "");
  if (!origin) throw new Error("customerOrigin is required");
  try {
    // Validate origin shape
    new URL(origin);
  } catch {
    throw new Error(`invalid customerOrigin: ${input.customerOrigin}`);
  }
  const slug = normalizeSlug(input.slug);
  const table = padTable(input.table);
  return `${origin}/c/${slug}/t/${table}`;
}

/**
 * Build only the pathname `/c/{slug}/t/{table}`.
 */
export function buildGuestPath(slug: string, table: string | number): string {
  return `/c/${normalizeSlug(slug)}/t/${padTable(table)}`;
}

const GUEST_PATH_RE = /^\/c\/([a-z0-9-]+)\/t\/(\d{1,4})\/?$/i;

/**
 * Parse a CafeQR guest pathname into `{ slug, table }` (table padded).
 * Returns null if the path is not a guest table route.
 */
export function parseGuestPath(pathname: string): GuestPathParts | null {
  const raw = String(pathname || "").trim();
  // Allow full URLs by extracting pathname
  let path = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      path = new URL(raw).pathname;
    } catch {
      return null;
    }
  }
  const m = path.match(GUEST_PATH_RE);
  if (!m) return null;
  return { slug: m[1].toLowerCase(), table: padTable(m[2]) };
}
