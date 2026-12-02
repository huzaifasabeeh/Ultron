import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { getAuthSecret, getGoogleOAuthConfig } from "./env";
import type { GoogleSessionStatus } from "./types";

export const GOOGLE_SESSION_COOKIE = "ultron_google_session";
export const GOOGLE_OAUTH_STATE_COOKIE = "ultron_oauth_state";

export const GOOGLE_READONLY_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
];

export const GOOGLE_CALENDAR_WRITE_SCOPE =
  "https://www.googleapis.com/auth/calendar.events";

export const GOOGLE_YOUTUBE_WRITE_SCOPE =
  "https://www.googleapis.com/auth/youtube.force-ssl";

export interface StoredGoogleSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  scopes: string[];
  user: {
    name: string;
    email: string;
    picture?: string;
  };
}

function deriveKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptPayload(payload: unknown, secret: string): string {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptPayload<T>(token: string, secret: string): T | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = deriveKey(secret);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function resolveAppOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  if (request.nextUrl?.origin) {
    return request.nextUrl.origin;
  }
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  return "http://localhost:3000";
}

export function resolveGoogleRedirectUri(request: NextRequest): string {
  return `${resolveAppOrigin(request)}/api/auth/google/callback`;
}

export function parseScopeFlags(scopes: string[]) {
  const set = new Set(scopes);
  return {
    youtubeRead:
      set.has("https://www.googleapis.com/auth/youtube.readonly") ||
      set.has(GOOGLE_YOUTUBE_WRITE_SCOPE),
    calendarRead:
      set.has("https://www.googleapis.com/auth/calendar.readonly") ||
      set.has(GOOGLE_CALENDAR_WRITE_SCOPE),
    calendarWrite: set.has(GOOGLE_CALENDAR_WRITE_SCOPE),
    youtubeWrite: set.has(GOOGLE_YOUTUBE_WRITE_SCOPE),
  };
}

export async function readGoogleSession(): Promise<StoredGoogleSession | null> {
  const secret = getAuthSecret();
  if (!secret) return null;
  const cookieStore = await cookies();
  const raw = cookieStore.get(GOOGLE_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return decryptPayload<StoredGoogleSession>(raw, secret);
}

export async function writeGoogleSessionCookie(
  session: StoredGoogleSession
): Promise<void> {
  const secret = getAuthSecret();
  if (!secret) {
    throw new Error("AUTH_SECRET is required to store encrypted Google sessions.");
  }
  const sealed = encryptPayload(session, secret);
  const cookieStore = await cookies();
  cookieStore.set(GOOGLE_SESSION_COOKIE, sealed, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export async function clearGoogleSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(GOOGLE_SESSION_COOKIE);
}

export async function getValidGoogleSession(): Promise<StoredGoogleSession | null> {
  const session = await readGoogleSession();
  if (!session) return null;

  // Still valid with 60s buffer
  if (session.expiresAt > Date.now() + 60_000) {
    return session;
  }

  if (!session.refreshToken) {
    return null;
  }

  const { clientId, clientSecret } = getGoogleOAuthConfig();
  if (!clientId || !clientSecret) return null;

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: session.refreshToken,
      grant_type: "refresh_token",
    });

    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });

    if (!res.ok) {
      return null;
    }

    const tokenJson = (await res.json()) as {
      access_token: string;
      expires_in?: number;
      scope?: string;
    };

    const refreshed: StoredGoogleSession = {
      ...session,
      accessToken: tokenJson.access_token,
      expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
      scopes: tokenJson.scope
        ? tokenJson.scope.split(/\s+/).filter(Boolean)
        : session.scopes,
    };

    try {
      await writeGoogleSessionCookie(refreshed);
    } catch {
      // Ignore if called in a context where cookie mutation isn't permitted
    }

    return refreshed;
  } catch {
    return null;
  }
}

export async function getGoogleSessionStatus(): Promise<GoogleSessionStatus> {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  const oauthConfigured = Boolean(clientId && clientSecret && getAuthSecret());
  const session = await getValidGoogleSession();

  if (!session) {
    return {
      connected: false,
      scopes: {
        youtubeRead: false,
        calendarRead: false,
        calendarWrite: false,
        youtubeWrite: false,
      },
      oauthConfigured,
    };
  }

  return {
    connected: true,
    user: session.user,
    scopes: parseScopeFlags(session.scopes),
    oauthConfigured,
  };
}
