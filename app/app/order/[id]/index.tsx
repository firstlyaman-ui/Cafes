import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useState } from "react";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";

import { confirmOnce } from "@/lib/confirm";
import { trackPageview } from "@/lib/google";

import { CallButtons } from "@/components/GuestTools";
import { Btn, Loading, Screen } from "@/components/ui";
import { t } from "@/lib/i18n";
import { gstHalfLabel, isGstSplit, money, offerLabel, statusLabel, tableLabel, taxLabel, waitCopy, orderTaxRate } from "@/lib/format";
import { hapticMedium } from "@/lib/haptics";
import { diningLabel, shareReceipt } from "@/lib/share";
import { useStore } from "@/lib/store";
import { colors, radius } from "@/lib/theme";
import type { OrderStatus } from "@/lib/types";

const STEPS: OrderStatus[] = ["new", "preparing", "ready"];

function upiPayLink(upiId: string, name: string, amount: number, orderId: string) {
  const q = [
    `pa=${encodeURIComponent(upiId)}`,
    `pn=${encodeURIComponent(name.slice(0, 40))}`,
    `am=${(Math.round(amount * 100) / 100).toFixed(2)}`,
    "cu=INR",
    `tn=${encodeURIComponent(`Order ${orderId}`)}`,
  ];
  return `upi://pay?${q.join("&")}`;
}

