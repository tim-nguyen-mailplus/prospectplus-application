---
phase: 102-telcode-telephony-migration
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/lib/types.ts
  - src/lib/telephony.ts
  - src/lib/telephony.test.ts
  - src/services/telephony-server.ts
  - src/services/telephony/telcode-provider.ts
  - src/services/telephony/telcode-sync.ts
  - src/app/api/telcode/webhook/[secret]/route.ts
  - src/app/api/telcode/sync-call/route.ts
  - src/app/api/admin/telephony/settings/route.ts
  - src/app/api/admin/telephony/test-connection/route.ts
  - src/app/admin/settings/telephony/page.tsx
  - src/components/admin/create-user-dialog.tsx
  - src/components/admin/user-management-table.tsx
  - src/hooks/use-auth.tsx
  - src/components/telephony/mobile-call-qr-button.tsx
  - src/components/company-profile.tsx
  - src/components/lead-profile.tsx
  - src/components/leads-client.tsx
  - src/ai/flows/get-call-transcript-flow.ts
  - src/ai/flows/get-user-call-transcripts-flow.ts
  - src/lib/daily-call-audit/transcript-fetcher.ts
  - src/app/transcripts/page.tsx
  - src/components/transcript-viewer.tsx
  - src/services/unified-calls-reporting-server.ts
  - src/app/api/reports/unified-calls/route.ts
  - src/components/reports/unified-calls-client.tsx
  - src/components/reports/missed-calls-client.tsx
  - src/app/my-inbound-calls/page.tsx
  - src/app/unassigned-calls/page.tsx
  - src/app/account-lookup/page.tsx
  - src/app/api/account-lookup/route.ts
  - src/app/api/search/route.ts
  - src/app/api/admin/scans/send-test-calls-report/route.ts
autonomous: false
requirements:
  - TEL-PREP-01
  - TEL-ADAPTER-01
  - TEL-WEBHOOK-01
  - TEL-UI-01
  - TEL-TRANSCRIPT-01
  - TEL-REPORT-01
  - TEL-CUTOVER-01
must_haves:
  truths:
    - "TelephonyProviderType supports 'aircall' | 'dialpad' | 'telcode' across types, client helpers, server settings, admin UI, and user management"
    - "Hardcoded 'aircall' fallbacks and direct aircallStatus writes in UI components (lead-profile, company-profile, leads-client, transcripts, unassigned-calls) are replaced with provider-agnostic telephony helpers"
    - "Telcode provider client, call sync service, webhook endpoint (/api/telcode/webhook/[secret]), and manual sync endpoint (/api/telcode/sync-call) exist behind a clean adapter boundary"
    - "Transcripts, Daily Call Audit, Unified Calls Reporting, Account Lookup, and Search support 'telcode' and gracefully handle AirCall being disabled without breaking historical AirCall records"
    - "Global cutover to Telcode can be executed via Admin Telephony Settings (activeProvider = 'telcode', aircall.enabled = false) with zero AirCall API calls when disabled"
  artifacts:
    - path: "src/lib/types.ts"
      provides: "TelephonyProviderType including 'telcode', TelephonySettings.telcode, and UserProfile.telcodePhoneNumber / telcodeUserId"
    - path: "src/lib/telephony.ts"
      provides: "Provider-aware getDialerUri, getMobileDialerUri, getRepresentativePhoneNumber, and buildInitiatedCallActivity supporting 'telcode'"
    - path: "src/services/telephony/telcode-provider.ts"
      provides: "Telcode REST API client (auth headers, connection test, call fetch, transcript fetch, calls-in-range)"
    - path: "src/services/telephony/telcode-sync.ts"
      provides: "Telcode call correlation to leads/companies/franchisees activity subcollections and unassigned_calls"
    - path: "src/app/api/telcode/webhook/[secret]/route.ts"
      provides: "Authenticated Telcode webhook receiver for call lifecycle and transcription events"
    - path: "src/services/unified-calls-reporting-server.ts"
      provides: "Unified calls report including Telcode provider status and skipping AirCall when disabled"
---

<objective>
Prepare the ProspectPlus CRM for introducing **Telcode** as the primary telephony system and migrating all calling, webhook ingestion, transcripts, daily call audit, and call reporting off **AirCall** to **Telcode** (while preserving read-only access to historical AirCall records).

