import { Platform, Share } from "react-native";

import { customerTableUrl } from "./appRole";
import { gstHalfLabel, isGstSplit, money, offerLabel, optionBlurb, orderTaxRate, tableLabel, taxLabel } from "./format";
import { paymentConfirmed, paymentSummary } from "./paymentState";
import type { CafeProfile, MenuItem, Order } from "./types";

export function diningLabel(opt?: string): string {
  return opt === "takeaway" ? "Takeaway" : "Dine in";
}

/**
 * Receipt the guest can keep or forward. It never carries the staff code,
 * because anyone holding that code can cancel or look up the order.
 */
export function buildReceiptText(cafe: CafeProfile, order: Order, menu: MenuItem[] = []): string {
  const cur = cafe.currency || "USD";
  const lines = [
    cafe.name,
    paymentConfirmed(order) ? (cafe.gstin ? "Tax invoice" : "Receipt") : "Order summary",
    ...(cafe.gstin ? [`GSTIN ${cafe.gstin}`] : []),
    ...(order.invoiceNo ? [`Bill no. ${order.invoiceNo}`] : []),
    `Order ${order.id}`,
    tableLabel(order.table),
    `Guest: ${order.guestName}`,
    `Type: ${diningLabel(order.diningOption)}`,
    "",
    ...order.items.map((l) => {
      const item = menu.find((m) => m.id === l.itemId);
      const extra = optionBlurb({ milk: l.milk, extraShot: l.extraShot, selections: l.selections, item }, undefined, cafe);
      return `${l.qty}× ${l.name}${extra ? ` (${extra})` : ""}  ${money(l.unitPrice * l.qty, cur)}`;
    }),
    "",
    `Subtotal  ${money(order.subtotal, cur)}`,
  ];
  if (order.discount) {
    lines.push(`${offerLabel(order)}  -${money(order.discount, cur)}`);
  }
  const name = order.taxName || cafe.taxName || "Tax";
  const rate = orderTaxRate(order, cafe.taxRate);
  if (isGstSplit(name, rate) && order.tax > 0) {
    const half = Math.round((order.tax / 2) * 100) / 100;
    const h = gstHalfLabel(rate);
    lines.push(`CGST (${h})  ${money(half, cur)}`);
    lines.push(`SGST (${h})  ${money(order.tax - half, cur)}`);
  } else if (order.tax > 0) {
    lines.push(`${taxLabel(name, rate)}  ${money(order.tax, cur)}`);
  }
  lines.push(`Total  ${money(order.total, cur)}`);
  lines.push(paymentSummary(order));
  if (order.notes) lines.push(`Note: ${order.notes}`);
  if (cafe.fssai) lines.push(`FSSAI licence ${cafe.fssai}`);
  if (cafe.slug) {
    lines.push("");
    lines.push(`Order again: ${customerTableUrl(cafe.slug, order.table || "01")}`);
  }
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

/** WhatsApp on web; native Share sheet when available. */
export async function shareReceipt(cafe: CafeProfile, order: Order, menu: MenuItem[] = []): Promise<void> {
  const text = buildReceiptText(cafe, order, menu);
  if (Platform.OS === "web" && typeof window !== "undefined") {
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  try {
    await Share.share({ message: text, title: `${cafe.name} ${order.id}` });
  } catch {
    /* cancelled */
  }
}
