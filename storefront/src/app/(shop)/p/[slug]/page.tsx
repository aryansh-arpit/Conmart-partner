import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import sanitizeHtml from "sanitize-html";
import { AddStepper } from "@/components/add-stepper";
import { CustomBuilder } from "@/components/custom-builder";
import { ProductCard } from "@/components/product-card";
import type { CustomConfig } from "@/lib/catalog-import";
import { t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import { productBySlug, relatedProducts } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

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
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h1", "h2", "h3", "img"]),
    allowedAttributes: { a: ["href"], img: ["src", "alt"] },
  });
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
    image: product.images.map((image) => image.url),
    offers: custom
      ? undefined
      : {
          "@type": "Offer",
          priceCurrency: "INR",
          price: ((product.variants[0]?.pricePaise || 0) / 100).toFixed(2),
          availability: (product.variants[0]?.qty || 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        },
  };
  const related = relatedProducts({ cityId: shop.cityId, productId: product.id, categoryName: product.categoryName || "", name: product.name });
  const variant = product.variants[0];
  const line = variant ? shop.lines.find((item) => item.variantId === variant.id) : undefined;
  return (
    <article className="px-3 pb-24 md:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="grid gap-6 md:grid-cols-2">
        <div className="cm-card overflow-hidden p-3">
          {product.image ? (
            <Image src={product.image} alt={product.name} width={960} height={960} priority sizes="(max-width: 768px) 100vw, 50vw" className="mx-auto aspect-square w-full object-contain" />
          ) : (
            <div className="grid aspect-square place-items-center text-6xl font-extrabold text-navy/20">C</div>
          )}
        </div>
        <div>
          <Link href={product.categorySlug ? `/c/${product.categorySlug}` : "/"} className="text-sm font-semibold text-navy">← {product.categoryName || "Shop"}</Link>
          <h1 className="mt-2 text-[22px] font-extrabold leading-tight md:text-4xl">{product.name}</h1>
          {variant && !custom ? (
            <p className="mt-2 text-xl font-extrabold">
              {variant.comparePaise && variant.comparePaise > variant.pricePaise ? <span className="mr-2 text-sm font-medium text-[#9A9E9B] line-through">{formatInr(variant.comparePaise)}</span> : null}
              {formatInr(variant.pricePaise)}
            </p>
          ) : null}
          <p className="mt-3 text-sm leading-6">{product.summary}</p>
          {custom?.rates?.length ? (
            <div className="mt-4">
              <CustomBuilder productId={product.id} slug={product.slug} config={custom} error={first(query.error)} preset={{ rate: first(query.rate), width: first(query.width), height: first(query.height), length: first(query.length), sides: first(query.sides) }} />
            </div>
          ) : null}
          <details className="mt-4 rounded-[14px] border border-line bg-white p-3">
            <summary className="cursor-pointer font-semibold">{t(shop.lang, "product_details")}</summary>
            <div className="prose-details mt-2 text-sm" dangerouslySetInnerHTML={{ __html: details }} />
          </details>
          <details className="mt-3 rounded-[14px] border border-line bg-white p-3">
            <summary className="cursor-pointer font-semibold">{t(shop.lang, "product_faqs")}</summary>
            {product.faqs.length ? product.faqs.map((faq) => (
              <div key={faq.question} className="mt-2">
                <p className="font-semibold">{faq.question}</p>
                <p className="text-sm text-steel">{faq.answer}</p>
              </div>
            )) : <p className="mt-2 text-sm text-steel">{t(shop.lang, "no_faqs")}</p>}
          </details>
        </div>
      </div>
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
      {variant && !custom && variant.qty > 0 ? (
        <div className="no-print fixed inset-x-0 bottom-20 z-20 mx-auto flex max-w-3xl items-center gap-2 border-t border-line bg-white/95 px-3 py-2 backdrop-blur md:bottom-4 md:rounded-[14px] md:border">
          <AddStepper variantId={variant.id} itemId={line?.itemId} initialQty={line?.qty || 0} wide />
          <Link href="/cart" className="flex h-12 flex-1 items-center justify-center rounded-xl bg-coral font-extrabold text-white">Cart · {formatInr(variant.pricePaise)}</Link>
        </div>
      ) : null}
    </article>
  );
}
