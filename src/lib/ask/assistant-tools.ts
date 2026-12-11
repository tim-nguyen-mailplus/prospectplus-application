import type { Firestore } from 'firebase-admin/firestore';
import {
  AskPageContext,
  AskPendingAction,
  AskToolResult,
  QuerySpec,
} from '@/lib/ask/query-spec';
import { generateNextBestAction } from '@/ai/flows/next-best-action';
import { generateEmailDraft } from '@/ai/flows/generate-email-draft';
import { generateTalkingPoints } from '@/ai/flows/talking-point-suggestions';
import { gatherCompanyInsightsFlow } from '@/ai/flows/gather-company-insights';
import { deepLeadResearchFlow } from '@/ai/flows/deep-lead-research';

export interface ResolvedPageContext {
  summary: string;
  entityType?: 'leads' | 'companies' | 'cs_requests' | 'lpo_leads' | 'tickets';
  entityId?: string;
  companyId?: string;
  leadId?: string;
  requestId?: string;
  companyName?: string;
  websiteUrl?: string;
  suburb?: string;
  state?: string;
}

/**
 * Resolves the active page's CRM record so Ask Prospect+ can understand
 * pronouns like "this account", "this lead", or "this request".
 */
export async function resolvePageContext(
  db: Firestore,
  pageContext?: AskPageContext | null
): Promise<ResolvedPageContext | null> {
  if (!pageContext || !pageContext.pathname) return null;

  const lines: string[] = [
    `Pathname: ${pageContext.pathname}`,
    `Section: ${pageContext.section || 'general'}`,
  ];

  const result: ResolvedPageContext = {
    summary: '',
    entityType: pageContext.entityType,
    entityId: pageContext.entityId,
    companyId: pageContext.companyId,
    leadId: pageContext.leadId,
    requestId: pageContext.requestId,
  };

  try {
    if (pageContext.entityType === 'companies' && pageContext.entityId) {
      const snap = await db.collection('companies').doc(pageContext.entityId).get();
      if (snap.exists) {
        const d = snap.data() || {};
        result.companyId = snap.id;
        result.companyName = d.companyName || d.name || pageContext.recordTitle || snap.id;
        result.websiteUrl = d.websiteUrl || d.website || '';
        result.suburb = d.city || '';
        result.state = d.state || '';
        lines.push(`Active Company ID: ${snap.id}`);
        lines.push(`Company Name: ${result.companyName}`);
        if (d.customerStatus) lines.push(`Status: ${d.customerStatus}`);
        if (d.franchisee) lines.push(`Franchisee: ${d.franchisee}`);
        if (result.websiteUrl) lines.push(`Website: ${result.websiteUrl}`);
      }
    } else if (pageContext.entityType === 'leads' && pageContext.entityId) {
      const snap = await db.collection('leads').doc(pageContext.entityId).get();
      if (snap.exists) {
        const d = snap.data() || {};
        result.leadId = snap.id;
        result.companyName = d.companyName || d.name || pageContext.recordTitle || snap.id;
        result.websiteUrl = d.websiteUrl || d.website || '';
        result.suburb = d.city || '';
        result.state = d.state || '';
        lines.push(`Active Lead ID: ${snap.id}`);
        lines.push(`Company Name: ${result.companyName}`);
        if (d.customerStatus) lines.push(`Status: ${d.customerStatus}`);
        if (d.bucket) lines.push(`Bucket: ${d.bucket}`);
        if (d.franchisee) lines.push(`Franchisee: ${d.franchisee}`);
        if (result.websiteUrl) lines.push(`Website: ${result.websiteUrl}`);
      }
    } else if (pageContext.entityType === 'cs_requests' && pageContext.entityId) {
      let snap = await db.collection('cs_requests').doc(pageContext.entityId).get();
      if (!snap.exists) {
        snap = await db.collection('cancellations').doc(pageContext.entityId).get();
      }
      if (snap.exists) {
        const d = snap.data() || {};
        result.requestId = snap.id;
        result.leadId = d.leadId || '';
        result.companyName = d.companyName || pageContext.recordTitle || snap.id;
        lines.push(`Active CS Request ID: ${snap.id}`);
        lines.push(`Company Name: ${result.companyName}`);
        if (d.requestType) lines.push(`Request Type: ${d.requestType}`);
        if (d.status) lines.push(`Status: ${d.status}`);
        if (d.leadId) lines.push(`Linked Lead/Company ID: ${d.leadId}`);
      }
    } else if (pageContext.entityType === 'lpo_leads' && pageContext.entityId) {
      const snap = await db.collection('lpo_leads').doc(pageContext.entityId).get();
      if (snap.exists) {
        const d = snap.data() || {};
        result.companyName = d.lpoName || pageContext.recordTitle || snap.id;
        lines.push(`Active LPO+ Lead ID: ${snap.id}`);
        lines.push(`LPO Name: ${result.companyName}`);
        if (d.status) lines.push(`Status: ${d.status}`);
      }
    } else if (pageContext.recordTitle) {
      result.companyName = pageContext.recordTitle;
      lines.push(`Page Title: ${pageContext.recordTitle}`);
    }
  } catch (err) {
    console.warn('[Ask PageContext] Failed to resolve entity:', err);
  }

  result.summary = lines.join('\n');
  return result;
}

