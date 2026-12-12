import { router } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { BagLines } from "@/components/BagLines";
import { Btn, Empty, Screen } from "@/components/ui";
import { tableLabel } from "@/lib/format";
import { useStore } from "@/lib/store";
import { colors, type } from "@/lib/theme";
import { ArrowLeft } from "@/components/Icon";

/** Old /cart links land here; it shows the same bag as the menu. */
export default function Cart() {
  const { cart, cafe, cartTable } = useStore();
  const table = cartTable || "04";

  return (
    <Screen>
      <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to the menu">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <ArrowLeft size={16} color={colors.ink} strokeWidth={2.25} />
          <Text style={styles.backT}>Menu</Text>
        </View>
      </Pressable>
      <Text style={[type.kicker, { color: colors.muted }]}>
        {tableLabel(table)} · {cafe.name}
      </Text>
      <Text style={[type.title, { marginTop: 8 }]}>Your order</Text>

      {cart.length === 0 ? (
        <Empty title="Nothing added yet" body="Go back to the menu and tap Add on anything you like." />
      ) : (
        <View style={{ marginTop: 12, gap: 16 }}>
          <BagLines />
          <Btn label="Checkout" onPress={() => router.push("/checkout")} />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { minHeight: 44, justifyContent: "center", marginBottom: 8 },
  backT: { fontSize: 13, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", color: colors.ink },
});
