import { NextRequest, NextResponse } from "next/server";
import { Type } from "@google/genai";
import { getGeminiConfig } from "@/lib/env";
import {
  createGeminiClient,
  generateGeminiContent,
  parseGeminiJson,
  toGeminiErrorResponse,
} from "@/lib/gemini";
import { selectRelevantMemories } from "@/lib/memory-relevance";
import {
  listServerMemories,
  upsertServerMemoryDrafts,
} from "@/lib/memory-store";
import { sanitizeForSpeech } from "@/lib/prompts";
import type { MemoryDraft, MemoryItem } from "@/lib/types";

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

    let body: {
      transcript?: string;
      title?: string;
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

    const transcript = body.transcript?.trim();
    if (!transcript || transcript.length < 10) {
      return NextResponse.json(
        { error: "A meeting transcript of at least 10 characters is required." },
        { status: 400 }
      );
    }

    const serverMem = await listServerMemories();
    const baseMemories =
      serverMem.mode === "client-only"
        ? (body.clientMemories ?? [])
        : serverMem.memories;
    const contextMemories = selectRelevantMemories(transcript, baseMemories, 8);

    const { ai, model } = createGeminiClient();
    const response = await generateGeminiContent(ai, {
      model,
      contents: `You are ULTRON summarizing a live meeting/call for Boss.
Optional User-Supplied Title: ${body.title?.trim() || "(auto-generate concise title)"}
Timezone: ${body.timeZone ?? "Asia/Kolkata"}

KNOWN CONTEXT ABOUT BOSS:
${contextMemories.map((m) => `- ${m.title}: ${m.content}`).join("\n") || "(none)"}

MEETING TRANSCRIPT (may mix English and Hinglish):
${transcript.slice(0, 28000)}

Produce a razor-sharp executive summary, key decisions, concrete action items (with owner & due timeframe if mentioned), participants mentioned, and a 2-sentence Ultron spoken debrief addressing Boss.`,
      config: {
        temperature: 0.25,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            executiveSummary: { type: Type.STRING },
            keyDecisions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            actionItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  task: { type: Type.STRING },
                  owner: { type: Type.STRING },
                  due: { type: Type.STRING },
                },
                required: ["task"],
              },
            },
            participants: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            spokenSummary: { type: Type.STRING },
          },
          required: [
            "title",
            "executiveSummary",
            "keyDecisions",
            "actionItems",
            "participants",
            "spokenSummary",
          ],
        },
      },
    });

    const parsed = parseGeminiJson<{
      title?: string;
      executiveSummary?: string;
      keyDecisions?: string[];
      actionItems?: Array<{ task: string; owner?: string; due?: string }>;
      participants?: string[];
      spokenSummary?: string;
    }>(response.text, {}, (rawText) => ({ executiveSummary: rawText }));

    const finalTitle = parsed.title?.trim() || body.title?.trim() || "Meeting Debrief";
    const summary = parsed.executiveSummary?.trim() || "Summary captured.";
    const decisions = parsed.keyDecisions ?? [];
    const actions = parsed.actionItems ?? [];
    const participants = parsed.participants ?? [];

    const draftsToSave: MemoryDraft[] = [
      {
        category: "meeting",
        title: `Meeting: ${finalTitle}`,
        content: `${summary}${
          decisions.length > 0 ? ` Decisions: ${decisions.join("; ")}.` : ""
        }${
          actions.length > 0
            ? ` Action items: ${actions.map((a) => a.task).join("; ")}.`
            : ""
        }`,
        importance: 4,
        tags: ["meeting", ...participants.slice(0, 4)],
        source: "meeting",
      },
      ...actions.slice(0, 6).map((a) => ({
        category: "task" as const,
        title: a.task.slice(0, 60),
        content: `${a.task}${a.owner ? ` (Owner: ${a.owner})` : ""}${
          a.due ? ` [Due: ${a.due}]` : ""
        } — from "${finalTitle}"`,
        importance: 4,
        tags: ["action-item", finalTitle.slice(0, 24)],
        source: "meeting" as const,
      })),
    ];

    const saved = await upsertServerMemoryDrafts(draftsToSave, baseMemories);

    return NextResponse.json({
      title: finalTitle,
      executiveSummary: summary,
      keyDecisions: decisions,
      actionItems: actions,
      participants,
      spokenSummary: sanitizeForSpeech(
        parsed.spokenSummary?.trim() ||
          `Boss, ${finalTitle} debrief is locked in memory with ${actions.length} action items.`
      ),
      memoriesSaved: saved.addedOrUpdated,
    });
  } catch (err) {
    const { error, status } = toGeminiErrorResponse(err);
    return NextResponse.json({ error }, { status });
  }
}