Purpose: AirCall is currently wired into ~85 files across click-to-call, webhooks, transcripts, daily call audit, unified reporting, admin settings, and user profiles. This phase establishes a clean provider-agnostic boundary, implements the Telcode adapter + webhook + UI + reporting integration, and executes a safe cutover so AirCall can be disabled and retired.
Output: Updated telephony types/helpers, Telcode provider & sync services, Telcode webhook & sync API routes, updated Admin/User/Transcript/Reporting UIs, and AirCall decommissioning controls.
</objective>

<context>
@.planning/phases/102-telcode-telephony-migration/RESEARCH.md
@src/lib/types.ts
@src/lib/telephony.ts
@src/lib/telephony.test.ts
@src/services/telephony-server.ts
@src/services/telephony/dialpad-provider.ts
@src/services/telephony/dialpad-sync.ts
@src/app/api/dialpad/webhook/[secret]/route.ts
@src/app/api/aircall/webhook/[secret]/route.ts
@src/app/api/admin/telephony/settings/route.ts
@src/app/admin/settings/telephony/page.tsx
@src/services/unified-calls-reporting-server.ts
@src/ai/flows/get-call-transcript-flow.ts
@src/lib/daily-call-audit/transcript-fetcher.ts
</context>

<tasks>

<!-- ======================================================================= -->
<!-- WAVE 1: Provider-Agnostic Foundation & Telcode Scaffolding (No blockers) -->
<!-- ======================================================================= -->

<task type="auto">
  <name>Task 1 (Wave 1): Extend Telephony Types, Helpers, and Unit Tests for Telcode</name>
  <files>
    src/lib/types.ts
    src/lib/telephony.ts
    src/lib/telephony.test.ts
  </files>
  <action>
    1. In `src/lib/types.ts`:
       - Update `TelephonyProviderType` to `'aircall' | 'dialpad' | 'telcode'`.
       - Extend `TelephonySettings` with `telcode?: { enabled?: boolean; apiKey?: string; apiSecret?: string; baseUrl?: string; webhookSecret?: string; webhookId?: string; dialerScheme?: string; }`.
       - Extend `UserProfile` with `telcodePhoneNumber?: string`, `telcodeUserId?: string`, and update `preferredTelephonyProvider?: 'default' | 'aircall' | 'dialpad' | 'telcode'`.
       - Update `Activity.telephonyProvider` comment/type to `'aircall' | 'dialpad' | 'telcode' | string`.
    2. In `src/lib/telephony.ts`:
       - Update `getDialerUri` and `getMobileDialerUri` to support `'telcode'` (defaulting to configurable `telcode:{digits}` / `tel:{digits}` or passed scheme).
       - Update `getRepresentativePhoneNumber` to prioritize `user.telcodePhoneNumber` when effective provider is `'telcode'`, with clean fallback chain (`telcodePhoneNumber` -> `dialpadPhoneNumber` -> `aircallPhoneNumber` -> `mobileNumber` -> `phoneNumber`).
       - Update `buildInitiatedCallActivity` to set `providerLabel` for `'telcode'` (`'Telcode'`), always populate `telephonyProvider` and `telephonyStatus: 'initiated'`, and only set `aircallStatus: 'initiated'` when `provider === 'aircall'`.
    3. In `src/lib/telephony.test.ts`:
       - Add unit test assertions for `'telcode'` in `getDialerUri`, `getMobileDialerUri`, `getRepresentativePhoneNumber`, and `buildInitiatedCallActivity`.
  </action>
  <verify>
    Run `npx tsx src/lib/telephony.test.ts` and `npm run typecheck` to confirm all assertions pass and no type errors are introduced.
  </verify>
  <done>
    `TelephonyProviderType` and all core helpers in `src/lib/telephony.ts` natively support `'telcode'` and pass unit tests.
  </done>
</task>

