import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthSecret, getGoogleOAuthConfig } from "@/lib/env";
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_SESSION_COOKIE,
  decryptPayload,
  encryptPayload,
  readGoogleSession,
  resolveAppOrigin,
  resolveGoogleRedirectUri,
} from "@/lib/google-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const origin = resolveAppOrigin(request);
  const errorParam = request.nextUrl.searchParams.get("error");
  if (errorParam) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent(errorParam)}`
    );
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const authSecret = getAuthSecret();
  const { clientId, clientSecret } = getGoogleOAuthConfig();

  if (!code || !state || !authSecret || !clientId || !clientSecret) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent("Invalid OAuth callback parameters.")}`
    );
  }

  const stateCookie = request.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
  if (!stateCookie) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent("OAuth state expired. Try signing in again.")}`
    );
  }

  const parsedState = decryptPayload<{
    state: string;
    next: string;
    issuedAt: number;
  }>(stateCookie, authSecret);

  if (
    !parsedState ||
    parsedState.state.length !== state.length ||
    !crypto.timingSafeEqual(
      Buffer.from(parsedState.state, "utf8"),
      Buffer.from(state, "utf8")
    )
  ) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent("OAuth CSRF state mismatch.")}`
    );
  }

  const redirectUri = resolveGoogleRedirectUri(request);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString(),
    cache: "no-store",
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent(
        `Google token exchange failed (${tokenRes.status}).`
      )}&detail=${encodeURIComponent(errText.slice(0, 120))}`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
    cache: "no-store",
  });

  const userInfo = userRes.ok
    ? ((await userRes.json()) as {
        name?: string;
        email?: string;
        picture?: string;
      })
    : {};

  const prevSession = await readGoogleSession();
  const mergedScopes = Array.from(
    new Set([
      ...(prevSession?.scopes ?? []),
      ...(tokenData.scope ? tokenData.scope.split(/\s+/).filter(Boolean) : []),
    ])
  );

  const sessionPayload = {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token ?? prevSession?.refreshToken,
    expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    scopes: mergedScopes,
    user: {
      name: userInfo.name ?? prevSession?.user.name ?? "Boss",
      email: userInfo.email ?? prevSession?.user.email ?? "",
      picture: userInfo.picture ?? prevSession?.user.picture,
    },
  };

  const sealedSession = encryptPayload(sessionPayload, authSecret);
  const targetPath = parsedState.next.startsWith("/") ? parsedState.next : "/";
  const sep = targetPath.includes("?") ? "&" : "?";
  const res = NextResponse.redirect(`${origin}${targetPath}${sep}auth=connected`);

  res.cookies.delete(GOOGLE_OAUTH_STATE_COOKIE);
  res.cookies.set(GOOGLE_SESSION_COOKIE, sealedSession, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  return res;
}
