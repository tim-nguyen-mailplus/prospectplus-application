import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import {
  fetchTelcodeCall,
  fetchTelcodeRecordingAnalysis,
  fetchTelcodeTranscript,
  getTelcodeAudioProxyUrl,
} from '@/services/telephony/telcode-provider';
import { logTranscriptActivityServer } from '@/services/firebase-server';
import { analyzeTranscript } from '@/ai/flows/analyze-transcript-flow';
import type { TranscriptAnalysis } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

interface EnrichRequestBody {
  action?: 'fetch_media' | 'generate_summary';
  id?: string;
  callId?: string;
  matchedEntityType?: string;
  matchedEntityId?: string;
  phoneNumber?: string;
  date?: string;
  author?: string;
  transcript?: string;
}

async function findCallDocRefs(
  callId: string,
  docId?: string,
  matchedEntityType?: string,
  matchedEntityId?: string
): Promise<FirebaseFirestore.DocumentReference[]> {
  const refs: FirebaseFirestore.DocumentReference[] = [];
  const seen = new Set<string>();
  const addRef = (ref: FirebaseFirestore.DocumentReference) => {
    if (!seen.has(ref.path)) {
      seen.add(ref.path);
      refs.push(ref);
    }
  };

  if (
    docId &&
    matchedEntityId &&
    (matchedEntityType === 'leads' || matchedEntityType === 'companies' || matchedEntityType === 'franchisees')
  ) {
    const directRef = db.collection(matchedEntityType).doc(matchedEntityId).collection('activity').doc(docId);
    const snap = await directRef.get().catch(() => null);
    if (snap?.exists) addRef(directRef);
  }

  const unassignedRef = db.collection('unassigned_calls').doc(`telcode_${callId}`);
  const unassignedSnap = await unassignedRef.get().catch(() => null);
  if (unassignedSnap?.exists) addRef(unassignedRef);

  if (docId && docId !== `telcode_${callId}`) {
    const unassignedByIdRef = db.collection('unassigned_calls').doc(docId);
    const snap = await unassignedByIdRef.get().catch(() => null);
    if (snap?.exists) addRef(unassignedByIdRef);
  }

  const actSnap = await db
    .collectionGroup('activity')
    .where('callId', '==', callId)
    .limit(10)
    .get()
    .catch(() => null);
  actSnap?.docs.forEach((d) => {
    if (d.data()?.telephonyProvider === 'telcode' || d.data()?.type === 'Call') {
      addRef(d.ref);
    }
  });

  return refs;
}

function mapTelcodeAnalysis(rawAnalysis: any, fallbackSummary?: string): TranscriptAnalysis | undefined {
  if (!rawAnalysis && !fallbackSummary) return undefined;
  const summary = String(rawAnalysis?.summary || fallbackSummary || '').trim();
  if (!summary && !rawAnalysis?.action_items?.length) return undefined;

  const overall = rawAnalysis?.sentiment?.overall;
  let sentiment: 'Positive' | 'Negative' | 'Neutral' = 'Neutral';
  if (typeof overall === 'number') {
    if (overall > 0.2) sentiment = 'Positive';
    else if (overall < -0.2) sentiment = 'Negative';
  } else if (typeof rawAnalysis?.sentiment === 'string') {
    const s = rawAnalysis.sentiment.toLowerCase();
    if (s.includes('pos')) sentiment = 'Positive';
    else if (s.includes('neg')) sentiment = 'Negative';
  }

  return {
    summary: summary || 'Telcode AI call analysis',
    sentiment,
    actionItems: Array.isArray(rawAnalysis?.action_items) ? rawAnalysis.action_items.map(String) : [],
    keyTopics: Array.isArray(rawAnalysis?.objections)
      ? rawAnalysis.objections.map((o: any) => (typeof o === 'string' ? o : o?.topic || o?.name || '')).filter(Boolean)
      : [],
  };
}

const TELCODE_DISABLED = true;