<task type="auto">
  <name>Task 2 (Wave 1): Decouple Hardcoded AirCall Assumptions in Client Components</name>
  <files>
    src/components/telephony/mobile-call-qr-button.tsx
    src/components/company-profile.tsx
    src/components/lead-profile.tsx
    src/components/leads-client.tsx
    src/app/unassigned-calls/page.tsx
    src/app/my-inbound-calls/page.tsx
  </files>
  <action>
    1. In `src/components/company-profile.tsx`, `src/components/lead-profile.tsx`, and `src/components/leads-client.tsx`:
       - Replace manual `isDialpad ? 'dialpad' : 'aircall'` checks and direct `aircallStatus` writes with `resolveUserTelephonyProvider(userProfile, globalDefault)` and `buildInitiatedCallActivity(...)`.
    2. In `src/components/telephony/mobile-call-qr-button.tsx`:
       - Ensure labels/tooltips dynamically display the resolved provider name (`Telcode`, `Dialpad`, or `AirCall`) instead of hardcoding AirCall copy.
    3. In `src/app/unassigned-calls/page.tsx`:
       - When linking an unassigned call into `activity`, set `telephonyStatus: 'done'` alongside preserving `aircallStatus` only if `telephonyProvider === 'aircall'` (or legacy compatibility).
    4. In `src/app/my-inbound-calls/page.tsx`:
       - Update `hasLinkedAircall` (rename to `hasLinkedTelephony`) to also check `telcodePhoneNumber` and `telcodeUserId`.
  </action>
  <verify>
    Run `npm run typecheck` and inspect `git diff` on those 6 files to confirm zero hardcoded `'aircall'` fallbacks remain in click-to-call paths.
  </verify>
  <done>
    All client click-to-call and call-linking UI components route dynamically based on the active/user telephony provider.
  </done>
</task>

<task type="auto">
  <name>Task 3 (Wave 1): Server Settings, Admin Telephony API, Admin UI, and User Management</name>
  <files>
    src/services/telephony-server.ts
    src/app/api/admin/telephony/settings/route.ts
    src/app/api/admin/telephony/test-connection/route.ts
    src/app/admin/settings/telephony/page.tsx
    src/components/admin/create-user-dialog.tsx
    src/components/admin/user-management-table.tsx
    src/hooks/use-auth.tsx
  </files>
  <action>
    1. In `src/services/telephony-server.ts`:
       - Hydrate `telcode` settings from Firestore `system_settings/telephony` with env fallbacks (`TELCODE_API_KEY`, `TELCODE_API_SECRET`, `TELCODE_API_BASE_URL`, `TELCODE_WEBHOOK_SECRET` / `WEBHOOK_SECRET`).
       - Add `'telcode'` branch in `testProviderConnectionServer`.
       - Respect `aircall.enabled === false` so AirCall connection tests and API calls are skipped cleanly when AirCall is stopped.
    2. In `src/app/api/admin/telephony/settings/route.ts`:
       - Mask `telcode.apiKey` / `telcode.apiSecret` in `GET`.
       - Allow `activeProvider` in `['aircall', 'dialpad', 'telcode']` and persist `telcode` settings in `POST`.
    3. In `src/app/api/admin/telephony/test-connection/route.ts`:
       - Allow `provider === 'telcode'`.
    4. In `src/app/admin/settings/telephony/page.tsx`:
       - Add Telcode card/section alongside Dialpad and AirCall: global active provider selector (`Telcode`, `Dialpad`, `AirCall (Legacy)`), Telcode API config & connection test button, webhook URL (`/api/telcode/webhook/{secret}`), and per-user Telcode routing count.
    5. In `src/hooks/use-auth.tsx`, `src/components/admin/create-user-dialog.tsx`, and `src/components/admin/user-management-table.tsx`:
       - Hydrate, edit, CSV-export, and bulk-assign `telcodePhoneNumber`, `telcodeUserId`, and `preferredTelephonyProvider` (`'default' | 'telcode' | 'dialpad' | 'aircall'`).
  </action>
  <verify>
    Run `npm run typecheck` and `npm run lint` (targeted on modified files).
  </verify>
  <done>
    SuperAdmins can configure Telcode credentials, view Telcode webhook URLs, test connection, and assign Telcode user IDs/numbers to reps.
  </done>
</task>

<!-- ======================================================================= -->
<!-- CHECKPOINT: Confirm Telcode API & Webhook Specification before Wave 2   -->
<!-- ======================================================================= -->

