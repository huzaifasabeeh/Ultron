# ULTRON — Personal Voice AI Assistant

Dark futuristic personal voice AI assistant built with Next.js (App Router, TypeScript), Tailwind CSS, Gemini 2.5 Flash, ElevenLabs streaming TTS, Web Speech API (English + Hinglish), Memory Vault, Meeting Mode, Morning Brief (with Google Search grounding), and Google OAuth (YouTube Data API v3 + Google Calendar API).

## Features

- **Reactive Crimson Core HUD**: Animated canvas & Web Audio API core (`#ff3046` & cyan glow on OLED black) that pulses while listening and reacts to voice amplitude while speaking.
- **Voice + Wake Word**: Tap the mic or enable `"Hey Ultron"` standby mode (Web Speech API `en-IN` for English + Hinglish).
- **Streaming Voice Reply**: ElevenLabs TTS (`/api/tts`) streams `audio/mpeg` directly to the browser for rapid spoken responses.
- **Brain & Personality**: Gemini `gemini-2.5-flash` with confident, concise "Boss" persona and automatic Hinglish matching.
- **Memory Vault (`/memory`)**: Automatically extracts facts (name, goals, preferences, people, tasks, watchlist) from chats & meetings; view, search, edit, or delete on `/memory`. Relevant memories are selected and sent with every request.
- **Google OAuth (`/google`)**: Read-only scopes first (`youtube.readonly`, `calendar.readonly`), with incremental write authorization only when creating calendar events or approving YouTube comment replies.
- **Meeting Mode**: Listens on speaker during meetings/calls, compiles executive summary + key decisions + action items, and saves them to Memory.
- **Morning Brief**: One-tap pre-market brief combining today's Calendar, YouTube channel metrics, and Google Search grounded watchlist news (labeled `"General info, not investment advice"`).
- **Installable PWA**: Configured with web manifest, service worker (`public/sw.js`), and icons.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and add your keys:
   ```bash
   cp .env.example .env.local
   ```
   Fill in:
   - `GEMINI_API_KEY`
   - `ELEVENLABS_API_KEY`
   - `ELEVENLABS_VOICE_ID`
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `AUTH_SECRET` (generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
3. Run development server:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000).

## Google OAuth Redirect URLs

In Google Cloud Console -> **APIs & Services -> Credentials -> OAuth 2.0 Client IDs**:
- Enable **YouTube Data API v3** and **Google Calendar API**.
- Add **Authorized redirect URIs**:
  - Local: `http://localhost:3000/api/auth/google/callback`
  - Vercel: `https://<your-vercel-domain>.vercel.app/api/auth/google/callback`

## Vercel Deployment

1. Push the repository to GitHub/GitLab/Bitbucket (`.env.local` and `.data/` are gitignored).
2. Import the project in Vercel.
3. Add all variables from `.env.example` in **Project Settings -> Environment Variables**.
4. Deploy and add your production `https://<your-domain>/api/auth/google/callback` URL to Google Cloud Console.
