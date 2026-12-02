import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { promises as fs } from "fs";
import path from "path";

const { mockCookieValues, mockGenerateContent } = vi.hoisted(() => ({
  mockCookieValues: new Map<string, string>(),
  mockGenerateContent: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = mockCookieValues.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    set: (name: string, value: string) => {
      mockCookieValues.set(name, value);
    },
    delete: (name: string) => {
      mockCookieValues.delete(name);
    },
  }),
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  class MockGoogleGenAI {
    models = {
      generateContent: mockGenerateContent,
    };
  }
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

import { GET as getHealth } from "@/app/api/health/route";
import { GET as getAuthSession } from "@/app/api/auth/session/route";
import {
  DELETE as deleteMemory,
  GET as getMemories,
  PATCH as patchMemory,
  POST as postMemory,
} from "@/app/api/memories/route";
import { POST as postExtractMemories } from "@/app/api/memories/extract/route";
import { POST as postMeetingSummarize } from "@/app/api/meeting/summarize/route";
import { POST as postTts } from "@/app/api/tts/route";
import { POST as postChat } from "@/app/api/chat/route";
import { POST as postMorningBrief } from "@/app/api/morning-brief/route";
import {
  GET as getCalendar,
  POST as postCalendar,
} from "@/app/api/google/calendar/route";
import { POST as postYouTubeReply } from "@/app/api/google/youtube/reply/route";
import { POST as postYouTubeSuggest } from "@/app/api/google/youtube/suggest/route";
import { GOOGLE_SESSION_COOKIE, encryptPayload } from "@/lib/google-auth";
import { MANDATORY_INVESTMENT_DISCLAIMER } from "@/lib/types";

const TEST_MEMORY_FILE = path.join(process.cwd(), ".data", "memories.json");
const ENV_KEYS_TO_ISOLATE = [
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "ELEVENLABS_API_KEY",
  "ELEVENLABS_VOICE_ID",
  "ELEVENLABS_MODEL_ID",
  "AUTH_SECRET",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "VERCEL",
] as const;

function seedGoogleSessionCookie(secret = "test_auth_secret_for_routes_12345") {
  process.env.AUTH_SECRET = secret;
  const sealed = encryptPayload(
    {
      accessToken: "ya29.mock-access-token",
      expiresAt: Date.now() + 3600_000,
      scopes: [
        "openid",
        "email",
        "https://www.googleapis.com/auth/youtube.readonly",
        "https://www.googleapis.com/auth/calendar.readonly",
      ],
      user: { name: "Boss", email: "boss@example.com" },
    },
    secret
  );
  mockCookieValues.set(GOOGLE_SESSION_COOKIE, sealed);
}

describe("API Route Handlers integration", () => {
  let backupContent: string | null = null;
  let envSnapshot: Record<string, string | undefined> = {};

  beforeEach(async () => {
    envSnapshot = {};
    for (const key of ENV_KEYS_TO_ISOLATE) {
      envSnapshot[key] = process.env[key];
      delete process.env[key];
    }

    mockCookieValues.clear();
    mockGenerateContent.mockReset();

    try {
      backupContent = await fs.readFile(TEST_MEMORY_FILE, "utf8");
    } catch {
      backupContent = null;
    }
    await fs.mkdir(path.dirname(TEST_MEMORY_FILE), { recursive: true });
    await fs.writeFile(TEST_MEMORY_FILE, "[]", "utf8");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const key of ENV_KEYS_TO_ISOLATE) {
      const prev = envSnapshot[key];
      if (prev === undefined) delete process.env[key];
      else process.env[key] = prev;
    }

    if (backupContent !== null) {
      await fs.writeFile(TEST_MEMORY_FILE, backupContent, "utf8");
    } else {
      await fs.rm(TEST_MEMORY_FILE, { force: true });
    }
  });

  it("health endpoint reports gemini-3.8-flash by default, upgrades deprecated env, and omits secrets", async () => {
    process.env.GEMINI_API_KEY = "AIzaTestKeyShouldNeverLeak";
    process.env.ELEVENLABS_API_KEY = "sk_test_secret_never_leak";
    process.env.ELEVENLABS_VOICE_ID = "voice_123";

    const res = await getHealth();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.service).toBe("ULTRON");
    expect(json.diagnostics).toHaveProperty("geminiConfigured", true);
    expect(json.diagnostics).toHaveProperty("elevenLabsConfigured", true);
    expect(json.diagnostics.geminiModel).toBe("gemini-3.8-flash");
    expect(JSON.stringify(json)).not.toContain("AIza");
    expect(JSON.stringify(json)).not.toContain("sk_");

    process.env.GEMINI_MODEL = "gemini-2.5-flash";
    const upgradedRes = await getHealth();
    const upgradedJson = await upgradedRes.json();
    expect(upgradedJson.diagnostics.geminiModel).toBe("gemini-3.8-flash");

    const sessionRes = await getAuthSession();
    expect(sessionRes.status).toBe(200);
    const sessionJson = await sessionRes.json();
    expect(sessionJson.connected).toBe(false);
  });

  it("memories CRUD creates, lists, updates, deletes, and validates bad inputs", async () => {
    const badCreate = await postMemory(
      new NextRequest("http://localhost:3000/api/memories", {
        method: "POST",
        body: "{not-json",
      })
    );
    expect(badCreate.status).toBe(400);

    const missingFields = await postMemory(
      new NextRequest("http://localhost:3000/api/memories", {
        method: "POST",
        body: JSON.stringify({ title: "Only title" }),
      })
    );
    expect(missingFields.status).toBe(400);

    const createReq = new NextRequest("http://localhost:3000/api/memories", {
      method: "POST",
      body: JSON.stringify({
        category: "goal",
        title: "Launch Ultron",
        content: "Deploy Ultron PWA on Vercel.",
        importance: 5,
      }),
    });
    const createRes = await postMemory(createReq);
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const id = created.item.id;

    const listRes = await getMemories();
    const listData = await listRes.json();
    expect(listData.memories.some((m: { id: string }) => m.id === id)).toBe(
      true
    );

    const badPatchJson = await patchMemory(
      new NextRequest("http://localhost:3000/api/memories", {
        method: "PATCH",
        body: "bad-json",
      })
    );
    expect(badPatchJson.status).toBe(400);

    const missingPatchId = await patchMemory(
      new NextRequest("http://localhost:3000/api/memories", {
        method: "PATCH",
        body: JSON.stringify({ content: "No ID" }),
      })
    );
    expect(missingPatchId.status).toBe(400);

    const missingPatchItem = await patchMemory(
      new NextRequest("http://localhost:3000/api/memories", {
        method: "PATCH",
        body: JSON.stringify({ id: "nonexistent-id", content: "Nope" }),
      })
    );
    expect(missingPatchItem.status).toBe(404);

    const patchReq = new NextRequest("http://localhost:3000/api/memories", {
      method: "PATCH",
      body: JSON.stringify({
        id,
        content: "Deploy Ultron PWA on Vercel with Google OAuth.",
      }),
    });
    const patchRes = await patchMemory(patchReq);
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.item.content).toContain("Google OAuth");

    const missingDelId = await deleteMemory(
      new NextRequest("http://localhost:3000/api/memories", { method: "DELETE" })
    );
    expect(missingDelId.status).toBe(400);

    const missingDelItem = await deleteMemory(
      new NextRequest("http://localhost:3000/api/memories?id=nonexistent-id", {
        method: "DELETE",
      })
    );
    expect(missingDelItem.status).toBe(404);

    const delReq = new NextRequest(
      `http://localhost:3000/api/memories?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    const delRes = await deleteMemory(delReq);
    expect(delRes.status).toBe(200);
  });

  it("guards unconfigured AI/TTS/Google endpoints cleanly", async () => {
    const chatRes = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: "Hey Ultron" }),
      })
    );
    expect(chatRes.status).toBe(503);

    const meetingRes = await postMeetingSummarize(
      new NextRequest("http://localhost:3000/api/meeting/summarize", {
        method: "POST",
        body: JSON.stringify({ transcript: "Short meeting transcript here." }),
      })
    );
    expect(meetingRes.status).toBe(503);

    const extractRes = await postExtractMemories(
      new NextRequest("http://localhost:3000/api/memories/extract", {
        method: "POST",
        body: JSON.stringify({ userMessage: "I live in Mumbai." }),
      })
    );
    expect(extractRes.status).toBe(200);
    expect(await extractRes.json()).toEqual({
      memoriesSaved: [],
      skipped: true,
    });

    const briefRes = await postMorningBrief(
      new NextRequest("http://localhost:3000/api/morning-brief", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(briefRes.status).toBe(503);

    const ttsRes = await postTts(
      new NextRequest("http://localhost:3000/api/tts", {
        method: "POST",
        body: JSON.stringify({ text: "Hello Boss" }),
      })
    );
    expect(ttsRes.status).toBe(503);

    const calGetRes = await getCalendar(
      new NextRequest("http://localhost:3000/api/google/calendar")
    );
    expect(calGetRes.status).toBe(401);

    const calPostRes = await postCalendar(
      new NextRequest("http://localhost:3000/api/google/calendar", {
        method: "POST",
        body: JSON.stringify({
          summary: "Test",
          startIso: "2026-12-03T16:00:00+05:30",
          endIso: "2026-12-03T16:30:00+05:30",
        }),
      })
    );
    expect(calPostRes.status).toBe(401);

    const ytReplyRes = await postYouTubeReply(
      new NextRequest("http://localhost:3000/api/google/youtube/reply", {
        method: "POST",
        body: JSON.stringify({
          commentId: "c1",
          replyText: "Thanks!",
          approvedByBoss: false,
        }),
      })
    );
    expect(ytReplyRes.status).toBe(401);

    const ytSuggestUnauth = await postYouTubeSuggest(
      new NextRequest("http://localhost:3000/api/google/youtube/suggest", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(ytSuggestUnauth.status).toBe(401);

    seedGoogleSessionCookie();
    const ytSuggestNoKey = await postYouTubeSuggest(
      new NextRequest("http://localhost:3000/api/google/youtube/suggest", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(ytSuggestNoKey.status).toBe(503);
    expect((await ytSuggestNoKey.json()).code).toBe("MISSING_GEMINI_ENV");
  });

  it("/api/chat validates input, upgrades gemini-2.5-flash, runs tools, and maps errors cleanly", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    const invalidJsonRes = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(invalidJsonRes.status).toBe(400);

    const emptyMsgRes = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: "   " }),
      })
    );
    expect(emptyMsgRes.status).toBe(400);

    // Function-calling roundtrip using upgraded gemini-3.8-flash model
    mockGenerateContent
      .mockResolvedValueOnce({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call_1",
                    name: "save_memories",
                    args: {
                      items: [
                        {
                          category: "profile",
                          title: "Home City",
                          content: "Boss operates from Mumbai.",
                          importance: 5,
                        },
                      ],
                    },
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: "**Locked in**, Boss. Mumbai base saved.",
      });

    const okRes = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: "Remember I live in Mumbai" }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.reply).toContain("Mumbai base saved.");
    expect(okJson.spokenText).toBe("Locked in , Boss. Mumbai base saved.");
    expect(okJson.memoriesSaved).toHaveLength(1);
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(mockGenerateContent.mock.calls[0][0].model).toBe("gemini-3.8-flash");
    expect(mockGenerateContent.mock.calls[1][0].model).toBe("gemini-3.8-flash");

    // Automatic fallback when a custom model returns 404 NOT_FOUND
    mockGenerateContent.mockReset();
    process.env.GEMINI_MODEL = "gemini-legacy-custom";
    mockGenerateContent
      .mockRejectedValueOnce(
        new Error(
          JSON.stringify({
            error: {
              code: 404,
              message: "models/gemini-legacy-custom is not found",
              status: "NOT_FOUND",
            },
          })
        )
      )
      .mockResolvedValueOnce({ text: "Fallback succeeded, Boss." });

    const fallbackRes = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: "Status report" }),
      })
    );
    expect(fallbackRes.status).toBe(200);
    expect((await fallbackRes.json()).reply).toBe("Fallback succeeded, Boss.");
    expect(mockGenerateContent.mock.calls[0][0].model).toBe(
      "gemini-legacy-custom"
    );
    expect(mockGenerateContent.mock.calls[1][0].model).toBe("gemini-3.8-flash");

    // Clean 502 error without raw JSON when default model fails with 404
    mockGenerateContent.mockReset();
    delete process.env.GEMINI_MODEL;
    mockGenerateContent.mockRejectedValueOnce(
      new Error(
        JSON.stringify({
          error: {
            code: 404,
            message: "Model temporarily unavailable",
            status: "NOT_FOUND",
          },
        })
      )
    );
    const err404Res = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: "Ping" }),
      })
    );
    expect(err404Res.status).toBe(502);
    const err404Json = await err404Res.json();
    expect(err404Json.error).toBe("Model temporarily unavailable");
    expect(err404Json.error).not.toContain('{"error"');

    // Rate-limit 429 error mapping
    mockGenerateContent.mockReset();
    mockGenerateContent.mockResolvedValueOnce({
      error: {
        code: 429,
        message: "Rate limit reached",
        status: "RESOURCE_EXHAUSTED",
      },
    });
    const err429Res = await postChat(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: "Ping" }),
      })
    );
    expect(err429Res.status).toBe(429);
    expect((await err429Res.json()).error).toBe("Rate limit reached");
  });

  it("/api/meeting/summarize validates transcript, uses gemini-3.8-flash, and handles errors cleanly", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    const badJson = await postMeetingSummarize(
      new NextRequest("http://localhost:3000/api/meeting/summarize", {
        method: "POST",
        body: "{invalid",
      })
    );
    expect(badJson.status).toBe(400);

    const shortTranscript = await postMeetingSummarize(
      new NextRequest("http://localhost:3000/api/meeting/summarize", {
        method: "POST",
        body: JSON.stringify({ transcript: "too short" }),
      })
    );
    expect(shortTranscript.status).toBe(400);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        title: "Q1 Product Sync",
        executiveSummary: "Aligned on Ultron v2 launch timeline.",
        keyDecisions: ["Ship Gemini 3.8 Flash upgrade"],
        actionItems: [{ task: "Run smoke suite", owner: "Rohan", due: "Friday" }],
        participants: ["Boss", "Rohan"],
        spokenSummary: "**Boss**, Q1 sync debrief is ready.",
      }),
    });

    const okRes = await postMeetingSummarize(
      new NextRequest("http://localhost:3000/api/meeting/summarize", {
        method: "POST",
        body: JSON.stringify({
          transcript: "Boss and Rohan agreed to ship Gemini 3.8 Flash by Friday.",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.title).toBe("Q1 Product Sync");
    expect(okJson.spokenSummary).toBe("Boss , Q1 sync debrief is ready.");
    expect(okJson.memoriesSaved.length).toBeGreaterThanOrEqual(2);
    expect(mockGenerateContent.mock.calls[0][0].model).toBe("gemini-3.8-flash");

    // Non-JSON response fallback via parseGeminiJson
    mockGenerateContent.mockResolvedValueOnce({
      text: "Plain debrief text without JSON fences.",
    });
    const fallbackRes = await postMeetingSummarize(
      new NextRequest("http://localhost:3000/api/meeting/summarize", {
        method: "POST",
        body: JSON.stringify({
          title: "Ad-hoc Sync",
          transcript: "Discussed Q2 roadmap milestones with the core team.",
        }),
      })
    );
    expect(fallbackRes.status).toBe(200);
    expect((await fallbackRes.json()).executiveSummary).toBe(
      "Plain debrief text without JSON fences."
    );

    // Upstream Gemini failure surfaces clean error without raw JSON
    mockGenerateContent.mockRejectedValueOnce(
      new Error(
        JSON.stringify({
          error: {
            code: 403,
            message: "API key invalid for model",
            status: "PERMISSION_DENIED",
          },
        })
      )
    );
    const errRes = await postMeetingSummarize(
      new NextRequest("http://localhost:3000/api/meeting/summarize", {
        method: "POST",
        body: JSON.stringify({
          transcript: "Long enough transcript to reach Gemini call.",
        }),
      })
    );
    expect(errRes.status).toBe(502);
    expect((await errRes.json()).error).toBe("API key invalid for model");
  });

  it("/api/memories/extract validates input, extracts facts, and degrades gracefully on Gemini failure", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    const badJson = await postExtractMemories(
      new NextRequest("http://localhost:3000/api/memories/extract", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);

    const tooShort = await postExtractMemories(
      new NextRequest("http://localhost:3000/api/memories/extract", {
        method: "POST",
        body: JSON.stringify({ userMessage: "hi" }),
      })
    );
    expect(tooShort.status).toBe(200);
    expect(await tooShort.json()).toEqual({ memoriesSaved: [] });
    expect(mockGenerateContent).not.toHaveBeenCalled();

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        facts: [
          {
            category: "watchlist",
            title: "Core Tickers",
            content: "Tracking RELIANCE and NVDA.",
            importance: 4,
            tags: ["RELIANCE", "NVDA"],
          },
        ],
      }),
    });

    const okRes = await postExtractMemories(
      new NextRequest("http://localhost:3000/api/memories/extract", {
        method: "POST",
        body: JSON.stringify({
          userMessage: "Add RELIANCE and NVDA to my watchlist",
          assistantReply: "Watchlist updated, Boss.",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.memoriesSaved).toHaveLength(1);
    expect(mockGenerateContent.mock.calls[0][0].model).toBe("gemini-3.8-flash");

    // Graceful degradation on Gemini error with clean extracted message
    mockGenerateContent.mockRejectedValueOnce(
      new Error(
        JSON.stringify({
          error: {
            code: 404,
            message: "Model not found for extraction",
            status: "NOT_FOUND",
          },
        })
      )
    );
    const errRes = await postExtractMemories(
      new NextRequest("http://localhost:3000/api/memories/extract", {
        method: "POST",
        body: JSON.stringify({
          userMessage: "Remember my favorite editor is Rohan",
        }),
      })
    );
    expect(errRes.status).toBe(200);
    expect(await errRes.json()).toEqual({
      memoriesSaved: [],
      error: "Model not found for extraction",
    });
  });

  it("/api/morning-brief uses gemini-3.8-flash with search grounding, enforces disclaimer, and maps errors", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    mockGenerateContent.mockResolvedValueOnce({
      text: '```json\n{"greeting":"Morning Boss.","marketSummary":"Nifty steady.","highlights":[{"symbol":"NIFTY 50","headline":"Flat open","sentiment":"neutral"}],"spokenBrief":"Markets steady today."}\n```',
      candidates: [
        {
          groundingMetadata: {
            webSearchQueries: ["NIFTY 50 premarket"],
            groundingChunks: [
              {
                web: {
                  title: "NSE Update",
                  uri: "https://example.com/nse",
                },
              },
            ],
          },
        },
      ],
    });

    const okRes = await postMorningBrief(
      new NextRequest("http://localhost:3000/api/morning-brief", {
        method: "POST",
        body: "{invalid-json-falls-back-safely",
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.disclaimer).toBe(MANDATORY_INVESTMENT_DISCLAIMER);
    expect(okJson.spokenBrief).toContain(MANDATORY_INVESTMENT_DISCLAIMER);
    expect(okJson.market.citations).toEqual([
      { title: "NSE Update", url: "https://example.com/nse" },
    ]);
    expect(mockGenerateContent.mock.calls[0][0].model).toBe("gemini-3.8-flash");
    expect(mockGenerateContent.mock.calls[0][0].config.tools).toEqual([
      { googleSearch: {} },
    ]);

    mockGenerateContent.mockResolvedValueOnce({
      error: {
        code: 429,
        message: "Search grounding quota exceeded",
        status: "RESOURCE_EXHAUSTED",
      },
    });
    const err429 = await postMorningBrief(
      new NextRequest("http://localhost:3000/api/morning-brief", {
        method: "POST",
        body: JSON.stringify({ watchlist: ["NVDA"] }),
      })
    );
    expect(err429.status).toBe(429);
    expect((await err429.json()).error).toBe("Search grounding quota exceeded");
  });

  it("/api/google/youtube/suggest handles missing channel (404), success (200), and Gemini errors (502)", async () => {
    seedGoogleSessionCookie();
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";

    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Case 1: Authenticated Google user with no YouTube channel -> 404
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [] }), { status: 200 })
    );
    const noChannelRes = await postYouTubeSuggest(
      new NextRequest("http://localhost:3000/api/google/youtube/suggest", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(noChannelRes.status).toBe(404);

    // Helper for mocked YouTube channel + playlist + videos + comments
    const mockYouTubeDashboardFetch = () => {
      fetchSpy
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: "ch1",
                  snippet: { title: "Boss Studio" },
                  statistics: {
                    subscriberCount: "1000",
                    viewCount: "50000",
                    videoCount: "10",
                  },
                  contentDetails: { relatedPlaylists: { uploads: "uu1" } },
                },
              ],
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [{ contentDetails: { videoId: "vid1" } }],
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: "vid1",
                  snippet: { title: "Ultron Demo" },
                  statistics: {
                    viewCount: "900",
                    likeCount: "75",
                    commentCount: "4",
                  },
                },
              ],
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: "t1",
                  snippet: {
                    topLevelComment: {
                      id: "c1",
                      snippet: {
                        authorDisplayName: "Viewer",
                        textDisplay: "Great video!",
                        likeCount: 2,
                      },
                    },
                  },
                },
              ],
            }),
            { status: 200 }
          )
        );
    };

    // Case 2: Happy path returns ideas + replies using gemini-3.8-flash
    mockYouTubeDashboardFetch();
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        ideas: [{ title: "Next AI Build", hook: "Hook", angle: "Hands-on" }],
        replies: [
          {
            commentId: "c1",
            videoId: "vid1",
            author: "Viewer",
            originalComment: "Great video!",
            draftReply: "Thanks for watching!",
          },
        ],
      }),
    });

    const okRes = await postYouTubeSuggest(
      new NextRequest("http://localhost:3000/api/google/youtube/suggest", {
        method: "POST",
        body: JSON.stringify({ nicheHint: "AI coding" }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.approvalRequired).toBe(true);
    expect(okJson.ideas).toHaveLength(1);
    expect(okJson.replies).toHaveLength(1);
    expect(mockGenerateContent.mock.calls[0][0].model).toBe("gemini-3.8-flash");

    // Case 3: Upstream Gemini error -> clean 502
    mockYouTubeDashboardFetch();
    mockGenerateContent.mockRejectedValueOnce(
      new Error(
        JSON.stringify({
          error: {
            code: 404,
            message: "Retired model blocked",
            status: "NOT_FOUND",
          },
        })
      )
    );
    const errRes = await postYouTubeSuggest(
      new NextRequest("http://localhost:3000/api/google/youtube/suggest", {
        method: "POST",
        body: JSON.stringify({}),
      })
    );
    expect(errRes.status).toBe(502);
    expect((await errRes.json()).error).toBe("Retired model blocked");
  });

  it("/api/tts validates JSON & empty text, propagates upstream failures, and streams audio", async () => {
    process.env.ELEVENLABS_API_KEY = "sk_test_key";
    process.env.ELEVENLABS_VOICE_ID = "voice_test_id";

    const badJson = await postTts(
      new NextRequest("http://localhost:3000/api/tts", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);

    const emptyText = await postTts(
      new NextRequest("http://localhost:3000/api/tts", {
        method: "POST",
        body: JSON.stringify({ text: "   ***   " }),
      })
    );
    expect(emptyText.status).toBe(400);

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(
      new Response("quota_exceeded", { status: 429 })
    );
    const upstreamFail = await postTts(
      new NextRequest("http://localhost:3000/api/tts", {
        method: "POST",
        body: JSON.stringify({ text: "Systems online, Boss." }),
      })
    );
    expect(upstreamFail.status).toBe(429);
    const failJson = await upstreamFail.json();
    expect(failJson.error).toContain("429");
    expect(failJson.detail).toBe("quota_exceeded");

    fetchSpy.mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      })
    );
    const okRes = await postTts(
      new NextRequest("http://localhost:3000/api/tts", {
        method: "POST",
        body: JSON.stringify({ text: "**Systems online**, Boss." }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
  });
});
