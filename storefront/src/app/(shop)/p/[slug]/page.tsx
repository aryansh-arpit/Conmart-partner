import type { Metadata } from "next";
import { notFound } from "next/navigation";
import sanitizeHtml from "sanitize-html";
import { CustomBuilder } from "@/components/custom-builder";
import { PdpDetails } from "@/components/pdp-details";
import { PdpInteractive } from "@/components/pdp-interactive";
import { ProductCard } from "@/components/product-card";
import type { CustomConfig } from "@/lib/catalog-import";
import { cityProfile } from "@/lib/city-ui";
import { t } from "@/lib/i18n";
import { productBySlug, relatedProducts } from "@/lib/read";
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
  const details = sanitizeHtml(product.detailsHtml, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h1", "h2", "h3", "img", "table", "thead", "tbody", "tr", "th", "td"]),
    allowedAttributes: { a: ["href"], img: ["src", "alt"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"] },
  });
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
  const related = relatedProducts({ cityId: shop.cityId, productId: product.id, categoryName: product.categoryName || "", name: product.name, brand: product.brand });
  const variantIds = new Set(product.variants.map((variant) => variant.id));
  const cartLines = shop.lines
    .filter((item) => variantIds.has(item.variantId))
    .map((item) => ({ variantId: item.variantId, itemId: item.itemId, qty: item.qty, unitPaise: item.unitPaise, shadeCode: item.shadeCode }));
  return (
    <article className="pb-40 md:pb-28">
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
        <details className="mt-3 rounded-[14px] border border-line bg-white p-3">
          <summary className="cursor-pointer font-semibold">{t(shop.lang, "product_faqs")}</summary>
          {product.faqs.length ? product.faqs.map((faq) => (
            <div key={faq.question} className="mt-2">
              <p className="font-semibold">{faq.question}</p>
              <p className="text-sm text-steel">{faq.answer}</p>
            </div>
          )) : <p className="mt-2 text-sm text-steel">{t(shop.lang, "no_faqs")}</p>}
        </details>
      </PdpInteractive>
      {related.length ? (
        <section className="mt-8">
          <h2 className="text-base font-extrabold">Frequently used with this</h2>
          <p className="text-[12.5px] text-navy">Small items you'll need for this job</p>
          <div className="mt-3 flex gap-2.5 overflow-x-auto pb-2">
            {related.map((item) => (
              <div key={item.id} className="w-[148px] shrink-0">
                <ProductCard {...item} cartQty={shop.lines.find((lineItem) => lineItem.variantId === item.variantId)?.qty || 0} itemId={shop.lines.find((lineItem) => lineItem.variantId === item.variantId)?.itemId} />
                <p className="px-1 pt-1 text-[11.5px] text-steel">{item.reason}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}
