# Phase 10: Debt Management Telephony & Automated Call Notes — Research & Architecture

## 1. Executive Summary & Problem Statement

In the Debt Management workbench (`/admin/debt-management`), collectors manage delinquent accounts with overdue invoices. However, two significant workflow bottlenecks currently exist:

1. **Disconnected Telephony & Missing Call Activity / Transcripts**:
   - The phone number in `DebtActionDrawer` (`debt-action-drawer.tsx`) is rendered as a plain HTML `<a href="tel:...">` anchor link.
   - It bypasses ProspectPlus's native telephony integration (`initiateOutboundCall`), failing to trigger AirCall or Dialpad application protocols based on the user's provider preference.
   - It fails to create an `initiated` Call activity in Firestore (`companies/{companyId}/activity`).
   - Consequently, when the telephony provider (AirCall/Dialpad) completes the call and triggers webhook events, there is no initiated activity to correlate.
   - The call is not recorded in the global call audit logs (`/calls`, `/my-calls`, outbound dialer performance), call recordings are inaccessible from the debt drawer, and collectors have no ability to fetch or inspect call transcripts.

2. **Manual & Unstructured Call Note Capture**:
   - Collectors currently have to manually type plain unstructured notes into a text box, manually select outcome dropdowns, and manually calculate and pick callback and promise-to-pay dates.
   - There is no automated synthesis of the conversation.
   - When a call ends with a customer agreeing to pay an overdue amount (or disputing a fuel surcharge), the collector must manually remember and re-type the conversation details.

---

## 2. Telephony & Call Activity Architecture in ProspectPlus

### A. How Click-to-Call Operates Across the Application
In standard lead and customer views (`src/components/leads-client.tsx`, `src/lib/telephony.ts`):
1. **User Preference Resolution**:
   `resolveUserTelephonyProvider(userProfile)` checks `preferredTelephonyProvider` (`'aircall'` or `'dialpad'`).
2. **Native App Launch**:
   `initiateOutboundCall(phoneNumber, userProfile)` opens `aircall:<number>` or `dialpad:<number>` directly on the desktop client.
3. **Initiated Activity Registration**:
   `buildInitiatedCallActivity(phoneNumber, userProfile, { sourceLabel, contextLabel })` builds a standardized Firestore payload:
   ```typescript
   {
     type: 'Call',
     date: new Date().toISOString(),
     direction: 'outbound',
     notes: `Initiated call to ${phoneNumber} via ${providerLabel} app. (${contextLabel})`,
     author: user.displayName,
     email: user.email,
     telephonyProvider: provider,
     telephonyStatus: 'initiated',
     aircallStatus: provider === 'aircall' ? 'initiated' : undefined,
     phoneNumber: cleanDigits,
   }
   ```
4. **Firestore Subcollection Persistence**:
   Logged to `companies/{companyId}/activity` (or `leads/{leadId}/activity`) via `logActivity(companyId, payload, 'companies')`.

### B. Telephony Webhook Correlation
When the call terminates in AirCall (`src/app/api/aircall/webhook/[secret]/route.ts`) or Dialpad (`src/services/telephony/dialpad-sync.ts`):
1. The webhook extracts `callId`, `duration`, `recordingUrl`, `author`, `status`, and `timestamp`.
2. It queries `companies/{companyId}/activity` for recent activities where `type == 'Call'` and `telephonyStatus == 'initiated'`.
3. It correlates by author and temporal proximity (within 15 minutes).
4. Upon matching, it updates the existing activity document in-place with the completed `callId`, `duration`, `recordingUrl`, and `status`.
5. This makes the call visible across all call reporting tools (`/calls`, `/my-calls`, outbound dialer performance), which execute a `collectionGroup('activity')` query for `type == 'Call'`.

### C. Transcript Fetching Pipeline
- AirCall and Dialpad record calls and generate AI speech-to-text transcripts.
- `src/ai/flows/get-call-transcript-flow.ts` provides `getCallTranscriptByCallIdFlow`:
  - Calls telephony provider endpoints (`/v1/calls/{callId}/transcription`).
  - Formats utterances with speaker diarization (`internal` agent vs `external` customer).
  - Persists transcript to Firestore subcollection via `logTranscriptActivityServer(leadId, collectionType, transcriptData)`.
  - Note: Currently `getCallTranscriptByCallIdFlow` hardcoded `collectionType: 'leads'`. It must be made dynamic to support `collectionType: 'companies'` for debt accounts!

