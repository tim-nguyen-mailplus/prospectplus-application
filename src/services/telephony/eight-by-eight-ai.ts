import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { transcribe8x8Recording } from '@/ai/flows/transcribe-8x8-recording-flow';
import { analyzeTranscript } from '@/ai/flows/analyze-transcript-flow';
import { analyzeDebtCall } from '@/ai/flows/analyze-debt-call-flow';
import type { TranscriptAnalysis } from '@/lib/types';

const db = getFirestore(adminApp);

export const MIN_AUTO_TRANSCRIBE_TALK_SECONDS = 30;

export type UnassignedAiTriageTag =
  | 'potential_lead'
  | 'support_enquiry'
  | 'spam_telemarketer'
  | 'general_enquiry';

export function deriveUnassignedTriageTag(
  analysis: TranscriptAnalysis,
  plainText: string
): { tag: UnassignedAiTriageTag; label: string } {
  const haystack = `${analysis.summary || ''} ${(analysis.keyTopics || []).join(' ')} ${plainText.slice(0, 600)}`.toLowerCase();

  if (
    /(telemarket|cold call|marketing agency|seo service|solar|warranty|robocall|spam|solicitation|wrong number)/.test(
      haystack
    )
  ) {
    return { tag: 'spam_telemarketer', label: 'Spam / Telemarketer' };
  }

  if (
    /(quote|pricing|new account|sign up|signup|parcel|shipping rates|courier|business account|delivery|sales|interested in)/.test(
      haystack
    )
  ) {
    return { tag: 'potential_lead', label: 'Potential New Lead' };
  }

  if (
    /(invoice|tracking|missing|complaint|cancel|support|help|issue|problem|account|billing|pickup)/.test(
      haystack
    )
  ) {
    return { tag: 'support_enquiry', label: 'Support / Enquiry' };
  }

  return { tag: 'general_enquiry', label: 'General Enquiry' };
}

export function formatAiCallSummaryNotes(analysis: TranscriptAnalysis): string {
  const lines: string[] = [];
  if (analysis.summary) {
    lines.push(`• Summary: ${analysis.summary.trim()}`);
  }
  const topics = Array.isArray(analysis.keyTopics) ? analysis.keyTopics.filter(Boolean).slice(0, 3) : [];
  if (topics.length > 0) {
    lines.push(`• Key Topics: ${topics.join(', ')}`);
  }
  const actions = Array.isArray(analysis.actionItems) ? analysis.actionItems.filter(Boolean).slice(0, 3) : [];
  if (actions.length > 0) {
    lines.push(`• Next Steps: ${actions.join('; ')}`);
  }
  return lines.join('\n');
}

export interface AutoTranscribe8x8Input {
  callId: string;
  recordingUrl?: string | null;
  objectId?: string | null;
  region?: string | null;
  talkTimeSeconds?: number | null;
  isInternal?: boolean;
  direction?: 'inbound' | 'outbound';
  recordCollection?: string | null;
  recordId?: string | null;
  activityDocPath?: string | null;
  secondaryActivityDocPaths?: string[] | null;
  unassignedDocPath?: string | null;
  intentRef?: FirebaseFirestore.DocumentReference;
  phoneNumber?: string | null;
  author?: string | null;
  callDate?: string | null;
  existingTranscriptText?: string | null;
  sourceLabel?: string | null;
}

/**
 * Automatically transcribes and analyzes qualifying external 8x8 calls (>= 30s talk time).
 * Safe to invoke from CDR polling: skips short/internal calls and handles errors non-fatally.
 */
export async function autoTranscribeAndAnalyze8x8Call(
  input: AutoTranscribe8x8Input
): Promise<{ processed: boolean; reason?: string }> {
  if (input.isInternal) {
    return { processed: false, reason: 'internal_call' };
  }

  const talkSeconds = typeof input.talkTimeSeconds === 'number' ? input.talkTimeSeconds : 0;
  if (talkSeconds < MIN_AUTO_TRANSCRIBE_TALK_SECONDS) {
    return { processed: false, reason: 'below_min_duration' };
  }

  if (!input.recordingUrl && !input.objectId && !input.existingTranscriptText) {
    return { processed: false, reason: 'no_recording_or_transcript' };
  }

  let plainText = String(input.existingTranscriptText || '').trim();
  let transcriptId = input.callId;

  if (!plainText) {
    const validCollections = new Set([
      'leads',
      'companies',
      'franchisees',
      'operators',
      'cs_requests',
      'accounts_enquiries',
      'tickets',
    ]);
    const collectionType =
      input.recordCollection && validCollections.has(input.recordCollection)
        ? (input.recordCollection as any)
        : undefined;

    const txResult = await transcribe8x8Recording({
      callId: input.callId,
      objectId: input.objectId || undefined,
      region: input.region || undefined,
      recordingUrl: input.recordingUrl || undefined,
      recordId: input.recordId || undefined,
      collectionType,
      phoneNumber: input.phoneNumber || undefined,
      author: input.author || '8x8 Work',
      callDate: input.callDate || undefined,
    });

    plainText = txResult.plainText || '';
    if (txResult.transcriptId) {
      transcriptId = txResult.transcriptId;
    }
  }

  if (!plainText) {
    return { processed: false, reason: 'empty_transcript' };
  }

  const analyzed = await analyzeTranscript({
    leadId: input.recordId || 'unassigned',
    transcriptId,
    transcriptContent: plainText,
  });

  if (!analyzed.analysis) {
    return { processed: false, reason: analyzed.error || 'analysis_failed' };
  }

  const aiSummaryNotes = formatAiCallSummaryNotes(analyzed.analysis);
  const patch: Record<string, any> = {
    transcriptAnalysis: analyzed.analysis,
    aiSummaryNotes,
    transcriptSummary: analyzed.analysis.summary || plainText.slice(0, 500),
    autoAnalyzedAt: new Date().toISOString(),
  };

  if (
    input.sourceLabel?.toLowerCase().includes('debt') &&
    input.recordCollection === 'companies' &&
    input.recordId
  ) {
    try {
      const compSnap = await db.collection('companies').doc(input.recordId).get();
      const companyName = String(compSnap.data()?.companyName || compSnap.data()?.name || 'Customer');
      const debtAnalysis = await analyzeDebtCall({
        sourceType: 'transcript',
        content: plainText,
        companyName,
      });
      if (debtAnalysis) {
        patch.debtCallAnalysis = debtAnalysis;
      }
    } catch (debtErr) {
      console.warn('[8x8 AI] Debt call analysis failed (non-fatal):', debtErr);
    }
  }

  if (input.activityDocPath) {
    await db.doc(input.activityDocPath).set(patch, { merge: true }).catch(() => {});
  }

  if (Array.isArray(input.secondaryActivityDocPaths)) {
    for (const secPath of input.secondaryActivityDocPaths) {
      if (!secPath || secPath === input.activityDocPath) continue;
      await db.doc(secPath).set(patch, { merge: true }).catch(() => {});
    }
  }

  if (input.intentRef) {
    await input.intentRef.set(patch, { merge: true }).catch(() => {});
  }

  if (input.unassignedDocPath) {
    const triage = deriveUnassignedTriageTag(analyzed.analysis, plainText);
    await db
      .doc(input.unassignedDocPath)
      .set(
        {
          ...patch,
          transcriptText: plainText,
          aiTriageTag: triage.tag,
          aiTriageLabel: triage.label,
        },
        { merge: true }
      )
      .catch(() => {});
  }

  return { processed: true };
}
