import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { promises as fs } from "fs";
import path from "path";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => undefined,
    delete: () => undefined,
  }),
}));

import { GET as getHealth } from "@/app/api/health/route";
import {
  DELETE as deleteMemory,
  GET as getMemories,
  PATCH as patchMemory,
  POST as postMemory,
} from "@/app/api/memories/route";
import { POST as postTts } from "@/app/api/tts/route";
import { POST as postChat } from "@/app/api/chat/route";
import { POST as postMorningBrief } from "@/app/api/morning-brief/route";
import {
  GET as getCalendar,
  POST as postCalendar,
} from "@/app/api/google/calendar/route";
import { POST as postYouTubeReply } from "@/app/api/google/youtube/reply/route";

const TEST_MEMORY_FILE = path.join(process.cwd(), ".data", "memories.json");

describe("API Route Handlers integration", () => {
  let backupContent: string | null = null;

  beforeEach(async () => {
    try {
      backupContent = await fs.readFile(TEST_MEMORY_FILE, "utf8");
    } catch {
      backupContent = null;
    }
    await fs.mkdir(path.dirname(TEST_MEMORY_FILE), { recursive: true });
    await fs.writeFile(TEST_MEMORY_FILE, "[]", "utf8");
  });

  it("health endpoint reports diagnostics without exposing secret values", async () => {
    const res = await getHealth();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.service).toBe("ULTRON");
    expect(json.diagnostics).toHaveProperty("geminiConfigured");
    expect(json.diagnostics).toHaveProperty("elevenLabsConfigured");
    expect(JSON.stringify(json)).not.toContain("AIza");
    expect(JSON.stringify(json)).not.toContain("sk_");
  });

  it("memories CRUD creates, lists, updates, and deletes items", async () => {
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

    const delReq = new NextRequest(
      `http://localhost:3000/api/memories?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    const delRes = await deleteMemory(delReq);
    expect(delRes.status).toBe(200);

    // Restore original local memories file if one existed
    if (backupContent !== null) {
      await fs.writeFile(TEST_MEMORY_FILE, backupContent, "utf8");
    } else {
      await fs.rm(TEST_MEMORY_FILE, { force: true });
    }
  });

  it("guards unconfigured AI/TTS/Google endpoints cleanly", async () => {
    const origGemini = process.env.GEMINI_API_KEY;
    const origEleven = process.env.ELEVENLABS_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;

    try {
      const chatRes = await postChat(
        new NextRequest("http://localhost:3000/api/chat", {
          method: "POST",
          body: JSON.stringify({ message: "Hey Ultron" }),
        })
      );
      expect(chatRes.status).toBe(503);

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
    } finally {
      if (origGemini !== undefined) process.env.GEMINI_API_KEY = origGemini;
      if (origEleven !== undefined)
        process.env.ELEVENLABS_API_KEY = origEleven;
    }
  });
});