---

## 3. Automation Strategy: Moving Beyond Plain Notes

To satisfy the user requirement (*"think of a way this can be automated without using just plain notes"*), we design a 3-layer automated intelligence approach:

### Layer 1: Dedicated AI Debt Call Extraction Flow (`analyzeDebtCallTranscriptFlow`)
A specialized Genkit AI flow designed specifically for Australian logistics debt collection & credit control:
- **Input**: Call transcript utterances + customer overdue context (company name, total overdue balance, list of overdue invoice IDs).
- **Extracted Structured Fields**:
  1. **Classified Outcome**:
     - `Spoke - Payment Promised` (customer committed to pay)
     - `Spoke - Payment Disputed` (customer disputed fuel surcharge, rates, or missing invoice)
     - `Spoke - Customer Hardship` (customer cited cash flow delays)
     - `Left Voicemail` (call went to voicemail / message left)
     - `Sent Email / SMS` (customer requested statement/invoice copy via email)
     - `No Answer` (no connection / busy)
  2. **Payment Commitment Details**:
     - `promisedAmount`: Exact dollar amount promised (number), or full overdue balance.
     - `promiseToPayDate`: Standard ISO date (`YYYY-MM-DD`), intelligently parsed from phrases like "by this Friday", "next Tuesday", "end of next week".
     - `paymentMethod`: `EFT / Direct Deposit`, `Credit Card`, `Cheque`, or `Unspecified`.
  3. **Dispute / Objection Classification**:
     - `disputeCategory`: `Fuel Surcharge`, `Service/Rate Discrepancy`, `Missing Invoice Copy`, `POD / Proof of Delivery`, `Other`, or `None`.
     - `disputeDetails`: Specific points raised by customer.
     - `suggestedConcession`: E.g., *"Customer disputed fuel surcharge. Suggest 2% discount or admin fee waiver."*
  4. **Recommended Next Callback Date**:
     - Calculated based on conversation commitments (e.g. if customer requested a callback next Wednesday after payroll, sets `nextCallbackDate` to that date).
  5. **Rich Formatted Audit Note**:
     - Rather than an unstructured wall of text, formats a standardized, high-density credit log:
       ```markdown
       [CALL SUMMARY]
       Spoke with: Accounts Payable (John)
       Discussed: Overdue invoices totalling $2,450.00 (Invoices #INV-8821, #INV-8840)

       [COMMITMENT & OUTCOME]
       Outcome: Spoke - Payment Promised
       Promised Payment: $2,450.00 on 20/11/2026 via EFT Direct Deposit

       [KEY POINTS]
       • Customer verified receipt of invoice #INV-8821
       • Resent statement to accounts@customer.com.au during call

       [ACTION REQUIRED]
       • Callback on Monday 23/11/2026 to verify bank settlement
       ```

### Layer 2: One-Click "✨ Apply AI Call Summary" in Debt Action Drawer
- When a call finishes (or when a transcript is fetched), an interactive **AI Call Summary Card** appears in the `DebtActionDrawer`:
  - Displays detected outcome, promised amount, promise date, and summary note.
  - Features a prominent **"Review & Apply to Call Log"** button.
  - Clicking it instantly pre-populates:
    - `outcome` -> Select dropdown
    - `promiseToPayDate` -> Date picker
    - `promisedAmount` -> Number input
    - `nextCallbackDate` -> Date picker
    - `noteText` -> Rich formatted note
  - Collector can inspect, make micro-edits in seconds, and click **Save Call Note & Schedule**.

### Layer 3: Structured Quick Action Chips (For Non-Transcript or Quick Calls)
Even when full transcripts are unavailable (e.g., voicemail, busy line, or immediate callback):
- **1-Click Smart Action Buttons**:
  - `[📞 Left Urgent Voicemail]` -> Auto-fills outcome: 'Left Voicemail', sets callback date: `+2 business days`, generates structured voicemail note with invoice references.
  - `[💰 Full Payment Promised Today]` -> Auto-fills outcome: 'Spoke - Payment Promised', sets promise date: today's date, sets promised amount: `account.totalOverdueBalance`, sets callback date: `+2 business days`.
  - `[⚠️ Rate/Fuel Dispute]` -> Auto-fills outcome: 'Spoke - Payment Disputed', tags dispute, navigates/alerts to Rates & Concessions tab.
