import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { BagLines } from "@/components/BagLines";
import { GuestScreen, guestStyles, MainBtn, Paper, PaperHead, SumRow } from "@/components/GuestPage";
import { Check } from "@/components/Icon";
import { LastCallBanner, lastCallExpired } from "@/components/LastCallBanner";
import { PairingSuggestion } from "@/components/PairingSuggestion";
import { MENU } from "@/components/RealMenu";
import { Loading } from "@/components/ui";
import * as api from "@/lib/api";
import { saveGuestOrder } from "@/lib/guestOrders";
import { cartTotals, gstHalfLabel, happyHourOn, isGstSplit, lineUnitPrice, money, padTable, tableLabel, taxLabel, waitCopy } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { colors } from "@/lib/theme";
import type { DiningOption } from "@/lib/types";

export default function Checkout() {
  const params = useLocalSearchParams<{ table?: string; slug?: string }>();
  const { cart, items, cafe, guest, cartTable, ready, placeOrder, cafeSlug, apiOnline, lang, loadCafe } = useStore();
  const rawTable = String(params.table || cartTable || "04");
  const table = padTable(rawTable);
  const [name, setName] = useState(guest.name);
  const [phone, setPhone] = useState(guest.phone);
  const [notes, setNotes] = useState("");
  // Off until the guest ticks it themselves (DPDP Act: consent must be a clear, separate choice).
  const [offers, setOffers] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [dining, setDining] = useState<DiningOption>("dine_in");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const base = cartTotals(cart, items, cafe);

  // Offers: one promo code or the stamp card's free item, taken off before tax.
  const [codeInput, setCodeInput] = useState("");
  const [promo, setPromo] = useState<{ code: string; label: string; discount: number } | null>(null);
  const [promoMsg, setPromoMsg] = useState("");
  const [checking, setChecking] = useState(false);
  const [stamps, setStamps] = useState<{ goal: number; stamps: number; rewardReady: boolean; rewardMax: number } | null>(null);
  const [useReward, setUseReward] = useState(false);
  const phoneDigits = phone.replace(/\D/g, "");
  const stampsOn = (cafe.stampsGoal || 0) > 0 && apiOnline;

  useEffect(() => {
    if (!stampsOn || phoneDigits.length < 10) {
      setStamps(null);
      setUseReward(false);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api
        .stampsApi(cafeSlug, phoneDigits)
        .then((r) => live && setStamps(r))
        .catch(() => live && setStamps(null));
    }, 500);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [stampsOn, phoneDigits, cafeSlug]);

  // The bag changed: check the code again so the discount stays right.
  useEffect(() => {
    if (!promo) return;
    api
      .checkPromoApi(cafeSlug, promo.code, base.subtotal)
      .then((r) => setPromo(r))
      .catch((e) => {
        setPromo(null);
        setPromoMsg(e?.message || "That code no longer applies");
        setShowCode(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base.subtotal]);

  const applyCode = async () => {
    const code = codeInput.trim();
    if (!code) return;
    setChecking(true);
    setPromoMsg("");
    try {
      const r = await api.checkPromoApi(cafeSlug, code, base.subtotal);
      setPromo(r);
      setUseReward(false);
    } catch (e: any) {
      setPromo(null);
      setPromoMsg(e?.message || "That code isn't valid here");
    } finally {
      setChecking(false);
    }
  };

  // Happy hour: worked out here only to show it; the server applies the same rule.
  const happyDiscount = useMemo(() => {
    const hh = cafe.happyHour;
    if (!hh || !happyHourOn(hh)) return 0;
    let eligible = 0;
    for (const line of cart) {
      const item = items.find((i) => i.id === line.itemId);
      if (!item || (hh.categoryId && item.categoryId !== hh.categoryId)) continue;
      eligible += lineUnitPrice(item, { milk: line.milk, extraShot: line.extraShot, selections: line.selections }, undefined, cafe) * line.qty;
    }
    return Math.round(eligible * hh.percent) / 100;
  }, [cafe, cart, items]);

  const totals = useMemo(() => {
    let discount = 0;
    if (useReward && stamps?.rewardReady && cart.length) {
      const cheapest = Math.min(
        ...cart.map((line) => {
          const item = items.find((i) => i.id === line.itemId);
          return item ? lineUnitPrice(item, { milk: line.milk, extraShot: line.extraShot, selections: line.selections }, undefined, cafe) : Infinity;
        }),
      );
      const cap = stamps.rewardMax > 0 ? stamps.rewardMax : Infinity;
      discount = Math.min(cheapest, cap, base.subtotal);
    } else {
      // One offer per order; the guest gets whichever saves more.
      discount = Math.min(Math.max(promo?.discount || 0, happyDiscount), base.subtotal);
    }
    if (!discount || !Number.isFinite(discount)) return { ...base, discount: 0 };
    const taxable = Math.round((base.subtotal - discount) * 100) / 100;
    const tax = base.taxRate > 0 ? Math.round(taxable * base.taxRate * 100) / 100 : 0;
    const cgst = Math.round((tax / 2) * 100) / 100;
    return { ...base, discount, tax, cgst, sgst: Math.round((tax - cgst) * 100) / 100, total: Math.round((taxable + tax) * 100) / 100 };
  }, [base, promo, useReward, stamps, cart, items, cafe, happyDiscount]);
  const happyWins = !useReward && happyDiscount > 0 && happyDiscount >= (promo?.discount || 0);
  const cur = cafe.currency || "USD";
  // With a UPI ID the guest can pay by phone after ordering, so the bill is not cash-only.
  const upiOn = !!cafe.upiId && cur === "INR" && !cafe.cashOnly;
  const orderingOn = cafe.orderingEnabled !== false;
  const callEnded = lastCallExpired(cafe);
  const validTable = /^\d{1,3}$/.test(rawTable) && Number.isInteger(Number(rawTable)) && Number(rawTable) >= 1 && Number(rawTable) <= cafe.tableCount;
  const canOrder = orderingOn && !callEnded && validTable;

  if (!ready) return <Loading />;

  const slug = cafe.slug || String(params.slug || cafeSlug || "velvet-bean");
  const menuHref = `/c/${slug}/t/${table}`;
  const accent = cafe.accentColor || colors.gold;
  const onBill = dining === "dine_in" && cafe.payAtEnd === true;
  const howToPay = onBill
    ? t(lang, "goesOnBill")
    : dining === "takeaway"
      ? t(lang, "payWhenPickup")
      : cafe.cashOnly
        ? t(lang, "cashOnlyNote")
        : t(lang, "payBeforeKitchen");

  const submit = async () => {
    if (!canOrder) {
      setErr(!validTable ? "Invalid table. Scan the QR at your table again." : callEnded ? cafe.lastCallMessage || t(lang, "orderingClosed") : t(lang, "orderingPaused"));
      void hapticError();
      return;
    }
    if (!cart.length) {
      setErr(t(lang, "bagEmpty"));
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
        promoCode: !useReward && promo ? promo.code : undefined,
        useReward: useReward && !!stamps?.rewardReady,
        expectedTotal: totals.total,
      });
      if (!order) {
        setErr(t(lang, "orderFailed"));
        void hapticError();
        return;
      }
      void hapticSuccess();
      void saveGuestOrder({
        id: order.id,
        confirm: order.confirmCode || "",
        slug,
        table: order.table || table,
        tabId: order.tabId,
        tabCode: order.tabCode,
      });
      router.replace(`/order/${order.id}?confirm=${encodeURIComponent(order.confirmCode || "")}` as any);
    } catch (e: any) {
      if (e?.code === "PRICE_CHANGED") {
        await loadCafe(slug);
        setPromo(null);
        setUseReward(false);
        setErr("Price or offer changed. Review the updated bag and reapply any offer before submitting again.");
        return;
      }
      setErr(e?.message || t(lang, "orderFailed"));
      void hapticError();
    } finally {
      setBusy(false);
    }
  };

  const discountLabel = useReward
    ? t(lang, "freeItem")
    : happyWins
      ? `Happy hour ${cafe.happyHour?.percent}%`
      : `${t(lang, "offers")} ${promo?.code || ""}`;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <GuestScreen
        title={t(lang, "yourOrder")}
        kicker={`${cafe.name} · ${lang === "hi" ? `${t(lang, "table")} ${Number(table)}` : tableLabel(table)}`}
        backLabel={t(lang, "backToMenu")}
        backHref={menuHref}
        footer={
          <View style={{ gap: 6 }}>
            {err ? <Text style={styles.err} accessibilityLiveRegion="polite">{err}</Text> : null}
            <MainBtn
              label={`${onBill ? t(lang, "sendToKitchen") : t(lang, "placeOrder")} · ${money(totals.total, cur)}`}
              sub={howToPay}
              accent={accent}
              onPress={submit}
              busy={busy}
              disabled={!cart.length || !canOrder}
            />
          </View>
        }
      >
        {!orderingOn ? <Text style={styles.pause}>{t(lang, "orderingPaused")}</Text> : null}
        <LastCallBanner enabled={cafe.lastCallEnabled} message={cafe.lastCallMessage} endsAt={cafe.lastCallEndsAt} compact />

        {/* 1. What they're ordering, editable right here. */}
        <Paper>
          {cart.length ? <BagLines hideSum /> : <Text style={guestStyles.muted}>{t(lang, "bagEmpty")}</Text>}
          <Pressable onPress={() => router.replace(menuHref as any)} style={styles.addMore} accessibilityRole="button">
            <Text style={[styles.addMoreTxt, { color: accent }]}>+ {t(lang, "addMore")}</Text>
          </Pressable>
        </Paper>

        <PairingSuggestion table={cartTable || table} subtotal={totals.subtotal} />

        {/* 2. Dine in or takeaway. */}
        <View style={styles.seg} accessibilityRole="radiogroup">
          {(["dine_in", "takeaway"] as const).map((id) => {
            const on = dining === id;
            return (
              <Pressable
                key={id}
                onPress={() => setDining(id)}
                style={[styles.segBtn, on && { backgroundColor: colors.ink }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.segTxt, on && { color: colors.white }]}>{t(lang, id === "dine_in" ? "dineIn" : "takeaway")}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* 3. Optional details, kept short. */}
        <Paper>
          <PaperHead>{t(lang, "yourDetails")}</PaperHead>
          <View>
            <Text style={guestStyles.label}>{t(lang, "name")}</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={t(lang, "namePh")}
              placeholderTextColor={colors.faint}
              style={guestStyles.input}
              autoComplete="name"
              accessibilityLabel={t(lang, "name")}
            />
          </View>
          <View>
            <Text style={guestStyles.label}>{t(lang, "mobile")}</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder={t(lang, "mobilePh")}
              placeholderTextColor={colors.faint}
              style={guestStyles.input}
              keyboardType="phone-pad"
              autoComplete="tel"
              accessibilityLabel={t(lang, "mobile")}
            />
            <Text style={[guestStyles.muted, { marginTop: 6 }]}>{t(lang, "mobileNote")}</Text>
          </View>
          {phoneDigits.length >= 10 ? (
            <Tick checked={offers} onPress={() => setOffers((v) => !v)} label={t(lang, "whatsappOffers")} />
          ) : null}
          {stampsOn && stamps ? (
            <View style={styles.stampBox}>
              <Text style={guestStyles.body}>
                {stamps.rewardReady ? t(lang, "freeEarned") : `${stamps.stamps} / ${stamps.goal} ${t(lang, "stampsOf")}`}
              </Text>
              {stamps.rewardReady ? (
                <Tick
                  checked={useReward}
                  onPress={() => {
                    setUseReward((v) => !v);
                    setPromo(null);
                  }}
                  label={t(lang, "useFreeItem")}
                />
              ) : null}
            </View>
          ) : null}
          <View>
            <Text style={guestStyles.label}>{t(lang, "kitchenNote")}</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder={t(lang, "kitchenNotePh")}
              placeholderTextColor={colors.faint}
              style={[guestStyles.input, { minHeight: 70, paddingTop: 12, textAlignVertical: "top" }]}
              multiline
              accessibilityLabel={t(lang, "kitchenNote")}
            />
          </View>
          {apiOnline && !useReward ? (
            showCode || promo ? (
              <View>
                <Text style={guestStyles.label}>{t(lang, "offerCode")}</Text>
                <View style={styles.codeRow}>
                  <TextInput
                    value={codeInput}
                    onChangeText={(v) => {
                      setCodeInput(v);
                      setPromoMsg("");
                    }}
                    placeholder="INSTA10"
                    placeholderTextColor={colors.faint}
                    autoCapitalize="characters"
                    accessibilityLabel={t(lang, "offerCode")}
                    style={[guestStyles.input, { flex: 1 }]}
                    onSubmitEditing={applyCode}
                  />
                  <Pressable
                    onPress={applyCode}
                    disabled={checking || !codeInput.trim()}
                    style={[styles.applyBtn, (checking || !codeInput.trim()) && { opacity: 0.45 }]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.applyTxt}>{checking ? t(lang, "checking") : t(lang, "apply")}</Text>
                  </Pressable>
                </View>
                {promo && !happyWins ? <Text style={styles.ok}>{promo.label} {t(lang, "applied")}</Text> : null}
                {promo && happyWins ? <Text style={guestStyles.muted}>{t(lang, "happyBetter")}</Text> : null}
                {promoMsg ? <Text style={styles.err}>{promoMsg}</Text> : null}
              </View>
            ) : (
              <Pressable onPress={() => setShowCode(true)} style={styles.addMore} accessibilityRole="button">
                <Text style={styles.codeLink}>{t(lang, "offerCode")}</Text>
              </Pressable>
            )
          ) : null}
        </Paper>

        {/* 4. The bill for this order. */}
        <Paper>
          <SumRow k={t(lang, "subtotal")} v={money(totals.subtotal, cur)} />
          {totals.discount > 0 ? <SumRow k={discountLabel} v={`-${money(totals.discount, cur)}`} good /> : null}
          {isGstSplit(totals.taxName, totals.taxRate) ? (
            <>
              <SumRow k={`CGST (${gstHalfLabel(totals.taxRate)})`} v={money(totals.cgst, cur)} />
              <SumRow k={`SGST (${gstHalfLabel(totals.taxRate)})`} v={money(totals.sgst, cur)} />
            </>
          ) : totals.tax > 0 ? (
            <SumRow k={taxLabel(totals.taxName, totals.taxRate)} v={money(totals.tax, cur)} />
          ) : null}
          <View style={styles.rule} />
          <SumRow k={t(lang, "total")} v={money(totals.total, cur)} strong />
          <Text style={guestStyles.muted}>
            {t(lang, "readyIn")} {waitCopy(totals.wait)}
          </Text>
        </Paper>
      </GuestScreen>
    </KeyboardAvoidingView>
  );
}

function Tick({ checked, onPress, label }: { checked: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} style={styles.tickRow} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label}>
      <View style={[styles.tickBox, checked && styles.tickOn]}>{checked ? <Check size={14} color={colors.white} strokeWidth={3} /> : null}</View>
      <Text style={[guestStyles.body, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  err: { color: colors.danger, fontWeight: "700", fontSize: 14, textAlign: "center" },
  ok: { marginTop: 6, fontSize: 13.5, color: colors.ready, fontWeight: "700" },
  pause: { padding: 12, borderRadius: 12, backgroundColor: colors.goldSoft, fontWeight: "700", color: colors.ink, textAlign: "center" },
  addMore: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  addMoreTxt: { fontSize: 15, fontWeight: "800" },
  codeLink: { fontSize: 14.5, fontWeight: "700", color: colors.ink, textDecorationLine: "underline" },
  seg: { flexDirection: "row", backgroundColor: MENU.paper, borderRadius: 24, borderWidth: 1, borderColor: MENU.edge, padding: 4 },
  segBtn: { flex: 1, minHeight: 44, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  segTxt: { fontSize: 15, fontWeight: "700", color: colors.ink },
  codeRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  applyBtn: { minHeight: 46, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.ink, justifyContent: "center" },
  applyTxt: { color: colors.white, fontWeight: "800", fontSize: 15 },
  stampBox: { backgroundColor: MENU.table, borderRadius: 12, padding: 12, gap: 6 },
  tickRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  tickBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.ink, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.ink },
  rule: { height: 1, backgroundColor: MENU.edge, marginVertical: 2 },
});
