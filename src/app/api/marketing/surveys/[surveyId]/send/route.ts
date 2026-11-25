import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { sendSms } from '@/services/sms-service';
import {
  buildSurveyInvitationEmailHtml,
  extractPrimaryRecipientEmail,
  extractPrimaryRecipientPhone,
  normalizeAccountStatusForSurvey,
  requireSurveyManager,
  resolveSurveyBaseUrl,
} from '@/lib/survey-server';
import { SurveyDocument, SurveyInvite, SurveyRecipientPreview } from '@/lib/survey-types';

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
    const body = await request.json();

    const surveyRef = db.collection('surveys').doc(surveyId);
    const surveyDoc = await surveyRef.get();
    if (!surveyDoc.exists) {
      return NextResponse.json({ success: false, message: 'Survey not found.' }, { status: 404 });
    }

    const survey = { id: surveyDoc.id, ...(surveyDoc.data() as Omit<SurveyDocument, 'id'>) };
    const baseUrl = resolveSurveyBaseUrl(request.url);
    const subjectLine = String(body.subjectLine || `We'd love your feedback: ${survey.title}`).trim();
    const introMessage = String(
      body.introMessage ||
        `Hi {{first_name}},\n\nWe'd really appreciate a moment of your time to complete a short survey.`
    ).trim();
    const ctaLabel = String(body.ctaLabel || 'Take the Survey').trim();
    const customFrom = body.senderEmail
      ? `${body.senderName || 'MailPlus Marketing'} <${String(body.senderEmail).trim()}>`
      : undefined;

    // 1. Test Email Mode
    if (body.testEmail) {
      const testEmail = String(body.testEmail).trim().toLowerCase();
      if (!testEmail.includes('@')) {
        return NextResponse.json(
          { success: false, message: 'Please provide a valid test email address.' },
          { status: 400 }
        );
      }
      const html = buildSurveyInvitationEmailHtml({
        recipientName: 'Test Recipient',
        companyName: 'MailPlus Test Co',
        surveyTitle: survey.title,
        surveyDescription: survey.description,
        introMessage,
        ctaLabel,
        surveyUrl: `${baseUrl}/survey/${surveyId}`,
        unsubscribeUrl: `${baseUrl}/api/campaigns/track/unsubscribe?email=${encodeURIComponent(testEmail)}`,
      });

      const sendResult = await sendPhysicalEmail({
        to: testEmail,
        subject: `[TEST] ${subjectLine}`,
        html,
        customFrom,
        trackingCategory: 'custom',
        skipTracking: true,
      });

      return NextResponse.json({
        success: sendResult.success,
        message: sendResult.success
          ? `Test survey email sent to ${testEmail}`
          : sendResult.error || 'Failed to send test email.',
      });
    }

    // 2. Ensure survey is active when sending to real recipients
    if (survey.status === 'draft') {
      await surveyRef.update({ status: 'active', updatedAt: new Date().toISOString() });
    }

    const audience = (body.audience || 'customers') as 'customers' | 'leads' | 'franchisees';
    const channel = (body.channel === 'sms' ? 'sms' : 'email') as 'email' | 'sms';
    const smsText = String(
      body.smsMessage ||
        `Hi {{first_name}}, please take 2 mins to complete our MailPlus survey: {{survey_link}}`
    ).trim();
    const filters = body.filters || {};
    const forceResend = Boolean(body.forceResend);

    const [franSnap, suppressionSnap, existingInvitesSnap] = await Promise.all([
      db.collection('franchisees').get(),
      db.collection('marketing_suppression_list').get(),
      db.collection('survey_invites').where('surveyId', '==', surveyId).get(),
    ]);

    const suppressedEmails = new Set(suppressionSnap.docs.map((d) => d.id.toLowerCase().trim()));
    const alreadyInvitedEmails = new Set<string>();
    if (!forceResend) {
      existingInvitesSnap.docs.forEach((d) => {
        const email = String(d.data()?.recipientEmail || '').toLowerCase().trim();
        if (email) alreadyInvitedEmails.add(email);
      });
    }

    const idToNameMap: Record<string, string> = {};
    const nameToIdsMap: Record<string, string[]> = {};
    franSnap.docs.forEach((doc) => {
      const f = doc.data() || {};
      const name = String(f.name || '').trim();
      if (!name || /^\d+$/.test(name)) return;
      const internalId = f.internalId ? String(f.internalId).trim() : '';
      const franchiseeId = f.franchiseeId ? String(f.franchiseeId).trim() : '';
      idToNameMap[doc.id] = name;
      if (internalId) idToNameMap[internalId] = name;
      if (franchiseeId) idToNameMap[franchiseeId] = name;
      const ids = nameToIdsMap[name] || [];
      if (!ids.includes(doc.id)) ids.push(doc.id);
      if (internalId && !ids.includes(internalId)) ids.push(internalId);
      if (franchiseeId && !ids.includes(franchiseeId)) ids.push(franchiseeId);
      nameToIdsMap[name] = ids;
    });

    const recipients: SurveyRecipientPreview[] = [];
    const seenEmails = new Set<string>();
    let skippedCount = 0;

    if (audience === 'franchisees') {
      const selectedFranchisees: string[] = Array.isArray(filters.selectedFranchisees)
        ? filters.selectedFranchisees
        : [];
      const stateFilter = String(filters.state || '').trim();

      franSnap.docs.forEach((docSnap) => {
        const docData = docSnap.data() || {};
        const docName = String(docData.name || '').trim();
        if (!docName || /^\d+$/.test(docName)) return;

        if (selectedFranchisees.length > 0) {
          const selLower = selectedFranchisees.map((s) => s.toLowerCase());
          const internalId = docData.internalId ? String(docData.internalId).trim() : '';
          const isMatched =
            selLower.includes(docName.toLowerCase()) ||
            selectedFranchisees.includes(docSnap.id) ||
            (internalId && selectedFranchisees.includes(internalId));
          if (!isMatched) return;
        }

        if (stateFilter && stateFilter !== 'all') {
          const territories = Array.isArray(docData.territoryJson) ? docData.territoryJson : [];
          const hasState = territories.some(
            (t: any) => String(t?.state || '').toUpperCase() === stateFilter.toUpperCase()
          );
          if (!hasState) return;
        }

        const extracted = extractPrimaryRecipientEmail(docData, 'franchisees');
        const phone = extractPrimaryRecipientPhone(docData, 'franchisees');
        if (channel === 'email' && !extracted) return;
        if (channel === 'sms' && !phone) return;
        const emailKey = extracted?.email || '';
        if (
          (emailKey && suppressedEmails.has(emailKey)) ||
          (emailKey && seenEmails.has(emailKey)) ||
          (emailKey && alreadyInvitedEmails.has(emailKey))
        ) {
          skippedCount++;
          return;
        }
        if (emailKey) seenEmails.add(emailKey);
        recipients.push({
          entityId: docSnap.id,
          recipientType: 'franchisee',
          name: extracted?.name || String(docData.mainContact || docData.name || 'Franchisee'),
          email: emailKey,
          phone,
          companyName: extracted?.companyName || docName,
          franchiseeName: docName,
        });
      });
    } else {
      const franchiseeFilter = String(filters.franchisee || '').trim();
      const marketingListFilter = String(filters.marketingList || '').trim();
      const leadStatusFilter = String(filters.leadStatus || '').trim();

      const [leadsSnap, companiesSnap] = await Promise.all([
        db.collection('leads').get(),
        audience === 'customers' ? db.collection('companies').get() : Promise.resolve({ docs: [] } as any),
      ]);

      const candidates: Array<{ docSnap: any; isCompanyDoc: boolean }> = [
        ...leadsSnap.docs.map((docSnap: any) => ({ docSnap, isCompanyDoc: false })),
        ...companiesSnap.docs.map((docSnap: any) => ({ docSnap, isCompanyDoc: true })),
      ];

      candidates.forEach(({ docSnap, isCompanyDoc }) => {
        const docData = docSnap.data() || {};
        const normStatus = normalizeAccountStatusForSurvey(docData, isCompanyDoc);

        if (audience === 'customers') {
          if (normStatus !== 'Signed') return;
        } else {
          if (!leadStatusFilter || leadStatusFilter === 'all') {
            if (normStatus === 'Signed' || normStatus === 'Lost Customer') return;
          } else if (normStatus.toLowerCase() !== leadStatusFilter.toLowerCase()) {
            return;
          }
        }

        if (franchiseeFilter && franchiseeFilter !== 'all') {
          const leadFran = String(docData.franchisee || docData.franchiseeName || '').trim();
          const leadFranName = idToNameMap[leadFran] || leadFran;
          const filterFranIds = nameToIdsMap[franchiseeFilter] || [];
          const matches =
            leadFran.toLowerCase() === franchiseeFilter.toLowerCase() ||
            leadFranName.toLowerCase() === franchiseeFilter.toLowerCase() ||
            filterFranIds.includes(leadFran);
          if (!matches) return;
        }

        if (marketingListFilter && marketingListFilter !== 'all') {
          if (!Array.isArray(docData.marketingLists) || !docData.marketingLists.includes(marketingListFilter)) {
            return;
          }
        }

        const extracted = extractPrimaryRecipientEmail(docData, audience);
        const phone = extractPrimaryRecipientPhone(docData, audience);
        if (channel === 'email' && !extracted) return;
        if (channel === 'sms' && !phone) return;
        const emailKey = extracted?.email || '';
        if (
          (emailKey && suppressedEmails.has(emailKey)) ||
          (emailKey && seenEmails.has(emailKey)) ||
          (emailKey && alreadyInvitedEmails.has(emailKey))
        ) {
          skippedCount++;
          return;
        }
        if (emailKey) seenEmails.add(emailKey);
        const rawFran = String(docData.franchisee || docData.franchiseeName || '').trim();
        recipients.push({
          entityId: docSnap.id,
          recipientType: audience === 'customers' ? 'customer' : 'lead',
          name: extracted?.name || String(docData.contactName || docData.name || 'Contact'),
          email: emailKey,
          phone,
          companyName: extracted?.companyName,
          franchiseeName: idToNameMap[rawFran] || rawFran || undefined,
        });
      });
    }

    if (recipients.length === 0) {
      return NextResponse.json({
        success: false,
        message: 'No eligible recipients matched your filters (or all matching recipients have already been sent this survey).',
        sent: 0,
        failed: 0,
        skipped: skippedCount,
      });
    }

    let sentCount = 0;
    let failedCount = 0;
    const nowStr = new Date().toISOString();
    const BATCH_SIZE = 10;

    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (rec) => {
          const inviteRef = db.collection('survey_invites').doc();
          const token = inviteRef.id;
          const surveyUrl = `${baseUrl}/survey/${surveyId}?t=${encodeURIComponent(token)}`;
          const unsubscribeUrl = `${baseUrl}/api/campaigns/track/unsubscribe?email=${encodeURIComponent(rec.email)}`;
          const trackingPixelUrl = `${baseUrl}/api/public/surveys/track/open?t=${encodeURIComponent(token)}`;

          const html = buildSurveyInvitationEmailHtml({
            recipientName: rec.name,
            companyName: rec.companyName,
            surveyTitle: survey.title,
            surveyDescription: survey.description,
            introMessage,
            ctaLabel,
            surveyUrl,
            unsubscribeUrl,
            trackingPixelUrl,
          });

          let sendOk = false;
          if (channel === 'sms' && rec.phone) {
            const firstName = (rec.name || '').trim().split(/\s+/)[0] || 'there';
            const compiledSms = smsText
              .replace(/\{\{first_name\}\}/gi, firstName)
              .replace(/\{\{name\}\}/gi, rec.name || 'there')
              .replace(/\{\{company_name\}\}/gi, rec.companyName || 'your business')
              .replace(/\{\{survey_link\}\}/gi, surveyUrl);
            const smsRes = await sendSms(
              rec.phone,
              compiledSms.includes(surveyUrl) ? compiledSms : `${compiledSms} ${surveyUrl}`,
              auth.activeRole || auth.role
            );
            sendOk = smsRes.success;
          } else {
            const sendResult = await sendPhysicalEmail({
              to: rec.email,
              subject: subjectLine,
              html,
              customFrom,
              leadId: rec.recipientType !== 'franchisee' ? rec.entityId : undefined,
              trackingCategory: 'custom',
              skipTracking: true,
            });
            sendOk = sendResult.success;
          }

          if (sendOk) {
            const inviteDoc: Omit<SurveyInvite, 'id'> = {
              surveyId,
              channel,
              recipientEmail: rec.email,
              ...(rec.phone ? { recipientPhone: rec.phone } : {}),
              recipientName: rec.name,
              companyName: rec.companyName,
              recipientType: rec.recipientType,
              entityId: rec.entityId,
              franchiseeName: rec.franchiseeName,
              sentAt: nowStr,
              sentBy: auth.uid,
              status: 'sent',
            };
            await inviteRef.set(inviteDoc);
            sentCount++;
          } else {
            failedCount++;
          }
        })
      );
    }

    if (sentCount > 0) {
      await surveyRef.update({
        'stats.totalSent': FieldValue.increment(sentCount),
        'stats.lastSentAt': nowStr,
        updatedAt: nowStr,
      });
    }

    return NextResponse.json({
      success: true,
      message: `Survey sent to ${sentCount} recipient${sentCount === 1 ? '' : 's'}${failedCount > 0 ? ` (${failedCount} failed)` : ''}.`,
      sent: sentCount,
      failed: failedCount,
      skipped: skippedCount,
    });
  } catch (error: any) {
    console.error('[POST /api/marketing/surveys/[surveyId]/send] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to send survey.' },
      { status: 500 }
    );
  }
}
