import { colors } from "@conmart/shared";
import { Tabs, useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { useSession } from "@/src/session";
import { BottomNav } from "@/src/nav";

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
  return (
    <Tabs
      tabBar={(props) => (
        <BottomNav active={props.state.routes[props.state.index]?.name} />
      )}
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
      <Tabs.Screen name="categories" options={{ title: "Categories" }} />
      <Tabs.Screen name="search" options={{ title: "Search" }} />
      <Tabs.Screen name="cart" options={{ title: "Cart" }} />
      <Tabs.Screen name="orders" options={{ title: "Orders" }} />
    </Tabs>
  );
}
