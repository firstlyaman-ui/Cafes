import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { CallButtons, VegDot } from "@/components/GuestTools";
import { ChevronLeft, ChevronRight, Minus, Plus } from "@/components/Icon";
import { comboLine } from "@/lib/combo";
import { money, tableLabel } from "@/lib/format";
import { categoryName, itemDescription, itemName, t, vegKind } from "@/lib/i18n";
import { MotionPulse } from "@/components/motion";
import { accentForeground, colors, fonts } from "@/lib/theme";
import type { MenuCategory, MenuItem, MenuLang } from "@/lib/types";

/**
 * The guest menu, laid out like a printed menu: a cover page, then one page per
 * section that guests swipe through (or jump to with the tabs). Items are added,
 * changed and removed right on the page.
 */

export const MENU = {
  table: "#EDE6DA", // the "table" the menu lies on
  paper: "#FFFDF8",
  edge: "#E4DCCD",
  ink: colors.ink,
  soft: "#6B645B",
  leader: "#C9C0B1",
  serif: fonts.serif,
  sans: fonts.sans,
};

export type MenuPage =
  | { kind: "cover"; key: string; title: string }
  | { kind: "section"; key: string; title: string; categoryId: string; items: MenuItem[] };

export function buildPages(
  categories: MenuCategory[],
  items: MenuItem[],
  lang: MenuLang,
  keep: (i: MenuItem) => boolean,
): MenuPage[] {
  const out: MenuPage[] = [{ kind: "cover", key: "cover", title: t(lang, "cover") }];
  const cats = categories.slice().sort((a, b) => a.sort - b.sort);
  const byAvail = (a: MenuItem, b: MenuItem) => Number(a.available === false) - Number(b.available === false);
  for (const c of cats) {
    const list = items.filter((i) => i.categoryId === c.id && keep(i)).sort(byAvail);
    if (list.length) out.push({ kind: "section", key: c.id, title: categoryName(c, lang), categoryId: c.id, items: list });
  }
  const loose = items.filter((i) => !cats.some((c) => c.id === i.categoryId) && keep(i)).sort(byAvail);
  if (loose.length) out.push({ kind: "section", key: "more", title: "More", categoryId: "more", items: loose });
  return out;
}

/** Add button that turns into − qty + once the dish is in the order. */
export function AddControl({
  qty,
  accent,
  label,
  onAdd,
  onLess,
  name,
}: {
  qty: number;
  accent: string;
  label: string;
  onAdd: () => void;
  onLess: () => void;
  name: string;
}) {
  if (qty > 0) {
    return (
      <View style={[styles.stepper, { backgroundColor: accent, borderColor: accent }]}>
        <Pressable onPress={onLess} style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.65 }]} accessibilityRole="button" accessibilityLabel={`One less ${name}`} hitSlop={6}>
          <Minus size={16} color={accentForeground(accent)} strokeWidth={2.5} />
        </Pressable>
        <MotionPulse value={qty}>
          <Text style={[styles.stepQty, {color: accentForeground(accent)}]} accessibilityLiveRegion="polite">
            {qty}
          </Text>
        </MotionPulse>
        <Pressable onPress={onAdd} style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.65 }]} accessibilityRole="button" accessibilityLabel={`One more ${name}`} hitSlop={6}>
          <Plus size={16} color={accentForeground(accent)} strokeWidth={2.5} />
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable onPress={onAdd} style={({ pressed }) => [styles.add, { borderColor: colors.controlLine }, pressed && { opacity: 0.73 }]} accessibilityRole="button" accessibilityLabel={`${label} ${name}`}>
      <Text style={[styles.addTxt, { color: colors.ink }]}>{label.toUpperCase()}</Text>
      <Plus size={14} color={colors.ink} strokeWidth={2.75} />
    </Pressable>
  );
}

