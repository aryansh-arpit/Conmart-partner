export type ParsedDetails = {
  intro: string;
  specs: { label: string; value: string }[];
  features: string[];
  rest: string;
};

function strip(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function section(html: string, heading: string): string {
  const pattern = new RegExp(`<h3[^>]*>\\s*${heading}\\s*<\\/h3>([\\s\\S]*?)(?=<h3|$)`, "i");
  return html.match(pattern)?.[1]?.trim() || "";
}

function listItems(block: string): string[] {
  return [...block.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((match) => match[1].trim()).filter(Boolean);
}

export function parseDetails(detailsHtml: string): ParsedDetails {
  const html = detailsHtml || "";
  const specsBlock = section(html, "Specifications");
  const featuresBlock = section(html, "Features");
  const specs = listItems(specsBlock).map((item) => {
    const labeled = item.match(/<strong>([^<:]+):?<\/strong>\s*([\s\S]*)/i);
    if (labeled) return { label: strip(labeled[1]), value: strip(labeled[2]) };
    const text = strip(item);
    const split = text.split(":");
    if (split.length >= 2) return { label: split[0].trim(), value: split.slice(1).join(":").trim() };
    return { label: text, value: "" };
  }).filter((row) => row.label);
  const features = listItems(featuresBlock).map(strip).filter(Boolean);
  let rest = html;
  if (specsBlock) rest = rest.replace(specsBlock, "").replace(/<h3[^>]*>\s*Specifications\s*<\/h3>/i, "");
  if (featuresBlock) rest = rest.replace(featuresBlock, "").replace(/<h3[^>]*>\s*Features\s*<\/h3>/i, "");
  const introMatch = rest.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  const intro = introMatch ? strip(introMatch[1]) : "";
  if (introMatch) rest = rest.replace(introMatch[0], "");
  return { intro, specs, features, rest: rest.trim() };
}

export function hasStructuredDetails(parsed: ParsedDetails): boolean {
  return parsed.specs.length > 0 || parsed.features.length > 0;
}
