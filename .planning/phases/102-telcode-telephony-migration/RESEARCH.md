# Phase 102 Research: Telcode Telephony Integration & AirCall Migration

**Researched:** 2026-12-11
**Scope:** Full-codebase survey of AirCall and telephony abstractions to prepare for introducing **Telcode** and decommissioning **AirCall**.

---

## 1. Current Telephony Architecture

The codebase already has a partial multi-provider abstraction introduced when **Dialpad** was added alongside **AirCall**:

### Core Types & Helpers
- **`src/lib/types.ts`**:
  - `TelephonyProviderType = 'aircall' | 'dialpad'` (line 2370)
  - `TelephonySettings` (lines 2372–2389): `activeProvider`, `aircall?: { enabled?, apiId?, apiToken?, webhookSecret? }`, `dialpad?: { enabled?, apiKey?, webhookSecret?, webhookId?, officeId? }`, `updatedAt?`, `updatedBy?`
  - `UserProfile` (lines 693–697): `aircallPhoneNumber?`, `aircallUserId?`, `dialpadPhoneNumber?`, `dialpadUserId?`, `preferredTelephonyProvider?: 'default' | 'aircall' | 'dialpad'`
  - `Activity` (lines 107–146): `type: 'Call'`, `callId?`, `aircallStatus?`, `telephonyProvider?`, `telephonyStatus?`, `direction?`, `phoneNumber?`, `recordingUrl?`, `recordingAssetUrl?`, `recording?`, `disposition?`, `durationSeconds?`, `durationLabel?`
- **`src/lib/telephony.ts`** (unit-tested in `src/lib/telephony.test.ts`):
  - `resolveUserTelephonyProvider(user, globalDefault = 'aircall')`
  - `getDialerUri(phoneNumber, providerOrUser, globalDefault = 'aircall')` — currently returns `dialpad:{digits}` or `aircall:{digits}`
  - `getMobileDialerUri(phoneNumber, providerOrUser, globalDefault = 'aircall')` — currently returns `dialpad:{digits}` or `aircall://{digits}`
  - `getRepresentativePhoneNumber(user, globalDefault = 'aircall')`
  - `initiateOutboundCall(phoneNumber, providerOrUser, globalDefault = 'aircall')`
  - `buildInitiatedCallActivity(phoneNumber, user, options)` — sets `telephonyProvider`, `telephonyStatus: 'initiated'`, and conditionally sets `aircallStatus: 'initiated'`
  - `canManageCallLink(userProfile, call, options)`
- **`src/services/telephony-server.ts`**:
  - Reads/writes Firestore `system_settings/telephony` with a 30s in-memory cache; defaults `activeProvider` to `'aircall'`
  - `getTelephonySettingsServer(forceFresh?)`
  - `updateTelephonySettingsServer(updates, updatedBy)`
  - `testProviderConnectionServer(provider, customApiKey?)`
- **`src/services/telephony/`**:
  - `dialpad-provider.ts` — REST API client for Dialpad v2
  - `dialpad-sync.ts` — Call correlation (`leads`, `companies`, `franchisees` `activity` subcollections, or `unassigned_calls`)

---

## 2. Inbound Webhooks, Sync & Call Reassignment

| File | Current Behaviour | Migration Impact |
|---|---|---|
| `src/app/api/aircall/webhook/[secret]/route.ts` | Validates `WEBHOOK_SECRET`; handles `call.ended`, `call.comm_assets_generated`, `call.hungup`, `transcription.created`; writes `activity` or `unassigned_calls`; sets `recordingAssetUrl` to `https://assets.aircall.io/calls/{callId}/recording/info` | Keep temporarily during transition or disable on cutover; mirror pattern for `/api/telcode/webhook/[secret]` |
| `src/app/api/aircall/webhook/route.ts` | Deprecated `410` endpoint | Can be removed after AirCall cutover |
| `src/app/api/dialpad/webhook/[secret]/route.ts` | Validates `WEBHOOK_SECRET`; calls `syncDialpadCallRecord` | Reference pattern for `telcode-sync.ts` |
| `src/app/api/dialpad/sync-call/route.ts` | Manual call sync for a lead/company | Reference pattern for `/api/telcode/sync-call` |
| `src/app/api/admin/telephony/settings/route.ts` | `GET`/`POST` for `system_settings/telephony`; hardcodes `['aircall', 'dialpad']` validation | Extend to accept `'telcode'` and mask `telcode` credentials |
| `src/app/api/admin/telephony/test-connection/route.ts` | Calls `testProviderConnectionServer` | Extend for `'telcode'` |
| `src/app/api/calls/reassign/route.ts` | Unlink/reassign `activity` <-> `unassigned_calls`; writes `aircallStatus` fallback | Preserve `telephonyStatus` + legacy `aircallStatus` compatibility |

---

## 3. Outbound Click-to-Call & UI Touchpoints

25+ client components call `initiateOutboundCall`, `buildInitiatedCallActivity`, `resolveUserTelephonyProvider`, and `MobileCallQrButton` (`src/components/telephony/mobile-call-qr-button.tsx`).

