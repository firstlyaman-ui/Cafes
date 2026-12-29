import { Redirect, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { Banner, Btn, Chip, Loading, Screen } from "@/components/ui";
import { ActionStrip } from "@/components/SwipePager";
import * as api from "@/lib/api";
import type { Report, ReportItem } from "@/lib/api";
import { money } from "@/lib/format";
import { useStore } from "@/lib/store";
import { colors, radius, shadow } from "@/lib/theme";

type Preset = "today" | "yesterday" | "week" | "month";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "Last 30 days" },
];
const DAY = 24 * 60 * 60 * 1000;

function rangeFor(p: Preset) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (p === "yesterday") return { from: today - DAY, to: today };
  if (p === "week") return { from: today - 6 * DAY, to: today + DAY };
  if (p === "month") return { from: today - 29 * DAY, to: today + DAY };
  return { from: today, to: today + DAY };
}

const MATRIX: Record<NonNullable<ReportItem["matrix"]>, { label: string; tip: string; tone: string }> = {
  star: { label: "Star", tip: "Sells a lot and earns well. Keep it at the top of the menu.", tone: colors.ready },
  plowhorse: { label: "Crowd-pleaser", tip: "Sells a lot but earns little. Try a small price rise or a cheaper recipe.", tone: colors.goldText },
  puzzle: { label: "Hidden gem", tip: "Earns well but few order it. Add a photo or move it higher.", tone: "#3E6FB0" },
  dog: { label: "Slow", tip: "Sells little and earns little. Think about changing or dropping it.", tone: colors.danger },
};

function Change({ value }: { value: number | null }) {
  if (value === null) return <Text style={styles.changeMuted}>new this week</Text>;
  if (value === 0) return <Text style={styles.changeMuted}>same as last week</Text>;
  const up = value > 0;
  return (
    <Text style={[styles.change, { color: up ? colors.ready : colors.danger }]}>
      {up ? "▲" : "▼"} {Math.abs(value)}% vs last week
    </Text>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileK}>{label}</Text>
      <Text style={styles.tileV}>{value}</Text>
      {sub}
    </View>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardH}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={{ marginTop: 10 }}>{children}</View>
    </View>
  );
}

function Bar({ label, value, max, right }: { label: string; value: number; max: number; right: string }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <View style={styles.barRow} accessible accessibilityLabel={`${label}: ${right}`}>
      <Text style={styles.barLbl} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${w}%` }]} />
      </View>
      <Text style={styles.barVal}>{right}</Text>
    </View>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowK, strong && { color: colors.ink, fontWeight: "800" }]}>{k}</Text>
      <Text style={[styles.rowV, strong && { fontSize: 17 }]}>{v}</Text>
    </View>
  );
}

function Heatmap({ data, currency }: { data: Report["heatmap"]; currency: string }) {
  // Show opening hours only: the first and last hour that ever had a sale.
  const hours = data[0]?.hours.length ? data[0].hours.map((_, h) => h) : [];
  const used = hours.filter((h) => data.some((d) => d.hours[h] > 0));
  if (!used.length) return <Text style={styles.hint}>No paid orders in this range yet.</Text>;
  const first = Math.min(...used);
  const last = Math.max(...used);
  const span = hours.slice(first, last + 1);
  const max = Math.max(...data.flatMap((d) => d.hours));
  // Monday first, the way a cafe's week reads.
  const order = [1, 2, 3, 4, 5, 6, 0];
  let best = { day: "", hour: 0, v: 0 };
  for (const i of order) for (const h of span) if (data[i].hours[h] > best.v) best = { day: data[i].weekday, hour: h, v: data[i].hours[h] };
  const hh = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? "a" : "p"}`;
  return (
    <View>
      <View style={styles.heatRow}>
        <Text style={styles.heatDay} />
        {span.map((h) => (
          <Text key={h} style={styles.heatHour}>
            {h % 2 === first % 2 ? hh(h) : ""}
          </Text>
        ))}
      </View>
      {order.map((i) => (
        <View key={i} style={styles.heatRow}>
          <Text style={styles.heatDay}>{data[i].weekday}</Text>
          {span.map((h) => {
            const v = data[i].hours[h];
            return (
              <View
                key={h}
                style={[styles.heatCell, { backgroundColor: v ? colors.gold : colors.wash, opacity: v ? 0.25 + 0.75 * (v / max) : 1 }]}
                accessibilityLabel={`${data[i].weekday} ${hh(h)}: ${money(v, currency)}`}
              />
            );
          })}
        </View>
      ))}
      <Text style={[styles.hint, { marginTop: 8 }]}>
        Busiest: {best.day} around {hh(best.hour)}m, {money(best.v, currency)}. Put your best staff on then.
      </Text>
    </View>
  );
}

