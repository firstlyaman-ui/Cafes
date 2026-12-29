/**
 * Kitchen + cashier helpers merged in from the old AI Studio app ("cafe-"):
 * prep-timer progress, cash change, and a simple "today" sales summary.
 * Pure functions only, so they are easy to test and reuse.
 */
import type { Order } from "./types";

export type PrepProgress = {
  /** 0..1 share of the estimated wait that has passed */
  ratio: number;
  elapsedMin: number;
  targetMin: number;
  /** true once the ticket is past its estimated wait */
  late: boolean;
};

/** How far a ticket is through its estimated prep time. */
export function prepProgress(order: Pick<Order, "createdAt" | "estimatedWait">, now = Date.now()): PrepProgress {
  const targetMin = Math.max(2, Number(order.estimatedWait) || 0);
  const elapsedMin = Math.max(0, (now - Number(order.createdAt || now)) / 60000);
  const ratio = Math.min(1, elapsedMin / targetMin);
  return { ratio, elapsedMin, targetMin, late: elapsedMin > targetMin };
}

/** Parse what the cashier typed ("500", "₹ 1,000") into a number. */
export function parseCash(raw: string): number {
  const cleaned = String(raw || "").trim().replace(/^(?:₹|NPR|Rs|\$)\s*/i, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Change to hand back; negative means the guest still owes that much. */
export function changeDue(total: number, tendered: number): number {
  return Math.round((tendered - total) * 100) / 100;
}

/** Quick-tender buttons: the exact amount, then the next round notes above it. */
export function quickTenders(total: number, currency = "INR"): number[] {
  const steps = currency === "USD" ? [5, 10, 20, 50, 100] : [50, 100, 200, 500, 2000];
  const out = new Set<number>([Math.ceil(total)]);
  for (const s of steps) {
    const v = Math.ceil(total / s) * s;
    if (v > total) out.add(v);
    if (out.size >= 4) break;
  }
  return [...out].sort((a, b) => a - b);
}

function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export type DaySummary = {
  /** Orders with a recorded payment timestamp today */
  orders: number;
  revenue: number;
  average: number;
  cancelled: number;
  open: number;
  topItem: { name: string; qty: number } | null;
};

/** Today's numbers for the staff board (device local day). */
export function daySummary(orders: Order[], now = Date.now()): DaySummary {
  const from = startOfDay(now);
  const today = orders.filter((o) => Number(o.createdAt) >= from);
  const taken = orders.filter((o) => o.status !== "cancelled" && Number(o.paidAt) >= from && Number(o.paidAt) <= now && Number(o.paidAt) > 0);
  const revenue = Math.round(taken.reduce((n, o) => n + (Number(o.total) || 0), 0) * 100) / 100;
  const counts = new Map<string, number>();
  for (const o of taken) for (const l of o.items) counts.set(l.name, (counts.get(l.name) || 0) + l.qty);
  let topItem: DaySummary["topItem"] = null;
  for (const [name, qty] of counts) if (!topItem || qty > topItem.qty) topItem = { name, qty };
  return {
    orders: taken.length,
    revenue,
    average: taken.length ? Math.round((revenue / taken.length) * 100) / 100 : 0,
    cancelled: today.filter((o) => o.status === "cancelled").length,
    open: orders.filter((o) => o.status === "new" || o.status === "preparing").length,
    topItem,
  };
}
