/**
 * @fileOverview A Genkit multimodal flow for transcribing an 8x8 Work call recording
 * fetched from 8x8 Cloud Storage v3 and saving the resulting transcript to Firestore.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { logTranscriptActivityServer } from '@/services/firebase-server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import {
  fetch8x8CallDetails,
  fetch8x8RecordingContent,
  find8x8RecordingForCall,
  get8x8AudioProxyUrl,
} from '@/services/telephony/eight-by-eight-provider';

const db = getFirestore(adminApp);

const MAX_INLINE_AUDIO_BYTES = 20 * 1024 * 1024; // 20 MB inline data URI limit

const UtteranceSchema = z.object({
  speaker: z.string().describe('Speaker label, e.g. "Rep" or "Customer".'),
  text: z.string().describe('Spoken dialogue for this turn.'),
  participant_type: z
    .enum(['internal', 'external'])
    .describe('"internal" for the MailPlus rep/agent, "external" for the customer/lead/prospect.'),
});

const TranscribeOutputSchema = z.object({
  utterances: z.array(UtteranceSchema).describe('Speaker-diarized transcript turns in chronological order.'),
  plainText: z.string().describe('Full plain-text transcript with speaker labels.'),
});

const VALID_COLLECTIONS = [
  'leads',
  'companies',
  'franchisees',
  'operators',
  'cs_requests',
  'accounts_enquiries',
  'tickets',
] as const;

export const Transcribe8x8RecordingInputSchema = z.object({
  callId: z.string(),
  objectId: z.string().optional(),
  region: z.string().optional(),
  recordId: z.string().optional(),
  collectionType: z.enum(VALID_COLLECTIONS).optional(),
  author: z.string().optional(),
  callDate: z.string().optional(),
  recordingUrl: z.string().optional(),
  phoneNumber: z.string().optional(),
  caller: z.string().optional(),
  callee: z.string().optional(),
  durationSeconds: z.number().optional(),
});
export type Transcribe8x8RecordingInput = z.infer<typeof Transcribe8x8RecordingInputSchema>;

export interface Transcribe8x8RecordingResult {
  success: boolean;
  transcriptId?: string;
  content?: string;
  plainText?: string;
  utterances?: Array<{ speaker: string; text: string; participant_type: 'internal' | 'external' }>;
  recordingUrl?: string;
  objectId?: string;
  region?: string;
  error?: string;
}

const transcribe8x8Prompt = ai.definePrompt({
  name: 'transcribe8x8RecordingPrompt',
  input: { schema: z.object({ audioDataUri: z.string(), author: z.string() }) },
  output: { schema: TranscribeOutputSchema },
  prompt: `You are an expert business call transcriptionist for MailPlus Australia.
Listen carefully to the following phone call recording and produce an accurate, speaker-diarized transcript.

Known MailPlus representative (internal): {{{author}}}

Audio Recording:
{{media url=audioDataUri}}

Instructions:
1. Transcribe all spoken words accurately in Australian English context.
2. Separate turns cleanly into chronological utterances with:
   - speaker: Use the rep's name ("{{{author}}}" or "Rep") for the internal caller/agent, and "Customer" (or their spoken name if stated) for the external party.
   - participant_type: "internal" for the MailPlus rep, "external" for the customer/prospect.
3. Also provide plainText as "Speaker: text" lines joined by newlines.
4. If the audio is silent or unintelligible, return a single utterance noting "[No speech detected]" and plainText "[No speech detected]".

Return valid JSON matching the schema.`,
});

export const transcribe8x8RecordingFlow = ai.defineFlow(
  {
    name: 'transcribe8x8RecordingFlow',
    inputSchema: Transcribe8x8RecordingInputSchema,
    outputSchema: z.object({
      success: z.boolean(),
      transcriptId: z.string().optional(),
      content: z.string().optional(),
      plainText: z.string().optional(),
      recordingUrl: z.string().optional(),
      objectId: z.string().optional(),
      region: z.string().optional(),
      error: z.string().optional(),
    }),
  },
  async (input): Promise<Transcribe8x8RecordingResult> => {
    try {
      const settings = await getTelephonySettingsServer().catch(() => null);
      const cfg = {
        pbxId: settings?.eightByEight?.pbxId,
        apiKey: settings?.eightByEight?.apiKey,
        apiSecret: settings?.eightByEight?.apiSecret,
        storageRegion: input.region || settings?.eightByEight?.storageRegion,
      };

      let objectId = input.objectId?.trim();
      let region = (input.region || cfg.storageRegion || 'ap').trim() || 'ap';
      let resolvedPhone = input.phoneNumber?.trim() || input.callee?.trim() || input.caller?.trim() || undefined;

      if (!objectId) {
        let startTime = input.callDate;
        let caller = input.caller;
        let callee = input.callee;
        let durationSeconds = input.durationSeconds;

        if (input.callId && (!caller || !callee || durationSeconds == null || !startTime)) {
          const details = await fetch8x8CallDetails(input.callId, cfg).catch(() => null);
          if (details) {
            startTime = startTime || details.startTime;
            caller = caller || details.caller;
            callee = callee || details.callee;
            resolvedPhone = resolvedPhone || details.callee || details.caller || undefined;
            durationSeconds = durationSeconds ?? details.durationSeconds;
            if (details.recordingUrl?.includes('/api/8x8/recordings/')) {
              const m = details.recordingUrl.match(/\/api\/8x8\/recordings\/([^/?]+)\/audio/);
              if (m?.[1]) objectId = decodeURIComponent(m[1]);
            }
          }
        }

        if (!objectId) {
          const match = await find8x8RecordingForCall(
            { callId: input.callId, startTime, caller, callee, durationSeconds },
            cfg
          );
          if (!match?.objectId) {
            return { success: false, error: 'No 8x8 recording object found for this call.' };
          }
          objectId = match.objectId;
          region = match.region;
        }
      }

      const { response, contentType } = await fetch8x8RecordingContent(objectId, region, cfg);
      const arrayBuf = await response.arrayBuffer();
      if (arrayBuf.byteLength === 0) {
        return { success: false, error: '8x8 recording audio is empty.' };
      }
      if (arrayBuf.byteLength > MAX_INLINE_AUDIO_BYTES) {
        return {
          success: false,
          error: `Recording exceeds 20 MB inline transcription limit (${Math.round(arrayBuf.byteLength / (1024 * 1024))} MB).`,
        };
      }

      const mimeType = contentType.split(';')[0].trim() || 'audio/mpeg';
      const audioDataUri = `data:${mimeType};base64,${Buffer.from(arrayBuf).toString('base64')}`;
      const author = input.author?.trim() || 'MailPlus Rep';

      const { output } = await transcribe8x8Prompt({ audioDataUri, author });
      if (!output) {
        return { success: false, error: 'AI failed to transcribe the recording.' };
      }

      const utterances = output.utterances?.length
        ? output.utterances
        : [{ speaker: author, text: output.plainText || '[No speech detected]', participant_type: 'internal' as const }];
      const content = JSON.stringify(utterances);
      const plainText =
        output.plainText?.trim() ||
        utterances.map((u) => `${u.speaker}: ${u.text}`).join('\n');
      const recordingUrl = input.recordingUrl || get8x8AudioProxyUrl(objectId, region);

      let transcriptId: string | undefined;
      if (input.recordId && input.collectionType) {
        // Check matching Call activity for a phoneNumber if we still don't have one
        const actCollection = input.collectionType === 'tickets' ? 'callLogs' : 'activity';
        const actSnap = await db
          .collection(input.collectionType)
          .doc(input.recordId)
          .collection(actCollection)
          .where('callId', '==', input.callId)
          .limit(1)
          .get();

        if (!resolvedPhone && !actSnap.empty) {
          const actPhone = actSnap.docs[0].data()?.phoneNumber;
          if (typeof actPhone === 'string' && actPhone.trim()) {
            resolvedPhone = actPhone.trim();
          }
        }

        transcriptId = await logTranscriptActivityServer(
          input.recordId,
          input.collectionType,
          {
            callId: input.callId,
            date: input.callDate || new Date().toISOString(),
            author,
            content,
            recordingUrl,
            ...(resolvedPhone ? { phoneNumber: resolvedPhone } : {}),
            telephonyProvider: '8x8',
            eightByEightRecordingObjectId: objectId,
            eightByEightStorageRegion: region,
          }
        );

        // Also update the matching Call activity with transcriptSummary & recording metadata
        if (!actSnap.empty) {
          await actSnap.docs[0].ref.set(
            {
              recordingUrl,
              eightByEightRecordingObjectId: objectId,
              eightByEightStorageRegion: region,
              transcriptSummary: plainText.slice(0, 500),
              telephonyStatus: 'completed',
            },
            { merge: true }
          );
        }
      } else {
        // Persist on unassigned_calls if this call is not yet linked to a CRM record
        const unassignedSnap = await db
          .collection('unassigned_calls')
          .where('callId', '==', input.callId)
          .limit(1)
          .get();
        if (!unassignedSnap.empty) {
          await unassignedSnap.docs[0].ref.set(
            {
              recordingUrl,
              eightByEightRecordingObjectId: objectId,
              eightByEightStorageRegion: region,
              transcriptContent: content,
              transcriptText: plainText,
              transcriptSummary: plainText.slice(0, 500),
              telephonyStatus: 'completed',
            },
            { merge: true }
          );
        }
      }

      return {
        success: true,
        transcriptId,
        content,
        plainText,
        utterances,
        recordingUrl,
        objectId,
        region,
      };
    } catch (error: any) {
      console.error('[Transcribe 8x8 Flow] Error:', error);
      return {
        success: false,
        error: error?.message || 'Failed to transcribe 8x8 recording.',
      };
    }
  }
);

export async function transcribe8x8Recording(
  input: Transcribe8x8RecordingInput
): Promise<Transcribe8x8RecordingResult> {
  return transcribe8x8RecordingFlow(input);
}
