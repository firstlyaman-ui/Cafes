/**
 * Remembers this phone's recent orders (id, PIN and table bill link), so a guest who reloads
 * or comes back to the menu can still open their order and their table's bill.
 * Kept for 12 hours on this device only. Nothing here is sent anywhere.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

const KEY = "cafes.guestOrders.v1";
const KEEP_MS = 12 * 60 * 60 * 1000;
const MAX = 10;

export type SavedOrder = {
  id: string;
  confirm: string;
  slug: string;
  table: string;
  tabId?: string;
  tabCode?: string;
  at: number;
};

let cache: SavedOrder[] | null = null;
const listeners = new Set<(list: SavedOrder[]) => void>();

function fresh(list: SavedOrder[]) {
  const now = Date.now();
  return list.filter((o) => o && o.id && now - o.at < KEEP_MS).slice(0, MAX);
}

async function load(): Promise<SavedOrder[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    cache = fresh(Array.isArray(parsed) ? parsed : []);
  } catch {
    cache = [];
  }
  return cache;
}

export async function saveGuestOrder(o: Omit<SavedOrder, "at">) {
  const list = await load();
  cache = fresh([{ ...o, at: Date.now() }, ...list.filter((x) => x.id !== o.id)]);
  listeners.forEach((fn) => fn(cache!));
  AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch(() => {});
}

/** The newest order this phone placed at this table in the last 12 hours, if any. */
export function useLatestTableOrder(slug: string, table: string): SavedOrder | null {
  const [list, setList] = useState<SavedOrder[]>(cache || []);
  useEffect(() => {
    let live = true;
    void load().then((l) => live && setList(l));
    const fn = (l: SavedOrder[]) => setList(l);
    listeners.add(fn);
    return () => {
      live = false;
      listeners.delete(fn);
    };
  }, []);
  return fresh(list).find((o) => o.slug === slug && o.table === table) || null;
}

export function orderHref(o: Pick<SavedOrder, "id" | "confirm">) {
  return `/order/${o.id}?confirm=${encodeURIComponent(o.confirm || "")}`;
}

export function billHref(o: Pick<SavedOrder, "tabId" | "tabCode">) {
  return o.tabId && o.tabCode ? `/bill/${o.tabId}?code=${encodeURIComponent(o.tabCode)}` : "";
}
