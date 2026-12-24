import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { transcribe8x8Recording } from '@/ai/flows/transcribe-8x8-recording-flow';
import { analyzeTranscript } from '@/ai/flows/analyze-transcript-flow';
import { deriveUnassignedTriageTag, formatAiCallSummaryNotes } from '@/services/telephony/eight-by-eight-ai';
import type { TranscriptAnalysis } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function parseUtterancesToPlainText(content: string): string {
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      return parsed
        .map((u: any) => `${u.speaker || 'Speaker'}: ${u.text || ''}`.trim())
        .filter(Boolean)
        .join('\n');
    }
  } catch {
    // raw text
  }
  return content;
}

const VALID_COLLECTIONS = new Set([
  'leads',
  'companies',
  'franchisees',
  'operators',
  'cs_requests',
  'accounts_enquiries',
  'tickets',
]);

type ValidCollectionType =
  | 'leads'
  | 'companies'
  | 'franchisees'
  | 'operators'
  | 'cs_requests'
  | 'accounts_enquiries'
  | 'tickets';

/**
 * Unified endpoint to transcribe an 8x8 call recording and/or generate AI Transcript Analysis.
 * Works for CRM-linked calls (leads, companies, franchisees, operators, cs_requests, accounts_enquiries, tickets) and unassigned_calls.
 */
