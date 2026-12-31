import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CartDrawer } from "@/components/CartDrawer";
import { LangToggle, VegDot } from "@/components/GuestTools";
import { ChevronRight, Search as SearchIcon, ShoppingBag, X } from "@/components/Icon";
import { LastCallBanner, lastCallExpired } from "@/components/LastCallBanner";
import { OptionsSheet } from "@/components/OptionsSheet";
import { buildPages, MENU, MenuRow, RealMenu, useMeasuredWidth } from "@/components/RealMenu";
import { Empty, Loading } from "@/components/ui";
import { cartTotals, clockLabel, happyHourOn, money, padTable, tableLabel } from "@/lib/format";
import { trackPageview } from "@/lib/google";
import { categoryName, matchesSearch, t, vegKind } from "@/lib/i18n";
import { billHref, orderHref, useLatestTableOrder } from "@/lib/guestOrders";
import { useStore } from "@/lib/store";
import { hapticLight } from "@/lib/haptics";
import { accentForeground, colors } from "@/lib/theme";
import type { DietaryFilter, MenuItem } from "@/lib/types";
import { itemHasOptions } from "@/lib/modifiers";

function dietOk(item: MenuItem, filter: DietaryFilter) {
  if (filter === "all") return true;
  if (filter === "veg") return vegKind(item) === "veg";
  if (filter === "nonveg") return vegKind(item) === "nonveg";
  return item.tags.includes(filter as any);
}

