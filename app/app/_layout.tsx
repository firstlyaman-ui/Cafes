import { Stack } from "expo-router";
import Head from "expo-router/head";
import { StatusBar } from "expo-status-bar";

import { RoleGuard } from "@/components/RoleGuard";
import { StoreProvider } from "@/lib/store";
import { colors } from "@/lib/theme";

export const unstable_settings = {
  initialRouteName: "index",
};

export default function RootLayout() {
  return (
    <StoreProvider>
      <Head><title>Cafes — QR menus and table ordering</title></Head>
      <StatusBar style="dark" />
      <RoleGuard>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
            animation: "fade",
          }}
        />
      </RoleGuard>
    </StoreProvider>
  );
}