- **Contact Spoken To Role Pills**:
  - `Accounts Payable`, `Finance Manager`, `Managing Director`, `Receptionist`, `Owner`.

---

## 4. UI/UX Workflow & Component Design in `DebtActionDrawer`

### A. Click-to-Call Action Header
- In `DebtActionDrawer`:
  - Replace `<a href="tel:...">` with a robust `<Button>` calling `handleInitiateCall(account.phone)`.
  - Uses `userProfile` to resolve AirCall vs Dialpad.
  - Displays tooltip: *"Click to dial via AirCall / Dialpad and record call activity"*.
  - When dialed, displays active call indicator banner:
    *"📞 Call in progress to {phone}... Complete call in your phone app, then review transcript and notes."*

### B. Dedicated "Call History & Transcripts" Section / Sub-Tab
- Add an integrated call history list in the drawer:
  - Queries `companies/{account.id}/activity` for `type == 'Call'`.
  - Displays:
    - Direction (Outbound/Inbound) with provider badge (AirCall / Dialpad).
    - Call date, collector name, and duration (e.g. `3m 42s`).
    - Audio recording player (`<audio>` tag for `recordingUrl` if available).
    - **Fetch Transcript** button:
      - If transcript not yet fetched, fetches from telephony API and saves to `companies/{account.id}/transcripts`.
    - **View Transcript** button:
      - Opens `TranscriptViewer` with speaker separation.
    - **⚡ Generate Note from Transcript** button:
      - Triggers `analyzeDebtCallTranscriptFlow` and auto-populates the note form.

---

## 5. Visibility, Permissions & Privacy Boundaries

