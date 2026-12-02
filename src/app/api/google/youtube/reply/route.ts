import { NextRequest, NextResponse } from "next/server";
import { postYouTubeCommentReply } from "@/lib/google-apis";
import {
  getValidGoogleSession,
  parseScopeFlags,
} from "@/lib/google-auth";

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

    const body = (await request.json()) as {
      commentId?: string;
      replyText?: string;
      approvedByBoss?: boolean;
    };

    if (!body.approvedByBoss) {
      return NextResponse.json(
        {
          error: "Explicit Boss approval is required before posting any comment.",
          code: "APPROVAL_REQUIRED",
        },
        { status: 400 }
      );
    }

    if (!body.commentId?.trim() || !body.replyText?.trim()) {
      return NextResponse.json(
        { error: "commentId and replyText are required." },
        { status: 400 }
      );
    }

    const flags = parseScopeFlags(session.scopes);
    if (!flags.youtubeWrite) {
      return NextResponse.json(
        {
          error:
            "YouTube write permission is needed to publish an approved reply (read-only scope was granted first).",
          code: "SCOPE_UPGRADE_REQUIRED",
          upgradeUrl: "/api/auth/google/login?upgrade=youtube&next=/google",
        },
        { status: 403 }
      );
    }

    const posted = await postYouTubeCommentReply(
      session.accessToken,
      body.commentId.trim(),
      body.replyText.trim()
    );

    return NextResponse.json({ ok: true, posted }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
