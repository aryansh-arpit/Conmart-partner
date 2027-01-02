import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "@/src/session";

export type NavKey = "index" | "categories" | "search" | "cart" | "orders";

const ITEMS: { key: NavKey; label: string; icon: string; href: string }[] = [
  { key: "index", label: "Home", icon: "🏠", href: "/(tabs)" },
  { key: "categories", label: "Categories", icon: "🧱", href: "/(tabs)/categories" },
  { key: "search", label: "Search", icon: "🔍", href: "/(tabs)/search" },
  { key: "cart", label: "Cart", icon: "🛒", href: "/(tabs)/cart" },
  { key: "orders", label: "Orders", icon: "📦", href: "/(tabs)/orders" },
];

export function BottomNav({ active, onSelect }: { active?: string; onSelect?: (key: NavKey) => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { cart } = useSession();
  const count = cart?.lines.reduce((sum, item) => sum + item.qty, 0) ?? 0;
  return (
    <View style={{ flexDirection: "row", backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 8) }}>
      {ITEMS.map((item) => {
        const on = item.key === active;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            onPress={() => (onSelect ? onSelect(item.key) : router.navigate(item.href as never))}
            style={{ flex: 1, alignItems: "center", gap: 2 }}
          >
            <View>
              <Text style={{ fontSize: 20, opacity: on ? 1 : 0.6 }}>{item.icon}</Text>
              {item.key === "cart" && count > 0 ? (
                <View style={{ position: "absolute", top: -4, right: -12, backgroundColor: colors.coral, borderRadius: 9, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
                  <Text style={{ color: colors.white, fontSize: 11, fontWeight: "800" }}>{count > 99 ? "99+" : count}</Text>
                </View>
              ) : null}
            </View>
            <Text style={{ fontSize: 11, fontWeight: on ? "800" : "600", color: on ? colors.coral : colors.steel }}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
