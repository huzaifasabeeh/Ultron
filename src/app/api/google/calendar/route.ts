import { NextRequest, NextResponse } from "next/server";
import {
  createGoogleCalendarEvent,
  fetchCalendarEvents,
} from "@/lib/google-apis";
import {
  getValidGoogleSession,
  parseScopeFlags,
} from "@/lib/google-auth";
import type { DraftCalendarEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json(
        { error: "Google account not connected.", code: "NOT_CONNECTED" },
        { status: 401 }
      );
    }

    const timeZone =
      request.nextUrl.searchParams.get("tz") ?? "Asia/Kolkata";
    const daysAhead = Number(
      request.nextUrl.searchParams.get("daysAhead") ?? "0"
    );

    const events = await fetchCalendarEvents(
      session.accessToken,
      timeZone,
      Number.isFinite(daysAhead) ? Math.min(Math.max(0, daysAhead), 7) : 0
    );

    return NextResponse.json({
      events,
      scopes: parseScopeFlags(session.scopes),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    if (!session) {
      return NextResponse.json(
        { error: "Google account not connected.", code: "NOT_CONNECTED" },
        { status: 401 }
      );
    }

    const body = (await request.json()) as Partial<DraftCalendarEvent>;
    if (!body.summary?.trim() || !body.startIso || !body.endIso) {
      return NextResponse.json(
        { error: "summary, startIso, and endIso are required." },
        { status: 400 }
      );
    }

    const draft: DraftCalendarEvent = {
      summary: body.summary.trim(),
      startIso: body.startIso,
      endIso: body.endIso,
      timeZone: body.timeZone ?? "Asia/Kolkata",
      description: body.description,
      location: body.location,
    };

    const flags = parseScopeFlags(session.scopes);
    if (!flags.calendarWrite) {
      return NextResponse.json(
        {
          error:
            "Calendar write permission is required to create events (read-only scope connected first).",
          code: "SCOPE_UPGRADE_REQUIRED",
          upgradeUrl: "/api/auth/google/login?upgrade=calendar&next=/",
          draftEvent: draft,
        },
        { status: 403 }
      );
    }

    const created = await createGoogleCalendarEvent(session.accessToken, draft);
    return NextResponse.json({ event: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
