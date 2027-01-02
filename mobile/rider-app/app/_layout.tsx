import "react-native-gesture-handler";
import { colors } from "@conmart/shared";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { RiderProvider } from "@/src/session";

export default function RootLayout() {
  return (
    <RiderProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.teal },
          headerTintColor: colors.white,
          headerBackButtonDisplayMode: "minimal",
          headerTitleStyle: { fontWeight: "700" },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: "Shift" }} />
        <Stack.Screen name="login" options={{ title: "Rider login" }} />
        <Stack.Screen name="order/[id]" options={{ title: "Order" }} />
        <Stack.Screen name="pod/[id]" options={{ title: "Proof of delivery" }} />
      </Stack>
    </RiderProvider>
  );
}
