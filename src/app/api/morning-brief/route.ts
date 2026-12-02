import { NextRequest, NextResponse } from "next/server";
import { getGeminiConfig } from "@/lib/env";
import { createGeminiClient } from "@/lib/gemini";
import {
  fetchCalendarEvents,
  fetchYouTubeDashboard,
} from "@/lib/google-apis";
import { getValidGoogleSession } from "@/lib/google-auth";
import { extractWatchlistSymbols } from "@/lib/memory-relevance";
import { listServerMemories } from "@/lib/memory-store";
import { sanitizeForSpeech } from "@/lib/prompts";
import {
  DEFAULT_WATCHLIST,
  MANDATORY_INVESTMENT_DISCLAIMER,
  type CalendarEventSummary,
  type GroundingCitation,
  type MemoryItem,
  type MorningBriefResult,
  type YouTubeChannelStats,
  type YouTubeVideoSummary,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { apiKey } = getGeminiConfig();
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "GEMINI_API_KEY is missing. Add it to .env.local or Vercel Environment Variables.",
          code: "MISSING_GEMINI_ENV",
        },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      watchlist?: string[];
      timeZone?: string;
      clientMemories?: MemoryItem[];
    };

    const timeZone = body.timeZone?.trim() || "Asia/Kolkata";
    const serverMem = await listServerMemories();
    const memories =
      serverMem.mode === "client-only"
        ? (body.clientMemories ?? [])
        : serverMem.memories;

    const watchlist =
      Array.isArray(body.watchlist) && body.watchlist.length > 0
        ? body.watchlist.map((s) => s.trim().toUpperCase()).filter(Boolean)
        : extractWatchlistSymbols(memories, DEFAULT_WATCHLIST);

    // Fetch Google Calendar & YouTube concurrently if connected
    const googleSession = await getValidGoogleSession();

    let calendarEvents: CalendarEventSummary[] = [];
    let calendarNote: string | undefined;
    let ytChannel: YouTubeChannelStats | undefined;
    let ytLatestVideo: YouTubeVideoSummary | undefined;
    let ytNote: string | undefined;

    if (googleSession) {
      const [calRes, ytRes] = await Promise.allSettled([
        fetchCalendarEvents(googleSession.accessToken, timeZone, 0),
        fetchYouTubeDashboard(googleSession.accessToken),
      ]);

      if (calRes.status === "fulfilled") {
        calendarEvents = calRes.value;
      } else {
        calendarNote = calRes.reason?.message ?? "Calendar unavailable";
      }

      if (ytRes.status === "fulfilled") {
        ytChannel = ytRes.value.channel ?? undefined;
        ytLatestVideo = ytRes.value.videos[0];
        ytNote = ytRes.value.note;
      } else {
        ytNote = ytRes.reason?.message ?? "YouTube stats unavailable";
      }
    } else {
      calendarNote = "Connect Google to pull today's live meetings.";
      ytNote = "Connect Google to pull live YouTube channel numbers.";
    }

    const todayStr = new Date().toLocaleDateString("en-IN", {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    const { ai, model } = createGeminiClient();

    // Call Gemini 2.5 Flash with Google Search grounding for live watchlist brief
    const searchResponse = await ai.models.generateContent({
      model,
      contents: `Today is ${todayStr} (${timeZone}).
Act as ULTRON giving Boss a concise pre-market Morning Brief.

1) WATCHLIST SYMBOLS TO CHECK WITH GOOGLE SEARCH: ${watchlist.join(", ")}
Search the latest news, market mood, and key overnight/pre-market catalysts affecting these tickers/indices.
2) TODAY'S CALENDAR (${calendarEvents.length} events):
${
  calendarEvents.length > 0
    ? calendarEvents.map((e) => `- ${e.summary} (${e.start})`).join("\n")
    : "- No meetings or calendar not connected."
}
3) YOUTUBE PULSE:
${
  ytChannel
    ? `${ytChannel.title}: ${ytChannel.subscriberCount} subscribers, ${ytChannel.viewCount} total views. Latest video: "${ytLatestVideo?.title ?? "N/A"}" (${ytLatestVideo?.viewCount ?? 0} views).`
    : "Channel not connected."
}

Format your response clearly as valid JSON (no markdown fences) with this exact shape:
{
  "greeting": "1-sentence punchy Ultron morning opener calling user Boss",
  "marketSummary": "2-3 sentence crisp pre-market overview grounded in today's search results",
  "highlights": [
    { "symbol": "TICKER", "headline": "1 concise grounded insight", "sentiment": "bullish|bearish|neutral|mixed" }
  ],
  "spokenBrief": "3-4 crisp spoken sentences combining calendar count, YouTube pulse, and top watchlist market takeaway, ending with: General info, not investment advice."
}`,
      config: {
        temperature: 0.35,
        tools: [{ googleSearch: {} }],
      },
    });

    const rawText = searchResponse.text?.trim() ?? "";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    let parsed: {
      greeting?: string;
      marketSummary?: string;
      highlights?: Array<{
        symbol: string;
        headline: string;
        sentiment?: "bullish" | "bearish" | "neutral" | "mixed";
      }>;
      spokenBrief?: string;
    } = {};

    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch {
        parsed = { marketSummary: rawText };
      }
    } else {
      parsed = { marketSummary: rawText };
    }

    const grounding = searchResponse.candidates?.[0]?.groundingMetadata;
    const citations: GroundingCitation[] = [];
    const seenUrls = new Set<string>();
    for (const chunk of grounding?.groundingChunks ?? []) {
      if (chunk.web?.uri && !seenUrls.has(chunk.web.uri)) {
        seenUrls.add(chunk.web.uri);
        citations.push({
          title: chunk.web.title ?? chunk.web.uri,
          url: chunk.web.uri,
        });
      }
    }

    const spokenBase =
      parsed.spokenBrief?.trim() ||
      `Good morning Boss. You have ${calendarEvents.length} meetings today. ${
        parsed.marketSummary ?? "Markets are active on your watchlist."
      }`;

    const ensuredSpoken = spokenBase
      .toLowerCase()
      .includes("not investment advice")
      ? spokenBase
      : `${spokenBase} ${MANDATORY_INVESTMENT_DISCLAIMER}.`;

    const result: MorningBriefResult = {
      generatedAt: new Date().toISOString(),
      timeZone,
      disclaimer: MANDATORY_INVESTMENT_DISCLAIMER,
      greeting:
        parsed.greeting?.trim() ||
        "Morning telemetry online, Boss. Here is your pre-market tactical brief.",
      spokenBrief: sanitizeForSpeech(ensuredSpoken),
      calendar: {
        connected: Boolean(googleSession),
        events: calendarEvents,
        note: calendarNote,
      },
      youtube: {
        connected: Boolean(googleSession),
        channel: ytChannel,
        latestVideo: ytLatestVideo,
        note: ytNote,
      },
      market: {
        watchlist,
        summary:
          parsed.marketSummary?.trim() ||
          "Market brief compiled from latest web search signals.",
        highlights: (parsed.highlights ?? []).map((h) => ({
          symbol: h.symbol,
          headline: h.headline,
          sentiment: h.sentiment ?? "neutral",
        })),
        citations: citations.slice(0, 8),
        searchQueries: grounding?.webSearchQueries ?? [],
      },
    };

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
