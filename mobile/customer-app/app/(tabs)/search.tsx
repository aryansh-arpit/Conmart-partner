import { HINGLISH_SUGGEST_CHIPS, type SearchResult } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, TextInput, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Card, Loading, Muted, Price, Screen, errorText, param } from "@/src/ui";

export default function SearchScreen() {
  const params = useLocalSearchParams<{ q?: string }>();
  const router = useRouter();
  const { city } = useSession();
  const [query, setQuery] = useState(param(params.q));
  const [data, setData] = useState<SearchResult>({ source: "empty", city: null, categories: [], products: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const incoming = param(params.q);
    if (incoming) setQuery(incoming);
  }, [params.q]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setData({ source: "empty", city: null, categories: [], products: [] });
      setError(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      void api
        .search(q, city.slug)
        .then((next) => {
          if (!active) return;
          setData(next);
          setError(null);
        })
        .catch((cause: unknown) => {
          if (active) setError(errorText(cause));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 280);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, city.slug]);

  return (
    <Screen>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search cement, sariya, nal, putty…"
        placeholderTextColor={colors.steel}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, paddingHorizontal: 12, color: colors.ink, fontSize: 16 }}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {HINGLISH_SUGGEST_CHIPS.map((chip) => (
          <Pressable key={chip} onPress={() => setQuery(chip)} style={{ backgroundColor: query.trim().toLowerCase() === chip ? colors.teal : colors.white, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ color: query.trim().toLowerCase() === chip ? colors.white : colors.teal, fontWeight: "700" }}>{chip}</Text>
          </Pressable>
        ))}
      </View>
      <Muted>
        {data.source === "v1" ? `Phase 2 search for ${city.name}` : data.source === "suggest" ? `Live suggestions for ${city.name}` : `Suggestions for ${city.name}`}
      </Muted>
      {loading ? <Loading /> : null}
      {error ? <Muted>{error}</Muted> : null}
      {data.categories.map((category) => (
        <Pressable key={category.slug} onPress={() => router.push({ pathname: "/category/[slug]", params: { slug: category.slug, name: category.name } })}>
          <Card>
            <Text style={{ color: colors.teal, fontWeight: "800" }}>Category</Text>
            <Text style={{ color: colors.ink, fontWeight: "700" }}>{category.name}</Text>
          </Card>
        </Pressable>
      ))}
      {data.products.map((product) => (
        <Pressable
          key={`${product.id}-${product.slug}`}
          onPress={() =>
            router.push({
              pathname: "/product/[slug]",
              params: {
                slug: product.slug,
                title: product.title,
                brand: product.brand,
                pricePaise: String(product.pricePaise),
                comparePaise: product.comparePaise == null ? "" : String(product.comparePaise),
                image: product.image ?? "",
                category: product.categoryName,
              },
            })
          }
        >
          <Card>
            <View style={{ flexDirection: "row", gap: 12 }}>
              {product.image ? <Image source={{ uri: product.image }} style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: colors.mint }} /> : <View style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: colors.mint }} />}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: colors.steel, fontSize: 12 }}>{product.brand || product.categoryName}</Text>
                <Text style={{ color: colors.ink, fontWeight: "700" }}>{product.title}</Text>
                <Price paise={product.pricePaise} compare={product.comparePaise} />
              </View>
            </View>
          </Card>
        </Pressable>
      ))}
      {!loading && query.trim() && !error && !data.categories.length && !data.products.length ? <Muted>No matches for “{query.trim()}”.</Muted> : null}
    </Screen>
  );
}
