"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { parseWakePhrase } from "@/lib/prompts";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => SpeechRecognitionInstance;

export type MicState = "idle" | "wake" | "listening";

function playWakeChime() {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(520, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    osc2.frequency.setValueAtTime(780, now + 0.04);
    osc2.frequency.exponentialRampToValueAtTime(1180, now + 0.18);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now + 0.03);
    osc1.stop(now + 0.26);
    osc2.stop(now + 0.26);
    setTimeout(() => ctx.close().catch(() => undefined), 350);
  } catch {
    // Ignore audio context errors
  }
}

const subscribeNoop = () => () => {};

function getSpeechSupportSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function useSpeechAssistant(options: {
  onFinalCommand: (transcript: string) => void;
  isBusy: boolean;
  isSuspended: boolean;
  lang?: string;
}) {
  const { onFinalCommand, isBusy, isSuspended, lang = "en-IN" } = options;

  const supported = useSyncExternalStore(
    subscribeNoop,
    getSpeechSupportSnapshot,
    () => true
  );
  const [micState, setMicState] = useState<MicState>("idle");
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [speechError, setSpeechError] = useState<string | null>(null);

  const micLevelRef = useRef<number>(0);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const modeRef = useRef<MicState>("idle");
  const wakeEnabledRef = useRef(false);
  const busyRef = useRef(isBusy);
  const suspendedRef = useRef(isSuspended);
  const onCommandRef = useRef(onFinalCommand);
  const startSessionRef = useRef<(mode: Exclude<MicState, "idle">) => void>(
    () => {}
  );
  const finalBufferRef = useRef("");
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);

  useEffect(() => {
    busyRef.current = isBusy;
  }, [isBusy]);

  useEffect(() => {
    suspendedRef.current = isSuspended;
  }, [isSuspended]);

  useEffect(() => {
    onCommandRef.current = onFinalCommand;
  }, [onFinalCommand]);

  const stopMicMeter = useCallback(() => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    micLevelRef.current = 0;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => undefined);
      micCtxRef.current = null;
    }
  }, []);

  const startMicMeter = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    if (mediaStreamRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      micCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        micLevelRef.current = Math.min(1, (sum / (data.length * 255)) * 2.2);
        micRafRef.current = requestAnimationFrame(tick);
      };
      micRafRef.current = requestAnimationFrame(tick);
    } catch {
      // SpeechRecognition can still operate even if getUserMedia meter is skipped
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopRecognitionInstance = useCallback(() => {
    clearTimers();
    if (recognitionRef.current) {
      const inst = recognitionRef.current;
      recognitionRef.current = null;
      inst.onresult = null;
      inst.onerror = null;
      inst.onend = null;
      try {
        inst.abort();
      } catch {
        // Ignore
      }
    }
  }, [clearTimers]);

  const startSession = useCallback(
    (targetMode: Exclude<MicState, "idle">) => {
      if (typeof window === "undefined") return;
      const w = window as unknown as {
        SpeechRecognition?: SpeechCtor;
        webkitSpeechRecognition?: SpeechCtor;
      };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Ctor) {
        setSpeechError(
          "Web Speech API is unavailable in this browser. Use Chrome/Edge or type below."
        );
        return;
      }

      stopRecognitionInstance();
      setSpeechError(null);
      finalBufferRef.current = "";
      setInterimText("");

      modeRef.current = targetMode;
      setMicState(targetMode);

      if (targetMode === "listening") {
        void startMicMeter();
      } else {
        stopMicMeter();
      }

      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;
      recognitionRef.current = rec;

      const commitCommand = (text: string) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        finalBufferRef.current = "";
        setInterimText("");
        stopRecognitionInstance();
        stopMicMeter();
        modeRef.current = "idle";
        setMicState("idle");
        onCommandRef.current(trimmed);
      };

      rec.onresult = (event) => {
        let interim = "";
        let latestFinal = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? "";
          if (result.isFinal) {
            latestFinal += ` ${text}`;
          } else {
            interim += ` ${text}`;
          }
        }

        if (modeRef.current === "wake") {
          const combined = `${latestFinal} ${interim}`.trim();
          const wake = parseWakePhrase(combined);
          if (wake.triggered) {
            playWakeChime();
            if (latestFinal.trim() && wake.remainder.length >= 3) {
              commitCommand(wake.remainder);
              return;
            }
            // Transition into active listening mode
            modeRef.current = "listening";
            setMicState("listening");
            finalBufferRef.current = wake.remainder;
            setInterimText(wake.remainder);
            void startMicMeter();
          }
          return;
        }

        // Active listening mode
        if (latestFinal.trim()) {
          finalBufferRef.current = `${finalBufferRef.current} ${latestFinal}`.trim();
        }
        const livePreview = `${finalBufferRef.current} ${interim}`.trim();
        setInterimText(livePreview);

        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        if (finalBufferRef.current || interim.trim()) {
          silenceTimerRef.current = setTimeout(() => {
            const toSend = (
              finalBufferRef.current || interim
            ).trim();
            if (toSend) {
              commitCommand(toSend);
            }
          }, 1350);
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === "no-speech" || ev.error === "aborted") {
          return;
        }
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setSpeechError(
            "Microphone permission denied. Allow mic access in browser settings."
          );
          wakeEnabledRef.current = false;
          setWakeEnabled(false);
          modeRef.current = "idle";
          setMicState("idle");
          stopMicMeter();
          stopRecognitionInstance();
          return;
        }
        setSpeechError(`Voice recognition note: ${ev.error}`);
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (
          modeRef.current === "listening" &&
          finalBufferRef.current.trim()
        ) {
          commitCommand(finalBufferRef.current);
          return;
        }
        if (
          wakeEnabledRef.current &&
          !busyRef.current &&
          !suspendedRef.current &&
          modeRef.current !== "idle"
        ) {
          restartTimerRef.current = setTimeout(() => {
            if (wakeEnabledRef.current && !busyRef.current && !suspendedRef.current) {
              startSessionRef.current("wake");
            }
          }, 300);
        } else if (modeRef.current !== "idle") {
          modeRef.current = "idle";
          setMicState("idle");
          stopMicMeter();
        }
      };

      try {
        rec.start();
      } catch {
        modeRef.current = "idle";
        setMicState("idle");
        stopMicMeter();
      }
    },
    [lang, startMicMeter, stopMicMeter, stopRecognitionInstance]
  );

  useEffect(() => {
    startSessionRef.current = startSession;
  }, [startSession]);

  // Suspend recognition during TTS playback or Meeting Mode, and restore wake mode after
  useEffect(() => {
    if (isBusy || isSuspended) {
      if (modeRef.current === "wake") {
        stopRecognitionInstance();
        modeRef.current = "idle";
        setMicState("idle");
      }
      return;
    }

    if (wakeEnabledRef.current && modeRef.current === "idle") {
      const timer = setTimeout(() => {
        if (wakeEnabledRef.current && !busyRef.current && !suspendedRef.current) {
          startSession("wake");
        }
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [isBusy, isSuspended, startSession, stopRecognitionInstance]);

  const toggleActiveListening = useCallback(() => {
    if (modeRef.current === "listening") {
      const buffered = finalBufferRef.current.trim();
      stopRecognitionInstance();
      stopMicMeter();
      modeRef.current = "idle";
      setMicState("idle");
      setInterimText("");
      if (buffered) {
        onCommandRef.current(buffered);
      }
      return;
    }
    startSession("listening");
  }, [startSession, stopMicMeter, stopRecognitionInstance]);

  const toggleWakeMode = useCallback(() => {
    const next = !wakeEnabledRef.current;
    wakeEnabledRef.current = next;
    setWakeEnabled(next);
    if (next) {
      if (!busyRef.current && !suspendedRef.current) {
        startSession("wake");
      }
    } else {
      stopRecognitionInstance();
      stopMicMeter();
      modeRef.current = "idle";
      setMicState("idle");
      setInterimText("");
    }
  }, [startSession, stopMicMeter, stopRecognitionInstance]);

  useEffect(() => {
    return () => {
      stopRecognitionInstance();
      stopMicMeter();
    };
  }, [stopMicMeter, stopRecognitionInstance]);

  return {
    supported,
    micState,
    wakeEnabled,
    interimText,
    speechError,
    micLevelRef,
    toggleActiveListening,
    toggleWakeMode,
  };
}
