import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useState } from "react";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";

import { confirmOnce } from "@/lib/confirm";
import { trackPageview } from "@/lib/google";

import { GuestScreen, guestStyles, MainBtn, OrderLine, Paper, SecondBtn, SumRow, TextLink } from "@/components/GuestPage";
import { CallButtons } from "@/components/GuestTools";
import { Check } from "@/components/Icon";
import { MotionPulse } from "@/components/motion";
import { MENU } from "@/components/RealMenu";
import { Loading } from "@/components/ui";
import { t, type StringKey } from "@/lib/i18n";
import { gstHalfLabel, isGstSplit, money, offerLabel, tableLabel, taxLabel, waitCopy, orderTaxRate } from "@/lib/format";
import { saveGuestOrder } from "@/lib/guestOrders";
import { hapticMedium } from "@/lib/haptics";
import { shareReceipt } from "@/lib/share";
import { useStore } from "@/lib/store";
import { accentForeground, colors } from "@/lib/theme";
import type { OrderStatus } from "@/lib/types";

const STEPS: OrderStatus[] = ["new", "preparing", "ready"];
const STEP_KEY: Record<string, StringKey> = { new: "statusSent", preparing: "statusPreparing", ready: "statusReady" };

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
  const [denied, setDenied] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const order = orders.find((o) => o.id === id);
  const savedKey = order ? `${order.id}:${order.confirmCode || ""}:${order.tabId || ""}` : "";
  useEffect(() => {
    if (!order || !order.confirmCode || !cafe.slug) return;
    void saveGuestOrder({
      id: order.id,
      confirm: order.confirmCode,
      slug: cafe.slug,
      table: order.table,
      tabId: order.tabId,
      tabCode: order.tabCode,
    });
  }, [savedKey, cafe.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (id) trackPageview(`/order/${id}`, "Order status");
  }, [id]);

  useEffect(() => {
    if (!ready || !id || !apiOnline) return;
    let cancelled = false;
    let stop = false;
    let slow = false;
    let inFlight = false;
    let nextAt = 0;
    let failures = 0;
    let n = 0;
    const tick = async (showLoading: boolean) => {
      if (stop || cancelled || inFlight || Date.now() < nextAt) return;
      inFlight = true;
      const code =
        (typeof confirm === "string" && confirm) ||
        orders.find((o) => o.id === id)?.confirmCode ||
        "";
      if (showLoading) setLoadingRemote(true);
      const r = await fetchGuestOrder(String(id), code || undefined);
      inFlight = false;
      if (cancelled) return;
      if (showLoading) setLoadingRemote(false);
      if (!r.ok) {
        failures += 1;
        nextAt = Date.now() + Math.min(60000, 5000 * 2 ** failures);
        if (r.status === 401) { stop = true; setDenied(true); setAuthErr(t(lang, "orderNotFound")); }
        else setAuthErr(r.error);
      } else {
        setDenied(false);
        failures = 0;
        nextAt = 0;
        setAuthErr(null);
        const st = r.order.status;
        // A pay-at-the-end order can still turn "paid" later, so keep checking it, more slowly.
        if (st === "paid" || st === "cancelled" || (st === "ready" && !r.order.tabId)) stop = true;
        if (st === "ready" && r.order.tabId) slow = true;
      }
    };
    void tick(true);
    // Every 5 s while the page is on screen; it stops once the order is ready.
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      n += 1;
      if (slow && n % 4 !== 0) return;
      void tick(false);
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [ready, id, confirm, apiOnline, fetchGuestOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready || (loadingRemote && !order)) return <Loading />;

  const menuBase = `/c/${cafe.slug || "velvet-bean"}/t/`;
  if (!order || denied) {
    return (
      <GuestScreen title={t(lang, "yourOrder")}>
        <Paper>
          <Text style={guestStyles.body}>{authErr || t(lang, "orderNotFound")}</Text>
        </Paper>
        {cafe.slug ? <SecondBtn label={t(lang, "backToMenu")} href={`/c/${cafe.slug}`} /> : null}
      </GuestScreen>
    );
  }

  const accent = cafe.accentColor || colors.gold;
  const menuHref = `${menuBase}${order.table}`;
  const idx = STEPS.indexOf(order.status);
  const half = Math.round((order.tax / 2) * 100) / 100;
  const statusOn = cafe.guestStatusEnabled === true;
  const cancelled = order.status === "cancelled";
  // Pay at the end: this order joined the table's open bill, so nothing is due now.
  const onTab = !!order.tabId;
  const billHref = order.tabId && order.tabCode ? `/bill/${order.tabId}?code=${encodeURIComponent(order.tabCode)}` : "";
  // UPI intent link: only on phones and only while payment is still due.
  const upiLink =
    !onTab && !authErr && apiOnline && !cafe.cashOnly && order.status === "new" && cafe.upiId && cur === "INR" && (Platform.OS !== "web" || isPhoneBrowser())
      ? upiPayLink(cafe.upiId, cafe.name, order.total, order.id)
      : "";

  const headline = cancelled
    ? t(lang, "orderCancelled")
    : order.status === "ready"
      ? t(lang, "readyNow")
      : order.status === "preparing"
        ? t(lang, "preparingNow")
        : order.status === "paid"
          ? onTab
            ? t(lang, "billPaid")
            : t(lang, "accepted")
          : t(lang, order.acceptedAt ? "accepted" : "waitingAccept");

  const reorder = () => {
    clearCart();
    for (const line of order.items) {
      const it = items.find((i) => i.id === line.itemId);
      if (!it || it.available === false) continue;
      for (let k = 0; k < line.qty; k++) {
        addToCart(line.itemId, { milk: line.milk, extraShot: line.extraShot, selections: line.selections }, order.table);
      }
    }
    router.push(menuHref as any);
  };

  const cancel = () =>
    confirmOnce(t(lang, "cancelOrder"), `${t(lang, "cancelOrder")}?`, () => {
      void (async () => {
        setCancelBusy(true);
        setCancelErr(null);
        void hapticMedium();
        const r = await cancelGuestOrder(order.id, order.confirmCode);
        setCancelBusy(false);
        if (!r.ok) setCancelErr(r.error);
      })();
    });

  // The one main step from here.
  const main = cancelled ? (
    <MainBtn label={t(lang, "backToMenu")} accent={accent} href={menuHref} />
  ) : onTab && order.status !== "paid" ? (
    <MainBtn label={t(lang, "orderMore")} sub={t(lang, "goesOnBill")} accent={accent} href={menuHref} />
  ) : upiLink ? (
    <MainBtn label={`${t(lang, "payByUpi")} · ${money(order.total, cur)}`} sub={t(lang, "upiNote")} accent={accent} onPress={() => void Linking.openURL(upiLink)} />
  ) : (
    <MainBtn label={onTab ? t(lang, "backToMenu") : t(lang, "orderAgain")} accent={accent} onPress={onTab ? undefined : reorder} href={onTab ? menuHref : undefined} />
  );

  return (
    <GuestScreen
      title={headline}
      kicker={`${cafe.name} · ${lang === "hi" ? `${t(lang, "table")} ${Number(order.table)}` : tableLabel(order.table)} · #${order.id}`}
      backLabel={t(lang, "backToMenu")}
      backHref={menuHref}
      footer={main}
    >
      {authErr ? <Text style={[guestStyles.muted, { color: colors.danger }]}>{authErr}</Text> : null}

      {/* Where the order is. */}
      {!cancelled && statusOn && idx >= 0 ? (
        <View style={styles.track} accessibilityLiveRegion="polite" accessibilityLabel={headline}>
          <View style={styles.trackLine} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no" />
          {STEPS.map((s, i) => {
            const done = i <= idx;
            const current = i === idx;
            return (
              <View key={s} style={styles.stepWrap} accessibilityState={{ selected: current }}>
                <MotionPulse value={current ? "current" : done ? "done" : "pending"} style={[styles.dotHalo, current && { borderColor: accent }]}>
                  <View style={[styles.dot, done && { backgroundColor: accent, borderColor: accent }]}>
                    {done ? <Check size={14} color={accentForeground(accent)} strokeWidth={3} /> : <Text style={{fontSize: 11, color: MENU.soft}}>{i + 1}</Text>}
                  </View>
                </MotionPulse>
                <Text style={[styles.stepTxt, done && { color: colors.ink, fontWeight: "800" }]}>{t(lang, STEP_KEY[s])}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {!cancelled && order.status !== "paid" && order.status !== "ready" ? (
        <Text style={guestStyles.muted}>
          {t(lang, "readyIn")} {waitCopy(order.estimatedWait)}
        </Text>
      ) : null}

      {/* What to pay, and how. */}
      {!cancelled ? (
        onTab ? (
          <Paper tint={order.status === "paid" ? colors.readySoft : undefined}>
            <Text style={guestStyles.body}>{order.status === "paid" ? t(lang, "billPaid") : t(lang, "onTableBill")}</Text>
            {billHref ? <SecondBtn label={`${t(lang, "seeTableBill")}`} href={billHref} /> : null}
          </Paper>
        ) : order.status === "new" && order.confirmCode ? (
          <View style={styles.codeBox}>
            <Text style={styles.codeLbl}>{t(lang, "showAtCounter")}</Text>
            <Text style={styles.code}>{order.confirmCode}</Text>
            <Text style={styles.codeSub}>
              #{order.id} · {money(order.total, cur)}
            </Text>
            <Text style={styles.codeHint}>{cafe.cashOnly ? t(lang, "cashOnlyNote") : t(lang, "payBeforeKitchen")}</Text>
          </View>
        ) : null
      ) : null}

      {/* What they ordered. */}
      <Paper>
        {order.items.map((line, i) => (
          <OrderLine key={i} qty={line.qty} name={line.name} amount={money(line.unitPrice * line.qty, cur)} />
        ))}
        <View style={styles.rule} />
        {order.discount ? <SumRow k={offerLabel(order)} v={`-${money(order.discount, cur)}`} good /> : null}
        {(() => {
          const name = order.taxName || cafe.taxName || "Tax";
          const rate = orderTaxRate(order, cafe.taxRate);
          if (!(order.tax > 0)) return null;
          if (isGstSplit(name, rate)) {
            return (
              <>
                <SumRow k={`CGST (${gstHalfLabel(rate)})`} v={money(half, cur)} />
                <SumRow k={`SGST (${gstHalfLabel(rate)})`} v={money(order.tax - half, cur)} />
              </>
            );
          }
          return <SumRow k={taxLabel(name, rate)} v={money(order.tax, cur)} />;
        })()}
        <SumRow k={t(lang, "total")} v={money(order.total, cur)} strong />
      </Paper>

      {!cancelled && order.diningOption !== "takeaway" ? <CallButtons table={order.table} compact /> : null}

      {/* Small extras, kept out of the way. */}
      <View style={styles.links}>
        <TextLink label={t(lang, "receipt")} href={`/order/${order.id}/invoice?confirm=${encodeURIComponent(order.confirmCode || "")}`} />
        <TextLink
          label={t(lang, "share")}
          onPress={() => {
            void hapticMedium();
            void shareReceipt(cafe, order, items);
          }}
        />
        {(order.status === "ready" || order.status === "paid") && cafe.reviewUrl ? (
          <TextLink label={t(lang, "rateUs")} onPress={() => void Linking.openURL(cafe.reviewUrl!)} />
        ) : null}
        {order.status === "new" ? (
          <TextLink label={cancelBusy ? t(lang, "cancelling") : t(lang, "cancelOrder")} onPress={cancelBusy ? undefined : cancel} danger />
        ) : null}
      </View>
      {cancelErr ? <Text style={{ color: colors.danger, fontWeight: "700" }}>{cancelErr}</Text> : null}
    </GuestScreen>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", justifyContent: "space-between", backgroundColor: MENU.paper, borderRadius: 14, borderWidth: 1, borderColor: MENU.edge, padding: 14 },
  trackLine: { position: "absolute", left: "20%", right: "20%", height: 2, top: 34, backgroundColor: MENU.edge },
  stepWrap: { flex: 1, alignItems: "center", gap: 6 },
  dotHalo: { padding: 5, borderRadius: 20, borderWidth: 1.5, borderColor: "transparent", backgroundColor: MENU.paper },
  dot: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: MENU.leader, alignItems: "center", justifyContent: "center", backgroundColor: MENU.paper },
  stepTxt: { fontSize: 13, color: MENU.soft, textAlign: "center" },
  codeBox: { backgroundColor: colors.ink, borderRadius: 14, padding: 18, alignItems: "center", gap: 4 },
  codeLbl: { color: "#E8D9B5", fontSize: 12, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase" },
  code: { color: colors.white, fontSize: 44, fontWeight: "800", letterSpacing: 8 },
  codeSub: { color: colors.white, fontSize: 15, fontWeight: "700" },
  codeHint: { color: "#D6CFC4", fontSize: 13, textAlign: "center", marginTop: 4 },
  rule: { height: 1, backgroundColor: MENU.edge, marginVertical: 2 },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 10 },
});
