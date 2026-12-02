import "server-only";
import {
  GoogleGenAI,
  Type,
  type FunctionDeclaration,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from "@google/genai";
import { DEFAULT_GEMINI_MODEL, getGeminiConfig } from "./env";

export interface ParsedGeminiError {
  message: string;
  status?: number;
  code?: string;
  isModelNotFound: boolean;
}

/** Error wrapper with normalized message and mapped HTTP status code. */
export class GeminiRequestError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 500, code?: string) {
    super(message);
    this.name = "GeminiRequestError";
    this.status = status;
    this.code = code;
  }
}

function extractErrorFields(obj: Record<string, unknown>): {
  message?: string;
  status?: number;
  code?: string;
} {
  const nested =
    obj.error && typeof obj.error === "object"
      ? (obj.error as Record<string, unknown>)
      : obj;

  const message =
    typeof nested.message === "string"
      ? nested.message
      : typeof obj.message === "string"
        ? obj.message
        : undefined;

  const status =
    typeof nested.code === "number"
      ? nested.code
      : typeof nested.status === "number"
        ? nested.status
        : typeof obj.status === "number"
          ? obj.status
          : typeof obj.code === "number"
            ? obj.code
            : undefined;

  const code =
    typeof nested.status === "string"
      ? nested.status
      : typeof obj.code === "string"
        ? obj.code
        : undefined;

  return { message, status, code };
}

function isModelRetiredError(
  message: string,
  status?: number,
  code?: string
): boolean {
  if (status === 404 || code === "NOT_FOUND") {
    return true;
  }
  return (
    /(?:\bmodels\/[^\s]+|\bmodel\b)/i.test(message) &&
    /(?:no longer available|not found|not supported|deprecated|retired)/i.test(
      message
    )
  );
}

/**
 * Parses errors thrown by `@google/genai` (including JSON-encoded `ApiError.message`)
 * or raw `{ error: { code, message, status } }` payloads into a clean summary.
 */
export function parseGeminiError(err: unknown): ParsedGeminiError {
  if (err instanceof GeminiRequestError) {
    return {
      message: err.message,
      status: err.status,
      code: err.code,
      isModelNotFound: isModelRetiredError(err.message, err.status, err.code),
    };
  }

  let status: number | undefined;
  let code: string | undefined;
  let rawMessage = "";

  if (err instanceof Error) {
    rawMessage = err.message;
    const extra = err as unknown as Record<string, unknown>;
    if (typeof extra.status === "number") status = extra.status;
    if (typeof extra.code === "string") code = extra.code;
    if (typeof extra.code === "number" && status === undefined) {
      status = extra.code;
    }
  } else if (typeof err === "string") {
    rawMessage = err;
  } else if (err && typeof err === "object") {
    const fields = extractErrorFields(err as Record<string, unknown>);
    if (fields.status !== undefined) status = fields.status;
    if (fields.code !== undefined) code = fields.code;
    rawMessage = fields.message ?? JSON.stringify(err);
  } else {
    rawMessage = String(err ?? "");
  }

  let cleanMessage = rawMessage.trim();
  if (cleanMessage.startsWith("{")) {
    try {
      const parsedJson = JSON.parse(cleanMessage) as unknown;
      if (parsedJson && typeof parsedJson === "object") {
        const fields = extractErrorFields(
          parsedJson as Record<string, unknown>
        );
        if (fields.message?.trim()) cleanMessage = fields.message.trim();
        if (fields.status !== undefined) status = fields.status;
        if (fields.code !== undefined) code = fields.code;
      }
    } catch {
      // Preserve non-JSON message as-is
    }
  }

  if (!cleanMessage) {
    cleanMessage = "Gemini request failed.";
  }

  return {
    message: cleanMessage,
    status,
    code,
    isModelNotFound: isModelRetiredError(cleanMessage, status, code),
  };
}

/** Formats any Gemini error into a concise human-readable message. */
export function formatGeminiErrorMessage(err: unknown): string {
  return parseGeminiError(err).message;
}

/** Maps a Gemini error into an HTTP status and clean JSON error payload. */
export function toGeminiErrorResponse(err: unknown): {
  error: string;
  status: number;
} {
  const parsed = parseGeminiError(err);
  let httpStatus = 500;
  if (parsed.status === 503 || parsed.code === "MISSING_GEMINI_ENV") {
    httpStatus = 503;
  } else if (parsed.status === 429) {
    httpStatus = 429;
  } else if (
    parsed.status !== undefined &&
    parsed.status >= 400 &&
    parsed.status < 600
  ) {
    httpStatus = 502;
  }
  return {
    error: parsed.message,
    status: httpStatus,
  };
}

function assertValidGeminiResponse(
  response: GenerateContentResponse
): GenerateContentResponse {
  const maybeErrorObj = response as unknown as { error?: unknown };
  if (
    maybeErrorObj &&
    typeof maybeErrorObj === "object" &&
    maybeErrorObj.error
  ) {
    throw maybeErrorObj.error;
  }
  return response;
}

