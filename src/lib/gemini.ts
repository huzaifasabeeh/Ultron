import "server-only";
import { GoogleGenAI, Type, type FunctionDeclaration } from "@google/genai";
import { getGeminiConfig } from "./env";

export function createGeminiClient(): {
  ai: GoogleGenAI;
  model: string;
} {
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to .env.local or Vercel Environment Variables."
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