### Who Can See Notes From the Debt Collection Team?
Per business rules:
1. **Franchisees**:
   - **MUST be able to view debt collection notes for any company linked to their franchise territory** (`franchisee` / `franchisee_id` matches user's franchise).
   - Franchisees need visibility into customer credit status, payment promises made to the finance team, billing disputes, and collection follow-up dates so they are informed when servicing the customer on the ground.
   - **Access Mode**: Read-only. Franchisees can view the collection history, active payment promises, and notes, but cannot reassign debt workload, waive admin fees, or log debt outcomes.
2. **Superadmins & Admins**:
   - Have full view and administrative oversight across all companies and workbench tools.
3. **Finance & Finance Managers**:
   - Have full view, note logging, concession granting, and workload allocation access.
4. **Other Roles (Sales Reps, BDMs, Outbound Dialers, General Users)**:
   - Excluded from debt collection notes to protect financial privacy and customer negotiations.

### Where Debt Collection Notes Are Displayed:
1. **Dedicated Debt Workbench (`/admin/debt-management`)**:
   - The central operational workbench for Finance, Finance Managers, Admins, and Superadmins.
   - Provides bulk workload distribution, CSV export, collection queue, and the `DebtActionDrawer`.
2. **Customer / Company Profile (`src/components/lead-profile.tsx` & Franchisee Views)**:
   - When a **Franchisee** opens a linked customer's profile (or an Admin/Superadmin/Finance views it):
   - A dedicated **"Debt Collection & Payment Notes"** card/widget is displayed:
     - **Current Debt Status badge** (`Promise to Pay`, `Pending Call`, `Disputed`, `Hardship`, `Escalated to CS`).
     - **Active Payment Promises**: Promised amount & promise date.
     - **Overdue Invoices & Balance Summary**.
     - **Reverse-Chronological Timeline** of call notes logged by the debt collection team (author, date, outcome, notes, and commitments).
3. **Server API Guard (`src/app/api/debt-management/route.ts`)**:
   - When `GET /api/debt-management?notesForCompany={companyId}` is called:
     - If the user is Superadmin, Admin, Finance Manager, or Finance: ALLOW.
     - If the user is a Franchisee:
       - Validate that `companies/{companyId}` belongs to the caller's franchise (`canFranchiseeAccessLead(companyDoc, userProfile)`).
       - If linked: ALLOW (returns notes).
       - If not linked to this franchise: 403 Forbidden.
     - Any other role: 403 Forbidden.

---

## 6. Transcript Latency, Failures & Operational Workaround Architecture

### The Problem:
Speech-to-text transcript generation from telephony providers (AirCall and Dialpad) is asynchronous and subject to external constraints:
1. **Processing Latency**: AirCall and Dialpad AI transcription typically takes between 30 seconds and 3 minutes after call termination. A fast-moving collector hanging up the phone will not have an instant transcript.
2. **Short / Ineligible Calls**: Calls under 10–15 seconds (immediate voicemails, busy tones, disconnects, or IVR drop-offs) produce no transcript.
3. **External Provider Hiccups**: Telephony API downtime, rate limits, audio distortion, or network interruptions.

### The 4-Tier Fallback & Workaround Strategy:
A debt collector must **NEVER be blocked or delayed** waiting for a transcript. The system implements a robust, graceful fallback ladder:

```
[Call Terminates]
       │
       ├─► 1. Instant Smart Action Chips (Zero Wait)
       │      • [Voicemail] / [Promise Today] / [Disputed Rates]
       │      • Auto-populates 100% of fields instantly without waiting
       │
       ├─► 2. Quick Rough Notes -> "AI Polish" (No Transcript Needed)
       │      • Collector types: "spoke to john promised 1200 next tue eft"
       │      • AI extracts: Outcome, Date, Amount, formats structured note
       │
       ├─► 3. Real-Time Status & Audio Recording Fallback
       │      • Audio player available within 5-10s for instant playback
       │      • Status badge: "⏳ Transcribing (1-2 mins)... [Refresh]"
       │
       └─► 4. Asynchronous / Retroactive Webhook Enrichment
              • When transcript arrives later, it automatically attaches to the call
              • Available for supervisor audit or retroactive viewing anytime
```

#### Tier 1: Instant Smart Action Chips (Immediate Zero-Wait Path)
- If a collector had a straightforward interaction (e.g., left voicemail, promised full payment on Friday, or sent an invoice copy), they can click a single Smart Action Chip.
- This immediately populates the Outcome, calculates standard dates (`+2 days` or `Upcoming Friday`), and formats a professional audit note without requiring any transcript.

#### Tier 2: Quick Rough Bullet Points -> "⚡ Polish & Structure with AI" (Transcript-Independent)
- For custom calls where the transcript is pending or failed:
  - The collector writes 3-4 rough bullet points or fragments in the note box:
    *"spoke to accounts payable (karen). will pay $1,550 on thursday by eft. disputing $120 fuel surcharge."*
  - The collector clicks the **"⚡ Polish with AI"** button.
  - The Genkit AI parses these rough notes directly:
    - Sets Outcome to `Spoke - Payment Promised`
    - Sets Promise Date to Thursday's date
    - Sets Promised Amount to `1550`
    - Identifies Dispute: `Fuel Surcharge ($120)`
    - Formats the clean Markdown audit note!
  - **Result**: Even with 0% telephony transcript availability, the collector gets 100% automated formatting and field extraction.

#### Tier 3: Direct Audio Playback
- Call audio recordings from AirCall/Dialpad are available via `recordingUrl` within seconds (far faster than transcriptions).
- The collector can listen to snippets directly in the drawer to double-check account numbers or promised dates while the transcript processes.

#### Tier 4: Asynchronous Polling & "Transcript Pending" Badge
- If the collector wants to use the full transcript, a live badge indicates state:
  - `⏳ Audio recorded. Transcript processing... [Check Now]`
  - Clicking "Check Now" triggers a manual refresh from the telephony API.
  - When ready, the button switches to `✨ Transcript Ready — Apply AI Summary`.

---

## 7. Security & Multi-Role Compliance

1. **Permissions**:
   - Outbound call initiation and debt note logging respect `canDebt` (`canAccessDebtManagement`).
   - Call activities are assigned to the authenticated user's profile (`user.displayName`, `user.email`, `user.uid`).
2. **Design System & Visual Brand**:
   - MailPlus light sage green canvas (`#d0dfcd`) with crisp white card containers (`bg-white`).
   - Emerald styling for payments and promises (`#095c7b` / emerald-600).
   - Amber styling for follow-ups and voicemails.
   - Rose styling for disputes and cancellations.
   - Accessible buttons and keyboard navigation.


