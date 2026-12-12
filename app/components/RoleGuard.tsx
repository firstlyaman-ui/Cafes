import { usePathname } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";

import { IS_LEGACY_FORWARDER, forwardUrl } from "@/lib/appRole";
import { colors } from "@/lib/theme";
import { Btn } from "./ui";

/**
 * CafeQred is one site now: guest menu, /staff and /owner on one address.
 * The old staff and owner addresses still build this app with their old
 * role; they forward each visitor to the same page on the one site.
 */
export function RoleGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    if (!IS_LEGACY_FORWARDER || typeof window === "undefined") return;
    const target = forwardUrl(window.location.pathname, window.location.search);
    // Never loop if the one site's address points back here by mistake.
    if (!target.startsWith(window.location.origin + "/")) window.location.replace(target);
  }, []);

  if (!IS_LEGACY_FORWARDER) return <>{children}</>;

  const target = forwardUrl(pathname || "/");
  return (
    <View style={styles.wrap}>
      <Text style={styles.k}>CAFEQRED</Text>
      <Text style={styles.h}>CafeQred has moved</Text>
      <Text style={styles.body}>
        Guest menu, staff board and owner setup are now on one site. Taking you there now.
      </Text>
      <View style={{ gap: 10, marginTop: 16, width: "100%", maxWidth: 360 }}>
        <Btn
          label="Open CafeQred"
          onPress={() => {
            if (typeof window !== "undefined") window.location.replace(target);
          }}
          variant="gold"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  k: { fontSize: 11, fontWeight: "800", letterSpacing: 2, color: colors.gold },
  h: { fontSize: 26, fontWeight: "800", color: colors.ink, marginTop: 10, textAlign: "center" },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted, marginTop: 10, textAlign: "center", maxWidth: 420 },
});
