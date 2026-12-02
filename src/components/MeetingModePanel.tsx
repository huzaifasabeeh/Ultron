"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Brain,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Sparkles,
  Square,
  Volume2,
  X,
} from "lucide-react";
import type { MeetingSummaryResult, MemoryItem } from "@/lib/types";

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

interface MeetingModePanelProps {
  isOpen: boolean;
  onClose: () => void;
  clientMemories: MemoryItem[];
  onMemoriesSaved: (items: MemoryItem[]) => void;
  onSpeakSummary: (text: string) => void;
}

export function MeetingModePanel({
  isOpen,
  onClose,
  clientMemories,
  onMemoriesSaved,
  onSpeakSummary,
}: MeetingModePanelProps) {
  const [title, setTitle] = useState("");
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lang, setLang] = useState<"en-IN" | "en-US">("en-IN");
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MeetingSummaryResult | null>(null);

  const recRef = useRef<SpeechRecLike | null>(null);
  const recordingRef = useRef(false);

  const stopCapture = useCallback(() => {
    recordingRef.current = false;
    setIsRecording(false);
    setInterim("");
    if (recRef.current) {
      const r = recRef.current;
      recRef.current = null;
      r.onresult = null;
      r.onerror = null;
      r.onend = null;
      try {
        r.abort();
      } catch {
        // Ignore
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      recordingRef.current = false;
      if (recRef.current) {
        const r = recRef.current;
        recRef.current = null;
        r.onresult = null;
        r.onerror = null;
        r.onend = null;
        try {
          r.abort();
        } catch {
          // Ignore
        }
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isRecording) return;
    const interval = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isRecording]);

  const startCapture = useCallback(() => {
    if (typeof window === "undefined") return;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setError(
        "SpeechRecognition is unavailable in this browser. You can paste or type meeting notes directly below."
      );
      return;
    }

    setError(null);
    setResult(null);
    recordingRef.current = true;
    setIsRecording(true);

    const launch = () => {
      if (!recordingRef.current) return;
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;
      recRef.current = rec;

      rec.onresult = (ev) => {
        let finalChunk = "";
        let interimChunk = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item[0]?.transcript ?? "";
          if (item.isFinal) finalChunk += ` ${text}`;
          else interimChunk += ` ${text}`;
        }
        if (finalChunk.trim()) {
          setTranscript((prev) =>
            prev ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()
          );
        }
        setInterim(interimChunk.trim());
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setError("Microphone access denied.");
          stopCapture();
        }
      };

      rec.onend = () => {
        if (recordingRef.current) {
          setTimeout(launch, 250);
        }
      };

      try {
        rec.start();
      } catch {
        stopCapture();
      }
    };

    launch();
  }, [lang, stopCapture]);

  const handleSummarize = async () => {
    stopCapture();
    const combined = `${transcript} ${interim}`.trim();
    if (combined.length < 10) {
      setError("Capture or paste at least a short meeting snippet first.");
      return;
    }

    setSummarizing(true);
    setError(null);
    try {
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/meeting/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || undefined,
          transcript: combined,
          timeZone,
          clientMemories,
        }),
      });
      const data = (await res.json()) as MeetingSummaryResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to summarize meeting.");
      }
      setResult(data);
      if (data.memoriesSaved?.length) {
        onMemoriesSaved(data.memoriesSaved);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSummarizing(false);
    }
  };

  if (!isOpen) return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-md">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#ff3046]/45 bg-[#07060a] shadow-[0_0_55px_rgba(255,48,70,0.22)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Radio
              className={`h-5 w-5 ${
                isRecording ? "animate-pulse text-[#ff3046]" : "text-cyan-300"
              }`}
            />
            <div>
              <h2 className="font-mono text-sm font-bold tracking-[0.2em] text-white">
                MEETING MODE · SPEAKER CAPTURE
              </h2>
              <p className="text-xs text-zinc-400">
                Listens on speaker, generates summary + action items, logs to
                Memory
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCapture();
              onClose();
            }}
            aria-label="Close Meeting Mode"
            className="rounded-full border border-white/10 p-1.5 text-zinc-400 hover:border-white/30 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={isRecording ? stopCapture : startCapture}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold tracking-wider transition ${
                  isRecording
                    ? "border border-[#ff3046] bg-[#ff3046]/25 text-white shadow-[0_0_24px_rgba(255,48,70,0.4)]"
                    : "border border-cyan-400/50 bg-cyan-400/15 text-cyan-100 hover:bg-cyan-400/25"
                }`}
              >
                {isRecording ? (
                  <>
                    <MicOff className="h-4 w-4 text-[#ff3046]" />
                    <span>Pause Listening</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-cyan-300" />
                    <span>Start Listening</span>
                  </>
                )}
              </button>

              <div className="font-mono text-sm text-zinc-300">
                {mins}:{secs}
              </div>

              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as "en-IN" | "en-US")}
                className="rounded-lg border border-white/15 bg-black px-2.5 py-1.5 text-xs text-zinc-200"
              >
                <option value="en-IN">EN + Hinglish (en-IN)</option>
                <option value="en-US">English (en-US)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleSummarize}
              disabled={summarizing}
              className="inline-flex items-center gap-2 rounded-full border border-[#ff3046]/60 bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white shadow-[0_0_24px_rgba(255,48,70,0.4)] transition hover:bg-[#ff4659] disabled:opacity-50"
            >
              {summarizing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Square className="h-3.5 w-3.5 fill-current" />
              )}
              <span>
                {summarizing ? "Summarizing..." : "Stop & Summarize"}
              </span>
            </button>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional meeting title (e.g. Client Pitch / Sprint Sync)"
            className="w-full rounded-xl border border-white/15 bg-black/70 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
          />

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono text-[11px] tracking-wider text-zinc-400">
                LIVE TRANSCRIPT / NOTES
              </span>
              {transcript && (
                <button
                  type="button"
                  onClick={() => {
                    setTranscript("");
                    setInterim("");
                    setElapsedSec(0);
                    setResult(null);
                  }}
                  className="text-[11px] text-zinc-500 hover:text-zinc-300"
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              rows={6}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Put your call on speaker and tap Start Listening — or paste meeting notes here..."
              className="w-full rounded-xl border border-white/15 bg-black/75 p-3.5 text-sm leading-relaxed text-zinc-100 placeholder-zinc-600 focus:border-[#ff3046]/60 focus:outline-none"
            />
            {interim && (
              <div className="mt-1.5 rounded-lg border border-cyan-400/25 bg-cyan-400/5 px-3 py-1.5 text-xs italic text-cyan-200">
                Listening: {interim}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-[#ff3046]/45 bg-[#ff3046]/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-4 rounded-xl border border-cyan-400/35 bg-cyan-400/[0.04] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono text-cyan-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>SUMMARY SAVED TO MEMORY</span>
                  </div>
                  <h3 className="mt-0.5 text-base font-bold text-white">
                    {result.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSpeakSummary(result.spokenSummary)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-[#ff3046]/25"
                >
                  <Volume2 className="h-3.5 w-3.5 text-[#ff3046]" />
                  <span>Speak Debrief</span>
                </button>
              </div>

              <p className="text-sm leading-relaxed text-zinc-200">
                {result.executiveSummary}
              </p>

              {result.keyDecisions.length > 0 && (
                <div>
                  <h4 className="mb-1.5 font-mono text-[11px] tracking-wider text-zinc-400">
                    KEY DECISIONS
                  </h4>
                  <ul className="space-y-1 text-xs text-zinc-200">
                    {result.keyDecisions.map((d, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-cyan-400">▸</span>
                        <span>{d}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.actionItems.length > 0 && (
                <div>
                  <h4 className="mb-1.5 font-mono text-[11px] tracking-wider text-zinc-400">
                    ACTION ITEMS
                  </h4>
                  <ul className="space-y-1.5">
                    {result.actionItems.map((item, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-xs text-zinc-100"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ff3046]" />
                        <div>
                          <span>{item.task}</span>
                          {(item.owner || item.due) && (
                            <span className="ml-2 font-mono text-[10px] text-cyan-300">
                              {[item.owner, item.due].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.memoriesSaved.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-emerald-300">
                  <Brain className="h-3.5 w-3.5" />
                  <span>
                    Saved {result.memoriesSaved.length} item(s) to Memory Vault.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
