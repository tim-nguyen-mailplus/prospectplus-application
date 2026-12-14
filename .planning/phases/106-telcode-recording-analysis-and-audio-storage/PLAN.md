---
phase: 106-telcode-recording-analysis-and-audio-storage
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/services/telephony/telcode-provider.ts
  - src/services/telephony/telcode-sync.ts
  - src/ai/flows/get-call-transcript-flow.ts
  - src/app/api/telcode/recordings/[recordingId]/audio/route.ts
  - src/components/lead-history-tab.tsx
  - src/components/transcript-viewer.tsx
autonomous: true
requirements:
  - TEL-REC-01
  - TEL-REC-02
  - TEL-AUDIO-01
  - TEL-UI-01

must_haves:
  truths:
    - "Telcode recording IDs are resolved via GET /v1/media/recordings and persisted as telcodeRecordingId on Call activities and Transcripts"
    - "Transcripts and AI analysis are fetched from /v1/media/recordings/{id} and /v1/media/recordings/{id}/analysis and stored in Firestore"
    - "Audio playback and download use an authenticated on-demand proxy (/api/telcode/recordings/{id}/audio) that calls /v1/media/recordings/{id}/download instead of storing expiring S3 presigned URLs"
    - "Users can play call audio inline and view transcripts + AI analysis in the Lead/Company History tab and Transcript Viewer"
  artifacts:
    - path: "src/app/api/telcode/recordings/[recordingId]/audio/route.ts"
      provides: "Authenticated audio proxy/redirect resolving fresh S3 presigned URLs from Telcode /download"
    - path: "src/services/telephony/telcode-provider.ts"
      provides: "fetchTelcodeRecordingDownloadUrl + combined transcript/analysis/recording resolution"
    - path: "src/components/lead-history-tab.tsx"
      provides: "Inline audio player / recording playback and transcript controls for Telcode calls"
    - path: "src/components/transcript-viewer.tsx"
      provides: "Inline audio player header + Telcode summary/analysis display"
---

<objective>
Establish end-to-end fetching, Firestore storage, on-demand audio delivery, and UI playback/display for Telcode call recordings, transcripts, and AI analysis.
</objective>

<architecture>
## 1. Fetch Flow (Telcode API)
1. **Resolve Recording ID (`telcodeRecordingId`)**:
   - Use `GET /v1/media/recordings?start_date=...&end_date=...&per_page=100` (if not already stored on the `Call` activity).
   - Match by `recording.id` / `recording.call_id`, or fallback to normalized `caller`/`destination` phone suffix + closest `created_at` within ±15 minutes of `activity.date`.
2. **Fetch Transcript & Analysis**:
   - Call `GET /v1/media/recordings/{id}` (provides `transcript` and `summary` immediately once transcribed) **and** `GET /v1/media/recordings/{id}/analysis` in parallel.
   - If `analysis.analysed === true`, merge `analysis` (`summary`, `sentiment`, `action_items`, `objections`, `quality_score`) into `TranscriptAnalysis`; otherwise fall back to `summary` from `/media/recordings/{id}`.
3. **Fetch Audio Download URL (On-Demand)**:
   - Call `GET /v1/media/recordings/{id}/download` only when a user plays or downloads audio, extracting `data.url` (short-lived S3 presigned `.wav` URL).

## 2. Where & How to Store (Firestore)
- **Never store the raw S3 presigned URL in Firestore** (it expires via `X-Amz-Expires`). Instead store the stable app route: `/api/telcode/recordings/{recordingId}/audio`.
- **`leads/{leadId}/activity/{activityId}` (and `companies/{companyId}/activity/{activityId}`)**:
  - `telcodeRecordingId`: `number | string` (e.g. `1587`)
  - `recordingUrl`: `"/api/telcode/recordings/1587/audio"`
  - `telcodeAnalysis`: raw Telcode analysis object (when `analysed: true`)
  - `transcriptSummary`: `string` (when available)
- **`leads/{leadId}/transcripts/{transcriptId}` (and `companies/{companyId}/transcripts/{transcriptId}`)**:
  - `callId`: `string` (matches `activity.callId` so `lead-history-tab.tsx` links them)
  - `telcodeRecordingId`: `number | string`
  - `telephonyProvider`: `"telcode"`
  - `recordingUrl`: `"/api/telcode/recordings/1587/audio"`
  - `content`: JSON string of `{ speaker, text, participant_type }[]`
  - `analysis`: `TranscriptAnalysis` (`{ summary, sentiment, actionItems, keyTopics }`)

## 3. How to Display to Users
- **Lead / Company History Tab (`lead-history-tab.tsx`)**:
  - Render an inline `<audio controls preload="none" className="h-8 max-w-xs" src={recordingAssetUrl} />` (or expandable player) alongside the `Recording Link` / `Download` button when `recordingAssetUrl` is present.
  - Keep `View Transcript` / `Get Transcript` button linked by `call.callId`.
- **Transcript Viewer (`transcript-viewer.tsx`)**:
  - Render an `<audio controls preload="none" src={transcript.recordingUrl} />` bar at the top of the viewer when `recordingUrl` is available.
  - Display the `TranscriptAnalysis` card (Summary, Sentiment badge, Action Items, Key Topics) automatically when `transcript.analysis` is populated.
- **Unified Calls & Debt Workbench (`unified-calls-client.tsx`, `debt-action-workbench.tsx`, `debt-action-drawer.tsx`)**:
  - Automatically benefit with zero UI rewrites because they already render `<audio src={call.recordingUrl}>` and `Recording Link` using `activity.recordingUrl`.
