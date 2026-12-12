import { surchargeDefaults, type CafeProfile, type MenuItem, type ModifierGroup, type ModifierSelection } from "./types";

export function parseModifiers(raw: unknown): ModifierGroup[] {
  if (!raw) return [];
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw || "[]");
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((g: any) => {
      if (!g || typeof g !== "object") return null;
      const id = String(g.id || "group");
      const options = Array.isArray(g.options)
        ? g.options
            .map((o: any) => {
              if (!o || typeof o !== "object") return null;
              const price = Number(o.price);
              return {
                id: String(o.id || "opt"),
                name: String(o.name || o.id || "Option"),
                price: Number.isFinite(price) && price >= 0 ? price : 0,
              };
            })
            .filter(Boolean)
        : [];
      const max = Number(g.max);
      return {
        id,
        name: String(g.name || id),
        required: !!g.required,
        max: Number.isFinite(max) && max > 0 ? Math.min(99, Math.floor(max)) : 1,
        options: options as ModifierGroup["options"],
      };
    })
    .filter(Boolean) as ModifierGroup[];
}

export function defaultMilkGroup(currency?: string): ModifierGroup {
  const { altMilk } = surchargeDefaults(currency);
  return {
    id: "milk",
    name: "Milk",
    required: false,
    max: 1,
    options: [
      { id: "whole", name: "Whole", price: 0 },
      { id: "oat", name: "Oat", price: altMilk },
      { id: "almond", name: "Almond", price: altMilk },
      { id: "skim", name: "Skim", price: 0 },
    ],
  };
}

export function defaultExtraShotGroup(currency?: string): ModifierGroup {
  const { extraShot } = surchargeDefaults(currency);
  return {
    id: "extra-shot",
    name: "Extra shot",
    required: false,
    max: 1,
    options: [{ id: "yes", name: "Extra shot", price: extraShot }],
  };
}

/** Effective modifiers for UI — structured first, else legacy flags. */
export function effectiveModifiers(
  item: Pick<MenuItem, "modifiers" | "hasMilk" | "hasExtraShot">,
  cafe?: Pick<CafeProfile, "currency" | "altMilkPrice" | "extraShotPrice">,
): ModifierGroup[] {
  const parsed = parseModifiers(item.modifiers);
  if (parsed.length) return parsed;
  const currency = cafe?.currency;
  const sur = surchargeDefaults(currency);
  const alt =
    cafe && Number.isFinite(Number(cafe.altMilkPrice)) ? Number(cafe.altMilkPrice) : sur.altMilk;
  const shot =
    cafe && Number.isFinite(Number(cafe.extraShotPrice)) ? Number(cafe.extraShotPrice) : sur.extraShot;
  const out: ModifierGroup[] = [];
  if (item.hasMilk) {
    out.push({
      id: "milk",
      name: "Milk",
      required: false,
      max: 1,
      options: [
        { id: "whole", name: "Whole", price: 0 },
        { id: "oat", name: "Oat", price: alt },
        { id: "almond", name: "Almond", price: alt },
        { id: "skim", name: "Skim", price: 0 },
      ],
    });
  }
  if (item.hasExtraShot) {
    out.push({
      id: "extra-shot",
      name: "Extra shot",
      required: false,
      max: 1,
      options: [{ id: "yes", name: "Extra shot", price: shot }],
    });
  }
  return out;
}

export function itemHasOptions(item: Pick<MenuItem, "modifiers" | "hasMilk" | "hasExtraShot">): boolean {
  return effectiveModifiers(item).length > 0;
}

export function selectionsKey(sels?: ModifierSelection[]): string {
  if (!sels?.length) return "";
  return sels
    .map((s) => `${s.groupId}:${s.optionId}`)
    .sort()
    .join("|");
}

export function priceWithSelections(
  basePrice: number,
  modifiers: ModifierGroup[],
  selections?: ModifierSelection[],
): number {
  let unit = Number(basePrice) || 0;
  for (const sel of selections || []) {
    const group = modifiers.find((g) => g.id === sel.groupId);
    const opt = group?.options.find((o) => o.id === sel.optionId);
    if (opt) unit += Number(opt.price) || 0;
  }
  return Math.round(unit * 100) / 100;
}

export function blurbFromSelections(
  modifiers: ModifierGroup[],
  selections: ModifierSelection[] | undefined,
  currency: string,
  moneyFn: (n: number, c?: string) => string,
): string {
  if (!selections?.length) return "";
  const bits: string[] = [];
  for (const sel of selections) {
    const group = modifiers.find((g) => g.id === sel.groupId);
    const opt = group?.options.find((o) => o.id === sel.optionId);
    if (!opt) continue;
    bits.push(opt.price ? `${opt.name} +${moneyFn(opt.price, currency)}` : opt.name);
  }
  return bits.join(" · ");
}

export function legacyFromSelections(selections?: ModifierSelection[]): {
  milk?: string;
  extraShot?: boolean;
} {
  let milk: string | undefined;
  let extraShot: boolean | undefined;
  for (const sel of selections || []) {
    if (sel.groupId === "milk") milk = sel.optionId;
    if (sel.groupId === "extra-shot") extraShot = true;
  }
  return { milk, extraShot };
}

export function nidShort(prefix = "mod"): string {
  return `${prefix}-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Picked options per group id (a group with max > 1 can hold several). */
export type PickedOptions = Record<string, string[]>;

/**
 * Starting choices for the options popup. Nothing that costs extra is ever
 * picked for the guest: required groups start on their first free option
 * (or their first option when none is free), and optional single-choice groups
 * with several options start on their first free one (e.g. Whole milk).
 * Optional add-ons such as an extra shot start unticked.
 */
export function initialPicked(mods: ModifierGroup[]): PickedOptions {
  const out: PickedOptions = {};
  for (const g of mods) {
    if (!g.options.length) continue;
    const free = g.options.find((o) => !(Number(o.price) > 0));
    if (g.required) {
      out[g.id] = [(free || g.options[0]).id];
    } else if ((g.max ?? 1) === 1 && g.options.length > 1 && free) {
      out[g.id] = [free.id];
    }
  }
  return out;
}

/** Tap an option: single-choice groups switch (or untick when optional); multi-choice groups toggle up to max. */
export function togglePicked(
  mods: ModifierGroup[],
  picked: PickedOptions,
  groupId: string,
  optionId: string,
): PickedOptions {
  const g = mods.find((m) => m.id === groupId);
  if (!g || !g.options.some((o) => o.id === optionId)) return picked;
  const cur = picked[groupId] || [];
  const on = cur.includes(optionId);
  let next: string[];
  const max = g.max ?? 1;
  if (max <= 1) {
    if (on) next = g.required ? cur : [];
    else next = [optionId];
  } else if (on) {
    next = cur.filter((id) => id !== optionId);
    if (g.required && !next.length) next = cur;
  } else {
    next = cur.length >= max ? cur : [...cur, optionId];
  }
  const out = { ...picked };
  if (next.length) out[groupId] = next;
  else delete out[groupId];
  return out;
}

export function selectionsFromPicked(mods: ModifierGroup[], picked: PickedOptions): ModifierSelection[] {
  const out: ModifierSelection[] = [];
  for (const g of mods) {
    for (const optionId of picked[g.id] || []) out.push({ groupId: g.id, optionId });
  }
  return out;
}

/** Returns a message when a required group has no choice, else null. */
export function missingRequired(mods: ModifierGroup[], selections: ModifierSelection[]): string | null {
  for (const g of mods) {
    if (g.required && !selections.some((s) => s.groupId === g.id)) return `Choose ${g.name.toLowerCase()}`;
  }
  return null;
}
