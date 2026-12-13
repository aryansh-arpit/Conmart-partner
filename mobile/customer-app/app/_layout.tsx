import "react-native-gesture-handler";
import { colors } from "@conmart/shared";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SessionProvider } from "@/src/session";

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.teal },
          headerTintColor: colors.white,
          headerTitleStyle: { fontWeight: "700" },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="city" options={{ title: "City & pincode" }} />
        <Stack.Screen name="categories" options={{ title: "Categories" }} />
        <Stack.Screen name="category/[slug]" options={{ title: "Products" }} />
        <Stack.Screen name="product/[slug]" options={{ title: "Product" }} />
        <Stack.Screen name="checkout" options={{ title: "Checkout" }} />
        <Stack.Screen name="login" options={{ title: "Login" }} />
        <Stack.Screen name="request" options={{ title: "Custom quote" }} />
        <Stack.Screen name="orders/[id]" options={{ title: "Track order" }} />
      </Stack>
    </SessionProvider>
  );
}
