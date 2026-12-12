import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CallButtons, LangToggle, VegDot } from "@/components/GuestTools";
import { OptionsSheet, type EditLine } from "@/components/OptionsSheet";
import { categoryName, itemDescription, itemName, t, vegKind } from "@/lib/i18n";
import { Stepper } from "@/components/ui";
import { cartTotals, lineUnitPrice, money, optionBlurb, tableLabel, taxLabel, waitCopy } from "@/lib/format";
import { hapticLight } from "@/lib/haptics";
import { itemHasOptions } from "@/lib/modifiers";
import { comboLine } from "@/lib/combo";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { CartLine, MenuItem } from "@/lib/types";
import { ChevronLeft, ChevronRight, List, X } from "@/components/Icon";

/** Serif face for the printed-menu feel; falls back to the system font. */
const SERIF = fonts.serif;
const PAPER = colors.paper;
const MAX_PAGE_W = 560;
/** Height of one item row, used to decide how many items fit on a page. */
const ROW_H = 92;
/** Space taken by the top bar, page heading, page footer and bottom bar. */
const CHROME_H = 250;

type Page =
  | { kind: "cover"; key: string }
  | { kind: "items"; key: string; categoryId: string; title: string; items: MenuItem[]; part: number; parts: number }
  | { kind: "order"; key: string };

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * A full-screen menu that guests turn through page by page, like a printed
 * menu. Each category gets its own page (split over more pages when long),
 * items are added, changed or removed right on the page, and the last page is
 * the guest's order with Edit and Remove on every line.
 */
