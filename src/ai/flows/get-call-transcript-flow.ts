/**
 * @fileOverview A Genkit flow for fetching call transcripts from AirCall.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { logTranscriptActivityServer } from '@/services/firebase-server';
import { fetchDialpadTranscript } from '@/services/telephony/dialpad-provider';
import { fetchTelcodeTranscript } from '@/services/telephony/telcode-provider';
import { fetch8x8CallDetails } from '@/services/telephony/eight-by-eight-provider';
import { transcribe8x8Recording } from '@/ai/flows/transcribe-8x8-recording-flow';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const GetTranscriptByCallIdInputSchema = z.object({
  callId: z.string().describe('The call ID to fetch the transcript for.'),
  leadId: z.string().describe('The ID of the lead to associate the transcript with.'),
  leadAuthor: z.string().describe('The author to associate with the logged note.'),
  provider: z.string().optional().describe('Telephony provider: "dialpad" or "aircall"'),
  collectionType: z.enum(['leads', 'companies']).optional(),
  skipRetry: z.boolean().optional().describe('Skip 404 retry sleeps for fast bulk fetching.'),
  callDate: z.string().optional(),
  caller: z.string().optional(),
  callee: z.string().optional(),
  durationSeconds: z.number().optional(),
});
export type GetTranscriptByCallIdInput = z.infer<typeof GetTranscriptByCallIdInputSchema>;

const GetTranscriptByCallIdOutputSchema = z.object({
  transcriptFound: z.boolean(),
  content: z.string().optional(),
  error: z.string().optional(),
  statusCode: z.number().optional(),
});
export type GetTranscriptByCallIdOutput = z.infer<typeof GetTranscriptByCallIdOutputSchema>;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const getCallTranscriptByCallIdFlow = ai.defineFlow(
  {
    name: 'getCallTranscriptByCallIdFlow',
    inputSchema: GetTranscriptByCallIdInputSchema,
    outputSchema: GetTranscriptByCallIdOutputSchema,
  },
  async ({ callId, leadId, leadAuthor, provider, collectionType, skipRetry, callDate, caller, callee, durationSeconds }) => {
    const targetCollection = collectionType || 'leads';

    // If provider is explicitly 8x8, fetch call details & transcript from 8x8 Work Analytics v2
    if (provider === '8x8') {
      const settings = await getTelephonySettingsServer().catch(() => null);
      const details = await fetch8x8CallDetails(callId, {
        pbxId: settings?.eightByEight?.pbxId,
        apiKey: settings?.eightByEight?.apiKey,
        apiSecret: settings?.eightByEight?.apiSecret,
      }).catch((err) => {
        console.warn('[getCallTranscriptFlow] fetch8x8CallDetails failed, falling back to Cloud Storage:', err?.message || err);
        return null;
      });
      if (details?.transcriptText) {
        const content = details.utterances?.length
          ? JSON.stringify(details.utterances)
          : JSON.stringify([{ speaker: leadAuthor || '8x8 Work', text: details.transcriptText, participant_type: 'external' }]);

        if (leadId) {
          await logTranscriptActivityServer(
            leadId,
            targetCollection,
            {
              callId,
              date: details.startTime || new Date().toISOString(),
              author: leadAuthor,
              content,
              recordingUrl: details.recordingUrl,
            }
          );
        }
        return { transcriptFound: true, content };
      }

      // Fallback: transcribe the 8x8 Cloud Storage recording via Gemini AI
      let objectIdHint: string | undefined;
      let regionHint: string | undefined;
      let callDateHint: string | undefined = details?.startTime || callDate;
      let recordingUrlHint: string | undefined = details?.recordingUrl;
      const callerHint = details?.caller || caller;
      const calleeHint = details?.callee || callee;
      const durationHint = details?.durationSeconds ?? durationSeconds;

      if (leadId) {
        try {
          const db = getFirestore(adminApp);
          const actSnap = await db
            .collection(targetCollection)
            .doc(leadId)
            .collection('activity')
            .where('callId', '==', callId)
            .limit(1)
            .get();
          if (!actSnap.empty) {
            const act = actSnap.docs[0].data() || {};
            objectIdHint = act.eightByEightRecordingObjectId || undefined;
            regionHint = act.eightByEightStorageRegion || undefined;
            callDateHint = callDateHint || act.date || undefined;
            recordingUrlHint = recordingUrlHint || act.recordingUrl || undefined;
          }
        } catch (err) {
          console.warn('[getCallTranscriptFlow] Failed to read 8x8 activity hints:', err);
        }
      }

      const transcribed = await transcribe8x8Recording({
        callId,
        objectId: objectIdHint,
        region: regionHint,
        recordId: leadId || undefined,
        collectionType: targetCollection,
        author: leadAuthor,
        callDate: callDateHint,
        recordingUrl: recordingUrlHint,
        caller: callerHint,
        callee: calleeHint,
        durationSeconds: durationHint,
      });

      if (transcribed.success && transcribed.content) {
        return { transcriptFound: true, content: transcribed.content };
      }

      return {
        transcriptFound: false,
        statusCode: 404,
        error: transcribed.error || 'Transcript not available for this 8x8 call yet.',
      };
    }

    // If provider is explicitly Telcode, fetch directly from Telcode API
    if (provider === 'telcode') {
      const settings = await getTelephonySettingsServer().catch(() => null);
      let recordingIdHint: string | number | undefined;
      let phoneNumberHint: string | undefined;
      let callDateHint: string | undefined;
      let activityDocRef: FirebaseFirestore.DocumentReference | undefined;

      if (leadId) {
        try {
          const db = getFirestore(adminApp);
          const actSnap = await db
            .collection(targetCollection)
            .doc(leadId)
            .collection('activity')
            .where('callId', '==', callId)
            .limit(1)
            .get();
          if (!actSnap.empty) {
            const actDoc = actSnap.docs[0];
            const actData = actDoc.data();
            activityDocRef = actDoc.ref;
            recordingIdHint = actData.telcodeRecordingId;
            phoneNumberHint = actData.phoneNumber;
            callDateHint = actData.date;
          }
        } catch (err) {
          console.warn('[getCallTranscriptByCallIdFlow] Failed to read Telcode activity hints:', err);
        }
      }

      const telcodeTranscript = await fetchTelcodeTranscript(
        callId,
        settings?.telcode?.apiKey,
        settings?.telcode?.baseUrl,
        {
          recordingId: recordingIdHint,
          phoneNumber: phoneNumberHint,
          callDate: callDateHint,
        }
      );

      if (telcodeTranscript?.utterances?.length) {
        const content = JSON.stringify(telcodeTranscript.utterances);
        const rawAnalysis = telcodeTranscript.analysis;
        const summaryText = telcodeTranscript.summary || rawAnalysis?.summary || '';
        const overallSentiment = rawAnalysis?.sentiment?.overall;
        const mappedAnalysis =
          rawAnalysis || summaryText
            ? {
                summary: summaryText || 'Telcode AI call analysis',
                sentiment: (typeof overallSentiment === 'number'
                  ? overallSentiment > 0.2
                    ? 'Positive'
                    : overallSentiment < -0.2
                      ? 'Negative'
                      : 'Neutral'
                  : 'Neutral') as 'Positive' | 'Negative' | 'Neutral',
                actionItems: Array.isArray(rawAnalysis?.action_items)
                  ? rawAnalysis.action_items.map(String)
                  : [],
                keyTopics: Array.isArray(rawAnalysis?.objections)
                  ? rawAnalysis.objections
                      .map((o: any) => (typeof o === 'string' ? o : o?.topic || o?.name || ''))
                      .filter(Boolean)
                  : [],
              }
            : undefined;

        if (leadId) {
          await logTranscriptActivityServer(leadId, targetCollection, {
            content,
            author: leadAuthor,
            callId: callId,
            telephonyProvider: 'telcode',
            ...(telcodeTranscript.recordingId ? { telcodeRecordingId: telcodeTranscript.recordingId } : {}),
            ...(telcodeTranscript.recordingUrl ? { recordingUrl: telcodeTranscript.recordingUrl } : {}),
            ...(phoneNumberHint ? { phoneNumber: phoneNumberHint } : {}),
            ...(callDateHint ? { date: callDateHint } : {}),
            ...(mappedAnalysis ? { analysis: mappedAnalysis } : {}),
          });
          if (activityDocRef) {
            const actPatch: Record<string, any> = {};
            if (telcodeTranscript.recordingId && !recordingIdHint) {
              actPatch.telcodeRecordingId = telcodeTranscript.recordingId;
            }
            if (telcodeTranscript.recordingUrl) {
              actPatch.recordingUrl = telcodeTranscript.recordingUrl;
            }
            if (rawAnalysis) {
              actPatch.telcodeAnalysis = rawAnalysis;
            }
            if (summaryText) {
              actPatch.transcriptSummary = summaryText;
            }
            if (Object.keys(actPatch).length > 0) {
              await activityDocRef.set(actPatch, { merge: true }).catch(() => {});
            }
          }
        }
        return { transcriptFound: true, content };
      }
      return { transcriptFound: false, error: 'No transcript content found in Telcode for this call.' };
    }

    // If provider is explicitly Dialpad, fetch directly from Dialpad API
    if (provider === 'dialpad') {
      const dialpadTranscript = await fetchDialpadTranscript(callId);
      if (dialpadTranscript?.utterances?.length) {
        const content = JSON.stringify(dialpadTranscript.utterances);
        if (leadId) {
          await logTranscriptActivityServer(leadId, targetCollection, {
            content,
            author: leadAuthor,
            callId: callId,
          });
        }
        return { transcriptFound: true, content };
      }
      return { transcriptFound: false, error: 'No transcript content found in Dialpad for this call.' };
    }

    // AirCall licenses have been suspended; try Dialpad fallback if provider wasn't explicitly specified, otherwise return suspended error.
    const dialpadTranscript = await fetchDialpadTranscript(callId);
    if (dialpadTranscript?.utterances?.length) {
      const content = JSON.stringify(dialpadTranscript.utterances);
      if (leadId) {
        await logTranscriptActivityServer(leadId, targetCollection, {
          content,
          author: leadAuthor,
          callId: callId,
        });
      }
      return { transcriptFound: true, content };
    }
    return { transcriptFound: false, error: 'AirCall integration has been suspended.' };

    /* Legacy AirCall transcript fetch disabled — AirCall licenses suspended:
    const apiId = process.env.AIRCALL_API_ID || process.env.NEXT_PUBLIC_AIRCALL_API_ID;
    const apiToken = process.env.AIRCALL_API_TOKEN || process.env.NEXT_PUBLIC_AIRCALL_API_TOKEN;

    if (!apiId || !apiToken) {
      // Fallback: try Dialpad in case this was a Dialpad call
      const dialpadTranscript = await fetchDialpadTranscript(callId);
      if (dialpadTranscript?.utterances?.length) {
        const content = JSON.stringify(dialpadTranscript.utterances);
        if (leadId) {
          await logTranscriptActivityServer(leadId, targetCollection, {
            content,
            author: leadAuthor,
            callId: callId,
          });
        }
        return { transcriptFound: true, content };
      }
      return { transcriptFound: false, error: 'AirCall credentials missing.' };
    }

    const url = `https://api.aircall.io/v1/calls/${callId}/transcription`;
    const callUrl = `https://api.aircall.io/v1/calls/${callId}`;
    const credentials = Buffer.from(`${apiId}:${apiToken}`).toString('base64');
    const headers = { 'Authorization': `Basic ${credentials}` };
    
    const maxAttempts = skipRetry ? 1 : 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        let response = await fetch(url, { headers });

        if (response.status === 404) {
            if (attempt < maxAttempts) {
                await sleep(3000);
                continue;
            }
        }

        // If direct /transcription endpoint returns 403 or other error, try fallback to call details endpoint /v1/calls/{id}
        if (!response.ok && (response.status === 403 || response.status === 404)) {
            const fallbackResp = await fetch(callUrl, { headers });
            if (fallbackResp.ok) {
                const fallbackData = await fallbackResp.json() as any;
                const fallbackUtterances = 
                    fallbackData?.call?.transcription?.content?.utterances || 
                    fallbackData?.call?.transcription?.utterances || 
                    fallbackData?.call?.utterances;

                if (fallbackUtterances?.length) {
                    const content = JSON.stringify(fallbackUtterances);
                    if (leadId) {
                        await logTranscriptActivityServer(leadId, targetCollection, {
                            content,
                            author: leadAuthor,
                            callId: callId
                        });
                    }
                    return { transcriptFound: true, content };
                }
            }
        }
        
        if (!response.ok) {
            const errText = await response.text();
            console.error(`[AirCall API Error] status=${response.status} body=${errText}`);

            if (response.status === 403) {
                return { 
                    transcriptFound: false, 
                    statusCode: 403,
                    error: 'AirCall AI / Transcriptions is not enabled on your AirCall account plan. Please contact your AirCall administrator to enable AirCall AI.' 
                };
            }
            if (response.status === 401) {
                return { 
                    transcriptFound: false, 
                    statusCode: 401,
                    error: 'AirCall authentication failed (401). Please check your API ID and Token credentials.' 
                };
            }
            if (response.status === 429) {
                return { 
                    transcriptFound: false, 
                    statusCode: 429,
                    error: 'AirCall API rate limit exceeded (429). Please try again in a few moments.' 
                };
            }

            return { transcriptFound: false, statusCode: response.status, error: `AirCall API error (status ${response.status}).` };
        }

        const data = await response.json() as any;
        const utterances = data?.transcription?.content?.utterances || data?.transcription?.utterances || data?.utterances;
        
        if (utterances?.length) {
            const content = JSON.stringify(utterances);
            // Using the Server Service exclusively to prevent environment boundary errors
            if (leadId) {
                await logTranscriptActivityServer(leadId, targetCollection, {
                    content,
                    author: leadAuthor,
                    callId: callId
                });
            }
            return { transcriptFound: true, content };
        } else {
            return { transcriptFound: false, error: 'No transcript content found for this call in AirCall.' };
        }
      } catch (error: any) {
        if (attempt < 3) await sleep(3000);
      }
    }
    
    return { transcriptFound: false, error: 'Transcript not available in AirCall.' };
    */
  }
);


export async function getCallTranscriptByCallId(input: GetTranscriptByCallIdInput): Promise<GetTranscriptByCallIdOutput> {
    try {
        const cleanInput = {
            callId: String(input.callId || ''),
            leadId: String(input.leadId || ''),
            leadAuthor: String(input.leadAuthor || ''),
            provider: input.provider ? String(input.provider) : undefined,
            collectionType: input.collectionType || 'leads',
            skipRetry: Boolean(input.skipRetry),
        };
        const result = await getCallTranscriptByCallIdFlow(cleanInput);
        return result ?? { transcriptFound: false, error: 'No response returned from server.' };
    } catch (error: any) {
        console.error("Error in getCallTranscriptByCallId Server Action:", error);
        return {
            transcriptFound: false,
            error: error?.message || 'Failed to fetch call transcript.'
        };
    }
}

