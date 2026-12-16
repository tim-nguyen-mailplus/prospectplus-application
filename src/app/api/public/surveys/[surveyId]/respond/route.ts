import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import {
  buildDetractorAlertEmailHtml,
  matchCustomerOrLeadByEmail,
  resolveOptionalSurveyAuthUser,
  resolveSurveyBaseUrl,
} from '@/lib/survey-server';
import {
  SurveyAnswerValue,
  SurveyDocument,
  SurveyInvite,
  SurveyResponseDocument,
  getVisibleQuestions,
} from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * PATCH: Save partial progress for an invite token.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  try {
    const { surveyId } = await context.params;
    const body = await request.json();
    const token = String(body.token || '').trim();
    const answers = body.answers;

    if (!token || !answers || typeof answers !== 'object') {
      return NextResponse.json({ success: false, message: 'Missing token or answers.' }, { status: 400 });
    }

    const inviteRef = db.collection('survey_invites').doc(token);
    const inviteDoc = await inviteRef.get();
    if (!inviteDoc.exists || inviteDoc.data()?.surveyId !== surveyId) {
      return NextResponse.json({ success: false, message: 'Invalid invite token.' }, { status: 404 });
    }

    if (inviteDoc.data()?.status === 'completed') {
      return NextResponse.json({ success: true });
    }

    await inviteRef.update({ partialAnswers: answers });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[PATCH /api/public/surveys/[surveyId]/respond] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to save progress.' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ surveyId: string }> }
) {
  try {
    const { surveyId } = await context.params;
    const body = await request.json();
    const token = String(body.token || '').trim();
    const answers = (body.answers && typeof body.answers === 'object' ? body.answers : {}) as Record<
      string,
      SurveyAnswerValue
    >;

    const surveyRef = db.collection('surveys').doc(surveyId);
    const surveyDoc = await surveyRef.get();
    if (!surveyDoc.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const surveyData = surveyDoc.data() as Omit<SurveyDocument, 'id'>;
    if (surveyData.status !== 'active') {
      return NextResponse.json(
        { success: false, message: 'This survey is no longer accepting responses.' },
        { status: 403 }
      );
    }

    if (surveyData.closesAt && new Date(surveyData.closesAt).getTime() < Date.now()) {
      return NextResponse.json(
        { success: false, message: 'This survey has passed its closing deadline.' },
        { status: 403 }
      );
    }

    if (
      typeof surveyData.maxResponses === 'number' &&
      surveyData.maxResponses > 0 &&
      (surveyData.stats?.totalResponses || 0) >= surveyData.maxResponses
    ) {
      return NextResponse.json(
        { success: false, message: 'This survey has reached its maximum response quota.' },
        { status: 403 }
      );
    }

    // Validate only visible required questions (respecting conditional/skip logic)
    const visibleQuestions = getVisibleQuestions(surveyData.questions || [], answers);
    for (const q of visibleQuestions) {
      if (!q.required) continue;
      const val = answers[q.id];
      const isEmpty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && val.trim() === '') ||
        (Array.isArray(val) && val.length === 0) ||
        (typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0);
      if (isEmpty) {
        return NextResponse.json(
          { success: false, message: `Please answer the required question: "${q.title}"` },
          { status: 400 }
        );
      }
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
          message: 'Please sign in with your Prospect+ franchisee account to submit this survey.',
        },
        { status: 401 }
      );
    }

    let recipientType: SurveyResponseDocument['recipientType'] = 'anonymous';
    let entityId: string | undefined;
    let submittedByUid: string | undefined;
    let recipientName = String(body.respondentName || '').trim() || undefined;
    let recipientEmail = String(body.respondentEmail || '').trim().toLowerCase() || undefined;
    let companyName = String(body.companyName || '').trim() || undefined;
    let franchiseeName: string | undefined;

    if (requiresAuth && authUser) {
      submittedByUid = authUser.uid;
      recipientType = 'franchisee';
      entityId = inviteData?.entityId || authUser.franchiseeId || authUser.uid;
      recipientName = authUser.name || inviteData?.recipientName || recipientName;
      recipientEmail = authUser.email || inviteData?.recipientEmail || recipientEmail;
      franchiseeName = inviteData?.franchiseeName || authUser.franchiseeName;
      companyName = inviteData?.companyName || franchiseeName;

      if (!inviteDoc) {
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

      if (inviteDoc && inviteData) {
        if (inviteData.status === 'completed') {
          return NextResponse.json(
            { success: false, message: 'You have already submitted a response for this survey.' },
            { status: 409 }
          );
        }
        await inviteDoc.ref.update({
          status: 'completed',
          completedAt: new Date().toISOString(),
          partialAnswers: FieldValue.delete(),
        });
      }
    } else if (inviteDoc && inviteData) {
      if (inviteData.status === 'completed') {
        return NextResponse.json(
          { success: false, message: 'You have already submitted a response for this survey.' },
          { status: 409 }
        );
      }
      recipientType = inviteData.recipientType;
      entityId = inviteData.entityId;
      recipientName = inviteData.recipientName || recipientName;
      recipientEmail = inviteData.recipientEmail || recipientEmail;
      companyName = inviteData.companyName || companyName;
      franchiseeName = inviteData.franchiseeName;

      await inviteDoc.ref.update({
        status: 'completed',
        completedAt: new Date().toISOString(),
        partialAnswers: FieldValue.delete(),
      });
    } else {
      if (surveyData.allowAnonymous === false && (!recipientName || !recipientEmail)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Please enter your name and email address to submit this survey.',
          },
          { status: 400 }
        );
      }

      if (recipientEmail) {
        const inviteMatchSnap = await db
          .collection('survey_invites')
          .where('surveyId', '==', surveyId)
          .where('recipientEmail', '==', recipientEmail)
          .limit(1)
          .get();

        if (!inviteMatchSnap.empty) {
          const matchedInviteDoc = inviteMatchSnap.docs[0];
          const matchedInvite = matchedInviteDoc.data() as Omit<SurveyInvite, 'id'>;
          if (matchedInvite.status === 'completed') {
            return NextResponse.json(
              { success: false, message: 'You have already submitted a response for this survey.' },
              { status: 409 }
            );
          }
          recipientType = matchedInvite.recipientType;
          entityId = matchedInvite.entityId;
          recipientName = recipientName || matchedInvite.recipientName;
          companyName = companyName || matchedInvite.companyName;
          franchiseeName = matchedInvite.franchiseeName;
          await matchedInviteDoc.ref.update({
            status: 'completed',
            completedAt: new Date().toISOString(),
            partialAnswers: FieldValue.delete(),
          });
        } else {
          const crmMatch = await matchCustomerOrLeadByEmail(recipientEmail);
          if (crmMatch) {
            recipientType = crmMatch.recipientType;
            entityId = crmMatch.entityId;
            companyName = companyName || crmMatch.companyName;
            franchiseeName = crmMatch.franchiseeName;
            recipientName = recipientName || crmMatch.contactName;
          }
        }
      }
    }

    const nowStr = new Date().toISOString();
    const responseDoc: Omit<SurveyResponseDocument, 'id'> = {
      surveyId,
      ...(token ? { inviteToken: token } : {}),
      recipientType,
      ...(entityId ? { entityId } : {}),
      ...(submittedByUid ? { submittedByUid } : {}),
      ...(recipientName ? { recipientName } : {}),
      ...(recipientEmail ? { recipientEmail } : {}),
      ...(companyName ? { companyName } : {}),
      ...(franchiseeName ? { franchiseeName } : {}),
      answers,
      submittedAt: nowStr,
    };

    const ref = await db.collection('survey_responses').add(responseDoc);
    await surveyRef.update({
      'stats.totalResponses': FieldValue.increment(1),
      updatedAt: nowStr,
    });

    // CRM Timeline Write-Back
    if (surveyData.logToCrmTimeline !== false && entityId) {
      const targetCol =
        recipientType === 'franchisee'
          ? 'franchisees'
          : recipientType === 'customer'
            ? 'companies'
            : 'leads';

      try {
        const targetRef = db.collection(targetCol).doc(entityId);
        const targetSnap = await targetRef.get();
        const finalRef =
          targetSnap.exists || targetCol !== 'companies'
            ? targetRef
            : db.collection('leads').doc(entityId);

        await finalRef.collection('activity').add({
          type: 'Survey',
          date: nowStr,
          notes: `Completed survey "${surveyData.title}" (${recipientName || recipientEmail || 'Respondent'}).`,
          author: 'Survey System',
        });
      } catch (crmErr) {
        console.warn('[Survey CRM Timeline] Failed to log activity:', crmErr);
      }
    }

    // Detractor / Low-Score Instant Alert
    if (surveyData.detractorAlertEmail) {
      const alerts: string[] = [];
      for (const q of visibleQuestions) {
        const val = answers[q.id];
        if (q.type === 'nps' && val !== undefined && val !== '') {
          const score = Number(val);
          if (!Number.isNaN(score) && score <= 6) {
            alerts.push(`NPS (${q.title}): ${score}/10`);
          }
        }
        if (q.type === 'rating' && val !== undefined && val !== '') {
          const score = Number(val);
          if (!Number.isNaN(score) && score <= 2) {
            alerts.push(`Star Rating (${q.title}): ${score}/5`);
          }
        }
      }

      if (alerts.length > 0) {
        const baseUrl = resolveSurveyBaseUrl(request.url);
        const html = buildDetractorAlertEmailHtml({
          surveyTitle: surveyData.title,
          recipientName: recipientName || 'Anonymous Respondent',
          recipientEmail,
          companyName,
          franchiseeName,
          alerts,
          adminUrl: `${baseUrl}/admin/marketing/surveys`,
        });

        await sendPhysicalEmail({
          to: surveyData.detractorAlertEmail,
          subject: `[Detractor Alert] ${surveyData.title} — ${recipientName || 'Respondent'}`,
          html,
          trackingCategory: 'system',
          skipTracking: true,
          customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
        }).catch((e) => console.warn('[Survey Detractor Alert] Email failed:', e));
      }
    }

    return NextResponse.json({
      success: true,
      responseId: ref.id,
      thankYouTitle: surveyData.thankYouTitle || 'Thank you for your feedback!',
      thankYouMessage:
        surveyData.thankYouMessage ||
        'Your response has been recorded. We appreciate your time!',
    });
  } catch (error: any) {
    console.error('[POST /api/public/surveys/[surveyId]/respond] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to submit survey response.' },
      { status: 500 }
    );
  }
}
