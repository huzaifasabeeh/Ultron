"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Brain,
  CalendarCheck2,
  Check,
  Copy,
  Ear,
  ExternalLink,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Send,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Youtube,
} from "lucide-react";
import { TopHudNav } from "./TopHudNav";
import { UltronCore, type CoreVisualState } from "./UltronCore";
import { MorningBriefModal } from "./MorningBriefModal";
import { MeetingModePanel } from "./MeetingModePanel";
import { useUltronVoicePlayer } from "@/hooks/useUltronVoicePlayer";
import { useSpeechAssistant } from "@/hooks/useSpeechAssistant";
import {
  applyExtractedMemoriesLocally,
  fetchAllMemories,
  getWatchlistFromMemories,
  readChatHistory,
  saveWatchlistSymbols,
  writeChatHistory,
} from "@/lib/client-memory";
import { selectRelevantMemories } from "@/lib/memory-relevance";
import type {
  ChatTurn,
  DraftCalendarEvent,
  GoogleSessionStatus,
  MemoryItem,
  MorningBriefResult,
  YouTubeReplyDraft,
} from "@/lib/types";

interface HealthResponse {
  memoryStorageMode: string;
  diagnostics: {
    geminiConfigured: boolean;
    elevenLabsConfigured: boolean;
    googleOAuthConfigured: boolean;
    authSecretConfigured: boolean;
  };
}

const QUICK_PROMPTS = [
  "Aaj ki meetings batao",
  "Meeting kal 4 baje set karo",
  "YouTube channel stats aur video ideas batao",
  "Remember my goal is launching my next big project this quarter",
];

