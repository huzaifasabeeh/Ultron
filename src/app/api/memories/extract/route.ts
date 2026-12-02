import { NextRequest, NextResponse } from "next/server";
import { Type } from "@google/genai";
import {
  createGeminiClient,
  formatGeminiErrorMessage,
  generateGeminiContent,
  parseGeminiJson,
} from "@/lib/gemini";
import { getGeminiConfig } from "@/lib/env";
import {
  listServerMemories,
  upsertServerMemoryDrafts,
} from "@/lib/memory-store";
import type { MemoryCategory, MemoryDraft, MemoryItem } from "@/lib/types";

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
      return NextResponse.json({ memoriesSaved: [], skipped: true });
    }

    let body: {
      userMessage?: string;
      assistantReply?: string;
      existingMemories?: MemoryItem[];
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body.", memoriesSaved: [] },
        { status: 400 }
      );
    }

    const userMessage = body.userMessage?.trim();
    if (!userMessage || userMessage.length < 4) {
      return NextResponse.json({ memoriesSaved: [] });
    }

    const serverData = await listServerMemories();
    const known =
      serverData.mode === "client-only"
        ? (body.existingMemories ?? [])
        : serverData.memories;

    const existingPreview = known
      .slice(0, 25)
      .map((m) => `- [${m.category}] ${m.title}: ${m.content}`)
      .join("\n");

    const { ai, model } = createGeminiClient();
    const response = await generateGeminiContent(ai, {
      model,
      contents: `Extract any NEW or UPDATED durable personal facts about the user ("Boss") from this exchange.
Only extract concrete, lasting facts in these categories: profile (name, job, city), goal, preference, person (name + relationship/context), task (action items/reminders), watchlist (stock tickers/indices).
Ignore ephemeral chit-chat, greetings, or facts already stored identically below.

EXISTING MEMORIES:
${existingPreview || "(none)"}

USER MESSAGE:
${userMessage}

ASSISTANT REPLY:
${body.assistantReply ?? ""}`,
      config: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            facts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  title: { type: Type.STRING },
                  content: { type: Type.STRING },
                  importance: { type: Type.NUMBER },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ["category", "title", "content"],
              },
            },
          },
          required: ["facts"],
        },
      },
    });

    const parsed = parseGeminiJson<{
      facts?: Array<{
        category?: string;
        title?: string;
        content?: string;
        importance?: number;
        tags?: string[];
      }>;
    }>(response.text, { facts: [] });

    const drafts: MemoryDraft[] = (parsed.facts ?? [])
      .filter((f) => f.title?.trim() && f.content?.trim())
      .map((f) => ({
        category: VALID_CATEGORIES.has(f.category as MemoryCategory)
          ? (f.category as MemoryCategory)
          : "preference",
        title: f.title!.trim(),
        content: f.content!.trim(),
        importance: f.importance ?? 3,
        tags: Array.isArray(f.tags) ? f.tags : [],
        source: "chat" as const,
      }));

    if (drafts.length === 0) {
      return NextResponse.json({ memoriesSaved: [] });
    }

    const res = await upsertServerMemoryDrafts(drafts, body.existingMemories);
    return NextResponse.json({
      mode: res.mode,
      memoriesSaved: res.addedOrUpdated,
    });
  } catch (err) {
    return NextResponse.json({
      memoriesSaved: [],
      error: formatGeminiErrorMessage(err),
    });
  }
}
