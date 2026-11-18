import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import sanitizeHtml from "sanitize-html";
import { addToCartForm } from "@/lib/actions/store";
import { t } from "@/lib/i18n";
import { formatInr } from "@/lib/money";
import { productBySlug } from "@/lib/read";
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

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const shop = await shopContext();
  const product = productBySlug(slug, shop.cityId);
  if (!product) notFound();
  const details = sanitizeHtml(product.detailsHtml, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h1", "h2", "h3", "img"]),
    allowedAttributes: { a: ["href"], img: ["src", "alt"] },
  });
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.summary,
    sku: product.sku,
    brand: product.brand || "Conmart",
    image: product.images.map((image) => image.url),
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      price: ((product.variants[0]?.pricePaise || 0) / 100).toFixed(2),
      availability: (product.variants[0]?.qty || 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
  };
  return (
    <article className="grid gap-6 md:grid-cols-2">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="overflow-hidden rounded-3xl border border-line bg-white">
        {product.image ? <img src={product.image} alt={product.name} className="aspect-square w-full object-cover" /> : <div className="grid aspect-square place-items-center display text-6xl text-navy/20">C</div>}
      </div>
      <div>
        {product.categorySlug ? <Link href={`/c/${product.categorySlug}`} className="text-sm font-semibold text-navy-2">{product.categoryName}</Link> : null}
        <h1 className="display mt-1 text-4xl leading-none text-navy">{product.name}</h1>
        <p className="mt-3 text-sm leading-6">{product.summary}</p>
        <div className="mt-4 space-y-3">
          {product.variants.map((variant) => (
            <div key={variant.id} className="rounded-2xl border border-line bg-white p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{[variant.size, variant.grade, variant.name].filter((part) => part && part !== "Standard").join(" · ") || "Standard"}</p>
                  <p className="text-lg font-semibold">{formatInr(variant.pricePaise)}</p>
                  {variant.comparePaise && variant.comparePaise > variant.pricePaise ? <p className="text-xs text-steel line-through">{formatInr(variant.comparePaise)}</p> : null}
                  <p className={`text-xs ${variant.qty > 0 ? "text-ok" : "text-bad"}`}>{variant.qty > 0 ? t(shop.lang, "in_stock") : t(shop.lang, "out_of_stock")}</p>
                </div>
                {variant.qty > 0 ? (
                  <form action={addToCartForm}>
                    <input type="hidden" name="variantId" value={variant.id} />
                    <button className="h-11 rounded-xl bg-amber px-4 text-sm font-semibold text-navy">{t(shop.lang, "add_to_cart")}</button>
                  </form>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <details className="mt-4 rounded-2xl border border-line bg-white p-3" open>
          <summary className="cursor-pointer font-semibold">{t(shop.lang, "product_details")}</summary>
          <div className="prose-details mt-2 text-sm" dangerouslySetInnerHTML={{ __html: details }} />
        </details>
        <details className="mt-3 rounded-2xl border border-line bg-white p-3">
          <summary className="cursor-pointer font-semibold">{t(shop.lang, "product_faqs")}</summary>
          {product.faqs.length ? (
            <div className="mt-2 space-y-3">
              {product.faqs.map((faq) => (
                <div key={faq.question}>
                  <p className="font-semibold">{faq.question}</p>
                  <p className="text-sm text-steel">{faq.answer}</p>
                </div>
              ))}
            </div>
          ) : <p className="mt-2 text-sm text-steel">{t(shop.lang, "no_faqs")}</p>}
        </details>
      </div>
    </article>
  );
}