<task type="checkpoint:decision" gate="blocking">
  <name>Checkpoint: Confirm Telcode API, Dialer URI, and Webhook Schema</name>
  <decision>
    Provide Telcode's integration contract before implementing the live Wave 2 adapter (`telcode-provider.ts`, `telcode-sync.ts`, and `/api/telcode/webhook/[secret]`):
    1. REST API base URL, authentication scheme (Bearer / Basic / X-API-Key), and env var names (`TELCODE_API_KEY`, etc.).
    2. Outbound click-to-call format (desktop/mobile URI scheme such as `telcode:` or `tel:`, or server-side click-to-dial API).
    3. Webhook event names, JSON payload structure (call ID, direction, caller/callee numbers, agent ID/email, duration, status, recording URL, transcript), and signature/secret header.
    4. Whether Dialpad should remain active as a fallback or if Telcode is the sole target alongside AirCall retirement.
  </decision>
  <what-built>Wave 1 provider-agnostic foundation, types, helpers, admin settings, and user management are ready for Telcode.</what-built>
</task>

<!-- ======================================================================= -->
<!-- WAVE 2: Telcode Provider Adapter, Webhooks, Transcripts & Reporting     -->
<!-- ======================================================================= -->

<task type="auto">
  <name>Task 4 (Wave 2): Implement Telcode Provider Client, Call Sync, and Webhook Endpoints</name>
  <files>
    src/services/telephony/telcode-provider.ts
    src/services/telephony/telcode-sync.ts
    src/app/api/telcode/webhook/[secret]/route.ts
    src/app/api/telcode/sync-call/route.ts
  </files>
  <action>
    1. Create `src/services/telephony/telcode-provider.ts` (mirroring `dialpad-provider.ts`):
       - `getTelcodeApiKey`, `getTelcodeAuthHeaders`, `testTelcodeConnection`
       - `fetchTelcodeCall(callId)`, `fetchTelcodeCallsInRange(startMs, endMs)`, `fetchTelcodeTranscript(callId)`, `fetchTelcodeUsers()`, `fetchTelcodeNumbers()`.
    2. Create `src/services/telephony/telcode-sync.ts` (mirroring `dialpad-sync.ts`):
       - `syncTelcodeCallRecord(payload)`: normalizes phone numbers, matches `leads`/`companies`/`franchisees` or initiated `Call` activity, writes `activity` doc with `telephonyProvider: 'telcode'`, `telephonyStatus`, `recordingUrl`, `durationSeconds`, or writes to `unassigned_calls/{callId}`.
       - `syncRecentTelcodeCallForLead(...)` for manual sync.
    3. Create `src/app/api/telcode/webhook/[secret]/route.ts`:
       - Validate `secret` against `telcode.webhookSecret || process.env.WEBHOOK_SECRET`.
       - Dispatch call lifecycle events to `syncTelcodeCallRecord` and transcript events to `getCallTranscriptByCallId(..., 'telcode')`.
    4. Create `src/app/api/telcode/sync-call/route.ts`:
       - Authenticated `POST` route for manual Telcode call/recording/transcript sync from lead/company profiles.
  </action>
  <verify>
    Add unit tests for Telcode payload normalization and verify `npm run typecheck` passes.
  </verify>
  <done>
    Telcode inbound webhooks, manual call sync, and REST API client are implemented and type-safe.
  </done>
</task>

