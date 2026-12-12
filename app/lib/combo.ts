import { money } from "@/lib/format";
import { itemName, t } from "@/lib/i18n";
import type { MenuItem, MenuLang } from "@/lib/types";

/** "Includes Flat white + Croissant · save ₹40" for a combo, or "" for a plain item. */
export function comboLine(item: MenuItem, all: MenuItem[], lang: MenuLang, currency: string): string {
  const parts = (item.includes || [])
    .map((id) => all.find((x) => x.id === id))
    .filter((x): x is MenuItem => !!x);
  if (!parts.length) return "";
  const worth = parts.reduce((s, p) => s + (Number(p.price) || 0), 0);
  const save = Math.round((worth - item.price) * 100) / 100;
  const names = parts.map((p) => itemName(p, lang)).join(" + ");
  return `${t(lang, "comboIncludes")} ${names}${save > 0 ? ` · ${t(lang, "comboSave")} ${money(save, currency)}` : ""}`;
}
