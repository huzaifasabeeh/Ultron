"use client";

import { useEffect, useRef, type MutableRefObject } from "react";

export type CoreVisualState =
  | "idle"
  | "wake"
  | "listening"
  | "thinking"
  | "speaking";

interface UltronCoreProps {
  state: CoreVisualState;
  micLevelRef: MutableRefObject<number>;
  speakerLevelRef: MutableRefObject<number>;
  onClick?: () => void;
}

const STATE_LABEL: Record<CoreVisualState, string> = {
  idle: "CORE STANDBY",
  wake: 'WAKE ARMED · SAY "HEY ULTRON"',
  listening: "LISTENING TO BOSS",
  thinking: "SYNTHESIZING RESPONSE",
  speaking: "VOICE STREAM ACTIVE",
};

export function UltronCore({
  state,
  micLevelRef,
  speakerLevelRef,
  onClick,
}: UltronCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<CoreVisualState>(state);
  const smoothEnergyRef = useRef(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const size = 320;
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2;
    const startTime = performance.now();

    const draw = (now: number) => {
      const t = (now - startTime) / 1000;
      const mode = stateRef.current;

      // Determine target audio energy
      let targetEnergy = 0.08 + Math.sin(t * 1.8) * 0.04;
      if (mode === "wake") {
        targetEnergy = 0.16 + Math.sin(t * 2.5) * 0.06;
      } else if (mode === "listening") {
        const micVal = micLevelRef.current;
        targetEnergy = Math.max(0.28 + Math.sin(t * 5.2) * 0.12, micVal * 0.95);
      } else if (mode === "thinking") {
        targetEnergy = 0.45 + Math.sin(t * 9.0) * 0.22;
      } else if (mode === "speaking") {
        const spkVal = speakerLevelRef.current;
        targetEnergy = Math.max(0.25 + Math.sin(t * 12) * 0.1, spkVal);
      }

      smoothEnergyRef.current += (targetEnergy - smoothEnergyRef.current) * 0.22;
      const e = smoothEnergyRef.current;

      ctx.clearRect(0, 0, size, size);

      // Ambient crimson + cyan radial aura
      const auraGrad = ctx.createRadialGradient(
        cx,
        cy,
        12,
        cx,
        cy,
        148
      );
      auraGrad.addColorStop(0, `rgba(255, 48, 70, ${0.42 + e * 0.36})`);
      auraGrad.addColorStop(0.45, `rgba(255, 48, 70, ${0.14 + e * 0.18})`);
      auraGrad.addColorStop(
        0.78,
        mode === "wake" || mode === "thinking"
          ? "rgba(0, 229, 255, 0.12)"
          : "rgba(0, 229, 255, 0.05)"
      );
      auraGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, 150, 0, Math.PI * 2);
      ctx.fill();

      // Outer segmented cyan tactical ring
      const outerRadius = 124 + e * 6;
      const rotSpeed = mode === "thinking" ? 1.8 : mode === "speaking" ? 0.9 : 0.28;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * rotSpeed);
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const startA = (i * Math.PI) / 3 + 0.12;
        const endA = ((i + 1) * Math.PI) / 3 - 0.16;
        ctx.strokeStyle =
          i % 2 === 0
            ? `rgba(0, 229, 255, ${0.35 + e * 0.45})`
            : `rgba(255, 48, 70, ${0.35 + e * 0.45})`;
        ctx.beginPath();
        ctx.arc(0, 0, outerRadius, startA, endA);
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating crimson notched HUD ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-t * (rotSpeed * 1.35));
      const midRadius = 96 + e * 9;
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = `rgba(255, 48, 70, ${0.5 + e * 0.45})`;
      ctx.setLineDash([18, 10, 6, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, midRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Reactive radial spectrum bars (active during listening / speaking / thinking)
      const barCount = 48;
      const barBaseRadius = 70 + e * 8;
      for (let i = 0; i < barCount; i++) {
        const angle = (i / barCount) * Math.PI * 2 + t * 0.3;
        const wave =
          mode === "speaking"
            ? Math.abs(Math.sin(t * 14 + i * 0.7)) * e * 28
            : mode === "listening"
              ? Math.abs(Math.cos(t * 9 + i * 0.5)) * e * 22
              : mode === "thinking"
                ? Math.abs(Math.sin(t * 11 + i * 0.9)) * 16
                : Math.abs(Math.sin(t * 2 + i * 0.4)) * 4;

        const r1 = barBaseRadius;
        const r2 = barBaseRadius + 3 + wave;
        const x1 = cx + Math.cos(angle) * r1;
        const y1 = cy + Math.sin(angle) * r1;
        const x2 = cx + Math.cos(angle) * r2;
        const y2 = cy + Math.sin(angle) * r2;

        ctx.strokeStyle =
          i % 6 === 0
            ? `rgba(0, 229, 255, ${0.55 + e * 0.4})`
            : `rgba(255, 48, 70, ${0.55 + e * 0.45})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Inner pulsing crimson plasma core
      const coreRadius = 46 + e * 16;
      const coreGrad = ctx.createRadialGradient(
        cx,
        cy,
        4,
        cx,
        cy,
        coreRadius
      );
      coreGrad.addColorStop(0, "#ffffff");
      coreGrad.addColorStop(0.22, "#ff8a96");
      coreGrad.addColorStop(0.58, "#ff3046");
      coreGrad.addColorStop(0.9, "rgba(180, 12, 34, 0.85)");
      coreGrad.addColorStop(1, "rgba(255, 48, 70, 0)");

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
      ctx.fill();

      // Inner geometric core reticle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.55);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.35 + e * 0.45})`;
      ctx.lineWidth = 1.2;
      const triR = 22 + e * 6;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        const px = Math.cos(a) * triR;
        const py = Math.sin(a) * triR;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [micLevelRef, speakerLevelRef]);

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <button
        type="button"
        onClick={onClick}
        aria-label={`ULTRON Core (${STATE_LABEL[state]})`}
        className="group relative flex h-[260px] w-[260px] sm:h-[300px] sm:w-[300px] items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e5ff]"
      >
        {/* Ambient backdrop glow */}
        <div
          className={`pointer-events-none absolute inset-4 rounded-full blur-3xl transition-all duration-300 ${
            state === "speaking"
              ? "bg-[#ff3046]/45 scale-110"
              : state === "listening"
                ? "bg-[#ff3046]/35 scale-105"
                : state === "thinking"
                  ? "bg-cyan-400/25 scale-105"
                  : state === "wake"
                    ? "bg-[#ff3046]/20"
                    : "bg-[#ff3046]/15"
          }`}
        />
        <canvas
          ref={canvasRef}
          className="h-full w-full cursor-pointer transition-transform duration-200 group-hover:scale-[1.02] group-active:scale-[0.98]"
        />
      </button>

      <div className="mt-1 flex items-center gap-2 rounded-full border border-white/10 bg-black/80 px-3.5 py-1 backdrop-blur-md">
        <span
          className={`h-2 w-2 rounded-full ${
            state === "listening" || state === "speaking"
              ? "animate-ping bg-[#ff3046]"
              : state === "thinking"
                ? "animate-pulse bg-[#00e5ff]"
                : state === "wake"
                  ? "bg-[#00e5ff] shadow-[0_0_8px_#00e5ff]"
                  : "bg-[#ff3046]/80"
          }`}
        />
        <span className="font-mono text-[11px] tracking-[0.22em] text-zinc-300">
          {STATE_LABEL[state]}
        </span>
      </div>
    </div>
  );
}
