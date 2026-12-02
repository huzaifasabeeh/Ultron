export type MemoryCategory =
  | "profile"
  | "goal"
  | "preference"
  | "person"
  | "task"
  | "meeting"
  | "watchlist";

export type MemorySource = "chat" | "meeting" | "manual";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  title: string;
  content: string;
  importance: number; // 1 to 5
  tags: string[];
  source: MemorySource;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryDraft {
  category: MemoryCategory;
  title: string;
  content: string;
  importance?: number;
  tags?: string[];
  source?: MemorySource;
}

export interface CalendarEventSummary {
  id: string;
  summary: string;
  start: string;
  end: string;
  htmlLink?: string;
  hangoutLink?: string;
  location?: string;
  attendeesCount?: number;
  status?: string;
  isAllDay?: boolean;
}

export interface DraftCalendarEvent {
  summary: string;
  startIso: string;
  endIso: string;
  timeZone: string;
  description?: string;
  location?: string;
}

export interface YouTubeChannelStats {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
}

export interface YouTubeVideoSummary {
  id: string;
  title: string;
  publishedAt: string;
  thumbnailUrl?: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
}

export interface YouTubeCommentItem {
  id: string;
  videoId: string;
  videoTitle: string;
  authorDisplayName: string;
  authorProfileImageUrl?: string;
  textDisplay: string;
  likeCount: number;
  publishedAt: string;
}

export interface YouTubeIdeaSuggestion {
  title: string;
  hook: string;
  angle: string;
}

export interface YouTubeReplyDraft {
  commentId: string;
  videoId: string;
  author: string;
  originalComment: string;
  draftReply: string;
}

export interface GroundingCitation {
  title: string;
  url: string;
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  spokenText?: string;
  timestamp: string;
  languageMode?: "en" | "hinglish";
  memoriesSaved?: MemoryItem[];
  citations?: GroundingCitation[];
  calendarCreated?: CalendarEventSummary;
  calendarDraftNeedingAuth?: DraftCalendarEvent;
  youtubeDrafts?: {
    ideas: YouTubeIdeaSuggestion[];
    replies: YouTubeReplyDraft[];
  };
}

export interface GoogleSessionStatus {
  connected: boolean;
  user?: {
    name: string;
    email: string;
    picture?: string;
  };
  scopes: {
    youtubeRead: boolean;
    calendarRead: boolean;
    calendarWrite: boolean;
    youtubeWrite: boolean;
  };
  oauthConfigured: boolean;
}

export interface MeetingSummaryResult {
  title: string;
  executiveSummary: string;
  keyDecisions: string[];
  actionItems: {
    task: string;
    owner?: string;
    due?: string;
  }[];
  participants: string[];
  spokenSummary: string;
  memoriesSaved: MemoryItem[];
}

export interface MorningBriefResult {
  generatedAt: string;
  timeZone: string;
  disclaimer: "General info, not investment advice";
  greeting: string;
  spokenBrief: string;
  calendar: {
    connected: boolean;
    events: CalendarEventSummary[];
    note?: string;
  };
  youtube: {
    connected: boolean;
    channel?: YouTubeChannelStats;
    latestVideo?: YouTubeVideoSummary;
    note?: string;
  };
  market: {
    watchlist: string[];
    summary: string;
    highlights: {
      symbol: string;
      headline: string;
      sentiment: "bullish" | "bearish" | "neutral" | "mixed";
    }[];
    citations: GroundingCitation[];
    searchQueries: string[];
  };
}

export const DEFAULT_WATCHLIST = ["NIFTY 50", "RELIANCE", "TCS", "NVDA", "AAPL"];

export const MANDATORY_INVESTMENT_DISCLAIMER =
  "General info, not investment advice" as const;
