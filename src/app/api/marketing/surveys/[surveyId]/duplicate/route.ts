import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireSurveyManager } from '@/lib/survey-server';
import { SurveyDocument } from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { surveyId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const asTemplate = Boolean(body.asTemplate);

    const sourceDoc = await db.collection('surveys').doc(surveyId).get();
    if (!sourceDoc.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const src = sourceDoc.data() as Omit<SurveyDocument, 'id'>;
    const now = new Date().toISOString();
    const createdByName =
      auth.userProfile?.displayName ||
      `${auth.userProfile?.firstName || ''} ${auth.userProfile?.lastName || ''}`.trim() ||
      auth.email ||
      'Marketing User';

    const copyData: Omit<SurveyDocument, 'id'> = {
      title: asTemplate ? `${src.title} (Template)` : `${src.title} (Copy)`,
      description: src.description || '',
      status: 'draft',
      targetAudience: src.targetAudience || 'customers',
      pages: src.pages ? [...src.pages] : undefined,
      questions: (src.questions || []).map((q) => ({ ...q })),
      thankYouTitle: src.thankYouTitle || 'Thank you for your feedback!',
      thankYouMessage: src.thankYouMessage || 'Your response has been recorded.',
      allowAnonymous: src.allowAnonymous !== false,
      isTemplate: asTemplate,
      logToCrmTimeline: src.logToCrmTimeline,
      detractorAlertEmail: src.detractorAlertEmail,
      createdBy: auth.uid,
      createdByName,
      createdByRole: auth.activeRole || auth.role,
      createdAt: now,
      updatedAt: now,
      stats: {
        totalSent: 0,
        totalEmailOpened: 0,
        totalSurveyOpened: 0,
        totalResponses: 0,
      },
    };

    const ref = await db.collection('surveys').add(copyData);
    return NextResponse.json(
      { success: true, survey: { id: ref.id, ...copyData } },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[POST /api/marketing/surveys/[surveyId]/duplicate] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to duplicate survey.' },
      { status: 500 }
    );
  }
}