export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const callId = String(body.callId || '').trim();
    const recordId = body.recordId ? String(body.recordId).trim() : undefined;
    const collectionTypeRaw = typeof body.collectionType === 'string' ? body.collectionType.trim() : '';
    const collectionType = VALID_COLLECTIONS.has(collectionTypeRaw)
      ? (collectionTypeRaw as ValidCollectionType)
      : undefined;
    const phoneNumber = body.phoneNumber ? String(body.phoneNumber).trim() : undefined;
    const mode: 'transcribe' | 'analyze' | 'both' =
      body.mode === 'transcribe' || body.mode === 'analyze' ? body.mode : 'both';

    let objectId = body.objectId ? String(body.objectId).trim() : undefined;
    let region = body.region ? String(body.region).trim() : undefined;
    let recordingUrl = body.recordingUrl ? String(body.recordingUrl).trim() : undefined;
    const author = body.author ? String(body.author).trim() : 'MailPlus Rep';
    const callDate = body.callDate ? String(body.callDate).trim() : undefined;
    const caller = body.caller ? String(body.caller).trim() : undefined;
    const callee = body.callee ? String(body.callee).trim() : undefined;
    const durationSeconds =
      typeof body.durationSeconds === 'number' && !Number.isNaN(body.durationSeconds)
        ? body.durationSeconds
        : undefined;

    if (!callId && !objectId) {
      return NextResponse.json(
        { success: false, message: 'Either callId or objectId is required.' },
        { status: 400 }
      );
    }

    // Extract objectId/region from recordingUrl if passed as /api/8x8/recordings/{objectId}/audio?region=...
    if (!objectId && recordingUrl?.includes('/api/8x8/recordings/')) {
      const match = recordingUrl.match(/\/api\/8x8\/recordings\/([^/?]+)\/audio/);
      if (match?.[1]) {
        objectId = decodeURIComponent(match[1]);
      }
      try {
        const parsedUrl = new URL(recordingUrl, 'https://prospectplus.com.au');
        region = region || parsedUrl.searchParams.get('region') || undefined;
      } catch {
        // ignore URL parse failure
      }
    }

    // Check if transcript already exists in Firestore
    let existingTranscriptId: string | undefined;
    let existingContent: string | undefined;
    let existingAnalysis: TranscriptAnalysis | undefined;

    if (recordId && collectionType && callId) {
      const tSnap = await db
        .collection(collectionType)
        .doc(recordId)
        .collection('transcripts')
        .where('callId', '==', callId)
        .limit(1)
        .get();
      if (!tSnap.empty) {
        const doc = tSnap.docs[0];
        const data = doc.data() || {};
        existingTranscriptId = doc.id;
        existingContent = data.content || undefined;
        existingAnalysis = data.analysis || undefined;
        objectId = objectId || data.eightByEightRecordingObjectId || undefined;
        region = region || data.eightByEightStorageRegion || undefined;
        recordingUrl = recordingUrl || data.recordingUrl || undefined;
      }
    } else if (callId) {
      const uSnap = await db
        .collection('unassigned_calls')
        .where('callId', '==', callId)
        .limit(1)
        .get();
      if (!uSnap.empty) {
        const data = uSnap.docs[0].data() || {};
        existingContent = data.transcriptContent || data.transcriptText || undefined;
        existingAnalysis = data.transcriptAnalysis || undefined;
        objectId = objectId || data.eightByEightRecordingObjectId || undefined;
        region = region || data.eightByEightStorageRegion || undefined;
        recordingUrl = recordingUrl || data.recordingUrl || undefined;
      }
    }

    let transcriptId = existingTranscriptId;
    let content = existingContent;
    let plainText = existingContent ? parseUtterancesToPlainText(existingContent) : undefined;

    // Transcribe if requested, or if analyzing when no transcript exists yet
    if (mode === 'transcribe' || mode === 'both' || (mode === 'analyze' && !content)) {
      const transcribed = await transcribe8x8Recording({
        callId: callId || objectId || '8x8-call',
        objectId,
        region,
        recordId,
        collectionType,
        author,
        callDate,
        recordingUrl,
        phoneNumber,
        caller,
        callee,
        durationSeconds,
      });

      if (!transcribed.success || !transcribed.content) {
        return NextResponse.json(
          { success: false, message: transcribed.error || 'Failed to transcribe recording.' },
          { status: 422 }
        );
      }

      transcriptId = transcribed.transcriptId || transcriptId;
      content = transcribed.content;
      plainText = transcribed.plainText || parseUtterancesToPlainText(content);
      recordingUrl = transcribed.recordingUrl || recordingUrl;
      objectId = transcribed.objectId || objectId;
      region = transcribed.region || region;
    }

    let analysis = existingAnalysis;
    if ((mode === 'analyze' || mode === 'both') && plainText) {
      const analyzed = await analyzeTranscript({
        leadId: recordId || '',
        transcriptId: transcriptId || '',
        transcriptContent: plainText,
      });

      if (analyzed.error) {
        return NextResponse.json(
          { success: false, message: analyzed.error, transcriptId, content, plainText, recordingUrl },
          { status: 500 }
        );
      }

      analysis = analyzed.analysis;

      // Persist summary on activity/callLogs or unassigned_calls as well
      const aiSummaryNotes = formatAiCallSummaryNotes(analysis);
      if (recordId && collectionType && callId) {
        const actCollection = collectionType === 'tickets' ? 'callLogs' : 'activity';
        const actSnap = await db
          .collection(collectionType)
          .doc(recordId)
          .collection(actCollection)
          .where('callId', '==', callId)
          .limit(1)
          .get();
        if (!actSnap.empty) {
          await actSnap.docs[0].ref.set(
            {
              transcriptAnalysis: analysis,
              aiSummaryNotes,
              transcriptSummary: analysis.summary || plainText.slice(0, 500),
            },
            { merge: true }
          );
        }
      } else if (callId) {
        const uSnap = await db
          .collection('unassigned_calls')
          .where('callId', '==', callId)
          .limit(1)
          .get();
        if (!uSnap.empty) {
          const triage = deriveUnassignedTriageTag(analysis, plainText);
          await uSnap.docs[0].ref.set(
            {
              transcriptAnalysis: analysis,
              aiSummaryNotes,
              transcriptSummary: analysis.summary || plainText.slice(0, 500),
              aiTriageTag: triage.tag,
              aiTriageLabel: triage.label,
            },
            { merge: true }
          );
        }
      }
    }

    let utterances: any[] = [];
    if (content) {
      try {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed)) utterances = parsed;
      } catch {
        // ignore
      }
    }

    return NextResponse.json({
      success: true,
      recordingUrl,
      objectId,
      region,
      transcriptId,
      content,
      plainText,
      utterances,
      analysis,
    });
  } catch (error: any) {
    console.error('[8x8 Transcribe & Analyze API] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
