/** Normalize a table id to CafeQR's two-digit form (e.g. "4" → "04"). */
export function padTable(table: string | number): string {
  const digits = String(table).replace(/\D/g, "");
  return digits.padStart(2, "0") || "01";
}

/** Validate cafe slug: lowercase letters, digits, hyphens. */
export function normalizeSlug(slug: string): string {
  const s = String(slug || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!s) throw new Error("slug is required");
  return s;
}
