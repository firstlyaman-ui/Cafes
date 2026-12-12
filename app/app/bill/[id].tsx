import { useLocalSearchParams } from "expo-router";
import React, { useEffect, useState } from "react";
import { Linking, Platform, Share, StyleSheet, Text, View } from "react-native";

import { CallButtons } from "@/components/GuestTools";
import { Btn, Loading, Screen } from "@/components/ui";
import { trackPageview } from "@/lib/google";
import { t } from "@/lib/i18n";
import { gstHalfLabel, isGstSplit, money, orderTaxRate, statusLabel, tableLabel, taxLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { colors, radius } from "@/lib/theme";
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
      setErr("This bill needs its code. Open the link from your order.");
      return;
    }
    if (!apiOnline) {
      setLoading(false);
      setErr("No connection. Please ask the staff for your bill.");
      return;
    }
    let cancelled = false;
    let stop = false;
    const tick = async () => {
      if (stop || cancelled) return;
      const r = await fetchTableBill(String(id), String(code));
      if (cancelled) return;
      setLoading(false);
      if (r.ok) {
        setErr(null);
        setBill(r.bill);
        if (r.bill.status === "closed") stop = true;
      } else {
        setErr(r.status === 401 ? "That bill code doesn't match. Open the link from your order." : r.error);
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
  }, [ready, id, code, apiOnline, fetchTableBill]);

  if (!ready || (loading && !bill)) return <Loading />;

  if (!bill) {
    return (
      <Screen maxWidth={560}>
        <Text style={styles.h}>{t(lang, "tableBill").toUpperCase()}</Text>
        <Text style={styles.sub}>{err || "We couldn't find this bill. Please ask the staff."}</Text>
        <Btn label="Back to Cafes" href="/" />
      </Screen>
    );
  }

  const closed = bill.status === "closed";
  const menuHref = `/c/${cafe.slug || "velvet-bean"}/t/${bill.table}`;
  const shareUrl =
    Platform.OS === "web" && typeof window !== "undefined" ? `${window.location.origin}/bill/${bill.id}?code=${code}` : "";
  const upiLink =
    !closed && bill.total > 0 && cafe.upiId && cur === "INR" && isPhone()
      ? upiPayLink(cafe.upiId, cafe.name, bill.total, `${tableLabel(bill.table)} bill`)
      : "";
  const taxName = cafe.taxName || "Tax";
  const rate = orderTaxRate({ subtotal: bill.subtotal, tax: bill.tax, discount: bill.discount }, cafe.taxRate);
  const half = Math.round((bill.tax / 2) * 100) / 100;
  const live = bill.orders.filter((o) => o.status !== "cancelled");

  const share = async () => {
    const text = `${cafe.name}, ${tableLabel(bill.table)} bill: ${money(bill.total, cur)}${shareUrl ? `\n${shareUrl}` : ""}`;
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

  return (
    <Screen maxWidth={560}>
      <Text style={styles.k}>{t(lang, "tableBill")}</Text>
      <Text style={styles.h}>{tableLabel(bill.table).toUpperCase()}</Text>
      <Text style={styles.sub}>{closed ? t(lang, "billPaid") : t(lang, "billOpen")}</Text>

      <View style={[styles.card, { backgroundColor: closed ? colors.readySoft : colors.goldSoft }]}>
        <Text style={styles.cardK}>{closed ? "Paid" : "To pay"}</Text>
        <Text style={styles.big}>{money(bill.total, cur)}</Text>
        {closed && bill.invoiceNo ? <Text style={styles.muted}>Bill no. {bill.invoiceNo}</Text> : null}
        {upiLink ? (
          <View style={{ marginTop: 12, gap: 6 }}>
            <Btn label={`Pay ${money(bill.total, cur)} by UPI`} variant="gold" onPress={() => void Linking.openURL(upiLink)} />
            <Text style={styles.muted}>Show the payment screen to the staff when you leave.</Text>
          </View>
        ) : null}
      </View>

      {live.map((o) => (
        <View key={o.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.cardK}>
              {o.guestName || "Guest"} · {o.id}
            </Text>
            <Text style={styles.muted}>{statusLabel(o.status)}</Text>
          </View>
          {o.items.map((line, i) => (
            <View key={i} style={styles.row}>
              <Text style={{ flex: 1, fontWeight: "700", color: colors.ink }}>
                {line.qty}× {line.name}
              </Text>
              <Text style={{ fontWeight: "800", color: colors.ink }}>{money(line.unitPrice * line.qty, cur)}</Text>
            </View>
          ))}
        </View>
      ))}

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.muted}>Subtotal</Text>
          <Text style={{ color: colors.ink }}>{money(bill.subtotal, cur)}</Text>
        </View>
        {bill.discount > 0 ? (
          <View style={styles.row}>
            <Text style={{ color: colors.ready, fontWeight: "700" }}>Offers</Text>
            <Text style={{ color: colors.ready, fontWeight: "700" }}>-{money(bill.discount, cur)}</Text>
          </View>
        ) : null}
        {bill.tax > 0 ? (
          isGstSplit(taxName, rate) ? (
            <>
              <View style={styles.row}>
                <Text style={styles.muted}>CGST ({gstHalfLabel(rate)})</Text>
                <Text style={{ color: colors.ink }}>{money(half, cur)}</Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.muted}>SGST ({gstHalfLabel(rate)})</Text>
                <Text style={{ color: colors.ink }}>{money(bill.tax - half, cur)}</Text>
              </View>
            </>
          ) : (
            <View style={styles.row}>
              <Text style={styles.muted}>{taxLabel(taxName, rate)}</Text>
              <Text style={{ color: colors.ink }}>{money(bill.tax, cur)}</Text>
            </View>
          )
        ) : null}
        <View style={[styles.row, { marginTop: 8 }]}>
          <Text style={{ fontWeight: "800", color: colors.ink }}>TOTAL</Text>
          <Text style={{ fontWeight: "800", color: colors.ink }}>{money(bill.total, cur)}</Text>
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {!closed ? <Btn label={t(lang, "orderMore")} variant="gold" href={menuHref as any} /> : null}
        <Btn label={t(lang, "shareBill")} variant="outline" onPress={() => void share()} />
        {closed && cafe.reviewUrl ? (
          <Btn label="Enjoyed it? Rate us on Google" variant="outline" onPress={() => void Linking.openURL(cafe.reviewUrl!)} />
        ) : null}
      </View>

      {!closed ? (
        <View style={{ marginTop: 16 }}>
          <CallButtons table={bill.table} compact />
        </View>
      ) : null}
      {err ? <Text style={[styles.muted, { color: colors.danger, marginTop: 10 }]}>{err}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  k: { fontSize: 11, fontWeight: "800", letterSpacing: 2, color: colors.gold, textTransform: "uppercase" },
  h: { fontSize: 30, fontWeight: "900", color: colors.ink, marginTop: 6 },
  sub: { color: colors.muted, marginTop: 6, marginBottom: 14, lineHeight: 20 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    marginBottom: 12,
  },
  cardK: { fontSize: 11, fontWeight: "800", letterSpacing: 1.5, color: colors.muted, textTransform: "uppercase" },
  big: { fontSize: 32, fontWeight: "900", color: colors.ink, marginTop: 4 },
  muted: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 6 },
});
