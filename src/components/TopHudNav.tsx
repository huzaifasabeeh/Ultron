"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Brain,
  CalendarDays,
  Cpu,
  Radio,
  Sun,
} from "lucide-react";
import type { GoogleSessionStatus } from "@/lib/types";

interface TopHudNavProps {
  googleStatus?: GoogleSessionStatus | null;
  onOpenMorningBrief?: () => void;
  onOpenMeetingMode?: () => void;
}

export function TopHudNav({
  googleStatus,
  onOpenMorningBrief,
  onOpenMeetingMode,
}: TopHudNavProps) {
  const pathname = usePathname();

  const navLinkClass = (href: string) =>
    `inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium tracking-wide transition ${
      pathname === href
        ? "border border-[#ff3046]/60 bg-[#ff3046]/15 text-white shadow-[0_0_16px_rgba(255,48,70,0.25)]"
        : "border border-white/10 bg-white/[0.03] text-zinc-300 hover:border-cyan-400/50 hover:text-cyan-300"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-black/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-full border border-[#ff3046]/60 bg-[#ff3046]/15 shadow-[0_0_18px_rgba(255,48,70,0.4)]">
            <Cpu className="h-4 w-4 text-[#ff3046]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold tracking-[0.28em] text-white">
                ULTRON
              </span>
              <span className="rounded border border-cyan-400/30 bg-cyan-400/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                MK-I
              </span>
            </div>
            <p className="text-[10px] tracking-[0.16em] text-zinc-500">
              PERSONAL TACTICAL AI
            </p>
          </div>
        </Link>

        <nav className="flex flex-wrap items-center gap-2">
          <Link href="/" className={navLinkClass("/")}>
            <Cpu className="h-3.5 w-3.5" />
            <span>Core</span>
          </Link>
          <Link href="/memory" className={navLinkClass("/memory")}>
            <Brain className="h-3.5 w-3.5" />
            <span>Memory</span>
          </Link>
          <Link href="/google" className={navLinkClass("/google")}>
            <CalendarDays className="h-3.5 w-3.5" />
            <span>Google</span>
            {googleStatus?.connected ? (
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#00e5ff]" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" />
            )}
          </Link>

          {onOpenMorningBrief && (
            <button
              type="button"
              onClick={onOpenMorningBrief}
              className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-400/20 hover:shadow-[0_0_16px_rgba(0,229,255,0.28)]"
            >
              <Sun className="h-3.5 w-3.5 text-cyan-300" />
              <span>Morning Brief</span>
            </button>
          )}

          {onOpenMeetingMode && (
            <button
              type="button"
              onClick={onOpenMeetingMode}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-[#ff3046]/25 hover:shadow-[0_0_16px_rgba(255,48,70,0.3)]"
            >
              <Radio className="h-3.5 w-3.5 text-[#ff3046]" />
              <span>Meeting Mode</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
