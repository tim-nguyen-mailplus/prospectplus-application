---
phase: 111-8x8-recording-playback-and-ai-transcript-analysis
plan: 01
type: execute
waves: 3
depends_on: [110-8x8-telephony-integration]
files_modified:
  - src/lib/types.ts
  - src/services/telephony/eight-by-eight-provider.ts
  - src/services/telephony/eight-by-eight-sync.ts
  - src/app/api/8x8/recordings/[objectId]/audio/route.ts
  - src/app/api/8x8/recordings/transcribe-and-analyze/route.ts
  - src/ai/flows/transcribe-8x8-recording-flow.ts
  - src/ai/flows/get-call-transcript-flow.ts
  - src/ai/flows/analyze-transcript-flow.ts
  - src/services/firebase-server.ts
  - src/components/call-recording-actions.tsx
  - src/components/transcript-viewer.tsx
  - src/components/lead-history-tab.tsx
  - src/components/activity-log-section.tsx
  - src/components/calls-client.tsx
  - src/components/reports/unified-calls-client.tsx
  - src/components/my-inbound-calls-client.tsx
  - src/components/inbound-reports-client.tsx
  - src/app/unassigned-calls/page.tsx
  - src/app/transcripts/page.tsx
  - src/app/account-lookup/page.tsx
  - src/components/debt-management/debt-action-workbench.tsx
  - src/components/debt-management/debt-action-drawer.tsx
autonomous: true
---

# Phase 111 Plan: 8x8 Recording Playback & AI Transcript Analysis

**Phase:** 111
**Goal:** Fetch 8x8 Work call recordings via the 8x8 Cloud Storage Service (CSS) v3 API, stream them directly for inline browser playback, transcribe recordings with Gemini AI (Genkit) and save transcripts to Firestore, and generate & persist AI Transcript Analysis (`summary`, `sentiment`, `actionItems`, `keyTopics`).

---

## Wave 1: Tracer Slice — 8x8 Cloud Storage v3 Client & Direct Audio Playback

Goal: Authenticate with 8x8 Cloud Storage v3, match recording `objectId`s to 8x8 calls during CDR sync, and stream audio directly to `<audio>` players in the browser.

### Task 1.1: Extend Types for 8x8 Recording Metadata
- **Files:** `src/lib/types.ts`
- **Actions:**
  1. Add optional `eightByEightRecordingObjectId?: string` and `eightByEightStorageRegion?: string` to `Activity` and `Transcript`.
  2. Add optional `storageRegion?: string` to `TelephonySettings['eightByEight']`.
- **Reversibility:** Two-way.

### Task 1.2: 8x8 Cloud Storage v3 Provider Methods
- **Files:** `src/services/telephony/eight-by-eight-provider.ts`
- **Actions:**
  1. Add `get8x8StorageAccessToken(overrides?)` calling `POST https://api.8x8.com/oauth/v2/token` with `Authorization: Basic base64(apiKey:apiSecret)` and `grant_type=client_credentials`, with its own in-memory token cache (`cachedStorageOAuthToken`) and 401 retry helper.
  2. Add `resolve8x8StorageRegion(cfg)`: reads `EIGHT_BY_EIGHT_STORAGE_REGION` (defaulting to `'ap'`), or queries `GET https://api.8x8.com/storage/{region}/v3/regions` to verify the tenant's active region.
  3. Add `find8x8RecordingForCall(params: { callId: string; startTime?: string; caller?: string; callee?: string }, cfg?)`: queries `GET https://api.8x8.com/storage/{region}/v3/objects?filter=type==callrecording;sourceObjectType==work&sortField=createdTime&sortDirection=DESC` and matches by `callId` / correlation metadata or closest timestamp + phone number within ±120s. Returns `{ objectId, region, mimeType? } | null`.
  4. Add `fetch8x8RecordingContent(objectId: string, region?: string, cfg?)`: calls `GET https://api.8x8.com/storage/{region}/v3/objects/{objectId}/content` and returns `{ response: Response, contentType: string, contentLength?: string }` (retrying once on 401).
  5. Add `get8x8AudioProxyUrl(objectId: string, region?: string): string` returning `/api/8x8/recordings/${encodeURIComponent(objectId)}/audio` (with optional signed token / `region` query param).
- **Reversibility:** Two-way.

