/**
 * Owner: stamp card, happy hour and promo codes, in one card on the owner screen.
 * Kept in its own file so the owner screen doesn't keep growing.
 */
import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Banner, Btn, Field, Toggle } from "@/components/ui";
import * as api from "@/lib/api";
import { clockLabel, money, parseIntInput, parseMoneyInput } from "@/lib/format";
import { useStore } from "@/lib/store";
import { borderWidth, colors, radius, shadow } from "@/lib/theme";
import type { PromoCode } from "@/lib/types";

const DAYS: [string, string][] = [
  ["1", "Mon"],
  ["2", "Tue"],
  ["3", "Wed"],
  ["4", "Thu"],
  ["5", "Fri"],
  ["6", "Sat"],
  ["0", "Sun"],
];

export function OffersPanel() {
  const { cafe, cafeSlug, ownerPin, apiOnline, saveCafe, categories } = useStore();
  const cur = cafe.currency || "INR";

  const [goal, setGoal] = useState(String(cafe.stampsGoal || ""));
  const [rewardMax, setRewardMax] = useState(cafe.rewardMax ? String(cafe.rewardMax) : "");
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "flat">("percent");
  const [value, setValue] = useState("10");
  const [minBill, setMinBill] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const hh0 = cafe.happyHour;
  const [hhPct, setHhPct] = useState(hh0?.percent ? String(hh0.percent) : "");
  const [hhFrom, setHhFrom] = useState(hh0?.from || "16:00");
  const [hhTo, setHhTo] = useState(hh0?.to || "18:00");
  const [hhDays, setHhDays] = useState(hh0?.days ?? "12345");
  const [hhCat, setHhCat] = useState(hh0?.categoryId || "");
  useEffect(() => {
    const h = cafe.happyHour;
    if (!h) return;
    setHhPct(h.percent ? String(h.percent) : "");
    setHhFrom(h.from);
    setHhTo(h.to);
    setHhDays(h.days);
    setHhCat(h.categoryId || "");
  }, [cafe.happyHour]);

  const saveHappy = async () => {
    const pct = Math.max(0, Math.min(50, parseIntInput(hhPct) || 0));
    const okTime = (x: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x.trim());
    if (pct && (!okTime(hhFrom) || !okTime(hhTo))) {
      setMsg({ kind: "err", text: "Write times as HH:MM in 24-hour time, like 16:00." });
      return;
    }
    if (pct && !hhDays) {
      setMsg({ kind: "err", text: "Pick at least one day." });
      return;
    }
    setBusy(true);
    setMsg(null);
    const r = await saveCafe({
      happyHour: { percent: pct, from: hhFrom.trim() || "16:00", to: hhTo.trim() || "18:00", days: hhDays, categoryId: hhCat },
    });
    setBusy(false);
    setMsg(
      r.ok
        ? { kind: "ok", text: pct ? `Happy hour on: ${pct}% off from ${clockLabel(hhFrom)} to ${clockLabel(hhTo)}.` : "Happy hour off." }
        : { kind: "err", text: r.error },
    );
  };
  const toggleDay = (d: string) =>
    setHhDays((cur) => (cur.includes(d) ? cur.replace(d, "") : (cur + d).split("").sort().join("")));

  useEffect(() => {
    setGoal(String(cafe.stampsGoal || ""));
    setRewardMax(cafe.rewardMax ? String(cafe.rewardMax) : "");
  }, [cafe.stampsGoal, cafe.rewardMax]);

  const load = useCallback(async () => {
    if (!apiOnline || !ownerPin) return;
    try {
      setPromos(await api.listPromosApi(cafeSlug, ownerPin));
    } catch {
      /* the list just stays as it was */
    }
  }, [apiOnline, ownerPin, cafeSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveStamps = async () => {
    setBusy(true);
    setMsg(null);
    const n = Math.max(0, Math.min(30, parseIntInput(goal) || 0));
    const r = await saveCafe({ stampsGoal: n, rewardMax: Math.max(0, parseMoneyInput(rewardMax) || 0) });
    setBusy(false);
    setMsg(r.ok ? { kind: "ok", text: n ? `Stamp card on: every ${n} paid orders earn a free item.` : "Stamp card off." } : { kind: "err", text: r.error });
  };

  const addCode = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.createPromoApi(
        cafeSlug,
        {
          code: code.trim(),
          kind,
          value: parseMoneyInput(value) || 0,
          minSubtotal: parseMoneyInput(minBill) || 0,
          maxUses: parseIntInput(maxUses) || 0,
        },
        ownerPin,
      );
      setCode("");
      setMinBill("");
      setMaxUses("");
      setMsg({ kind: "ok", text: "Code added. Guests can type it at checkout." });
      await load();
    } catch (e: any) {
      setMsg({ kind: "err", text: e?.message || "Could not add the code" });
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (p: PromoCode) => {
    try {
      await api.patchPromoApi(cafeSlug, p.id, { active: !p.active }, ownerPin);
      await load();
    } catch (e: any) {
      setMsg({ kind: "err", text: e?.message || "Could not change the code" });
    }
  };

  if (!apiOnline) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.section}>Offers</Text>
      {msg ? <Banner kind={msg.kind}>{msg.text}</Banner> : null}

      <Text style={styles.sub}>Stamp card</Text>
      <Text style={styles.help}>
        Guests who give their mobile number get a stamp for every paid order. When they reach the goal, their next order
        gets the lowest-priced item free. Leave it empty to turn it off.
      </Text>
      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Field label="Paid orders for a free item" value={goal} onChangeText={setGoal} keyboardType="number-pad" placeholder="e.g. 9" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Free item worth at most" value={rewardMax} onChangeText={setRewardMax} keyboardType="decimal-pad" placeholder="Any" />
        </View>
      </View>
      <Btn label={busy ? "Saving…" : "Save stamp card"} onPress={() => void saveStamps()} disabled={busy} />

      <View style={styles.rule} />
      <Text style={styles.sub}>Happy hour</Text>
      <Text style={styles.help}>
        Lower prices during slow hours. Guests see it on the menu while it's on. If a guest also types a code, they get
        whichever saves more. Leave the percent empty to turn it off.
      </Text>
      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Field label="Percent off" value={hhPct} onChangeText={setHhPct} keyboardType="number-pad" placeholder="e.g. 20" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="From (24-hour)" value={hhFrom} onChangeText={setHhFrom} placeholder="16:00" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Until" value={hhTo} onChangeText={setHhTo} placeholder="18:00" />
        </View>
      </View>
      <View style={styles.chips}>
        {DAYS.map(([d, label]) => (
          <Toggle key={d} label={label} on={hhDays.includes(d)} onPress={() => toggleDay(d)} />
        ))}
      </View>
      <View style={[styles.chips, { flexWrap: "wrap" }]}>
        <Toggle label="Whole menu" on={!hhCat} onPress={() => setHhCat("")} />
        {categories.map((c) => (
          <Toggle key={c.id} label={c.name} on={hhCat === c.id} onPress={() => setHhCat(c.id)} />
        ))}
      </View>
      <Btn label={busy ? "Saving…" : "Save happy hour"} onPress={() => void saveHappy()} disabled={busy} />

      <View style={styles.rule} />
      <Text style={styles.sub}>Promo codes</Text>
      <Text style={styles.help}>Share a code on Instagram or a flyer. Each code shows how many orders used it.</Text>
      <Field label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="e.g. INSTA10" />
      <View style={styles.chips}>
        <Toggle label="% off" on={kind === "percent"} onPress={() => setKind("percent")} />
        <Toggle label={`${cur} off`} on={kind === "flat"} onPress={() => setKind("flat")} />
      </View>
      <View style={styles.row2}>
        <View style={{ flex: 1 }}>
          <Field label={kind === "percent" ? "Percent off" : "Amount off"} value={value} onChangeText={setValue} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Minimum bill" value={minBill} onChangeText={setMinBill} keyboardType="decimal-pad" placeholder="None" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Uses allowed" value={maxUses} onChangeText={setMaxUses} keyboardType="number-pad" placeholder="No limit" />
        </View>
      </View>
      <Btn label="Add code" variant="gold" onPress={() => void addCode()} disabled={busy || code.trim().length < 3} />

      {promos.map((p) => (
        <View key={p.id} style={styles.promoRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.promoCode, !p.active && { color: colors.muted }]}>{p.code}</Text>
            <Text style={styles.help}>
              {p.kind === "percent" ? `${p.value}% off` : `${money(p.value, cur)} off`}
              {p.minSubtotal ? ` on ${money(p.minSubtotal, cur)} or more` : ""} · used {p.uses}
              {p.maxUses ? ` of ${p.maxUses}` : ""} times{p.active ? "" : " · off"}
            </Text>
          </View>
          <Btn label={p.active ? "Turn off" : "Turn on"} variant="outline" onPress={() => void toggle(p)} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderWidth,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 18,
    gap: 12,
    marginBottom: 16,
    ...shadow.card,
  },
  section: { fontSize: 13, fontWeight: "800", letterSpacing: 1.2, color: colors.ink, textTransform: "uppercase" },
  sub: { fontSize: 15, fontWeight: "800", color: colors.ink },
  help: { fontSize: 12, lineHeight: 17, color: colors.muted },
  row2: { flexDirection: "row", gap: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 4 },
  promoRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line },
  promoCode: { fontSize: 15, fontWeight: "800", color: colors.ink, letterSpacing: 0.5 },
});
