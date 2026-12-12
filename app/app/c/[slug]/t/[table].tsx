import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CartBar } from "@/components/CartBar";
import { CartDrawer } from "@/components/CartDrawer";
import { CallButtons, LangToggle } from "@/components/GuestTools";
import { ItemCard } from "@/components/ItemCard";
import { LastCallBanner, lastCallExpired } from "@/components/LastCallBanner";
import { MenuBook } from "@/components/MenuBook";
import { OptionsSheet } from "@/components/OptionsSheet";
import { Banner, Chip, Empty, Loading } from "@/components/ui";
import { cartTotals, clockLabel, happyHourOn, padTable, tableLabel } from "@/lib/format";
import { trackPageview } from "@/lib/google";
import { categoryName, matchesSearch, t, vegKind } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { hapticLight } from "@/lib/haptics";
import { colors } from "@/lib/theme";
import type { DietaryFilter, MenuItem } from "@/lib/types";
import { itemHasOptions } from "@/lib/modifiers";
import { comboLine } from "@/lib/combo";

function dietOk(item: MenuItem, filter: DietaryFilter) {
  if (filter === "all") return true;
  if (filter === "veg") return vegKind(item) === "veg";
  if (filter === "nonveg") return vegKind(item) === "nonveg";
  return item.tags.includes(filter as any);
}

