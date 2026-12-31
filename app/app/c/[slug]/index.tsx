import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MENU } from "@/components/RealMenu";
import { Loading } from "@/components/ui";
import { padTable } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { colors } from "@/lib/theme";

/** A cafe's menu link with no table in it: the guest picks their table first. */
export default function PickTable() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = String(params.slug || "");
  const { cafe, cafeSlug, ready, loadCafe, lang } = useStore();
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      // Wait for the stored cafe bootstrap. Otherwise its later default-slug
      // request can supersede a cold QR navigation to a different cafe.
      if (!ready) return;
      let alive = true;
      setLoading(true);
      void (async () => {
        await loadCafe(slug);
        if (alive) setLoading(false);
      })();
      return () => {
        alive = false;
      };
    }, [ready, slug, loadCafe]),
  );

  if (!ready || loading || cafeSlug !== slug) return <Loading />;
  const accent = cafe.accentColor || colors.gold;
  const tables = Array.from({ length: Math.max(1, cafe.tableCount || 1) }, (_, i) => i + 1);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.paper}>
          <Text style={styles.name}>{cafe.name}</Text>
          {cafe.tagline ? <Text style={styles.tag}>{cafe.tagline}</Text> : null}
          <Text style={styles.ask}>{lang === "hi" ? "आप किस टेबल पर हैं?" : "Which table are you at?"}</Text>
          <View style={styles.grid}>
            {tables.map((n) => (
              <Pressable
                key={n}
                onPress={() => router.replace(`/c/${slug}/t/${padTable(String(n))}` as any)}
                style={[styles.table, { borderColor: accent }]}
                accessibilityRole="button"
                accessibilityLabel={`${t(lang, "table")} ${n}`}
              >
                <Text style={[styles.tableTxt, { color: accent }]}>{n}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.hint}>
            {lang === "hi" ? "नंबर टेबल पर लगे QR कोड के पास लिखा है।" : "The number is printed next to the QR code on your table."}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: MENU.table },
  body: { flexGrow: 1, padding: 16, alignItems: "center", justifyContent: "center" },
  paper: { width: "100%", maxWidth: 520, backgroundColor: MENU.paper, borderRadius: 6, padding: 28, alignItems: "center" },
  name: { fontFamily: MENU.serif, fontSize: 30, fontWeight: "600", color: colors.ink, textAlign: "center" },
  tag: { fontFamily: MENU.serif, fontStyle: "italic", fontSize: 15, color: MENU.soft, textAlign: "center", marginTop: 6 },
  ask: { fontSize: 17, fontWeight: "700", color: colors.ink, marginTop: 28, marginBottom: 16, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center" },
  table: { width: 64, height: 64, borderRadius: 32, borderWidth: 1.5, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  tableTxt: { fontFamily: MENU.serif, fontSize: 22, fontWeight: "700" },
  hint: { fontSize: 13, color: MENU.soft, textAlign: "center", marginTop: 20 },
});