### Task 1.3: Streaming Audio Proxy Route (`/api/8x8/recordings/[objectId]/audio`)
- **Files:** `src/app/api/8x8/recordings/[objectId]/audio/route.ts` (new)
- **Actions:**
  1. Implement `GET /api/8x8/recordings/[objectId]/audio`:
     - Validate `objectId` format.
     - Authenticate via `requireUser(req)` **or** a short-lived HMAC-signed query token (using `CRON_SECRET` / `EIGHT_BY_EIGHT_WEBHOOK_SECRET`) so native `<audio src="...">` and `window.open(...)` work directly without needing custom headers.
     - Call `fetch8x8RecordingContent(objectId, region)` and stream the response body back with `Content-Type` (e.g. `audio/mpeg` or `audio/wav`), `Content-Length`, `Accept-Ranges: bytes`, and `Cache-Control: private, max-age=300`.
- **Reversibility:** Two-way.

### Task 1.4: Persist Recording Link in 8x8 CDR Sync
- **Files:** `src/services/telephony/eight-by-eight-sync.ts`
- **Actions:**
  1. In `enrichCallFromDetails`, if `details?.recordingUrl` is absent, call `find8x8RecordingForCall({ callId, startTime, caller, callee })`.
  2. When an `objectId` is found, set `eightByEightRecordingObjectId`, `eightByEightStorageRegion`, and `recordingUrl: get8x8AudioProxyUrl(objectId, region)` on `call_intents`, `activity`, `unassigned_calls`, and any existing `transcripts` document.
- **Verification (Wave 1):**
  - Run `npm run typecheck` and `npx vitest run src/services/telephony/eight-by-eight.test.ts`.
  - Add unit tests for `get8x8StorageAccessToken` (Basic auth + `client_credentials`), 401 refresh, and `find8x8RecordingForCall` matching.

---

## Wave 2: AI Transcription & Transcript Persistence (Genkit)

Goal: Allow AI to process an 8x8 recording audio file, generate a structured speaker-diarized transcript, and save it to Firestore.

### Task 2.1: Create `transcribe8x8Recording` Genkit Flow
- **Files:** `src/ai/flows/transcribe-8x8-recording-flow.ts` (new)
- **Actions:**
  1. Define `Transcribe8x8RecordingInputSchema`: `{ callId, objectId, region?, recordId, collectionType: 'leads' | 'companies', author, callDate?, recordingUrl? }`.
  2. Fetch the audio bytes via `fetch8x8RecordingContent(objectId, region)` and convert to a base64 `data:${mimeType};base64,...` data URI (with size guard / error handling if the audio exceeds inline limits).
  3. Define a Genkit prompt using `{{media url=audioDataUri}}` that outputs structured JSON:
     - `utterances`: `Array<{ speaker: string; text: string; participant_type: 'internal' | 'external' }>`
     - `plainText`: string
  4. Save the transcript via `logTranscriptActivityServer(recordId, collectionType, { callId, date, author, content: JSON.stringify(utterances), recordingUrl })` and update `eightByEightRecordingObjectId` on the saved transcript doc and `transcriptSummary` / `telephonyStatus: 'completed'` on the matching `activity` doc.
- **Reversibility:** Two-way.

### Task 2.2: Wire AI Transcription Fallback into `getCallTranscriptByCallIdFlow`
- **Files:** `src/ai/flows/get-call-transcript-flow.ts`
- **Actions:**
  1. In the `provider === '8x8'` branch, if `fetch8x8CallDetails` does not return a native `transcriptText`, look up `eightByEightRecordingObjectId` from the `activity` document (or `find8x8RecordingForCall(callId)`).
  2. Invoke `transcribe8x8RecordingFlow` to generate and save the transcript, returning `{ transcriptFound: true, content }`.
- **Verification (Wave 2):**
  - Run `npm run typecheck`.

---

## Wave 3: AI Transcript Analysis & UI Playback/Trigger Controls

Goal: Automatically generate and save `TranscriptAnalysis` (`summary`, `sentiment`, `actionItems`, `keyTopics`) for 8x8 transcripts and expose direct playback + AI generation controls in the UI.

### Task 3.1: Support Companies & Leads in `updateTranscriptAnalysisServer` and `analyzeTranscript`
- **Files:** `src/services/firebase-server.ts`, `src/ai/flows/analyze-transcript-flow.ts`
- **Actions:**
  1. Update `updateTranscriptAnalysisServer(recordId, transcriptId, analysis, collectionType: 'leads' | 'companies' = 'leads')` to write `analysis` to the correct collection (`leads` or `companies`).
  2. Add optional `collectionType?: 'leads' | 'companies'` to `AnalyzeTranscriptInputSchema` in `src/ai/flows/analyze-transcript-flow.ts` and pass it through to `updateTranscriptAnalysisServer`.
  3. Update `transcribe8x8RecordingFlow` (Task 2.1) to automatically invoke `analyzeTranscript` after saving the transcript so both transcript and AI analysis are persisted in one pass (and also update `transcriptSummary` on the `activity` doc).
