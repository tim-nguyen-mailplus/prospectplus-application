import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

const db = getFirestore(adminApp);

const IT_RECIPIENT_EMAIL = 'mailplusit@mailplus.com.au';

const MissingCompanyItemSchema = z.object({
  companyName: z.string().trim().min(1, 'Company name is required'),
  notes: z.string().optional().nullable(),
});

const NotifyMissingCompaniesSchema = z.object({
  franchiseeName: z.string().trim().min(1),
  franchiseeId: z.string().optional().nullable(),
  billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
  billingMonthLabel: z.string().trim().min(1),
  submittedByUid: z.string().optional().nullable(),
  submittedByName: z.string().trim().min(1),
  submittedByEmail: z.string().optional().nullable(),
  companies: z.array(MissingCompanyItemSchema).min(1).max(50),
});

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function GET(request: Request) {
  const authResult = await requireUser(request, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const franchiseeName = (searchParams.get('franchiseeName') || '').trim();
    const billingMonth = (searchParams.get('billingMonth') || '').trim();

    if (!franchiseeName || !billingMonth) {
      return NextResponse.json(
        { success: false, message: 'franchiseeName and billingMonth are required.' },
        { status: 400 }
      );
    }

    const snap = await db
      .collection('missing_company_it_notifications')
      .where('franchiseeNameLower', '==', franchiseeName.toLowerCase())
      .where('billingMonth', '==', billingMonth)
      .get();

    const items: Array<{
      id: string;
      companyName: string;
      notes: string;
      sentAt: string;
      submittedByName: string;
    }> = [];

    snap.docs.forEach((doc) => {
      const data = doc.data();
      const sentAtIso =
        data.sentAt && typeof data.sentAt.toDate === 'function'
          ? data.sentAt.toDate().toISOString()
          : data.sentAtIso || new Date().toISOString();
      const companies = Array.isArray(data.companies) ? data.companies : [];
      companies.forEach((c: any, idx: number) => {
        if (c?.companyName) {
          items.push({
            id: `${doc.id}_${idx}`,
            companyName: String(c.companyName),
            notes: String(c.notes || ''),
            sentAt: sentAtIso,
            submittedByName: String(data.submittedByName || ''),
          });
        }
      });
    });

    items.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());

    return NextResponse.json({ success: true, items });
  } catch (error: any) {
    console.error('[API /invoices/notify-missing-companies GET] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to load missing company notifications.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const authResult = await requireUser(request, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await request.json();
    const parsed = NotifyMissingCompaniesSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: 'Invalid request payload.',
          errors: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const {
      franchiseeName,
      franchiseeId,
      billingMonth,
      billingMonthLabel,
      submittedByUid,
      submittedByName,
      submittedByEmail,
      companies,
    } = parsed.data;

    const countLabel = `${companies.length} ${companies.length === 1 ? 'company' : 'companies'}`;
    const subject = `[Missing Company Request] ${franchiseeName} — ${billingMonthLabel} (${countLabel})`;

    const companyRowsHtml = companies
      .map((item, idx) => {
        const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        const detailsText = item.notes?.trim()
          ? escapeHtml(item.notes.trim())
          : '<span style="color: #94a3b8; font-style: italic;">None provided</span>';
        return `
          <tr style="background-color: ${bg};">
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #64748b; width: 36px; text-align: center; vertical-align: top;">${idx + 1}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; font-weight: 700; color: #0f172a; vertical-align: top;">${escapeHtml(item.companyName)}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #334155; vertical-align: top;">${detailsText}</td>
          </tr>
        `;
      })
      .join('');

    const franchiseeDisplay = franchiseeId
      ? `${escapeHtml(franchiseeName)} (${escapeHtml(franchiseeId)})`
      : escapeHtml(franchiseeName);

    const submittedByDisplay = submittedByEmail
      ? `${escapeHtml(submittedByName)} (${escapeHtml(submittedByEmail)})`
      : escapeHtml(submittedByName);

    const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 28px 28px 24px;">
              <p style="margin: 0 0 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #095c7b;">
                Invoicing Portal &bull; Missing Company Request
              </p>
              <h2 style="margin: 0 0 14px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                Missing Customer Notification (${escapeHtml(countLabel)})
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.6;">
                A franchisee has reported ${companies.length === 1 ? 'a customer' : `${companies.length} customers`} serviced in <strong>${escapeHtml(billingMonthLabel)}</strong> that could not be found in their invoicing list.
              </p>

              <!-- Franchisee & Submitter Metadata -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0 0 22px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <table width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="padding: 4px 0; font-size: 12px; font-weight: 700; color: #64748b; width: 130px; vertical-align: top;">Franchisee:</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 700; color: #0f172a;">${franchiseeDisplay}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 12px; font-weight: 700; color: #64748b; width: 130px; vertical-align: top;">Billing Month:</td>
                        <td style="padding: 4px 0; font-size: 13px; color: #0f172a;">${escapeHtml(billingMonthLabel)} (${escapeHtml(billingMonth)})</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 12px; font-weight: 700; color: #64748b; width: 130px; vertical-align: top;">Submitted By:</td>
                        <td style="padding: 4px 0; font-size: 13px; color: #0f172a;">${submittedByDisplay}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Missing Companies Table -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin: 0 0 20px;">
                <thead>
                  <tr style="background-color: #f1f5f9;">
                    <th style="padding: 10px 12px; text-align: center; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; border-bottom: 1px solid #e2e8f0; width: 36px;">#</th>
                    <th style="padding: 10px 12px; text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; border-bottom: 1px solid #e2e8f0;">Company Name</th>
                    <th style="padding: 10px 12px; text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; border-bottom: 1px solid #e2e8f0;">Details Provided</th>
                  </tr>
                </thead>
                <tbody>
                  ${companyRowsHtml}
                </tbody>
              </table>

              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                Please review and add ${companies.length === 1 ? 'this company' : 'these companies'} for <strong>${escapeHtml(franchiseeName)}</strong> so invoicing can be completed.
              </p>
            </td>
          </tr>

          <!-- Standard Footer -->
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const sendResult = await sendPhysicalEmail({
      to: IT_RECIPIENT_EMAIL,
      subject,
      html: emailHtml,
      customFrom: 'MailPlus Invoicing Portal <mailplusit@mailplus.com.au>',
      skipTracking: true,
    });

    if (!sendResult.success) {
      return NextResponse.json(
        {
          success: false,
          message: sendResult.error || 'Failed to send notification email to IT.',
        },
        { status: 500 }
      );
    }

    const sentAtIso = new Date().toISOString();
    const cleanedCompanies = companies.map((c) => ({
      companyName: c.companyName.trim(),
      notes: (c.notes || '').trim(),
    }));

    const docRef = await db.collection('missing_company_it_notifications').add({
      franchiseeName,
      franchiseeNameLower: franchiseeName.toLowerCase(),
      franchiseeId: franchiseeId || null,
      billingMonth,
      billingMonthLabel,
      submittedByUid: submittedByUid || null,
      submittedByName,
      submittedByEmail: submittedByEmail || null,
      recipientEmail: IT_RECIPIENT_EMAIL,
      companies: cleanedCompanies,
      companyCount: cleanedCompanies.length,
      sentAt: FieldValue.serverTimestamp(),
      sentAtIso,
      simulated: Boolean(sendResult.simulated),
    });

    return NextResponse.json({
      success: true,
      id: docRef.id,
      sentAt: sentAtIso,
      recipientEmail: IT_RECIPIENT_EMAIL,
      companies: cleanedCompanies,
      simulated: Boolean(sendResult.simulated),
    });
  } catch (error: any) {
    console.error('[API /invoices/notify-missing-companies POST] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to notify IT.' },
      { status: 500 }
    );
  }
}
