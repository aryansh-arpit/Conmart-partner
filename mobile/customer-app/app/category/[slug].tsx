import { type Category, type ProductPage, type ProductSort } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Badge, Button, Card, Loading, Muted, Price, Screen, errorText, param } from "@/src/ui";

const SORTS: { id: ProductSort; label: string }[] = [
  { id: "relevance", label: "Relevance" },
  { id: "price_asc", label: "Price ↑" },
  { id: "price_desc", label: "Price ↓" },
  { id: "name", label: "Name" },
];

export default function CategoryScreen() {
  const params = useLocalSearchParams<{ slug?: string; name?: string }>();
  const slug = param(params.slug);
  const hintedName = param(params.name);
  const navigation = useNavigation();
  const router = useRouter();
  const { city } = useSession();
  const [sort, setSort] = useState<ProductSort>("relevance");
  const [brand, setBrand] = useState("");
  const [inStock, setInStock] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<ProductPage | null>(null);
  const [known, setKnown] = useState<Category | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: known?.name || hintedName || "Products" });
  }, [navigation, known?.name, hintedName]);

  useEffect(() => {
    setPageNumber(1);
  }, [slug, sort, brand, inStock, city.slug]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const categories = await api.listCategories(city.slug);
        const match = categories.find((category) => category.slug === slug) ?? null;
        const next = await api.listProducts({
          citySlug: city.slug,
          categorySlug: match ? slug : undefined,
          q: match ? undefined : hintedName || slug,
          sort,
          brand: brand || undefined,
          inStock: inStock || undefined,
          page: pageNumber,
          pageSize: 20,
        });
        if (!active) return;
        setKnown(match);
        setPage(next);
        setError(null);
      } catch (cause) {
        if (active) setError(errorText(cause));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [slug, hintedName, sort, brand, inStock, pageNumber, city.slug]);

  const from = page && page.total ? (page.page - 1) * page.pageSize + 1 : 0;
  const to = page ? Math.min(page.page * page.pageSize, page.total) : 0;

  return (
    <Screen>
      <Muted>
        {city.name} prices. {page ? `Showing ${from}–${to} of ${page.total}` : "Loading the list…"}
      </Muted>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {SORTS.map((item) => (
          <Pressable key={item.id} onPress={() => setSort(item.id)}>
            <Badge label={item.label} tone={sort === item.id ? "coral" : "steel"} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Pressable onPress={() => setBrand("")}>
          <Badge label="All brands" tone={brand ? "steel" : "teal"} />
        </Pressable>
        {(page?.brands ?? []).map((item) => (
          <Pressable key={item} onPress={() => setBrand(item)}>
            <Badge label={item} tone={brand === item ? "teal" : "steel"} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: colors.ink, fontWeight: "700" }}>In stock only</Text>
        <Switch value={inStock} onValueChange={setInStock} trackColor={{ true: colors.teal, false: colors.line }} />
      </View>
      {loading ? <Loading /> : null}
      {error ? <Muted>{error}</Muted> : null}
      {page?.items.map((product) => (
        <Pressable key={product.slug} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}>
          <Card>
            <Text style={{ color: colors.steel, fontSize: 12 }}>{product.brand}</Text>
            <Text style={{ color: colors.ink, fontWeight: "800" }}>{product.title}</Text>
            <Price paise={product.pricePaise} compare={product.comparePaise} />
            <Muted>{product.inStock ? "In stock" : "Out of stock"} · {product.unit}</Muted>
          </Card>
        </Pressable>
      ))}
      {!loading && page && !page.items.length ? <Muted>Nothing matched those filters.</Muted> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button label="Previous" tone="ghost" disabled={!page || page.page <= 1} onPress={() => setPageNumber((value) => Math.max(1, value - 1))} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="Next" tone="ghost" disabled={!page || page.page * page.pageSize >= page.total} onPress={() => setPageNumber((value) => value + 1)} />
        </View>
      </View>
    </Screen>
  );
}
