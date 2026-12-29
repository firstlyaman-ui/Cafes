import type { Order } from "./types";

/** Historical cash-first records may predate paidAt; open table tickets never count as paid. */
export function paymentConfirmed(o: Pick<Order, "status" | "tabId" | "paidAt">): boolean {
  if (o.status === "cancelled") return false;
  if (o.tabId) return o.status === "paid" && Number(o.paidAt) > 0;
  return Number(o.paidAt) > 0 || ["preparing", "ready", "paid"].includes(o.status);
}
export function paymentSummary(o: Pick<Order, "status" | "tabId" | "paidAt" | "paymentMethod">): string {
  if (o.status === "cancelled") return "Cancelled — no further payment due";
  if (paymentConfirmed(o)) return o.paymentMethod === "upi" ? "Paid by UPI" : o.paymentMethod === "card" ? "Paid by card" : "Payment recorded";
  return o.tabId ? "Unpaid — on the table bill" : "Unpaid — pay at the counter";
}
