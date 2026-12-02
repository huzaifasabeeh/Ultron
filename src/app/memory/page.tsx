"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Brain,
  Check,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { TopHudNav } from "@/components/TopHudNav";
import {
  createMemoryRecord,
  deleteMemoryRecord,
  fetchAllMemories,
  getWatchlistFromMemories,
  saveWatchlistSymbols,
  updateMemoryRecord,
} from "@/lib/client-memory";
import type { MemoryCategory, MemoryItem } from "@/lib/types";

const CATEGORIES: Array<{ value: MemoryCategory | "all"; label: string }> = [
  { value: "all", label: "All" },
  { value: "profile", label: "Profile" },
  { value: "goal", label: "Goals" },
  { value: "preference", label: "Preferences" },
  { value: "person", label: "People" },
  { value: "task", label: "Tasks" },
  { value: "meeting", label: "Meetings" },
  { value: "watchlist", label: "Watchlist" },
];

export default function MemoryPage() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [storageMode, setStorageMode] = useState<string>("loading");
  const [activeCategory, setActiveCategory] = useState<MemoryCategory | "all">(
    "all"
  );
  const [searchQuery, setSearchQuery] = useState("");

  // Add form state
  const [newCategory, setNewCategory] = useState<MemoryCategory>("goal");
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newImportance, setNewImportance] = useState(4);
  const [savingNew, setSavingNew] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>("goal");
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editImportance, setEditImportance] = useState(3);

  // Quick Watchlist ticker
  const [tickerInput, setTickerInput] = useState("");

  useEffect(() => {
    fetchAllMemories().then((res) => {
      setMemories(res.memories);
      setStorageMode(res.mode);
    });
  }, []);

  const watchlist = useMemo(
    () => getWatchlistFromMemories(memories),
    [memories]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((m) => {
      if (activeCategory !== "all" && m.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [activeCategory, memories, searchQuery]);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setSavingNew(true);
    try {
      const updated = await createMemoryRecord({
        category: newCategory,
        title: newTitle.trim(),
        content: newContent.trim(),
        importance: newImportance,
        source: "manual",
      });
      setMemories(updated);
      setNewTitle("");
      setNewContent("");
    } finally {
      setSavingNew(false);
    }
  };

  const startEdit = (m: MemoryItem) => {
    setEditingId(m.id);
    setEditCategory(m.category);
    setEditTitle(m.title);
    setEditContent(m.content);
    setEditImportance(m.importance);
  };

  const handleSaveEdit = async (id: string) => {
    const updated = await updateMemoryRecord(id, {
      category: editCategory,
      title: editTitle,
      content: editContent,
      importance: editImportance,
    });
    setMemories(updated);
    setEditingId(null);
  };

  const handleDelete = async (id: string) => {
    const updated = await deleteMemoryRecord(id);
    setMemories(updated);
  };

  const handleAddTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = tickerInput.trim().toUpperCase();
    if (!sym) return;
    const updated = await saveWatchlistSymbols([...watchlist, sym]);
    setMemories(updated);
    setTickerInput("");
  };

  const handleRemoveTicker = async (sym: string) => {
    const updated = await saveWatchlistSymbols(
      watchlist.filter((s) => s !== sym)
    );
    setMemories(updated);
  };

  return (
    <div className="min-h-screen bg-black text-zinc-100">
      <TopHudNav />

      <main className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Brain className="h-6 w-6 text-[#ff3046]" />
              <h1 className="font-mono text-xl font-bold tracking-[0.18em] text-white">
                MEMORY VAULT
              </h1>
            </div>
            <p className="mt-1 text-sm text-zinc-400">
              Facts Ultron learns about Boss from voice chats & meetings.
              Relevant memories are injected automatically on every request.
            </p>
          </div>
          <span className="rounded-full border border-cyan-400/35 bg-cyan-400/10 px-3 py-1 font-mono text-[11px] text-cyan-200">
            STORE: {storageMode.toUpperCase()} · {memories.length} MEMORIES
          </span>
        </div>

        {/* Stock Watchlist Manager */}
        <section className="rounded-2xl border border-cyan-400/30 bg-[#070910] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="font-mono text-xs font-semibold tracking-wider text-cyan-300">
              MORNING BRIEF WATCHLIST
            </span>
            <span className="text-xs text-zinc-500">
              Used by Morning Brief with Google Search grounding
            </span>
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {watchlist.map((sym) => (
              <span
                key={sym}
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-3 py-1 font-mono text-xs text-cyan-200"
              >
                {sym}
                <button
                  type="button"
                  onClick={() => handleRemoveTicker(sym)}
                  className="text-cyan-300/70 hover:text-white"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <form onSubmit={handleAddTicker} className="flex gap-2 max-w-md">
            <input
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value)}
              placeholder="Add stock or index (e.g. INFY, ZOMATO, TSLA)"
              className="flex-1 rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl border border-cyan-400/50 bg-cyan-400/15 px-3.5 py-2 text-xs font-medium text-cyan-100 hover:bg-cyan-400/25"
            >
              Add Ticker
            </button>
          </form>
        </section>

        {/* Add Memory Card */}
        <section className="rounded-2xl border border-[#ff3046]/35 bg-[#08060b] p-5">
          <h2 className="mb-3 font-mono text-xs font-semibold tracking-[0.18em] text-[#ff3046]">
            ADD NEW MEMORY
          </h2>
          <form onSubmit={handleAddMemory} className="grid gap-3 sm:grid-cols-12">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
              className="sm:col-span-3 rounded-xl border border-white/15 bg-black px-3 py-2.5 text-sm text-white"
            >
              {CATEGORIES.filter((c) => c.value !== "all").map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Title (e.g. Boss Name / Daily Routine)"
              className="sm:col-span-6 rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
            />
            <select
              value={newImportance}
              onChange={(e) => setNewImportance(Number(e.target.value))}
              className="sm:col-span-3 rounded-xl border border-white/15 bg-black px-3 py-2.5 text-sm text-white"
            >
              <option value={5}>Priority 5 (Core)</option>
              <option value={4}>Priority 4 (High)</option>
              <option value={3}>Priority 3 (Normal)</option>
              <option value={2}>Priority 2 (Low)</option>
              <option value={1}>Priority 1 (Note)</option>
            </select>
            <input
              type="text"
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Detail Ultron should remember..."
              className="sm:col-span-9 rounded-xl border border-white/15 bg-black px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingNew || !newTitle.trim() || !newContent.trim()}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#ff3046] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#ff4659] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>Save Memory</span>
            </button>
          </form>
        </section>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setActiveCategory(c.value)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  activeCategory === c.value
                    ? "border border-[#ff3046] bg-[#ff3046]/20 text-white"
                    : "border border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search memories..."
              className="w-full rounded-full border border-white/15 bg-[#08090f] py-2 pl-9 pr-4 text-xs text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Memory Cards */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#06070c] p-10 text-center text-sm text-zinc-500">
            No memories match this filter yet. Chat with Ultron or add one
            above.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((mem) => (
              <div
                key={mem.id}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#07080e] p-4 transition hover:border-cyan-400/35"
              >
                {editingId === mem.id ? (
                  <div className="space-y-2.5">
                    <div className="flex gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) =>
                          setEditCategory(e.target.value as MemoryCategory)
                        }
                        className="rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-xs text-white"
                      >
                        {CATEGORIES.filter((c) => c.value !== "all").map(
                          (c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          )
                        )}
                      </select>
                      <select
                        value={editImportance}
                        onChange={(e) =>
                          setEditImportance(Number(e.target.value))
                        }
                        className="rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-xs text-white"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            Priority {n}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-black px-3 py-1.5 text-sm text-white"
                    />
                    <textarea
                      rows={3}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-black p-2.5 text-xs text-zinc-200"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-300"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(mem.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-black"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="rounded-full border border-[#ff3046]/40 bg-[#ff3046]/15 px-2.5 py-0.5 font-mono text-[10px] uppercase text-rose-200">
                          {mem.category}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          IMP {mem.importance}/5 · {mem.source}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-white">
                        {mem.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                        {mem.content}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-2.5">
                      <span className="font-mono text-[10px] text-zinc-500">
                        {new Date(mem.updatedAt).toLocaleDateString()}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEdit(mem)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-cyan-400/50 hover:text-cyan-200"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(mem.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-zinc-400 hover:border-[#ff3046]/50 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
