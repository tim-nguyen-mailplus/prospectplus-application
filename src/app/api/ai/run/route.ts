import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { adminApp } from '@/lib/firebase-admin';

import { getUserCallTranscripts } from '@/ai/flows/get-user-call-transcripts-flow';
import { getLeadsTool } from '@/ai/flows/get-leads-tool';
import { analyzeCheckin } from '@/ai/flows/analyze-checkin-flow';
import { prospectWebsiteTool } from '@/ai/flows/prospect-website-tool';
import { scoreColdCall } from '@/ai/flows/score-cold-call';
import {
  discoverCompanyBranches,
  findCompanyWebsite,
} from '@/ai/flows/discover-multisite-branches-flow';
import { getCallTranscriptByCallId } from '@/ai/flows/get-call-transcript-flow';
import { analyzeTranscript } from '@/ai/flows/analyze-transcript-flow';
import { analyzeDebtCall } from '@/ai/flows/analyze-debt-call-flow';
import { generateNextBestAction } from '@/ai/flows/next-best-action';
import { gatherCompanyInsights } from '@/ai/flows/gather-company-insights';
import { analyzeBusinessCard } from '@/ai/flows/analyze-business-card';
import { generateMarketingAsset } from '@/ai/flows/generate-marketing-asset';
import { assessChurnRisk } from '@/ai/flows/assess-churn-risk-flow';
import { runCancellationRetentionCoach } from '@/ai/flows/cancellation-retention-coach-flow';

export const dynamic = 'force-dynamic';

type FlowHandler = (input: any) => Promise<any>;

const FLOW_HANDLERS: Record<string, FlowHandler> = {
  getUserCallTranscripts: (input) => getUserCallTranscripts(input),
  getLeadsTool: (input) => getLeadsTool(input),
  analyzeCheckin: (input) => analyzeCheckin(input),
  prospectWebsiteTool: (input) => prospectWebsiteTool(input),
  scoreColdCall: (input) => scoreColdCall(input),
  discoverCompanyBranches: (input) => discoverCompanyBranches(input),
  findCompanyWebsite: (input) =>
    findCompanyWebsite(input?.companyName ?? '', input?.companyEmail),
  getCallTranscriptByCallId: (input) => getCallTranscriptByCallId(input),
  analyzeTranscript: (input) => analyzeTranscript(input),
  analyzeDebtCall: (input) => analyzeDebtCall(input),
  generateNextBestAction: (input) => generateNextBestAction(input),
  gatherCompanyInsights: (input) => gatherCompanyInsights(input),
  analyzeBusinessCard: (input) => analyzeBusinessCard(input),
  generateMarketingAsset: (input) => generateMarketingAsset(input),
  assessChurnRisk: (input) => assessChurnRisk(input),
  runCancellationRetentionCoach: (input) => runCancellationRetentionCoach(input),
};

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
      await getAuth(adminApp).verifyIdToken(idToken);
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const flowName = typeof body?.flow === 'string' ? body.flow : '';
    const handler = FLOW_HANDLERS[flowName];

    if (!handler) {
      return NextResponse.json(
        { error: `Unknown or disallowed AI flow: ${flowName || '(empty)'}` },
        { status: 400 }
      );
    }

    const result = await handler(body?.input);
    return NextResponse.json({ result });
  } catch (error: any) {
    console.error('[api/ai/run] Flow execution error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal AI flow error' },
      { status: 500 }
    );
  }
}