- **Reversibility:** Two-way.

### Task 3.2: Unified API Route & Shared `<CallRecordingActions />` Component
- **Files:** `src/app/api/8x8/recordings/transcribe-and-analyze/route.ts` (new), `src/components/call-recording-actions.tsx` (new)
- **Actions:**
  1. Create `POST /api/8x8/recordings/transcribe-and-analyze` (authenticated via `requireUser`):
     - Accepts `{ callId, objectId?, region?, recordId?, collectionType?: 'leads' | 'companies', author?, callDate?, recordingUrl?, mode?: 'transcribe' | 'analyze' | 'both' }`.
     - Resolves `objectId` from `eightByEightRecordingObjectId` or `find8x8RecordingForCall` if omitted.
     - Runs `transcribe8x8RecordingFlow` (saving transcript to `{leads|companies}/{recordId}/transcripts` when `recordId` is present, or `unassigned_calls/{callId}` when unassigned) and/or `analyzeTranscript` (saving `TranscriptAnalysis`).
     - Returns `{ success: true, recordingUrl, transcriptId?, utterances, plainText, analysis }`.
  2. Create shared `<CallRecordingActions />` component (`src/components/call-recording-actions.tsx`):
     - **Listen:** Renders inline `<audio controls preload="none" src={recordingUrl} />` when `recordingUrl` is available.
     - **Transcribe Recording button:** Calls `POST /api/8x8/recordings/transcribe-and-analyze` with `mode: 'transcribe'` (shows loading state, saves transcript, and updates local UI state immediately).
     - **Generate AI Analysis button:** Calls `POST /api/8x8/recordings/transcribe-and-analyze` with `mode: 'analyze'` (or `'both'` if no transcript exists yet) and displays the resulting `summary`, `sentiment`, `actionItems`, and `keyTopics` inline or in a modal/drawer.
- **Reversibility:** Two-way.

### Task 3.3: Wire Playback, Transcribe & AI Analysis Buttons Across All Call Pages
- **Files:**
  - `src/components/calls-client.tsx` (`/calls` — Unified Call Logs)
  - `src/components/reports/unified-calls-client.tsx` (`/reports` — Unified Calls report)
  - `src/components/my-inbound-calls-client.tsx` (`/my-inbound-calls`)
  - `src/components/inbound-reports-client.tsx` (Inbound call reports)
  - `src/app/unassigned-calls/page.tsx` (`/unassigned-calls`)
  - `src/components/lead-history-tab.tsx` (Lead & Company Profile History tab)
  - `src/components/activity-log-section.tsx` (Activity Log timeline)
  - `src/app/transcripts/page.tsx` & `src/components/transcript-viewer.tsx` (`/transcripts`)
  - `src/app/account-lookup/page.tsx` (`/account-lookup` Call History)
  - `src/components/debt-management/debt-action-workbench.tsx` & `src/components/debt-management/debt-action-drawer.tsx` (Debt Management call cards)
- **Actions:**
  1. In `src/components/transcript-viewer.tsx`: render inline `<audio controls preload="none" src={transcript.recordingUrl} />` whenever `transcript.recordingUrl` is present (not only for `/api/telcode/`), and ensure the **"Analyze with AI"** button works for both `leads` and `companies` transcripts.
  2. In all remaining call-displaying pages and components listed above: render `<CallRecordingActions />` so users can **listen to the recording**, **transcribe the recording**, and **generate AI analysis** with a button click directly from every place calls are shown.
- **Verification (Wave 3):**
  - Run `npm run typecheck`.
  - Run `npx vitest run src/services/telephony/eight-by-eight.test.ts`.
  - Verify in browser across `/calls`, `/my-inbound-calls`, `/unassigned-calls`, `/transcripts`, `/account-lookup`, Lead/Company History, and Debt Management: 8x8 calls play inline via `<audio>`, **"Transcribe Recording"** saves the transcript to Firestore, and **"Generate AI Analysis"** saves and renders `{ summary, sentiment, actionItems, keyTopics }`.
