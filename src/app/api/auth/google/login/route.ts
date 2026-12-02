import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthSecret, getGoogleOAuthConfig } from "@/lib/env";
import {
  GOOGLE_CALENDAR_WRITE_SCOPE,
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_READONLY_SCOPES,
  GOOGLE_YOUTUBE_WRITE_SCOPE,
  encryptPayload,
  resolveAppOrigin,
  resolveGoogleRedirectUri,
} from "@/lib/google-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  const authSecret = getAuthSecret();

  if (!clientId || !clientSecret || !authSecret) {
    const origin = resolveAppOrigin(request);
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent(
        "Google OAuth or AUTH_SECRET is not configured in environment variables."
      )}`
    );
  }

  const upgrade = request.nextUrl.searchParams.get("upgrade");
  const nextParam = request.nextUrl.searchParams.get("next") ?? "/";
  // Prevent open redirects by allowing only internal paths
  const safeNext = nextParam.startsWith("/") && !nextParam.startsWith("//")
    ? nextParam
    : "/";

  const scopes = [...GOOGLE_READONLY_SCOPES];
  if (upgrade === "calendar") {
    scopes.push(GOOGLE_CALENDAR_WRITE_SCOPE);
  } else if (upgrade === "youtube") {
    scopes.push(GOOGLE_YOUTUBE_WRITE_SCOPE);
  } else if (upgrade === "all") {
    scopes.push(GOOGLE_CALENDAR_WRITE_SCOPE, GOOGLE_YOUTUBE_WRITE_SCOPE);
  }

  const stateToken = crypto.randomBytes(24).toString("hex");
  const redirectUri = resolveGoogleRedirectUri(request);

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", scopes.join(" "));
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set(
    "prompt",
    upgrade ? "consent" : "select_account consent"
  );
  authUrl.searchParams.set("state", stateToken);

  const sealedState = encryptPayload(
    { state: stateToken, next: safeNext, issuedAt: Date.now() },
    authSecret
  );

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, sealedState, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10, // 10 minutes
  });
  return res;
}