async function findRecordByNameOrId(
  db: Firestore,
  opts: {
    targetId?: string;
    targetName?: string;
    preferredCollection?: 'leads' | 'companies' | 'cs_requests';
  }
): Promise<{
  collection: 'leads' | 'companies' | 'cs_requests';
  id: string;
  data: Record<string, any>;
} | null> {
  const collectionsToTry: Array<'leads' | 'companies' | 'cs_requests'> = opts.preferredCollection
    ? [opts.preferredCollection, 'companies', 'leads', 'cs_requests'].filter(
        (v, i, arr) => arr.indexOf(v) === i
      ) as Array<'leads' | 'companies' | 'cs_requests'>
    : ['companies', 'leads', 'cs_requests'];

  if (opts.targetId) {
    for (const col of collectionsToTry) {
      const docSnap = await db.collection(col).doc(opts.targetId).get().catch(() => null);
      if (docSnap?.exists) {
        return { collection: col, id: docSnap.id, data: docSnap.data() || {} };
      }
    }
  }

  if (opts.targetName) {
    const cleanName = opts.targetName.trim();
    const searchCols = collectionsToTry.filter((c) => c === 'companies' || c === 'leads' || c === 'cs_requests');
    for (const col of searchCols) {
      const exactSnap = await db
        .collection(col)
        .where('companyName', '==', cleanName)
        .limit(1)
        .get()
        .catch(() => null);
      if (exactSnap && !exactSnap.empty) {
        const d = exactSnap.docs[0];
        return { collection: col, id: d.id, data: d.data() || {} };
      }
    }

    // Prefix / case-insensitive fallback on recent records
    const lowerTarget = cleanName.toLowerCase();
    for (const col of searchCols) {
      const snap = await db.collection(col).limit(200).get().catch(() => null);
      if (!snap) continue;
      const match = snap.docs.find((doc) => {
        const name = String(doc.data()?.companyName || '').toLowerCase();
        return name === lowerTarget || name.includes(lowerTarget);
      });
      if (match) {
        return { collection: col, id: match.id, data: match.data() || {} };
      }
    }
  }

  return null;
}

async function fetchRecordContextStrings(
  db: Firestore,
  collection: 'leads' | 'companies',
  id: string
): Promise<{
  activities: string;
  notes: string;
  transcripts: string;
  emailHistory: string;
}> {
  const docRef = db.collection(collection).doc(id);
  const [actSnap, notesSnap, transcriptsSnap, emailsSnap] = await Promise.all([
    docRef.collection('activity').orderBy('date', 'desc').limit(8).get().catch(() => null),
    docRef.collection('notes').orderBy('date', 'desc').limit(8).get().catch(() => null),
    docRef.collection('transcripts').limit(5).get().catch(() => null),
    docRef.collection('emails').limit(5).get().catch(() => null),
  ]);

  const activities =
    actSnap?.docs
      .map((d) => {
        const x = d.data();
        return `[${x.date || ''}] ${x.type || 'Activity'} (${x.author || 'Staff'}): ${x.notes || ''}`;
      })
      .join('\n') || 'No recent activities logged.';

  const notes =
    notesSnap?.docs
      .map((d) => {
        const x = d.data();
        return `[${x.date || ''}] ${x.author || 'Staff'}: ${x.content || x.note || ''}`;
      })
      .join('\n') || 'No recent notes.';

  const transcripts =
    transcriptsSnap?.docs
      .map((d) => {
        const x = d.data();
        return x.summary || x.transcript || '';
      })
      .filter(Boolean)
      .join('\n') || 'No call transcripts.';

  const emailHistory =
    emailsSnap?.docs
      .map((d) => {
        const x = d.data();
        return `Subject: ${x.subject || 'N/A'}\n${x.body || x.snippet || ''}`;
      })
      .join('\n---\n') || 'No prior emails logged.';

  return { activities, notes, transcripts, emailHistory };
}

/**
 * Executes an existing Genkit AI flow requested via Ask Prospect+ (`intent: 'tool'`).
 */
