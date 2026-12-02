"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Sun,
  TrendingUp,
  Volume2,
  X,
  Youtube,
} from "lucide-react";
import {
  MANDATORY_INVESTMENT_DISCLAIMER,
  type MorningBriefResult,
} from "@/lib/types";

interface MorningBriefModalProps {
  isOpen: boolean;
  onClose: () => void;
  brief: MorningBriefResult | null;
  loading: boolean;
  error: string | null;
  watchlist: string[];
  onUpdateWatchlist: (nextSymbols: string[]) => Promise<void>;
  onRefresh: () => Promise<void>;
  onSpeakBrief: (text: string) => void;
}

export function MorningBriefModal({
  isOpen,
  onClose,
  brief,
  loading,
  error,
  watchlist,
  onUpdateWatchlist,
  onRefresh,
  onSpeakBrief,
}: MorningBriefModalProps) {
  const [newTicker, setNewTicker] = useState("");
  const [savingTicker, setSavingTicker] = useState(false);

  if (!isOpen) return null;

  const handleAddTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTicker.trim().toUpperCase();
    if (!cleaned) return;
    setSavingTicker(true);
    try {
      await onUpdateWatchlist([...watchlist, cleaned]);
      setNewTicker("");
    } finally {
      setSavingTicker(false);
    }
  };

  const handleRemoveTicker = async (sym: string) => {
    setSavingTicker(true);
    try {
      await onUpdateWatchlist(watchlist.filter((s) => s !== sym));
    } finally {
      setSavingTicker(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-md">
      <div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-cyan-400/35 bg-[#06080e] shadow-[0_0_50px_rgba(0,229,255,0.18)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Sun className="h-5 w-5 text-cyan-300" />
            <div>
              <h2 className="font-mono text-sm font-bold tracking-[0.2em] text-white">
                PRE-MARKET MORNING BRIEF
              </h2>
              <p className="text-xs text-zinc-400">
                Calendar + YouTube + Google Search Grounded Watchlist
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {brief && (
              <button
                type="button"
                onClick={() => onSpeakBrief(brief.spokenBrief)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-[#ff3046]/25"
              >
                <Volume2 className="h-3.5 w-3.5 text-[#ff3046]" />
                <span>Speak</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/20 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Morning Brief"
              className="rounded-full border border-white/10 p-1.5 text-zinc-400 hover:border-white/30 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mandatory Disclaimer Banner */}
        <div className="flex items-center gap-2 border-b border-amber-400/25 bg-amber-500/10 px-5 py-2 text-xs font-medium text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
          <span>{brief?.disclaimer ?? MANDATORY_INVESTMENT_DISCLAIMER}</span>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Watchlist Editor */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[11px] tracking-[0.18em] text-zinc-400">
                STOCK WATCHLIST
              </span>
              <span className="text-[11px] text-zinc-500">
                Saved to Memory · {watchlist.length} symbols
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {watchlist.map((sym) => (
                <span
                  key={sym}
                  className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-2.5 py-1 font-mono text-xs text-cyan-200"
                >
                  {sym}
                  <button
                    type="button"
                    disabled={savingTicker}
                    onClick={() => handleRemoveTicker(sym)}
                    className="text-cyan-300/70 hover:text-white"
                    aria-label={`Remove ${sym}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <form onSubmit={handleAddTicker} className="mt-3 flex gap-2">
              <input
                type="text"
                value={newTicker}
                onChange={(e) => setNewTicker(e.target.value)}
                placeholder="Add ticker (e.g. TATAMOTORS, HDFCBANK, MSFT)"
                className="flex-1 rounded-lg border border-white/15 bg-black/70 px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingTicker || !newTicker.trim()}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-400/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/25 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>

          {loading && (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-[#ff3046]" />
              <p className="font-mono text-xs tracking-[0.18em] text-zinc-300">
                GATHERING CALENDAR, YOUTUBE & GROUNDED MARKET INTEL...
              </p>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-xl border border-[#ff3046]/50 bg-[#ff3046]/10 p-4 text-sm text-rose-200">
              {error}
            </div>
          )}

          {brief && !loading && (
            <>
              <div className="rounded-xl border border-[#ff3046]/35 bg-[#ff3046]/[0.07] p-4">
                <p className="text-sm font-medium text-white">{brief.greeting}</p>
              </div>

              {/* Calendar + YouTube Grid */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="mb-2 flex items-center gap-2 text-cyan-300">
                    <CalendarDays className="h-4 w-4" />
                    <h3 className="font-mono text-xs font-semibold tracking-wider">
                      TODAY&apos;S CALENDAR
                    </h3>
                  </div>
                  {!brief.calendar.connected ? (
                    <p className="text-xs text-zinc-400">
                      {brief.calendar.note}
                    </p>
                  ) : brief.calendar.events.length === 0 ? (
                    <p className="text-xs text-zinc-400">
                      Clear schedule today, Boss. Zero meetings booked.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {brief.calendar.events.map((ev) => (
                        <li
                          key={ev.id}
                          className="rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-xs"
                        >
                          <div className="font-medium text-white">
                            {ev.summary}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-cyan-300/80">
                            {ev.isAllDay
                              ? "All Day"
                              : new Date(ev.start).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="mb-2 flex items-center gap-2 text-[#ff3046]">
                    <Youtube className="h-4 w-4" />
                    <h3 className="font-mono text-xs font-semibold tracking-wider">
                      YOUTUBE NUMBERS
                    </h3>
                  </div>
                  {!brief.youtube.connected || !brief.youtube.channel ? (
                    <p className="text-xs text-zinc-400">
                      {brief.youtube.note ?? "Channel unavailable."}
                    </p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      <div className="font-medium text-white">
                        {brief.youtube.channel.title}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg border border-white/10 bg-black/50 p-2">
                          <div className="text-[10px] text-zinc-500">SUBS</div>
                          <div className="font-mono text-sm font-bold text-white">
                            {brief.youtube.channel.subscriberCount.toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/50 p-2">
                          <div className="text-[10px] text-zinc-500">VIEWS</div>
                          <div className="font-mono text-sm font-bold text-white">
                            {brief.youtube.channel.viewCount.toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/50 p-2">
                          <div className="text-[10px] text-zinc-500">VIDEOS</div>
                          <div className="font-mono text-sm font-bold text-white">
                            {brief.youtube.channel.videoCount.toLocaleString()}
                          </div>
                        </div>
                      </div>
                      {brief.youtube.latestVideo && (
                        <div className="rounded-lg border border-white/10 bg-black/40 p-2 text-[11px] text-zinc-300">
                          Latest: <span className="text-white">{brief.youtube.latestVideo.title}</span>{" "}
                          ({brief.youtube.latestVideo.viewCount.toLocaleString()} views)
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Grounded Market Brief */}
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-cyan-300">
                    <TrendingUp className="h-4 w-4" />
                    <h3 className="font-mono text-xs font-semibold tracking-wider">
                      MARKET & WATCHLIST INTEL (GOOGLE SEARCH GROUNDED)
                    </h3>
                  </div>
                  <span className="rounded border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                    {brief.disclaimer}
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-zinc-200">
                  {brief.market.summary}
                </p>

                {brief.market.highlights.length > 0 && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {brief.market.highlights.map((item, idx) => (
                      <div
                        key={`${item.symbol}-${idx}`}
                        className="rounded-lg border border-white/10 bg-black/60 p-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-white">
                            {item.symbol}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
                              item.sentiment === "bullish"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : item.sentiment === "bearish"
                                  ? "bg-[#ff3046]/20 text-rose-300"
                                  : "bg-cyan-400/15 text-cyan-200"
                            }`}
                          >
                            {item.sentiment}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-zinc-300">
                          {item.headline}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {brief.market.citations.length > 0 && (
                  <div className="mt-4 border-t border-white/10 pt-3">
                    <div className="mb-1.5 font-mono text-[10px] tracking-wider text-zinc-500">
                      GROUNDED SOURCES
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {brief.market.citations.map((cite) => (
                        <a
                          key={cite.url}
                          href={cite.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-400"
                        >
                          <span className="max-w-[180px] truncate">
                            {cite.title}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
