import { router } from "expo-router";
import React from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { BagLines } from "@/components/BagLines";
import { usePrefersReducedMotion } from "@/components/motion";
import { cartTotals, money, waitCopy } from "@/lib/format";
import { useStore } from "@/lib/store";
import { hapticLight } from "@/lib/haptics";
import { accentForeground, colors, fonts } from "@/lib/theme";
import { X } from "@/components/Icon";

export function CartDrawer({ open, onClose, table }: { open: boolean; onClose: () => void; table?: string }) {
  const { cart, items, cafe, cartTable } = useStore();
  const cur = cafe.currency || "USD";
  const { width } = useWindowDimensions();
  const reduceMotion = usePrefersReducedMotion();
  const drawerW = Math.min(420, width);
  const totals = cartTotals(cart, items, cafe);
  const accent = cafe.accentColor || colors.gold;

  return (
    <Modal visible={open} transparent animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose}>
      <View style={styles.bak}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} focusable={false} />
        <View role="dialog" accessibilityLabel="Your order" accessibilityViewIsModal style={[styles.sheet, { width: drawerW }]}>
          <View style={styles.grip} />
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headTitle}>Your order</Text>
              <Text style={styles.headSub}>
                {totals.count} item{totals.count === 1 ? "" : "s"} · ready in about {waitCopy(totals.wait)}
              </Text>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={({ pressed }) => [styles.x, pressed && { opacity: 0.76 }]}>
              <X size={20} color={colors.ink} strokeWidth={2.25} />
            </Pressable>
          </View>

          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8, gap: 10 }}>
            <BagLines />
          </ScrollView>

          <Pressable
            onPress={() => {
              void hapticLight();
              onClose();
              const t = table || cartTable || "04";
              router.push({ pathname: "/checkout", params: { table: t, slug: cafe.slug } } as any);
            }}
            disabled={!cart.length}
            style={({ pressed }) => [styles.cta, { backgroundColor: accent }, !cart.length && { opacity: 0.66 }, pressed && { opacity: 0.84 }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !cart.length }}
            accessibilityLabel={`Review order, ${money(totals.total, cur)}`}
          >
            <Text style={[styles.ctaTxt, {color: accentForeground(accent)}]}>Review order</Text>
            <Text style={[styles.ctaPrice, {color: accentForeground(accent)}]}>{money(totals.total, cur)}  ›</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bak: { flex: 1, justifyContent: "flex-end", alignItems: "center", backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: "88%" as any,
    paddingBottom: 6,
  },
  grip: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line, marginTop: 8 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 },
  headTitle: { fontFamily: fonts.serif, color: colors.ink, fontSize: 22, fontWeight: "600" },
  headSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  x: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.wash },
  cta: {
    margin: 14,
    minHeight: 52,
    borderRadius: 26,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
  },
  ctaTxt: { color: colors.white, fontSize: 16, fontWeight: "800" },
  ctaPrice: { color: colors.white, fontSize: 16, fontWeight: "800" },
});