export async function POST(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json().catch(() => ({}))) as EnrichRequestBody;
    const action = body.action || 'fetch_media';
    const callId = String(body.callId || '').trim();

    if (!callId) {
      return NextResponse.json({ success: false, error: 'Missing callId' }, { status: 400 });
    }

    const settings = await getTelephonySettingsServer().catch(() => null);
    const apiKey = settings?.telcode?.apiKey;
    const baseUrl = settings?.telcode?.baseUrl;

    const docRefs = await findCallDocRefs(callId, body.id, body.matchedEntityType, body.matchedEntityId);
    const primarySnap = docRefs.length > 0 ? await docRefs[0].get().catch(() => null) : null;
    const existingData = primarySnap?.data() || {};

    let recordingId: string | number | undefined = existingData.telcodeRecordingId;
    let recordingUrl: string | undefined = existingData.recordingUrl;
    let transcriptText: string = String(existingData.transcript || body.transcript || '').trim();
    let summary: string = String(existingData.transcriptSummary || '').trim();
    let telcodeAnalysis: any = existingData.telcodeAnalysis || null;
    let utterances: Array<{ speaker: string; text: string; participant_type: 'internal' | 'external' }> = Array.isArray(
      existingData.transcriptUtterances
    )
      ? existingData.transcriptUtterances
      : [];

    const phoneHint = body.phoneNumber || existingData.phoneNumber;
    const dateHint = body.date || existingData.date;

    // 1. Fetch recording, transcript, and Telcode analysis from Telcode API
    if (action === 'fetch_media' || !transcriptText) {
      const [fetched, callRecord] = await Promise.all([
        fetchTelcodeTranscript(callId, apiKey, baseUrl, {
          recordingId,
          phoneNumber: phoneHint,
          callDate: dateHint,
        }),
        fetchTelcodeCall(callId, apiKey, baseUrl).catch(() => null),
      ]);

      if (fetched.recordingId && !recordingId) {
        recordingId = fetched.recordingId;
      }
      if (fetched.recordingUrl) {
        recordingUrl = fetched.recordingUrl;
      } else if (recordingId) {
        recordingUrl = getTelcodeAudioProxyUrl(recordingId);
      } else if (callRecord?.recording_url) {
        recordingUrl = callRecord.recording_url;
      }

      if (fetched.analysis && !telcodeAnalysis) {
        telcodeAnalysis = fetched.analysis;
      }
      if (fetched.summary && !summary) {
        summary = fetched.summary;
      }

      if (fetched.transcriptFound && fetched.utterances.length > 0) {
        utterances = fetched.utterances.map((u) => {
          const speakerLower = (u.speaker || '').toLowerCase();
          const isInternal =
            speakerLower.includes('agent') ||
            speakerLower.includes('rep') ||
            speakerLower.includes('staff') ||
            speakerLower === (body.author || '').toLowerCase();
          return {
            speaker: u.speaker || 'Speaker',
            text: u.text,
            participant_type: isInternal ? 'internal' : 'external',
          };
        });
        transcriptText =
          fetched.rawText?.trim() || utterances.map((u) => `${u.speaker}: ${u.text}`).join('\n');
      } else if (!transcriptText && callRecord?.transcript) {
        if (typeof callRecord.transcript === 'string') {
          transcriptText = callRecord.transcript.trim();
        } else if (Array.isArray(callRecord.transcript) && callRecord.transcript.length > 0) {
          utterances = callRecord.transcript.map((item: any) => ({
            speaker: String(item?.speaker || item?.role || 'Speaker'),
            text: String(item?.text || item?.content || '').trim(),
            participant_type: 'external' as const,
          }));
          transcriptText = utterances.map((u) => `${u.speaker}: ${u.text}`).join('\n');
        }
      }

      if (!summary && callRecord?.summary) {
        summary = String(callRecord.summary).trim();
      }
    }

    // 2. If user specifically requested AI Summary and we still don't have one:
    //    First check Telcode recording analysis, then fall back to Genkit analyzeTranscript
    if (action === 'generate_summary' && !summary) {
      if (recordingId && !telcodeAnalysis) {
        const analysisResp = await fetchTelcodeRecordingAnalysis(recordingId, apiKey, baseUrl).catch(() => null);
        if (analysisResp?.analysed && analysisResp.analysis) {
          telcodeAnalysis = analysisResp.analysis;
          if (analysisResp.analysis.summary) {
            summary = String(analysisResp.analysis.summary).trim();
          }
        }
      }

      if (!summary && transcriptText) {
        const aiResult = await analyzeTranscript({
          leadId: '',
          transcriptId: '',
          transcriptContent: transcriptText,
        });
        if (aiResult?.analysis?.summary) {
          summary = aiResult.analysis.summary.trim();
          telcodeAnalysis = {
            summary,
            sentiment: aiResult.analysis.sentiment,
            action_items: aiResult.analysis.actionItems || [],
            objections: aiResult.analysis.keyTopics || [],
          };
        } else if (aiResult?.error) {
          return NextResponse.json(
            { success: false, error: aiResult.error },
            { status: 500 }
          );
        }
      }

      if (!summary && !transcriptText) {
        return NextResponse.json(
          {
            success: false,
            error: 'No transcript or Telcode AI summary is available for this call yet.',
          },
          { status: 404 }
        );
      }
    }

    // 3. Persist any newly discovered recording, transcript, or summary back to Firestore
    const patch: Record<string, any> = {};
    if (recordingUrl && recordingUrl !== existingData.recordingUrl) patch.recordingUrl = recordingUrl;
    if (recordingId && recordingId !== existingData.telcodeRecordingId) patch.telcodeRecordingId = recordingId;
    if (transcriptText && transcriptText !== existingData.transcript) patch.transcript = transcriptText;
    if (utterances.length > 0 && !existingData.transcriptUtterances?.length) {
      patch.transcriptUtterances = utterances;
    }
    if (summary && summary !== existingData.transcriptSummary) patch.transcriptSummary = summary;
    if (telcodeAnalysis && !existingData.telcodeAnalysis) patch.telcodeAnalysis = telcodeAnalysis;

    if (Object.keys(patch).length > 0 && docRefs.length > 0) {
      patch.updatedAt = new Date().toISOString();
      await Promise.all(docRefs.map((ref) => ref.set(patch, { merge: true }).catch(() => {})));
    }

    // Sync to Lead/Company transcripts subcollection if matched and transcript exists
    if (
      transcriptText &&
      (body.matchedEntityType === 'leads' || body.matchedEntityType === 'companies') &&
      body.matchedEntityId
    ) {
      const mappedAnalysis = mapTelcodeAnalysis(telcodeAnalysis, summary);
      await logTranscriptActivityServer(body.matchedEntityId, body.matchedEntityType, {
        content: JSON.stringify(
          utterances.length > 0
            ? utterances
            : [{ speaker: 'Transcript', text: transcriptText, participant_type: 'external' }]
        ),
        author: body.author || existingData.author || user.email || 'Telcode',
        callId,
        telephonyProvider: 'telcode',
        ...(recordingId ? { telcodeRecordingId: recordingId } : {}),
        ...(recordingUrl ? { recordingUrl } : {}),
        ...(phoneHint ? { phoneNumber: phoneHint } : {}),
        ...(dateHint ? { date: dateHint } : {}),
        ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      foundRecording: Boolean(recordingUrl),
      foundTranscript: Boolean(transcriptText),
      foundSummary: Boolean(summary),
      recordingUrl: recordingUrl || undefined,
      transcript: transcriptText || '',
      summary: summary || '',
    });
  } catch (error: any) {
    console.error('[Telcode Enrich API Error]', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to enrich Telcode call' },
      { status: 500 }
    );
  }
}
