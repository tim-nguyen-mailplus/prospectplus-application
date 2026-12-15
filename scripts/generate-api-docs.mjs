import fs from 'node:fs';
import path from 'node:path';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const OUTPUT_PATH = path.resolve(
  process.cwd(),
  'docs/ProspectPlus_External_API_Inventory.docx'
);

const BRAND_TEAL = '095C7B';
const BRAND_DARK = '1A3D33';
const BRAND_SAGE = 'D0DFCD';
const LIGHT_BG = 'F4F7F8';
const BORDER_GRAY = 'CBD5E1';
const TEXT_DARK = '1E293B';
const TEXT_MUTED = '475569';

const cellBorders = {
  top: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GRAY },
  bottom: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GRAY },
  left: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GRAY },
  right: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GRAY },
};

function makeTextRuns(text, { bold = false, color = TEXT_DARK, size = 20, font = 'Calibri' } = {}) {
  const lines = String(text || '').split('\n');
  const runs = [];
  lines.forEach((line, idx) => {
    if (idx > 0) runs.push(new TextRun({ break: 1 }));
    runs.push(new TextRun({ text: line, bold, color, size, font }));
  });
  return runs;
}

function makeParagraph(text, opts = {}) {
  return new Paragraph({
    spacing: { before: opts.before ?? 60, after: opts.after ?? 80 },
    alignment: opts.alignment ?? AlignmentType.LEFT,
    children: makeTextRuns(text, opts),
  });
}

function makeSectionHeading(title) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 120 },
    children: [
      new TextRun({
        text: title,
        bold: true,
        size: 30,
        color: BRAND_TEAL,
        font: 'Calibri',
      }),
    ],
  });
}

function makeSubHeading(title) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 200, after: 80 },
    children: [
      new TextRun({
        text: title,
        bold: true,
        size: 24,
        color: BRAND_DARK,
        font: 'Calibri',
      }),
    ],
  });
}

function makeApiCardTable(api) {
  const rows = [
    ['Endpoint & Method', `${api.method}  ${api.endpoint}`],
    ['Authentication', api.auth],
    ['Parameters Passed', api.params],
    ['Returned Response', api.returns],
    ['Why, When & How', api.whyWhenHow],
    ['Source Locations', api.sources],
  ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            columnSpan: 2,
            borders: cellBorders,
            shading: { type: ShadingType.CLEAR, fill: BRAND_TEAL },
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: api.name,
                    bold: true,
                    color: 'FFFFFF',
                    size: 22,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      ...rows.map(([label, value], index) => {
        const fill = index % 2 === 0 ? 'FFFFFF' : LIGHT_BG;
        return new TableRow({
          children: [
            new TableCell({
              width: { size: 24, type: WidthType.PERCENTAGE },
              borders: cellBorders,
              shading: { type: ShadingType.CLEAR, fill: 'EEF4F6' },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: makeTextRuns(label, { bold: true, color: BRAND_DARK, size: 19 }),
                }),
              ],
            }),
            new TableCell({
              width: { size: 76, type: WidthType.PERCENTAGE },
              borders: cellBorders,
              shading: { type: ShadingType.CLEAR, fill },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: makeTextRuns(value, { color: TEXT_DARK, size: 19 }),
                }),
              ],
            }),
          ],
        });
      }),
    ],
  });
}

function makeSummaryTable(categories) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: ['Category', 'Provider / Host', 'API Count', 'Primary Purpose'].map(
          (header) =>
            new TableCell({
              borders: cellBorders,
              shading: { type: ShadingType.CLEAR, fill: BRAND_DARK },
              margins: { top: 90, bottom: 90, left: 110, right: 110 },
              children: [
                new Paragraph({
                  children: makeTextRuns(header, { bold: true, color: 'FFFFFF', size: 19 }),
                }),
              ],
            })
        ),
      }),
      ...categories.map((cat, idx) => {
        const fill = idx % 2 === 0 ? 'FFFFFF' : LIGHT_BG;
        return new TableRow({
          children: [cat.title, cat.host, String(cat.apis.length), cat.summary].map(
            (val, cIdx) =>
              new TableCell({
                borders: cellBorders,
                shading: { type: ShadingType.CLEAR, fill },
                margins: { top: 75, bottom: 75, left: 110, right: 110 },
                children: [
                  new Paragraph({
                    children: makeTextRuns(val, {
                      bold: cIdx === 0,
                      color: TEXT_DARK,
                      size: 18,
                    }),
                  }),
                ],
              })
          ),
        });
      }),
    ],
  });
}