export function UltronHudClient() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [googleStatus, setGoogleStatus] = useState<GoogleSessionStatus | null>(
    null
  );
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const [inputText, setInputText] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [speechLang, setSpeechLang] = useState<"en-IN" | "en-US">("en-IN");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Morning brief modal state
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [briefData, setBriefData] = useState<MorningBriefResult | null>(null);

  // Meeting mode modal state
  const [meetingOpen, setMeetingOpen] = useState(false);

  // Editable draft reply overrides + post states
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [postedDraftIds, setPostedDraftIds] = useState<Record<string, boolean>>(
    {}
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const {
    isSpeaking,
    ttsError,
    audioLevelRef: speakerLevelRef,
    speak,
    stopSpeaking,
    ensureAudioGraph,
  } = useUltronVoicePlayer();

  const handleUserCommand = useCallback(
    async (rawMessage: string) => {
      const trimmed = rawMessage.trim();
      if (!trimmed || isThinking) return;

      await ensureAudioGraph();
      stopSpeaking();
      setStatusNotice(null);

      const userTurn: ChatTurn = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      const updatedHistory = [...chatTurns, userTurn];
      setChatTurns(updatedHistory);
      writeChatHistory(updatedHistory);
      setInputText("");
      setIsThinking(true);

      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const relevant = selectRelevantMemories(trimmed, memories, 14);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            history: chatTurns
              .slice(-8)
              .map((t) => ({ role: t.role, content: t.content })),
            timeZone,
            clientMemories: relevant,
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          spokenText?: string;
          languageMode?: "en" | "hinglish";
          memoriesSaved?: MemoryItem[];
          calendarCreated?: ChatTurn["calendarCreated"];
          calendarDraftNeedingAuth?: DraftCalendarEvent;
          youtubeDrafts?: ChatTurn["youtubeDrafts"];
          error?: string;
        };

        if (!res.ok || !data.reply) {
          throw new Error(data.error ?? "ULTRON neural link failed.");
        }

        let latestMemories = memories;
        if (data.memoriesSaved?.length) {
          latestMemories = applyExtractedMemoriesLocally(data.memoriesSaved);
          setMemories(latestMemories);
        }

        const assistantTurn: ChatTurn = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: data.reply,
          spokenText: data.spokenText ?? data.reply,
          timestamp: new Date().toISOString(),
          languageMode: data.languageMode,
          memoriesSaved: data.memoriesSaved,
          calendarCreated: data.calendarCreated,
          calendarDraftNeedingAuth: data.calendarDraftNeedingAuth,
          youtubeDrafts: data.youtubeDrafts,
        };

        const nextTurns = [...updatedHistory, assistantTurn];
        setChatTurns(nextTurns);
        writeChatHistory(nextTurns);

        // Start ElevenLabs streaming speech immediately for fast voice reply
        if (voiceOutputEnabled && assistantTurn.spokenText) {
          void speak(assistantTurn.spokenText);
        }

        // Extract subtle background facts without delaying voice output
        fetch("/api/memories/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userMessage: trimmed,
            assistantReply: data.reply,
            existingMemories: latestMemories,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((ext: { memoriesSaved?: MemoryItem[] } | null) => {
            if (ext?.memoriesSaved?.length) {
              const merged = applyExtractedMemoriesLocally(ext.memoriesSaved);
              setMemories(merged);
            }
          })
          .catch(() => undefined);
      } catch (err) {
        const msg = (err as Error).message;
        setStatusNotice(msg);
        const errTurn: ChatTurn = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `Boss, telemetry hit a snag: ${msg}`,
          timestamp: new Date().toISOString(),
        };
        const nextTurns = [...updatedHistory, errTurn];
        setChatTurns(nextTurns);
        writeChatHistory(nextTurns);
      } finally {
        setIsThinking(false);
      }
    },
    [
      chatTurns,
      ensureAudioGraph,
      isThinking,
      memories,
      speak,
      stopSpeaking,
      voiceOutputEnabled,
    ]
  );

  const {
    supported: speechSupported,
    micState,
    wakeEnabled,
    interimText,
    speechError,
    micLevelRef,
    toggleActiveListening,
    toggleWakeMode,
  } = useSpeechAssistant({
    onFinalCommand: handleUserCommand,
    isBusy: isThinking || isSpeaking,
    isSuspended: meetingOpen || briefOpen,
    lang: speechLang,
  });

  // Initial load: memories, cached chat history, Google status, health diagnostics
  useEffect(() => {
    Promise.resolve().then(() => {
      setChatTurns(readChatHistory<ChatTurn>());
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const authErr = params.get("auth_error");
        const authOk = params.get("auth");
        if (authErr) {
          setStatusNotice(`Google OAuth notice: ${authErr}`);
        } else if (authOk === "connected") {
          setStatusNotice("Google OAuth connected. Telemetry links online, Boss.");
          window.history.replaceState({}, "", "/");
        }
      }
    });

    fetchAllMemories().then((res) => setMemories(res.memories));
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => s && setGoogleStatus(s))
      .catch(() => undefined);
    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => h && setHealth(h))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatTurns.length, isThinking]);

  const watchlist = useMemo(
    () => getWatchlistFromMemories(memories),
    [memories]
  );

  const coreVisualState: CoreVisualState = isSpeaking
    ? "speaking"
    : isThinking
      ? "thinking"
      : micState === "listening"
        ? "listening"
        : wakeEnabled
          ? "wake"
          : "idle";

  const handleOpenMorningBrief = async () => {
    await ensureAudioGraph();
    setBriefOpen(true);
    if (!briefData) {
      await fetchMorningBrief();
    }
  };

  const fetchMorningBrief = async (customWatchlist?: string[]) => {
    setBriefLoading(true);
    setBriefError(null);
    try {
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/morning-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          watchlist: customWatchlist ?? watchlist,
          timeZone,
          clientMemories: memories,
        }),
      });
      const data = (await res.json()) as MorningBriefResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to generate Morning Brief.");
      }
      setBriefData(data);
    } catch (err) {
      setBriefError((err as Error).message);
    } finally {
      setBriefLoading(false);
    }
  };

  const handleUpdateWatchlist = async (nextSymbols: string[]) => {
    const updated = await saveWatchlistSymbols(nextSymbols);
    setMemories(updated);
    await fetchMorningBrief(nextSymbols);
  };

  const handleApproveAndPostReply = async (draft: YouTubeReplyDraft) => {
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
    if (!res.ok) {
      if (data.upgradeUrl) {
        window.location.assign(
          new URL(data.upgradeUrl, window.location.origin).toString()
        );
        return;
      }
      setStatusNotice(data.error ?? "Failed to post YouTube reply.");
      return;
    }
    setPostedDraftIds((prev) => ({ ...prev, [draft.commentId]: true }));
  };

  const handleCreateDraftEvent = async (draft: DraftCalendarEvent) => {
    const res = await fetch("/api/google/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    const data = (await res.json()) as {
      event?: ChatTurn["calendarCreated"];
      upgradeUrl?: string;
      error?: string;
    };
    if (res.status === 401) {
      window.location.assign(
        new URL(
          "/api/auth/google/login?upgrade=calendar&next=/",
          window.location.origin
        ).toString()
      );
      return;
    }
    if (res.status === 403 && data.upgradeUrl) {
      window.location.assign(
        new URL(data.upgradeUrl, window.location.origin).toString()
      );
      return;
    }
    if (!res.ok || !data.event) {
      setStatusNotice(data.error ?? "Could not create calendar event.");
      return;
    }
    setStatusNotice(`Calendar locked: ${data.event.summary}`);
  };

  const missingKeys = useMemo(() => {
    if (!health) return [];
    const list: string[] = [];
    if (!health.diagnostics.geminiConfigured) list.push("GEMINI_API_KEY");
    if (!health.diagnostics.elevenLabsConfigured)
      list.push("ELEVENLABS_API_KEY / VOICE_ID");
    return list;
  }, [health]);

  return (
    <div className="min-h-screen bg-black text-zinc-100 flex flex-col">
      <TopHudNav
        googleStatus={googleStatus}
        onOpenMorningBrief={handleOpenMorningBrief}
        onOpenMeetingMode={() => setMeetingOpen(true)}
      />

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pb-10 pt-4">
        {/* Missing env warning banner (never leaks values) */}
        {missingKeys.length > 0 && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div>
              <span className="font-semibold">Configuration needed:</span> Add{" "}
              <span className="font-mono text-amber-100">
                {missingKeys.join(", ")}
              </span>{" "}
              to <span className="font-mono">.env.local</span> (or Vercel env
              vars) and restart the server.
            </div>
          </div>
        )}

        {(statusNotice || speechError || ttsError) && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[#ff3046]/40 bg-[#ff3046]/10 px-4 py-2.5 text-xs text-rose-100">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-[#ff3046]" />
              <span>{statusNotice || speechError || ttsError}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-zinc-400 hover:text-white"
            >
              ×
            </button>
          </div>
        )}

        {/* Center Hero: Animated Red Core + Big Mic + Controls */}
        <section className="flex flex-col items-center justify-center py-2">
          <UltronCore
            state={coreVisualState}
            micLevelRef={micLevelRef}
            speakerLevelRef={speakerLevelRef}
            onClick={() => {
              ensureAudioGraph();
              if (isSpeaking) {
                stopSpeaking();
              } else {
                toggleActiveListening();
              }
            }}
          />

          {/* Live Speech Preview */}
          <div className="mt-3 min-h-[24px] max-w-xl text-center">
            {interimText ? (
              <p className="rounded-full border border-[#ff3046]/35 bg-[#ff3046]/10 px-4 py-1 text-xs text-rose-100">
                &ldquo;{interimText}&rdquo;
              </p>
            ) : isThinking ? (
              <p className="font-mono text-xs tracking-widest text-cyan-300 animate-pulse">
                PROCESSING NEURAL TELEMETRY...
              </p>
            ) : (
              <p className="text-xs text-zinc-500">
                {wakeEnabled
                  ? 'Listening for "Hey Ultron" — or tap the core / mic button'
                  : "Tap the mic to speak in English or Hinglish, Boss"}
              </p>
            )}
          </div>

          {/* BIG MIC BUTTON */}
          <div className="mt-5 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                ensureAudioGraph();
                if (isSpeaking) stopSpeaking();
                toggleActiveListening();
              }}
              disabled={!speechSupported && micState === "idle"}
              aria-label={
                micState === "listening" ? "Stop Listening" : "Talk to Ultron"
              }
              className={`group relative flex h-20 w-20 items-center justify-center rounded-full border-2 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                micState === "listening"
                  ? "scale-105 border-[#ff3046] bg-[#ff3046] text-white shadow-[0_0_42px_rgba(255,48,70,0.85)]"
                  : "border-[#ff3046]/70 bg-gradient-to-b from-[#ff3046]/25 to-black text-white shadow-[0_0_28px_rgba(255,48,70,0.35),0_0_16px_rgba(0,229,255,0.18)] hover:scale-105 hover:border-cyan-400/80 hover:shadow-[0_0_38px_rgba(255,48,70,0.55),0_0_22px_rgba(0,229,255,0.35)]"
              } disabled:opacity-40`}
            >
              {micState === "listening" ? (
                <MicOff className="h-8 w-8" />
              ) : (
                <Mic className="h-8 w-8 text-[#ff3046] group-hover:text-white transition-colors" />
              )}
            </button>
          </div>

          {/* Voice / Wake / Action Pills */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                ensureAudioGraph();
                toggleWakeMode();
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                wakeEnabled
                  ? "border-cyan-400 bg-cyan-400/15 text-cyan-200 shadow-[0_0_18px_rgba(0,229,255,0.28)]"
                  : "border-white/15 bg-white/[0.03] text-zinc-300 hover:border-cyan-400/40"
              }`}
            >
              <Ear className="h-3.5 w-3.5" />
              <span>
                {wakeEnabled ? 'Wake: "Hey Ultron" ON' : 'Enable "Hey Ultron"'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isSpeaking) stopSpeaking();
                setVoiceOutputEnabled((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                voiceOutputEnabled
                  ? "border-[#ff3046]/50 bg-[#ff3046]/15 text-rose-100"
                  : "border-white/15 bg-white/[0.03] text-zinc-400"
              }`}
            >
              {voiceOutputEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#ff3046]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{voiceOutputEnabled ? "Voice Reply ON" : "Voice Muted"}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setSpeechLang((l) => (l === "en-IN" ? "en-US" : "en-IN"))
              }
              className="rounded-full border border-white/15 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300 hover:border-cyan-400/40"
            >
              {speechLang === "en-IN" ? "EN + HINGLISH" : "EN-US"}
            </button>

            <button
              type="button"
              onClick={handleOpenMorningBrief}
              className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/20"
            >
              <Sun className="h-3.5 w-3.5" />
              <span>Morning Brief</span>
            </button>

            <button
              type="button"
              onClick={() => setMeetingOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/45 bg-[#ff3046]/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-[#ff3046]/20"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Meeting Mode</span>
            </button>
          </div>

          {/* Text Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUserCommand(inputText);
            }}
            className="mt-5 flex w-full max-w-2xl items-center gap-2 rounded-2xl border border-white/15 bg-[#08090f] p-1.5 shadow-[0_0_24px_rgba(0,0,0,0.6)] focus-within:border-cyan-400/60"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder='Speak or type... e.g. "Meeting kal 4 baje set karo"'
              className="flex-1 bg-transparent px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isThinking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#ff475c] disabled:opacity-40"
            >
              {isThinking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>

          {/* Starter Prompt Chips */}
          {chatTurns.length === 0 && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleUserCommand(prompt)}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 transition hover:border-cyan-400/50 hover:text-cyan-200"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Chat History Below */}
        <section className="mt-6 flex-1 rounded-2xl border border-white/10 bg-[#05060b]/90 p-4 shadow-[0_0_40px_rgba(255,48,70,0.06)]">
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#ff3046]" />
              <h2 className="font-mono text-xs font-semibold tracking-[0.2em] text-zinc-300">
                COMMAND LOG
              </h2>
              <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                {memories.length} memories active
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Link
                href="/memory"
                className="text-xs text-cyan-300 hover:underline"
              >
                Memory Vault →
              </Link>
              {chatTurns.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setChatTurns([]);
                    writeChatHistory([]);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          {chatTurns.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500">
              Awaiting your first directive, Boss.
            </div>
          ) : (
            <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
              {chatTurns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex flex-col ${
                    turn.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-2xl border px-4 py-3 text-sm ${
                      turn.role === "user"
                        ? "border-cyan-400/35 bg-cyan-400/[0.08] text-cyan-50"
                        : "border-[#ff3046]/35 bg-[#ff3046]/[0.07] text-zinc-100"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-4">
                      <span
                        className={`font-mono text-[10px] tracking-[0.18em] ${
                          turn.role === "user"
                            ? "text-cyan-300"
                            : "text-[#ff3046]"
                        }`}
                      >
                        {turn.role === "user" ? "BOSS" : "ULTRON"}
                      </span>
                      <div className="flex items-center gap-2">
                        {turn.role === "assistant" && turn.spokenText && (
                          <button
                            type="button"
                            onClick={() => {
                              ensureAudioGraph();
                              speak(turn.spokenText!);
                            }}
                            title="Play voice reply"
                            className="text-zinc-400 hover:text-[#ff3046]"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="font-mono text-[10px] text-zinc-500">
                          {new Date(turn.timestamp).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    </div>

                    <p className="whitespace-pre-wrap leading-relaxed">
                      {turn.content}
                    </p>

                    {/* Memory Saved Chips */}
                    {turn.memoriesSaved && turn.memoriesSaved.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                        {turn.memoriesSaved.map((m) => (
                          <span
                            key={m.id}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] text-emerald-200"
                          >
                            <Brain className="h-3 w-3" />
                            <span>Saved: {m.title}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Created Calendar Event Card */}
                    {turn.calendarCreated && (
                      <div className="mt-3 rounded-xl border border-cyan-400/35 bg-black/60 p-3 text-xs">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-cyan-300">
                          <CalendarCheck2 className="h-3.5 w-3.5" />
                          <span>EVENT LOCKED IN GOOGLE CALENDAR</span>
                        </div>
                        <div className="mt-1 font-semibold text-white">
                          {turn.calendarCreated.summary}
                        </div>
                        <div className="text-zinc-400">
                          {new Date(turn.calendarCreated.start).toLocaleString()}
                        </div>
                        {turn.calendarCreated.htmlLink && (
                          <a
                            href={turn.calendarCreated.htmlLink}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 inline-flex items-center gap-1 text-cyan-300 hover:underline"
                          >
                            <span>Open in Google Calendar</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}

                    {/* Draft Calendar Event Needing Write Scope */}
                    {turn.calendarDraftNeedingAuth && (
                      <div className="mt-3 rounded-xl border border-amber-400/35 bg-black/60 p-3 text-xs">
                        <div className="font-mono text-[11px] text-amber-300">
                          CALENDAR DRAFT READY · WRITE SCOPE REQUIRED
                        </div>
                        <div className="mt-1 font-semibold text-white">
                          {turn.calendarDraftNeedingAuth.summary}
                        </div>
                        <div className="text-zinc-400">
                          {new Date(
                            turn.calendarDraftNeedingAuth.startIso
                          ).toLocaleString()}{" "}
                          (TZ: {turn.calendarDraftNeedingAuth.timeZone})
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleCreateDraftEvent(turn.calendarDraftNeedingAuth!)
                          }
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-400/15 px-3 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-400/25"
                        >
                          <CalendarCheck2 className="h-3.5 w-3.5" />
                          <span>Authorize Calendar Write & Create</span>
                        </button>
                      </div>
                    )}

                    {/* YouTube Ideas & Reply Drafts */}
                    {turn.youtubeDrafts && (
                      <div className="mt-3 space-y-3 rounded-xl border border-[#ff3046]/35 bg-black/60 p-3 text-xs">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#ff3046]">
                          <Youtube className="h-4 w-4" />
                          <span>YOUTUBE DRAFTS (APPROVAL REQUIRED)</span>
                        </div>

                        {turn.youtubeDrafts.ideas.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-zinc-400">
                              NEXT VIDEO IDEAS
                            </div>
                            {turn.youtubeDrafts.ideas.map((idea, idx) => (
                              <div
                                key={idx}
                                className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5"
                              >
                                <div className="font-semibold text-white">
                                  {idea.title}
                                </div>
                                <div className="mt-0.5 text-zinc-400">
                                  Hook: {idea.hook}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {turn.youtubeDrafts.replies.length > 0 && (
                          <div className="space-y-2">
                            <div className="text-[11px] font-semibold text-zinc-400">
                              COMMENT REPLY DRAFTS
                            </div>
                            {turn.youtubeDrafts.replies.map((draft) => (
                              <div
                                key={draft.commentId}
                                className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5 space-y-2"
                              >
                                <div className="text-[11px] text-zinc-400">
                                  <span className="font-semibold text-zinc-200">
                                    {draft.author}:
                                  </span>{" "}
                                  {draft.originalComment}
                                </div>
                                <textarea
                                  rows={2}
                                  value={
                                    draftEdits[draft.commentId] ??
                                    draft.draftReply
                                  }
                                  onChange={(e) =>
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [draft.commentId]: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-white/15 bg-black/70 p-2 text-xs text-white"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(
                                        draftEdits[draft.commentId] ??
                                          draft.draftReply
                                      );
                                      setCopiedId(draft.commentId);
                                      setTimeout(() => setCopiedId(null), 1500);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md border border-white/15 px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white"
                                  >
                                    {copiedId === draft.commentId ? (
                                      <Check className="h-3 w-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                    <span>Copy</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={postedDraftIds[draft.commentId]}
                                    onClick={() =>
                                      handleApproveAndPostReply(draft)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#ff3046]/50 bg-[#ff3046]/20 px-2.5 py-1 text-[11px] font-medium text-rose-100 hover:bg-[#ff3046]/35 disabled:opacity-50"
                                  >
                                    {postedDraftIds[draft.commentId]
                                      ? "Posted ✓"
                                      : "Approve & Post"}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
          )}
        </section>
      </main>

      <MorningBriefModal
        isOpen={briefOpen}
        onClose={() => setBriefOpen(false)}
        brief={briefData}
        loading={briefLoading}
        error={briefError}
        watchlist={watchlist}
        onUpdateWatchlist={handleUpdateWatchlist}
        onRefresh={() => fetchMorningBrief()}
        onSpeakBrief={(text) => {
          ensureAudioGraph();
          speak(text);
        }}
      />

      <MeetingModePanel
        isOpen={meetingOpen}
        onClose={() => setMeetingOpen(false)}
        clientMemories={memories}
        onMemoriesSaved={(saved) => {
          const merged = applyExtractedMemoriesLocally(saved);
          setMemories(merged);
        }}
        onSpeakSummary={(text) => {
          ensureAudioGraph();
          speak(text);
        }}
      />
    </div>
  );
}
