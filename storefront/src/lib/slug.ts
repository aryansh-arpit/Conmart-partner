export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return slug || "item";
}

export function uniqueSlug(base: string, used: Set<string>): string {
  const root = slugify(base);
  if (!used.has(root)) {
    used.add(root);
    return root;
  }
  for (let n = 2; n < 5000; n += 1) {
    const next = `${root}-${n}`.slice(0, 80);
    if (!used.has(next)) {
      used.add(next);
      return next;
    }
  }
  const fallback = `${root}-${used.size}`;
  used.add(fallback);
  return fallback;
}