</architecture>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Add Telcode download URL helper & combined analysis/transcript fetch in telcode-provider</name>
  <files>src/lib/types.ts, src/services/telephony/telcode-provider.ts</files>
  <action>
    1. In `src/lib/types.ts`, add optional `telcodeRecordingId?: string | number` and `telcodeAnalysis?: Record<string, any>` to `Activity`, and `telcodeRecordingId?: string | number` to `Transcript`.
    2. In `src/services/telephony/telcode-provider.ts`, add `fetchTelcodeRecordingDownloadUrl(recordingId, apiKeyOverride?, baseUrlOverride?)` calling `GET /v1/media/recordings/{id}/download` and returning `data?.url || null`.
    3. Update `fetchTelcodeTranscript` to also fetch `fetchTelcodeRecordingAnalysis(recordingId)` in parallel once `recordingId` is resolved, returning `analysis` alongside `utterances`, `summary`, and `recordingId`.
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "telcode-provider|types\.ts" || echo "OK"</automated>
  </verify>
  <done>Provider fetches transcript, analysis, and download URL cleanly for any Telcode recording ID</done>
</task>

<task type="auto">
  <name>Task 2: Create authenticated on-demand audio proxy endpoint</name>
  <files>src/app/api/telcode/recordings/[recordingId]/audio/route.ts</files>
  <action>
    Create `GET /api/telcode/recordings/[recordingId]/audio`:
    - Authenticate with `requireUser(req)` (allow session cookie or bearer token so `<audio src="...">` works seamlessly in the browser).
    - Validate `recordingId` is alphanumeric/numeric.
    - Read `getTelephonySettingsServer()` and call `fetchTelcodeRecordingDownloadUrl(recordingId, settings.telcode?.apiKey, settings.telcode?.baseUrl)`.
    - If `req.nextUrl.searchParams.get('download') === '1'`, stream the S3 `.wav` response with `Content-Disposition: attachment; filename="recording-${recordingId}.wav"`; otherwise return `NextResponse.redirect(presignedUrl, 302)` with `Cache-Control: private, no-store` so `<audio>` streams directly from S3 with range-request support.
  </action>
  <verify>
    <automated>ls -la src/app/api/telcode/recordings/\[recordingId\]/audio/route.ts</automated>
  </verify>
  <done>Stable `/api/telcode/recordings/{id}/audio` URL resolves fresh S3 presigned URLs on demand</done>
</task>

<task type="auto">
  <name>Task 3: Persist telcodeRecordingId, analysis, and stable audio URL in sync & transcript flows</name>
  <files>src/services/telephony/telcode-sync.ts, src/ai/flows/get-call-transcript-flow.ts</files>
  <action>
    1. In `src/services/telephony/telcode-sync.ts`, when `recordingId` is known or resolved via `fetchTelcodeTranscript`, set `telcodeRecordingId: recordingId` and `recordingUrl: \`/api/telcode/recordings/\${recordingId}/audio\`` on both `activityData` and `logTranscriptActivityServer(...)`.
    2. In `src/ai/flows/get-call-transcript-flow.ts`, when `provider === 'telcode'` succeeds:
       - Map `telcodeTranscript.analysis` / `telcodeTranscript.summary` into `TranscriptAnalysis` and pass it to `logTranscriptActivityServer`.
       - Set `recordingUrl: \`/api/telcode/recordings/\${telcodeTranscript.recordingId}/audio\`` on both the transcript doc and the `Call` activity doc (alongside `telcodeRecordingId`).
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "telcode-sync|get-call-transcript-flow" || echo "OK"</automated>
  </verify>
  <done>Both webhook sync and manual Get Transcript persist recording ID, analysis, and stable audio URL</done>
</task>

<task type="auto">
  <name>Task 4: Display inline audio player and analysis in Lead History & Transcript Viewer</name>
  <files>src/components/lead-history-tab.tsx, src/components/transcript-viewer.tsx</files>
  <action>
    1. In `src/components/lead-history-tab.tsx`, when `recordingAssetUrl` is present (or `provider === 'telcode' && call.telcodeRecordingId` -> `/api/telcode/recordings/${call.telcodeRecordingId}/audio`), render an inline `<audio controls preload="none" className="h-8 w-full max-w-xs" src={recordingAssetUrl} />` plus a Download link (`?download=1` for Telcode).
    2. In `src/components/transcript-viewer.tsx`, render an `<audio controls preload="none" className="w-full h-9" src={transcript.recordingUrl} />` bar above the conversation when `transcript.recordingUrl` is present.
  </action>
  <verify>
    <automated>./node_modules/.bin/tsc --noEmit 2>&1 | grep -E "lead-history-tab|transcript-viewer" || echo "OK"</automated>
  </verify>
  <done>Users can listen to call audio, download recordings, and read transcripts + AI analysis directly in the CRM</done>
</task>

</tasks>

<verification>
1. Trigger `Get Transcript` on `/leads/2087543` for call `6da1a23a-71e5-1240-f6b0-06f9c9037133`: confirms `telcodeRecordingId: 1587`, `recordingUrl: "/api/telcode/recordings/1587/audio"`, `content` (21 utterances), and `analysis.summary` are saved in Firestore.
2. Play audio in Lead History tab and Transcript Viewer: confirms `/api/telcode/recordings/1587/audio` redirects (`302`) to a fresh S3 `.wav` presigned URL and plays in `<audio>`.
</verification>
