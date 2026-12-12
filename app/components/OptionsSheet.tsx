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
import { borderWidth, colors, radius, type } from "@/lib/theme";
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
  const { cafe } = useStore();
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
            <X size={16} color={colors.white} strokeWidth={2.5} />
          </Pressable>
          <View style={[styles.prep, { backgroundColor: accent }]}>
            <Text style={styles.prepTxt}>EST. PREP: {item.prepMinutes} MINS</Text>
          </View>
        </Photo>
      </View>
      <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={styles.body}>
        <View style={styles.titleRow}>
          <Text style={styles.name}>{item.name.toUpperCase()}</Text>
          <Text style={styles.price}>{money(item.price, cur)}</Text>
        </View>
        <Text style={styles.desc}>{item.description}</Text>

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
                    style={[styles.opt, on && { backgroundColor: colors.ink }]}
                    accessibilityRole={(g.max ?? 1) > 1 ? "checkbox" : "radio"}
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${o.name}${o.price ? `, plus ${money(o.price, cur)}` : ""}`}
                  >
                    <Text style={[styles.optT, on && { color: colors.white }]}>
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
          style={[styles.addOrder, missing ? { opacity: 0.5 } : null]}
          accessibilityRole="button"
          accessibilityLabel={missing || (edit ? "Save changes" : "Add to order")}
          accessibilityState={{ disabled: !!missing }}
        >
          <Text style={styles.addOrderTxt}>{missing ? missing.toUpperCase() : edit ? "SAVE CHANGES" : "ADD TO ORDER"}</Text>
          <View style={[styles.priceInset, { backgroundColor: accent }]}>
            <Text style={styles.priceInsetTxt}>{money(total, cur)}</Text>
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
  bak: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  center: { width: "100%", maxWidth: 460 },
  sheet: {
    backgroundColor: colors.bg,
    borderWidth,
    borderColor: colors.line,
    borderRadius: radius,
    overflow: "hidden",
  },
  close: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  closeX: { color: colors.white, fontSize: 14, fontWeight: "800" },
  prep: {
    position: "absolute",
    left: 12,
    bottom: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth,
    borderColor: colors.ink,
  },
  prepTxt: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
    color: colors.ink,
  },
  body: { padding: 18, paddingBottom: 8 },
  titleRow: { flexDirection: "row", justifyContent: "space-between", gap: 12, alignItems: "flex-start" },
  name: {
    flex: 1,
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: 0.6,
    color: colors.ink,
  },
  price: { fontSize: 18, fontWeight: "800", color: colors.ink },
  desc: { marginTop: 8, ...type.body, color: colors.ink },
  lbl: {
    fontSize: 11,
    letterSpacing: 1.6,
    fontWeight: "800",
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: 8,
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  opt: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth,
    borderColor: colors.ink,
    justifyContent: "center",
    backgroundColor: colors.white,
  },
  optT: { fontSize: 13, fontWeight: "700", color: colors.ink },
  foot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderTopWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.bg,
  },
  addOrder: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 14,
    paddingRight: 6,
    borderWidth,
    borderColor: colors.ink,
  },
  addOrderTxt: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.6,
  },
  priceInset: { paddingHorizontal: 10, paddingVertical: 8, minWidth: 70, alignItems: "center" },
  priceInsetTxt: { fontWeight: "800", color: colors.ink, fontSize: 13 },
});
