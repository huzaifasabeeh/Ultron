"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  Plus,
  ShieldCheck,
  Sparkles,
  Youtube,
} from "lucide-react";
import { TopHudNav } from "@/components/TopHudNav";
import type {
  CalendarEventSummary,
  GoogleSessionStatus,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeIdeaSuggestion,
  YouTubeReplyDraft,
  YouTubeVideoSummary,
} from "@/lib/types";

export default function GoogleStudioPage() {
  const [status, setStatus] = useState<GoogleSessionStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [events, setEvents] = useState<CalendarEventSummary[]>([]);
  const [calLoading, setCalLoading] = useState(false);

  const [ytChannel, setYtChannel] = useState<YouTubeChannelStats | null>(null);
  const [ytVideos, setYtVideos] = useState<YouTubeVideoSummary[]>([]);
  const [ytComments, setYtComments] = useState<YouTubeCommentItem[]>([]);
  const [ytLoading, setYtLoading] = useState(false);

  const [ideas, setIdeas] = useState<YouTubeIdeaSuggestion[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<YouTubeReplyDraft[]>([]);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [postedIds, setPostedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generatingIdeas, setGeneratingIdeas] = useState(false);

  // Quick calendar event form
  const [evSummary, setEvSummary] = useState("");
  const [evStart, setEvStart] = useState("");
  const [evEnd, setEvEnd] = useState("");
  const [creatingEv, setCreatingEv] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchStudioData = useCallback(async () => {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    const s = (await res.json()) as GoogleSessionStatus;
    setStatus(s);

    if (s.connected) {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      setCalLoading(true);
      fetch(`/api/google/calendar?tz=${encodeURIComponent(tz)}&daysAhead=1`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.events && setEvents(d.events))
        .finally(() => setCalLoading(false));

      setYtLoading(true);
      fetch("/api/google/youtube")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) {
            setYtChannel(d.channel ?? null);
            setYtVideos(d.videos ?? []);
            setYtComments(d.comments ?? []);
          }
        })
        .finally(() => setYtLoading(false));
    }
    setLoadingStatus(false);
  }, []);

  const loadData = useCallback(async () => {
    setLoadingStatus(true);
    try {
      await fetchStudioData();
    } catch {
      setLoadingStatus(false);
    }
  }, [fetchStudioData]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => r.json() as Promise<GoogleSessionStatus>)
      .then((s) => {
        if (!active) return;
        setStatus(s);
        setLoadingStatus(false);
        if (s.connected) {
          const tz =
            Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
          setCalLoading(true);
          fetch(`/api/google/calendar?tz=${encodeURIComponent(tz)}&daysAhead=1`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => active && d?.events && setEvents(d.events))
            .finally(() => active && setCalLoading(false));

          setYtLoading(true);
          fetch("/api/google/youtube")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (!active || !d) return;
              setYtChannel(d.channel ?? null);
              setYtVideos(d.videos ?? []);
              setYtComments(d.comments ?? []);
            })
            .finally(() => active && setYtLoading(false));
        }
      })
      .catch(() => active && setLoadingStatus(false));

    return () => {
      active = false;
    };
  }, []);

  const handleDisconnect = async () => {
    await fetch("/api/auth/google/logout", { method: "POST" });
    setEvents([]);
    setYtChannel(null);
    setYtVideos([]);
    setYtComments([]);
    await loadData();
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evSummary.trim() || !evStart || !evEnd) return;
    setCreatingEv(true);
    setNotice(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/google/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: evSummary.trim(),
          startIso: new Date(evStart).toISOString(),
          endIso: new Date(evEnd).toISOString(),
          timeZone: tz,
        }),
      });
      const data = (await res.json()) as {
        event?: CalendarEventSummary;
        upgradeUrl?: string;
        error?: string;
      };
      if (res.status === 403 && data.upgradeUrl) {
        window.location.assign(
          new URL(
            data.upgradeUrl.replace("next=/", "next=/google"),
            window.location.origin
          ).toString()
        );
        return;
      }
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to create event.");
      }
      setNotice(`Meeting created: ${data.event?.summary}`);
      setEvSummary("");
      await loadData();
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setCreatingEv(false);
    }
  };

  const handleGenerateSuggestions = async () => {
    setGeneratingIdeas(true);
    setNotice(null);
    try {
      const res = await fetch("/api/google/youtube/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        ideas?: YouTubeIdeaSuggestion[];
        replies?: YouTubeReplyDraft[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to generate YouTube drafts.");
      }
      setIdeas(data.ideas ?? []);
      setReplyDrafts(data.replies ?? []);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setGeneratingIdeas(false);
    }
  };

  const handleApprovePostReply = async (draft: YouTubeReplyDraft) => {
    const replyText = draftEdits[draft.commentId] ?? draft.draftReply;
    const res = await fetch("/api/google/youtube/reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commentId: draft.commentId,
        replyText,
        approvedByBoss: true,
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      upgradeUrl?: string;
    };
    if (res.status === 403 && data.upgradeUrl) {
      window.location.assign(
        new URL(data.upgradeUrl, window.location.origin).toString()
      );
      return;
    }
    if (!res.ok) {
      setNotice(data.error ?? "Could not post reply.");
      return;
    }
    setPostedIds((prev) => ({ ...prev, [draft.commentId]: true }));
    setNotice("Approved reply posted to YouTube.");
  };

  return (
    <div className="min-h-screen bg-black text-zinc-100">
      <TopHudNav googleStatus={status} />

      <main className="mx-auto max-w-6xl px-4 py-8 space-y-6">
        {/* OAuth Status Banner */}
        <section className="rounded-2xl border border-white/10 bg-[#07080e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-cyan-300" />
                <h1 className="font-mono text-lg font-bold tracking-[0.18em] text-white">
                  GOOGLE TELEMETRY & OAUTH
                </h1>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Read-only scopes first (YouTube + Calendar). Write scopes are
                requested incrementally only when you approve event creation or
                comment publishing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {loadingStatus ? (
                <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
              ) : status?.connected ? (
                <>
                  <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-200">
                    Connected: {status.user?.email}
                  </span>
                  {!status.scopes.calendarWrite && (
                    <a
                      href="/api/auth/google/login?upgrade=calendar&next=/google"
                      className="rounded-full border border-cyan-400/50 bg-cyan-400/15 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-400/25"
                    >
                      Enable Calendar Write
                    </a>
                  )}
                  {!status.scopes.youtubeWrite && (
                    <a
                      href="/api/auth/google/login?upgrade=youtube&next=/google"
                      className="rounded-full border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-[#ff3046]/25"
                    >
                      Enable YouTube Reply Publish
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:border-rose-400 hover:text-rose-200"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </>
              ) : (
                <a
                  href="/api/auth/google/login?next=/google"
                  className="inline-flex items-center gap-2 rounded-full border border-cyan-400/60 bg-cyan-400/15 px-5 py-2 text-xs font-semibold text-cyan-100 shadow-[0_0_24px_rgba(0,229,255,0.25)] hover:bg-cyan-400/25"
                >
                  <span>Connect Google (Read-Only First)</span>
                </a>
              )}
            </div>
          </div>

          {status && !status.oauthConfigured && (
            <div className="mt-4 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-200">
              Set <span className="font-mono">GOOGLE_CLIENT_ID</span>,{" "}
              <span className="font-mono">GOOGLE_CLIENT_SECRET</span>, and{" "}
              <span className="font-mono">AUTH_SECRET</span> in{" "}
              <span className="font-mono">.env.local</span> or Vercel env vars to
              enable Google Sign-In.
            </div>
          )}

          {notice && (
            <div className="mt-4 rounded-xl border border-cyan-400/35 bg-cyan-400/10 p-3 text-xs text-cyan-100">
              {notice}
            </div>
          )}
        </section>

        {status?.connected && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Calendar Panel */}
            <section className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#07080e] p-5 space-y-4">
              <div className="flex items-center gap-2 text-cyan-300">
                <CalendarDays className="h-5 w-5" />
                <h2 className="font-mono text-sm font-bold tracking-wider">
                  CALENDAR (TODAY & TOMORROW)
                </h2>
              </div>

              {calLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
              ) : events.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No meetings scheduled for today or tomorrow.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-white/10 bg-black/60 p-3 text-xs"
                    >
                      <div className="font-semibold text-white">
                        {ev.summary}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-cyan-300">
                        {ev.isAllDay
                          ? "All Day"
                          : new Date(ev.start).toLocaleString()}
                      </div>
                      {ev.htmlLink && (
                        <a
                          href={ev.htmlLink}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-cyan-300"
                        >
                          <span>Open event</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleCreateEvent}
                className="space-y-2.5 border-t border-white/10 pt-4"
              >
                <div className="font-mono text-[11px] text-zinc-400">
                  QUICK EVENT SCHEDULER
                </div>
                <input
                  type="text"
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Meeting title"
                  className="w-full rounded-xl border border-white/15 bg-black px-3 py-2 text-xs text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="datetime-local"
                    value={evStart}
                    onChange={(e) => setEvStart(e.target.value)}
                    className="rounded-xl border border-white/15 bg-black px-2.5 py-2 text-xs text-white"
                  />
                  <input
                    type="datetime-local"
                    value={evEnd}
                    onChange={(e) => setEvEnd(e.target.value)}
                    className="rounded-xl border border-white/15 bg-black px-2.5 py-2 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingEv}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-400/50 bg-cyan-400/15 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-400/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {status.scopes.calendarWrite
                      ? "Create Calendar Event"
                      : "Authorize Write & Create"}
                  </span>
                </button>
              </form>
            </section>

            {/* YouTube Panel */}
            <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#07080e] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#ff3046]">
                  <Youtube className="h-5 w-5" />
                  <h2 className="font-mono text-sm font-bold tracking-wider">
                    YOUTUBE DATA V3 · CREATOR STUDIO
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateSuggestions}
                  disabled={generatingIdeas || !ytChannel}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff3046] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#ff4659] disabled:opacity-40"
                >
                  {generatingIdeas ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>Suggest Video Ideas & Draft Replies</span>
                </button>
              </div>

              {ytLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
              ) : !ytChannel ? (
                <p className="text-xs text-zinc-500">
                  No YouTube channel found on this account.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-white/10 bg-black/60 p-3">
                      <div className="font-mono text-[10px] text-zinc-500">
                        SUBSCRIBERS
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-white">
                        {ytChannel.subscriberCount.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-black/60 p-3">
                      <div className="font-mono text-[10px] text-zinc-500">
                        TOTAL VIEWS
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-white">
                        {ytChannel.viewCount.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-black/60 p-3">
                      <div className="font-mono text-[10px] text-zinc-500">
                        VIDEOS
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-white">
                        {ytChannel.videoCount.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  {/* Latest Videos */}
                  <div>
                    <div className="mb-2 font-mono text-[11px] text-zinc-400">
                      LATEST VIDEOS
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {ytVideos.slice(0, 4).map((v) => (
                        <div
                          key={v.id}
                          className="rounded-xl border border-white/10 bg-black/50 p-3 text-xs"
                        >
                          <div className="font-medium text-white line-clamp-2">
                            {v.title}
                          </div>
                          <div className="mt-1.5 font-mono text-[11px] text-zinc-400">
                            {v.viewCount.toLocaleString()} views ·{" "}
                            {v.likeCount.toLocaleString()} likes ·{" "}
                            {v.commentCount} comments
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Ideas & Draft Replies */}
                  {ideas.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-cyan-400/30 bg-cyan-400/[0.04] p-4">
                      <div className="font-mono text-xs font-semibold text-cyan-300">
                        SUGGESTED VIDEO IDEAS & TITLES
                      </div>
                      {ideas.map((idea, i) => (
                        <div
                          key={i}
                          className="rounded-lg border border-white/10 bg-black/50 p-3 text-xs"
                        >
                          <div className="font-semibold text-white">
                            {idea.title}
                          </div>
                          <div className="mt-1 text-zinc-300">
                            Hook: {idea.hook}
                          </div>
                          <div className="mt-0.5 text-zinc-500">
                            Angle: {idea.angle}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {replyDrafts.length > 0 && (
                    <div className="space-y-2.5 rounded-xl border border-[#ff3046]/35 bg-[#ff3046]/[0.05] p-4">
                      <div className="font-mono text-xs font-semibold text-[#ff3046]">
                        COMMENT REPLY DRAFTS (APPROVE BEFORE POSTING)
                      </div>
                      {replyDrafts.map((d) => (
                        <div
                          key={d.commentId}
                          className="rounded-xl border border-white/10 bg-black/60 p-3 text-xs space-y-2"
                        >
                          <div className="text-zinc-300">
                            <span className="font-semibold text-white">
                              {d.author}:
                            </span>{" "}
                            {d.originalComment}
                          </div>
                          <textarea
                            rows={2}
                            value={draftEdits[d.commentId] ?? d.draftReply}
                            onChange={(e) =>
                              setDraftEdits((prev) => ({
                                ...prev,
                                [d.commentId]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-white/15 bg-black p-2 text-xs text-white"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(
                                  draftEdits[d.commentId] ?? d.draftReply
                                );
                                setCopiedId(d.commentId);
                                setTimeout(() => setCopiedId(null), 1500);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-zinc-300"
                            >
                              {copiedId === d.commentId ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>Copy</span>
                            </button>
                            <button
                              type="button"
                              disabled={postedIds[d.commentId]}
                              onClick={() => handleApprovePostReply(d)}
                              className="rounded-lg bg-[#ff3046] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#ff4659] disabled:opacity-50"
                            >
                              {postedIds[d.commentId]
                                ? "Posted ✓"
                                : "Approve & Post Reply"}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Raw Top Comments */}
                  {ytComments.length > 0 && replyDrafts.length === 0 && (
                    <div>
                      <div className="mb-2 font-mono text-[11px] text-zinc-400">
                        TOP COMMENTS
                      </div>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {ytComments.slice(0, 6).map((c) => (
                          <div
                            key={c.id}
                            className="rounded-lg border border-white/10 bg-black/50 p-2.5 text-xs"
                          >
                            <div className="flex justify-between text-[11px] text-zinc-400">
                              <span className="font-semibold text-zinc-200">
                                {c.authorDisplayName}
                              </span>
                              <span>{c.likeCount} likes</span>
                            </div>
                            <p className="mt-1 text-zinc-300">{c.textDisplay}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
