export type Faq = { question: string; answer: string };

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function plainText(html: string, max = 420): string {
  const text = stripTags(html).replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trim()}…`;
}

function inner(html: string, pattern: RegExp): string {
  const match = html.match(pattern);
  return match?.[1]?.trim() ?? "";
}

export function extractFaqs(html: string): Faq[] {
  const block =
    inner(
      html,
      /<details[^>]*>\s*<summary[^>]*>[^<]*faq[^<]*<\/summary>([\s\S]*?)<\/details>/i,
    ) ||
    inner(html, /<h[23][^>]*>[^<]*faq[^<]*<\/h[23]>([\s\S]*?)(?=<h[23]|$)/i);
  if (!block) return [];
  const text = stripTags(block);
  const faqs: Faq[] = [];
  const parts = text.split(/\bQ(?:uestion)?\s*[:.\-]\s*/i).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const split = part.split(/\bA(?:nswer)?\s*[:.\-]\s*/i);
    if (split.length >= 2) {
      const question = split[0].trim();
      const answer = split.slice(1).join(" ").trim();
      if (question && answer) faqs.push({ question, answer });
    }
  }
  if (faqs.length) return faqs;
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (lines[i].endsWith("?") && lines[i + 1] && !lines[i + 1].endsWith("?")) {
      faqs.push({ question: lines[i], answer: lines[i + 1] });
      i += 1;
    }
  }
  return faqs;
}

export function splitDescription(html: string): {
  summary: string;
  detailsHtml: string;
  faqs: Faq[];
} {
  const source = html || "";
  const faqs = extractFaqs(source);
  const summaryHtml = inner(source, /class="conmart-pdp-summary"[^>]*>([\s\S]*?)<\/div>/i);
  const detailsHtml =
    inner(source, /<details[^>]*>\s*<summary[^>]*>[\s\S]*?<\/summary>([\s\S]*?)<\/details>/i) ||
    source;
  const summary = plainText(summaryHtml || detailsHtml || source, 420);
  return { summary, detailsHtml, faqs };
}

export function labeledValue(text: string, label: string): string {
  const match = text.match(new RegExp(`(?:^|\\s)${label}\\s*:\\s*([^\\n.]{2,80})`, "i"));
  return match?.[1]?.trim() ?? "";
}
