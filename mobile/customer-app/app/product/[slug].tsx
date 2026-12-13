import { formatWeight, vehicleForLoadKg, vehicleLabel, type ProductDetail, type VariantView } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Badge, Button, Card, Loading, Muted, Price, Screen, errorText, param } from "@/src/ui";

function hashId(slug: string): number {
  let hash = 0;
  for (const char of slug) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return (hash % 900000) + 10000;
}

function previewProduct(slug: string, params: { title: string; brand: string; pricePaise: string; comparePaise: string; image: string; category: string }): ProductDetail | null {
  if (!params.title) return null;
  const pricePaise = Number(params.pricePaise) || 0;
  const variant: VariantView = {
    id: hashId(slug),
    name: "Listed price",
    sku: slug,
    brand: params.brand,
    size: "Listed price",
    grade: "",
    pricePaise,
    comparePaise: params.comparePaise ? Number(params.comparePaise) : null,
    qty: 1,
  };
  return {
    id: variant.id,
    slug,
    name: params.title,
    summary: "Price from search. Open the product API for variants, stock, and weight.",
    detailsHtml: "",
    brand: params.brand,
    sku: slug,
    gstRateBps: 1800,
    hsn: "",
    listing: "priced",
    image: params.image || null,
    images: params.image ? [{ url: params.image, thumb: params.image }] : [],
    faqs: [],
    variants: [variant],
    categoryName: params.category || null,
    categorySlug: null,
    custom: null,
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
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [variantId, setVariantId] = useState(0);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api
      .product(slug, city.slug)
      .then((next) => {
        if (!active) return;
        const resolved =
          next?.product ??
          previewProduct(slug, {
            title: titleParam,
            brand: brandParam,
            pricePaise: priceParam,
            comparePaise: compareParam,
            image: imageParam,
            category: categoryParam,
          });
        setProduct(resolved);
        setVariantId(resolved?.variants.find((item) => item.qty > 0)?.id ?? resolved?.variants[0]?.id ?? 0);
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
    navigation.setOptions({ title: product?.name ?? "Product" });
  }, [navigation, product?.name]);

  const variant = product?.variants.find((item) => item.id === variantId) ?? product?.variants[0];
  const weightKg = variant ? Math.max(variant.qty > 0 ? 1 : 0, 1) : 1;

  async function add() {
    if (!product || !variant || variant.qty <= 0) return;
    setNotice(null);
    try {
      await api.addCartItem({
        city: city.slug,
        variantId: variant.id,
        qty,
        preview: {
          productId: product.id,
          name: product.name,
          slug: product.slug,
          variantName: variant.name,
          unitPaise: variant.pricePaise,
          gstRateBps: product.gstRateBps,
          weightGrams: 1000,
          image: product.image,
          stock: variant.qty,
          listing: product.listing,
        },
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

  const madeToOrder = product.listing === "custom";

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
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{product.name}</Text>
      <Badge label={`${city.name} price`} />
      <Price paise={variant.pricePaise} compare={variant.comparePaise} />
      <Muted>{product.summary}</Muted>
      <Muted>Prices include GST ({product.gstRateBps / 100}%).</Muted>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {product.variants.map((item) => (
          <Pressable key={item.id} onPress={() => setVariantId(item.id)}>
            <Badge label={`${item.size || item.name}${item.qty > 0 ? "" : " · out"}`} tone={item.id === variant.id ? "coral" : "steel"} />
          </Pressable>
        ))}
      </View>
      {product.faqs.map((faq) => (
        <Card key={faq.question}>
          <Text style={{ color: colors.ink, fontWeight: "700" }}>{faq.question}</Text>
          <Muted>{faq.answer}</Muted>
        </Card>
      ))}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ width: 64 }}>
          <Button label="−" tone="ghost" onPress={() => setQty((value) => Math.max(1, value - 1))} />
        </View>
        <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>{qty}</Text>
        <View style={{ width: 64 }}>
          <Button label="+" tone="ghost" onPress={() => setQty((value) => Math.min(999, value + 1))} />
        </View>
      </View>
      <Muted>
        {qty} × {formatWeight(weightKg)} · {vehicleLabel(vehicleForLoadKg(qty * weightKg))}
      </Muted>
      <Muted>The product payload does not include weight. This hint uses 1 kg until the API sends grams.</Muted>
      {madeToOrder ? (
        <Button label="Price a custom size" onPress={() => router.push({ pathname: "/request", params: { slug: product.slug, item: product.name } })} />
      ) : (
        <Button label={variant.qty > 0 ? "Add to cart" : "Out of stock"} disabled={variant.qty <= 0} onPress={() => void add()} />
      )}
      {notice ? <Muted>{notice}</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
    </Screen>
  );
}
