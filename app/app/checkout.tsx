import { router, useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { LastCallBanner, lastCallExpired } from "@/components/LastCallBanner";
import { PairingSuggestion } from "@/components/PairingSuggestion";
import { Btn, Field, Loading, Screen } from "@/components/ui";
import { cartTotals, isGstSplit, lineUnitPrice, money, optionBlurb, padTable, tableLabel, taxLabel, waitCopy } from "@/lib/format";
import { useStore } from "@/lib/store";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { borderWidth, colors, radius } from "@/lib/theme";
import type { DiningOption } from "@/lib/types";

export default function Checkout() {
  const params = useLocalSearchParams<{ table?: string; slug?: string }>();
  const { cart, items, cafe, guest, cartTable, ready, placeOrder } = useStore();
  const table = padTable(String(params.table || cartTable || "04"));
  const [name, setName] = useState(guest.name);
  const [phone, setPhone] = useState(guest.phone);
  const [notes, setNotes] = useState("");
  // Off until the guest ticks it themselves (DPDP Act: consent must be a clear, separate choice).
  const [offers, setOffers] = useState(false);
  const [dining, setDining] = useState<DiningOption>("dine_in");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const totals = cartTotals(cart, items, cafe);
  const cur = cafe.currency || "USD";
  // With a UPI ID the guest can pay by phone after ordering, so the bill is not cash-only.
  const upiOn = !!cafe.upiId && cur === "INR" && !cafe.cashOnly;
  const orderingOn = cafe.orderingEnabled !== false;
  const callEnded = lastCallExpired(cafe);
  const canOrder = orderingOn && !callEnded;

  if (!ready) return <Loading />;

  const submit = async () => {
    if (!canOrder) {
      setErr(callEnded ? (cafe.lastCallMessage || "Last call ended — kitchen closed for new orders") : "Ordering paused — please call staff.");
      void hapticError();
      return;
    }
    if (!cart.length) {
      setErr("Your bag is empty.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const order = await placeOrder({
        table,
        guestName: name,
        phone,
        notes,
        diningOption: dining,
        whatsappOptIn: offers && phone.replace(/\D/g, "").length >= 10,
      });
      if (!order) {
        setErr("Could not place order. Check your connection and try again.");
        void hapticError();
        return;
      }
      void hapticSuccess();
      router.replace(`/order/${order.id}?confirm=${encodeURIComponent(order.confirmCode || "")}` as any);
    } catch (e: any) {
      setErr(e?.message || "Could not place order. Check your connection and try again.");
      void hapticError();
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen maxWidth={640}>
        <Text style={styles.k}>Cash checkout</Text>
        <Text style={styles.h}>PLACE YOUR ORDER</Text>
        <Text style={styles.sub}>
          {tableLabel(table)} · {cafe.name}. Pay cash at the counter when you pick up.
        </Text>

        {!orderingOn ? (
          <View style={styles.pause}>
            <Text style={styles.pauseTxt}>Ordering paused — please call staff</Text>
          </View>
        ) : null}
        <LastCallBanner
          enabled={cafe.lastCallEnabled}
          message={cafe.lastCallMessage}
          endsAt={cafe.lastCallEndsAt}
          compact
        />

        <View style={styles.card}>
          <Text style={styles.lbl}>Dining option</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {(
              [
                { id: "dine_in" as const, label: "Dine in" },
                { id: "takeaway" as const, label: "Takeaway" },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                onPress={() => setDining(opt.id)}
                style={[styles.chip, dining === opt.id && styles.chipOn]}
              >
                <Text style={[styles.chipTxt, dining === opt.id && styles.chipTxtOn]}>{opt.label}</Text>
              </Pressable>
            ))}
          </View>
          <Field label="Table" value={tableLabel(table)} editable={false} />
          <Field label="Name" value={name} onChangeText={setName} placeholder="Guest name (optional)" />
          <Field
            label="Mobile"
            value={phone}
            onChangeText={setPhone}
            placeholder="Optional, for order updates"
            keyboardType="phone-pad"
          />
          <Text style={styles.consent}>
            Your number is used only for this order. {cafe.name || "The cafe"} won't share it.
          </Text>
          {phone.replace(/\D/g, "").length >= 10 ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: offers }}
              onPress={() => setOffers((v) => !v)}
              style={styles.tickRow}
            >
              <View style={[styles.tickBox, offers && styles.tickBoxOn]}>
                {offers ? <Text style={styles.tickMark}>✓</Text> : null}
              </View>
              <Text style={styles.tickTxt}>Send me offers from {cafe.name || "this cafe"} on WhatsApp. I can stop anytime.</Text>
            </Pressable>
          ) : null}
          <Field
            label="Notes for the kitchen"
            value={notes}
            onChangeText={setNotes}
            placeholder="Allergies, extra hot, no foam…"
            multiline
            style={{ minHeight: 88, textAlignVertical: "top", paddingTop: 12 }}
          />
        </View>

        <View style={styles.card}>
          {cart.map((line) => {
            const item = items.find((i) => i.id === line.itemId);
            if (!item) return null;
            const extra = optionBlurb({ milk: line.milk, extraShot: line.extraShot, selections: line.selections, item }, undefined, cafe);
            return (
              <View key={line.lineId} style={styles.row}>
                <Text style={styles.lineTxt}>
                  {line.qty}× {item.name.toUpperCase()}
                  {extra ? `\n${extra}` : ""}
                </Text>
                <Text style={styles.lineAmt}>{money(lineUnitPrice(item, { milk: line.milk, extraShot: line.extraShot, selections: line.selections }, undefined, cafe) * line.qty, cur)}</Text>
              </View>
            );
          })}
          {!cart.length ? <Text style={{ color: colors.muted }}>Bag is empty — add something from the menu.</Text> : null}
          <View style={styles.rule} />
          <View style={styles.row}>
            <Text style={styles.muted}>Subtotal</Text>
            <Text>{money(totals.subtotal, cur)}</Text>
          </View>
          {isGstSplit(totals.taxName, totals.taxRate) ? (
            <>
              <View style={styles.row}>
                <Text style={styles.muted}>CGST (2.5%)</Text>
                <Text>{money(totals.cgst, cur)}</Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.muted}>SGST (2.5%)</Text>
                <Text>{money(totals.sgst, cur)}</Text>
              </View>
            </>
          ) : totals.tax > 0 ? (
            <View style={styles.row}>
              <Text style={styles.muted}>{taxLabel(totals.taxName, totals.taxRate)}</Text>
              <Text>{money(totals.tax, cur)}</Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <Text style={styles.due}>{upiOn ? "TOTAL DUE" : "TOTAL DUE (CASH)"}</Text>
            <Text style={styles.dueAmt}>{money(totals.total, cur)}</Text>
          </View>
          <Text style={styles.wait}>Est. prep {waitCopy(totals.wait)}</Text>
        </View>

        {cafe.cashOnly ? (
          <View style={styles.cash}>
            <Text style={styles.cashTxt}>CASH ONLY — HAND EXACT CASH TO THE COUNTER CASHIER.</Text>
          </View>
        ) : null}

        <PairingSuggestion table={cartTable || table} subtotal={totals.subtotal} />

        {err ? <Text style={styles.err}>{err}</Text> : null}

        <Btn
          label={busy ? "Placing…" : upiOn ? "Place order" : "Place cash order"}
          onPress={submit}
          disabled={!cart.length || busy || !canOrder}
          variant="gold"
        />
        <View style={{ height: 10 }} />
        <Btn label="Back to menu" variant="outline" href={`/c/${cafe.slug || "velvet-bean"}/t/${table}` as any} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  k: { fontSize: 11, fontWeight: "800", letterSpacing: 2, color: colors.gold, textTransform: "uppercase" },
  h: { fontSize: 28, fontWeight: "800", letterSpacing: 0.6, color: colors.ink, marginTop: 8 },
  sub: { color: colors.muted, marginTop: 8, marginBottom: 22, lineHeight: 22 },
  card: {
    backgroundColor: colors.white,
    borderWidth,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 16,
    gap: 12,
    marginBottom: 16,
  },
  lbl: { fontSize: 11, letterSpacing: 1.4, fontWeight: "700", textTransform: "uppercase", color: colors.muted },
  chip: {
    borderWidth,
    borderColor: colors.line,
    borderRadius: radius,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.bg,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipTxt: { fontWeight: "800", fontSize: 13, color: colors.ink },
  chipTxtOn: { color: colors.gold },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  lineTxt: { flex: 1, fontWeight: "700", color: colors.ink, fontSize: 13 },
  lineAmt: { fontWeight: "800", color: colors.ink },
  rule: { height: 1.5, backgroundColor: colors.ink },
  muted: { color: colors.muted },
  due: { fontWeight: "800", letterSpacing: 1, color: colors.ink, fontSize: 13 },
  dueAmt: { fontWeight: "800", fontSize: 20, color: colors.ink },
  wait: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  cash: {
    backgroundColor: colors.goldSoft,
    borderWidth,
    borderColor: colors.line,
    padding: 12,
    marginBottom: 16,
  },
  cashTxt: { fontSize: 11, fontWeight: "800", letterSpacing: 0.8, color: colors.ink },
  err: { color: colors.danger, marginBottom: 12, fontWeight: "700" },
  pause: {
    backgroundColor: colors.goldSoft,
    borderWidth,
    borderColor: colors.ink,
    padding: 14,
    marginBottom: 16,
    borderRadius: radius,
  },
  pauseTxt: { fontWeight: "800", color: colors.ink, letterSpacing: 0.4 },
  consent: { fontSize: 12, lineHeight: 17, color: colors.muted, marginTop: -4 },
  tickRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 6, minHeight: 44 },
  tickBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: borderWidth,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  tickBoxOn: { backgroundColor: colors.dark, borderColor: colors.dark },
  tickMark: { color: colors.white, fontSize: 14, fontWeight: "700" },
  tickTxt: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.ink },
});
