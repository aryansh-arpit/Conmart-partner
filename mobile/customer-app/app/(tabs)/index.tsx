import { HINGLISH_SUGGEST_CHIPS, categoryImageFor, noticeText, pinSummary, stockLine, type CategoryCard, type ProductCard } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Badge, Banner, Card, Loading, Muted, Price, ProductImage, Screen, errorText } from "@/src/ui";
import { colors } from "@conmart/shared";

export default function HomeScreen() {
  const { city, pin, health, fallback, acceptOrders, orderMessage, ready } = useSession();
  const router = useRouter();
  const [categories, setCategories] = useState<CategoryCard[]>([]);
  const [featured, setFeatured] = useState<ProductCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    setLoading(true);
    void Promise.all([api.categories(), api.catalog({ city: city.slug, limit: 4, offset: 0 })])
      .then(([nextCategories, page]) => {
        if (!active) return;
        setCategories(nextCategories);
        setFeatured(page.products);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [city.slug, ready]);

  return (
    <Screen>
      <Card>
        <Text style={{ color: colors.teal, fontWeight: "800", letterSpacing: 0.4 }}>SITE PAR, TIME PAR</Text>
        <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{city.storeTitle}</Text>
        <Text style={{ color: colors.ink, fontSize: 16 }}>{city.locality}</Text>
        <Badge label={city.enabled ? city.badge : "Not open yet"} tone={city.enabled ? "teal" : "coral"} />
        <Muted>{pin?.status === "ok" ? pinSummary(pin) : noticeText(city)}</Muted>
        <Muted>{stockLine(city)}</Muted>
      </Card>
      {!acceptOrders ? (
        <Banner>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Ordering is paused</Text>
          <Muted>{orderMessage}</Muted>
        </Banner>
      ) : null}
      {fallback ? (
        <Banner tone="mint">
          <Muted>Search uses the live Conmart site. Cart, catalog, and login stay on this phone until the v1 API is published.</Muted>
        </Banner>
      ) : null}
      <Pressable accessibilityRole="search" onPress={() => router.push("/search")} style={{ backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14 }}>
        <Text style={{ color: colors.steel }}>Search cement, sariya, nal, putty…</Text>
      </Pressable>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {HINGLISH_SUGGEST_CHIPS.map((chip) => (
          <Pressable key={chip} onPress={() => router.push({ pathname: "/search", params: { q: chip } })} style={{ backgroundColor: colors.white, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ color: colors.teal, fontWeight: "700" }}>{chip}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ fontWeight: "800", fontSize: 18, color: colors.ink }}>Shop by category</Text>
        <Pressable onPress={() => router.navigate("/(tabs)/categories")}>
          <Text style={{ color: colors.coral, fontWeight: "700" }}>See all</Text>
        </Pressable>
      </View>
      {loading ? <Loading /> : null}
      {error ? <Muted>{error}</Muted> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {categories.map((category) => (
          <Pressable
            key={category.slug}
            onPress={() => router.push({ pathname: "/category/[slug]", params: { slug: category.slug, name: category.name } })}
            style={{ width: "48%", backgroundColor: colors.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: colors.line, gap: 4 }}
          >
            <ProductImage uri={category.image ?? categoryImageFor(category.slug)} height={84} radius={10} />
            <Text style={{ color: colors.ink, fontWeight: "800" }}>{category.name}</Text>
            <Muted>{category.count} items</Muted>
          </Pressable>
        ))}
      </View>
      <Text style={{ fontWeight: "800", fontSize: 18, color: colors.ink }}>On the floor</Text>
      {featured.map((product) => (
        <Pressable key={product.slug} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}>
          <Card>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <ProductImage uri={product.image} size={72} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.steel, fontSize: 12 }}>{product.brand}</Text>
                <Text style={{ color: colors.ink, fontWeight: "700" }} numberOfLines={3}>{product.name}</Text>
                <Price paise={product.pricePaise} compare={product.comparePaise} />
              </View>
            </View>
          </Card>
        </Pressable>
      ))}
      <Pressable onPress={() => router.push("/request")}>
        <Card>
          <Text style={{ color: colors.coral, fontWeight: "800" }}>Need a size we don't list?</Text>
          <Muted>Send a custom quote with size, quantity, and a note for the city desk.</Muted>
        </Card>
      </Pressable>
      <Muted>
        {health?.ok
          ? `Live catalog · ${health.products ?? "—"} products on ${health.service ?? "conmart"}`
          : health?.error
            ? "Store status is unavailable right now. Search will retry when you open it."
            : "Checking the store…"}
      </Muted>
      <Muted>Genuine brands · GST invoice · Site delivery</Muted>
    </Screen>
  );
}
