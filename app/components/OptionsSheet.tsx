import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Photo, Stepper } from "@/components/ui";
import { money } from "@/lib/format";
import { hapticLight } from "@/lib/haptics";
import {
  effectiveModifiers,
  initialPicked,
  legacyFromSelections,
  missingRequired,
  priceWithSelections,
  selectionsFromPicked,
  togglePicked,
  type PickedOptions,
} from "@/lib/modifiers";
import { accentForeground, colors, fonts } from "@/lib/theme";
import { itemDescription, itemName } from "@/lib/i18n";
import type { MenuItem, ModifierSelection } from "@/lib/types";
import { useStore } from "@/lib/store";
import { X } from "@/components/Icon";

export type AddOpts = {
  milk?: string;
  extraShot?: boolean;
  selections?: ModifierSelection[];
};

export type EditLine = { selections?: ModifierSelection[]; milk?: string; extraShot?: boolean; qty: number };

/** Turn a saved bag line back into ticked options for the popup. */
function pickedFromLine(mods: ReturnType<typeof effectiveModifiers>, line: EditLine): PickedOptions {
  const out: PickedOptions = {};
  if (line.selections?.length) {
    for (const s of line.selections) {
      const g = mods.find((m) => m.id === s.groupId);
      if (!g || !g.options.some((o) => o.id === s.optionId)) continue;
      out[g.id] = [...(out[g.id] || []), s.optionId];
    }
    return out;
  }
  // Older lines saved only milk and extra-shot flags.
  for (const g of mods) {
    const name = g.name.toLowerCase();
    if (line.milk && name.includes("milk")) {
      const o = g.options.find((x) => x.name.toLowerCase().startsWith(String(line.milk).toLowerCase()));
      if (o) out[g.id] = [o.id];
    }
    if (line.extraShot && name.includes("shot") && g.options[0]) out[g.id] = [g.options[0].id];
  }
  return out;
}