export default function CafeTableMenu() {
  const params = useLocalSearchParams<{ slug?: string; table?: string }>();
  const slug = String(params.slug || "velvet-bean");
  const rawTable = String(params.table || "01");
  const table = padTable(rawTable);
  const store = useStore();
  const { cafe, cafeSlug, categories, items, cart, ready, apiOnline, addToCart, setQty, loadCafe, refreshCafeIfChanged, lang } = store;
  const lastOrder = useLatestTableOrder(slug, table);
  const [loadingCafe, setLoadingCafe] = useState(true);
  const [diet, setDiet] = useState<DietaryFilter>("all");
  const [sheet, setSheet] = useState<MenuItem | null>(null);
  const [bag, setBag] = useState(false);
  const [page, setPage] = useState(0);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const tabsRef = useRef<ScrollView>(null);
  const tabX = useRef<number[]>([]);
  const { width: winW } = useWindowDimensions();
  const [frameW, onFrame] = useMeasuredWidth(Math.min(winW, 640));

  // Keep the active tab in view as guests swipe through pages.
  useEffect(() => {
    const x = tabX.current[page];
    if (x !== undefined) tabsRef.current?.scrollTo({ x: Math.max(0, x - 48), animated: true });
  }, [page]);
  useEffect(() => {
    if (!searching) setSearch("");
  }, [searching]);

  useFocusEffect(
    useCallback(() => {
      // Wait for the stored cafe bootstrap. Otherwise its later default-slug
      // request can supersede a cold QR navigation to a different cafe.
      if (!ready) return;
      let alive = true;
      setLoadingCafe(true);
      void (async () => {
        await loadCafe(slug);
        if (alive) setLoadingCafe(false);
      })();
      return () => {
        alive = false;
      };
    }, [ready, slug, loadCafe]),
  );

  // Check for menu changes once a minute while the page is on screen.
  // The check is a tiny request; the full menu downloads only when it changed.
  useEffect(() => {
    if (!ready || loadingCafe) return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshCafeIfChanged(slug);
    }, apiOnline ? 60_000 : 15_000);
    return () => clearInterval(id);
  }, [slug, apiOnline, ready, loadingCafe, refreshCafeIfChanged]);

  useEffect(() => {
    trackPageview(`/c/${slug}/t/${table}`, `${cafe.name || "Menu"}`);
  }, [slug, table, cafe.name]);

  const accent = cafe.accentColor || colors.gold;
  const totals = cartTotals(cart, items, cafe);
  const letter = (cafe.name[0] || "C").toUpperCase();
  const cur = cafe.currency || "USD";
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

  if (!apiOnline && !items.length && !categories.length) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={{flex: 1, justifyContent: "center", padding: 24, gap: 12}}>
          <Text style={{fontSize: 22, fontWeight: "800", color: colors.ink}}>{lang === "hi" ? "मेनू नहीं खुल पाया" : "Menu temporarily unavailable"}</Text>
          <Text style={{color: colors.muted}}>{lang === "hi" ? "कनेक्शन जाँचें या कैफ़े स्टाफ से पूछें।" : "Check your connection or ask café staff. Ordering is paused until the live menu is available."}</Text>
          <Pressable accessibilityRole="button" onPress={() => void loadCafe(slug)} style={{minHeight: 44, justifyContent: "center"}}>
            <Text style={{fontWeight: "800", textDecorationLine: "underline", color: colors.ink}}>{lang === "hi" ? "फिर कोशिश करें" : "Retry connection"}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const n = Number(table);
  if (!/^\d{1,3}$/.test(rawTable) || !Number.isInteger(n) || n < 1 || n > cafe.tableCount) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontWeight: "800", fontSize: 18, textAlign: "center" }}>Table not on the floor</Text>
          <Text style={{ color: colors.muted, marginTop: 8, textAlign: "center" }}>
            This café has {cafe.tableCount} tables. Please scan the QR at your own table again or ask staff.
          </Text>
          <Pressable
            onPress={() => router.replace(`/c/${slug}` as any)}
            style={{ marginTop: 20, minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ fontWeight: "800", letterSpacing: 1, textDecorationLine: "underline" }}>BACK TO CAFÉ</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const pages = buildPages(categories, items, lang, (i) => dietOk(i, diet));
  const pageNow = Math.min(page, pages.length - 1);
  const q = search.trim();
  const results = q ? items.filter((it) => matchesSearch(it, q) && dietOk(it, diet)) : [];
  const hasNonVeg = items.some((i) => vegKind(i) === "nonveg");
  const notices = [
    (cafe.headerMessages || [])[0] || "",
    cafe.happyHour && happyHourOn(cafe.happyHour)
      ? `${t(lang, "happyNow")} ${cafe.happyHour.percent}% ${t(lang, "happyOff")} ${t(lang, "happyOn")} ${
          cafe.happyHour.categoryId ? categoryName(categories.find((c) => c.id === cafe.happyHour?.categoryId), lang) : t(lang, "happyAll")
        }, ${t(lang, "happyUntil")} ${clockLabel(cafe.happyHour.to)}`
      : "",
    (cafe.stampsGoal || 0) > 0 ? `${t(lang, "stampsLead")} ${cafe.stampsGoal} ${t(lang, "stampsTail")}` : "",
  ].filter(Boolean);

  const openItem = (item: MenuItem) => {
    if (item.available === false) return;
    setSheet(item);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.column} onLayout={onFrame}>
        {/* Top bar: who and where on the left, language, search and order on the right. */}
        <View style={styles.top}>
          {cafe.logoUrl ? (
            <Image source={{ uri: cafe.logoUrl }} style={styles.logoImg} accessibilityLabel={`${cafe.name} logo`} />
          ) : (
            <View style={[styles.logo, { backgroundColor: accent }]}>
              <Text style={[styles.logoTxt, {color: accentForeground(accent)}]}>{letter}</Text>
            </View>
          )}
          <View style={styles.who}>
            <Text style={styles.cafe} numberOfLines={1}>
              {cafe.name}
            </Text>
            <Text style={styles.tableTxt} numberOfLines={1}>
              {lang === "hi" ? `${t(lang, "table")} ${Number(table)}` : tableLabel(table)}
            </Text>
          </View>
          <LangToggle />
          <Pressable
            onPress={() => setSearching((v) => !v)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={searching ? t(lang, "closeSearch") : t(lang, "search")}
          >
            {searching ? <X size={20} color={colors.ink} strokeWidth={2} /> : <SearchIcon size={20} color={colors.ink} strokeWidth={2} />}
          </Pressable>
          <Pressable onPress={() => setBag(true)} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={`${t(lang, "viewOrder")}, ${totals.count} ${t(lang, "items")}`}>
            <ShoppingBag size={20} color={colors.ink} strokeWidth={2} />
            {totals.count > 0 ? (
              <View style={[styles.badge, { backgroundColor: accent }]}>
                <Text style={[styles.badgeTxt, {color: accentForeground(accent)}]}>{totals.count}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {searching ? (
          <View style={styles.searchWrap}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t(lang, "search")}
              accessibilityLabel={t(lang, "search")}
              placeholderTextColor={colors.faint}
              style={styles.search}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
            />
          </View>
        ) : null}

        {notices.length ? (
          <Text style={styles.notice} numberOfLines={2}>
            {notices.join("  ·  ")}
          </Text>
        ) : null}
        {lastOrder ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push((lastOrder.tabId ? billHref(lastOrder) : orderHref(lastOrder)) as any)}
            style={styles.myOrder}
          >
            <Text style={styles.myOrderTxt} numberOfLines={1}>
              {lastOrder.tabId ? t(lang, "yourTableBill") : t(lang, "orderOnItsWay")}
            </Text>
            <Text style={styles.myOrderLink}>{t(lang, "view")}</Text>
            <ChevronRight size={16} color={colors.ink} />
          </Pressable>
        ) : null}
        <LastCallBanner enabled={cafe.lastCallEnabled} message={cafe.lastCallMessage} endsAt={cafe.lastCallEndsAt} />
        {!orderingOn ? <Text style={styles.paused}>{t(lang, "orderingPaused")}</Text> : null}
        {!apiOnline ? (
          <View>
            <Text style={styles.paused}>{t(lang, "stale")}</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadCafe(slug)} style={{minHeight: 44, justifyContent: "center", alignItems: "center"}}>
              <Text style={{textDecorationLine: "underline", fontWeight: "700", color: colors.ink}}>{lang === "hi" ? "कनेक्शन फिर जाँचें" : "Retry connection"}</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Section tabs, kept in step with the page on screen. */}
        {!q ? (
          <View style={styles.tabsBar}>
            <ScrollView ref={tabsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
              {hasNonVeg ? (
                <Pressable
                  onPress={() => {
                    setDiet(diet === "veg" ? "all" : "veg");
                    setPage(0);
                  }}
                  style={[styles.vegPill, diet === "veg" && { borderColor: colors.veg, backgroundColor: "#EAF5EC" }]}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: diet === "veg" }}
                  accessibilityLabel={t(lang, "vegOnly")}
                >
                  <VegDot kind="veg" size={12} />
                  <Text style={[styles.vegTxt, diet === "veg" && { color: colors.veg }]}>{t(lang, "vegOnly")}</Text>
                </Pressable>
              ) : null}
              {pages.map((p, i) => (
                <Pressable
                  key={p.key}
                  onPress={() => setPage(i)}
                  onLayout={(e) => {
                    tabX.current[i] = e.nativeEvent.layout.x;
                  }}
                  style={styles.tab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: i === pageNow }}
                >
                  <Text style={[styles.tabTxt, i === pageNow && styles.tabTxtOn]}>{p.title}</Text>
                  <View style={[styles.tabLine, i === pageNow && { backgroundColor: accent }]} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.stage}>
          {q ? (
            <ScrollView contentContainerStyle={styles.results} keyboardShouldPersistTaps="handled">
              {!results.length ? <Empty title={t(lang, "noResults")} body={t(lang, "nothingHereBody")} /> : null}
              {results.map((item) => (
                <MenuRow
                  key={item.id}
                  item={item}
                  all={items}
                  qty={qtyFor(item.id)}
                  lang={lang}
                  currency={cur}
                  accent={accent}
                  bestseller={(cafe.bestsellers || []).includes(item.id)}
                  canOrder={canCheckout}
                  options={itemHasOptions(item)}
                  onOpen={() => openItem(item)}
                  onAdd={() => bump(item, 1)}
                  onLess={() => bump(item, -1)}
                />
              ))}
            </ScrollView>
          ) : (
            <RealMenu
              pages={pages}
              page={pageNow}
              onPage={setPage}
              width={frameW}
              cafe={cafe}
              table={table}
              lang={lang}
              accent={accent}
              all={items}
              qtyFor={qtyFor}
              canOrder={canCheckout}
              hasOptions={itemHasOptions}
              onOpen={openItem}
              onAdd={(item) => bump(item, 1)}
              onLess={(item) => bump(item, -1)}
            />
          )}
        </View>

        {/* Order bar sits below the menu, so it never covers a dish. */}
        {totals.count > 0 ? (
          <View style={styles.orderBar}>
            <Pressable onPress={() => setBag(true)} style={styles.orderInfo} accessibilityRole="button" accessibilityLabel={t(lang, "viewOrder")}>
              <Text style={[styles.orderCount, {color: accentForeground(accent)}]}>
                {totals.count} {t(lang, "items")} · {money(totals.total, cur)}
              </Text>
              <Text style={styles.orderSub} numberOfLines={1}>
                {canCheckout ? t(lang, "viewOrder") : t(lang, "orderingClosed")}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (!canCheckout) return;
                void hapticLight();
                router.push({ pathname: "/checkout", params: { table, slug } } as any);
              }}
              disabled={!canCheckout}
              style={[styles.orderBtn, { backgroundColor: accent }, !canCheckout && { opacity: 0.45 }]}
              accessibilityRole="button"
              accessibilityLabel={canCheckout ? t(lang, "placeOrder") : t(lang, "orderingClosed")}
            >
              <Text style={[styles.orderBtnTxt, {color: accentForeground(accent)}]}>{canCheckout ? (lang === "hi" ? "ऑर्डर देखें" : "Review order") : t(lang, "orderingClosed")}</Text>
              {canCheckout ? <ChevronRight size={18} color={accentForeground(accent)} strokeWidth={2.5} /> : null}
            </Pressable>
          </View>
        ) : null}
      </View>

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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  myOrder: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: 12,
    marginTop: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: MENU.paper,
    borderWidth: 1,
    borderColor: MENU.edge,
  },
  myOrderTxt: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.ink },
  myOrderLink: { fontSize: 13, fontWeight: "800", color: colors.ink, textDecorationLine: "underline" },
  safe: { flex: 1, backgroundColor: MENU.table },
  column: { flex: 1, width: "100%", maxWidth: 640, alignSelf: "center" },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  logo: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  logoImg: { width: 40, height: 40, borderRadius: 20 },
  logoTxt: { color: colors.white, fontFamily: MENU.serif, fontWeight: "700", fontSize: 18 },
  // minWidth 0 lets the name shrink with "…" instead of squeezing into one letter per line.
  who: { flex: 1, minWidth: 0 },
  cafe: { fontFamily: MENU.serif, fontSize: 17, fontWeight: "700", color: colors.ink },
  tableTxt: { fontSize: 12.5, fontWeight: "600", color: MENU.soft, marginTop: 1 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: MENU.paper, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  badgeTxt: { fontSize: 10.5, fontWeight: "800", color: colors.white },
  searchWrap: { paddingHorizontal: 12, paddingBottom: 8 },
  search: {
    backgroundColor: MENU.paper,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: MENU.edge,
    paddingHorizontal: 16,
    minHeight: 44,
    fontSize: 15,
    color: colors.ink,
  },
  notice: { marginHorizontal: 12, marginBottom: 6, fontSize: 12.5, lineHeight: 17, color: MENU.soft, textAlign: "center" },
  paused: { marginHorizontal: 12, marginBottom: 6, padding: 10, borderRadius: 10, backgroundColor: colors.goldSoft, fontSize: 13, fontWeight: "700", color: colors.ink, textAlign: "center" },
  tabsBar: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "#CFC5B4" },
  tabs: { paddingHorizontal: 10, alignItems: "center", gap: 4 },
  tab: { paddingHorizontal: 10, paddingTop: 8, minHeight: 44, justifyContent: "flex-end" },
  tabTxt: { fontFamily: MENU.serif, fontSize: 15, color: MENU.soft, paddingBottom: 8 },
  tabTxtOn: { color: colors.ink, fontWeight: "700" },
  tabLine: { height: 2.5, borderRadius: 2, backgroundColor: "transparent" },
  vegPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    minHeight: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#CFC5B4",
    marginRight: 4,
  },
  vegTxt: { fontSize: 12.5, fontWeight: "700", color: MENU.soft },
  stage: { flex: 1 },
  results: { padding: 16, backgroundColor: MENU.paper, margin: 10, borderRadius: 4, flexGrow: 1 },
  orderBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 10,
    marginBottom: 8,
    marginTop: 4,
    padding: 8,
    paddingLeft: 16,
    borderRadius: 30,
    backgroundColor: colors.ink,
  },
  orderInfo: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" },
  orderCount: { color: colors.white, fontSize: 15, fontWeight: "800" },
  orderSub: { color: "#D6CFC4", fontSize: 12, marginTop: 1 },
  orderBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 46, paddingHorizontal: 18, borderRadius: 23 },
  orderBtnTxt: { color: colors.white, fontSize: 15, fontWeight: "800" },
});
