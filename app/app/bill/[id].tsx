import { useLocalSearchParams } from "expo-router";
import React, { useEffect, useState } from "react";
import { Linking, Platform, Share, StyleSheet, Text, View } from "react-native";

import { GuestScreen, guestStyles, MainBtn, OrderLine, Paper, SecondBtn, SumRow, TextLink } from "@/components/GuestPage";
import { CallButtons } from "@/components/GuestTools";
import { MENU } from "@/components/RealMenu";
import { Loading } from "@/components/ui";
import { trackPageview } from "@/lib/google";
import { t, type StringKey } from "@/lib/i18n";
import { gstHalfLabel, isGstSplit, money, orderTaxRate, tableLabel, taxLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { colors } from "@/lib/theme";

const STATUS_KEY: Record<string, StringKey> = {
  new: "statusSent",
  preparing: "statusPreparing",
  ready: "statusReady",
  paid: "statusPaid",
  cancelled: "orderCancelled",
};
import type { TableBill } from "@/lib/types";

function upiPayLink(upiId: string, name: string, amount: number, note: string) {
  const q = [
    `pa=${encodeURIComponent(upiId)}`,
    `pn=${encodeURIComponent(name)}`,
    `am=${amount.toFixed(2)}`,
    `cu=INR`,
    `tn=${encodeURIComponent(note)}`,
  ];
  return `upi://pay?${q.join("&")}`;
}

function isPhone() {
  if (Platform.OS !== "web") return true;
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

/** The table's shared bill: every order from every phone at the table, paid once at the end. */
export default function TableBillScreen() {
  const { id, code } = useLocalSearchParams<{ id: string; code?: string }>();
  const { cafe, ready, apiOnline, fetchTableBill, lang } = useStore();
  const cur = cafe.currency || "USD";
  const [bill, setBill] = useState<TableBill | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (id) trackPageview(`/bill/${id}`, "Table bill");
  }, [id]);

  useEffect(() => {
    if (!ready || !id) return;
    if (!code) {
      setLoading(false);
      setErr(t(lang, "billNotFound"));
      return;
    }
    if (!apiOnline) {
      setLoading(false);
      setErr(t(lang, "stale"));
      return;
    }
    let cancelled = false;
    let stop = false;
    let inFlight = false;
    let nextAt = 0;
    let failures = 0;
    const tick = async () => {
      if (stop || cancelled || inFlight || Date.now() < nextAt) return;
      inFlight = true;
      const r = await fetchTableBill(String(id), String(code));
      inFlight = false;
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        failures = 0;
        nextAt = 0;
        setErr(null);
        setBill(r.bill);
        if (r.bill.status === "closed") stop = true;
      } else {
        failures += 1;
        nextAt = Date.now() + Math.min(60000, 6000 * 2 ** failures);
        if (r.status === 401) { stop = true; setBill(null); }
        setErr(r.status === 401 ? t(lang, "billNotFound") : r.error);
      }
    };
    void tick();
    // Every 6 s while the page is on screen, so new orders from other phones show up.
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void tick();
    }, 6000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [ready, id, code, apiOnline, fetchTableBill]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready || (loading && !bill)) return <Loading />;

  if (!bill) {
    return (
      <GuestScreen title={t(lang, "tableBill")}>
        <Paper>
          <Text style={guestStyles.body}>{err || t(lang, "billNotFound")}</Text>
        </Paper>
        {cafe.slug ? <SecondBtn label={t(lang, "backToMenu")} href={`/c/${cafe.slug}`} /> : null}
      </GuestScreen>
    );
  }

  const accent = cafe.accentColor || colors.gold;
  const closed = bill.status === "closed";
  const menuHref = `/c/${cafe.slug || "velvet-bean"}/t/${bill.table}`;
  const tableName = lang === "hi" ? `${t(lang, "table")} ${Number(bill.table)}` : tableLabel(bill.table);
  const shareUrl =
    Platform.OS === "web" && typeof window !== "undefined" ? `${window.location.origin}/bill/${bill.id}?code=${encodeURIComponent(String(code))}` : "";
  const upiLink =
    !closed && !err && apiOnline && !cafe.cashOnly && bill.total > 0 && cafe.upiId && cur === "INR" && isPhone()
      ? upiPayLink(cafe.upiId, cafe.name, bill.total, `${tableLabel(bill.table)} bill`)
      : "";
  const taxName = cafe.taxName || "Tax";
  const rate = orderTaxRate({ subtotal: bill.subtotal, tax: bill.tax, discount: bill.discount }, cafe.taxRate);
  const half = Math.round((bill.tax / 2) * 100) / 100;
  const live = bill.orders.filter((o) => o.status !== "cancelled");

  const share = async () => {
    const text = `${cafe.name}, ${tableLabel(bill.table)}: ${money(bill.total, cur)}${shareUrl ? `\n${shareUrl}` : ""}`;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await Share.share({ message: text });
    } catch {
      /* cancelled */
    }
  };

  const main = closed ? (
    cafe.reviewUrl ? (
      <MainBtn label={t(lang, "rateUs")} accent={accent} onPress={() => void Linking.openURL(cafe.reviewUrl!)} />
    ) : (
      <MainBtn label={t(lang, "backToMenu")} accent={accent} href={menuHref} />
    )
  ) : upiLink ? (
    <MainBtn label={`${t(lang, "payByUpi")} · ${money(bill.total, cur)}`} sub={t(lang, "showUpiToStaff")} accent={accent} onPress={() => void Linking.openURL(upiLink)} />
  ) : (
    <MainBtn label={t(lang, "orderMore")} sub={t(lang, "goesOnBill")} accent={accent} href={menuHref} />
  );

  return (
    <GuestScreen
      title={closed ? t(lang, "thanks") : t(lang, "yourTableBill")}
      kicker={`${cafe.name} · ${tableName}`}
      backLabel={t(lang, "backToMenu")}
      backHref={menuHref}
      footer={main}
    >
      <Paper tint={closed ? colors.readySoft : undefined}>
        <Text style={styles.amtLbl}>{closed ? t(lang, "paid") : t(lang, "toPay")}</Text>
        <Text style={styles.amt}>{money(bill.total, cur)}</Text>
        <Text style={guestStyles.muted}>{closed ? t(lang, "billPaid") : t(lang, "billOpen")}</Text>
        {closed && bill.invoiceNo ? (
          <Text style={guestStyles.muted}>
            {t(lang, "billNo")} {bill.invoiceNo}
          </Text>
        ) : null}
      </Paper>

      {!closed ? <CallButtons table={bill.table} compact /> : null}

      {live.map((o) => (
        <Paper key={o.id}>
          <View style={styles.headRow}>
            <Text style={styles.who} numberOfLines={1}>
              Order · #{o.id}
            </Text>
            <Text style={guestStyles.muted}>{t(lang, STATUS_KEY[o.status] || "statusSent")}</Text>
          </View>
          {o.items.map((line, i) => (
            <OrderLine key={i} qty={line.qty} name={line.name} amount={money(line.unitPrice * line.qty, cur)} />
          ))}
        </Paper>
      ))}

      <Paper>
        <SumRow k={t(lang, "subtotal")} v={money(bill.subtotal, cur)} />
        {bill.discount > 0 ? <SumRow k={t(lang, "offers")} v={`-${money(bill.discount, cur)}`} good /> : null}
        {bill.tax > 0 ? (
          isGstSplit(taxName, rate) ? (
            <>
              <SumRow k={`CGST (${gstHalfLabel(rate)})`} v={money(half, cur)} />
              <SumRow k={`SGST (${gstHalfLabel(rate)})`} v={money(bill.tax - half, cur)} />
            </>
          ) : (
            <SumRow k={taxLabel(taxName, rate)} v={money(bill.tax, cur)} />
          )
        ) : null}
        <View style={styles.rule} />
        <SumRow k={t(lang, "total")} v={money(bill.total, cur)} strong />
      </Paper>

      <View style={styles.links}>
        {!closed && upiLink ? <TextLink label={t(lang, "orderMore")} href={menuHref} /> : null}
        <TextLink label={t(lang, "shareBill")} onPress={() => void share()} />
      </View>
      {err ? <Text accessibilityRole="alert" style={[guestStyles.muted, { color: colors.danger }]}>Last known bill; refresh before paying. {err}</Text> : null}
    </GuestScreen>
  );
}

const styles = StyleSheet.create({
  amtLbl: { fontSize: 12, fontWeight: "800", letterSpacing: 1.2, color: MENU.soft, textTransform: "uppercase" },
  amt: { fontFamily: MENU.serif, fontSize: 38, fontWeight: "700", color: colors.ink },
  headRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  who: { flex: 1, fontSize: 13, fontWeight: "800", color: MENU.soft },
  rule: { height: 1, backgroundColor: MENU.edge, marginVertical: 2 },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 12 },
});
