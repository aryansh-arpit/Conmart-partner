import sanitizeHtml from "sanitize-html";

const PRODUCT_HTML: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "div",
    "ul",
    "ol",
    "li",
    "b",
    "strong",
    "i",
    "em",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "span",
    "a",
  ],
  allowedAttributes: {
    a: ["href", "rel"],
    th: ["colspan", "rowspan"],
    td: ["colspan", "rowspan"],
  },
  allowedSchemes: ["https"],
  allowedSchemesByTag: { a: ["https"] },
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    a: (_tagName, attribs) => ({
      tagName: "a",
      attribs: {
        href: attribs.href || "",
        rel: "noopener noreferrer",
      },
    }),
  },
};

/** Strict allowlist sanitizer for product details_html before it is rendered. */
export function sanitizeProductHtml(html: string): string {
  return sanitizeHtml(html || "", PRODUCT_HTML);
}
