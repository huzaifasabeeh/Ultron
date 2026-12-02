"use client";

import { extractWatchlistSymbols, mergeMemoryDrafts } from "./memory-relevance";
import {
  DEFAULT_WATCHLIST,
  type MemoryCategory,
  type MemoryDraft,
  type MemoryItem,
} from "./types";

const STORAGE_KEY = "ultron_memories_v1";
const CHAT_STORAGE_KEY = "ultron_chat_history_v1";

export function readCachedMemories(): MemoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MemoryItem[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedMemories(items: MemoryItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchAllMemories(): Promise<{
  memories: MemoryItem[];
  mode: "upstash" | "local-file" | "client-only";
}> {
  try {
    const res = await fetch("/api/memories", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to fetch memories");
    const data = (await res.json()) as {
      mode: "upstash" | "local-file" | "client-only";
      memories: MemoryItem[];
    };
    if (data.mode === "client-only") {
      return { mode: "client-only", memories: readCachedMemories() };
    }
    writeCachedMemories(data.memories);
    return { mode: data.mode, memories: data.memories };
  } catch {
    return { mode: "client-only", memories: readCachedMemories() };
  }
}

export function applyExtractedMemoriesLocally(
  incoming: MemoryItem[]
): MemoryItem[] {
  if (!incoming || incoming.length === 0) return readCachedMemories();
  const current = readCachedMemories();
  const byId = new Map<string, MemoryItem>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const next = Array.from(byId.values()).sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );
  writeCachedMemories(next);
  return next;
}

export async function createMemoryRecord(
  draft: MemoryDraft
): Promise<MemoryItem[]> {
  const current = readCachedMemories();
  const res = await fetch("/api/memories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });
  if (!res.ok) {
    throw new Error("Could not save memory.");
  }
  const data = (await res.json()) as {
    mode: string;
    item?: MemoryItem;
    memories?: MemoryItem[];
  };
  if (data.mode === "client-only" && data.item) {
    const { merged } = mergeMemoryDrafts(current, [draft]);
    writeCachedMemories(merged);
    return merged;
  }
  const updated = data.memories ?? (data.item ? [data.item, ...current] : current);
  writeCachedMemories(updated);
  return updated;
}

export async function updateMemoryRecord(
  id: string,
  patch: Partial<{
    category: MemoryCategory;
    title: string;
    content: string;
    importance: number;
    tags: string[];
  }>
): Promise<MemoryItem[]> {
  const res = await fetch("/api/memories", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...patch }),
  });
  if (!res.ok) {
    throw new Error("Could not update memory.");
  }
  const data = (await res.json()) as {
    mode: string;
    clientManaged?: boolean;
    item?: MemoryItem;
  };
  const current = readCachedMemories();
  const updated = current.map((m) => {
    if (m.id !== id) return m;
    if (!data.clientManaged && data.item) return data.item;
    return {
      ...m,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
  });
  writeCachedMemories(updated);
  return updated;
}

export async function deleteMemoryRecord(id: string): Promise<MemoryItem[]> {
  const res = await fetch(`/api/memories?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error("Could not delete memory.");
  }
  const current = readCachedMemories();
  const filtered = current.filter((m) => m.id !== id);
  writeCachedMemories(filtered);
  return filtered;
}

export function getWatchlistFromMemories(memories: MemoryItem[]): string[] {
  return extractWatchlistSymbols(memories, DEFAULT_WATCHLIST);
}

export async function saveWatchlistSymbols(
  symbols: string[]
): Promise<MemoryItem[]> {
  const clean = Array.from(
    new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))
  ).slice(0, 15);
  const { memories } = await fetchAllMemories();
  const existingWatchlist = memories.find((m) => m.category === "watchlist");
  const content = `Stocks & indices tracked by Boss: ${clean.join(", ")}`;

  if (existingWatchlist) {
    return updateMemoryRecord(existingWatchlist.id, {
      title: "Market Watchlist",
      content,
      tags: clean,
      importance: 5,
    });
  }
  return createMemoryRecord({
    category: "watchlist",
    title: "Market Watchlist",
    content,
    tags: clean,
    importance: 5,
    source: "manual",
  });
}

export function readChatHistory<T>(): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeChatHistory<T>(turns: T[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify(turns.slice(-40))
    );
  } catch {
    // Ignore storage quota errors
  }
}
