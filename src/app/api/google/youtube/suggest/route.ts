import { NextRequest, NextResponse } from "next/server";
import { Type } from "@google/genai";
import { createGeminiClient } from "@/lib/gemini";
import { fetchYouTubeDashboard } from "@/lib/google-apis";
import { getValidGoogleSession } from "@/lib/google-auth";
import type { YouTubeIdeaSuggestion, YouTubeReplyDraft } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json(
        { error: "Google account not connected.", code: "NOT_CONNECTED" },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      nicheHint?: string;
    };

    const dashboard = await fetchYouTubeDashboard(session.accessToken);
    if (!dashboard.channel) {
      return NextResponse.json(
        { error: dashboard.note ?? "No YouTube channel found." },
        { status: 404 }
      );
    }

    const { ai, model } = createGeminiClient();
    const response = await ai.models.generateContent({
      model,
      contents: `You are ULTRON acting as YouTube Growth Strategist for Boss's channel.
Channel: ${dashboard.channel.title} (${dashboard.channel.subscriberCount} subs, ${dashboard.channel.viewCount} views, ${dashboard.channel.videoCount} videos).
Extra Context: ${body.nicheHint ?? "none"}

RECENT VIDEOS:
${dashboard.videos
  .map(
    (v) =>
      `- "${v.title}" (${v.viewCount} views, ${v.likeCount} likes, ${v.commentCount} comments)`
  )
  .join("\n")}

TOP COMMENTS:
${dashboard.comments
  .slice(0, 6)
  .map(
    (c) =>
      `- commentId:${c.id} | videoId:${c.videoId} | video:"${c.videoTitle}" | ${c.authorDisplayName}: "${c.textDisplay}"`
  )
  .join("\n")}

Generate:
1) 3 high-CTR next video ideas & sharp titles tailored to what performs best on this channel.
2) Concise, warm, authentic draft replies for up to 5 top comments (match Hinglish if the viewer commented in Hinglish). Never invent commentId values; copy the exact commentId and videoId provided above.`,
      config: {
        temperature: 0.6,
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

    const parsed = JSON.parse(
      response.text || '{"ideas":[],"replies":[]}'
    ) as {
      ideas?: YouTubeIdeaSuggestion[];
      replies?: YouTubeReplyDraft[];
    };

    return NextResponse.json({
      ideas: parsed.ideas ?? [],
      replies: parsed.replies ?? [],
      approvalRequired: true,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
