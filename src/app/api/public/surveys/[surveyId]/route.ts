import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { resolveOptionalSurveyAuthUser } from '@/lib/survey-server';
import { SurveyDocument, SurveyInvite } from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  try {
    const { surveyId } = await context.params;
    const { searchParams } = new URL(request.url);
    const token = (searchParams.get('t') || '').trim();

    const surveyDoc = await db.collection('surveys').doc(surveyId).get();
    if (!surveyDoc.exists) {
      return NextResponse.json(
        { success: false, message: 'Survey not found.' },
        { status: 404 }
      );
    }

    const surveyData = surveyDoc.data() as Omit<SurveyDocument, 'id'>;
    if (surveyData.status !== 'active') {
      return NextResponse.json(
        {
          success: false,
          closed: true,
          message:
            surveyData.status === 'closed'
              ? 'This survey is now closed and no longer accepting responses.'
              : 'This survey is not yet published.',
        },
        { status: 403 }
      );
    }

    if (surveyData.closesAt && new Date(surveyData.closesAt).getTime() < Date.now()) {
      return NextResponse.json(
        {
          success: false,
          closed: true,
          message: 'This survey has passed its closing deadline and is no longer accepting responses.',
        },
        { status: 403 }
      );
    }

    if (
      typeof surveyData.maxResponses === 'number' &&
      surveyData.maxResponses > 0 &&
      (surveyData.stats?.totalResponses || 0) >= surveyData.maxResponses
    ) {
      return NextResponse.json(
        {
          success: false,
          closed: true,
          message: 'This survey has reached its maximum number of responses.',
        },
        { status: 403 }
      );
    }

    let inviteDoc: FirebaseFirestore.DocumentSnapshot | null = null;
    let inviteData: (Omit<SurveyInvite, 'id'>) | null = null;

    if (token) {
      const candidate = await db.collection('survey_invites').doc(token).get();
      if (candidate.exists) {
        const data = candidate.data() as Omit<SurveyInvite, 'id'>;
        if (data.surveyId === surveyId) {
          inviteDoc = candidate;
          inviteData = data;
        }
      }
    }

    const requiresAuth =
      surveyData.targetAudience === 'franchisees' ||
      inviteData?.recipientType === 'franchisee';

    const authUser = await resolveOptionalSurveyAuthUser(request);
    if (requiresAuth && !authUser) {
      return NextResponse.json(
        {
          success: false,
          requiresAuth: true,
          surveyTitle: surveyData.title,
          message: 'Please sign in with your Prospect+ franchisee account to complete this survey.',
        },
        { status: 401 }
      );
    }

    // If a franchisee signed in without an invite token, check if they already have an invite for this survey
    if (!inviteDoc && requiresAuth && authUser) {
      const invitesSnap = await db
        .collection('survey_invites')
        .where('surveyId', '==', surveyId)
        .get();
      const matched = invitesSnap.docs.find((d) => {
        const inv = d.data() as Omit<SurveyInvite, 'id'>;
        if (authUser.franchiseeId && inv.entityId === authUser.franchiseeId) return true;
        if (authUser.email && inv.recipientEmail?.toLowerCase() === authUser.email) return true;
        return false;
      });
      if (matched) {
        inviteDoc = matched;
        inviteData = matched.data() as Omit<SurveyInvite, 'id'>;
      }
    }

    let recipientInfo: {
      recipientName?: string;
      companyName?: string;
      recipientType?: string;
      franchiseeName?: string;
      alreadyCompleted?: boolean;
      partialAnswers?: Record<string, any>;
    } | null = null;

    if (inviteDoc && inviteData) {
      recipientInfo = {
        recipientName: inviteData.recipientName,
        companyName: inviteData.companyName,
        recipientType: inviteData.recipientType,
        franchiseeName: inviteData.franchiseeName,
        alreadyCompleted: inviteData.status === 'completed',
        partialAnswers: inviteData.partialAnswers || undefined,
      };
      const now = new Date().toISOString();
      const isFirstSurveyOpen = !inviteData.surveyOpenedAt;
      const updates: Record<string, any> = {
        surveyOpenCount: FieldValue.increment(1),
      };
      if (isFirstSurveyOpen) {
        updates.surveyOpenedAt = now;
      }
      if (inviteData.status === 'sent' || inviteData.status === 'email_opened') {
        updates.status = 'opened';
      }
      await inviteDoc.ref.update(updates);

      if (isFirstSurveyOpen) {
        await db
          .collection('surveys')
          .doc(surveyId)
          .update({
            'stats.totalSurveyOpened': FieldValue.increment(1),
          })
          .catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      survey: {
        id: surveyDoc.id,
        title: surveyData.title,
        description: surveyData.description,
        targetAudience: surveyData.targetAudience,
        requiresAuth,
        pages: surveyData.pages || [],
        questions: surveyData.questions || [],
        thankYouTitle: surveyData.thankYouTitle || 'Thank you for your feedback!',
        thankYouMessage:
          surveyData.thankYouMessage ||
          'Your response has been recorded. We appreciate your time!',
        allowAnonymous: surveyData.allowAnonymous !== false,
      },
      recipientInfo,
      authenticatedUser: authUser,
    });
  } catch (error: any) {
    console.error('[GET /api/public/surveys/[surveyId]] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to load survey.' },
      { status: 500 }
    );
  }
}