function isPhoneBrowser() {
  return typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

export default function OrderStatusScreen() {
  const { id, confirm } = useLocalSearchParams<{ id: string; confirm?: string }>();
  const { orders, cafe, ready, fetchGuestOrder, apiOnline, cancelGuestOrder, items, addToCart, clearCart, lang } = useStore();
  const cur = cafe.currency || "USD";
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const order = orders.find((o) => o.id === id);

  useEffect(() => {
    if (id) trackPageview(`/order/${id}`, "Order status");
  }, [id]);

  useEffect(() => {
    if (!ready || !id || !apiOnline) return;
    let cancelled = false;
    let stop = false;
    const tick = async (showLoading: boolean) => {
      if (stop || cancelled) return;
      const code =
        (typeof confirm === "string" && confirm) ||
        orders.find((o) => o.id === id)?.confirmCode ||
        "";
      if (showLoading) setLoadingRemote(true);
      const r = await fetchGuestOrder(String(id), code || undefined);
      if (cancelled) return;
      if (showLoading) setLoadingRemote(false);
      if (!r.ok) {
        if (r.status === 401) setAuthErr("This order needs a confirm code. Open the link from your receipt.");
        else if (!orders.find((o) => o.id === id)) setAuthErr(r.error);
      } else {
        setAuthErr(null);
        if (r.order.status === "ready" || r.order.status === "paid" || r.order.status === "cancelled") stop = true;
      }
    };
    void tick(true);
    // Every 5 s while the page is on screen; it stops once the order is ready.
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void tick(false);
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [ready, id, confirm, apiOnline, fetchGuestOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready || (loadingRemote && !order)) return <Loading />;

  if (!order) {
    return (
      <Screen maxWidth={560}>
        <Text style={styles.h}>ORDER NOT FOUND</Text>
        <Text style={styles.sub}>
          {authErr || "That ticket isn’t on the board. Ask staff, or start a new order."}
        </Text>
        <Btn label="Back to Cafes" href="/" />
      </Screen>
    );
  }

  const idx = STEPS.indexOf(order.status);
  const half = Math.round((order.tax / 2) * 100) / 100;
  const statusOn = cafe.guestStatusEnabled === true;
  // Pay at the end: this order joined the table's open bill, so nothing is due now.
  const onTab = !!order.tabId;
  const billHref = order.tabId && order.tabCode ? `/bill/${order.tabId}?code=${order.tabCode}` : "";
  // UPI intent link: the guest's UPI app opens with the cafe, amount and order number filled in.
  // Only on phones (desktop browsers can't open upi://) and only while payment is still due.
  const upiLink = onTab
    ? ""
    : order.status === "new" && cafe.upiId && cur === "INR" && Platform.OS !== "web"
      ? upiPayLink(cafe.upiId, cafe.name, order.total, order.id)
      : order.status === "new" && cafe.upiId && cur === "INR" && isPhoneBrowser()
        ? upiPayLink(cafe.upiId, cafe.name, order.total, order.id)
        : "";

  return (
    <Screen maxWidth={560}>
      <Text style={styles.k}>Ticket {order.id}</Text>
      <Text style={styles.h}>{order.status === "cancelled" ? "ORDER CANCELLED" : "WE HAVE YOUR ORDER"}</Text>
      <Text style={styles.sub}>
        {tableLabel(order.table)} · {diningLabel(order.diningOption)} · {order.guestName}
        {statusOn ? `. Status: ${statusLabel(order.status)}.` : "."}
      </Text>
      {authErr ? <Text style={[styles.sub, { color: colors.danger }]}>{authErr}</Text> : null}

      {order.status === "new" ? (
        <View style={[styles.card, { backgroundColor: order.acceptedAt ? colors.readySoft : colors.goldSoft }]} accessibilityLiveRegion="polite">
          <Text style={styles.pay}>{t(lang, order.acceptedAt ? "accepted" : "waitingAccept")}</Text>
        </View>
      ) : null}

      {!onTab && order.status === "new" && order.confirmCode ? (
        <View style={styles.codeBox}>
          <Text style={styles.codeLbl}>Pay at counter · order # + PIN</Text>
          <Text style={styles.code}>{order.confirmCode}</Text>
          <Text style={{ color: colors.gold, marginTop: 8, fontWeight: "700" }}>{order.id}</Text>
        </View>
      ) : null}

      {!statusOn && order.status !== "cancelled" ? (
        <View style={[styles.card, { backgroundColor: colors.wash }]}>
          <Text style={styles.cardK}>Status updates</Text>
          <Text style={styles.pay}>Status updates when staff shares them. Keep your order # and PIN handy at the counter.</Text>
        </View>
      ) : null}

      {order.status === "cancelled" ? (
        <View style={[styles.card, { backgroundColor: colors.dangerSoft }]}>
          <Text style={styles.cardK}>Cancelled</Text>
          <Text style={styles.pay}>This order was cancelled. Ask staff if you need a new ticket.</Text>
        </View>
      ) : null}

      {statusOn && order.status !== "cancelled" ? (
      <View style={styles.track}>
        {STEPS.map((s, i) => (
          <View key={s} style={[styles.step, i <= idx && { backgroundColor: colors.ink }]}>
            <Text style={[styles.stepTxt, i <= idx && { color: colors.gold }]}>{statusLabel(s).toUpperCase()}</Text>
          </View>
        ))}
      </View>
      ) : null}

      {order.status !== "cancelled" ? (
      <>
      {onTab ? (
      <View style={styles.card}>
        <Text style={styles.cardK}>{t(lang, "payAtEnd")}</Text>
        <Text style={styles.big}>{money(order.total, cur)}</Text>
        <Text style={styles.pay}>{order.status === "paid" ? t(lang, "billPaid") : t(lang, "onTableBill")}</Text>
        <Text style={styles.wait}>Estimated wait {waitCopy(order.estimatedWait)}</Text>
        {billHref ? (
          <View style={{ marginTop: 12 }}>
            <Btn label={t(lang, "seeTableBill")} variant="gold" href={billHref as any} />
          </View>
        ) : null}
      </View>
      ) : (
      <View style={styles.card}>
        <Text style={styles.cardK}>{order.status === "new" ? "Pay at the counter" : "Cash received"}</Text>
        <Text style={styles.big}>{money(order.total, cur)}</Text>
        <Text style={styles.pay}>
          {order.status === "new"
            ? order.payCash && !cafe.upiId
              ? "Pay in cash at the counter to start your order."
              : "Pay at the counter, by cash or UPI, to start your order."
            : "Staff has taken payment. Kitchen is working on your order."}
        </Text>
        <Text style={styles.wait}>Estimated wait {waitCopy(order.estimatedWait)}</Text>
        {upiLink ? (
          <View style={{ marginTop: 12, gap: 6 }}>
            <Btn label={`Pay ${money(order.total, cur)} by UPI`} variant="gold" onPress={() => void Linking.openURL(upiLink)} />
            <Text style={styles.pay}>
              Opens your UPI app with the amount filled in. Or pay to {cafe.upiId} and show the payment screen at the counter.
            </Text>
          </View>
        ) : null}
      </View>
      )}

      <View style={styles.card}>
        {order.items.map((line, i) => (
          <View key={i} style={styles.row}>
            <Text style={{ flex: 1, fontWeight: "700" }}>
              {line.qty}× {line.name.toUpperCase()}
            </Text>
            <Text style={{ fontWeight: "800" }}>{money(line.unitPrice * line.qty, cur)}</Text>
          </View>
        ))}
        {order.discount ? (
          <View style={styles.row}>
            <Text style={{ color: colors.ready, fontWeight: "700" }}>
              {offerLabel(order)}
            </Text>
            <Text style={{ color: colors.ready, fontWeight: "700" }}>-{money(order.discount, cur)}</Text>
          </View>
        ) : null}
        {(() => {
          const name = order.taxName || cafe.taxName || "Tax";
          const rate = orderTaxRate(order, cafe.taxRate);
          if (!(order.tax > 0)) return null;
          if (isGstSplit(name, rate)) {
            return (
              <>
                <View style={styles.row}>
                  <Text style={{ color: colors.muted }}>CGST ({gstHalfLabel(rate)})</Text>
                  <Text>{money(half, cur)}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={{ color: colors.muted }}>SGST ({gstHalfLabel(rate)})</Text>
                  <Text>{money(order.tax - half, cur)}</Text>
                </View>
              </>
            );
          }
          return (
            <View style={styles.row}>
              <Text style={{ color: colors.muted }}>{taxLabel(name, rate)}</Text>
              <Text>{money(order.tax, cur)}</Text>
            </View>
          );
        })()}
        <View style={[styles.row, { marginTop: 8 }]}>
          <Text style={{ fontWeight: "800" }}>TOTAL</Text>
          <Text style={{ fontWeight: "800" }}>{money(order.total, cur)}</Text>
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {order.status === "new" ? (
          <Btn
            label={cancelBusy ? "Cancelling…" : "Cancel order"}
            variant="outline"
            disabled={cancelBusy}
            onPress={() => {
              confirmOnce("Cancel order", "Are you sure?", () => {
                void (async () => {
                  setCancelBusy(true);
                  setCancelErr(null);
                  void hapticMedium();
                  const r = await cancelGuestOrder(order.id, order.confirmCode);
                  setCancelBusy(false);
                  if (!r.ok) setCancelErr(r.error);
                })();
              });
            }}
          />
        ) : null}
        {cancelErr ? <Text style={{ color: colors.danger, fontWeight: "700" }}>{cancelErr}</Text> : null}
        <Btn
          label="Share on WhatsApp"
          onPress={() => {
            void hapticMedium();
            void shareReceipt(cafe, order, items);
          }}
          variant="gold"
        />
        <Btn label="Print receipt" href={`/order/${order.id}/invoice?confirm=${order.confirmCode || ""}` as any} variant="outline" />
        {(order.status === "ready" || order.status === "paid") && cafe.reviewUrl ? (
          <Btn label="Enjoyed it? Rate us on Google" variant="outline" onPress={() => void Linking.openURL(cafe.reviewUrl!)} />
        ) : null}
      </View>

      {order.diningOption !== "takeaway" ? (
        <View style={{ marginTop: 16 }}>
          <CallButtons table={order.table} compact />
        </View>
      ) : null}
      </>
      ) : null}
      <View style={{ gap: 10, marginTop: 14 }}>
        {order.items.length ? (
          <Btn
            label={t(lang, "orderAgain")}
            variant="outline"
            onPress={() => {
              clearCart();
              for (const line of order.items) {
                const it = items.find((i) => i.id === line.itemId);
                if (!it || it.available === false) continue;
                for (let k = 0; k < line.qty; k++) {
                  addToCart(line.itemId, { milk: line.milk, extraShot: line.extraShot, selections: line.selections }, order.table);
                }
              }
              router.push(`/c/${cafe.slug || "velvet-bean"}/t/${order.table}` as any);
            }}
          />
        ) : null}
        <Btn
          label={onTab && order.status !== "paid" ? t(lang, "orderMore") : "Back to menu"}
          href={`/c/${cafe.slug || "velvet-bean"}/t/${order.table}` as any}
          variant={onTab && order.status !== "paid" ? "gold" : "outline"}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  k: { fontSize: 11, fontWeight: "800", letterSpacing: 2, color: colors.gold, textTransform: "uppercase" },
  h: { fontSize: 28, fontWeight: "800", letterSpacing: 0.4, color: colors.ink, marginTop: 8 },
  sub: { color: colors.muted, marginTop: 10, marginBottom: 18, lineHeight: 22 },
  codeBox: {
    backgroundColor: colors.ink,
    borderRadius: radius,
    padding: 18,
    alignItems: "center",
    marginBottom: 16,
  },
  codeLbl: { color: colors.gold, fontSize: 11, fontWeight: "800", letterSpacing: 1.6, textTransform: "uppercase" },
  code: { color: colors.white, fontSize: 42, fontWeight: "800", letterSpacing: 8, marginTop: 8 },
  track: { flexDirection: "row", gap: 6, marginBottom: 16, flexWrap: "wrap" },
  step: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colors.line },
  stepTxt: { fontSize: 10, fontWeight: "800", color: colors.muted },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 16,
    gap: 10,
    marginBottom: 14,
  },
  cardK: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4, color: colors.muted, textTransform: "uppercase" },
  big: { fontSize: 36, fontWeight: "800", color: colors.ink },
  pay: { color: colors.muted, lineHeight: 20 },
  wait: { color: colors.ink, fontWeight: "700" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12, alignItems: "center" },
});
