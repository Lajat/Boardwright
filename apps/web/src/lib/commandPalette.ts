/** One selectable row in the command palette. */
export interface PaletteItem {
  id: string;
  group: "Actions" | "Go to" | "Help" | "Assistant";
  title: string;
  subtitle?: string;
  /** Extra search terms that aren't shown, e.g. synonyms. */
  keywords?: string;
  run: () => void;
}

/** Words that carry no meaning in a how-to question, so "how do I invite someone?" reduces to "invite someone". */
const STOPWORDS = new Set([
  "how", "do", "does", "did", "i", "a", "an", "the", "to", "can", "could", "my", "of", "what", "is",
  "are", "in", "for", "on", "and", "with", "me", "we", "you", "it", "where", "why", "when", "should",
]);

/** Lowercases, strips punctuation, drops stopwords and a trailing plural "s" so "invites" matches "invite". */
export function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t))
    .map((t) => (t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t));
}

/**
 * Scores how well `title` (plus hidden `extra` terms) matches the query;
 * 0 means "don't show". In "all" mode every token must match, which is
 * right for navigation and actions where you type part of a name. In "any"
 * mode one matching token is enough, which suits free-text help questions
 * where the user's wording won't line up exactly with a topic.
 */
export function matchScore(query: string, title: string, extra = "", mode: "all" | "any" = "all"): number {
  const tokens = tokenize(query);
  if (tokens.length === 0) return 1;

  const t = title.toLowerCase();
  const hay = `${t} ${extra.toLowerCase()}`;
  let score = 0;
  let matched = 0;
  for (const tok of tokens) {
    if (!hay.includes(tok)) continue;
    matched++;
    if (t.startsWith(tok)) score += 4;
    else if (t.includes(` ${tok}`)) score += 3;
    else if (t.includes(tok)) score += 2;
    else score += 1;
  }
  if (mode === "all" && matched < tokens.length) return 0;
  return matched === 0 ? 0 : score;
}

/** Filters to matches and sorts best-first; ties keep their original order so results don't shuffle as you type. */
export function rank(items: PaletteItem[], query: string, mode: "all" | "any", limit: number): PaletteItem[] {
  return items
    .map((item, index) => ({ item, index, score: matchScore(query, item.title, `${item.subtitle ?? ""} ${item.keywords ?? ""}`, mode) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((r) => r.item);
}

/** True for input that reads like a question, which is when the assistant row is worth putting first. */
export function looksLikeQuestion(query: string): boolean {
  const q = query.trim().toLowerCase();
  return q.endsWith("?") || /^(how|what|why|where|when|who|can|does|do|is|are|should)\b/.test(q);
}

/** Opens the palette from anywhere (the sidebar button uses this); the palette listens for the event. */
export function openCommandPalette(): void {
  window.dispatchEvent(new Event("open-command-palette"));
}
