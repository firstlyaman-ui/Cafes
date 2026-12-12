import { router } from "expo-router";
import React from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { BagLines } from "@/components/BagLines";
import { cartTotals, money, waitCopy } from "@/lib/format";
import { useStore } from "@/lib/store";
import { hapticLight } from "@/lib/haptics";
import { borderWidth, colors, radius } from "@/lib/theme";
import { ShoppingBag, X } from "@/components/Icon";

export function CartDrawer({ open, onClose, table }: { open: boolean; onClose: () => void; table?: string }) {
  const { cart, items, cafe, cartTable, setQty } = useStore();
  const cur = cafe.currency || "USD";
  const { width } = useWindowDimensions();
  const drawerW = Math.min(420, width);
  const totals = cartTotals(cart, items, cafe);
  const accent = cafe.accentColor || colors.gold;

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.bak}>
        <Pressable style={styles.dim} onPress={onClose} accessibilityLabel="Close bag" />
        <View style={[styles.drawer, { width: drawerW }]}>
          <View style={styles.head}>
            <View style={[styles.bagIcon, { backgroundColor: accent }]}>
              <ShoppingBag size={18} color={colors.white} strokeWidth={2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headTitle}>YOUR ORDER BAG</Text>
              <Text style={[styles.headSub, { color: accent }]}>
                {totals.count} ITEM{totals.count === 1 ? "" : "S"} SELECTED
              </Text>
            </View>
            <Pressable onPress={onClose} accessibilityLabel="Close" style={styles.x}>
              <X size={18} color={colors.white} strokeWidth={2.25} />
            </Pressable>
          </View>

          <View style={styles.prepBar}>
            <Text style={styles.prepLbl}>EST. ORDER PREP TIME</Text>
            <View style={[styles.prepBadge, { backgroundColor: accent }]}>
              <Text style={styles.prepBadgeTxt}>~{waitCopy(totals.wait).toUpperCase()}</Text>
            </View>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10 }}>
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
            style={[styles.cta, !cart.length && { opacity: 0.4 }]}
            accessibilityLabel="Checkout"
          >
            <Text style={styles.ctaTxt}>CHECKOUT</Text>
            <Text style={[styles.ctaPrice, { color: accent }]}>
              {money(totals.total, cur)}  ›
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bak: { flex: 1, flexDirection: "row", justifyContent: "flex-end" },
  dim: { flex: 1, backgroundColor: colors.overlay },
  drawer: {
    backgroundColor: colors.bg,
    borderLeftWidth: 1,
    borderColor: colors.ink,
    height: "100%",
  },
  head: {
    backgroundColor: colors.ink,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  bagIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headTitle: { color: colors.white, fontSize: 16, fontWeight: "800", letterSpacing: 1.4 },
  headSub: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4, marginTop: 4 },
  x: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  prepBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.white,
  },
  prepLbl: { fontSize: 11, fontWeight: "800", letterSpacing: 1.2, color: colors.ink },
  prepBadge: { paddingHorizontal: 10, paddingVertical: 4, borderWidth, borderColor: colors.ink },
  prepBadgeTxt: { fontSize: 11, fontWeight: "800", color: colors.ink },
  cta: {
    margin: 14,
    minHeight: 52,
    backgroundColor: colors.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    borderWidth,
    borderColor: colors.ink,
  },
  ctaTxt: { color: colors.white, fontSize: 13, fontWeight: "800", letterSpacing: 1.6 },
  ctaPrice: { fontSize: 16, fontWeight: "800" },
});