async function downloadCsv(text: string, name: string) {
  if (Platform.OS === "web" && typeof document !== "undefined") {
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  const { Share } = await import("react-native");
  await Share.share({ message: text, title: name });
}

export default function Reports() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const { ready, ownerOk, ownerPin, cafe, apiOnline } = useStore();
  const slug = String(params.slug || cafe.slug || "");
  const [preset, setPreset] = useState<Preset>("today");
  const [report, setReport] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const range = useMemo(() => rangeFor(preset), [preset]);
  const loadId = useRef(0);
  const [lastUpdated, setLastUpdated] = useState(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    if (!slug || !ownerOk) return;
    setBusy(true);
    setErr("");
    setReport(null);
    try {
      const next = await api.getReport(slug, range, ownerPin);
      if (id !== loadId.current) return;
      setReport(next);
      setLastUpdated(Date.now());
    } catch (e: any) {
      if (id === loadId.current) setErr(e?.message || "Could not load the report");
    } finally {
      if (id === loadId.current) setBusy(false);
    }
  }, [slug, ownerOk, ownerPin, range]);

  useEffect(() => {
    void load();
    return () => { loadId.current += 1; };
  }, [load]);

  if (!ready) return <Loading />;
  if (!ownerOk) return <Redirect href={(slug ? `/owner?slug=${encodeURIComponent(slug)}` : "/owner") as any} />;

  const cur = report?.currency || cafe.currency || "INR";
  const m = (v: number) => money(v, cur);
  const t = report?.today;
  const label = PRESETS.find((p) => p.id === preset)?.label || "";
  const maxDay = Math.max(0, ...(report?.byDay || []).map((d) => d.sales));
  const topItems = (report?.items || []).slice(0, 8);
  const maxItem = Math.max(0, ...topItems.map((i) => i.revenue));

  return (
    <Screen maxWidth={980}>
      <View style={styles.top}>
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.k}>{cafe.name || "Your cafe"} · Reports</Text>
          <Text style={styles.h}>How the cafe is doing</Text>
        </View>
        <ActionStrip>
          <Btn label="Back to setup" href={`/owner?slug=${encodeURIComponent(slug)}` as any} variant="outline" />
          <Btn
            label="Download orders (CSV)"
            variant="gold"
            disabled={!report || busy}
            onPress={async () => {
              try {
                const id = loadId.current;
                const text = await api.getReportCsv(slug, range, ownerPin);
                if (id !== loadId.current) return;
                const day = new Date(range.from).toISOString().slice(0, 10);
                await downloadCsv(text, `${slug}-orders-${day}.csv`);
              } catch (e: any) {
                setErr(e?.message || "Could not download the orders file");
              }
            }}
          />
        </ActionStrip>
      </View>

      <View style={styles.presets}>
        {PRESETS.map((p) => (
          <Chip key={p.id} label={p.label} active={preset === p.id} onPress={() => setPreset(p.id)} />
        ))}
        <Pressable onPress={() => void load()} accessibilityRole="button" style={styles.refresh}>
          <Text style={styles.refreshTxt}>{busy ? "Loading…" : "Refresh"}</Text>
        </Pressable>
      </View>

      {report && lastUpdated ? <Text style={styles.hint}>Last updated {new Date(lastUpdated).toLocaleTimeString()} · date range uses this device’s time zone.</Text> : null}
      {!apiOnline ? <Banner kind="err">Reports need a connection to the server.</Banner> : null}
      {err ? <Banner kind="err">{err}</Banner> : null}
      {!report && busy ? <Loading /> : null}

      {report && t ? (
        <>
          <View style={styles.tiles}>
            <Tile label={`Sales · ${label}`} value={m(t.sales)} sub={preset === "today" || preset === "yesterday" ? <Change value={t.vsLastWeek.sales} /> : null} />
            <Tile label="Paid orders" value={String(t.orders)} sub={preset === "today" || preset === "yesterday" ? <Change value={t.vsLastWeek.orders} /> : null} />
            <Tile label="Average bill" value={m(t.averageBill)} sub={preset === "today" || preset === "yesterday" ? <Change value={t.vsLastWeek.averageBill} /> : null} />
            <Tile
              label="Still open"
              value={String(t.openOrders)}
              sub={<Text style={styles.changeMuted}>{t.cancelledOrders} cancelled ({m(t.cancelledValue)})</Text>}
            />
          </View>

          <Section title="Sales payment breakdown" hint="Recorded paid orders in this period. This is not a reconciled cash drawer or a closed shift.">
            <Row k="Recorded cash sales" v={m(report.close.cashExpected)} strong />
            <Row k="UPI" v={m(report.close.upi)} />
            <Row k="Card" v={m(report.close.card)} />
            <Row k="Total sales" v={m(report.close.sales)} strong />
            <Row k={`${report.close.taxName} collected (${report.close.taxRate}%)`} v={m(report.close.taxCollected)} />
            {report.close.cgst !== null ? (
              <>
                <Row k="CGST" v={m(report.close.cgst)} />
                <Row k="SGST" v={m(report.close.sgst ?? 0)} />
              </>
            ) : null}
          </Section>

          {report.byDay.length > 1 ? (
            <Section title="Sales by day">
              {report.byDay.map((d) => (
                <Bar
                  key={d.date}
                  label={new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
                  value={d.sales}
                  max={maxDay}
                  right={`${m(d.sales)} · ${d.orders}`}
                />
              ))}
            </Section>
          ) : null}

          <Section title="Busy hours" hint="Darker squares mean more sales in that hour.">
            <Heatmap data={report.heatmap} currency={cur} />
          </Section>

          <Section
            title="Best sellers"
            hint={
              report.menuMatrix.costsMissing
                ? `Add "Cost to make" to ${report.menuMatrix.costsMissing} item${report.menuMatrix.costsMissing === 1 ? "" : "s"} in setup to see which ones earn the most.`
                : "Each item is sorted by how much it sells and how much it earns."
            }
          >
            {topItems.length ? (
              topItems.map((i) => (
                <View key={i.itemId} style={{ marginBottom: 10 }}>
                  <Bar label={i.name} value={i.revenue} max={maxItem} right={`${m(i.revenue)} · ${i.qty} sold`} />
                  {i.matrix ? (
                    <Text style={styles.tip}>
                      <Text style={{ color: MATRIX[i.matrix].tone, fontWeight: "800" }}>{MATRIX[i.matrix].label}: </Text>
                      {MATRIX[i.matrix].tip}
                      {i.marginPerUnit !== null ? ` Earns ${m(i.marginPerUnit)} a plate.` : ""}
                    </Text>
                  ) : null}
                </View>
              ))
            ) : (
              <Text style={styles.hint}>No paid orders in this range yet.</Text>
            )}
            {report.unsoldItems.length && report.items.length ? (
              <Text style={[styles.hint, { marginTop: 6 }]}>
                Sold none: {report.unsoldItems.slice(0, 8).map((u) => u.name).join(", ")}
                {report.unsoldItems.length > 8 ? ` and ${report.unsoldItems.length - 8} more` : ""}.
              </Text>
            ) : null}
          </Section>

          <View style={styles.twoCol}>
            <View style={styles.col}>
              <Section title="Menu mix">
                {report.categoryMix.map((c) => (
                  <Bar key={c.name} label={c.name} value={c.share} max={100} right={`${c.share}%`} />
                ))}
                <Row k="Dine-in" v={m(report.dining.dineIn)} />
                <Row k="Takeaway" v={m(report.dining.takeaway)} />
                <Row k="Orders with a paid add-on" v={`${report.addOnRate}%`} />
                {report.offers && report.offers.orders > 0 ? (
                  <>
                    <Row k="Orders with an offer" v={`${report.offers.orders} · ${m(report.offers.salesWithOffer)}`} />
                    <Row k="Discount given" v={m(report.offers.discountGiven)} />
                    <Row k="Stamp card rewards" v={String(report.offers.stampRewards)} />
                  </>
                ) : null}
              </Section>
            </View>
            <View style={styles.col}>
              <Section title="Guests" hint="Counts guests who left a phone number.">
                <Row k="Guests" v={String(report.guests.withPhone)} />
                <Row k="New" v={String(report.guests.newGuests)} />
                <Row k="Came back" v={`${report.guests.returning} (${report.guests.repeatRate}%)`} />
                {report.guests.top.slice(0, 5).map((g) => (
                  <Row key={g.phoneEnd + g.name} k={`${g.name} · …${g.phoneEnd}`} v={`${m(g.spent)} · ${g.visits}×`} />
                ))}
              </Section>
            </View>
          </View>

          <Section title="Kitchen and service">
            <Row k="Average time from payment to ready" v={`${report.operations.averagePrepMinutes} min`} />
            <Row k="Average time from order to payment" v={`${report.operations.averageOrderToCashMinutes} min`} />
            <Row k="Ready later than promised" v={`${report.operations.lateOrders} (${report.operations.latePercent}%)`} />
            {report.operations.cancellations.map((c) => (
              <Row key={c.reason} k={`Cancelled: ${c.reason}`} v={String(c.count)} />
            ))}
            {report.operations.byTable.slice(0, 5).map((x) => (
              <Row key={x.table} k={`Table ${x.table}`} v={`${m(x.sales)} · ${x.orders}`} />
            ))}
          </Section>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", gap: 12, marginBottom: 14 },
  k: { fontSize: 11, letterSpacing: 2, fontWeight: "700", color: colors.muted, textTransform: "uppercase" },
  h: { fontSize: 26, fontWeight: "800", color: colors.ink, marginTop: 4 },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 14 },
  refresh: { paddingHorizontal: 12, paddingVertical: 8 },
  refreshTxt: { color: colors.muted, fontWeight: "700", fontSize: 13, textDecorationLine: "underline" },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 12 },
  tile: {
    flexGrow: 1,
    flexBasis: 200,
    backgroundColor: colors.white,
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    ...shadow.card,
  },
  tileK: { fontSize: 11, letterSpacing: 1.2, fontWeight: "700", color: colors.muted, textTransform: "uppercase" },
  tileV: { fontSize: 26, fontWeight: "800", color: colors.ink, marginTop: 6 },
  change: { fontSize: 12, fontWeight: "700", marginTop: 4 },
  changeMuted: { fontSize: 12, color: colors.muted, marginTop: 4 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    marginBottom: 12,
    ...shadow.card,
  },
  cardH: { fontSize: 16, fontWeight: "800", color: colors.ink },
  hint: { fontSize: 13, color: colors.muted, marginTop: 4, lineHeight: 18 },
  tip: { fontSize: 12.5, color: colors.muted, marginTop: 2, lineHeight: 17 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.wash, gap: 12 },
  rowK: { color: colors.muted, fontSize: 14, flexShrink: 1 },
  rowV: { color: colors.ink, fontWeight: "700", fontSize: 14 },
  barRow: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 4 },
  barLbl: { width: 130, fontSize: 13, color: colors.ink },
  barTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: colors.wash, overflow: "hidden" },
  barFill: { height: 10, borderRadius: 5, backgroundColor: colors.ink },
  barVal: { minWidth: 110, textAlign: "right", fontSize: 12.5, color: colors.muted, fontWeight: "600" },
  heatRow: { flexDirection: "row", alignItems: "center", gap: 3, marginBottom: 3 },
  heatDay: { width: 34, fontSize: 11, color: colors.muted, fontWeight: "700" },
  heatHour: { flex: 1, fontSize: 9, color: colors.faint, textAlign: "center" },
  heatCell: { flex: 1, height: 18, borderRadius: 3 },
  twoCol: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  col: { flexGrow: 1, flexBasis: 300 },
});
