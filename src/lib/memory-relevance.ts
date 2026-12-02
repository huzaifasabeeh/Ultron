import type { MemoryCategory, MemoryItem } from "./types";

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "am",
  "was",
  "were",
  "to",
  "of",
  "in",
  "on",
  "for",
  "and",
  "or",
  "my",
  "me",
  "i",
  "you",
  "your",
  "ka",
  "ki",
  "ke",
  "ko",
  "se",
  "hai",
  "hain",
  "ho",
  "kya",
  "karo",
  "please",
  "ultron",
  "hey",
  "boss",
]);

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s._-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

const CATEGORY_HINTS: Array<{ categories: MemoryCategory[]; patterns: RegExp }> = [
  {
    categories: ["watchlist"],
    patterns:
      /\b(stock|stocks|share|shares|market|nifty|sensex|watchlist|ticker|brief|morning|nse|bse|nasdaq|price|portfolio)\b/i,
  },
  {
    categories: ["task", "meeting"],
    patterns:
      /\b(meeting|call|calendar|schedule|todo|task|action|kal|aaj|reminder|deadline|follow|baje)\b/i,
  },
  {
    categories: ["person"],
    patterns:
      /\b(who|person|team|friend|colleague|client|manager|partner|family|bhai|dost|sir|mam)\b/i,
  },
  {
    categories: ["goal", "preference"],
    patterns:
      /\b(goal|target|plan|want|prefer|like|love|hate|style|youtube|channel|video|habit|routine)\b/i,
  },
];

/**
 * Selects the most relevant memories for a given prompt/query so every
 * request receives compact, high-signal context instead of unbounded memory dumps.
 */
export function selectRelevantMemories(
  query: string,
  memories: MemoryItem[],
  limit = 14
): MemoryItem[] {
  if (memories.length === 0) return [];
  const queryTokens = tokenize(query);
  const now = Date.now();

  const hintedCategories = new Set<MemoryCategory>();
  for (const hint of CATEGORY_HINTS) {
    if (hint.patterns.test(query)) {
      hint.categories.forEach((c) => hintedCategories.add(c));
    }
  }

  const scored = memories.map((mem) => {
    let score = 0;

    // Core identity & critical facts always get a strong baseline
    if (mem.category === "profile") score += 4.5;
    if (mem.importance >= 5) score += 3.5;
    else score += mem.importance * 0.6;

    // Category affinity boost
    if (hintedCategories.has(mem.category)) {
      score += 3.2;
    }

    // Lexical overlap with title, content, and tags
    const memTokens = tokenize(`${mem.title} ${mem.content} ${mem.tags.join(" ")}`);
    let overlap = 0;
    for (const qt of queryTokens) {
      if (memTokens.has(qt)) overlap += 1;
      else {
        for (const mt of memTokens) {
          if (mt.includes(qt) || qt.includes(mt)) {
            overlap += 0.5;
            break;
          }
        }
      }
    }
    score += Math.min(overlap * 2.2, 10);

    // Recency bonus (decays gently over 30 days)
    const updatedMs = Date.parse(mem.updatedAt || mem.createdAt);
    if (!Number.isNaN(updatedMs)) {
      const daysOld = Math.max(0, (now - updatedMs) / (1000 * 60 * 60 * 24));
      score += Math.max(0, 1.5 - daysOld / 20);
    }

    return { mem, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.mem);
}

/**
 * Extracts stock watchlist symbols from watchlist memories, falling back to
 * provided defaults if none exist yet.
 */
export function extractWatchlistSymbols(
  memories: MemoryItem[],
  fallback: string[]
): string[] {
  const watchlistMems = memories.filter((m) => m.category === "watchlist");
  if (watchlistMems.length === 0) return fallback;

  const symbols = new Set<string>();
  for (const mem of watchlistMems) {
    // Check tags first, then uppercase/ticker tokens in title/content
    for (const tag of mem.tags) {
      const cleaned = tag.trim().toUpperCase();
      if (cleaned.length >= 2 && cleaned.length <= 16) {
        symbols.add(cleaned);
      }
    }
    const rawParts = `${mem.title},${mem.content}`
      .split(/[,;\n/|]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of rawParts) {
      // Allow known multi-word index names like "NIFTY 50", "BANK NIFTY", "S&P 500"
      if (/^(NIFTY\s*50|BANK\s*NIFTY|SENSEX|S&P\s*500|NASDAQ)$/i.test(part)) {
        symbols.add(part.toUpperCase().replace(/\s+/g, " "));
        continue;
      }
      const matches = part.match(/\b[A-Z]{2,12}(?:\.[A-Z]{1,4})?\b/g);
      if (matches) {
        for (const m of matches) {
          if (!["STOCK", "WATCHLIST", "STOCKS", "MY", "ADD", "MARKET"].includes(m)) {
            symbols.add(m);
          }
        }
      }
    }
  }

  return symbols.size > 0 ? Array.from(symbols).slice(0, 15) : fallback;
}

/**
 * Deduplicates incoming memory drafts against existing memories by normalized
 * category + title similarity, returning merged update vs create operations.
 */
export function mergeMemoryDrafts(
  existing: MemoryItem[],
  drafts: Array<{
    category: MemoryCategory;
    title: string;
    content: string;
    importance?: number;
    tags?: string[];
    source?: "chat" | "meeting" | "manual";
  }>
): { merged: MemoryItem[]; addedOrUpdated: MemoryItem[] } {
  const now = new Date().toISOString();
  const list = [...existing];
  const addedOrUpdated: MemoryItem[] = [];

  for (const draft of drafts) {
    const cleanTitle = draft.title.trim();
    const cleanContent = draft.content.trim();
    if (!cleanTitle || !cleanContent) continue;

    const normTitle = cleanTitle.toLowerCase();
    const normContent = cleanContent.toLowerCase();

    const idx = list.findIndex(
      (item) =>
        item.category === draft.category &&
        (item.title.trim().toLowerCase() === normTitle ||
          item.content.trim().toLowerCase() === normContent)
    );

    if (idx >= 0) {
      const prev = list[idx];
      const updated: MemoryItem = {
        ...prev,
        title: cleanTitle,
        content: cleanContent,
        importance: Math.min(5, Math.max(1, draft.importance ?? prev.importance)),
        tags: Array.from(new Set([...prev.tags, ...(draft.tags ?? [])])).slice(0, 8),
        source: draft.source ?? prev.source,
        updatedAt: now,
      };
      list[idx] = updated;
      addedOrUpdated.push(updated);
    } else {
      const created: MemoryItem = {
        id:
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        category: draft.category,
        title: cleanTitle,
        content: cleanContent,
        importance: Math.min(5, Math.max(1, draft.importance ?? 3)),
        tags: Array.from(new Set(draft.tags ?? [])).slice(0, 8),
        source: draft.source ?? "chat",
        createdAt: now,
        updatedAt: now,
      };
      list.unshift(created);
      addedOrUpdated.push(created);
    }
  }

  return { merged: list, addedOrUpdated };
}
