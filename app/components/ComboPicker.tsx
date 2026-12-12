/**
 * Owner: pick the items a combo includes. Guests then see what's in it and how much they save.
 */
import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Toggle } from "@/components/ui";
import { money } from "@/lib/format";
import { colors } from "@/lib/theme";
import type { MenuItem } from "@/lib/types";

export function ComboPicker({
  selfId,
  price,
  includes,
  items,
  currency,
  onChange,
}: {
  selfId: string;
  price: number;
  includes: string[];
  items: MenuItem[];
  currency: string;
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(includes.length > 0);
  const others = items.filter((i) => i.id !== selfId && !(i.includes || []).length);
  const chosen = includes.map((id) => others.find((i) => i.id === id)).filter((x): x is MenuItem => !!x);
  const worth = chosen.reduce((s, i) => s + i.price, 0);
  const save = Math.round((worth - (Number(price) || 0)) * 100) / 100;

  const flip = (id: string) =>
    onChange(includes.includes(id) ? includes.filter((x) => x !== id) : [...includes, id].slice(0, 8));

  return (
    <View style={styles.box}>
      <Toggle
        label={open ? "This is a combo" : "Make this a combo"}
        on={open}
        onPress={() => {
          if (open) onChange([]);
          setOpen(!open);
        }}
      />
      {open ? (
        <>
          <Text style={styles.help}>Pick what's in it. Set the combo price a little below the total so guests see a saving.</Text>
          <View style={styles.chips}>
            {others.map((i) => (
              <Toggle key={i.id} label={i.name} on={includes.includes(i.id)} onPress={() => flip(i.id)} />
            ))}
          </View>
          {chosen.length ? (
            <Text style={[styles.sum, save <= 0 && { color: colors.danger }]}>
              Bought one by one: {money(worth, currency)}.{" "}
              {save > 0 ? `Guests save ${money(save, currency)}.` : "The combo price is not lower, so guests won't see a saving."}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  help: { fontSize: 12, lineHeight: 17, color: colors.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sum: { fontSize: 13, fontWeight: "700", color: colors.ready },
});