const API_CATEGORIES = [
  {
    title: '1. NetSuite ERP & CRM RESTlets',
    host: '1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl',
    summary: 'Core ERP/CRM sync: leads, customers, contacts, invoices, credit memos, trials, signups, schedules, and field sales.',
    apis: [
      {
        name: 'NetSuite Lead Sync & Outcome Update (Script 2156 / 2161 / 2514)',
        method: 'GET / POST',
        endpoint: 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script={2156|2161|2514}&deploy=1&compid=1048144&ns-at=...',
        auth: 'NetSuite Scriptlet Token (ns-at query parameter)',
        params:
          '• script=2156 (lead push/update), script=2161 (discovery data), script=2514 (field sales / signup outcome)\n• Query/Body: leadId, salesRep, outcome, companyName, abn, address, services, discoveryData, userEmail',
        returns: 'JSON or text confirmation containing status, internalId / salesRecordInternalId, or error message.',
        whyWhenHow:
          'Why: Keeps NetSuite CRM synchronized with ProspectPlus lead lifecycle, discovery notes, and sales outcomes.\nWhen: Triggered when a lead is created, discovery is saved, an outcome is logged, or a customer signs up (e.g., SCF submission).\nHow: Server-side fetch() calls in src/services/netsuite.ts, netsuite-field-sales-proxy.ts, and src/app/scf/[scfId]/actions.ts.',
        sources: 'src/services/netsuite.ts, src/services/netsuite-field-sales-proxy.ts, src/app/scf/[scfId]/actions.ts',
      },
      {
        name: 'NetSuite Notes, Activities & Contacts Sync (Scripts 2163, 2164, 2413)',
        method: 'POST / GET',
        endpoint: 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script={2163|2164|2413}&deploy=1&compid=1048144&ns-at=...',
        auth: 'NetSuite Scriptlet Token (ns-at)',
        params:
          '• script=2163: Notes payload (leadId, note, author)\n• script=2164: Activity payload (leadId, activityType, subject, date, notes)\n• script=2413: Visit note payload (companyId, visitNote, salesRep)\n• Contacts: contact name, email, phone, role, companyId',
        returns: 'JSON/text acknowledgement with success flag and NetSuite record ID.',
        whyWhenHow:
          'Why: Mirrors ProspectPlus CRM notes, call/meeting activities, contacts, and field visit notes into NetSuite.\nWhen: Whenever a user adds a note, logs an activity/call, creates/updates a contact, or submits a field visit note.\nHow: Dispatched via server-side fetch() helpers in netsuite.ts and netsuite-visit-note-proxy.ts.',
        sources: 'src/services/netsuite.ts, src/services/netsuite-visit-note-proxy.ts',
      },
      {
        name: 'NetSuite New Lead & Customer Updates (Scripts 2194, 2657, 1900)',
        method: 'POST / GET',
        endpoint: 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script={2194|2657|1900}&deploy={1|2}&compid=1048144&ns-at=...',
        auth: 'NetSuite Scriptlet Token (ns-at)',
        params:
          '• script=2194: NewLeadData (companyName, contact, email, phone, address, franchisee, source)\n• script=2657: Customer / address updates\n• script=1900 (deploy=2): requestData JSON (Commencement Register / service quotes / customer updates), userEmail, accountManagerName, accountManagerId',
        returns: 'JSON/text containing leadId, salesRecordInternalId, comRegId, or confirmation string.',
        whyWhenHow:
          'Why: Creates new NetSuite lead records, updates customer profiles/addresses, and processes Commencement Register & service quote records.\nWhen: On new lead creation, customer profile edit, service selection quote, or SCF acceptance.\nHow: Invoked via server actions and service proxies using fetch() with URL-encoded JSON or POST bodies.',
        sources: 'src/services/netsuite.ts, src/services/netsuite-services-proxy.ts, src/components/service-selection-dialog.tsx, src/app/scf/[scfId]/actions.ts',
      },
      {
        name: 'NetSuite Trials, Signups, Services & Upsells (Scripts 2305, 2306, 2308, 2515, 2520, 2521, 2527, 2645)',
        method: 'POST / GET',
        endpoint: 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script={2305|2306|2308|2515|2520|2521|2527|2645}&deploy=1&compid=1048144&ns-at=...',
        auth: 'NetSuite Scriptlet Token (ns-at)',
        params:
          '• script=2305: MPProducts / LocalMile trial initiation\n• script=2306: Services trial\n• script=2308: Customer signup\n• script=2515: Upsell payload\n• script=2520: Run schedule sync\n• script=2521: Deployment sync\n• script=2527: LPO Plus subcustomer creation\n• script=2645: LocalMile trial initiation',
        returns: 'JSON { success, message, internalId / subcustomerId, ... }.',
        whyWhenHow:
          'Why: Automates provisioning and billing setup in NetSuite for trials, full signups, upsells, schedules, deployments, and LPO subcustomers.\nWhen: Triggered by sales/onboarding workflows, LPO Plus subcustomer creation, or schedule/deployment updates.\nHow: Dedicated proxy modules in src/services/netsuite-*-proxy.ts and src/app/api/lpo-plus/create-subcustomer/route.ts.',
        sources: 'src/services/netsuite-*-proxy.ts, src/app/api/lpo-plus/create-subcustomer/route.ts, src/app/api/lpo-opportunity/[id]/action/route.ts',
      },
      {
        name: 'NetSuite Customer Invoices & Credit Memos (Script 2672)',
        method: 'POST',
        endpoint: 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2672&deploy=1&compid=1048144&ns-at=...',
        auth: 'NetSuite Scriptlet Token (ns-at)',
        params:
          '• Action/Payload: customerId, invoiceId, lineItems (item, quantity, rate, amount, description), period, fuelSurcharge, creditMemoReason',
        returns: 'JSON { success, netsuiteInvoiceId / creditMemoId, invoiceNumber, error }.',
        whyWhenHow:
          'Why: Creates and updates customer invoices and credit memos directly in NetSuite ERP.\nWhen: Triggered during monthly customer invoicing, invoice amendments, or credit memo issuance.\nHow: Called from netsuite-invoice-proxy.ts and netsuite-credit-memo-proxy.ts.',
        sources: 'src/services/netsuite-invoice-proxy.ts, src/services/netsuite-credit-memo-proxy.ts',
      },
    ],
  },
  {
    title: '2. Telephony Providers (Telcode, Dialpad, Aircall)',
    host: 'api.callplatform.com.au/v1 | dialpad.com/api/v2 | api.aircall.io/v1',
    summary: 'Outbound dialing, call history sync, call recordings, AI transcripts, and webhook provisioning.',
    apis: [
      {
        name: 'Telcode (CallPlatform) — Connectivity, Users, Numbers & Address Book',
        method: 'GET / POST',
        endpoint: 'https://api.callplatform.com.au/v1/{health|ping|users|numbers|address-book}',
        auth: 'Bearer <TELCODE_API_KEY> and X-API-Key: <TELCODE_API_KEY>',
        params:
          '• GET /users?limit=100, /numbers?limit=100\n• POST /address-book: Headers include Idempotency-Key; Body { account_id, name, destinations: [{ target, description }] }',
        returns: 'JSON list of TelcodeUser / TelcodeNumber objects, or created address book entry { id, name, account_id, created_at }.',
        whyWhenHow:
          'Why: Validates Telcode integration, maps ProspectPlus reps to Telcode extensions, and syncs contacts to the Telcode address book.\nWhen: On Admin Telephony Settings connection test, user sync, or before placing/syncing calls.\nHow: Server-side fetch() in src/services/telephony/telcode-provider.ts.',
        sources: 'src/services/telephony/telcode-provider.ts',
      },
      {
        name: 'Telcode (CallPlatform) — Outbound Calls, Call Details, Recordings & Transcripts',
        method: 'POST / GET',
        endpoint: 'https://api.callplatform.com.au/v1/calls, /calls/{id}, /calls/{id}/transcript, /media/recordings/{id}/download, /media/recordings/{id}/analysis',
        auth: 'Bearer <TELCODE_API_KEY> and X-API-Key: <TELCODE_API_KEY>',
        params:
          '• POST /calls: { extension, number } (+ Idempotency-Key header)\n• GET /calls: date range/limit query params\n• GET /media/recordings/{id}/download & /analysis: recordingId',
        returns:
          '• POST /calls: { call_id, id }\n• GET /calls/{id}: TelcodeCallRecord\n• /download: short-lived S3 presigned audio URL\n• /analysis: { summary, outcome, sentiment, quality_score, action_items, objections }',
        whyWhenHow:
          'Why: Enables click-to-dial outbound calling, call log synchronization, audio playback, and AI call coaching/transcripts.\nWhen: When a rep clicks Call in ProspectPlus, on webhook/cron call sync, or when viewing call transcripts/recordings.\nHow: Called via telcode-provider.ts, /api/telcode/outbound-call, /api/telcode/sync-call, and /api/telcode/recordings/[recordingId]/audio.',
        sources: 'src/services/telephony/telcode-provider.ts, src/app/api/telcode/*',
      },
      {
        name: 'Dialpad — Users, Numbers, Webhooks & Event Subscriptions',
        method: 'GET / POST',
        endpoint: 'https://dialpad.com/api/v2/{users|numbers|webhooks|subscriptions/call|subscriptions}',
        auth: 'Bearer <DIALPAD_API_KEY>',
        params:
          '• GET /users?limit=100&cursor=..., /numbers?limit=100&cursor=...\n• POST /webhooks: { hook_url, secret }\n• POST /subscriptions/call: { webhook_id, call_states }',
        returns: 'Paginated { items, cursor } for users/numbers; { id } for created webhooks and subscriptions.',
        whyWhenHow:
          'Why: Tests Dialpad connectivity, lists users/lines, and provisions real-time call event webhooks.\nWhen: Triggered from Admin Telephony Settings or /api/admin/telephony/provision-dialpad-webhook.\nHow: Server-side fetch() in src/services/telephony/dialpad-provider.ts.',
        sources: 'src/services/telephony/dialpad-provider.ts, src/app/api/admin/telephony/provision-dialpad-webhook/route.ts',
      },
      {
        name: 'Dialpad — Calls & Call Transcripts',
        method: 'GET',
        endpoint: 'https://dialpad.com/api/v2/{call|calls}/{callId} & /transcripts/{callId}',
        auth: 'Bearer <DIALPAD_API_KEY>',
        params: '• Path: callId\n• Range query: limit=50, started_after (ms), started_before (ms), cursor, target_id',
        returns: 'DialpadCallRecord objects and transcript { lines/utterances: [{ speaker, text, start_time, end_time }] }.',
        whyWhenHow:
          'Why: Syncs Dialpad call logs and speaker-diarized transcripts into ProspectPlus.\nWhen: During Dialpad webhook processing, manual call sync, or daily call audits.\nHow: Paginated fetch() in dialpad-provider.ts and dialpad-sync.ts.',
        sources: 'src/services/telephony/dialpad-provider.ts, src/services/telephony/dialpad-sync.ts',
      },
      {
        name: 'Aircall — Ping, Numbers, Calls & Transcriptions',
        method: 'GET',
        endpoint: 'https://api.aircall.io/v1/{ping|numbers|calls|calls/{id}|calls/{id}/transcription}',
        auth: 'Basic Auth (Base64 of AIRCALL_API_ID:AIRCALL_API_TOKEN)',
        params:
          '• /calls: from (unix sec), to (unix sec), order=desc, order_by=created_at, page, per_page, user_id\n• /calls/{callId} & /calls/{callId}/transcription: callId',
        returns: 'Call metadata (direction, duration, recording URL, user, number) and transcription utterances.',
        whyWhenHow:
          'Why: Verifies Aircall health, retrieves missed/completed call reports, and fetches call transcripts for AI auditing.\nWhen: On Telephony health check, Aircall missed call reporting, account lookup, and Daily Call Audit.\nHow: Called from telephony-server.ts, aircall-reporting-server.ts, account-lookup/route.ts, search/route.ts, and AI transcript flows.',
        sources: 'src/services/telephony-server.ts, src/services/aircall-reporting-server.ts, src/ai/flows/get-call-transcript-flow.ts, src/lib/daily-call-audit/transcript-fetcher.ts',
      },
    ],
  },
  {
    title: '3. MailPlus Core / RTA & SMS Platform',
    host: 'app.mailplus.com.au/api',
    summary: 'Syncs franchisees, leads, companies, and invoices with MailPlus RTA; manages customer activation and outbound SMS.',
    apis: [
      {
        name: 'MailPlus RTA — Sync Franchisees, Leads, Companies & Invoices',
        method: 'GET / POST',
        endpoint: 'https://app.mailplus.com.au/api/v2/{franchisees|leads|companies|invoices}',
        auth: 'Header: GENERAL-API-KEY: <GENERAL_API_KEY>',
        params:
          '• GET /v2/franchisees: none\n• POST /v2/leads: lead object\n• POST /v2/companies: array of company payloads [payload]\n• POST /v2/invoices: array of invoice payloads [payload]',
        returns: 'JSON array of franchisees (GET) or sync status/acknowledgement per record (POST).',
        whyWhenHow:
          'Why: Keeps the MailPlus RTA operational database aligned with ProspectPlus franchisees, leads, companies, and invoices.\nWhen: Triggered by cron jobs (/api/cron/sync-rta-companies, /api/cron/sync-rta-invoices), manual franchisee sync, or lead creation.\nHow: Server-side fetch() in rta-company-sync-server.ts, rta-invoice-sync-server.ts, franchisees/sync/route.ts, and leads/route.ts.',
        sources: 'src/services/rta-company-sync-server.ts, src/services/rta-invoice-sync-server.ts, src/app/api/franchisees/sync/route.ts, src/app/api/leads/route.ts',
      },
      {
        name: 'MailPlus RTA — Customer Activate, Deactivate & Rename',
        method: 'PUT / POST',
        endpoint: 'https://app.mailplus.com.au/api/v1/general/customers/{deactivate_customer|activate_customer|change_company_name}',
        auth: 'Header: GENERAL-API-KEY',
        params:
          '• PUT deactivate_customer?ns_id=<ns_id>\n• PUT activate_customer?ns_id=<ns_id>\n• POST change_company_name: { ns_id, company_name }',
        returns: 'JSON confirmation of customer status or name update in MailPlus RTA.',
        whyWhenHow:
          'Why: Activates, deactivates, or renames customer accounts in the core MailPlus operational system.\nWhen: When a customer cancellation is processed, an account is reactivated, or a company identity change is approved.\nHow: Server-side fetch() in src/services/mailplus-customer-deactivation-server.ts.',
        sources: 'src/services/mailplus-customer-deactivation-server.ts',
      },
      {
        name: 'MailPlus SMS Conversations API',
        method: 'POST',
        endpoint: 'https://app.mailplus.com.au/api/v1/general/sms_conversations',
        auth: 'Header: GENERAL-API-KEY: <GENERAL_API_KEY | MAILPLUS_SMS_API_KEY>',
        params: 'JSON Body: { body: string, phone_numbers: string[] } (Australian numbers normalized to E.164 +614...)',
        returns: 'JSON { message, phone_numbers_sent: string[] }.',
        whyWhenHow:
          'Why: Dispatches single or bulk outbound SMS messages to leads and customers (with 5-second deduplication).\nWhen: Triggered by SMS campaigns (/api/campaigns/send-sms) or direct SMS actions (blocked for basic "user" role).\nHow: Server action sendSms / sendBulkSms in src/services/sms-service.ts.',
        sources: 'src/services/sms-service.ts, src/app/api/campaigns/send-sms/route.ts',
      },
    ],
  },
  {
    title: '4. ShipMate / Protechly (MPNS)',
    host: 'mpns.protechly.com',
    summary: 'ShipMate portal access checks, new staff provisioning, and parcel barcode tracking.',
    apis: [
      {
        name: 'Protechly — Check Portal / ShipMate Access',
        method: 'GET',
        endpoint: 'https://mpns.protechly.com/outbound_emails?email={email}',
        auth: 'Header: x-api-key',
        params: 'Query: email (URL-encoded contact email)',
        returns: 'JSON array of outbound email records/subjects indicating whether portal/ShipMate invites were sent.',
        whyWhenHow:
          'Why: Checks whether a customer contact already has ShipMate / portal access or has received onboarding emails.\nWhen: Before granting ShipMate access or when viewing contact portal status in CRM.\nHow: Server-side fetch() in check-shipmate-access, check-portal-access, and grant-shipmate-access routes.',
        sources: 'src/app/api/contacts/check-shipmate-access/route.ts, src/app/api/contacts/check-portal-access/route.ts, src/app/api/contacts/grant-shipmate-access/route.ts',
      },
      {
        name: 'Protechly — Grant ShipMate Access (New Staff)',
        method: 'POST',
        endpoint: 'https://mpns.protechly.com/new_staff',
        auth: 'Header: x-api-key',
        params: 'JSON Body: userJSON (contact email, name, company/customer identifiers, role/permissions)',
        returns: 'JSON confirmation or already-exists response.',
        whyWhenHow:
          'Why: Provisions a customer contact as a new ShipMate portal user.\nWhen: When a user clicks "Grant ShipMate Access" on a contact.\nHow: Server-side POST in src/app/api/contacts/grant-shipmate-access/route.ts.',
        sources: 'src/app/api/contacts/grant-shipmate-access/route.ts',
      },
      {
        name: 'Protechly — Parcel Barcode Tracking',
        method: 'GET',
        endpoint: 'https://mpns.protechly.com/track?barcode={barcode}',
        auth: 'Header: x-api-key',
        params: 'Query: barcode (parcel tracking barcode/identifier)',
        returns: 'JSON tracking payload including last_status (event, timestamp, location) and scan history.',
        whyWhenHow:
          'Why: Retrieves live parcel delivery and scan status for customer service enquiries.\nWhen: During package lookup or shipment tracking in ProspectPlus.\nHow: Server-side GET in src/app/api/packages/lookup/route.ts and src/app/api/tracking/route.ts.',
        sources: 'src/app/api/packages/lookup/route.ts, src/app/api/tracking/route.ts',
      },
    ],
  },
  {
    title: '5. LocalMile Plus Platform',
    host: 'us-central1-localmile-plus.cloudfunctions.net | localmile.plus',
    summary: 'Company sync, scheduled pickup/delivery jobs, account deactivation, and activation code regeneration.',
    apis: [
      {
        name: 'LocalMile Plus — Company & Scheduled Jobs Sync / Deactivation',
        method: 'GET / POST / PUT / DELETE',
        endpoint: 'https://us-central1-localmile-plus.cloudfunctions.net/api/api/v1/companies/{id}[/scheduled-jobs[/deactivate]]',
        auth: 'API Key header (LOCALMILE_PLUS_API_KEY / PROSPECTPLUS_API_KEY)',
        params: 'Path: companyId / leadId; Body: company details or scheduled job definitions.',
        returns: 'JSON company/job records or deactivation confirmation.',
        whyWhenHow:
          'Why: Synchronizes LocalMile Plus company records and recurring scheduled jobs, or deactivates them on cancellation.\nWhen: On LocalMile trial/onboarding, scheduled job updates, or customer deactivation.\nHow: Called from localmile/jobs/route.ts, localmile/scheduled-jobs/route.ts, localmile-sync-server.ts, and localmile-scheduled-jobs-service.ts.',
        sources: 'src/app/api/localmile/*, src/services/localmile-sync-server.ts, src/services/localmile-scheduled-jobs-service.ts, src/services/localmile-recredit-action.ts',
      },
      {
        name: 'LocalMile Plus — Deactivate External User Account',
        method: 'POST',
        endpoint: 'https://us-central1-localmile-plus.cloudfunctions.net/deactivateExternalUserAccount (with fallback paths & localmile.plus/api/v1/accounts/deactivate)',
        auth: 'API Key header (LOCALMILE_PLUS_API_KEY / EXTERNAL_API_KEY)',
        params: 'JSON Body: user/company identifiers (email, uid, leadId/companyId).',
        returns: 'JSON { success, message }.',
        whyWhenHow:
          'Why: Revokes external user access in LocalMile Plus when a customer cancels or a nurture sequence ends.\nWhen: Triggered by account deactivation endpoint, nurture processor, or cancellation workflow.\nHow: Server-side POST in localmile/deactivate-account/route.ts, localmile-deactivation.ts, and nurture/process/route.ts.',
        sources: 'src/app/api/localmile/deactivate-account/route.ts, src/services/localmile-deactivation.ts, src/services/localmile-company-service.ts, src/app/api/nurture/process/route.ts',
      },
      {
        name: 'LocalMile Plus — Recreate Activation Security Code',
        method: 'POST',
        endpoint: 'https://localmile.plus/api/v1/accounts/recreate-code',
        auth: 'API Key / JSON headers',
        params: 'JSON Body: { email: string }',
        returns: 'JSON { success, securityCode, message }.',
        whyWhenHow:
          'Why: Generates a fresh activation security code for a LocalMile Plus customer.\nWhen: When resending or regenerating a LocalMile activation email.\nHow: Called by recreateLocalMileCode() in src/services/netsuite-localmile-proxy.ts.',
        sources: 'src/services/netsuite-localmile-proxy.ts',
      },
    ],
  },
  {
    title: '6. LPO Connect, Firebase Auth REST & Cloud Run Email',
    host: 'us-central1-mp-lpo-connect.cloudfunctions.net | identitytoolkit.googleapis.com | sendemailfromnetsuite-65tt2ndmpq-uc.a.run.app',
    summary: 'LPO portal status checks, LPO user account provisioning via Firebase Auth REST API, and Cloud Run email dispatch.',
    apis: [
      {
        name: 'LPO Connect — Check LPO Status',
        method: 'GET',
        endpoint: 'https://us-central1-mp-lpo-connect.cloudfunctions.net/checkLpoStatus?id={id}',
        auth: 'Public / Cloud Function endpoint (fallback when direct lpoconnect Firestore check fails)',
        params: 'Query: id (URL-encoded LPO ID)',
        returns: 'JSON { isActive, name, ... } or 404 if not found.',
        whyWhenHow:
          'Why: Verifies whether an LPO exists and is active in the mp-lpo-connect system.\nWhen: Fallback during GET /api/lpo/[id] if direct lpoconnect Firestore lookup throws.\nHow: Server-side fetch() in src/app/api/lpo/[id]/route.ts.',
        sources: 'src/app/api/lpo/[id]/route.ts',
      },
      {
        name: 'Firebase Identity Toolkit REST API (LPO Plus User Provisioning)',
        method: 'POST',
        endpoint: 'https://identitytoolkit.googleapis.com/v1/accounts:{signUp|signInWithPassword|update|sendOobCode}?key=...',
        auth: 'Firebase Web API Key (key query parameter)',
        params: 'JSON Body: { email, password, idToken, displayName, requestType } depending on action.',
        returns: 'JSON { idToken, email, refreshToken, expiresIn, localId }.',
        whyWhenHow:
          'Why: Creates, authenticates, updates, and sends password reset/OOB emails for LPO Plus portal users.\nWhen: During LPO Plus onboarding and user credential management.\nHow: Server-side fetch() calls in src/services/lpo-plus-service.ts.',
        sources: 'src/services/lpo-plus-service.ts',
      },
      {
        name: 'Cloud Run Email Sender (sendemailfromnetsuite)',
        method: 'POST',
        endpoint: 'https://sendemailfromnetsuite-65tt2ndmpq-uc.a.run.app',
        auth: 'Header: x-api-key (LOCALMILE_PLUS_API_KEY / EXTERNAL_API_KEY)',
        params: 'JSON Body: { to, cc, from, customFrom, subject, html }',
        returns: 'HTTP 200 OK / JSON acknowledgement.',
        whyWhenHow:
          'Why: Sends transactional/notification emails for LPO Plus provisioning and LPO Lost Lead alerts.\nWhen: When provisioning an LPO Plus account or marking an LPO lead as lost.\nHow: Server-side POST in src/services/lpo-plus-service.ts and src/app/api/lpo-leads/mark-lost/route.ts.',
        sources: 'src/services/lpo-plus-service.ts, src/app/api/lpo-leads/mark-lost/route.ts',
      },
    ],
  },
  {
    title: '7. Microsoft Graph & Azure AD (OAuth, Mail & Calendar)',
    host: 'login.microsoftonline.com | graph.microsoft.com/v1.0',
    summary: 'OAuth2 authentication, sending emails via Microsoft 365, verifying sender mailboxes, and calendar webhook sync.',
    apis: [
      {
        name: 'Microsoft Identity Platform — OAuth2 Token & Refresh',
        method: 'POST',
        endpoint: 'https://login.microsoftonline.com/{common|tenantId}/oauth2/v2.0/token',
        auth: 'Client Credentials (client_id, client_secret) or Authorization Code / Refresh Token',
        params:
          'Form-urlencoded: client_id, client_secret, scope (offline_access Calendars.ReadWrite User.Read or https://graph.microsoft.com/.default), grant_type, code/refresh_token, redirect_uri',
        returns: 'JSON { access_token, refresh_token, expires_in, token_type }.',
        whyWhenHow:
          'Why: Obtains app-only or delegated OAuth2 tokens for Microsoft Graph Mail and Calendar APIs.\nWhen: On Outlook OAuth callback, token expiry refresh, or before dispatching Graph emails.\nHow: Called in src/services/microsoft-graph.ts, src/lib/email-dispatcher.ts, src/lib/microsoft-subscription.ts, and verify-sender/route.ts.',
        sources: 'src/services/microsoft-graph.ts, src/lib/email-dispatcher.ts, src/lib/microsoft-subscription.ts',
      },
      {
        name: 'Microsoft Graph — Send Mail & Verify Sender Mailbox',
        method: 'POST / GET',
        endpoint: 'https://graph.microsoft.com/v1.0/users/{email|id}/sendMail & /users?$filter=...',
        auth: 'Bearer <Microsoft Graph Access Token>',
        params:
          '• POST /sendMail: { message: { subject, body: { contentType: "HTML", content }, toRecipients, ccRecipients, bccRecipients, attachments }, saveToSentItems }\n• GET /users: OData $filter on mail or proxyAddresses',
        returns: 'HTTP 202 Accepted (sendMail) or JSON { value: User[] } (user lookup).',
        whyWhenHow:
          'Why: Primary enterprise email delivery channel for campaigns, alerts, enquiries, and notifications; verifies sender UPN/aliases.\nWhen: Every time ProspectPlus dispatches an outbound email via Graph or validates a campaign sender.\nHow: Central email dispatcher in src/lib/email-dispatcher.ts and src/app/api/campaigns/verify-sender/route.ts.',
        sources: 'src/lib/email-dispatcher.ts, src/app/api/campaigns/verify-sender/route.ts',
      },
      {
        name: 'Microsoft Graph — Calendar Subscriptions & Resource Webhook Fetch',
        method: 'GET / POST / DELETE',
        endpoint: 'https://graph.microsoft.com/v1.0/{subscriptions|notification.resource}',
        auth: 'Bearer <Microsoft Graph Access Token>',
        params: 'Subscription payload (changeType, notificationUrl, resource, expirationDateTime, clientState) or notification.resource path.',
        returns: 'Subscription object or updated Outlook calendar event JSON.',
        whyWhenHow:
          'Why: Keeps Account Manager Outlook calendar availability synchronized in real time.\nWhen: When registering calendar webhooks or receiving change notifications at /api/integrations/microsoft/webhook.\nHow: Server-side Graph calls in src/lib/microsoft-subscription.ts and src/app/api/integrations/microsoft/webhook/route.ts.',
        sources: 'src/lib/microsoft-subscription.ts, src/app/api/integrations/microsoft/webhook/route.ts',
      },
    ],
  },
  {
    title: '8. SMTP Email Transport (Nodemailer)',
    host: 'Configured SMTP Host (process.env.SMTP_HOST)',
    summary: 'Fallback and direct SMTP email delivery when Microsoft Graph is unavailable or bypassed.',
    apis: [
      {
        name: 'SMTP Relay via Nodemailer',
        method: 'SMTP (TLS/SSL)',
        endpoint: 'process.env.SMTP_HOST : process.env.SMTP_PORT',
        auth: 'SMTP_USER / SMTP_PASS credentials',
        params: 'Mail options: { from, to, cc, bcc, replyTo, subject, html, text, attachments }.',
        returns: 'Nodemailer SentMessageInfo ({ messageId, accepted, rejected, response }).',
        whyWhenHow:
          'Why: Provides reliable email delivery fallback or dedicated SMTP routing.\nWhen: When Graph API delivery is not configured/fails or SMTP transport is selected in email-dispatcher.ts.\nHow: nodemailer.createTransport(...).sendMail(...) in src/lib/email-dispatcher.ts.',
        sources: 'src/lib/email-dispatcher.ts',
      },
    ],
  },
  {
    title: '9. AI, Enrichment & Web Intelligence (Gemini, Hunter.io, Exa.ai, Jina)',
    host: 'generativelanguage.googleapis.com | api.hunter.io/v2 | exa.ai (via mcporter) | r.jina.ai',
    summary: 'LLM reasoning, lead enrichment, contact/email discovery, email verification, and website scraping.',
    apis: [
      {
        name: 'Google Gemini API (via Genkit @genkit-ai/google-genai)',
        method: 'HTTPS (SDK)',
        endpoint: 'Google Generative AI API (model: googleai/gemini-2.5-flash)',
        auth: 'API Key: GEMINI_API_KEY / GOOGLE_GENAI_API_KEY / GOOGLE_API_KEY',
        params: 'Structured prompts, Zod output schemas, tool definitions, and multimodal inputs (e.g. business cards, transcripts, agreements).',
        returns: 'Structured JSON or text matching each Genkit flow output schema.',
        whyWhenHow:
          'Why: Powers 25+ AI flows: lead scoring, deep research, email drafting, transcript/debt call analysis, business card OCR, Ask AI queries, and script improvement.\nWhen: Triggered on user AI actions, batch lead enrichment, and automated call audits.\nHow: Configured in src/ai/genkit.ts and invoked across src/ai/flows/*.ts.',
        sources: 'src/ai/genkit.ts, src/ai/flows/*.ts',
      },
      {
        name: 'Hunter.io — Domain Search, Email Finder & Email Verifier',
        method: 'GET',
        endpoint: 'https://api.hunter.io/v2/{domain-search|email-finder|email-verifier}',
        auth: 'Query param: api_key=<HUNTER_API_KEY>',
        params:
          '• domain-search: domain or company, type=personal, department\n• email-finder: domain, first_name, last_name\n• email-verifier: email',
        returns: 'JSON { data: { emails: [...], email, score, status: "valid"|"invalid"|"accept_all"|... } }.',
        whyWhenHow:
          'Why: Discovers decision-maker contacts at target companies and verifies email deliverability before outreach.\nWhen: During AI lead enrichment, multisite branch discovery, website prospecting, and /api/email/verify.\nHow: Server-side fetch() in hunter-enricher.ts, email/verify/route.ts, discover-multisite-branches-flow.ts, and prospect-website-tool.ts.',
        sources: 'src/services/agent-reach/hunter-enricher.ts, src/app/api/email/verify/route.ts, src/ai/flows/discover-multisite-branches-flow.ts, src/ai/flows/prospect-website-tool.ts',
      },
      {
        name: 'Exa.ai Semantic Web Search (via mcporter CLI)',
        method: 'CLI / HTTPS (MCP)',
        endpoint: 'mcporter call exa.web_search_exa',
        auth: 'Configured in mcporter Exa MCP environment',
        params: 'query (search string), numResults (default 5).',
        returns: 'Parsed ExaSearchResult[] ({ title, url, snippet }).',
        whyWhenHow:
          'Why: Finds official company websites, logistics/shipping evidence, LinkedIn profiles, and social intelligence.\nWhen: During Agent Reach lead dossier generation and AI lead enrichment.\nHow: Executed via runCliCommand("mcporter", ...) in src/services/agent-reach/exa-discovery.ts.',
        sources: 'src/services/agent-reach/exa-discovery.ts, src/services/agent-reach/lead-dossier.ts, src/services/agent-reach/linkedin-finder.ts, src/services/agent-reach/social-intelligence.ts',
      },
      {
        name: 'Jina Reader — Clean Markdown Web Scraper',
        method: 'GET',
        endpoint: 'https://r.jina.ai/{targetUrl}',
        auth: 'None (public reader proxy with timeout)',
        params: 'Path: target website URL (e.g. homepage or shipping policy page).',
        returns: 'Clean Markdown/plain-text representation of the webpage.',
        whyWhenHow:
          'Why: Extracts readable website content for Gemini LLM analysis without HTML boilerplate.\nWhen: During Agent Reach intelligence runs and enrich-lead-flow.\nHow: Server-side fetch() in src/services/agent-reach/runner.ts and src/ai/flows/enrich-lead-flow.ts.',
        sources: 'src/services/agent-reach/runner.ts, src/ai/flows/enrich-lead-flow.ts',
      },
    ],
  },
  {
    title: '10. Government, Mapping & Third-Party Utilities',
    host: 'abr.business.gov.au | nominatim.openstreetmap.org | webto.salesforce.com | us.posthog.com',
    summary: 'Australian Business Number validation, suburb polygon boundaries, hotel lead capture, and product analytics.',
    apis: [
      {
        name: 'Australian Business Register (ABR) — ABN Lookup',
        method: 'GET',
        endpoint: 'https://abr.business.gov.au/json/AbnDetails.aspx?abn={abn}&guid={guid}&callback=callback',
        auth: 'Query param: guid=<ABR_GUID | NEXT_PUBLIC_ABR_GUID>',
        params: 'abn (11-digit cleaned ABN), guid, callback=callback.',
        returns: 'JSONP callback(...) containing EntityName and AbnStatus (parsed into { valid, abn, formattedABN, entityName, status }).',
        whyWhenHow:
          'Why: Validates Australian Business Numbers (alongside Mod-89 checksum) and auto-populates registered entity name.\nWhen: When a user enters or validates an ABN in lead/company/signup forms.\nHow: Server-side fetch() in src/app/api/abn-lookup/route.ts.',
        sources: 'src/app/api/abn-lookup/route.ts',
      },
      {
        name: 'OpenStreetMap Nominatim — Territory Boundary Lookup',
        method: 'GET',
        endpoint: 'https://nominatim.openstreetmap.org/search?q={query}&format=geojson&polygon_geojson=1&limit=5',
        auth: 'None (OpenStreetMap Nominatim public API with User-Agent)',
        params: 'q (suburb/postcode/state query), format=geojson, polygon_geojson=1, limit=5.',
        returns: 'GeoJSON FeatureCollection with polygon coordinates and bounding/centroid geometry (with fallback 16-vertex polygon if unavailable).',
        whyWhenHow:
          'Why: Renders franchisee territory boundaries and run schedule maps.\nWhen: When loading territory polygons on maps via /api/territory/boundary.\nHow: Server-side fetch() with in-memory caching in src/app/api/territory/boundary/route.ts.',
        sources: 'src/app/api/territory/boundary/route.ts',
      },
      {
        name: 'Google Maps JavaScript API (@react-google-maps/api)',
        method: 'Client SDK',
        endpoint: 'Google Maps JS API',
        auth: 'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY',
        params: 'Map center, zoom, markers, polygons, and directions/places components.',
        returns: 'Interactive map tiles, markers, and route visualizations.',
        whyWhenHow:
          'Why: Visualizes leads, signed customers, and franchisee run schedules on interactive maps.\nWhen: When viewing Leads Map, Signed Customers Map, or Run Schedule Map.\nHow: Client-side React components using @react-google-maps/api.',
        sources: 'src/components/leads-map-client.tsx, src/components/operations/run-schedule-map.tsx, src/app/signed-customers/page.tsx',
      },
      {
        name: 'Salesforce Web-to-Lead Form Submission',
        method: 'POST (HTML Form)',
        endpoint: 'https://webto.salesforce.com/servlet/servlet.WebToLead?encoding=UTF-8&orgId=00D5g00000A4z7j',
        auth: 'Salesforce Org ID (00D5g00000A4z7j)',
        params: 'Form fields: company, first_name, last_name, email, phone, street, city, state, zip, etc.',
        returns: 'HTTP redirect / form submission response from Salesforce.',
        whyWhenHow:
          'Why: Submits hotel lead enquiries directly to Salesforce CRM.\nWhen: When the Hotel Leads form is submitted.\nHow: HTML <form action="..."> POST in src/app/hotel-leads/page.tsx.',
        sources: 'src/app/hotel-leads/page.tsx',
      },
      {
        name: 'PostHog Analytics & Session Replay',
        method: 'Embed / Client Links',
        endpoint: 'https://us.posthog.com/{embedded|project/108577/...}',
        auth: 'Embedded dashboard tokens / PostHog Cloud session',
        params: 'Date range filters and posthogSessionId for replay links.',
        returns: 'Embedded analytics dashboards and session replay views.',
        whyWhenHow:
          'Why: Surfaces inbound web analytics and user session replays inside ProspectPlus reporting.\nWhen: When viewing the PostHog Reporting dashboard or inspecting a lead session replay.\nHow: Iframe embeds and direct links in src/components/posthog-reporting-client.tsx.',
        sources: 'src/components/posthog-reporting-client.tsx, src/app/api/leads/route.ts',
      },
    ],
  },
];