/**
 * Calls `ai.models.generateContent`, automatically falling back once to
 * `DEFAULT_GEMINI_MODEL` ("gemini-3.8-flash") if a custom model returns a
 * 404 / retired-model error, and throwing clean `GeminiRequestError` messages.
 */
export async function generateGeminiContent(
  ai: GoogleGenAI,
  params: GenerateContentParameters
): Promise<GenerateContentResponse> {
  const isAlreadyDefault =
    params.model === DEFAULT_GEMINI_MODEL ||
    params.model === `models/${DEFAULT_GEMINI_MODEL}`;

  try {
    const response = await ai.models.generateContent(params);
    return assertValidGeminiResponse(response);
  } catch (err) {
    const parsed = parseGeminiError(err);
    if (parsed.isModelNotFound && !isAlreadyDefault) {
      try {
        const fallbackResponse = await ai.models.generateContent({
          ...params,
          model: DEFAULT_GEMINI_MODEL,
        });
        return assertValidGeminiResponse(fallbackResponse);
      } catch (fallbackErr) {
        const fallbackParsed = parseGeminiError(fallbackErr);
        const mapped = toGeminiErrorResponse(fallbackErr);
        throw new GeminiRequestError(
          fallbackParsed.message,
          mapped.status,
          fallbackParsed.code
        );
      }
    }

    const mapped = toGeminiErrorResponse(err);
    throw new GeminiRequestError(parsed.message, mapped.status, parsed.code);
  }
}

/**
 * Extracts and parses the first JSON object from a Gemini response string,
 * falling back cleanly if the text contains markdown wrappers or invalid JSON.
 */
export function parseGeminiJson<T>(
  text: string | undefined,
  fallback: T,
  onInvalidJson?: (rawText: string) => T
): T {
  const rawText = text?.trim() ?? "";
  if (!rawText) return fallback;
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[0]) as T;
    } catch {
      return onInvalidJson ? onInvalidJson(rawText) : fallback;
    }
  }
  return onInvalidJson ? onInvalidJson(rawText) : fallback;
}

export function createGeminiClient(): {
  ai: GoogleGenAI;
  model: string;
} {
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) {
    throw new GeminiRequestError(
      "GEMINI_API_KEY is not configured. Add it to .env.local or Vercel Environment Variables.",
      503,
      "MISSING_GEMINI_ENV"
    );
  }
  return {
    ai: new GoogleGenAI({ apiKey }),
    model,
  };
}

export const SAVE_MEMORIES_TOOL: FunctionDeclaration = {
  name: "save_memories",
  description:
    "Save durable facts about Boss (name, goals, preferences, people, tasks, or stock watchlist symbols) to persistent memory.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            category: {
              type: Type.STRING,
              description:
                "One of: profile, goal, preference, person, task, meeting, watchlist",
            },
            title: {
              type: Type.STRING,
              description: "Short 2-5 word title for the memory fact",
            },
            content: {
              type: Type.STRING,
              description: "Concise factual statement to remember",
            },
            importance: {
              type: Type.NUMBER,
              description: "Priority from 1 (low) to 5 (critical identity/goal)",
            },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ["category", "title", "content"],
        },
      },
    },
    required: ["items"],
  },
};

export const GET_CALENDAR_EVENTS_TOOL: FunctionDeclaration = {
  name: "get_calendar_events",
  description:
    "Fetch Boss's Google Calendar meetings for today or the next few days.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      daysAhead: {
        type: Type.NUMBER,
        description:
          "0 for today only, 1 for today and tomorrow, up to 7 for the week.",
      },
    },
  },
};

export const CREATE_CALENDAR_EVENT_TOOL: FunctionDeclaration = {
  name: "create_calendar_event",
  description:
    "Schedule or create a Google Calendar event when Boss asks (e.g. 'meeting kal 4 baje set karo'). Always compute exact ISO-8601 timestamps with timezone offset or Z based on current time.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      summary: {
        type: Type.STRING,
        description: "Meeting title/summary",
      },
      startIso: {
        type: Type.STRING,
        description: "Start time in ISO 8601 format, e.g. 2026-12-03T16:00:00+05:30",
      },
      endIso: {
        type: Type.STRING,
        description: "End time in ISO 8601 format (default 30 min after start)",
      },
      description: {
        type: Type.STRING,
        description: "Optional meeting notes",
      },
      location: {
        type: Type.STRING,
        description: "Optional location or call link note",
      },
    },
    required: ["summary", "startIso", "endIso"],
  },
};

export const GET_YOUTUBE_OVERVIEW_TOOL: FunctionDeclaration = {
  name: "get_youtube_overview",
  description:
    "Fetch Boss's YouTube channel stats, latest videos, and top viewer comments, and optionally prepare video ideas or reply drafts for approval.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      includeDraftIdeas: {
        type: Type.BOOLEAN,
        description: "Whether to include fresh video title ideas & comment reply drafts",
      },
    },
  },
};
