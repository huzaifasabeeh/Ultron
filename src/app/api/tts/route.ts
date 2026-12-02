import { NextRequest, NextResponse } from "next/server";
import { getElevenLabsConfig } from "@/lib/env";
import { sanitizeForSpeech } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { apiKey, voiceId, modelId } = getElevenLabsConfig();
    if (!apiKey || !voiceId) {
      return NextResponse.json(
        {
          error:
            "ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID is missing in environment variables.",
          code: "MISSING_ELEVENLABS_ENV",
        },
        { status: 503 }
      );
    }

    let body: { text?: string };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const cleanText = sanitizeForSpeech(body.text ?? "").slice(0, 2400);

    if (!cleanText) {
      return NextResponse.json(
        { error: "Text is required for speech synthesis." },
        { status: 400 }
      );
    }

    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      voiceId
    )}/stream?output_format=mp3_44100_128&optimize_streaming_latency=3`;

    const upstream = await fetch(url, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: cleanText,
        model_id: modelId,
        voice_settings: {
          stability: 0.48,
          similarity_boost: 0.78,
        },
      }),
    });

    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => "");
      return NextResponse.json(
        {
          error: `ElevenLabs TTS failed (${upstream.status})`,
          detail: detail.slice(0, 300),
        },
        { status: upstream.status || 502 }
      );
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
