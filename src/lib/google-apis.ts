import "server-only";
import type {
  CalendarEventSummary,
  DraftCalendarEvent,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoSummary,
} from "./types";

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") {
      map[p.type] = Number(p.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(
    map.year,
    map.month - 1,
    map.day,
    hour,
    map.minute,
    map.second
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function getDayBoundsInTimeZone(
  now: Date,
  timeZone: string,
  daysAhead = 0
): { timeMin: string; timeMax: string; localDateLabel: string } {
  const safeTz = timeZone || "UTC";
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  const [y, m, d] = dateParts.split("-").map(Number);
  // Probe around midday to avoid DST midnight ambiguity
  const probeUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const offsetMs = getTimeZoneOffsetMs(probeUtc, safeTz);

  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - offsetMs;
  const endMs =
    Date.UTC(y, m - 1, d + daysAhead, 23, 59, 59, 999) - offsetMs;

  return {
    timeMin: new Date(startMs).toISOString(),
    timeMax: new Date(endMs).toISOString(),
    localDateLabel: dateParts,
  };
}

export async function fetchCalendarEvents(
  accessToken: string,
  timeZone: string,
  daysAhead = 0
): Promise<CalendarEventSummary[]> {
  const { timeMin, timeMax } = getDayBoundsInTimeZone(
    new Date(),
    timeZone,
    daysAhead
  );

  const url = new URL(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events"
  );
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "20");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Calendar API error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      htmlLink?: string;
      hangoutLink?: string;
      location?: string;
      attendees?: unknown[];
      status?: string;
    }>;
  };

  return (data.items ?? []).map((ev) => ({
    id: ev.id,
    summary: ev.summary ?? "(Untitled Meeting)",
    start: ev.start?.dateTime ?? ev.start?.date ?? "",
    end: ev.end?.dateTime ?? ev.end?.date ?? "",
    htmlLink: ev.htmlLink,
    hangoutLink: ev.hangoutLink,
    location: ev.location,
    attendeesCount: ev.attendees?.length ?? 0,
    status: ev.status,
    isAllDay: Boolean(ev.start?.date && !ev.start?.dateTime),
  }));
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  draft: DraftCalendarEvent
): Promise<CalendarEventSummary> {
  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: draft.summary,
        description: draft.description,
        location: draft.location,
        start: {
          dateTime: draft.startIso,
          timeZone: draft.timeZone || "UTC",
        },
        end: {
          dateTime: draft.endIso,
          timeZone: draft.timeZone || "UTC",
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Failed to create Google Calendar event (${res.status}): ${errText}`
    );
  }

  const ev = (await res.json()) as {
    id: string;
    summary?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    htmlLink?: string;
    hangoutLink?: string;
    location?: string;
    status?: string;
  };

  return {
    id: ev.id,
    summary: ev.summary ?? draft.summary,
    start: ev.start?.dateTime ?? ev.start?.date ?? draft.startIso,
    end: ev.end?.dateTime ?? ev.end?.date ?? draft.endIso,
    htmlLink: ev.htmlLink,
    hangoutLink: ev.hangoutLink,
    location: ev.location,
    status: ev.status,
  };
}

export async function fetchYouTubeDashboard(accessToken: string): Promise<{
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoSummary[];
  comments: YouTubeCommentItem[];
  note?: string;
}> {
  const channelUrl = new URL(
    "https://www.googleapis.com/youtube/v3/channels"
  );
  channelUrl.searchParams.set("part", "snippet,statistics,contentDetails");
  channelUrl.searchParams.set("mine", "true");

  const chRes = await fetch(channelUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!chRes.ok) {
    const errText = await chRes.text();
    throw new Error(`YouTube Channels API error (${chRes.status}): ${errText}`);
  }

  const chData = (await chRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
  };

  const ch = chData.items?.[0];
  if (!ch) {
    return {
      channel: null,
      videos: [],
      comments: [],
      note: "No YouTube channel found on this Google account.",
    };
  }

  const channel: YouTubeChannelStats = {
    id: ch.id,
    title: ch.snippet?.title ?? "My Channel",
    customUrl: ch.snippet?.customUrl,
    thumbnailUrl:
      ch.snippet?.thumbnails?.medium?.url ??
      ch.snippet?.thumbnails?.default?.url,
    subscriberCount: Number(ch.statistics?.subscriberCount ?? 0),
    viewCount: Number(ch.statistics?.viewCount ?? 0),
    videoCount: Number(ch.statistics?.videoCount ?? 0),
  };

  const uploadsId = ch.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsId) {
    return { channel, videos: [], comments: [] };
  }

  const playlistUrl = new URL(
    "https://www.googleapis.com/youtube/v3/playlistItems"
  );
  playlistUrl.searchParams.set("part", "contentDetails");
  playlistUrl.searchParams.set("playlistId", uploadsId);
  playlistUrl.searchParams.set("maxResults", "6");

  const plRes = await fetch(playlistUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!plRes.ok) {
    return { channel, videos: [], comments: [] };
  }

  const plData = (await plRes.json()) as {
    items?: Array<{ contentDetails?: { videoId?: string } }>;
  };

  const videoIds = (plData.items ?? [])
    .map((item) => item.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));

  if (videoIds.length === 0) {
    return { channel, videos: [], comments: [] };
  }

  const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  videosUrl.searchParams.set("part", "snippet,statistics");
  videosUrl.searchParams.set("id", videoIds.join(","));

  const vidRes = await fetch(videosUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!vidRes.ok) {
    return { channel, videos: [], comments: [] };
  }

  const vidData = (await vidRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        publishedAt?: string;
        thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
      };
      statistics?: {
        viewCount?: string;
        likeCount?: string;
        commentCount?: string;
      };
    }>;
  };

  const videos: YouTubeVideoSummary[] = (vidData.items ?? []).map((v) => ({
    id: v.id,
    title: v.snippet?.title ?? "Untitled Video",
    publishedAt: v.snippet?.publishedAt ?? "",
    thumbnailUrl:
      v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url,
    viewCount: Number(v.statistics?.viewCount ?? 0),
    likeCount: Number(v.statistics?.likeCount ?? 0),
    commentCount: Number(v.statistics?.commentCount ?? 0),
  }));

  // Fetch top comments across latest 2 videos safely
  const commentTasks = videos.slice(0, 2).map(async (video) => {
    const cUrl = new URL(
      "https://www.googleapis.com/youtube/v3/commentThreads"
    );
    cUrl.searchParams.set("part", "snippet");
    cUrl.searchParams.set("videoId", video.id);
    cUrl.searchParams.set("order", "relevance");
    cUrl.searchParams.set("textFormat", "plainText");
    cUrl.searchParams.set("maxResults", "5");

    const cRes = await fetch(cUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!cRes.ok) return [] as YouTubeCommentItem[];
    const cJson = (await cRes.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          topLevelComment?: {
            id?: string;
            snippet?: {
              authorDisplayName?: string;
              authorProfileImageUrl?: string;
              textDisplay?: string;
              likeCount?: number;
              publishedAt?: string;
            };
          };
        };
      }>;
    };

    return (cJson.items ?? []).flatMap((thread) => {
      const top = thread.snippet?.topLevelComment;
      const sn = top?.snippet;
      if (!top?.id || !sn?.textDisplay) return [];
      return [
        {
          id: top.id,
          videoId: video.id,
          videoTitle: video.title,
          authorDisplayName: sn.authorDisplayName ?? "Viewer",
          authorProfileImageUrl: sn.authorProfileImageUrl,
          textDisplay: sn.textDisplay,
          likeCount: Number(sn.likeCount ?? 0),
          publishedAt: sn.publishedAt ?? "",
        },
      ];
    });
  });

  const commentResults = await Promise.allSettled(commentTasks);
  const comments: YouTubeCommentItem[] = commentResults.flatMap((r) =>
    r.status === "fulfilled" ? r.value : []
  );

  return { channel, videos, comments };
}

export async function postYouTubeCommentReply(
  accessToken: string,
  parentId: string,
  textOriginal: string
): Promise<{ id: string; textOriginal: string }> {
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/comments?part=snippet",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        snippet: {
          parentId,
          textOriginal,
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`YouTube reply error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    id: string;
    snippet?: { textOriginal?: string };
  };

  return {
    id: data.id,
    textOriginal: data.snippet?.textOriginal ?? textOriginal,
  };
}
