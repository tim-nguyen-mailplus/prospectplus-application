import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireSurveyManager } from '@/lib/survey-server';
import { SurveyDocument, SurveyInvite, SurveyResponseDocument } from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { surveyId } = await context.params;
    const surveyRef = db.collection('surveys').doc(surveyId);
    const [surveyDoc, responsesSnap, invitesSnap] = await Promise.all([
      surveyRef.get(),
      db.collection('survey_responses').where('surveyId', '==', surveyId).get(),
      db.collection('survey_invites').where('surveyId', '==', surveyId).get(),
    ]);

    if (!surveyDoc.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const survey: SurveyDocument = {
      id: surveyDoc.id,
      ...(surveyDoc.data() as Omit<SurveyDocument, 'id'>),
    };

    const responses: SurveyResponseDocument[] = responsesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyResponseDocument, 'id'>) }))
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));

    const invites: SurveyInvite[] = invitesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyInvite, 'id'>) }))
      .sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));

    return NextResponse.json({
      success: true,
      survey,
      responses,
      invites,
      inviteCount: invitesSnap.size,
    });
  } catch (error: any) {
    console.error('[GET /api/marketing/surveys/[surveyId]] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to load survey details.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { surveyId } = await context.params;
    const surveyRef = db.collection('surveys').doc(surveyId);
    const existing = await surveyRef.get();
    if (!existing.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const body = await request.json();
    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (body.title !== undefined) updates.title = String(body.title).trim();
    if (body.description !== undefined) updates.description = String(body.description).trim();
    if (['draft', 'active', 'closed'].includes(body.status)) updates.status = body.status;
    if (['customers', 'leads', 'franchisees', 'all'].includes(body.targetAudience)) {
      updates.targetAudience = body.targetAudience;
    }
    if (Array.isArray(body.questions)) updates.questions = body.questions;
    if (Array.isArray(body.pages)) updates.pages = body.pages;
    if (body.thankYouTitle !== undefined) updates.thankYouTitle = String(body.thankYouTitle).trim();
    if (body.thankYouMessage !== undefined) updates.thankYouMessage = String(body.thankYouMessage).trim();
    if (typeof body.allowAnonymous === 'boolean') updates.allowAnonymous = body.allowAnonymous;
    if (body.closesAt !== undefined) updates.closesAt = body.closesAt ? String(body.closesAt).trim() : null;
    if (body.maxResponses !== undefined) {
      updates.maxResponses =
        typeof body.maxResponses === 'number' && body.maxResponses > 0 ? body.maxResponses : null;
    }
    if (typeof body.isTemplate === 'boolean') updates.isTemplate = body.isTemplate;
    if (typeof body.logToCrmTimeline === 'boolean') updates.logToCrmTimeline = body.logToCrmTimeline;
    if (body.detractorAlertEmail !== undefined) {
      updates.detractorAlertEmail = body.detractorAlertEmail
        ? String(body.detractorAlertEmail).trim()
        : null;
    }

    await surveyRef.update(updates);
    const updatedSnap = await surveyRef.get();

    return NextResponse.json({
      success: true,
      survey: { id: updatedSnap.id, ...updatedSnap.data() },
    });
  } catch (error: any) {
    console.error('[PATCH /api/marketing/surveys/[surveyId]] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to update survey.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { surveyId } = await context.params;
    const surveyRef = db.collection('surveys').doc(surveyId);
    const existing = await surveyRef.get();
    if (!existing.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    await surveyRef.delete();
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[DELETE /api/marketing/surveys/[surveyId]] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to delete survey.' },
      { status: 500 }
    );
  }
}
