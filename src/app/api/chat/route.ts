import { NextRequest, NextResponse } from "next/server";
import { Type, type Content, type Part } from "@google/genai";
import { getGeminiConfig } from "@/lib/env";
import {
  CREATE_CALENDAR_EVENT_TOOL,
  GET_CALENDAR_EVENTS_TOOL,
  GET_YOUTUBE_OVERVIEW_TOOL,
  SAVE_MEMORIES_TOOL,
  createGeminiClient,
  formatGeminiErrorMessage,
  generateGeminiContent,
  parseGeminiJson,
  toGeminiErrorResponse,
} from "@/lib/gemini";
import {
  createGoogleCalendarEvent,
  fetchCalendarEvents,
  fetchYouTubeDashboard,
} from "@/lib/google-apis";
import { getValidGoogleSession, parseScopeFlags } from "@/lib/google-auth";
import { selectRelevantMemories } from "@/lib/memory-relevance";
import {
  listServerMemories,
  upsertServerMemoryDrafts,
} from "@/lib/memory-store";
import {
  buildUltronSystemPrompt,
  detectHinglish,
  sanitizeForSpeech,
} from "@/lib/prompts";
import type {
  CalendarEventSummary,
  DraftCalendarEvent,
  MemoryCategory,
  MemoryDraft,
  MemoryItem,
  YouTubeIdeaSuggestion,
  YouTubeReplyDraft,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_CATEGORIES = new Set<MemoryCategory>([
  "profile",
  "goal",
  "preference",
  "person",
  "task",
  "meeting",
  "watchlist",
]);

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

    let body: {
      message?: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      timeZone?: string;
      clientMemories?: MemoryItem[];
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const message = body.message?.trim();
    if (!message) {
      return NextResponse.json(
        { error: "Message is required." },
        { status: 400 }
      );
    }

    const timeZone = body.timeZone?.trim() || "Asia/Kolkata";
    const preferHinglish = detectHinglish(message);

    // Load memories (server-managed in local/Upstash mode, client-provided in Vercel client-only mode)
    const serverMemData = await listServerMemories();
    let workingMemories =
      serverMemData.mode === "client-only"
        ? (body.clientMemories ?? [])
        : serverMemData.memories;

    const relevantMemories = selectRelevantMemories(
      message,
      workingMemories,
      14
    );

    const googleSession = await getValidGoogleSession();
    const scopeFlags = googleSession
      ? parseScopeFlags(googleSession.scopes)
      : {
          youtubeRead: false,
          calendarRead: false,
          calendarWrite: false,
          youtubeWrite: false,
        };

    const nowIso = new Date().toLocaleString("sv-SE", {
      timeZone,
      hour12: false,
    }).replace(" ", "T");

    const systemInstruction = buildUltronSystemPrompt({
      memories: relevantMemories,
      nowIso: `${nowIso} (${timeZone})`,
      timeZone,
      googleConnected: Boolean(googleSession),
      calendarWriteEnabled: scopeFlags.calendarWrite,
      userName: googleSession?.user.name,
      preferHinglish,
    });

    const contents: Content[] = (body.history ?? [])
      .slice(-8)
      .filter((t) => t.content?.trim())
      .map((turn) => ({
        role: turn.role === "assistant" ? "model" : "user",
        parts: [{ text: turn.content.trim() }],
      }));

    contents.push({
      role: "user",
      parts: [{ text: message }],
    });

    const { ai, model } = createGeminiClient();
    const tools = [
      {
        functionDeclarations: [
          SAVE_MEMORIES_TOOL,
          GET_CALENDAR_EVENTS_TOOL,
          CREATE_CALENDAR_EVENT_TOOL,
          GET_YOUTUBE_OVERVIEW_TOOL,
        ],
      },
    ];

    const memoriesSaved: MemoryItem[] = [];
    let calendarCreated: CalendarEventSummary | undefined;
    let calendarDraftNeedingAuth: DraftCalendarEvent | undefined;
    let youtubeDrafts:
      | { ideas: YouTubeIdeaSuggestion[]; replies: YouTubeReplyDraft[] }
      | undefined;

    let response = await generateGeminiContent(ai, {
      model,
      contents,
      config: {
        systemInstruction,
        temperature: 0.65,
        tools,
      },
    });

    for (let round = 0; round < 3; round++) {
      const candidateContent = response.candidates?.[0]?.content;
      const fnParts = (candidateContent?.parts ?? []).filter(
        (p) => p.functionCall
      );
      if (fnParts.length === 0 || !candidateContent) {
        break;
      }

      contents.push(candidateContent);
      const responseParts: Part[] = [];

      for (const part of fnParts) {
        const fn = part.functionCall!;
        const args = (fn.args ?? {}) as Record<string, unknown>;
        let resultPayload: unknown = { ok: false };

        try {
          if (fn.name === "save_memories") {
            const rawItems = Array.isArray(args.items)
              ? (args.items as Array<{
                  category?: string;
                  title?: string;
                  content?: string;
                  importance?: number;
                  tags?: string[];
                }>)
              : [];

            const drafts: MemoryDraft[] = rawItems
              .filter((i) => i.title?.trim() && i.content?.trim())
              .map((i) => ({
                category: VALID_CATEGORIES.has(i.category as MemoryCategory)
                  ? (i.category as MemoryCategory)
                  : "preference",
                title: i.title!.trim(),
                content: i.content!.trim(),
                importance: typeof i.importance === "number" ? i.importance : 4,
                tags: Array.isArray(i.tags) ? i.tags : [],
                source: "chat",
              }));

            if (drafts.length > 0) {
              const saved = await upsertServerMemoryDrafts(
                drafts,
                workingMemories
              );
              workingMemories = saved.memories;
              memoriesSaved.push(...saved.addedOrUpdated);
            }

            resultPayload = {
              savedCount: drafts.length,
              savedTitles: drafts.map((d) => d.title),
            };
          } else if (fn.name === "get_calendar_events") {
            if (!googleSession) {
              resultPayload = {
                connected: false,
                error: "Google account is not connected yet.",
              };
            } else {
              const daysAhead =
                typeof args.daysAhead === "number" ? args.daysAhead : 0;
              const events = await fetchCalendarEvents(
                googleSession.accessToken,
                timeZone,
                Math.min(Math.max(0, daysAhead), 7)
              );
              resultPayload = { connected: true, timeZone, events };
            }
          } else if (fn.name === "create_calendar_event") {
            const draft: DraftCalendarEvent = {
              summary: String(args.summary ?? "Meeting with Boss"),
              startIso: String(args.startIso ?? ""),
              endIso: String(args.endIso ?? ""),
              timeZone,
              description:
                typeof args.description === "string"
                  ? args.description
                  : undefined,
              location:
                typeof args.location === "string" ? args.location : undefined,
            };

            if (!googleSession || !scopeFlags.calendarWrite) {
              calendarDraftNeedingAuth = draft;
              resultPayload = {
                status: googleSession
                  ? "calendar_write_scope_needed"
                  : "google_not_connected",
                draft,
                instruction:
                  "Inform Boss that the event draft is ready on screen and needs one tap to grant Calendar write access (or connect Google).",
              };
            } else {
              calendarCreated = await createGoogleCalendarEvent(
                googleSession.accessToken,
                draft
              );
              resultPayload = { status: "created", event: calendarCreated };
            }
          } else if (fn.name === "get_youtube_overview") {
            if (!googleSession) {
              resultPayload = {
                connected: false,
                error: "Google account is not connected yet.",
              };
            } else {
              const yt = await fetchYouTubeDashboard(googleSession.accessToken);
              if (yt.channel && args.includeDraftIdeas) {
                const draftPrompt = await generateGeminiContent(ai, {
                  model,
                  contents: `Channel "${yt.channel.title}" (${yt.channel.subscriberCount} subs).
Latest videos: ${yt.videos
                    .slice(0, 4)
                    .map((v) => `${v.title} (${v.viewCount} views)`)
                    .join("; ")}.
Top comments: ${yt.comments
                    .slice(0, 4)
                    .map(
                      (c) =>
                        `[id:${c.id}|vid:${c.videoId}|${c.authorDisplayName}]: ${c.textDisplay}`
                    )
                    .join("; ")}.
Return 3 video ideas/titles and up to 3 concise draft replies for approval.`,
                  config: {
                    temperature: 0.55,
                    responseMimeType: "application/json",
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        ideas: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              title: { type: Type.STRING },
                              hook: { type: Type.STRING },
                              angle: { type: Type.STRING },
                            },
                            required: ["title", "hook", "angle"],
                          },
                        },
                        replies: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              commentId: { type: Type.STRING },
                              videoId: { type: Type.STRING },
                              author: { type: Type.STRING },
                              originalComment: { type: Type.STRING },
                              draftReply: { type: Type.STRING },
                            },
                            required: [
                              "commentId",
                              "videoId",
                              "author",
                              "originalComment",
                              "draftReply",
                            ],
                          },
                        },
                      },
                      required: ["ideas", "replies"],
                    },
                  },
                });
                const parsedDrafts = parseGeminiJson<{
                  ideas?: YouTubeIdeaSuggestion[];
                  replies?: YouTubeReplyDraft[];
                }>(draftPrompt.text, { ideas: [], replies: [] });
                youtubeDrafts = {
                  ideas: parsedDrafts.ideas ?? [],
                  replies: parsedDrafts.replies ?? [],
                };
              }
              resultPayload = {
                connected: true,
                channel: yt.channel,
                videos: yt.videos.slice(0, 5),
                comments: yt.comments.slice(0, 5),
                draftsPrepared: Boolean(youtubeDrafts),
              };
            }
          }
        } catch (toolErr) {
          resultPayload = { error: formatGeminiErrorMessage(toolErr) };
        }

        responseParts.push({
          functionResponse: {
            name: fn.name,
            response: { result: resultPayload },
            ...(fn.id ? { id: fn.id } : {}),
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });

      response = await generateGeminiContent(ai, {
        model,
        contents,
        config: {
          systemInstruction,
          temperature: 0.65,
          tools,
        },
      });
    }

    const reply =
      response.text?.trim() ||
      (preferHinglish
        ? "Command processed, Boss. Ready for your next move."
        : "Systems aligned, Boss. Ready for your next command.");

    return NextResponse.json({
      reply,
      spokenText: sanitizeForSpeech(reply),
      languageMode: preferHinglish ? "hinglish" : "en",
      memoriesSaved,
      calendarCreated,
      calendarDraftNeedingAuth,
      youtubeDrafts,
    });
  } catch (err) {
    const { error, status } = toGeminiErrorResponse(err);
    return NextResponse.json({ error }, { status });
  }
}
