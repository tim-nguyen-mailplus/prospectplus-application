import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { fetchTelcodeCallsInRange, getTelcodeApiKey } from '@/services/telephony/telcode-provider';
import type { Transcript, TranscriptAnalysis } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function mapAnalysis(rawAnalysis: any, fallbackSummary?: string): TranscriptAnalysis | undefined {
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

function toUtterancesJson(rawTranscript: unknown, authorName: string, fallbackSummary?: string): string {
  if (Array.isArray(rawTranscript) && rawTranscript.length > 0) {
    const mapped = rawTranscript
      .map((item: any) => {
        const speaker = String(item?.speaker || item?.role || item?.participant || 'Speaker');
        const text = String(item?.text || item?.content || item?.transcript || '').trim();
        const speakerLower = speaker.toLowerCase();
        const isInternal =
          item?.participant_type === 'internal' ||
          speakerLower.includes('agent') ||
          speakerLower.includes('rep') ||
          speakerLower.includes('staff') ||
          speakerLower === authorName.toLowerCase();
        return {
          speaker,
          text,
          participant_type: isInternal ? 'internal' : 'external',
        };
      })
      .filter((u) => u.text.length > 0);
    if (mapped.length > 0) return JSON.stringify(mapped);
  }
  if (typeof rawTranscript === 'string' && rawTranscript.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawTranscript);
      if (Array.isArray(parsed)) return JSON.stringify(parsed);
    } catch {
      // plain text transcript
    }
    return JSON.stringify([
      {
        speaker: 'Transcript',
        text: rawTranscript.trim(),
        participant_type: 'external',
      },
    ]);
  }
  if (fallbackSummary && fallbackSummary.trim()) {
    return JSON.stringify([
      {
        speaker: 'Call Summary',
        text: fallbackSummary.trim(),
        participant_type: 'external',
      },
    ]);
  }
  return '[]';
}

const TELCODE_DISABLED = true;

export async function GET(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.', transcripts: [] },
      { status: 410 }
    );
  }

  const { errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const settings = await getTelephonySettingsServer();
    if (settings.telcode?.enabled === false) {
      return NextResponse.json({ success: true, transcripts: [] });
    }

    const telcodeApiKey = (settings.telcode?.apiKey || getTelcodeApiKey() || '').trim();
    const telcodeConfigured = Boolean(telcodeApiKey);
    const now = Date.now();
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

    const [actSnap, unassignedSnap, apiCalls] = await Promise.all([
      db
        .collectionGroup('activity')
        .where('type', '==', 'Call')
        .orderBy('date', 'desc')
        .limit(400)
        .get()
        .catch(() => null),
      db
        .collection('unassigned_calls')
        .where('telephonyProvider', '==', 'telcode')
        .get()
        .catch(() => null),
      telcodeConfigured
        ? fetchTelcodeCallsInRange(thirtyDaysAgo, now, telcodeApiKey, settings.telcode?.baseUrl).catch(() => [])
        : Promise.resolve([]),
    ]);

    const byCallId = new Map<string, Transcript>();

    const ingestFirestoreDoc = (d: Record<string, any>, docId: string) => {
      if (d.telephonyProvider !== 'telcode') return;
      const callId = String(d.callId || docId.replace(/^telcode_/, '') || '').trim();
      if (!callId) return;

      const rawPayload = d.rawTelcodePayload?.data?.call || d.rawTelcodePayload?.data || d.rawTelcodePayload || {};
      const rawTranscript =
        d.transcriptUtterances ||
        d.transcript ||
        rawPayload.transcript ||
        rawPayload.transcription ||
        rawPayload.utterances;
      const summary = String(d.telcodeAnalysis?.summary || rawPayload.summary || rawPayload.ai_summary || '').trim();
      const recordingUrl = d.recordingUrl || rawPayload.recording_url || undefined;

      // Include any Telcode call that has transcript, summary, analysis, or recording
      if (!rawTranscript && !summary && !d.telcodeAnalysis && !recordingUrl && !d.telcodeRecordingId) {
        return;
      }

      const author = String(d.author || rawPayload.user?.name || rawPayload.agent_name || 'Telcode');
      const content = toUtterancesJson(rawTranscript, author, summary);
      const analysis = mapAnalysis(d.telcodeAnalysis || rawPayload.analysis, summary);

      const item: Transcript = {
        id: `telcode_${callId}`,
        callId,
        date: d.date || rawPayload.started_at || new Date().toISOString(),
        author,
        content,
        phoneNumber: d.phoneNumber || rawPayload.from || rawPayload.to || '',
        ...(recordingUrl ? { recordingUrl } : {}),
        telephonyProvider: 'telcode',
        ...(analysis ? { analysis } : {}),
      };

      if (!byCallId.has(callId)) {
        byCallId.set(callId, item);
      }
    };

    if (actSnap) {
      for (const docSnap of actSnap.docs) {
        ingestFirestoreDoc(docSnap.data(), docSnap.id);
      }
    }
    if (unassignedSnap) {
      for (const docSnap of unassignedSnap.docs) {
        ingestFirestoreDoc(docSnap.data(), docSnap.id);
      }
    }

    for (const call of apiCalls) {
      const callId = String(call.call_id || call.id || '').trim();
      if (!callId || byCallId.has(callId)) continue;

      const hasContent = Boolean(call.transcript || call.summary || call.recording_url);
      if (!hasContent) continue;

      const dir = String(call.direction || '').toLowerCase().includes('out') ? 'outbound' : 'inbound';
      const phoneNumber = dir === 'outbound'
        ? (call.to || call.callee_number || '')
        : (call.from || call.caller_number || '');
      const author = String(call.agent_name || 'Telcode');
      const content = toUtterancesJson(call.transcript, author, call.summary);
      const analysis = mapAnalysis(undefined, call.summary);

      byCallId.set(callId, {
        id: `telcode_${callId}`,
        callId,
        date: call.started_at || new Date().toISOString(),
        author,
        content,
        phoneNumber,
        ...(call.recording_url ? { recordingUrl: call.recording_url } : {}),
        telephonyProvider: 'telcode',
        ...(analysis ? { analysis } : {}),
      });
    }

    const transcripts = Array.from(byCallId.values()).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    return NextResponse.json({ success: true, transcripts });
  } catch (error: any) {
    console.error('[Telcode Transcripts API] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch Telcode transcripts' },
      { status: 500 }
    );
  }
}
