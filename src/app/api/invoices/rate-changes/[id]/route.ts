import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { canAccessInvoiceRateChanges } from '@/lib/lead-permissions';
import {
  areSameServiceItem,
  deduplicateCompanyServices,
} from '@/lib/invoice-services-catalog';
import { calculateMonthlyValue } from '@/lib/mrr';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const IT_EMAIL = 'mailplusit@mailplus.com.au';

function escapeHtml(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseRate(raw: any): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const { id: rateChangeId } = await params;
    const body = await req.json();
    const {
      action,
      requestorUid,
      requestorName,
      requestorEmail,
      note,
      sendEmail,
      franchiseeEmail: providedFranchiseeEmail,
      revertReason,
    } = body || {};

    if (!requestorUid) {
      return NextResponse.json({ success: false, error: 'Missing requestorUid' }, { status: 401 });
    }

    const userSnap = await db.collection('users').doc(String(requestorUid)).get();
    if (!userSnap.exists) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 403 });
    }
    const userData = { uid: requestorUid, ...userSnap.data() } as any;
    const isSuperAdmin =
      String(userData.role || '').toLowerCase().includes('super') ||
      String(userData.activeRole || '').toLowerCase().includes('super');

    if (!canAccessInvoiceRateChanges(userData, isSuperAdmin, requestorUid)) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin, SuperAdmin, Finance, or Finance Manager required.' },
        { status: 403 }
      );
    }

    const actorName = String(
      requestorName || userData.name || userData.displayName || userData.email || 'Finance User'
    ).trim();
    const actorEmail = String(requestorEmail || userData.email || '').trim();

    const rateChangeRef = db.collection('invoice_rate_changes').doc(rateChangeId);
    const rateChangeSnap = await rateChangeRef.get();
    if (!rateChangeSnap.exists) {
      return NextResponse.json({ success: false, error: 'Rate change record not found' }, { status: 404 });
    }

    const rec = rateChangeSnap.data() || {};
    const companyId = String(rec.companyId || '').trim();
    const invoiceId = String(rec.invoiceId || '').trim();
    const invoiceDocumentId = String(rec.invoiceDocumentId || invoiceId).trim();
    const companyName = String(rec.companyName || 'Customer').trim();
    const itemName = String(rec.itemName || 'Service').trim();
    const itemCode = String(rec.itemCode || '').trim();
    const previousRate = Number(rec.previousRate ?? 0);
    const newRate = Number(rec.newRate ?? 0);
    const nowIso = new Date().toISOString();

    const servicesSnap = await db.collection('services').get();
    const firestoreServices = servicesSnap.docs.map((d) => ({ docId: d.id, ...d.data() }));

    if (action === 'verify_company_rate') {
      const compSnap = await db.collection('companies').doc(companyId).get();
      const compData = compSnap.exists ? compSnap.data() || {} : {};
      const compServices = deduplicateCompanyServices(
        Array.isArray(compData.services) ? compData.services : [],
        firestoreServices
      );
      const matched = compServices.find((s) =>
        areSameServiceItem(s, { itemCode, itemName, service: itemName }, firestoreServices)
      );
      const liveCompanyRate = matched
        ? parseRate((matched as any).rate ?? (matched as any).price ?? 0)
        : null;

      await rateChangeRef.set(
        {
          status: 'verified_company_updated',
          verifiedBy: actorName,
          verifiedByEmail: actorEmail || null,
          verifiedAt: nowIso,
          verificationNote: note ? String(note).trim() : null,
          verifiedCompanyRate: liveCompanyRate,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      await logInvoiceActivity(db, {
        companyId,
        invoiceId,
        type: 'Update',
        source: 'app_ui',
        notes: `Company-level rate verified for ${itemName} on Invoice #${invoiceDocumentId} (Live company rate: ${
          liveCompanyRate !== null ? `$${liveCompanyRate.toFixed(2)}` : 'Not found'
        })${note ? ` — ${String(note).trim()}` : ''}.`,
        author: actorName,
        authorEmail: actorEmail || undefined,
        requestorUid,
      });

      return NextResponse.json({
        success: true,
        status: 'verified_company_updated',
        liveCompanyRate,
      });
    }

    if (action === 'check_with_franchisee') {
      const cleanNote = String(note || '').trim();
      let resolvedFranchiseeEmail = String(providedFranchiseeEmail || '').trim();

      if (!resolvedFranchiseeEmail && (rec.franchiseeId || rec.franchiseeName)) {
        const fSnap = await db.collection('franchisees').get();
        for (const fDoc of fSnap.docs) {
          const fd = fDoc.data() || {};
          const fId = String(fd.internalid || fd.internalId || fd.id || fDoc.id).trim();
          const fName = String(fd.name || fd.franchiseeName || '').trim();
          if (
            (rec.franchiseeId && fId === String(rec.franchiseeId).trim()) ||
            (rec.franchiseeName &&
              fName.toLowerCase() === String(rec.franchiseeName).trim().toLowerCase())
          ) {
            resolvedFranchiseeEmail = String(fd.email || fd.contactEmail || '').trim();
            break;
          }
        }
      }

      let emailSent = false;
      if (sendEmail && resolvedFranchiseeEmail) {
        const baseUrl = (
          req.nextUrl?.origin ||
          process.env.NEXT_PUBLIC_APP_URL ||
          'https://prospect.mailplus.com.au'
        ).replace(/\/$/, '');
        const companyProfileUrl = `${baseUrl}/companies/${encodeURIComponent(companyId)}`;
        const unsubscribeLink = `${baseUrl}/unsubscribe`;
        const subject = `Rate Change Confirmation Required – ${companyName} (#${invoiceDocumentId})`;

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Rate Change Confirmation</title>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 28px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <p style="margin: 0 0 10px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #095c7b;">
                Finance &bull; Rate Change Verification
              </p>
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a;">
                Please Confirm Invoice Rate Change
              </h2>
              <p style="margin: 0 0 18px; font-size: 14px; color: #334155; line-height: 1.6;">
                Hi ${escapeHtml(rec.franchiseeName || 'Franchisee')},<br /><br />
                Our Finance team noticed a rate change on <strong>${escapeHtml(companyName)}</strong> (Invoice <strong>#${escapeHtml(invoiceDocumentId)}</strong>) and would like to confirm whether this change is permanent moving forward or a 1-off adjustment:
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; width: 150px;">Service Item</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 700; color: #0f172a;">${escapeHtml(itemName)}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b;">Previous Rate</td>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; font-family: monospace;">$${previousRate.toFixed(2)}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b;">New Rate</td>
                        <td style="padding: 4px 0; font-size: 14px; font-weight: 700; color: #095c7b; font-family: monospace;">$${newRate.toFixed(2)}</td>
                      </tr>
                      ${cleanNote ? `
                      <tr>
                        <td style="padding: 6px 0 0; font-size: 13px; color: #64748b; vertical-align: top;">Note</td>
                        <td style="padding: 6px 0 0; font-size: 13px; color: #334155;">${escapeHtml(cleanNote)}</td>
                      </tr>` : ''}
                    </table>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 20px; font-size: 13px; color: #475569;">
                Please reply to this email to confirm. View customer: <a href="${companyProfileUrl}" style="color: #095c7b;">${companyProfileUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px;"><strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
              <p style="margin: 0 0 15px; font-size: 12px;">Powered by MailPlus Australia</p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0;">&copy; 2026 MailPlus. All rights reserved. <br /><a href="${unsubscribeLink}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

        const sendRes = await sendPhysicalEmail({
          to: resolvedFranchiseeEmail,
          cc: actorEmail || undefined,
          customFrom: actorEmail ? `${actorName} <${actorEmail}>` : undefined,
          subject,
          html,
          leadId: companyId,
          skipTracking: true,
        });
        emailSent = Boolean(sendRes.success);
      }

      const existingChecks = Array.isArray(rec.franchiseeChecks) ? rec.franchiseeChecks : [];
      const nextChecks = [
        ...existingChecks,
        {
          checkedBy: actorName,
          checkedByEmail: actorEmail || null,
          checkedAt: nowIso,
          note: cleanNote || null,
          emailSent,
          emailSentTo: emailSent ? resolvedFranchiseeEmail : null,
        },
      ];

      const nextStatus =
        rec.status === 'reverted_to_old_rate' ? 'reverted_to_old_rate' : 'franchisee_queried';

      await rateChangeRef.set(
        {
          status: nextStatus,
          franchiseeChecks: nextChecks,
          lastCheckedAt: nowIso,
          lastCheckedBy: actorName,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      await logInvoiceActivity(db, {
        companyId,
        invoiceId,
        type: 'Note',
        source: 'app_ui',
        notes: `Checked with franchisee regarding ${itemName} rate change ($${previousRate.toFixed(
          2
        )} → $${newRate.toFixed(2)}) on Invoice #${invoiceDocumentId}${
          emailSent ? ` (emailed ${resolvedFranchiseeEmail})` : ''
        }${cleanNote ? `: ${cleanNote}` : ''}.`,
        author: actorName,
        authorEmail: actorEmail || undefined,
        requestorUid,
      });

      return NextResponse.json({
        success: true,
        status: nextStatus,
        emailSent,
        emailSentTo: emailSent ? resolvedFranchiseeEmail : null,
        franchiseeChecks: nextChecks,
      });
    }

    if (action === 'revert_to_old_rate') {
      const cleanReason = String(revertReason || note || '').trim();

      const revertServicesList = (existingServices: any[]) => {
        const deduped = deduplicateCompanyServices(
          Array.isArray(existingServices) ? [...existingServices] : [],
          firestoreServices
        );
        let updated = false;
        const nextList = deduped.map((s) => {
          if (
            areSameServiceItem(
              s,
              { itemCode, itemName, service: itemName },
              firestoreServices
            )
          ) {
            updated = true;
            return { ...s, rate: previousRate };
          }
          return s;
        });
        return { nextList, updated };
      };

      const compRef = db.collection('companies').doc(companyId);
      const leadRef = db.collection('leads').doc(companyId);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

      let companyUpdated = false;
      if (compSnap.exists) {
        const compData = compSnap.data() || {};
        const { nextList, updated } = revertServicesList(compData.services);
        if (updated) {
          const nextMrr = calculateMonthlyValue(
            { ...compData, services: nextList, customerStatus: 'Won' },
            true
          );
          await compRef.set(
            {
              services: nextList,
              monthlyValue: nextMrr,
              mrr: nextMrr,
              estimatedMrr: nextMrr,
              updatedAt: nowIso,
            },
            { merge: true }
          );
          companyUpdated = true;
        }
      }

      if (leadSnap.exists) {
        const leadData = leadSnap.data() || {};
        const { nextList, updated } = revertServicesList(leadData.services);
        if (updated) {
          const nextMrr = calculateMonthlyValue(
            { ...leadData, services: nextList, customerStatus: 'Won' },
            true
          );
          await leadRef.set(
            {
              services: nextList,
              monthlyValue: nextMrr,
              mrr: nextMrr,
              estimatedMrr: nextMrr,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }
      }

      await rateChangeRef.set(
        {
          status: 'reverted_to_old_rate',
          updateRateMovingForward: false,
          revertedBy: actorName,
          revertedByEmail: actorEmail || null,
          revertedAt: nowIso,
          revertReason: cleanReason || null,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      await logInvoiceActivity(db, {
        companyId,
        invoiceId,
        type: 'Update',
        source: 'app_ui',
        notes: `Reverted company rate for ${itemName} back to $${previousRate.toFixed(
          2
        )} (was changed to $${newRate.toFixed(2)} on Invoice #${invoiceDocumentId}) so moving forward future invoices use $${previousRate.toFixed(
          2
        )}${cleanReason ? ` — Reason: ${cleanReason}` : ''}.`,
        changes: [
          {
            field: `rate:${itemCode || itemName}`,
            label: `${itemName} Company Rate (Reverted)`,
            oldValue: `$${newRate.toFixed(2)}`,
            newValue: `$${previousRate.toFixed(2)}`,
          },
        ],
        author: actorName,
        authorEmail: actorEmail || undefined,
        requestorUid,
      });

      // Notify IT that the moving-forward company rate was reverted
      try {
        await sendPhysicalEmail({
          to: IT_EMAIL,
          cc: actorEmail && actorEmail.toLowerCase() !== IT_EMAIL ? actorEmail : undefined,
          customFrom: actorEmail ? `${actorName} <${actorEmail}>` : undefined,
          subject: `Company Rate Reverted to Old Rate – ${companyName} (#${invoiceDocumentId})`,
          html: `<p>Hi MailPlus IT Team,</p><p>The company-level rate for <strong>${escapeHtml(
            itemName
          )}</strong> on <strong>${escapeHtml(
            companyName
          )}</strong> (from Invoice #${escapeHtml(
            invoiceDocumentId
          )}) has been reverted from <strong>$${newRate.toFixed(
            2
          )}</strong> back to <strong>$${previousRate.toFixed(
            2
          )}</strong> by ${escapeHtml(actorName)} so it does not change moving forward.</p>${
            cleanReason ? `<p><strong>Reason:</strong> ${escapeHtml(cleanReason)}</p>` : ''
          }`,
          leadId: companyId,
          skipTracking: true,
        });
      } catch (emailErr) {
        console.warn('[rate-changes revert] Failed to send IT revert email:', emailErr);
      }

      return NextResponse.json({
        success: true,
        status: 'reverted_to_old_rate',
        companyUpdated,
        liveCompanyRate: previousRate,
      });
    }

    return NextResponse.json(
      { success: false, error: `Unsupported action: ${String(action)}` },
      { status: 400 }
    );
  } catch (err: any) {
    console.error('[API /api/invoices/rate-changes/[id] POST] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to process rate change action' },
      { status: 500 }
    );
  }
}