async function generate() {
  const totalApis = API_CATEGORIES.reduce((acc, c) => acc + c.apis.length, 0);
  const generatedDate = new Date().toISOString().split('T')[0];

  const doc = new Document({
    creator: 'ProspectPlus Engineering',
    title: 'ProspectPlus External API Inventory & Integration Reference',
    description:
      'Living documentation of all external APIs called by the ProspectPlus application, including parameters, return payloads, and operational context.',
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1000, right: 1000, bottom: 1000, left: 1000 },
          },
        },
        children: [
          new Paragraph({
            spacing: { before: 400, after: 120 },
            children: [
              new TextRun({
                text: 'ProspectPlus Application',
                bold: true,
                size: 44,
                color: BRAND_TEAL,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 0, after: 200 },
            children: [
              new TextRun({
                text: 'External API Inventory & Integration Reference',
                bold: true,
                size: 34,
                color: BRAND_DARK,
                font: 'Calibri',
              }),
            ],
          }),
          makeParagraph(
            `Last Updated: ${generatedDate}  |  Total Documented APIs/Groups: ${totalApis} across ${API_CATEGORIES.length} Platforms`,
            { bold: true, color: TEXT_MUTED, size: 20, after: 240 }
          ),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    borders: cellBorders,
                    shading: { type: ShadingType.CLEAR, fill: BRAND_SAGE },
                    margins: { top: 120, bottom: 120, left: 160, right: 160 },
                    children: [
                      makeParagraph('Purpose & Maintenance Policy', {
                        bold: true,
                        color: BRAND_DARK,
                        size: 21,
                        before: 0,
                        after: 60,
                      }),
                      makeParagraph(
                        'This document tracks every external API called from the ProspectPlus application. For each API, it records the endpoint, authentication method, parameters passed, returned response, and why/when/how it is invoked.\n\nMandatory Maintenance Rule: Whenever a new external API is added or an existing integration is modified in ProspectPlus, update scripts/generate-api-docs.mjs and regenerate docs/ProspectPlus_External_API_Inventory.docx.',
                        { color: TEXT_DARK, size: 19, before: 0, after: 0 }
                      ),
                    ],
                  }),
                ],
              }),
            ],
          }),
          makeSectionHeading('Executive Summary by Platform'),
          makeSummaryTable(API_CATEGORIES),
          new Paragraph({ children: [new PageBreak()] }),
          ...API_CATEGORIES.flatMap((category, idx) => {
            const blocks = [
              makeSectionHeading(category.title),
              makeParagraph(`Host / Base: ${category.host}\n${category.summary}`, {
                color: TEXT_MUTED,
                size: 20,
                after: 120,
              }),
            ];
            category.apis.forEach((api) => {
              blocks.push(makeApiCardTable(api));
              blocks.push(makeParagraph('', { before: 40, after: 80 }));
            });
            if (idx < API_CATEGORIES.length - 1) {
              blocks.push(new Paragraph({ children: [new PageBreak()] }));
            }
            return blocks;
          }),
        ],
      },
    ],
  });

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(OUTPUT_PATH, buffer);
  console.log(`Generated ${OUTPUT_PATH} (${buffer.length} bytes)`);
}

generate().catch((err) => {
  console.error('Failed to generate API documentation:', err);
  process.exit(1);
});
