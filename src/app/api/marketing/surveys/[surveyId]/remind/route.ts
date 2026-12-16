import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import {
  buildSurveyInvitationEmailHtml,
  requireSurveyManager,
  resolveSurveyBaseUrl,
} from '@/lib/survey-server';
import { SurveyDocument, SurveyInvite } from '@/lib/survey-types';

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
    const filterMode = (body.mode || 'incomplete') as 'incomplete' | 'unopened';

    const [surveyDoc, invitesSnap] = await Promise.all([
      db.collection('surveys').doc(surveyId).get(),
      db.collection('survey_invites').where('surveyId', '==', surveyId).get(),
    ]);

    if (!surveyDoc.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const survey = { id: surveyDoc.id, ...(surveyDoc.data() as Omit<SurveyDocument, 'id'>) };
    if (survey.status === 'closed') {
      return NextResponse.json(
        { success: false, message: 'Cannot send reminders for a closed survey.' },
        { status: 400 }
      );
    }

    const pendingInvites: SurveyInvite[] = invitesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyInvite, 'id'>) }))
      .filter((inv) => {
        if (!inv.recipientEmail) return false;
        if (filterMode === 'unopened') {
          return inv.status === 'sent';
        }
        return inv.status !== 'completed';
      });

    if (pendingInvites.length === 0) {
      return NextResponse.json({
        success: false,
        message: 'All invited recipients have already completed this survey.',
        reminded: 0,
      });
    }

    const baseUrl = resolveSurveyBaseUrl(request.url);
    const subjectLine = String(
      body.subjectLine || `Reminder: ${survey.title}`
    ).trim();
    const introMessage = String(
      body.introMessage ||
        `Hi {{first_name}},\n\nJust a friendly reminder to share your feedback in our quick survey. Your input makes a big difference!`
    ).trim();
    const ctaLabel = String(body.ctaLabel || 'Complete Survey').trim();

    let remindedCount = 0;
    let failedCount = 0;
    const nowStr = new Date().toISOString();
    const BATCH_SIZE = 10;

    for (let i = 0; i < pendingInvites.length; i += BATCH_SIZE) {
      const batch = pendingInvites.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (inv) => {
          const surveyUrl = `${baseUrl}/survey/${surveyId}?t=${encodeURIComponent(inv.id)}`;
          const unsubscribeUrl = `${baseUrl}/api/campaigns/track/unsubscribe?email=${encodeURIComponent(
            inv.recipientEmail
          )}`;
          const trackingPixelUrl = `${baseUrl}/api/public/surveys/track/open?t=${encodeURIComponent(inv.id)}`;

          const html = buildSurveyInvitationEmailHtml({
            recipientName: inv.recipientName,
            companyName: inv.companyName,
            surveyTitle: survey.title,
            surveyDescription: survey.description,
            introMessage,
            ctaLabel,
            surveyUrl,
            unsubscribeUrl,
            trackingPixelUrl,
          });

          const sendResult = await sendPhysicalEmail({
            to: inv.recipientEmail,
            subject: subjectLine,
            html,
            leadId: inv.recipientType !== 'franchisee' ? inv.entityId : undefined,
            trackingCategory: 'custom',
            skipTracking: true,
            customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
          });

          if (sendResult.success) {
            await db
              .collection('survey_invites')
              .doc(inv.id)
              .update({
                reminderCount: FieldValue.increment(1),
                lastRemindedAt: nowStr,
              });
            remindedCount++;
          } else {
            failedCount++;
          }
        })
      );
    }

    return NextResponse.json({
      success: true,
      message: `Sent reminder to ${remindedCount} non-responder${remindedCount === 1 ? '' : 's'}${
        failedCount > 0 ? ` (${failedCount} failed)` : ''
      }.`,
      reminded: remindedCount,
      failed: failedCount,
    });
  } catch (error: any) {
    console.error('[POST /api/marketing/surveys/[surveyId]/remind] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to send reminders.' },
      { status: 500 }
    );
  }
}