export default function CafeTableMenu() {
  const params = useLocalSearchParams<{ slug?: string; table?: string }>();
  const slug = String(params.slug || "velvet-bean");
  const table = padTable(String(params.table || "01"));
  const store = useStore();
  const { cafe, cafeSlug, categories, items, cart, ready, apiOnline, addToCart, setQty, loadCafe, refreshCafeIfChanged, lang } = store;
  const [loadingCafe, setLoadingCafe] = useState(true);
  const [cat, setCat] = useState("all");
  const [diet, setDiet] = useState<DietaryFilter>("all");
  const [sheet, setSheet] = useState<MenuItem | null>(null);
  const [bag, setBag] = useState(false);
  // The menu opens as a full-screen book when a guest arrives; closing it shows the list view.
  const [book, setBook] = useState(true);
  const [search, setSearch] = useState("");
  const listRef = useRef<ScrollView>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setLoadingCafe(true);
      void (async () => {
        await loadCafe(slug);
        if (alive) setLoadingCafe(false);
      })();
      return () => {
        alive = false;
      };
    }, [slug, loadCafe]),
  );

  // Check for menu changes once a minute while the page is on screen.
  // The check is a tiny request; the full menu downloads only when it changed.
  useEffect(() => {
    if (!apiOnline) return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshCafeIfChanged(slug);
    }, 60_000);
    return () => clearInterval(id);
  }, [slug, apiOnline, refreshCafeIfChanged]);

  useEffect(() => {
    trackPageview(`/c/${slug}/t/${table}`, `${cafe.name || "Menu"}`);
  }, [slug, table, cafe.name]);

  const accent = cafe.accentColor || colors.gold;
  const totals = cartTotals(cart, items, cafe);
  const letter = (cafe.name[0] || "C").toUpperCase();
  const cur = cafe.currency || "USD";
  const sortedCats = useMemo(() => categories.slice().sort((a, b) => a.sort - b.sort), [categories]);

  const visible = useMemo(() => {
    return items.filter((it) => {
      if (cat !== "all" && it.categoryId !== cat) return false;
      if (!dietOk(it, diet)) return false;
      return matchesSearch(it, search);
    });
  }, [items, cat, diet, search]);

  const qtyFor = (id: string) => cart.filter((l) => l.itemId === id).reduce((n, l) => n + l.qty, 0);
  const firstLine = (id: string) => cart.find((l) => l.itemId === id);

  const bump = (item: MenuItem, dir: 1 | -1) => {
    if (item.available === false) return;
    const line = firstLine(item.id);
    if (!line) {
      if (dir > 0) {
        if (itemHasOptions(item)) setSheet(item);
        else {
          void hapticLight();
          addToCart(item.id, {}, table);
        }
      }
      return;
    }
    setQty(line.lineId, line.qty + dir);
  };

  const orderingOn = cafe.orderingEnabled !== false;
  const callEnded = lastCallExpired(cafe);
  const canCheckout = orderingOn && !callEnded;

  if (!ready || loadingCafe || cafeSlug !== slug) return <Loading />;

  const n = Number(table);
  if (!n || n < 1 || n > cafe.tableCount) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontWeight: "800", fontSize: 18, textAlign: "center" }}>Table not on the floor</Text>
          <Text style={{ color: colors.muted, marginTop: 8, textAlign: "center" }}>
            This cafe has {cafe.tableCount} tables. Try table 4.
          </Text>
          <Pressable
            onPress={() => router.replace(`/c/${slug}/t/04` as any)}
            style={{ marginTop: 20, minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ fontWeight: "800", letterSpacing: 1, textDecorationLine: "underline" }}>OPEN TABLE 4</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        {cafe.logoUrl ? (
          <Image source={{ uri: cafe.logoUrl }} style={styles.logoImg} accessibilityLabel={`${cafe.name} logo`} />
        ) : (
          <View style={styles.logo}>
            <Text style={styles.logoTxt}>{letter}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.cafe}>{cafe.name.toUpperCase()}</Text>
          <Text style={styles.addr}>{(cafe.address || cafe.hours).toUpperCase()}</Text>
        </View>
        <View style={styles.tableChip}>
          <Text style={styles.tableChipTxt}>{lang === "hi" ? `${t(lang, "table")} ${Number(table)}` : tableLabel(table)}</Text>
        </View>
        <LangToggle />
        <Pressable onPress={() => setBook(true)} style={styles.bagBtn} accessibilityRole="button" accessibilityLabel={t(lang, "bookTitle")}>
          <Text style={styles.bagTxt}>{t(lang, "menu").toUpperCase()}</Text>
        </Pressable>
        <Pressable onPress={() => setBag(true)} style={styles.bagBtn} accessibilityRole="button" accessibilityLabel={`${t(lang, "bag")}, ${totals.count}`}>
          <Text style={styles.bagTxt}>{t(lang, "bag").toUpperCase()}</Text>
          {totals.count > 0 ? (
            <View style={[styles.bagBadge, { backgroundColor: accent }]}>
              <Text style={styles.bagBadgeTxt}>{totals.count}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      {(cafe.headerMessages || [])[0] ? (
        <Text style={styles.notice} numberOfLines={2}>{(cafe.headerMessages || [])[0]}</Text>
      ) : null}
      {cafe.happyHour && happyHourOn(cafe.happyHour) ? (
        <Text style={styles.happyLine}>
          {t(lang, "happyNow")} {cafe.happyHour.percent}% {t(lang, "happyOff")} {t(lang, "happyOn")}{" "}
          {cafe.happyHour.categoryId
            ? categoryName(categories.find((c) => c.id === cafe.happyHour?.categoryId), lang)
            : t(lang, "happyAll")}
          , {t(lang, "happyUntil")} {clockLabel(cafe.happyHour.to)}
        </Text>
      ) : null}
      {(cafe.stampsGoal || 0) > 0 ? (
        <Text style={styles.stampLine}>
          {t(lang, "stampsLead")} {cafe.stampsGoal} {t(lang, "stampsTail")}
        </Text>
      ) : null}

      <LastCallBanner
        enabled={cafe.lastCallEnabled}
        message={cafe.lastCallMessage}
        endsAt={cafe.lastCallEndsAt}
      />

      <View style={styles.sticky}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip
            label={t(lang, "all")}
            active={cat === "all"}
            onPress={() => {
              setCat("all");
              listRef.current?.scrollTo({ y: 0, animated: true });
            }}
          />
          {sortedCats.map((c) => (
            <Chip
              key={c.id}
              label={categoryName(c, lang)}
              active={cat === c.id}
              onPress={() => {
                setCat(c.id);
                listRef.current?.scrollTo({ y: 0, animated: true });
              }}
            />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {(["all", "veg", "nonveg", "vegan", "gf"] as DietaryFilter[]).map((d) => (
            <Chip
              key={d}
              label={d === "all" ? t(lang, "all") : d === "veg" ? t(lang, "veg") : d === "nonveg" ? t(lang, "nonVeg") : d === "vegan" ? t(lang, "vegan") : "GF"}
              active={diet === d}
              onPress={() => setDiet(d)}
            />
          ))}
        </ScrollView>
      </View>

      <ScrollView
        ref={listRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: totals.count ? 110 : 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {!orderingOn ? (
          <View style={styles.pauseBox}>
            <Text style={styles.pauseTxt}>{t(lang, "orderingPaused")}</Text>
          </View>
        ) : null}

        {!apiOnline ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
            <Banner kind="err">{t(lang, "stale")}</Banner>
          </View>
        ) : null}

        <CallButtons table={table} />

        <Pressable onPress={() => setBook(true)} style={styles.bookCard} accessibilityRole="button" accessibilityLabel={t(lang, "bookTitle")}>
          <Text style={styles.bookCardTitle}>{t(lang, "bookTitle")}</Text>
          <Text style={styles.bookCardBody}>{t(lang, "bookBody")}</Text>
        </Pressable>

        <View style={styles.searchWrap}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t(lang, "search")}
            accessibilityLabel={t(lang, "search")}
            placeholderTextColor={colors.faint}
            style={styles.search}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
        </View>

        {!visible.length ? (
          <Empty title={t(lang, "nothingHere")} body={t(lang, "nothingHereBody")} />
        ) : null}

        <View style={styles.list}>
          {visible.map((item) => {
            const catName = categoryName(categories.find((c) => c.id === item.categoryId), lang);
            const q = qtyFor(item.id);
            return (
              <View key={item.id} style={styles.row}>
                <ItemCard
                  item={item}
                  categoryName={catName}
                  qty={q}
                  currency={cur}
                  bestseller={(cafe.bestsellers || []).includes(item.id)}
                  lang={lang}
                  combo={comboLine(item, items, lang, cur)}
                  onOpen={() => {
                    if (item.available !== false) setSheet(item);
                  }}
                  onAdd={() => {
                    if (item.available === false) return;
                    if (itemHasOptions(item)) setSheet(item);
                    else {
                      void hapticLight();
                      addToCart(item.id, {}, table);
                    }
                  }}
                  onInc={() => bump(item, 1)}
                  onDec={() => bump(item, -1)}
                />
              </View>
            );
          })}
        </View>
      </ScrollView>

      <CartBar
        count={totals.count}
        total={totals.total}
        wait={totals.wait}
        cash={cafe.cashOnly}
        currency={cur}
        disabled={!canCheckout}
        disabledLabel={!orderingOn ? "Ordering paused" : "Last call ended"}
        onBag={() => setBag(true)}
        onCheckout={() => {
          if (!canCheckout) return;
          router.push({ pathname: "/checkout", params: { table, slug } } as any);
        }}
      />

      <OptionsSheet
        item={sheet}
        accent={accent}
        onClose={() => setSheet(null)}
        onAdd={(opts, qty) => {
          const id = sheet?.id;
          if (!id) return;
          void hapticLight();
          for (let i = 0; i < qty; i++) addToCart(id, opts, table);
          setSheet(null);
        }}
      />
      <CartDrawer open={bag} onClose={() => setBag(false)} table={table} />
      <MenuBook
        open={book}
        onClose={() => setBook(false)}
        table={table}
        canOrder={canCheckout}
        closedLabel={!orderingOn ? "Ordering paused" : "Last call ended"}
        onCheckout={() => {
          setBook(false);
          router.push({ pathname: "/checkout", params: { table, slug } } as any);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderColor: colors.ink,
  },
  logo: { width: 40, height: 40, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  logoTxt: { color: colors.white, fontWeight: "800", fontSize: 18 },
  happyLine: { paddingHorizontal: 16, paddingVertical: 6, fontSize: 13, fontWeight: "800", color: colors.dark, backgroundColor: colors.goldSoft },
  stampLine: { paddingHorizontal: 16, paddingVertical: 6, fontSize: 13, fontWeight: "700", color: colors.ready },
  notice: { paddingHorizontal: 16, paddingVertical: 8, fontSize: 13, fontWeight: "600", color: colors.muted, backgroundColor: colors.wash },
  logoImg: { width: 40, height: 40, borderRadius: 8 },
  cafe: { fontSize: 14, fontWeight: "800", letterSpacing: 0.6, color: colors.ink },
  addr: { fontSize: 10, fontWeight: "700", letterSpacing: 1, color: colors.muted, marginTop: 3 },
  tableChip: {
    borderWidth: 1,
    borderColor: colors.ink,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: colors.white,
    minHeight: 36,
    justifyContent: "center",
  },
  tableChipTxt: { fontSize: 10, fontWeight: "800", letterSpacing: 1, color: colors.ink },
  bagBtn: {
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  bagTxt: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4, color: colors.ink },
  bagBadge: { minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  bagBadgeTxt: { fontSize: 10, fontWeight: "800", color: colors.ink },
  sticky: {
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderColor: colors.ink,
    paddingTop: 10,
    zIndex: 2,
  },
  chips: { paddingHorizontal: 16, paddingBottom: 6, alignItems: "center" },
  list: { paddingHorizontal: 14, paddingTop: 4 },
  row: { marginBottom: 12 },
  bookCard: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  bookCardTitle: { fontSize: 16, fontWeight: "800", color: colors.ink },
  bookCardBody: { fontSize: 14, color: colors.muted, marginTop: 4, lineHeight: 20 },
  searchWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  search: {
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.white,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    minHeight: 44,
  },
  pauseBox: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.goldSoft,
  },
  pauseTxt: { fontWeight: "800", color: colors.ink, letterSpacing: 0.3 },
});
