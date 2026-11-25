import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireSurveyManager } from '@/lib/survey-server';
import { SurveyDocument, SurveyQuestion, SurveyStatus, SurveyTargetAudience } from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(request: NextRequest) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const snap = await db.collection('surveys').orderBy('updatedAt', 'desc').get();
    const surveys: SurveyDocument[] = snap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<SurveyDocument, 'id'>),
    }));

    return NextResponse.json({ success: true, surveys });
  } catch (error: any) {
    console.error('[GET /api/marketing/surveys] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch surveys.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const title = String(body.title || '').trim();
    if (!title) {
      return NextResponse.json(
        { success: false, message: 'Survey title is required.' },
        { status: 400 }
      );
    }

    const questions: SurveyQuestion[] = Array.isArray(body.questions) ? body.questions : [];
    if (questions.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Please add at least one question to the survey.' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const targetAudience: SurveyTargetAudience = ['customers', 'leads', 'franchisees', 'all'].includes(body.targetAudience)
      ? body.targetAudience
      : 'customers';
    const status: SurveyStatus = ['draft', 'active', 'closed'].includes(body.status)
      ? body.status
      : 'active';

    const createdByName =
      auth.userProfile?.displayName ||
      `${auth.userProfile?.firstName || ''} ${auth.userProfile?.lastName || ''}`.trim() ||
      auth.email ||
      'Marketing User';

    const docData: Omit<SurveyDocument, 'id'> = {
      title,
      description: String(body.description || '').trim(),
      status,
      targetAudience,
      ...(Array.isArray(body.pages) && body.pages.length > 0 ? { pages: body.pages } : {}),
      questions,
      thankYouTitle: String(body.thankYouTitle || 'Thank you for your feedback!').trim(),
      thankYouMessage: String(
        body.thankYouMessage || 'Your response has been recorded. We appreciate your time!'
      ).trim(),
      allowAnonymous: body.allowAnonymous !== false,
      ...(body.closesAt ? { closesAt: String(body.closesAt).trim() } : {}),
      ...(typeof body.maxResponses === 'number' && body.maxResponses > 0
        ? { maxResponses: body.maxResponses }
        : {}),
      ...(typeof body.isTemplate === 'boolean' ? { isTemplate: body.isTemplate } : {}),
      logToCrmTimeline: body.logToCrmTimeline !== false,
      ...(body.detractorAlertEmail
        ? { detractorAlertEmail: String(body.detractorAlertEmail).trim() }
        : {}),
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

    const ref = await db.collection('surveys').add(docData);
    return NextResponse.json(
      { success: true, survey: { id: ref.id, ...docData } },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[POST /api/marketing/surveys] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to create survey.' },
      { status: 500 }
    );
  }
}
