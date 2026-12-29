import { Redirect, useFocusEffect } from "expo-router";
import Head from "expo-router/head";
import { useCallback, useEffect } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { MotionView, softFade, softFadeUp } from "@/components/motion";
import { Banner, BrandMark, Btn, Kicker, Loading, Screen } from "@/components/ui";
import {
  isCustomerApp,
  isOwnerApp,
  isStaffApp,
} from "@/lib/appRole";
import { trackPageview } from "@/lib/google";
import { useStore } from "@/lib/store";
import { colors, fonts, shadow } from "@/lib/theme";

const STEPS = [
  {
    n: "01",
    title: "Print table QRs",
    body: "One code per table. Tape it down. Guests scan with the camera they already have — no app to install.",
  },
  {
    n: "02",
    title: "Add your menu",
    body: "Categories, photos, prices, prep times, veg tags. Change a flat white at 2pm and every table sees it.",
  },
  {
    n: "03",
    title: "Guests order & pay",
    body: "Tickets land on the staff board. Payment follows the café’s settings. Staff see the order on their board.",
  },
];

export default function Landing() {
  return (
    <>
      {isCustomerApp() ? <Head><title>Cafes — QR menus and table ordering</title><link rel="canonical" href="https://cafes.kedialabs.com/" /></Head> : null}
      <LandingContent />
    </>
  );
}
function LandingContent() {
  const { width } = useWindowDimensions();
  const { ready, cafeList, apiOnline, refreshCafeList } = useStore();

  useEffect(() => {
    trackPageview("/", "Cafes landing");
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshCafeList();
    }, [refreshCafeList]),
  );

  // Staff/owner: never render customer demo landing (OPEN TABLE 4 / DEMO CAFÉS).
  // APP_ROLE is baked at build time; Redirect avoids a customer-UI flash on /.
  if (isStaffApp()) return <Redirect href={"/staff" as any} />;
  if (isOwnerApp()) return <Redirect href={"/owner" as any} />;

  if (!ready) return <Loading />;
  if (!isCustomerApp()) return null;

  const demo = cafeList.find((c) => c.slug === "velvet-bean");
  const demoSlug = demo?.slug || "velvet-bean";
  const demoHref = (`/c/${demoSlug}/t/04`) as any;
  const demoLabel = apiOnline ? "Explore demo menu" : "View café menu";

  return (
    <Screen maxWidth={980}>
      <MotionView entering={softFade(0)} style={styles.top}>
        <BrandMark />
        <Kicker color={colors.goldText}>For independent cafés</Kicker>
      </MotionView>

      {!apiOnline ? (
        <View style={{ marginBottom: 12 }}>
          <Banner kind="err">
            Connection unavailable. Ordering is paused until the café can be reached.
          </Banner>
        </View>
      ) : null}

      <MotionView entering={softFade(80)} style={styles.hero}>
        <Text accessibilityRole="header" style={[styles.headline, width < 480 && {fontSize: 34, lineHeight: 40}]}>A better way to order at the table.</Text>
        <Text style={styles.lede}>
          Scan your table QR, explore the menu, place an order and pay according to the café’s payment settings.
        </Text>
      </MotionView>

      <MotionView entering={softFade(160)} style={styles.ctaRow}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Btn label={demoLabel} href={demoHref} variant="gold" pressScale />
        </View>

      </MotionView>

      <View style={styles.steps}>
        {STEPS.map((s, i) => (
          <MotionView
            key={s.n}
            entering={softFadeUp(240 + i * 90)}
            style={[styles.step, shadow.card]}
          >
            <Text style={styles.num}>{s.n}</Text>
            <Text style={styles.stepTitle}>{s.title}</Text>
            <Text style={styles.stepBody}>{s.body}</Text>
          </MotionView>
        ))}
      </View>

      <MotionView entering={softFade(520)} style={styles.note}>
        <Text style={styles.noteTitle}>Run your cafe</Text>
        <View style={styles.noteRow}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Btn label="Staff screen" href={"/staff" as any} variant="outline" />
          </View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Btn label="Owner setup" href={"/owner" as any} variant="outline" />
          </View>
        </View>
      </MotionView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 28 },
  hero: { marginBottom: 20, gap: 10 },
  headline: {
    fontFamily: fonts.serif,
    fontSize: 46,
    lineHeight: 48,
    fontWeight: "800",
    letterSpacing: -0.4,
    color: colors.ink,
  },
  lede: { fontSize: 17, lineHeight: 26, color: colors.muted, maxWidth: 640 },
  ctaRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 28 },
  steps: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 20 },
  step: {
    flexGrow: 1,
    flexBasis: 260,
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 18,
    gap: 8,
  },
  num: { fontSize: 12, fontWeight: "800", letterSpacing: 2, color: colors.goldText },
  stepTitle: { fontSize: 16, fontWeight: "800", letterSpacing: 0.8, color: colors.ink },
  stepBody: { fontSize: 14, lineHeight: 21, color: colors.muted },
  note: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    padding: 18,
    marginBottom: 24,
    gap: 12,
  },
  noteTitle: { fontSize: 16, fontWeight: "800", color: colors.ink },
  noteRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
});
