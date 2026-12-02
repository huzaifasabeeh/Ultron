import { NextResponse } from "next/server";
import { fetchYouTubeDashboard } from "@/lib/google-apis";
import {
  getValidGoogleSession,
  parseScopeFlags,
} from "@/lib/google-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json(
        { error: "Google account not connected.", code: "NOT_CONNECTED" },
        { status: 401 }
      );
    }

    const data = await fetchYouTubeDashboard(session.accessToken);
    return NextResponse.json({
      ...data,
      scopes: parseScopeFlags(session.scopes),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