/** One dish, printed-menu style: name …… price, a line of description, photo on the right. */
export function MenuRow({
  item,
  all,
  qty,
  lang,
  currency,
  accent,
  bestseller,
  canOrder,
  options,
  onOpen,
  onAdd,
  onLess,
}: {
  item: MenuItem;
  all: MenuItem[];
  qty: number;
  lang: MenuLang;
  currency: string;
  accent: string;
  bestseller: boolean;
  canOrder: boolean;
  options: boolean;
  onOpen: () => void;
  onAdd: () => void;
  onLess: () => void;
}) {
  const soldOut = item.available === false;
  const name = itemName(item, lang);
  const desc = itemDescription(item, lang);
  const combo = comboLine(item, all, lang, currency);
  const badge = bestseller ? `★ ${t(lang, "bestseller")}` : item.tags.includes("popular") ? t(lang, "popular") : "";
  return (
    <View style={styles.row}>
      <Pressable
        style={styles.rowText}
        onPress={soldOut ? undefined : onOpen}
        disabled={soldOut}
        accessibilityRole={soldOut ? undefined : "button"}
        accessibilityLabel={`${name}, ${money(item.price, currency)}${soldOut ? `, ${t(lang, "soldOut")}` : ""}`}
      >
        <View style={styles.nameLine}>
          <View style={styles.dot}>
            <VegDot kind={vegKind(item)} size={12} />
          </View>
          <Text style={styles.name}>{name}</Text>
          <View style={styles.leader} />
          <Text style={styles.price}>{money(item.price, currency)}</Text>
        </View>
        {desc ? (
          <Text style={styles.desc} numberOfLines={2}>
            {desc}
          </Text>
        ) : null}
        {combo ? <Text style={styles.combo}>{combo}</Text> : null}
        <View style={styles.metaLine}>
          {soldOut ? <Text style={styles.soldOut}>{t(lang, "soldOutToday")}</Text> : null}
          {!soldOut && badge ? <Text style={[styles.badge, { color: colors.goldText }]}>{badge}</Text> : null}
          {!soldOut && options ? <Text style={styles.meta}>{t(lang, "options")}</Text> : null}
        </View>
      </Pressable>
      <View style={styles.side}>
        {item.image ? <Image source={{ uri: item.image }} style={styles.thumb} accessibilityIgnoresInvertColors /> : null}
        {canOrder && !soldOut ? (
          <View style={item.image ? styles.addOnThumb : undefined}>
            <AddControl qty={qty} accent={accent} label={t(lang, "add")} name={name} onAdd={onAdd} onLess={onLess} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A small printer's ornament between headings and text. */
function Ornament({ color }: { color: string }) {
  return (
    <View style={styles.ornament} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.ornLine, { backgroundColor: color }]} />
      <Text style={[styles.ornStar, { color }]}>✦</Text>
      <View style={[styles.ornLine, { backgroundColor: color }]} />
    </View>
  );
}

export function RealMenu({
  pages,
  page,
  onPage,
  width,
  cafe,
  table,
  lang,
  accent,
  all,
  qtyFor,
  canOrder,
  hasOptions,
  onOpen,
  onAdd,
  onLess,
}: {
  pages: MenuPage[];
  page: number;
  onPage: (i: number) => void;
  width: number;
  cafe: { name: string; currency?: string; tagline?: string; address?: string; hours?: string; logoUrl?: string; bestsellers?: string[]; fssai?: string };
  table: string;
  lang: MenuLang;
  accent: string;
  all: MenuItem[];
  qtyFor: (id: string) => number;
  canOrder: boolean;
  hasOptions: (i: MenuItem) => boolean;
  onOpen: (i: MenuItem) => void;
  onAdd: (i: MenuItem) => void;
  onLess: (i: MenuItem) => void;
}) {
  const ref = useRef<ScrollView>(null);
  // Each page gets the exact height of the space it sits in, so the page itself
  // scrolls up and down while the row of pages swipes left and right.
  const [stageH, setStageH] = useState(0);
  const onStage = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    if (h > 0) setStageH((old) => (old === h ? old : h));
  }, []);
  const n = pages.length;
  const cur = cafe.currency || "USD";
  const lastSent = useRef(page);

  // Move the pager when the page changes from outside (tabs, buttons).
  useEffect(() => {
    if (width > 0) ref.current?.scrollTo({ x: page * width, animated: Math.abs(page - lastSent.current) <= 2 });
    lastSent.current = page;
  }, [page, width]);

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const i = Math.max(0, Math.min(n - 1, Math.round(e.nativeEvent.contentOffset.x / width)));
    if (i !== lastSent.current) {
      lastSent.current = i;
      onPage(i);
    }
  };

  // Arrow keys turn pages on a computer.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowRight") onPage(Math.min(n - 1, page + 1));
      else if (e.key === "ArrowLeft") onPage(Math.max(0, page - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, n, onPage]);

  const favourites = useMemo(() => {
    const best = new Set(cafe.bestsellers || []);
    const pick = all.filter((i) => i.available !== false && (best.has(i.id) || i.tags.includes("popular")));
    pick.sort((a, b) => Number(best.has(b.id)) - Number(best.has(a.id)));
    return pick.slice(0, 4);
  }, [all, cafe.bestsellers]);

  const row = (item: MenuItem) => (
    <MenuRow
      key={item.id}
      item={item}
      all={all}
      qty={qtyFor(item.id)}
      lang={lang}
      currency={cur}
      accent={accent}
      bestseller={(cafe.bestsellers || []).includes(item.id)}
      canOrder={canOrder}
      options={hasOptions(item)}
      onOpen={() => onOpen(item)}
      onAdd={() => onAdd(item)}
      onLess={() => onLess(item)}
    />
  );

  const turn = (idx: number) => {
    const prev = idx > 0 ? pages[idx - 1] : null;
    const next = idx < n - 1 ? pages[idx + 1] : null;
    return (
      <View style={styles.turn}>
        {prev ? (
          <Pressable onPress={() => onPage(idx - 1)} style={styles.turnBtn} accessibilityRole="button" accessibilityLabel={`${t(lang, "page")} ${idx}: ${prev.title}`}>
            <ChevronLeft size={18} color={MENU.soft} strokeWidth={2} />
            <Text style={styles.turnTxt} numberOfLines={1}>
              {prev.title}
            </Text>
          </Pressable>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <Text style={styles.folio}>{idx + 1}</Text>
        {next ? (
          <Pressable
            onPress={() => onPage(idx + 1)}
            style={[styles.turnBtn, { justifyContent: "flex-end" }]}
            accessibilityRole="button"
            accessibilityLabel={`${t(lang, "page")} ${idx + 2}: ${next.title}`}
          >
            <Text style={[styles.turnTxt, { textAlign: "right" }]} numberOfLines={1}>
              {next.title}
            </Text>
            <ChevronRight size={18} color={MENU.soft} strokeWidth={2} />
          </Pressable>
        ) : (
          <View style={{ flex: 1 }} />
        )}
      </View>
    );
  };

  const renderPage = (p: MenuPage, idx: number) => {
    if (p.kind === "cover") {
      const sections = pages.filter((x): x is Extract<MenuPage, { kind: "section" }> => x.kind === "section");
      return (
        <ScrollView contentContainerStyle={styles.pageBody} showsVerticalScrollIndicator={false}>
          {cafe.logoUrl ? (
            <Image source={{ uri: cafe.logoUrl }} style={styles.coverLogo} accessibilityLabel={`${cafe.name} logo`} />
          ) : (
            <View style={[styles.coverMark, { borderColor: accent }]}>
              <Text style={[styles.coverLetter, { color: colors.goldText }]}>{(cafe.name[0] || "C").toUpperCase()}</Text>
            </View>
          )}
          <Text style={styles.coverName}>{cafe.name}</Text>
          {cafe.tagline ? <Text style={styles.coverTag}>{cafe.tagline}</Text> : null}
          <Ornament color={accent} />
          {cafe.hours ? <Text style={styles.coverInfo}>{cafe.hours}</Text> : null}
          {cafe.address ? <Text style={styles.coverInfo}>{cafe.address}</Text> : null}
          <View style={[styles.tablePill, { borderColor: accent }]}>
            <Text style={[styles.tablePillTxt, { color: colors.goldText }]}>{tableLabel(table)}</Text>
          </View>

          <View style={{ marginTop: 18 }}>
            <CallButtons table={table} compact />
          </View>

          {favourites.length ? (
            <>
              <Text style={styles.coverHead}>{t(lang, "favourites")}</Text>
              <View style={styles.favGrid}>
                {favourites.map((item) => {
                  const q = qtyFor(item.id);
                  const name = itemName(item, lang);
                  return (
                    <Pressable key={item.id} onPress={() => onOpen(item)} style={styles.fav} accessibilityRole="button" accessibilityLabel={`${name}, ${money(item.price, cur)}`}>
                      {item.image ? (
                        <Image source={{ uri: item.image }} style={styles.favImg} />
                      ) : (
                        <View style={[styles.favImg, { backgroundColor: "#F3EDE2", alignItems: "center", justifyContent: "center" }]}>
                          <Text style={[styles.coverLetter, { fontSize: 28, color: colors.goldText }]}>{name[0]}</Text>
                        </View>
                      )}
                      <Text style={styles.favName} numberOfLines={2}>
                        {name}
                      </Text>
                      <View style={styles.favFoot}>
                        <Text style={styles.favPrice}>{money(item.price, cur)}</Text>
                        {canOrder ? <AddControl qty={q} accent={accent} label={t(lang, "add")} name={name} onAdd={() => onAdd(item)} onLess={() => onLess(item)} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          <Text style={styles.coverHead}>{t(lang, "contents")}</Text>
          {sections.map((s) => {
            const at = pages.indexOf(s);
            return (
              <Pressable key={s.key} onPress={() => onPage(at)} style={styles.contentsRow} accessibilityRole="link" accessibilityLabel={`${s.title}, ${t(lang, "page")} ${at + 1}`}>
                <Text style={styles.contentsName}>{s.title}</Text>
                <View style={styles.leader} />
                <Text style={styles.contentsNum}>{at + 1}</Text>
              </Pressable>
            );
          })}

          {sections.length ? (
            <Pressable onPress={() => onPage(1)} style={[styles.openBtn, { backgroundColor: MENU.ink }]} accessibilityRole="button">
              <Text style={styles.openTxt}>{t(lang, "openMenu")}</Text>
              <ChevronRight size={18} color={colors.white} strokeWidth={2.25} />
            </Pressable>
          ) : null}
          <Text style={styles.hint}>{t(lang, "swipeHint")}</Text>
          {cafe.fssai ? (
            <Text style={styles.hint}>
              {t(lang, "fssai")}: {cafe.fssai}
            </Text>
          ) : null}
        </ScrollView>
      );
    }

    return (
      <ScrollView contentContainerStyle={styles.pageBody} showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>
          {t(lang, "page")} {idx + 1}
        </Text>
        <Text style={styles.sectionTitle}>{p.title}</Text>
        <Text style={styles.sectionSub}>
          {p.items.length} {t(lang, "dishes")}
        </Text>
        <Ornament color={accent} />
        <View style={{ marginTop: 4 }}>{p.items.map(row)}</View>
        <View style={{ flexGrow: 1 }} />
        {turn(idx)}
      </ScrollView>
    );
  };

  const webSnap =
    Platform.OS === "web" ? ({ scrollSnapType: "x mandatory", overscrollBehaviorX: "contain", scrollbarWidth: "none" } as any) : undefined;
  const webPage = Platform.OS === "web" ? ({ scrollSnapAlign: "start", scrollSnapStop: "always" } as any) : undefined;

  if (!width) return <View style={{ flex: 1 }} onLayout={onStage} />;
  return (
    <View style={{ flex: 1 }} onLayout={onStage}>
    <ScrollView
      ref={ref}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      onMomentumScrollEnd={settle}
      onScroll={Platform.OS === "web" ? settle : undefined}
      scrollEventThrottle={100}
      style={[{ flex: 1 }, webSnap]}
      contentContainerStyle={stageH ? { height: stageH } : undefined}
      contentOffset={{ x: page * width, y: 0 }}
    >
      {pages.map((p, i) => (
        <View
          key={p.key}
          style={[{ width, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 6 }, stageH ? { height: stageH } : null, webPage]}
        >
          <View style={styles.paper}>
            <View style={[styles.frame, { borderColor: MENU.edge }]} pointerEvents="none" />
            {Math.abs(i - page) <= 1 ? renderPage(p, i) : null}
          </View>
        </View>
      ))}
    </ScrollView>
    </View>
  );
}

/** Measures its width so the pager pages are exactly one screen wide. */
export function useMeasuredWidth(initial: number) {
  const [w, setW] = useState(initial);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const next = Math.round(e.nativeEvent.layout.width);
    if (next > 0) setW((old) => (old === next ? old : next));
  }, []);
  return [w, onLayout] as const;
}

const styles = StyleSheet.create({
  paper: {
    flex: 1,
    backgroundColor: MENU.paper,
    borderRadius: 4,
    overflow: "hidden",
    shadowColor: "#3B2F1E",
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  frame: { position: "absolute", top: 8, left: 8, right: 8, bottom: 8, borderWidth: 1, borderRadius: 2 },
  pageBody: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 26, paddingBottom: 18 },

  coverMark: { alignSelf: "center", width: 72, height: 72, borderRadius: 36, borderWidth: 1.5, alignItems: "center", justifyContent: "center", marginTop: 6 },
  coverLogo: { alignSelf: "center", width: 76, height: 76, borderRadius: 38, marginTop: 6 },
  coverLetter: { fontFamily: MENU.serif, fontSize: 34, fontWeight: "600" },
  coverName: { fontFamily: MENU.serif, fontSize: 32, lineHeight: 38, fontWeight: "600", textAlign: "center", color: MENU.ink, marginTop: 14 },
  coverTag: { fontFamily: MENU.serif, fontStyle: "italic", fontSize: 16, lineHeight: 22, textAlign: "center", color: MENU.soft, marginTop: 6 },
  coverInfo: { fontSize: 13, lineHeight: 19, textAlign: "center", color: MENU.soft },
  tablePill: { alignSelf: "center", marginTop: 12, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 5 },
  tablePillTxt: { fontSize: 13, fontWeight: "700", letterSpacing: 0.5 },
  coverHead: { fontFamily: MENU.serif, fontSize: 20, fontWeight: "600", color: MENU.ink, textAlign: "center", marginTop: 28, marginBottom: 12 },
  favGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  fav: { flexBasis: "46%", flexGrow: 1, backgroundColor: colors.white, borderRadius: 10, borderWidth: 1, borderColor: MENU.edge, overflow: "hidden" },
  favImg: { width: "100%", aspectRatio: 4 / 3 },
  favName: { fontFamily: MENU.serif, fontSize: 15, fontWeight: "600", color: MENU.ink, paddingHorizontal: 10, paddingTop: 8, minHeight: 46 },
  favFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, paddingBottom: 10, paddingTop: 4, gap: 6 },
  favPrice: { fontSize: 14, fontWeight: "700", color: MENU.ink },
  contentsRow: { flexDirection: "row", alignItems: "flex-end", minHeight: 44, paddingVertical: 8, gap: 8 },
  contentsName: { fontFamily: MENU.serif, fontSize: 17, color: MENU.ink },
  contentsNum: { fontFamily: MENU.serif, fontSize: 16, color: MENU.ink },
  openBtn: { marginTop: 22, minHeight: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  openTxt: { color: colors.white, fontSize: 16, fontWeight: "700" },
  hint: { fontSize: 12.5, color: MENU.soft, textAlign: "center", marginTop: 10 },

  kicker: { fontSize: 11, letterSpacing: 2.4, fontWeight: "700", color: MENU.soft, textAlign: "center", textTransform: "uppercase" },
  sectionTitle: { fontFamily: MENU.serif, fontSize: 30, lineHeight: 36, fontWeight: "600", color: MENU.ink, textAlign: "center", marginTop: 6 },
  sectionSub: { fontFamily: MENU.serif, fontStyle: "italic", fontSize: 14, color: MENU.soft, textAlign: "center", marginTop: 2 },
  ornament: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginVertical: 14 },
  ornLine: { height: 1, width: 44, opacity: 0.6 },
  ornStar: { fontSize: 12 },

  row: { flexDirection: "row", gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: MENU.leader, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 6 },
  rowText: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  dot: { paddingBottom: 4 },
  name: { fontFamily: MENU.serif, fontSize: 17, lineHeight: 22, fontWeight: "600", color: MENU.ink, flexShrink: 1 },
  leader: { flex: 1, minWidth: 14, borderBottomWidth: 1.5, borderStyle: "dotted", borderColor: MENU.leader, marginBottom: 6 },
  price: { fontFamily: MENU.serif, fontSize: 16, fontWeight: "600", color: MENU.ink },
  desc: { fontFamily: MENU.serif, fontStyle: "italic", fontSize: 14, lineHeight: 20, color: MENU.soft, marginTop: 4 },
  combo: { fontSize: 12.5, fontWeight: "700", color: colors.ready, marginTop: 4 },
  metaLine: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 6 },
  badge: { fontSize: 12, fontWeight: "700" },
  meta: { fontSize: 12, color: MENU.soft },
  soldOut: { fontSize: 12, fontWeight: "700", color: colors.danger },
  side: { width: 108, alignItems: "center" },
  thumb: { width: 92, height: 80, borderRadius: 10, backgroundColor: "#F3EDE2" },
  addOnThumb: { marginTop: -16 },

  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 44,
    minWidth: 76,
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1.5,
    backgroundColor: colors.white,
    justifyContent: "center",
    shadowColor: "#3B2F1E",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  addTxt: { fontSize: 13, fontWeight: "800", letterSpacing: 0.8 },
  stepper: { flexDirection: "row", alignItems: "center", minHeight: 44, minWidth: 84, borderRadius: 17, borderWidth: 1.5, justifyContent: "space-between" },
  stepBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  stepQty: { color: colors.white, fontSize: 15, fontWeight: "800", minWidth: 16, textAlign: "center" },

  turn: { flexDirection: "row", alignItems: "center", marginTop: 22, gap: 8 },
  turnBtn: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  turnTxt: { flexShrink: 1, fontFamily: MENU.serif, fontStyle: "italic", fontSize: 14, color: MENU.soft },
  folio: { fontFamily: MENU.serif, fontSize: 13, color: MENU.soft, minWidth: 24, textAlign: "center" },
});
