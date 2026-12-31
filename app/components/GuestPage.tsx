/**
 * The look of the guest pages after the menu (checkout, order, bill): same paper, serif and
 * accent as the menu, one column, one clear main button.
 */
import { router } from "expo-router";
import React from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ArrowLeft } from "@/components/Icon";
import { MENU } from "@/components/RealMenu";
import { accentForeground, colors } from "@/lib/theme";

export function GuestScreen({
  title,
  kicker,
  backLabel,
  backHref,
  children,
  footer,
}: {
  title: string;
  kicker?: string;
  backLabel?: string;
  backHref?: string;
  children: React.ReactNode;
  /** Pinned under the page, for the one main button. */
  footer?: React.ReactNode;
}) {
  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.column}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {backLabel ? (
            <Pressable
              onPress={() => (backHref ? router.replace(backHref as any) : router.back())}
              style={styles.back}
              accessibilityRole="button"
              accessibilityLabel={backLabel}
            >
              <ArrowLeft size={18} color={colors.ink} strokeWidth={2.25} />
              <Text style={styles.backTxt}>{backLabel}</Text>
            </Pressable>
          ) : null}
          {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </ScrollView>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </View>
    </SafeAreaView>
  );
}

export function Paper({ children, style, tint }: { children: React.ReactNode; style?: ViewStyle; tint?: string }) {
  return <View style={[styles.paper, tint ? { backgroundColor: tint } : null, style]}>{children}</View>;
}

export function PaperHead({ children }: { children: React.ReactNode }) {
  return <Text style={styles.paperHead}>{children}</Text>;
}

export function MainBtn({
  label,
  sub,
  onPress,
  href,
  accent,
  disabled,
  busy,
}: {
  label: string;
  sub?: string;
  onPress?: () => void;
  href?: string;
  accent: string;
  disabled?: boolean;
  busy?: boolean;
}) {
  const go = () => {
    if (disabled || busy) return;
    if (onPress) onPress();
    else if (href) router.push(href as any);
  };
  return (
    <Pressable
      onPress={go}
      disabled={disabled || busy}
      style={({ pressed }) => [styles.main, { backgroundColor: accent }, (disabled || busy) && { opacity: 0.66 }, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}. ${sub}` : label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      aria-busy={!!busy}
    >
      <View style={styles.mainLabel}>
        {busy ? <ActivityIndicator color={accentForeground(accent)} accessibilityElementsHidden importantForAccessibility="no" /> : null}
        <Text style={[styles.mainTxt, {color: accentForeground(accent)}]}>{label}</Text>
      </View>
      {sub && !busy ? <Text style={[styles.mainSub, {color: accentForeground(accent)}]}>{sub}</Text> : null}
    </Pressable>
  );
}

export function SecondBtn({ label, onPress, href, icon }: { label: string; onPress?: () => void; href?: string; icon?: React.ReactNode }) {
  return (
    <Pressable
      onPress={() => (onPress ? onPress() : href ? router.push(href as any) : undefined)}
      style={({ pressed }) => [styles.second, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {icon}
      <Text style={styles.secondTxt}>{label}</Text>
    </Pressable>
  );
}

export function TextLink({ label, onPress, href, danger }: { label: string; onPress?: () => void; href?: string; danger?: boolean }) {
  return (
    <Pressable
      onPress={() => (onPress ? onPress() : href ? router.push(href as any) : undefined)}
      style={styles.link}
      accessibilityRole="link"
      accessibilityLabel={label}
    >
      <Text style={[styles.linkTxt, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

export function SumRow({ k, v, strong, good }: { k: string; v: string; strong?: boolean; good?: boolean }) {
  return (
    <View style={styles.sumRow}>
      <Text style={[styles.sumK, strong && styles.sumStrong, good && styles.good]}>{k}</Text>
      <Text style={[styles.sumV, strong && styles.sumStrong, good && styles.good]}>{v}</Text>
    </View>
  );
}

export function OrderLine({ qty, name, amount, extra }: { qty: number; name: string; amount: string; extra?: string }) {
  return (
    <View style={styles.line}>
      <View style={styles.lineTop}>
        <Text style={styles.lineName} numberOfLines={2}>
          {qty} × {name}
        </Text>
        <View style={styles.leader} />
        <Text style={styles.lineAmt}>{amount}</Text>
      </View>
      {extra ? <Text style={styles.lineExtra}>{extra}</Text> : null}
    </View>
  );
}

export const guestStyles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: "700", color: colors.ink, marginBottom: 6 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.controlLine,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  muted: { fontSize: 13, lineHeight: 18, color: MENU.soft },
  body: { fontSize: 15, lineHeight: 21, color: colors.ink },
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: MENU.table },
  column: { flex: 1, width: "100%", maxWidth: 560, alignSelf: "center" },
  scroll: { padding: 14, paddingBottom: 32, gap: 12 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, alignSelf: "flex-start" },
  backTxt: { fontSize: 15, fontWeight: "700", color: colors.ink },
  kicker: { fontSize: 12, fontWeight: "700", letterSpacing: 1.2, color: MENU.soft, textTransform: "uppercase" },
  title: { fontFamily: MENU.serif, fontSize: 28, lineHeight: 34, fontWeight: "700", color: colors.ink, marginTop: -6 },
  paper: {
    backgroundColor: MENU.paper,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: MENU.edge,
    padding: 16,
    gap: 10,
  },
  paperHead: { fontFamily: MENU.serif, fontSize: 18, fontWeight: "700", color: colors.ink },
  footer: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, backgroundColor: MENU.table, borderTopWidth: StyleSheet.hairlineWidth, borderColor: "#CFC5B4" },
  main: { minHeight: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, paddingVertical: 8 },
  mainLabel: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", maxWidth: "100%" },
  mainTxt: { color: colors.white, fontSize: 17, fontWeight: "800", textAlign: "center", flexShrink: 1 },
  mainSub: { color: "rgba(255,255,255,0.85)", fontSize: 12.5, marginTop: 2, textAlign: "center" },
  second: {
    flexDirection: "row",
    gap: 8,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    backgroundColor: MENU.paper,
  },
  secondTxt: { fontSize: 15, fontWeight: "700", color: colors.ink },
  link: { minHeight: 44, justifyContent: "center", paddingHorizontal: 6 },
  linkTxt: { fontSize: 14.5, fontWeight: "700", color: colors.ink, textDecorationLine: "underline" },
  sumRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  sumK: { fontSize: 15, color: MENU.soft },
  sumV: { fontSize: 15, color: colors.ink, fontWeight: "600" },
  sumStrong: { fontFamily: MENU.serif, fontSize: 20, fontWeight: "700", color: colors.ink },
  good: { color: colors.ready, fontWeight: "700" },
  line: { paddingVertical: 4 },
  lineTop: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  lineName: { fontFamily: MENU.serif, fontSize: 16, fontWeight: "700", color: colors.ink, flexShrink: 1 },
  leader: { flex: 1, borderBottomWidth: 1, borderStyle: "dotted", borderColor: MENU.leader, marginBottom: 5, minWidth: 12 },
  lineAmt: { fontSize: 15, fontWeight: "700", color: colors.ink },
  lineExtra: { fontSize: 13, color: MENU.soft, marginTop: 2 },
});
