import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductSignals } from "@/components/commerce-events";
import { CustomBuilder } from "@/components/custom-builder";
import { PdpDetails } from "@/components/pdp-details";
import { PdpFaqs } from "@/components/pdp-faqs";
import { PdpInteractive } from "@/components/pdp-interactive";
import { FrequentlyUsedWith, RelatedProductsSkeleton } from "@/components/pdp-related";
import type { CustomConfig } from "@/lib/catalog-import";
import { cityProfile } from "@/lib/city-ui";
import { t } from "@/lib/i18n";
import { productBySlug } from "@/lib/read";
import { sanitizeProductHtml } from "@/lib/sanitize-product-html";
import { shopContext } from "@/lib/shop-context";
import { absoluteSiteUrl } from "@/lib/site-url";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const shop = await shopContext();
  const product = productBySlug(slug, shop.cityId);
  if (!product) return { title: "Product" };
  return {
    title: product.name,
    description: product.summary || product.name,
    openGraph: { title: product.name, description: product.summary, images: product.image ? [product.image] : undefined },
  };
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const shop = await shopContext();
  const product = productBySlug(slug, shop.cityId);
  if (!product) notFound();
  const details = sanitizeProductHtml(product.detailsHtml);
  const city = cityProfile(shop.pin?.status === "ok" ? shop.pin.citySlug : "lucknow");
  let custom: CustomConfig | null = null;
  if (product.listing === "custom" && product.customConfig) {
    try {
      custom = JSON.parse(product.customConfig) as CustomConfig;
    } catch {
      custom = null;
    }
  }
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value || "");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.summary,
    sku: product.sku,
    brand: product.brand || "Conmart",
    image: product.images.map((image) => absoluteSiteUrl(image.url)).filter(Boolean),
    offers: custom
      ? undefined
      : {
          "@type": "Offer",
          priceCurrency: "INR",
          price: ((product.variants[0]?.pricePaise || 0) / 100).toFixed(2),
          availability: (product.variants[0]?.qty || 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        },
  };
  const variantIds = new Set(product.variants.map((variant) => variant.id));
  const cartLines = shop.lines
    .filter((item) => variantIds.has(item.variantId))
    .map((item) => ({ variantId: item.variantId, itemId: item.itemId, qty: item.qty, unitPaise: item.unitPaise, shadeCode: item.shadeCode }));
  const viewed = product.variants.find((variant) => variant.qty > 0) || product.variants[0];
  return (
    <article className="pb-40 md:pb-28">
      <ProductSignals
        product={{
          id: product.id,
          slug: product.slug,
          name: product.name,
          brand: product.brand,
          categoryName: product.categoryName || "",
          categorySlug: product.categorySlug || "",
          pricePaise: viewed?.pricePaise || 0,
          comparePaise: viewed?.comparePaise ?? null,
          image: product.image,
          variantId: viewed?.id || 0,
          qty: viewed?.qty || 0,
          listing: product.listing,
        }}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <PdpInteractive
        productId={product.id}
        name={product.name}
        categoryName={product.categoryName}
        categorySlug={product.categorySlug}
        summary={product.summary}
        listing={product.listing}
        images={product.images}
        cover={product.image}
        variants={product.variants}
        cartLines={cartLines}
        cartTotalPaise={shop.lines.reduce((sum, item) => sum + item.unitPaise * item.qty, 0)}
        group={product.group}
        shadePicker={product.shadePicker}
        shadeRequired={product.shadeRequired}
        shades={product.shades}
        cityName={city.name}
        radiusKm={city.radiusKm}
        deliveryMinutes={city.deliveryMinutes}
        whatsapp={shop.settings.whatsapp || ""}
        productUrl={absoluteSiteUrl(`/p/${product.slug}`)}
      >
        {custom?.rates?.length ? (
          <div className="mt-4">
            <CustomBuilder productId={product.id} slug={product.slug} config={custom} error={first(query.error)} preset={{ rate: first(query.rate), width: first(query.width), height: first(query.height), length: first(query.length), sides: first(query.sides) }} />
          </div>
        ) : null}
        <PdpDetails detailsHtml={details} fallbackLabel={t(shop.lang, "product_details")} />
        <PdpFaqs faqs={product.faqs} title={t(shop.lang, "product_faqs")} />
      </PdpInteractive>
      <Suspense fallback={<RelatedProductsSkeleton />}>
        <FrequentlyUsedWith
          cityId={shop.cityId}
          productId={product.id}
          categoryName={product.categoryName || ""}
          name={product.name}
          brand={product.brand}
          lines={shop.lines}
        />
      </Suspense>
    </article>
  );
}
