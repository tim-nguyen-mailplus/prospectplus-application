'use client';

import { auth } from '@/lib/firebase';

export type AiFlowName =
  | 'getUserCallTranscripts'
  | 'getLeadsTool'
  | 'analyzeCheckin'
  | 'prospectWebsiteTool'
  | 'scoreColdCall'
  | 'discoverCompanyBranches'
  | 'findCompanyWebsite'
  | 'getCallTranscriptByCallId'
  | 'analyzeTranscript'
  | 'analyzeDebtCall'
  | 'generateNextBestAction'
  | 'gatherCompanyInsights'
  | 'analyzeBusinessCard'
  | 'generateMarketingAsset'
  | 'assessChurnRisk'
  | 'runCancellationRetentionCoach';

/**
 * Invokes an internal server-side AI flow via the authenticated `/api/ai/run` endpoint,
 * attaching the current Firebase user's ID token for server-side `verifyIdToken` verification.
 */
export async function invokeAiFlow<TOutput = any>(
  flow: AiFlowName,
  input?: unknown
): Promise<TOutput> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required: please sign in to run AI actions.');
  }

  const idToken = await user.getIdToken();
  const response = await fetch('/api/ai/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ flow, input }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `AI flow "${flow}" failed (${response.status})`);
  }

  return data.result as TOutput;
}
