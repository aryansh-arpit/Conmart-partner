import { loadSummary, type Product, type ProductVariant } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Badge, Button, Card, Loading, Muted, Price, Screen, errorText, param } from "@/src/ui";

function fromSearch(slug: string, params: { title?: string; brand?: string; pricePaise?: string; comparePaise?: string; image?: string; category?: string }): Product | null {
  const title = param(params.title);
  if (!title) return null;
  const pricePaise = Number(param(params.pricePaise)) || 0;
  const compareRaw = param(params.comparePaise);
  const image = param(params.image) || null;
  const variant: ProductVariant = {
    id: `${slug}-live`,
    sku: slug,
    name: "Listed price",
    size: "Listed price",
    unit: "piece",
    pricePaise,
    comparePaise: compareRaw ? Number(compareRaw) : null,
    weightKg: 1,
    inStock: true,
  };
  return {
    id: slug,
    slug,
    title,
    brand: param(params.brand),
    categorySlug: "",
    categoryName: param(params.category),
    summary: "Price from live search for this city. Weight is confirmed when the product API is published.",
    image,
    images: image ? [image] : [],
    specs: [
      { label: "Brand", value: param(params.brand) || "Conmart" },
      { label: "Category", value: param(params.category) || "Catalog" },
    ],
    gstRateBps: 1800,
    madeToOrder: false,
    variants: [variant],
  };
}

export default function ProductScreen() {
  const params = useLocalSearchParams<{ slug?: string; title?: string; brand?: string; pricePaise?: string; comparePaise?: string; image?: string; category?: string }>();
  const slug = param(params.slug);
  const titleParam = param(params.title);
  const brandParam = param(params.brand);
  const priceParam = param(params.pricePaise);
  const compareParam = param(params.comparePaise);
  const imageParam = param(params.image);
  const categoryParam = param(params.category);
  const navigation = useNavigation();
  const router = useRouter();
  const { city, refreshCart } = useSession();
  const [product, setProduct] = useState<Product | null>(null);
  const [variantId, setVariantId] = useState("");
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api
      .getProduct(slug, city.slug)
      .then((next) => {
        if (!active) return;
        const resolved =
          next ??
          fromSearch(slug, {
            title: titleParam,
            brand: brandParam,
            pricePaise: priceParam,
            comparePaise: compareParam,
            image: imageParam,
            category: categoryParam,
          });
        setProduct(resolved);
        setVariantId(resolved?.variants.find((item) => item.inStock)?.id ?? resolved?.variants[0]?.id ?? "");
        setError(resolved ? null : "This product is not in the catalog yet.");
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
  }, [slug, city.slug, titleParam, brandParam, priceParam, compareParam, imageParam, categoryParam]);

  useEffect(() => {
    navigation.setOptions({ title: product?.title ?? "Product" });
  }, [navigation, product?.title]);

  const variant = product?.variants.find((item) => item.id === variantId) ?? product?.variants[0];

  async function add() {
    if (!product || !variant || !variant.inStock) return;
    setNotice(null);
    try {
      await api.addCartItem({
        slug: product.slug,
        title: product.title,
        brand: product.brand,
        image: product.image,
        variantId: variant.id,
        variantName: variant.name,
        unit: variant.unit,
        qty,
        unitPricePaise: variant.pricePaise,
        weightKg: variant.weightKg,
        gstRateBps: product.gstRateBps,
        citySlug: city.slug,
      });
      await refreshCart();
      setNotice("Added to cart.");
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  if (loading) return <Loading />;
  if (!product || !variant) {
    return (
      <Screen>
        <Muted>{error ?? "This product is not in the catalog yet."}</Muted>
      </Screen>
    );
  }

  return (
    <Screen>
      {product.image ? (
        <Image source={{ uri: product.image }} style={{ width: "100%", height: 220, borderRadius: 14, backgroundColor: colors.mint }} />
      ) : (
        <View style={{ height: 160, borderRadius: 14, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: colors.teal, fontWeight: "800" }}>{product.brand || "Conmart"}</Text>
        </View>
      )}
      <Text style={{ color: colors.steel }}>{product.brand}</Text>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{product.title}</Text>
      <Badge label={`${city.name} price`} />
      <Price paise={variant.pricePaise} compare={variant.comparePaise} />
      <Muted>{product.summary}</Muted>
      <Muted>Prices include GST ({product.gstRateBps / 100}%).</Muted>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {product.variants.map((item) => (
          <Pressable key={item.id} onPress={() => setVariantId(item.id)}>
            <Badge label={`${item.size}${item.inStock ? "" : " · out"}`} tone={item.id === variant.id ? "coral" : "steel"} />
          </Pressable>
        ))}
      </View>
      <Card>
        {product.specs.map((spec) => (
          <Text key={spec.label} style={{ color: colors.ink }}>
            <Text style={{ fontWeight: "700" }}>{spec.label}: </Text>
            {spec.value}
          </Text>
        ))}
      </Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ width: 64 }}>
          <Button label="−" tone="ghost" onPress={() => setQty((value) => Math.max(1, value - 1))} />
        </View>
        <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>{qty}</Text>
        <View style={{ width: 64 }}>
          <Button label="+" tone="ghost" onPress={() => setQty((value) => Math.min(999, value + 1))} />
        </View>
        <Muted>{variant.unit}</Muted>
      </View>
      <Muted>{loadSummary(qty, variant.unit, variant.weightKg)}</Muted>
      {product.madeToOrder ? (
        <Button label="Request a quote" onPress={() => router.push({ pathname: "/request", params: { item: product.title } })} />
      ) : (
        <Button label={variant.inStock ? "Add to cart" : "Out of stock"} disabled={!variant.inStock} onPress={() => void add()} />
      )}
      {notice ? <Muted>{notice}</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
    </Screen>
  );
}
