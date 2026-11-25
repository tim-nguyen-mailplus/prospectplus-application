import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { ai } from '@/ai/genkit';
import { z } from 'zod';
import { requireSurveyManager } from '@/lib/survey-server';
import { SurveyDocument, SurveyResponseDocument } from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const SurveyAiSummarySchema = z.object({
  overallSentiment: z.enum(['Positive', 'Mixed', 'Negative']),
  executiveSummary: z.string(),
  keyThemes: z.array(
    z.object({
      theme: z.string(),
      mentions: z.string(),
      summary: z.string(),
    })
  ),
  topConcerns: z.array(z.string()),
  recommendedActions: z.array(z.string()),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { surveyId } = await context.params;
    const [surveyDoc, responsesSnap] = await Promise.all([
      db.collection('surveys').doc(surveyId).get(),
      db.collection('survey_responses').where('surveyId', '==', surveyId).get(),
    ]);

    if (!surveyDoc.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const survey = { id: surveyDoc.id, ...(surveyDoc.data() as Omit<SurveyDocument, 'id'>) };
    const responses: SurveyResponseDocument[] = responsesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SurveyResponseDocument, 'id'>),
    }));

    if (responses.length === 0) {
      return NextResponse.json(
        { success: false, message: 'At least one survey response is needed to generate an AI summary.' },
        { status: 400 }
      );
    }

    const formattedResponses = responses.slice(0, 120).map((r, idx) => {
      const qa = (survey.questions || [])
        .map((q) => {
          const val = r.answers?.[q.id];
          if (val === undefined || val === null || val === '') return null;
          const strVal =
            typeof val === 'object' && !Array.isArray(val)
              ? JSON.stringify(val)
              : Array.isArray(val)
                ? val.join(', ')
                : String(val);
          return `  - ${q.title}: ${strVal}`;
        })
        .filter(Boolean)
        .join('\n');
      return `Respondent #${idx + 1} (${r.recipientType}${
        r.franchiseeName ? `, ${r.franchiseeName}` : ''
      }):\n${qa}`;
    });

    const prompt = `You are a senior marketing and operations analyst at MailPlus Australia.
Analyze the following survey responses for "${survey.title}" (${responses.length} total responses).

Questions & Responses:
${formattedResponses.join('\n\n')}

Provide:
1. overallSentiment ("Positive", "Mixed", or "Negative")
2. A concise 2-3 sentence executiveSummary
3. keyThemes (up to 5 recurring themes with approximate mention counts and summaries)
4. topConcerns (up to 4 risks, blockers, or negative feedback points)
5. recommendedActions (up to 4 concrete next steps for the MailPlus Marketing/Operations team)`;

    const { output } = await ai.generate({
      prompt,
      output: { schema: SurveyAiSummarySchema },
    });

    if (!output) {
      throw new Error('AI did not return a structured summary.');
    }

    return NextResponse.json({ success: true, summary: output });
  } catch (error: any) {
    console.error('[POST /api/marketing/surveys/[surveyId]/ai-summary] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to generate AI summary.' },
      { status: 500 }
    );
  }
}
