# Phase 106 Research: Telcode Recording, Analysis & Audio Storage

**Date:** 2026-12-14  
**Status:** Complete (verified against live Telcode API & Firestore lead `2087543`)

## 1. Observed Telcode (CallPlatform) API Behaviour

1. **`GET /v1/media/recordings`** (supports `page`, `per_page`, `start_date`, `end_date`; rejects `limit` with `422`)
   - Returns `{ data: [...], meta: { page, per_page, has_more, start_date, end_date, timezone } }`.
   - Each item includes:
     - `id` (number, e.g. `1587`) — the canonical **recording ID** required by `/{id}`, `/{id}/analysis`, and `/{id}/download`.
     - `call_id` (string, e.g. `"c2c-fe08cc56-c86c-41e6-90ac-1896a922e6bb"`) — often differs from the UUID `call_id` sent in `call.completed` webhooks (e.g. `"6da1a23a-71e5-1240-f6b0-06f9c9037133"`).
     - `caller`, `destination`, `created_at` (typically ~5 seconds after `call.completed`), `has_recording`.

2. **`GET /v1/media/recordings/{id}`**
   - Returns the recording metadata **plus** `transcript` (newline-separated `"Speaker 1: ...\nSpeaker 2: ..."` string) and `summary` (markdown string) even when `/analysis` has `analysed: false`.

3. **`GET /v1/media/recordings/{id}/analysis`**
   - Returns `{ data: { recording_id, call_id, analysed, analysed_at, analysis } }`.
   - When `analysed: false`, `analysis` is `null` (so `GET /media/recordings/{id}` must still be used for `transcript` and `summary`).
   - When `analysed: true`, `analysis` provides `summary`, `outcome`, `sentiment` (`overall`, `start`, `end`), `quality_score`, `quality_checks`, `compliance_flags`, `coaching_flags`, `action_items`, and `objections`.

4. **`GET /v1/media/recordings/{id}/download`**
   - Returns `200 application/json` with `{ data: { url: "https://s3.ap-southeast-2.amazonaws.com/telcode.media/...wav?...&X-Amz-Expires=...&X-Amz-Signature=..." } }`.
   - **Important:** The returned URL is a **short-lived S3 presigned URL**. Persisting it directly in Firestore will cause broken audio links once it expires.

## 2. Existing Storage & UI Patterns in ProspectPlus

- **Types (`src/lib/types.ts`)**:
  - `Activity`: has `callId`, `telephonyProvider`, `recordingUrl`, `recordingAssetUrl`, `durationSeconds`, `phoneNumber`, `date`. Missing explicit `telcodeRecordingId` / `transcriptSummary` typing.
  - `Transcript`: stored in `leads/{leadId}/transcripts` and `companies/{companyId}/transcripts`, matched to `Call` activities via `transcript.callId === call.callId`. Already has `content` (JSON utterances), `analysis?: TranscriptAnalysis`, `recordingUrl`, `telephonyProvider`.
- **UI**:
  - `src/components/lead-history-tab.tsx`: renders `Recording Link` button (`recordingUrl`) and `View Transcript` / `Get Transcript` button.
  - `src/components/transcript-viewer.tsx`: renders speaker-grouped utterances and `TranscriptAnalysis` card (summary, sentiment, action items, key topics), currently without an inline `<audio>` player.
  - `src/components/debt-management/debt-action-workbench.tsx` & `debt-action-drawer.tsx`: already render `<audio controls src={call.recordingUrl} />`.
  - `src/components/reports/unified-calls-client.tsx`: renders `Recording Link` when `call.recordingUrl` is set.
