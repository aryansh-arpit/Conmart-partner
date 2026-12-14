import { formatPaise, loadLabel, type CartLine, type CartPayload, type ProductCard, type ProductDetail, type VariantView } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { BottomNav } from "@/src/nav";
import { Badge, Button, Card, Loading, Muted, Price, Screen, errorText, param, ProductImage, QtyStepper } from "@/src/ui";

const SPECS_PREVIEW = 6;

/** ADD button that turns into the compact [− n +] stepper once the item is in the cart. */
function CartQtyControl({ qty, disabled, title, onAdd, onChange }: { qty: number; disabled: boolean; title: string; onAdd: () => void; onChange: (next: number) => void }) {
  if (qty > 0) {
    return (
      <View style={{ alignSelf: "flex-start" }}>
        <QtyStepper qty={qty} min={0} onChange={onChange} />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityLabel={"Add " + title + " to cart"}
      disabled={disabled}
      onPress={onAdd}
      style={{ alignSelf: "flex-start", borderWidth: 1.5, borderColor: colors.coral, backgroundColor: "#FDF0EC", borderRadius: 9, paddingHorizontal: 14, paddingVertical: 6, opacity: disabled ? 0.45 : 1 }}
    >
      <Text style={{ color: colors.coral, fontWeight: "800", fontSize: 13 }}>{disabled ? "Out" : "ADD"}</Text>
    </Pressable>
  );
}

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
    summary: "",
    detailsHtml: "",
    brand: params.brand,
    sku: slug,
    gstRateBps: 1800,
    hsn: "",
    listing: "priced",
    image: params.image || null,
    images: params.image ? [{ url: params.image, thumb: params.image }] : [],
    faqs: [],
    specs: [],
    addons: [],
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
  const [added, setAdded] = useState<string | null>(null);
  const [similar, setSimilar] = useState<ProductCard[]>([]);
  const { city, cart, refreshCart, setCartSnapshot } = useSession();
  const cartRef = useRef<CartPayload | null>(cart);
  cartRef.current = cart;
  // Cart writes run one after another so quick +/- taps never race each other.
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [variantId, setVariantId] = useState(0);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [, setNotice] = useState<string | null>(null);
  const [showAllSpecs, setShowAllSpecs] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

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

  useEffect(() => {
    let active = true;
    setAdded(null);
    setShowAllSpecs(false);
    setOpenFaq(null);
    const categorySlug = product?.categorySlug;
    if (!categorySlug) { setSimilar([]); return; }
    api.catalog({ city: city.slug, category: categorySlug, limit: 12 })
      .then((page) => { if (active) setSimilar(page.products.filter((item) => item.slug !== product?.slug).slice(0, 10)); })
      .catch(() => { if (active) setSimilar([]); });
    return () => { active = false; };
  }, [product?.categorySlug, product?.slug, city.slug]);

  const variant = product?.variants.find((item) => item.id === variantId) ?? product?.variants[0];
  const weightKg = variant?.weightKg ?? null;

  async function add() {
    if (!product || !variant || variant.qty <= 0) return;
    setNotice(null);
    setError(null);
    setAdded(`${qty} item${qty > 1 ? "s" : ""}`);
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
          weightGrams: variant.weightKg != null ? Math.round(variant.weightKg * 1000) : 0,
          image: product.image,
          stock: variant.qty,
          listing: product.listing,
        },
      });
      await refreshCart();
      setNotice("Added to cart.");
    } catch (cause) {
      setAdded(null);
      setError(errorText(cause));
    }
  }

  function enqueueCartWrite(task: () => Promise<void>) {
    queueRef.current = queueRef.current.then(task, task);
  }

  function findLine(variantId: number, slug: string): CartLine | undefined {
    const lines = cartRef.current?.lines ?? [];
    return lines.find((line) => line.variantId === variantId) ?? lines.find((line) => line.slug === slug);
  }

  function writeCart(lines: CartLine[]) {
    const base: CartPayload = cartRef.current ?? { cartId: "cart_local", city: null, acceptOrders: false, lines: [] };
    const next = { ...base, lines };
    cartRef.current = next;
    setCartSnapshot(next);
  }

  /** Add one unit of a card item (optimistic, then synced with the cart). */
  function addCardItem(item: { variantId: number; slug: string; title: string; pricePaise: number; image: string | null; weightKg?: number | null }) {
    setError(null);
    const existing = findLine(item.variantId, item.slug);
    const lines = cartRef.current?.lines ?? [];
    if (existing) {
      writeCart(lines.map((line) => (line === existing ? { ...line, qty: Math.min(999, line.qty + 1) } : line)));
    } else {
      const optimistic: CartLine = {
        itemId: -item.variantId,
        variantId: item.variantId,
        productId: item.variantId,
        name: item.title,
        slug: item.slug,
        variantName: "Standard",
        qty: 1,
        unitPaise: item.pricePaise,
        gstRateBps: 1800,
        weightGrams: item.weightKg != null ? Math.round(item.weightKg * 1000) : 0,
        image: item.image,
        stock: 40,
        listing: "priced",
      };
      writeCart([...lines, optimistic]);
    }
    setAdded("1 item");
    enqueueCartWrite(async () => {
      try {
        const result = await api.addCartItem({
          city: city.slug,
          variantId: item.variantId,
          qty: 1,
          preview: {
            productId: item.variantId,
            name: item.title,
            slug: item.slug,
            variantName: "Standard",
            unitPaise: item.pricePaise,
            gstRateBps: 1800,
            weightGrams: item.weightKg != null ? Math.round(item.weightKg * 1000) : 0,
            image: item.image,
            stock: 40,
            listing: "priced",
          },
        });
        cartRef.current = result;
        setCartSnapshot(result);
      } catch (cause) {
        setAdded(null);
        setError(errorText(cause));
        await refreshCart().catch(() => undefined);
      }
    });
  }

  /** Set a card item's cart quantity; 0 removes the line (optimistic, then synced). */
  function setCardItemQty(variantId: number, slug: string, qty: number) {
    setError(null);
    const line = findLine(variantId, slug);
    if (!line) return;
    const lines = cartRef.current?.lines ?? [];
    const nextQty = Math.max(0, Math.min(999, qty));
    writeCart(nextQty <= 0 ? lines.filter((item) => item !== line) : lines.map((item) => (item === line ? { ...item, qty: nextQty } : item)));
    enqueueCartWrite(async () => {
      try {
        // Use the itemId captured at tap time. When nextQty is 0 the optimistic update has already
        // removed the line from the local cart, so looking it up again would find nothing.
        // If the tap happened before the queued add finished, the captured id is temporary (< 0);
        // by now that add has completed, so resolve the real id from the server cart.
        let itemId = line.itemId;
        if (itemId < 0) {
          const server = await api.cart(city.slug);
          const match = server.lines.find((item) => item.variantId === variantId) ?? server.lines.find((item) => item.slug === slug);
          if (!match) {
            if (nextQty <= 0) {
              cartRef.current = server;
              setCartSnapshot(server);
              return;
            }
            throw new Error("This item is not in the cart yet.");
          }
          itemId = match.itemId;
        }
        const result = nextQty <= 0 ? await api.removeCartItem(city.slug, itemId) : await api.setCartQty({ city: city.slug, itemId, qty: nextQty });
        cartRef.current = result;
        setCartSnapshot(result);
      } catch (cause) {
        setError(errorText(cause));
        await refreshCart().catch(() => undefined);
      }
    });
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
  const specs = product.specs ?? [];
  const faqs = product.faqs ?? [];
  const addons = product.addons ?? [];
  const visibleSpecs = showAllSpecs ? specs : specs.slice(0, SPECS_PREVIEW);
  const cartLines = cart?.lines ?? [];
  const cartQtyFor = (variantId: number, itemSlug: string) =>
    cartLines.find((line) => line.variantId === variantId)?.qty ?? cartLines.find((line) => line.slug === itemSlug)?.qty ?? 0;

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <ProductImage uri={product.image} height={240} radius={14} />
      <Text style={{ color: colors.steel }}>{product.brand}</Text>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{product.name}</Text>
      <Badge label={`${city.name} price`} />
      <Price paise={variant.pricePaise} compare={variant.comparePaise} />
      {product.summary ? <Text style={{ color: colors.steel, fontSize: 14, lineHeight: 20 }}>{product.summary}</Text> : null}
      <Muted>Prices include GST ({product.gstRateBps / 100}%).</Muted>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {product.variants.map((item) => (
          <Pressable key={item.id} onPress={() => setVariantId(item.id)}>
            <Badge label={`${item.size || item.name}${item.qty > 0 ? "" : " · out"}`} tone={item.id === variant.id ? "coral" : "steel"} />
          </Pressable>
        ))}
      </View>
      {specs.length ? (
        <Card>
          <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "800" }}>Specifications</Text>
          <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: "hidden" }}>
            {visibleSpecs.map((spec, index) => (
              <View key={spec.label + index} style={{ flexDirection: "row", borderTopWidth: index === 0 ? 0 : 1, borderTopColor: colors.line, backgroundColor: index % 2 ? colors.white : "#FAFAF8" }}>
                <Text style={{ width: "40%", padding: 10, color: colors.steel, fontSize: 13, fontWeight: "600" }}>{spec.label}</Text>
                <Text style={{ flex: 1, padding: 10, color: colors.ink, fontSize: 13, borderLeftWidth: 1, borderLeftColor: colors.line }}>{spec.value}</Text>
              </View>
            ))}
          </View>
          {specs.length > SPECS_PREVIEW ? (
            <Pressable onPress={() => setShowAllSpecs((value) => !value)} hitSlop={8} style={{ alignSelf: "flex-start", paddingVertical: 4 }}>
              <Text style={{ color: colors.teal, fontWeight: "800" }}>{showAllSpecs ? "Show less" : "Show all " + specs.length + " specifications"}</Text>
            </Pressable>
          ) : null}
        </Card>
      ) : null}
      <Card>
        <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "800" }}>FAQs</Text>
        {faqs.length ? (
          faqs.map((faq, index) => {
            const open = openFaq === index;
            return (
              <View key={faq.question + index} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: "hidden" }}>
                <Pressable onPress={() => setOpenFaq(open ? null : index)} style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 12 }}>
                  <Text style={{ flex: 1, color: colors.ink, fontWeight: "700" }}>{faq.question}</Text>
                  <Text style={{ color: colors.teal, fontWeight: "800", fontSize: 16 }}>{open ? "−" : "+"}</Text>
                </Pressable>
                {open ? (
                  <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
                    <Muted>{faq.answer}</Muted>
                  </View>
                ) : null}
              </View>
            );
          })
        ) : (
          <Muted>No FAQs yet — call the store for any spec.</Muted>
        )}
      </Card>
      {addons.length ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "800" }}>Frequently used with this</Text>
          <Muted>Small items you'll need for this job</Muted>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {addons.map((addon) => {
              const canAdd = addon.inStock && !addon.madeToOrder;
              return (
                <View key={addon.slug} style={{ width: 150, backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.line, padding: 8, gap: 4 }}>
                  <Pressable onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: addon.slug, title: addon.title, pricePaise: String(addon.pricePaise), image: addon.image ?? "" } })} style={{ gap: 4 }}>
                    <ProductImage uri={addon.image} height={100} radius={8} />
                    <Text numberOfLines={2} style={{ color: colors.ink, fontWeight: "700", fontSize: 13, minHeight: 34 }}>{addon.title}</Text>
                  </Pressable>
                  <View style={{ gap: 6 }}>
                    <View>
                      <Text style={{ color: colors.ink, fontWeight: "800" }}>{formatPaise(addon.pricePaise)}</Text>
                      {addon.comparePaise != null && addon.comparePaise > addon.pricePaise ? (
                        <Text style={{ color: colors.steel, textDecorationLine: "line-through", fontSize: 12 }}>{formatPaise(addon.comparePaise)}</Text>
                      ) : null}
                    </View>
                    <CartQtyControl
                      qty={cartQtyFor(addon.variantId, addon.slug)}
                      disabled={!canAdd}
                      title={addon.title}
                      onAdd={() => addCardItem({ variantId: addon.variantId, slug: addon.slug, title: addon.title, pricePaise: addon.pricePaise, image: addon.image, weightKg: addon.weightKg })}
                      onChange={(next) => setCardItemQty(addon.variantId, addon.slug, next)}
                    />
                  </View>
                  {addon.reason ? <Text style={{ color: colors.steel, fontSize: 11.5, lineHeight: 15 }}>{addon.reason}</Text> : null}
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Muted>Quantity</Muted>
        <QtyStepper qty={qty} min={1} onChange={setQty} />
      </View>
      {product ? (
        <Muted>
          {weightKg != null && weightKg > 0 ? `${qty} × ` : ""}
          {loadLabel(qty * (weightKg ?? 0), variant?.weightEstimated ?? false)}
        </Muted>
      ) : null}
      {madeToOrder ? (
        <Button label="Price a custom size" onPress={() => router.push({ pathname: "/request", params: { slug: product.slug, item: product.name } })} />
      ) : (
        <Button label={variant.qty > 0 ? "Add to cart" : "Out of stock"} disabled={variant.qty <= 0} onPress={() => void add()} />
      )}
      {error ? <Muted>{error}</Muted> : null}
      {similar.length ? (
        <View style={{ gap: 8, marginTop: 8 }}>
          <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "800" }}>You may also need</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {similar.map((item) => (
              <Pressable key={item.slug} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: item.slug, title: item.name, brand: item.brand, pricePaise: String(item.pricePaise), image: item.image ?? "" } })} style={{ width: 140, backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.line, padding: 8, gap: 4 }}>
                <ProductImage uri={item.image} height={100} radius={8} />
                <Text numberOfLines={2} style={{ color: colors.ink, fontWeight: "700", fontSize: 13 }}>{item.name}</Text>
                <Price paise={item.pricePaise} compare={item.comparePaise} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
      {added ? <View style={{ height: 90 }} /> : null}
    </Screen>
    {added ? (
      <View style={{ position: "absolute", left: 12, right: 12, bottom: 84, backgroundColor: colors.teal, borderRadius: 16, padding: 14, flexDirection: "row", alignItems: "center", gap: 10, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.white, fontWeight: "800" }}>{`✓ ${added} added to cart`}</Text>
          <Pressable onPress={() => setAdded(null)}>
            <Text style={{ color: colors.white, opacity: 0.85, marginTop: 2 }}>Continue shopping</Text>
          </Pressable>
        </View>
        <Pressable onPress={() => router.push("/(tabs)/cart")} style={{ backgroundColor: colors.white, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
          <Text style={{ color: colors.teal, fontWeight: "800" }}>View cart →</Text>
        </Pressable>
      </View>
    ) : null}
    <BottomNav />
    </View>
  );
}
