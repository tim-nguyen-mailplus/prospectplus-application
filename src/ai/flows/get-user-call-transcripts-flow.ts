/**
 * @fileOverview A Genkit flow for fetching all call transcripts for a given AirCall user ID.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { findLeadByPhoneNumberServer, logTranscriptActivityServer } from '@/services/firebase-server';
import { fetchTelcodeCallsInRange, fetchTelcodeTranscript } from '@/services/telephony/telcode-provider';


const GetUserTranscriptsInputSchema = z.object({
  userDisplayName: z.string().describe('The display name of the user to fetch transcripts for.'),
  aircallUserId: z.string().optional().describe('The ID of the user in AirCall'),
  telcodeUserId: z.string().optional().describe('The ID of the user in Telcode'),
  provider: z.enum(['aircall', 'telcode']).optional(),
});
export type GetUserTranscriptsInput = z.infer<typeof GetUserTranscriptsInputSchema>;

const GetUserTranscriptsOutputSchema = z.object({
  newTranscriptsCount: z.number(),
  error: z.string().optional(),
});
export type GetUserTranscriptsOutput = z.infer<typeof GetUserTranscriptsOutputSchema>;

export async function getUserCallTranscripts(input: GetUserTranscriptsInput): Promise<GetUserTranscriptsOutput> {
    return getUserCallTranscriptsFlow(input);
}

const getUserCallTranscriptsFlow = ai.defineFlow(
  {
    name: 'getUserCallTranscriptsFlow',
    inputSchema: GetUserTranscriptsInputSchema,
    outputSchema: GetUserTranscriptsOutputSchema,
  },
  async ({ userDisplayName, aircallUserId, telcodeUserId, provider }) => {
    let totalSyncedCount = 0;

    if (telcodeUserId || provider === 'telcode') {
      const now = Date.now();
      const calls = await fetchTelcodeCallsInRange(now - 14 * 24 * 60 * 60 * 1000, now);
      for (const call of calls) {
        if (telcodeUserId && call.agent_id && String(call.agent_id) !== String(telcodeUserId)) {
          continue;
        }
        const callId = String(call.call_id || call.id || '').trim();
        if (!callId) continue;

        const phoneNumber = call.direction === 'outbound'
          ? (call.to || call.callee_number || '')
          : (call.from || call.caller_number || '');

        let rawUtterances: any[] = [];
        let recordingUrl = call.recording_url;
        if (Array.isArray(call.transcript) && call.transcript.length > 0) {
          rawUtterances = call.transcript;
        } else if (typeof call.transcript === 'string' && call.transcript.trim()) {
          rawUtterances = [{ speaker: 'Transcript', text: call.transcript.trim(), participant_type: 'external' }];
        } else {
          const fetched = await fetchTelcodeTranscript(callId);
          if (fetched.transcriptFound && fetched.utterances.length > 0) {
            rawUtterances = fetched.utterances;
          }
          if (!recordingUrl && fetched.recordingUrl) {
            recordingUrl = fetched.recordingUrl;
          }
        }

        if (rawUtterances.length === 0) continue;

        const match = phoneNumber ? await findLeadByPhoneNumberServer(phoneNumber) : null;
        if (match) {
          await logTranscriptActivityServer(match.id, match.type, {
            content: JSON.stringify(rawUtterances),
            author: userDisplayName,
            callId,
            phoneNumber,
            date: call.started_at || undefined,
            ...(recordingUrl ? { recordingUrl } : {}),
            telephonyProvider: 'telcode',
          });
          totalSyncedCount++;
        }
      }
      if (provider === 'telcode' && !aircallUserId) {
        return { newTranscriptsCount: totalSyncedCount };
      }
    }

    // AirCall licenses have been suspended; return Telcode sync count directly.
    return { newTranscriptsCount: totalSyncedCount };

    /* Legacy AirCall user transcripts sync disabled — AirCall licenses suspended:
    if (!aircallUserId) {
      if (telcodeUserId) return { newTranscriptsCount: totalSyncedCount };
      return { newTranscriptsCount: 0, error: 'AirCall User ID missing.' };
    }
    const apiId = process.env.AIRCALL_API_ID || process.env.NEXT_PUBLIC_AIRCALL_API_ID;
    const apiToken = process.env.AIRCALL_API_TOKEN || process.env.NEXT_PUBLIC_AIRCALL_API_TOKEN;

    if (!apiId || !apiToken) return { newTranscriptsCount: 0, error: 'API credentials missing.' };

    const url = `https://api.aircall.io/v1/calls?order=desc&per_page=20&user_id=${aircallUserId}`;
    const credentials = Buffer.from(`${apiId}:${apiToken}`).toString('base64');
    
    try {
      const response = await fetch(url, {
        headers: { 'Authorization': `Basic ${credentials}` }
      });

      if (!response.ok) return { newTranscriptsCount: 0, error: `AirCall API error: ${response.status}` };

      const responseData = await response.json() as any;
      const allCalls = responseData?.calls || [];
      let count = 0;

      for (const call of allCalls) {
        if (call?.transcription?.content?.utterances) {
          const phoneNumber = call.raw_digits || call.phone_number?.e164;
          // Match lead using robust server-side phone algorithm
          const match = await findLeadByPhoneNumberServer(phoneNumber);
          
          if (match) {
             await logTranscriptActivityServer(match.id, match.type, {
                content: JSON.stringify(call.transcription.content.utterances),
                author: userDisplayName,
                callId: call.id.toString(),
                phoneNumber: phoneNumber
             });
             count++;
          }
        }
      }
      
      return { newTranscriptsCount: totalSyncedCount + count };

    } catch (error: any) {
      return { newTranscriptsCount: 0, error: error.message };
    }
    */
  }
);
