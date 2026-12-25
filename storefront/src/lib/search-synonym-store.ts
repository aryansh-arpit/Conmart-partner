import { dbOpened, getSqlite } from "./db";
import { getSetting, setSetting } from "./settings";
import { BUILTIN_SYNONYM_GROUPS, type SearchSynonymGroup } from "./search-synonyms";

export const CUSTOM_SYNONYM_SETTING = "search_custom_synonyms";

export type CustomSynonymGroup = SearchSynonymGroup & { custom: true };

function cleanTerms(terms: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const term of terms) {
    const text = term.trim().toLowerCase().replace(/\s+/g, " ");
    if (!text || text.length > 40 || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out.slice(0, 24);
}

function parseGroups(raw: string): CustomSynonymGroup[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row, index) => {
        if (!row || typeof row !== "object") return null;
        const item = row as { id?: unknown; terms?: unknown; aliases?: unknown; targets?: unknown };
        const terms = cleanTerms([
          ...(Array.isArray(item.terms) ? item.terms.map(String) : []),
          ...(Array.isArray(item.aliases) ? item.aliases.map(String) : []),
          ...(Array.isArray(item.targets) ? item.targets.map(String) : []),
        ]);
        if (terms.length < 2) return null;
        const id = String(item.id || `custom-${index + 1}`).replace(/[^a-z0-9-]/gi, "").slice(0, 40) || `custom-${index + 1}`;
        return { id, terms, custom: true as const };
      })
      .filter((row): row is CustomSynonymGroup => Boolean(row));
  } catch {
    return [];
  }
}

export function listCustomSynonymGroups(): CustomSynonymGroup[] {
  if (!dbOpened()) return [];
  try {
    return parseGroups(getSetting(CUSTOM_SYNONYM_SETTING));
  } catch {
    return [];
  }
}

export function listAllSynonymGroups(): SearchSynonymGroup[] {
  return [...BUILTIN_SYNONYM_GROUPS, ...listCustomSynonymGroups()];
}

export function saveCustomSynonymGroups(groups: CustomSynonymGroup[]): CustomSynonymGroup[] {
  const cleaned = parseGroups(JSON.stringify(groups.map((group) => ({ id: group.id, terms: group.terms }))));
  setSetting(CUSTOM_SYNONYM_SETTING, JSON.stringify(cleaned.map((group) => ({ id: group.id, terms: group.terms }))));
  return cleaned;
}

export function upsertCustomSynonymGroup(input: { id?: string; terms: string[] }): CustomSynonymGroup[] {
  const terms = cleanTerms(input.terms);
  if (terms.length < 2) throw new Error("Add at least two words or phrases, separated by commas.");
  const current = listCustomSynonymGroups();
  const id = (input.id || `custom-${Date.now().toString(36)}`).replace(/[^a-z0-9-]/gi, "").slice(0, 40) || `custom-${Date.now().toString(36)}`;
  const next = current.filter((group) => group.id !== id);
  next.push({ id, terms, custom: true });
  return saveCustomSynonymGroups(next);
}

export function deleteCustomSynonymGroup(id: string): CustomSynonymGroup[] {
  return saveCustomSynonymGroups(listCustomSynonymGroups().filter((group) => group.id !== id));
}

export function customSynonymsReady(): boolean {
  if (!dbOpened()) return false;
  try {
    getSqlite().prepare("SELECT 1 FROM settings LIMIT 1").get();
    return true;
  } catch {
    return false;
  }
}