<task type="auto">
  <name>Task 5 (Wave 2): Integrate Telcode into Transcripts, Daily Call Audit, Reporting, and Lookup</name>
  <files>
    src/ai/flows/get-call-transcript-flow.ts
    src/ai/flows/get-user-call-transcripts-flow.ts
    src/lib/daily-call-audit/transcript-fetcher.ts
    src/app/transcripts/page.tsx
    src/components/transcript-viewer.tsx
    src/services/unified-calls-reporting-server.ts
    src/app/api/reports/unified-calls/route.ts
    src/components/reports/unified-calls-client.tsx
    src/components/reports/missed-calls-client.tsx
    src/app/account-lookup/page.tsx
    src/app/api/account-lookup/route.ts
    src/app/api/search/route.ts
    src/app/api/admin/scans/send-test-calls-report/route.ts
  </files>
  <action>
    1. **Transcripts & Audit**:
       - Update `src/ai/flows/get-call-transcript-flow.ts` and `src/ai/flows/get-user-call-transcripts-flow.ts` to support `'telcode'` via `telcode-provider.ts` and skip AirCall API calls when AirCall is disabled.
       - Update `src/lib/daily-call-audit/transcript-fetcher.ts` to dispatch by `telephonyProvider` (`'telcode'` | `'dialpad'` | `'aircall'`).
       - Update `src/app/transcripts/page.tsx` to check `telcodeUserId || dialpadUserId || aircallUserId`, and prefer `transcript.recordingUrl` / `recordingAssetUrl` before falling back to legacy AirCall asset URLs only when `provider === 'aircall'`.
       - Update `src/components/transcript-viewer.tsx` to map `user.telcodeUserId`, `user.dialpadUserId`, and `user.aircallUserId` for speaker attribution.
    2. **Unified Reporting & Missed Calls**:
       - Update `src/services/unified-calls-reporting-server.ts` (`CallProvider = 'aircall' | 'dialpad' | 'telcode'`) to fetch Telcode calls via `fetchTelcodeCallsInRange`, include `providerStatus.telcode`, and skip AirCall API calls when `settings.aircall?.enabled === false`.
       - Update `src/app/api/reports/unified-calls/route.ts`, `src/components/reports/unified-calls-client.tsx`, and `src/components/reports/missed-calls-client.tsx` to add Telcode filter/badge/CSV naming (`inbound-calls-report-...`).
       - Update `src/app/api/admin/scans/send-test-calls-report/route.ts` to source from `unified-calls-reporting-server.ts` rather than `aircall-reporting-server.ts` directly.
    3. **Lookup & Search**:
       - Update `src/app/api/account-lookup/route.ts`, `src/app/account-lookup/page.tsx`, and `src/app/api/search/route.ts` to support `call` / `telcode` search without requiring live AirCall API access.
  </action>
  <verify>
    Run `npm run typecheck` and `npm run build` (or targeted route/UI checks) to ensure all reporting and transcript flows compile cleanly.
  </verify>
  <done>
    Transcripts, Daily Call Audit, Unified Calls Reporting, Missed Calls, and Account Lookup all work with Telcode and tolerate AirCall being disabled.
  </done>
</task>

<!-- ======================================================================= -->
<!-- WAVE 3: AirCall Cutover & Decommissioning                               -->
<!-- ======================================================================= -->

<task type="auto">
  <name>Task 6 (Wave 3): Execute AirCall-to-Telcode Cutover & Preserve Historical Data</name>
  <files>
    src/lib/telephony.ts
    src/lib/telephony.test.ts
    src/services/telephony-server.ts
    src/app/api/aircall/webhook/[secret]/route.ts
    src/app/api/aircall/webhook/route.ts
  </files>
  <action>
    1. Change default `globalDefault` in `src/lib/telephony.ts` and initial fallback `activeProvider` in `src/services/telephony-server.ts` from `'aircall'` to `'telcode'` (and set `aircall.enabled` default to `false`).
    2. Update `src/lib/telephony.test.ts` to verify `'telcode'` is the default provider when no user/global override is set, while explicit `'aircall'` / `'dialpad'` overrides remain deterministic.
    3. Gate `src/app/api/aircall/webhook/[secret]/route.ts` on `settings.aircall?.enabled`: when AirCall is disabled, return `200 { ignored: true, reason: 'AirCall disabled' }` (or `410`) so no new AirCall webhooks mutate Firestore after cutover.
    4. Keep read-only rendering of historical `aircall` `activity`, `transcripts`, and `missed_call_resolutions` documents intact in UI timelines and viewers.
    5. Document AirCall env var removal (`AIRCALL_API_ID`, `AIRCALL_API_TOKEN`) and user `preferredTelephonyProvider` migration checklist in a `CUTOVER.md` note inside `.planning/phases/102-telcode-telephony-migration/`.
  </action>
  <verify>
    Run `npx tsx src/lib/telephony.test.ts` and `npm run typecheck` after the final edit.
  </verify>
  <done>
    Telcode is the system default, AirCall live ingestion and API calls are cleanly stopped, and historical AirCall records remain viewable.
  </done>
</task>

</tasks>

<verification>
1. `npx tsx src/lib/telephony.test.ts` passes all Telcode, Dialpad, and AirCall URI/activity tests.
2. `npm run typecheck` passes with 0 errors.
3. No live `api.aircall.io` requests are made when `system_settings/telephony.aircall.enabled === false`.
4. Historical Firestore `activity`, `transcripts`, and `missed_call_resolutions` records with `telephonyProvider: 'aircall'` or `aircallStatus` continue to render in Lead/Company timelines and Transcript Viewer.
</verification>