**Hardcoded AirCall leaks in UI components to clean up:**
- `src/components/company-profile.tsx` (line ~2475): manually sets `aircallStatus`
- `src/components/lead-profile.tsx` (lines ~1222, ~6105): checks `isDialpad ? 'dialpad' : 'aircall'` and sets `aircallStatus`
- `src/components/leads-client.tsx` (line ~1952): sets `aircallStatus`
- `src/ai/flows/initiate-call-flow.ts`: deprecated stub (no-op)

---

## 4. Transcripts & Daily Call Audit

- `src/ai/flows/get-call-transcript-flow.ts`: `getCallTranscriptByCallId` branches on `provider === 'dialpad'`, else calls `api.aircall.io/v1/calls/{callId}/transcription`. Needs `'telcode'` branch.
- `src/ai/flows/get-user-call-transcripts-flow.ts`: `getUserCallTranscripts` queries `api.aircall.io/v1/calls?user_id={aircallUserId}`. Needs Telcode equivalent (or provider-aware dispatch).
- `src/lib/daily-call-audit/transcript-fetcher.ts`: `fetchTranscriptFromAircall(callId)` hits AirCall API; `fetchAndAggregateDayCalls` queries `collectionGroup('activity')`, `unassigned_calls`, `collectionGroup('transcripts')`.
- `src/lib/daily-call-audit/types.ts`: `DailyAuditCallRecord.aircallStatus?`.
- `src/app/transcripts/page.tsx`: `handleSyncTranscripts` checks `userProfile?.aircallUserId`; recording button hardcodes `https://assets.aircall.io/calls/${transcript.callId}/recording/info` instead of preferring `transcript.recordingUrl` / `recordingAssetUrl`.
- `src/components/transcript-viewer.tsx`: maps `user.aircallUserId` -> `displayName` for speaker attribution. Should also map `telcodeUserId` and `dialpadUserId`.

---

## 5. Reporting, Search & Account Lookup

- `src/services/aircall-reporting-server.ts`: Direct AirCall API client (`api.aircall.io/v1/numbers`, `/v1/calls`) used by:
  - `src/app/api/reports/aircall-missed-calls/route.ts`
  - `src/app/api/reports/aircall-missed-calls/resolve/route.ts`
  - `src/app/api/admin/scans/send-test-calls-report/route.ts`
  - `src/services/unified-calls-reporting-server.ts`
- `src/services/unified-calls-reporting-server.ts`: Defines `CallProvider = 'aircall' | 'dialpad'` and `UnifiedCallsReportResponse.providerStatus`. Needs `'telcode'` support and graceful handling when AirCall is disabled/stopped.
- `src/app/api/reports/unified-calls/route.ts`: Accepts `provider: 'all' | 'aircall' | 'dialpad'`.
- `src/components/reports/unified-calls-client.tsx` & `src/components/reports/missed-calls-client.tsx`: UI filter options, badges, CSV filenames (`aircall-inbound-calls-report-...`).
- `src/app/my-inbound-calls/page.tsx`: Checks `hasLinkedAircall` (`aircallPhoneNumber`, `dialpadPhoneNumber`, `aircallUserId`, `dialpadUserId`).
- `src/app/unassigned-calls/page.tsx`: Writes `aircallStatus: "done"` on link.
- `src/app/api/account-lookup/route.ts` & `src/app/account-lookup/page.tsx` & `src/app/api/search/route.ts`: Support `aircall` search type and live AirCall API fallback.

---

## 6. Admin Settings & User Management

- `src/app/admin/settings/telephony/page.tsx`: SuperAdmin UI for global `activeProvider`, per-user routing counts, webhook URLs, connection tests, and Dialpad webhook provisioning.
- `src/components/admin/create-user-dialog.tsx`: `preferredTelephonyProvider` Zod enum `['default', 'aircall', 'dialpad']`, plus `aircallPhoneNumber`, `aircallUserId`, `dialpadPhoneNumber`, `dialpadUserId`.
- `src/components/admin/user-management-table.tsx`: Bulk provider switcher, inline edit, CSV export for telephony fields.
- `src/hooks/use-auth.tsx`: Hydrates telephony fields onto `userProfile`.

---

## 7. Open Telcode Specifications Required Before Cutover

The system can be prepared immediately (Wave 1), while the live Telcode adapter (Wave 2) requires the following Telcode details:
1. **API Base URL & Auth:** e.g. `TELCODE_API_KEY` / `TELCODE_API_SECRET` / Bearer or Basic auth header format, plus ping/health endpoint.
2. **Outbound Click-to-Call Mechanism:** Desktop & mobile URI scheme (e.g. `telcode:{number}`, `tel:{number}`, or REST API click-to-dial endpoint).
3. **Webhook Events & Verification:** Event names (call started/answered/ended/missed/recording/transcript), payload JSON schema, and signature/secret verification method.
4. **Recording & Transcript Retrieval:** REST endpoints or webhook fields for call recordings and transcriptions.
5. **User & Number Mapping:** How Telcode identifies agents (`telcodeUserId` / email / extension) and business phone numbers (`telcodePhoneNumber`).
