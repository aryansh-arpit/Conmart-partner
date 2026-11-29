const OBVIOUS: [RegExp, string][] = [
  [/60[\s-]*minutes?\s+bangalore\s+delivery/gi, "60-minute Lucknow delivery"],
  [/fast\s+bangalore\s+delivery/gi, "fast Lucknow delivery"],
  [/bangalore\s+deliver(?:y|ies)/gi, "Lucknow delivery"],
  [/bangalore\s+fulfil+ments?/gi, "Lucknow fulfilment"],
  [/eligible\s+bangalore\s+locations/gi, "eligible Lucknow locations"],
  [/across\s+bangalore/gi, "across Lucknow"],
  [/in\s+bangalore\s+for\s+urgent/gi, "in Lucknow for urgent"],
  [/service\s+zones\s+across\s+bangalore/gi, "service zones across Lucknow"],
];

export function rewriteLocation(text: string): { text: string; flags: string[] } {
  let next = text || "";
  for (const [pattern, replacement] of OBVIOUS) next = next.replace(pattern, replacement);
  const flags: string[] = [];
  const matcher = /[^\n.]{0,48}bangalore[^\n.]{0,48}/gi;
  for (const hit of next.match(matcher) || []) {
    const snippet = hit.replace(/\s+/g, " ").trim();
    if (snippet && !flags.includes(snippet)) flags.push(snippet);
  }
  return { text: next, flags };
}
