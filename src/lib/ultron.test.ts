import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  extractWatchlistSymbols,
  mergeMemoryDrafts,
  selectRelevantMemories,
} from "./memory-relevance";
import {
  detectHinglish,
  parseWakePhrase,
  sanitizeForSpeech,
} from "./prompts";
import {
  decryptPayload,
  encryptPayload,
  parseScopeFlags,
} from "./google-auth";
import { getDayBoundsInTimeZone } from "./google-apis";
import {
  DEFAULT_WATCHLIST,
  MANDATORY_INVESTMENT_DISCLAIMER,
  type MemoryItem,
} from "./types";

const sampleMemories: MemoryItem[] = [
  {
    id: "1",
    category: "profile",
    title: "Boss Name",
    content: "User prefers to be called Boss and lives in Mumbai.",
    importance: 5,
    tags: ["boss", "mumbai"],
    source: "manual",
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
  },
  {
    id: "2",
    category: "person",
    title: "Rohan Mehta",
    content: "Rohan is Boss's video editor for the YouTube channel.",
    importance: 3,
    tags: ["rohan", "youtube"],
    source: "chat",
    createdAt: "2026-11-28T10:00:00Z",
    updatedAt: "2026-11-28T10:00:00Z",
  },
  {
    id: "3",
    category: "watchlist",
    title: "Market Watchlist",
    content: "Tracking RELIANCE, HDFCBANK, and NVDA.",
    importance: 4,
    tags: ["RELIANCE", "HDFCBANK", "NVDA"],
    source: "manual",
    createdAt: "2026-12-01T08:00:00Z",
    updatedAt: "2026-12-01T08:00:00Z",
  },
  {
    id: "4",
    category: "preference",
    title: "Coffee Preference",
    content: "Drinks black espresso before market open.",
    importance: 2,
    tags: ["coffee"],
    source: "chat",
    createdAt: "2026-11-15T08:00:00Z",
    updatedAt: "2026-11-15T08:00:00Z",
  },
];

describe("Memory relevance & watchlist extraction", () => {
  it("prioritizes relevant memories and core profile facts", () => {
    const selected = selectRelevantMemories(
      "Rohan ko YouTube video edit karne bolo",
      sampleMemories,
      2
    );
    const ids = selected.map((m) => m.id);
    expect(ids).toContain("1");
    expect(ids).toContain("2");
    expect(selected.length).toBe(2);
  });

  it("extracts watchlist symbols from memories and falls back cleanly", () => {
    expect(extractWatchlistSymbols(sampleMemories, DEFAULT_WATCHLIST)).toEqual([
      "RELIANCE",
      "HDFCBANK",
      "NVDA",
    ]);
    expect(extractWatchlistSymbols([], DEFAULT_WATCHLIST)).toEqual(
      DEFAULT_WATCHLIST
    );
  });

  it("deduplicates and merges incoming memory drafts", () => {
    const { merged, addedOrUpdated } = mergeMemoryDrafts(sampleMemories, [
      {
        category: "person",
        title: "Rohan Mehta",
        content: "Rohan handles YouTube editing and thumbnails.",
        importance: 4,
      },
      {
        category: "goal",
        title: "100K Subscribers",
        content: "Reach 100K YouTube subscribers by Q2.",
        importance: 5,
      },
    ]);

    expect(addedOrUpdated.length).toBe(2);
    expect(merged.length).toBe(5);
    expect(
      merged.find((m) => m.title === "Rohan Mehta")?.content
    ).toContain("thumbnails");
  });
});

describe("Speech & Hinglish helpers", () => {
  it("detects Hinglish phrases accurately", () => {
    expect(detectHinglish("meeting kal 4 baje set karo")).toBe(true);
    expect(detectHinglish("Schedule a product sync tomorrow at 4pm")).toBe(
      false
    );
  });

  it("parses Hey Ultron wake phrase with and without trailing command", () => {
    expect(parseWakePhrase("Hey Ultron")).toEqual({
      triggered: true,
      remainder: "",
    });
    expect(parseWakePhrase("Hey Ultron, kal 4 baje meeting set karo")).toEqual({
      triggered: true,
      remainder: "kal 4 baje meeting set karo",
    });
    expect(parseWakePhrase("random background speech")).toEqual({
      triggered: false,
      remainder: "",
    });
  });

  it("sanitizes markdown and URLs before TTS streaming", () => {
    const clean = sanitizeForSpeech(
      "**Boss**, check [this link](https://example.com) and `npm run build`!"
    );
    expect(clean).toBe("Boss , check this link and npm run build!");
  });
});

describe("Google OAuth encryption & scope gates", () => {
  it("encrypts and decrypts OAuth session payloads using AES-256-GCM", () => {
    const secret = "test_secret_with_sufficient_entropy_123456";
    const payload = { accessToken: "ya29.abc", scopes: ["openid", "email"] };
    const sealed = encryptPayload(payload, secret);

    expect(sealed).not.toContain("ya29.abc");
    expect(decryptPayload<typeof payload>(sealed, secret)).toEqual(payload);
    expect(decryptPayload(sealed, "wrong_secret")).toBeNull();
  });

  it("parses read-only vs write scopes cleanly", () => {
    const readOnly = parseScopeFlags([
      "openid",
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/calendar.readonly",
    ]);
    expect(readOnly.youtubeRead).toBe(true);
    expect(readOnly.calendarRead).toBe(true);
    expect(readOnly.calendarWrite).toBe(false);
    expect(readOnly.youtubeWrite).toBe(false);

    const upgraded = parseScopeFlags([
      "https://www.googleapis.com/auth/calendar.events",
      "https://www.googleapis.com/auth/youtube.force-ssl",
    ]);
    expect(upgraded.calendarWrite).toBe(true);
    expect(upgraded.youtubeWrite).toBe(true);
  });
});

describe("Calendar timezone bounds & mandatory disclaimer", () => {
  it("computes local day bounds accurately for Asia/Kolkata", () => {
    const sampleDate = new Date("2026-12-02T10:00:00.000Z"); // 15:30 IST on Dec 2
    const bounds = getDayBoundsInTimeZone(sampleDate, "Asia/Kolkata", 0);
    expect(bounds.localDateLabel).toBe("2026-12-02");
    expect(bounds.timeMin).toBe("2026-12-01T18:30:00.000Z");
    expect(bounds.timeMax).toBe("2026-12-02T18:29:59.999Z");
  });

  it("keeps exact mandatory investment disclaimer string", () => {
    expect(MANDATORY_INVESTMENT_DISCLAIMER).toBe(
      "General info, not investment advice"
    );
  });
});
