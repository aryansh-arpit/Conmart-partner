import { type ProductCard } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Switch, Text, TextInput, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { BottomNav } from "@/src/nav";
import { Button, Card, Loading, Muted, Price, ProductImage, Screen, errorText, param } from "@/src/ui";

const PAGE = 20;

export default function CategoryScreen() {
  const params = useLocalSearchParams<{ slug?: string; name?: string }>();
  const slug = param(params.slug);
  const hintedName = param(params.name);
  const navigation = useNavigation();
  const router = useRouter();
  const { city } = useSession();
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [inStock, setInStock] = useState(false);
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<ProductCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: hintedName || "Products" });
  }, [navigation, hintedName]);

  useEffect(() => {
    setOffset(0);
  }, [slug, submitted, city.slug]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api
      .catalog({ city: city.slug, category: slug, q: submitted || undefined, limit: PAGE, offset })
      .then((page) => {
        if (!active) return;
        setItems(page.products);
        setError(null);
        if (page.products[0]?.name && !hintedName) navigation.setOptions({ title: hintedName || slug });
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
  }, [slug, hintedName, submitted, offset, city.slug, navigation]);

  const visible = inStock ? items.filter((item) => item.qty > 0) : items;

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <Muted>
        {city.name} prices. Showing {offset + 1}–{offset + visible.length}. The catalog API pages with limit and offset.
      </Muted>
      <TextInput
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => setSubmitted(query.trim())}
        placeholder="Filter this category"
        placeholderTextColor={colors.steel}
        style={{ minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, paddingHorizontal: 12, color: colors.ink }}
      />
      <Button label="Apply search" tone="ghost" onPress={() => setSubmitted(query.trim())} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: colors.ink, fontWeight: "700" }}>In stock on this page</Text>
        <Switch value={inStock} onValueChange={setInStock} trackColor={{ true: colors.teal, false: colors.line }} />
      </View>
      {loading ? <Loading /> : null}
      {error ? <Muted>{error}</Muted> : null}
      {visible.map((product) => (
        <Pressable key={product.slug} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}>
          <Card>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <ProductImage uri={product.image} size={72} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.steel, fontSize: 12 }}>{product.brand}</Text>
                <Text style={{ color: colors.ink, fontWeight: "800" }} numberOfLines={3}>{product.name}</Text>
                <Price paise={product.pricePaise} compare={product.comparePaise} />
                <Muted>{product.qty > 0 ? `${product.qty} in stock` : "Out of stock"}</Muted>
              </View>
            </View>
          </Card>
        </Pressable>
      ))}
      {!loading && !visible.length ? <Muted>Nothing matched those filters.</Muted> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button label="Previous" tone="ghost" disabled={offset <= 0} onPress={() => setOffset((value) => Math.max(0, value - PAGE))} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="Next" tone="ghost" disabled={items.length < PAGE} onPress={() => setOffset((value) => value + PAGE)} />
        </View>
      </View>
    </Screen>
    <BottomNav active="categories" />
    </View>
  );
}
