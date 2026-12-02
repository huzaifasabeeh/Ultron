"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useUltronVoicePlayer() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const audioLevelRef = useRef<number>(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rafRef = useRef<number | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    audioLevelRef.current = 0;
  }, []);

  const startMeterLoop = useCallback(() => {
    stopMeterLoop();
    const analyser = analyserRef.current;
    if (!analyser) return;
    const bins = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyser.getByteFrequencyData(bins);
      let sum = 0;
      const sampleCount = Math.min(bins.length, 24);
      for (let i = 0; i < sampleCount; i++) {
        sum += bins[i];
      }
      const avg = sampleCount > 0 ? sum / (sampleCount * 255) : 0;
      audioLevelRef.current = Math.min(1, avg * 1.65);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [stopMeterLoop]);

  const ensureAudioGraph = useCallback(async () => {
    if (typeof window === "undefined") return null;

    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        audioCtxRef.current = new AudioCtx();
      }
    }

    if (audioCtxRef.current?.state === "suspended") {
      await audioCtxRef.current.resume().catch(() => undefined);
    }

    if (!audioElRef.current) {
      const el = new Audio();
      el.preload = "auto";
      el.crossOrigin = "anonymous";
      audioElRef.current = el;
    }

    if (audioCtxRef.current && !analyserRef.current) {
      const analyser = audioCtxRef.current.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      analyserRef.current = analyser;
    }

    if (
      audioCtxRef.current &&
      analyserRef.current &&
      audioElRef.current &&
      !sourceNodeRef.current
    ) {
      try {
        const src = audioCtxRef.current.createMediaElementSource(
          audioElRef.current
        );
        src.connect(analyserRef.current);
        analyserRef.current.connect(audioCtxRef.current.destination);
        sourceNodeRef.current = src;
      } catch {
        // Fallback: audio still plays cleanly even if MediaElementSource fails
      }
    }

    return audioElRef.current;
  }, []);

  const stopSpeaking = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    stopMeterLoop();
    setIsSpeaking(false);
  }, [stopMeterLoop]);

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      stopSpeaking();
      setTtsError(null);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const audioEl = await ensureAudioGraph();
        if (!audioEl) return;

        const response = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const errJson = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errJson.error ?? `TTS request failed (${response.status})`);
        }

        const finishHandlers = new Promise<void>((resolve) => {
          const cleanup = () => {
            audioEl.onended = null;
            audioEl.onerror = null;
            stopMeterLoop();
            setIsSpeaking(false);
            if (objectUrlRef.current) {
              URL.revokeObjectURL(objectUrlRef.current);
              objectUrlRef.current = null;
            }
            resolve();
          };
          audioEl.onended = cleanup;
          audioEl.onerror = cleanup;
        });

        setIsSpeaking(true);
        startMeterLoop();

        const supportsMediaSource =
          typeof window !== "undefined" &&
          "MediaSource" in window &&
          MediaSource.isTypeSupported("audio/mpeg");

        if (supportsMediaSource) {
          const mediaSource = new MediaSource();
          const url = URL.createObjectURL(mediaSource);
          objectUrlRef.current = url;
          audioEl.src = url;

          await new Promise<void>((resolveOpen, rejectOpen) => {
            mediaSource.addEventListener(
              "sourceopen",
              async () => {
                try {
                  const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
                  const reader = response.body!.getReader();
                  let startedPlayback = false;

                  const waitForUpdateEnd = () =>
                    new Promise<void>((res) => {
                      if (!sourceBuffer.updating) {
                        res();
                        return;
                      }
                      sourceBuffer.addEventListener("updateend", () => res(), {
                        once: true,
                      });
                    });

                  while (true) {
                    if (controller.signal.aborted) {
                      reader.cancel().catch(() => undefined);
                      break;
                    }
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value && value.byteLength > 0) {
                      await waitForUpdateEnd();
                      if (mediaSource.readyState === "open") {
                        sourceBuffer.appendBuffer(value);
                        await waitForUpdateEnd();
                      }
                      if (!startedPlayback) {
                        startedPlayback = true;
                        audioEl.play().catch(() => undefined);
                      }
                    }
                  }

                  await waitForUpdateEnd();
                  if (mediaSource.readyState === "open") {
                    mediaSource.endOfStream();
                  }
                  if (!startedPlayback) {
                    await audioEl.play().catch(() => undefined);
                  }
                  resolveOpen();
                } catch (streamErr) {
                  rejectOpen(streamErr);
                }
              },
              { once: true }
            );
          });
        } else {
          // Progressive fallback for Safari / iOS PWA
          const blob = await response.blob();
          if (controller.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          objectUrlRef.current = url;
          audioEl.src = url;
          await audioEl.play();
        }

        await finishHandlers;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        stopMeterLoop();
        setIsSpeaking(false);
        setTtsError((err as Error).message);
      }
    },
    [ensureAudioGraph, startMeterLoop, stopMeterLoop, stopSpeaking]
  );

  useEffect(() => {
    return () => {
      stopSpeaking();
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, [stopSpeaking]);

  return {
    isSpeaking,
    ttsError,
    audioLevelRef,
    speak,
    stopSpeaking,
    ensureAudioGraph,
  };
}
