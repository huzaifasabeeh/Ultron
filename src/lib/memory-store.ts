import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { getRedisConfig } from "./env";
import { mergeMemoryDrafts } from "./memory-relevance";
import type { MemoryCategory, MemoryDraft, MemoryItem } from "./types";

const DATA_DIR = path.join(process.cwd(), ".data");
const MEMORY_FILE = path.join(DATA_DIR, "memories.json");
const REDIS_KEY = "ultron:memories:v1";

export type MemoryStorageMode = "upstash" | "local-file" | "client-only";

export function getMemoryStorageMode(): MemoryStorageMode {
  if (getRedisConfig()) return "upstash";
  if (process.env.VERCEL === "1") return "client-only";
  return "local-file";
}

async function readUpstashMemories(): Promise<MemoryItem[]> {
  const redis = getRedisConfig();
  if (!redis) return [];
  const res = await fetch(`${redis.url}/get/${encodeURIComponent(REDIS_KEY)}`, {
    headers: { Authorization: `Bearer ${redis.token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Redis read failed (${res.status})`);
  }
  const json = (await res.json()) as { result?: string | null };
  if (!json.result) return [];
  const parsed = JSON.parse(json.result) as unknown;
  return Array.isArray(parsed) ? (parsed as MemoryItem[]) : [];
}

async function writeUpstashMemories(items: MemoryItem[]): Promise<void> {
  const redis = getRedisConfig();
  if (!redis) return;
  const res = await fetch(`${redis.url}/set/${encodeURIComponent(REDIS_KEY)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redis.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(JSON.stringify(items)),
  });
  if (!res.ok) {
    throw new Error(`Redis write failed (${res.status})`);
  }
}

async function readLocalFileMemories(): Promise<MemoryItem[]> {
  try {
    const raw = await fs.readFile(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MemoryItem[]) : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

async function writeLocalFileMemories(items: MemoryItem[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${MEMORY_FILE}.tmp.${process.pid}`;
  await fs.writeFile(tmpFile, JSON.stringify(items, null, 2), "utf8");
  await fs.rename(tmpFile, MEMORY_FILE);
}

export async function listServerMemories(): Promise<{
  mode: MemoryStorageMode;
  memories: MemoryItem[];
}> {
  const mode = getMemoryStorageMode();
  if (mode === "upstash") {
    return { mode, memories: await readUpstashMemories() };
  }
  if (mode === "local-file") {
    return { mode, memories: await readLocalFileMemories() };
  }
  return { mode, memories: [] };
}

export async function saveServerMemories(items: MemoryItem[]): Promise<void> {
  const mode = getMemoryStorageMode();
  if (mode === "upstash") {
    await writeUpstashMemories(items);
  } else if (mode === "local-file") {
    await writeLocalFileMemories(items);
  }
}

export async function upsertServerMemoryDrafts(
  drafts: MemoryDraft[],
  clientMemories?: MemoryItem[]
): Promise<{
  mode: MemoryStorageMode;
  memories: MemoryItem[];
  addedOrUpdated: MemoryItem[];
}> {
  const mode = getMemoryStorageMode();
  const base =
    mode === "client-only"
      ? (clientMemories ?? [])
      : (await listServerMemories()).memories;

  const { merged, addedOrUpdated } = mergeMemoryDrafts(base, drafts);
  if (mode !== "client-only" && addedOrUpdated.length > 0) {
    await saveServerMemories(merged);
  }
  return { mode, memories: merged, addedOrUpdated };
}

export async function createSingleServerMemory(
  draft: MemoryDraft
): Promise<{ mode: MemoryStorageMode; item: MemoryItem; memories: MemoryItem[] }> {
  const mode = getMemoryStorageMode();
  const now = new Date().toISOString();
  const item: MemoryItem = {
    id: crypto.randomUUID(),
    category: draft.category,
    title: draft.title.trim(),
    content: draft.content.trim(),
    importance: Math.min(5, Math.max(1, draft.importance ?? 3)),
    tags: Array.from(new Set(draft.tags ?? [])).slice(0, 8),
    source: draft.source ?? "manual",
    createdAt: now,
    updatedAt: now,
  };
  if (mode === "client-only") {
    return { mode, item, memories: [item] };
  }
  const existing = (await listServerMemories()).memories;
  const updated = [item, ...existing];
  await saveServerMemories(updated);
  return { mode, item, memories: updated };
}

export async function updateSingleServerMemory(
  id: string,
  patch: Partial<{
    category: MemoryCategory;
    title: string;
    content: string;
    importance: number;
    tags: string[];
  }>
): Promise<{ mode: MemoryStorageMode; item: MemoryItem | null }> {
  const mode = getMemoryStorageMode();
  if (mode === "client-only") {
    return { mode, item: null };
  }
  const existing = (await listServerMemories()).memories;
  const idx = existing.findIndex((m) => m.id === id);
  if (idx === -1) return { mode, item: null };

  const prev = existing[idx];
  const next: MemoryItem = {
    ...prev,
    category: patch.category ?? prev.category,
    title: patch.title !== undefined ? patch.title.trim() : prev.title,
    content: patch.content !== undefined ? patch.content.trim() : prev.content,
    importance:
      patch.importance !== undefined
        ? Math.min(5, Math.max(1, patch.importance))
        : prev.importance,
    tags: patch.tags !== undefined ? patch.tags.slice(0, 8) : prev.tags,
    updatedAt: new Date().toISOString(),
  };
  existing[idx] = next;
  await saveServerMemories(existing);
  return { mode, item: next };
}

export async function deleteSingleServerMemory(
  id: string
): Promise<{ mode: MemoryStorageMode; deleted: boolean }> {
  const mode = getMemoryStorageMode();
  if (mode === "client-only") {
    return { mode, deleted: false };
  }
  const existing = (await listServerMemories()).memories;
  const filtered = existing.filter((m) => m.id !== id);
  if (filtered.length === existing.length) {
    return { mode, deleted: false };
  }
  await saveServerMemories(filtered);
  return { mode, deleted: true };
}
