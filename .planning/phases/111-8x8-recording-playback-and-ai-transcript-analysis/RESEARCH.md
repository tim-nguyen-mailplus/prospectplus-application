# Phase 111 Research: 8x8 Recording Playback & AI Transcript Analysis

**Phase:** 111
**Date:** 2026-12-21

## 1. 8x8 Cloud Storage Service (CSS) v3 API Findings
- **Why Analytics v2 has no recordings:** `src/services/telephony/eight-by-eight-provider.ts` currently calls `GET https://api.8x8.com/analytics/work/v2/pbxes/{pbxId}/calls/{callId}`, which returns CDR and call-journey metadata only.
- **OAuth 2.0 (Client Credentials):**
  - Endpoint: `POST https://api.8x8.com/oauth/v2/token`
  - Headers: `Authorization: Basic base64(EIGHT_BY_EIGHT_API_KEY:EIGHT_BY_EIGHT_API_SECRET)`, `Content-Type: application/x-www-form-urlencoded`
  - Body: `grant_type=client_credentials`
  - Note: Separate from the Work Analytics v1 password-grant token (`https://api.8x8.com/analytics/work/v1/oauth/token`). Both tokens must be cached independently in `eight-by-eight-provider.ts`.
- **Region & Objects Discovery:**
  - Base URL: `https://api.8x8.com/storage/{region}/v3/` (Australia is typically `ap`; can be confirmed via `GET /regions` and overridden with `EIGHT_BY_EIGHT_STORAGE_REGION`).
  - List/search objects: `GET /objects?filter=type==callrecording;sourceObjectType==work&sortField=createdTime&sortDirection=DESC`
  - Fetch audio content: `GET /objects/{objectId}/content` with `Authorization: Bearer <css_access_token>`.

## 2. Direct Browser Playback Constraint (`<audio src="...">`)
- Existing UI players (`src/components/debt-management/debt-action-workbench.tsx`, `src/components/debt-management/debt-action-drawer.tsx`, `src/components/calls-client.tsx`, `src/components/activity-log-section.tsx`) pass `call.recordingUrl` directly to `<audio src={...} />`, `<a href={...}>`, or `window.open(...)`.
- Native HTML `<audio>` elements **cannot** attach `Authorization: Bearer <firebaseIdToken>` headers.
- **Solution:** Use a streaming proxy route `/api/8x8/recordings/[objectId]/audio` that either:
  1. Verifies an HMAC-signed query token (or Firebase session/ID token) so `<audio src="/api/8x8/recordings/{objectId}/audio?token=...">` or authenticated fetch works cleanly without exposing 8x8 credentials, and
  2. Streams the audio bytes (`Content-Type`, `Content-Length`, `Accept-Ranges`) from `GET /storage/{region}/v3/objects/{objectId}/content`.

## 3. Existing AI Flows & Persistence Gaps
- **Transcription:** `src/ai/flows/analyze-checkin-flow.ts` already uses Genkit multimodal prompt syntax (`{{media url=audioDataUri}}`) to transcribe audio via Gemini. We can follow this pattern in a dedicated `transcribe8x8RecordingFlow` that outputs structured speaker-diarized utterances (`{ speaker, text, participant_type }[]`) and full text.
- **Transcript Persistence:** `logTranscriptActivityServer` in `src/services/firebase-server.ts` already supports both `'leads'` and `'companies'` collections and writes to `{collection}/{recordId}/transcripts`.
- **AI Analysis:** `src/ai/flows/analyze-transcript-flow.ts` (`analyzeTranscript`) already generates `{ summary, sentiment, actionItems, keyTopics }` (`TranscriptAnalysis`), **but** `updateTranscriptAnalysisServer(leadId, transcriptId, analysis)` in `src/services/firebase-server.ts` currently hardcodes `db.collection('leads')`. Extending it to accept `collectionType: 'leads' | 'companies' = 'leads'` unlocks AI analysis for both Leads and Companies.
- **UI Gap:** `src/components/transcript-viewer.tsx` currently gates its audio player on `transcript.recordingUrl?.startsWith('/api/telcode/') || transcript.telcodeRecordingId`. Updating this condition to render a standard `<audio controls>` player whenever `transcript.recordingUrl` is present makes 8x8 recordings playable directly in the Transcript Viewer as well.
