import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { money } from "@/lib/format";
import { itemHasOptions } from "@/lib/modifiers";
import { useStore } from "@/lib/store";
import { colors, radius } from "@/lib/theme";
import type { MenuItem } from "@/lib/types";

/**
 * One small, one-tap add-on before the guest pays: something from a category
 * that isn't in the cart yet, best sellers first, priced well under the bill.
 * Guests can close it, and it never appears twice for the same cart.
 */
export function pickPairing(items: MenuItem[], cartItemIds: string[], bestsellers: string[], subtotal: number) {
  if (!cartItemIds.length) return null;
  const inCart = new Set(cartItemIds);
  const cartCats = new Set(items.filter((i) => inCart.has(i.id)).map((i) => i.categoryId));
  const cap = Math.max(subtotal * 0.6, 1);
  const pool = items.filter(
    (i) =>
      i.available !== false &&
      !inCart.has(i.id) &&
      !cartCats.has(i.categoryId) &&
      !itemHasOptions(i) &&
      i.price > 0 &&
      i.price <= cap,
  );
  if (!pool.length) return null;
  const rank = (i: MenuItem) => {
    const b = bestsellers.indexOf(i.id);
    if (b >= 0) return b;
    if (i.tags.includes("popular")) return 10;
    return 20;
  };
  return [...pool].sort((a, b) => rank(a) - rank(b) || a.price - b.price)[0];
}

export function PairingSuggestion({ table, subtotal }: { table?: string | null; subtotal: number }) {
  const { items, cart, cafe, addToCart } = useStore();
  const [closed, setClosed] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const cartIds = useMemo(() => cart.map((l) => l.itemId), [cart]);
  const pick = useMemo(
    () => pickPairing(items, cartIds, cafe.bestsellers || [], subtotal),
    // Pick once per cart shape, so the card doesn't jump while the guest reads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, cartIds.join("|")],
  );
  if (closed || (!pick && !added)) return null;
  if (added) {
    return (
      <View style={styles.box} accessibilityLiveRegion="polite">
        <Text style={styles.done}>Added {added}. It's in your total above.</Text>
      </View>
    );
  }
  if (!pick) return null;
  const best = (cafe.bestsellers || []).includes(pick.id);
  return (
    <View style={styles.box}>
      <View style={{ flex: 1 }}>
        <Text style={styles.k}>{best ? "Guests love this with their order" : "Goes well with your order"}</Text>
        <Text style={styles.name}>{pick.name}</Text>
        <Text style={styles.price}>{money(pick.price, cafe.currency)}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${pick.name}`}
        onPress={() => {
          addToCart(pick.id, undefined, table || undefined);
          setAdded(pick.name);
        }}
        style={styles.add}
      >
        <Text style={styles.addTxt}>Add</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="No thanks" onPress={() => setClosed(true)} style={styles.close}>
        <Text style={styles.closeTxt}>No thanks</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    borderRadius: radius,
    padding: 14,
    marginBottom: 14,
  },
  k: { fontSize: 11, letterSpacing: 1.2, fontWeight: "700", color: colors.muted, textTransform: "uppercase" },
  name: { fontSize: 16, fontWeight: "800", color: colors.ink, marginTop: 3 },
  price: { fontSize: 13, color: colors.muted, marginTop: 2 },
  add: { backgroundColor: colors.ink, borderRadius: radius, paddingHorizontal: 18, minHeight: 44, justifyContent: "center" },
  addTxt: { color: colors.white, fontWeight: "800" },
  close: { paddingHorizontal: 6, minHeight: 44, justifyContent: "center" },
  closeTxt: { color: colors.muted, fontSize: 12, textDecorationLine: "underline" },
  done: { color: colors.ready, fontWeight: "700" },
});