function Inner({
  item,
  accent,
  onClose,
  onAdd,
  edit,
}: {
  item: MenuItem;
  accent: string;
  onClose: () => void;
  onAdd: (opts: AddOpts, qty: number) => void;
  edit?: EditLine;
}) {
  const { cafe, lang } = useStore();
  const cur = cafe?.currency || "USD";
  const mods = useMemo(
    () =>
      effectiveModifiers(item, {
        currency: cafe?.currency,
        altMilkPrice: cafe?.altMilkPrice,
        extraShotPrice: cafe?.extraShotPrice,
      }),
    [item, cafe?.currency, cafe?.altMilkPrice, cafe?.extraShotPrice],
  );

  const [picked, setPicked] = useState<PickedOptions>(() => {
    if (!edit) return initialPicked(mods);
    // Keep required groups filled even if the menu changed since the line was added.
    const fromLine = pickedFromLine(mods, edit);
    const base = initialPicked(mods);
    for (const g of mods) if (g.required && !fromLine[g.id] && base[g.id]) fromLine[g.id] = base[g.id];
    return fromLine;
  });
  const [qty, setQty] = useState(edit?.qty ?? 1);

  const selections: ModifierSelection[] = selectionsFromPicked(mods, picked);
  const missing = missingRequired(mods, selections);

  const unit = priceWithSelections(item.price, mods, selections);
  const total = unit * qty;

  return (
    <View style={styles.sheet}>
      <View>
        <Photo uri={item.image} height={220}>
          <Pressable onPress={onClose} accessibilityLabel="Close" style={styles.close}>
            <X size={18} color={colors.ink} strokeWidth={2.25} />
          </Pressable>
          <View style={styles.prep}>
            <Text style={styles.prepTxt}>~{item.prepMinutes} min</Text>
          </View>
        </Photo>
      </View>
      <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={styles.body}>
        <View style={styles.titleRow}>
          <Text style={styles.name}>{itemName(item, lang)}</Text>
          <Text style={styles.price}>{money(item.price, cur)}</Text>
        </View>
        {itemDescription(item, lang) ? <Text style={styles.desc}>{itemDescription(item, lang)}</Text> : null}

        {mods.map((g) => (
          <View key={g.id} style={{ marginTop: 18 }}>
            <Text style={styles.lbl}>
              {g.name}
              {g.required ? " · required" : (g.max ?? 1) > 1 ? ` · up to ${g.max}` : " · optional"}
            </Text>
            <View style={styles.row}>
              {g.options.map((o) => {
                const on = (picked[g.id] || []).includes(o.id);
                return (
                  <Pressable
                    key={o.id}
                    onPress={() => setPicked((prev) => togglePicked(mods, prev, g.id, o.id))}
                    style={[styles.opt, on && { backgroundColor: accent, borderColor: accent }]}
                    accessibilityRole={(g.max ?? 1) > 1 ? "checkbox" : "radio"}
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${o.name}${o.price ? `, plus ${money(o.price, cur)}` : ""}`}
                  >
                    <Text style={[styles.optT, on && { color: accentForeground(accent) }]}>
                      {o.name}
                      {o.price ? ` +${money(o.price, cur)}` : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.foot}>
        <Stepper
          qty={qty}
          onDec={() => setQty((q) => Math.max(1, q - 1))}
          onInc={() => setQty((q) => q + 1)}
        />
        <Pressable
          disabled={!!missing}
          onPress={() => {
            if (missing) return;
            void hapticLight();
            const legacy = legacyFromSelections(selections);
            onAdd(
              {
                selections,
                milk: legacy.milk,
                extraShot: legacy.extraShot,
              },
              qty,
            );
          }}
          style={[styles.addOrder, { backgroundColor: accent }, missing ? { opacity: 0.5 } : null]}
          accessibilityRole="button"
          accessibilityLabel={missing || (edit ? "Save changes" : "Add to order")}
          accessibilityState={{ disabled: !!missing }}
        >
          <Text style={[styles.addOrderTxt, {color: accentForeground(accent)}]} numberOfLines={1}>{missing ? missing : edit ? "Save changes" : "Add to order"}</Text>
          <View style={styles.priceInset}>
            <Text style={[styles.priceInsetTxt, {color: accentForeground(accent)}]}>{money(total, cur)}</Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

export function OptionsSheet({
  item,
  accent,
  onClose,
  onAdd,
  edit,
}: {
  item: MenuItem | null;
  accent: string;
  onClose: () => void;
  onAdd: (opts: AddOpts, qty: number) => void;
  /** When set, the popup opens on this bag line's options and saves changes instead of adding. */
  edit?: EditLine;
}) {
  if (!item) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.bak}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close options" />
        <View style={styles.center}>
          <Inner key={item.id} item={item} accent={accent} onClose={onClose} onAdd={onAdd} edit={edit} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // A sheet that rises from the bottom on phones and sits centred on wider screens.
  bak: { flex: 1, backgroundColor: colors.overlay, justifyContent: "flex-end", alignItems: "center" },
  center: { width: "100%", maxWidth: 520 },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: "hidden",
    maxHeight: "92%" as any,
  },
  close: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.92)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeX: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  prep: {
    position: "absolute",
    left: 12,
    bottom: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  prepTxt: { fontSize: 12, fontWeight: "700", color: colors.ink },
  body: { padding: 20, paddingBottom: 8 },
  titleRow: { flexDirection: "row", justifyContent: "space-between", gap: 12, alignItems: "flex-start" },
  name: { flex: 1, fontFamily: fonts.serif, fontSize: 22, lineHeight: 28, fontWeight: "600", color: colors.ink },
  price: { fontFamily: fonts.serif, fontSize: 20, fontWeight: "600", color: colors.ink },
  desc: { marginTop: 8, fontFamily: fonts.serif, fontStyle: "italic", fontSize: 15, lineHeight: 22, color: colors.muted },
  lbl: { fontSize: 13, fontWeight: "700", color: colors.ink, marginBottom: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  opt: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    justifyContent: "center",
    backgroundColor: colors.white,
  },
  optT: { fontSize: 14, fontWeight: "600", color: colors.ink },
  foot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    paddingBottom: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    backgroundColor: colors.paper,
  },
  addOrder: {
    flex: 1,
    minHeight: 50,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 18,
    paddingRight: 6,
  },
  addOrderTxt: { flexShrink: 1, color: colors.white, fontSize: 15, fontWeight: "800" },
  priceInset: { paddingHorizontal: 12, paddingVertical: 8, minWidth: 70, alignItems: "center", borderRadius: 20, backgroundColor: "rgba(255,255,255,0.22)" },
  priceInsetTxt: { fontWeight: "800", color: colors.white, fontSize: 14 },
});
