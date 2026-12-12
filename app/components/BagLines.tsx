/**
 * The guest's bag: one list used by the menu book's order page, the bag drawer and the /cart page,
 * so guests see the same order, with the same controls, wherever they open it.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Stepper } from "@/components/ui";
import { comboLine } from "@/lib/combo";
import { cartTotals, lineUnitPrice, money, optionBlurb, taxLabel, waitCopy } from "@/lib/format";
import { itemName, t } from "@/lib/i18n";
import { itemHasOptions } from "@/lib/modifiers";
import { useStore } from "@/lib/store";
import { colors, fonts } from "@/lib/theme";
import type { CartLine, MenuItem } from "@/lib/types";

export function BagLines({ onEdit, hideSum }: { onEdit?: (line: CartLine, item: MenuItem) => void; hideSum?: boolean }) {
  const { cart, items, cafe, setQty, removeLine, lang } = useStore();
  const cur = cafe.currency || "USD";
  const totals = cartTotals(cart, items, cafe);
  if (!cart.length) return null;
  return (
    <View>
      {cart.map((line) => {
        const item = items.find((i) => i.id === line.itemId);
        if (!item) return null;
        const opts = { milk: line.milk, extraShot: line.extraShot, selections: line.selections };
        const unit = lineUnitPrice(item, opts, undefined, cafe);
        const blurb = optionBlurb({ ...opts, item }, undefined, cafe);
        const combo = comboLine(item, items, lang, cur);
        const name = itemName(item, lang);
        return (
          <View key={line.lineId} style={styles.line}>
            <View style={styles.top}>
              <Text style={styles.name} numberOfLines={2}>
                {name}
              </Text>
              <View style={styles.leader} />
              <Text style={styles.price}>{money(unit * line.qty, cur)}</Text>
            </View>
            {combo ? <Text style={styles.combo}>{combo}</Text> : null}
            {blurb ? <Text style={styles.blurb}>{blurb}</Text> : null}
            <View style={styles.acts}>
              <Stepper qty={line.qty} onDec={() => setQty(line.lineId, line.qty - 1)} onInc={() => setQty(line.lineId, line.qty + 1)} />
              <Text style={styles.each}>{money(unit, cur)} {t(lang, "each")}</Text>
              <View style={{ flex: 1 }} />
              {onEdit && itemHasOptions(item) ? (
                <Pressable onPress={() => onEdit(line, item)} style={styles.textBtn} accessibilityRole="button" accessibilityLabel={`Edit ${name}`}>
                  <Text style={styles.textBtnTxt}>{t(lang, "edit")}</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => removeLine(line.lineId)} style={styles.textBtn} accessibilityRole="button" accessibilityLabel={`Remove ${name}`}>
                <Text style={[styles.textBtnTxt, { color: colors.danger }]}>{t(lang, "remove")}</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      {hideSum ? null : (
      <View style={styles.sum}>
        <View style={styles.sumRow}>
          <Text style={styles.sumLbl}>{t(lang, "subtotal")}</Text>
          <Text style={styles.sumVal}>{money(totals.subtotal, cur)}</Text>
        </View>
        {totals.tax > 0 ? (
          <View style={styles.sumRow}>
            <Text style={styles.sumLbl}>{taxLabel(totals.taxName, totals.taxRate)}</Text>
            <Text style={styles.sumVal}>{money(totals.tax, cur)}</Text>
          </View>
        ) : null}
        <View style={styles.sumRow}>
          <Text style={styles.total}>{t(lang, "total")}</Text>
          <Text style={styles.total}>{money(totals.total, cur)}</Text>
        </View>
        <Text style={styles.each}>{t(lang, "readyIn")} {waitCopy(totals.wait)}</Text>
        {cafe.cashOnly && !(cafe.payAtEnd === true) ? <Text style={styles.each}>{t(lang, "cashOnlyNote")}</Text> : null}
      </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line },
  top: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  name: { fontFamily: fonts.serif, fontSize: 17, fontWeight: "700", color: colors.ink, flexShrink: 1 },
  leader: { flex: 1, borderBottomWidth: 1, borderStyle: "dotted", borderColor: "#B8B4A8", marginBottom: 5, minWidth: 12 },
  price: { fontSize: 16, fontWeight: "700", color: colors.ink },
  combo: { marginTop: 2, fontSize: 12.5, fontWeight: "700", color: colors.ready },
  blurb: { fontSize: 14, lineHeight: 19, color: colors.muted, marginTop: 3 },
  acts: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" },
  each: { fontSize: 13, color: colors.muted },
  textBtn: { minHeight: 44, paddingHorizontal: 8, justifyContent: "center" },
  textBtnTxt: { fontSize: 15, fontWeight: "700", color: colors.ink, textDecorationLine: "underline" },
  sum: { marginTop: 14, gap: 8 },
  sumRow: { flexDirection: "row", justifyContent: "space-between" },
  sumLbl: { fontSize: 15, color: colors.muted },
  sumVal: { fontSize: 15, color: colors.ink, fontWeight: "600" },
  total: { fontFamily: fonts.serif, fontSize: 20, fontWeight: "700", color: colors.ink },
});