export async function executeAssistantTool(
  db: Firestore,
  spec: QuerySpec,
  resolvedCtx: ResolvedPageContext | null
): Promise<{
  toolResult: AskToolResult;
  humanSummary: string;
  insights: string;
  suggestedFollowUps: string[];
}> {
  const req = spec.toolRequest!;
  const targetId =
    req.targetId ||
    (req.targetCollection === 'leads' ? resolvedCtx?.leadId : undefined) ||
    (req.targetCollection === 'companies' ? resolvedCtx?.companyId : undefined) ||
    resolvedCtx?.leadId ||
    resolvedCtx?.companyId ||
    resolvedCtx?.entityId;
  const targetName = req.targetName || resolvedCtx?.companyName;

  const record = await findRecordByNameOrId(db, {
    targetId,
    targetName,
    preferredCollection: req.targetCollection || (resolvedCtx?.entityType === 'companies' ? 'companies' : 'leads'),
  });

  const resolvedName =
    record?.data?.companyName || targetName || resolvedCtx?.companyName || 'Selected Account';
  const resolvedWebsite =
    req.websiteUrl || record?.data?.websiteUrl || record?.data?.website || resolvedCtx?.websiteUrl || '';

  const recordCollection: 'leads' | 'companies' =
    record?.collection === 'companies' ? 'companies' : 'leads';

  const profileSummary = record
    ? JSON.stringify(
        {
          id: record.id,
          companyName: record.data.companyName,
          customerStatus: record.data.customerStatus || record.data.status,
          bucket: record.data.bucket,
          industry: record.data.industryCategory || record.data.industry,
          state: record.data.state,
          city: record.data.city,
          franchisee: record.data.franchisee,
          websiteUrl: resolvedWebsite,
          contactName: record.data.contactName || record.data.customerServiceEmail,
        },
        null,
        2
      )
    : `Company: ${resolvedName}`;

  switch (req.toolName) {
    case 'next_best_action': {
      const ctxStrings = record
        ? await fetchRecordContextStrings(db, recordCollection, record.id)
        : { activities: 'None', notes: 'None', transcripts: 'None', emailHistory: 'None' };
      const out = await generateNextBestAction({
        leadId: record?.id || targetId || 'unknown',
        leadProfile: profileSummary,
        activities: ctxStrings.activities,
        notes: ctxStrings.notes,
        transcripts: ctxStrings.transcripts,
        discoveryData: JSON.stringify(record?.data?.discoveryData || {}),
      });
      return {
        toolResult: {
          toolName: 'next_best_action',
          targetName: resolvedName,
          targetId: record?.id,
          targetCollection: recordCollection,
          data: { nextBestAction: out.nextBestAction },
        },
        humanSummary: `Next Best Action for ${resolvedName}: ${out.nextBestAction}`,
        insights: 'Generated from recent CRM activities, notes, and call transcripts.',
        suggestedFollowUps: [
          `Draft a follow-up email for ${resolvedName}`,
          `Give me talking points for ${resolvedName}`,
        ],
      };
    }

    case 'generate_email_draft': {
      const ctxStrings = record
        ? await fetchRecordContextStrings(db, recordCollection, record.id)
        : { activities: 'None', notes: 'None', transcripts: 'None', emailHistory: 'None' };
      const out = await generateEmailDraft({
        leadProfile: profileSummary,
        emailHistory: ctxStrings.emailHistory,
        customInstruction: req.customInstruction || spec.humanSummary,
      });
      return {
        toolResult: {
          toolName: 'generate_email_draft',
          targetName: resolvedName,
          targetId: record?.id,
          targetCollection: recordCollection,
          data: { subject: out.subject, body: out.body },
        },
        humanSummary: `Drafted an email for ${resolvedName}: "${out.subject}"`,
        insights: 'Review and copy the draft below before sending.',
        suggestedFollowUps: [
          `What's the next best action for ${resolvedName}?`,
          `Create a follow-up task for ${resolvedName} tomorrow`,
        ],
      };
    }

    case 'talking_points': {
      const out = await generateTalkingPoints({
        leadProfile: profileSummary,
      });
      return {
        toolResult: {
          toolName: 'talking_points',
          targetName: resolvedName,
          targetId: record?.id,
          targetCollection: recordCollection,
          data: { talkingPoints: out.talkingPoints },
        },
        humanSummary: `Generated ${out.talkingPoints.length} sales talking points for ${resolvedName}.`,
        insights: 'Tailored to MailPlus next-day 1kg–20kg express parcel delivery.',
        suggestedFollowUps: [
          `Draft an email for ${resolvedName}`,
          `Run deep research on ${resolvedName}`,
        ],
      };
    }

    case 'company_insights': {
      if (!resolvedWebsite) {
        throw new Error(
          `No website URL found for ${resolvedName}. Please include the website URL in your question (e.g., "Analyze website example.com.au").`
        );
      }
      const out = await gatherCompanyInsightsFlow({ websiteUrl: resolvedWebsite });
      return {
        toolResult: {
          toolName: 'company_insights',
          targetName: out.companyName || resolvedName,
          targetId: record?.id,
          targetCollection: recordCollection,
          data: { ...out, websiteUrl: resolvedWebsite },
        },
        humanSummary: `Analyzed website ${resolvedWebsite} for ${out.companyName || resolvedName}.`,
        insights: out.shippingLogisticsNeeds || out.rawSummary || 'Website scan complete.',
        suggestedFollowUps: [
          `Draft an outreach email for ${resolvedName}`,
          `Give me talking points for ${resolvedName}`,
        ],
      };
    }

    case 'deep_lead_research': {
      const out = await deepLeadResearchFlow({
        leadId: record?.id || targetId || 'adhoc',
        companyName: resolvedName,
        websiteUrl: resolvedWebsite || undefined,
        suburb: record?.data?.city || resolvedCtx?.suburb || undefined,
        state: record?.data?.state || resolvedCtx?.state || undefined,
      });
      return {
        toolResult: {
          toolName: 'deep_lead_research',
          targetName: resolvedName,
          targetId: record?.id,
          targetCollection: recordCollection,
          data: out,
        },
        humanSummary: `Completed deep lead research & battlecard for ${resolvedName}.`,
        insights: out.summary,
        suggestedFollowUps: [
          `Draft an email for ${resolvedName}`,
          `What's the next best action for ${resolvedName}?`,
        ],
      };
    }
  }
}

