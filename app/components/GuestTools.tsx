import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { BellRing, ReceiptText } from "@/components/Icon";
import { t } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { colors } from "@/lib/theme";
import type { ServiceCallKind } from "@/lib/types";

/** EN / हिंदी switch for the guest menu. */
export function LangToggle() {
  const { lang, setLang } = useStore();
  return (
    <View style={styles.lang} accessibilityRole="radiogroup" accessibilityLabel="Menu language">
      {(["en", "hi"] as const).map((l) => (
        <Pressable
          key={l}
          onPress={() => setLang(l)}
          style={[styles.langBtn, lang === l && styles.langOn]}
          accessibilityRole="radio"
          accessibilityState={{ checked: lang === l }}
          accessibilityLabel={l === "en" ? "English" : "Hindi"}
        >
          <Text style={[styles.langTxt, lang === l && styles.langTxtOn]}>{l === "en" ? "EN" : "हिं"}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Call waiter and Ask for bill buttons, with a short confirmation line. */
export function CallButtons({ table, compact = false }: { table: string; compact?: boolean }) {
  const { lang, callStaff } = useStore();
  const [busy, setBusy] = useState<ServiceCallKind | null>(null);
  const [note, setNote] = useState<{ text: string; err?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const press = async (kind: ServiceCallKind) => {
    if (busy) return;
    setBusy(kind);
    const r = await callStaff(table, kind);
    setBusy(null);
    if (r.ok) {
      setNote({ text: r.again ? t(lang, "alreadyAsked") : t(lang, kind === "waiter" ? "waiterComing" : "billComing") });
    } else {
      setNote({ text: r.error, err: true });
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 6000);
  };

  return (
    <View style={compact ? undefined : styles.wrap}>
      <View style={styles.row}>
        <Pressable
          onPress={() => press("waiter")}
          style={[styles.btn, busy === "waiter" && styles.busy]}
          accessibilityRole="button"
          accessibilityLabel={t(lang, "callWaiter")}
        >
          <BellRing size={18} color={colors.ink} strokeWidth={2} />
          <Text style={styles.btnTxt}>{t(lang, "callWaiter")}</Text>
        </Pressable>
        <Pressable
          onPress={() => press("bill")}
          style={[styles.btn, busy === "bill" && styles.busy]}
          accessibilityRole="button"
          accessibilityLabel={t(lang, "askBill")}
        >
          <ReceiptText size={18} color={colors.ink} strokeWidth={2} />
          <Text style={styles.btnTxt}>{t(lang, "askBill")}</Text>
        </Pressable>
      </View>
      {note ? (
        <Text style={[styles.note, note.err && { color: colors.danger }]} accessibilityLiveRegion="polite">
          {note.text}
        </Text>
      ) : null}
    </View>
  );
}

/** The green or brown square-dot mark used on Indian menus. */
export function VegDot({ kind, size = 14 }: { kind: "veg" | "nonveg" | null; size?: number }) {
  if (!kind) return null;
  const c = kind === "veg" ? colors.veg : colors.nonVeg;
  return (
    <View
      style={[styles.dotBox, { width: size, height: size, borderColor: c }]}
      accessibilityLabel={kind === "veg" ? "Vegetarian" : "Non-vegetarian"}
    >
      <View style={{ width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: c }} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingTop: 12 },
  row: { flexDirection: "row", gap: 8 },
  btn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
  },
  busy: { opacity: 0.6 },
  btnTxt: { fontSize: 14, fontWeight: "700", color: colors.ink },
  note: { marginTop: 8, fontSize: 14, fontWeight: "600", color: colors.success },
  lang: { flexDirection: "row", borderWidth: 1, borderColor: colors.line, borderRadius: 8, overflow: "hidden" },
  langBtn: { minWidth: 40, minHeight: 36, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, backgroundColor: colors.white },
  langOn: { backgroundColor: colors.ink },
  langTxt: { fontSize: 12, fontWeight: "800", color: colors.ink },
  langTxtOn: { color: colors.white },
  dotBox: { borderWidth: 1.5, alignItems: "center", justifyContent: "center", borderRadius: 2 },
});
