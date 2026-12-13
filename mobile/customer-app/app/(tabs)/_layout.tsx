import { colors } from "@conmart/shared";
import { Tabs, useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { useSession } from "@/src/session";

function CityButton() {
  const { city } = useSession();
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push("/city")} style={{ paddingRight: 12 }}>
      <Text style={{ color: colors.white, fontWeight: "700" }}>{city.name}</Text>
    </Pressable>
  );
}

export default function TabLayout() {
  const { cart } = useSession();
  const count = cart?.lines.reduce((sum, item) => sum + item.qty, 0) ?? 0;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.teal },
        headerTintColor: colors.white,
        headerTitleStyle: { fontWeight: "700" },
        tabBarActiveTintColor: colors.coral,
        tabBarInactiveTintColor: colors.steel,
        tabBarStyle: { backgroundColor: colors.white, borderTopColor: colors.line },
        headerRight: () => <CityButton />,
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="search" options={{ title: "Search" }} />
      <Tabs.Screen name="cart" options={{ title: "Cart", tabBarBadge: count > 0 ? count : undefined }} />
      <Tabs.Screen name="orders" options={{ title: "Orders" }} />
    </Tabs>
  );
}