/**
 * Prepares a confirmation-gated CRM action without mutating Firestore.
 */
export async function preparePendingAction(
  db: Firestore,
  spec: QuerySpec,
  resolvedCtx: ResolvedPageContext | null
): Promise<{
  pendingAction: AskPendingAction;
  humanSummary: string;
}> {
  const req = spec.actionRequest!;
  const preferredCollection: 'companies' | 'leads' | 'cs_requests' =
    req.actionType === 'add_debt_note'
      ? 'companies'
      : req.actionType === 'add_cs_request_note'
      ? 'cs_requests'
      : req.targetCollection || (resolvedCtx?.entityType === 'companies' ? 'companies' : 'leads');

  const targetId =
    req.targetId ||
    (req.actionType === 'add_cs_request_note' ? resolvedCtx?.requestId : undefined) ||
    (req.actionType === 'add_debt_note' ? resolvedCtx?.companyId : undefined) ||
    resolvedCtx?.entityId;

  const targetName = req.targetName || resolvedCtx?.companyName;

  const record = await findRecordByNameOrId(db, {
    targetId,
    targetName,
    preferredCollection,
  });

  if (!record) {
    throw new Error(
      `Could not find the target ${preferredCollection === 'cs_requests' ? 'CS Request' : 'company/lead'} "${targetName || targetId || ''}". Please specify the company name or open the record page first.`
    );
  }

  const resolvedName =
    record.data.companyName || record.data.lpoName || targetName || record.id;

  const actionLabels: Record<AskPendingAction['actionType'], string> = {
    add_debt_note: 'Add Debt Management Note',
    add_cs_request_note: 'Add CS Request Note',
    add_record_note: `Add ${record.collection === 'companies' ? 'Company' : 'Lead'} Note`,
    create_task: 'Create Follow-Up Task',
  };

  const pendingAction: AskPendingAction = {
    actionType: req.actionType,
    targetCollection: record.collection,
    targetId: record.id,
    targetName: resolvedName,
    note: req.note || '',
    outcome: req.outcome || (req.actionType === 'add_debt_note' ? 'General Note' : undefined),
    promiseToPayDate: req.promiseToPayDate,
    nextCallbackDate: req.nextCallbackDate,
    promisedAmount: req.promisedAmount,
    taskTitle: req.taskTitle,
    dueDate: req.dueDate,
    contextHint:
      req.actionType === 'add_debt_note'
        ? 'Will be logged in Debt Management (debt_notes) & mirrored to Company Notes / NetSuite.'
        : req.actionType === 'add_cs_request_note'
        ? 'Will be saved to the CS Request notes & linked Lead/Company timeline.'
        : undefined,
  };

  return {
    pendingAction,
    humanSummary: `Ready to ${actionLabels[req.actionType].toLowerCase()} for ${resolvedName}. Please review and confirm below.`,
  };
}