export function MenuBook({
  open,
  onClose,
  table,
  canOrder,
  closedLabel,
  onCheckout,
}: {
  open: boolean;
  onClose: () => void;
  table: string;
  canOrder: boolean;
  closedLabel: string;
  onCheckout: () => void;
}) {
  const { cafe, categories, items, cart, addToCart, setQty, removeLine, updateLine, lang } = useStore();
  const { width, height } = useWindowDimensions();
  const pageW = Math.min(width, MAX_PAGE_W);
  const perPage = Math.max(3, Math.floor((height - CHROME_H) / ROW_H));
  const cur = cafe.currency || "USD";
  const accent = cafe.accentColor || colors.gold;
  const totals = cartTotals(cart, items, cafe);

  const [page, setPage] = useState(0);
  const [sheet, setSheet] = useState<MenuItem | null>(null);
  const [editing, setEditing] = useState<{ line: CartLine; item: MenuItem } | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  const pages: Page[] = useMemo(() => {
    const out: Page[] = [{ kind: "cover", key: "cover" }];
    const cats = categories.slice().sort((a, b) => a.sort - b.sort);
    for (const c of cats) {
      // Items that can be ordered come first; sold-out ones stay visible at the end.
      const list = items
        .filter((i) => i.categoryId === c.id)
        .sort((a, b) => Number(a.available === false) - Number(b.available === false));
      if (!list.length) continue;
      const parts = chunk(list, perPage);
      parts.forEach((part, i) =>
        out.push({ kind: "items", key: `${c.id}:${i}`, categoryId: c.id, title: categoryName(c, lang), items: part, part: i + 1, parts: parts.length }),
      );
    }
    const loose = items.filter((i) => !cats.some((c) => c.id === i.categoryId));
    chunk(loose, perPage).forEach((part, i, all) =>
      out.push({ kind: "items", key: `more:${i}`, categoryId: "more", title: "More", items: part, part: i + 1, parts: all.length }),
    );
    out.push({ kind: "order", key: "order" });
    return out;
  }, [categories, items, perPage, lang]);

  const n = pages.length;
  const orderPage = n - 1;

  const goTo = useCallback(
    (i: number, animated = true) => {
      const idx = Math.max(0, Math.min(n - 1, i));
      setPage(idx);
      scrollRef.current?.scrollTo({ x: idx * pageW, animated });
    },
    [n, pageW],
  );

  // Open on the cover each time, and keep the page in view if the window resizes.
  useEffect(() => {
    if (open) {
      setPage(0);
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ x: 0, animated: false }));
    }
  }, [open]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ x: page * pageW, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageW]);
  useEffect(() => {
    if (page > n - 1) goTo(n - 1, false);
  }, [n, page, goTo]);

  // Arrow keys turn pages on a computer.
  useEffect(() => {
    if (!open || Platform.OS !== "web" || typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (sheet || editing) return;
      if (e.key === "ArrowRight") goTo(page + 1);
      else if (e.key === "ArrowLeft") goTo(page - 1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, page, goTo, onClose, sheet, editing]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / pageW);
    if (next !== page) setPage(Math.max(0, Math.min(n - 1, next)));
  };
  // Web scroll-snap doesn't fire momentum events, so track plain scrolls too.
  const onScroll = Platform.OS === "web" ? onScrollEnd : undefined;

  const qtyFor = (id: string) => cart.filter((l) => l.itemId === id).reduce((s, l) => s + l.qty, 0);
  const lastLine = (id: string) => [...cart].reverse().find((l) => l.itemId === id);

  const add = (item: MenuItem) => {
    if (item.available === false) return;
    if (itemHasOptions(item)) {
      setSheet(item);
      return;
    }
    void hapticLight();
    addToCart(item.id, {}, table);
  };
  const less = (item: MenuItem) => {
    const line = lastLine(item.id);
    if (line) setQty(line.lineId, line.qty - 1);
  };

  const firstPageOf = (categoryId: string) => pages.findIndex((p) => p.kind === "items" && p.categoryId === categoryId);
  const cur0 = pages[page];
  const footerTitle = cur0?.kind === "items" ? cur0.title : cur0?.kind === "order" ? "Your order" : "Contents";

  const webSnap =
    Platform.OS === "web" ? ({ scrollSnapType: "x mandatory", overflowX: "auto", WebkitOverflowScrolling: "touch" } as any) : undefined;
  const webPageSnap = Platform.OS === "web" ? ({ scrollSnapAlign: "start", scrollSnapStop: "always" } as any) : undefined;

  const renderItem = (item: MenuItem) => {
    const q = qtyFor(item.id);
    const soldOut = item.available === false;
    const opts = itemHasOptions(item);
    return (
      <View key={item.id} style={[styles.item, soldOut && { opacity: 0.45 }]}>
        <Pressable
          style={{ flex: 1 }}
          onPress={() => add(item)}
          disabled={soldOut}
          accessibilityRole="button"
          accessibilityLabel={`${itemName(item, lang)}, ${money(item.price, cur)}${soldOut ? `, ${t(lang, "soldOut")}` : ""}`}
        >
          <View style={styles.itemTop}>
            <VegDot kind={vegKind(item)} size={12} />
            <Text style={styles.itemName} numberOfLines={1}>
              {itemName(item, lang)}
            </Text>
            <View style={styles.leader} />
            <Text style={styles.itemPrice}>{money(item.price, cur)}</Text>
          </View>
          {comboLine(item, items, lang, cur) ? <Text style={styles.itemCombo}>{comboLine(item, items, lang, cur)}</Text> : null}
          {itemDescription(item, lang) ? (
            <Text style={styles.itemDesc} numberOfLines={2}>
              {itemDescription(item, lang)}
            </Text>
          ) : null}
          <Text style={styles.itemMeta}>
            {soldOut
              ? "Sold out today"
              : [
                  (cafe.bestsellers || []).includes(item.id) ? "★ Bestseller" : item.tags.includes("popular") ? "Popular" : "",
                  opts ? "Choose options" : "",
                  `${item.prepMinutes} min`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </Text>
        </Pressable>
        <View style={styles.itemAct}>
          {soldOut || !canOrder ? null : q > 0 ? (
            <Stepper qty={q} onDec={() => less(item)} onInc={() => add(item)} />
          ) : (
            <Pressable onPress={() => add(item)} style={styles.addBtn} accessibilityRole="button" accessibilityLabel={`${t(lang, "add")} ${itemName(item, lang)}`}>
              <Text style={styles.addTxt}>{t(lang, "add")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  };

  const renderPage = (p: Page, idx: number) => {
    if (p.kind === "cover") {
      const cats = pages.filter((x): x is Extract<Page, { kind: "items" }> => x.kind === "items" && x.part === 1);
      return (
        <ScrollView contentContainerStyle={styles.pageBody}>
          <View style={[styles.coverMark, { borderColor: accent }]}>
            <Text style={[styles.coverLetter, { color: accent }]}>{(cafe.name[0] || "C").toUpperCase()}</Text>
          </View>
          <Text style={styles.coverName}>{cafe.name}</Text>
          {cafe.tagline ? <Text style={styles.coverTag}>{cafe.tagline}</Text> : null}
          <Text style={styles.coverInfo}>{[cafe.address, cafe.hours].filter(Boolean).join(" · ")}</Text>
          <Text style={styles.coverTable}>{tableLabel(table)}</Text>
          <View style={{ alignItems: "center", marginTop: 12 }}>
            <LangToggle />
          </View>

          <Text style={styles.contentsHead}>Contents</Text>
          {cats.map((c) => {
            const at = firstPageOf(c.categoryId);
            return (
              <Pressable key={c.key} onPress={() => goTo(at)} style={styles.contentsRow} accessibilityRole="link" accessibilityLabel={`${c.title}, page ${at}`}>
                <Text style={styles.contentsName}>{c.title}</Text>
                <View style={styles.leader} />
                <Text style={styles.contentsNum}>{at}</Text>
              </Pressable>
            );
          })}
          <Pressable onPress={() => goTo(orderPage)} style={styles.contentsRow} accessibilityRole="link">
            <Text style={styles.contentsName}>Your order</Text>
            <View style={styles.leader} />
            <Text style={styles.contentsNum}>{orderPage}</Text>
          </Pressable>

          <Pressable onPress={() => goTo(1)} style={[styles.openBtn, { backgroundColor: colors.ink }]} accessibilityRole="button">
            <Text style={styles.openTxt}>Open the menu  ›</Text>
          </Pressable>
          <Text style={styles.hint}>Swipe or use the arrows to turn pages.</Text>
          {cafe.fssai ? <Text style={styles.hint}>{t(lang, "fssai")}: {cafe.fssai}</Text> : null}
        </ScrollView>
      );
    }

    if (p.kind === "items") {
      return (
        <View style={styles.pageBody}>
          <Text style={styles.catTitle}>{p.title}</Text>
          {p.parts > 1 ? <Text style={styles.catPart}>Page {p.part} of {p.parts}</Text> : null}
          <View style={[styles.rule, { backgroundColor: accent }]} />
          {p.items.map(renderItem)}
          <View style={{ flex: 1 }} />
          <Text style={styles.folio}>{idx}</Text>
        </View>
      );
    }

    // Your order
    return (
      <ScrollView contentContainerStyle={styles.pageBody}>
        <Text style={styles.catTitle}>Your order</Text>
        <Text style={styles.catPart}>{tableLabel(table)}</Text>
        <View style={[styles.rule, { backgroundColor: accent }]} />
        <CallButtons table={table} compact />
        <View style={{ height: 12 }} />
        {!cart.length ? (
          <View style={{ paddingVertical: 28 }}>
            <Text style={styles.emptyTitle}>Nothing added yet</Text>
            <Text style={styles.emptyBody}>Turn back through the menu and tap Add on anything you like.</Text>
            <Pressable onPress={() => goTo(1)} style={[styles.openBtn, { backgroundColor: colors.ink }]} accessibilityRole="button">
              <Text style={styles.openTxt}>‹  Back to the menu</Text>
            </Pressable>
          </View>
        ) : null}
        {cart.map((line) => {
          const item = items.find((i) => i.id === line.itemId);
          if (!item) return null;
          const opts = { milk: line.milk, extraShot: line.extraShot, selections: line.selections };
          const unit = lineUnitPrice(item, opts, undefined, cafe);
          const blurb = optionBlurb({ ...opts, item }, undefined, cafe);
          return (
            <View key={line.lineId} style={styles.orderLine}>
              <View style={styles.itemTop}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {itemName(item, lang)}
                </Text>
                <View style={styles.leader} />
                <Text style={styles.itemPrice}>{money(unit * line.qty, cur)}</Text>
              </View>
              {blurb ? <Text style={styles.itemDesc}>{blurb}</Text> : null}
              <View style={styles.orderActs}>
                <Stepper qty={line.qty} onDec={() => setQty(line.lineId, line.qty - 1)} onInc={() => setQty(line.lineId, line.qty + 1)} />
                <Text style={styles.each}>{money(unit, cur)} each</Text>
                <View style={{ flex: 1 }} />
                {itemHasOptions(item) ? (
                  <Pressable onPress={() => setEditing({ line, item })} style={styles.textBtn} accessibilityRole="button" accessibilityLabel={`Edit ${item.name}`}>
                    <Text style={styles.textBtnTxt}>Edit</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => removeLine(line.lineId)} style={styles.textBtn} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}>
                  <Text style={[styles.textBtnTxt, { color: colors.danger }]}>Remove</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
        {cart.length ? (
          <View style={styles.sum}>
            <View style={styles.sumRow}>
              <Text style={styles.sumLbl}>Subtotal</Text>
              <Text style={styles.sumVal}>{money(totals.subtotal, cur)}</Text>
            </View>
            {totals.tax > 0 ? (
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>{taxLabel(totals.taxName, totals.taxRate)}</Text>
                <Text style={styles.sumVal}>{money(totals.tax, cur)}</Text>
              </View>
            ) : null}
            <View style={styles.sumRow}>
              <Text style={styles.total}>Total</Text>
              <Text style={styles.total}>{money(totals.total, cur)}</Text>
            </View>
            <Text style={styles.each}>Ready in about {waitCopy(totals.wait)}</Text>
            <Pressable
              onPress={() => {
                if (!canOrder) return;
                void hapticLight();
                onCheckout();
              }}
              disabled={!canOrder}
              style={[styles.placeBtn, { backgroundColor: accent }, !canOrder && { opacity: 0.5 }]}
              accessibilityRole="button"
              accessibilityLabel={canOrder ? "Continue to place order" : closedLabel}
            >
              <Text style={styles.placeTxt}>{canOrder ? `Place order · ${money(totals.total, cur)}` : closedLabel}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    );
  };

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={[styles.top, { width: pageW }]}>
          <Pressable onPress={onClose} style={styles.topBtn} accessibilityRole="button" accessibilityLabel="Close menu book">
            <X size={22} color={colors.ink} strokeWidth={2} />
          </Pressable>
          <Text style={styles.topTitle} numberOfLines={1}>
            {cafe.name}
          </Text>
          <Pressable onPress={() => goTo(0)} style={styles.topBtn} accessibilityRole="button" accessibilityLabel="Contents">
            <List size={22} color={colors.ink} strokeWidth={2} />
          </Pressable>
        </View>

        <View style={{ flex: 1, width: pageW, alignSelf: "center" }}>
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onScrollEnd}
            onScroll={onScroll}
            scrollEventThrottle={64}
            style={[{ flex: 1 }, webSnap]}
          >
            {pages.map((p, i) => (
              <View key={p.key} style={[{ width: pageW, padding: 10 }, webPageSnap]}>
                <View style={styles.paper}>{Math.abs(i - page) <= 2 ? renderPage(p, i) : null}</View>
              </View>
            ))}
          </ScrollView>
        </View>

        <View style={[styles.bottom, { width: pageW }]}>
          <Pressable
            onPress={() => goTo(page - 1)}
            disabled={page === 0}
            style={[styles.arrow, page === 0 && { opacity: 0.3 }]}
            accessibilityRole="button"
            accessibilityLabel="Previous page"
          >
            <ChevronLeft size={24} color={colors.ink} strokeWidth={2} />
          </Pressable>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={styles.pageName} numberOfLines={1}>
              {footerTitle}
            </Text>
            <Text style={styles.pageNum}>
              {page + 1} / {n}
            </Text>
          </View>
          {totals.count > 0 && page !== orderPage ? (
            <Pressable onPress={() => goTo(orderPage)} style={[styles.orderBtn, { backgroundColor: accent }]} accessibilityRole="button" accessibilityLabel={`Your order, ${totals.count} items`}>
              <Text style={styles.orderBtnTxt}>
                Order {totals.count} · {money(totals.total, cur)}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => goTo(page + 1)}
            disabled={page === n - 1}
            style={[styles.arrow, page === n - 1 && { opacity: 0.3 }]}
            accessibilityRole="button"
            accessibilityLabel="Next page"
          >
            <ChevronRight size={24} color={colors.ink} strokeWidth={2} />
          </Pressable>
        </View>

        <OptionsSheet
          item={sheet}
          accent={accent}
          onClose={() => setSheet(null)}
          onAdd={(opts, qty) => {
            const id = sheet?.id;
            if (!id) return;
            for (let i = 0; i < qty; i++) addToCart(id, opts, table);
            setSheet(null);
          }}
        />
        <OptionsSheet
          item={editing?.item || null}
          accent={accent}
          edit={editing ? ({ ...editing.line } as EditLine) : undefined}
          onClose={() => setEditing(null)}
          onAdd={(opts, qty) => {
            if (editing) updateLine(editing.line.lineId, opts, qty);
            setEditing(null);
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  itemCombo: { marginTop: 2, fontSize: 12.5, fontWeight: "700", color: colors.ready },
  safe: { flex: 1, backgroundColor: colors.wash, alignItems: "center" },
  top: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingTop: 6, gap: 8 },
  topBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  topBtnTxt: { fontSize: 20, fontWeight: "700", color: colors.ink },
  topTitle: { flex: 1, textAlign: "center", fontFamily: SERIF, fontSize: 16, fontWeight: "700", color: colors.ink },
  paper: {
    flex: 1,
    backgroundColor: PAPER,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
    shadowColor: "#1D1D1B",
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
    overflow: "hidden",
  },
  pageBody: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 16 },
  coverMark: {
    alignSelf: "center",
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  coverLetter: { fontFamily: SERIF, fontSize: 38, fontWeight: "700" },
  coverName: { fontFamily: SERIF, fontSize: 30, fontWeight: "700", textAlign: "center", color: colors.ink, marginTop: 14 },
  coverTag: { fontFamily: SERIF, fontStyle: "italic", fontSize: 16, textAlign: "center", color: colors.muted, marginTop: 6 },
  coverInfo: { fontSize: 13, textAlign: "center", color: colors.muted, marginTop: 10 },
  coverTable: { fontSize: 13, fontWeight: "700", textAlign: "center", color: colors.ink, marginTop: 6 },
  contentsHead: { fontFamily: SERIF, fontSize: 20, fontWeight: "700", color: colors.ink, marginTop: 28, marginBottom: 6 },
  contentsRow: { flexDirection: "row", alignItems: "flex-end", minHeight: 44, paddingVertical: 8, gap: 6 },
  contentsName: { fontFamily: SERIF, fontSize: 17, color: colors.ink },
  contentsNum: { fontSize: 15, fontWeight: "700", color: colors.ink },
  leader: { flex: 1, borderBottomWidth: 1, borderStyle: "dotted", borderColor: "#B8B4A8", marginBottom: 5, minWidth: 12 },
  openBtn: { marginTop: 24, minHeight: 48, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  openTxt: { color: colors.white, fontSize: 16, fontWeight: "700" },
  hint: { fontSize: 13, color: colors.muted, textAlign: "center", marginTop: 10 },
  catTitle: { fontFamily: SERIF, fontSize: 28, fontWeight: "700", color: colors.ink, textAlign: "center" },
  catPart: { fontSize: 13, color: colors.muted, textAlign: "center", marginTop: 4 },
  rule: { height: 2, width: 56, alignSelf: "center", marginTop: 12, marginBottom: 10 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: ROW_H - 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.line },
  itemTop: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  itemName: { fontFamily: SERIF, fontSize: 17, fontWeight: "700", color: colors.ink, flexShrink: 1 },
  itemPrice: { fontSize: 16, fontWeight: "700", color: colors.ink },
  itemDesc: { fontFamily: SERIF, fontStyle: "italic", fontSize: 14, lineHeight: 19, color: "#55554E", marginTop: 3 },
  itemMeta: { fontSize: 12, color: colors.muted, marginTop: 4 },
  itemAct: { minWidth: 96, alignItems: "flex-end" },
  addBtn: { minHeight: 40, minWidth: 72, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1.5, borderColor: colors.ink, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  addTxt: { fontSize: 15, fontWeight: "700", color: colors.ink },
  folio: { fontFamily: SERIF, fontSize: 13, color: colors.muted, textAlign: "center", marginTop: 8 },
  orderLine: { paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line },
  orderActs: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" },
  each: { fontSize: 13, color: colors.muted },
  textBtn: { minHeight: 40, paddingHorizontal: 8, justifyContent: "center" },
  textBtnTxt: { fontSize: 15, fontWeight: "700", color: colors.ink, textDecorationLine: "underline" },
  emptyTitle: { fontFamily: SERIF, fontSize: 20, fontWeight: "700", color: colors.ink, textAlign: "center" },
  emptyBody: { fontSize: 15, color: colors.muted, textAlign: "center", marginTop: 8 },
  sum: { marginTop: 14, gap: 8 },
  sumRow: { flexDirection: "row", justifyContent: "space-between" },
  sumLbl: { fontSize: 15, color: colors.muted },
  sumVal: { fontSize: 15, color: colors.ink, fontWeight: "600" },
  total: { fontFamily: SERIF, fontSize: 20, fontWeight: "700", color: colors.ink },
  placeBtn: { marginTop: 10, minHeight: 52, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  placeTxt: { fontSize: 17, fontWeight: "800", color: colors.ink },
  bottom: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingBottom: 8, gap: 8 },
  arrow: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.ink, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  arrowTxt: { fontSize: 26, fontWeight: "700", color: colors.ink, marginTop: -3 },
  pageName: { fontFamily: SERIF, fontSize: 15, fontWeight: "700", color: colors.ink },
  pageNum: { fontSize: 12, color: colors.muted, marginTop: 2 },
  orderBtn: { minHeight: 44, paddingHorizontal: 12, borderRadius: 22, justifyContent: "center" },
  orderBtnTxt: { fontSize: 14, fontWeight: "800", color: colors.ink },
});
