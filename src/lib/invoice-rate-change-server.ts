import type { Firestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import {
  areSameServiceItem,
  deduplicateCompanyServices,
  resolveServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import {
  logInvoiceActivity,
  type InvoiceActivitySource,
  type InvoiceFieldDiff,
} from '@/lib/invoice-activity-server';

const IT_EMAIL = 'mailplusit@mailplus.com.au';

export interface InvoiceRateChangeDetail {
  itemName: string;
  itemCode?: string;
  previousRate: number;
  newRate: number;
  rateSource: 'company_record' | 'previous_invoice';
  companyRate?: number | null;
  updateRateMovingForward: boolean;
}

export interface DetectInvoiceRateChangesParams {
  mode: 'create' | 'update';
  submittedLines: any[];
  companyServices: any[];
  existingInvoiceItems?: any[];
  firestoreServices: any[];
  updateServiceRatesMovingForward?: boolean;
}

function escapeHtml(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseRateValue(raw: any): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const num = typeof raw === 'number' ? raw : parseFloat(String(raw));
  return Number.isFinite(num) ? Number(num.toFixed(2)) : null;
}

function findMatchingInvoiceItem(line: any, existingItems: any[], firestoreServices: any[]): any | undefined {
  if (!Array.isArray(existingItems) || existingItems.length === 0) return undefined;

  const lineId = String(line?.itemId || '').trim();
  const lineName = String(line?.itemName || line?.service || line?.code || '').trim().toLowerCase();

  // 1. Try canonical service matching first
  const canonicalMatch = existingItems.find((item) =>
    areSameServiceItem(item, line, firestoreServices)
  );
  if (canonicalMatch) return canonicalMatch;

  // 2. Fallback to exact itemId or itemName match (for extras / custom lines)
  return existingItems.find((item) => {
    const itemId = String(item?.itemId || '').trim();
    if (lineId && itemId && lineId === itemId) return true;
    const itemName = String(item?.itemName || item?.service || item?.description || item?.name || '')
      .trim()
      .toLowerCase();
    return Boolean(lineName && itemName && lineName === itemName);
  });
}

/**
 * Detects line items whose rate was changed during invoice creation or editing.
 * - During creation: compares submitted service line rates against the company's stored services.
 * - During editing: compares against the existing invoice item's previous rate (or company record for newly added lines).
 */
export function detectInvoiceRateChanges(
  params: DetectInvoiceRateChangesParams
): InvoiceRateChangeDetail[] {
  const {
    mode,
    submittedLines,
    companyServices,
    existingInvoiceItems = [],
    firestoreServices,
    updateServiceRatesMovingForward,
  } = params;

  if (!Array.isArray(submittedLines) || submittedLines.length === 0) {
    return [];
  }

  const dedupedCompanyServices = deduplicateCompanyServices(
    Array.isArray(companyServices) ? companyServices : [],
    firestoreServices
  );

  const changes: InvoiceRateChangeDetail[] = [];

  for (const line of submittedLines) {
    if (!line || line.isHistoricalSegment === true) continue;

    const qty = typeof line.qtyNum === 'number'
      ? line.qtyNum
      : parseFloat(String(line.qty ?? '1'));
    if (mode === 'update' && Number.isFinite(qty) && qty <= 0) {
      continue;
    }

    const newRate = parseRateValue(line.rateNum ?? line.rate);
    if (newRate === null) continue;

    const catMatch = resolveServiceCatalogItem(
      line.itemCode || line.code || line.itemName || line.service || line.itemId,
      firestoreServices
    );
    const isExtra = line.itemType === 'extra' || catMatch?.itemType === 'extra';
    const isMovingForward =
      !isExtra &&
      line.updateRateMovingForward !== false &&
      updateServiceRatesMovingForward !== false;

    const displayName = String(
      line.itemName || line.service || line.code || line.itemCode || 'Line Item'
    ).trim();
    const itemCode = String(line.code || line.itemCode || catMatch?.code || '').trim() || undefined;

    const matchedCompanyService = dedupedCompanyServices.find((s) =>
      areSameServiceItem(s, line, firestoreServices)
    );
    const companyRate = matchedCompanyService
      ? parseRateValue((matchedCompanyService as any).rate ?? (matchedCompanyService as any).price ?? 0)
      : null;

    if (mode === 'update') {
      const prevInvoiceItem = findMatchingInvoiceItem(line, existingInvoiceItems, firestoreServices);
      if (prevInvoiceItem) {
        const prevInvoiceRate = parseRateValue(prevInvoiceItem.rate ?? 0);
        if (prevInvoiceRate !== null && Math.abs(newRate - prevInvoiceRate) > 0.005) {
          changes.push({
            itemName: displayName,
            itemCode,
            previousRate: prevInvoiceRate,
            newRate,
            rateSource: 'previous_invoice',
            companyRate,
            updateRateMovingForward: isMovingForward,
          });
        }
        continue;
      }
    }

    // Create mode, or a newly added service line during Edit mode
    if (
      !isExtra &&
      matchedCompanyService &&
      companyRate !== null &&
      newRate > 0 &&
      Math.abs(newRate - companyRate) > 0.005
    ) {
      changes.push({
        itemName: displayName,
        itemCode,
        previousRate: companyRate,
        newRate,
        rateSource: 'company_record',
        companyRate,
        updateRateMovingForward: isMovingForward,
      });
    }
  }

  return changes;
}

export interface NotifyAndLogInvoiceRateChangesParams {
  mode: 'create' | 'update';
  companyId: string;
  companyName: string;
  franchiseeId?: string;
  franchiseeName?: string;
  invoiceId: string;
  invoiceDocumentId?: string;
  billingMonth?: string;
  periodStartDate?: string;
  periodEndDate?: string;
  rateChanges: InvoiceRateChangeDetail[];
  source: InvoiceActivitySource;
  authorName?: string;
  authorEmail?: string;
  requestorUid?: string;
  baseUrl?: string;
}

/**
 * Logs item rate changes as an activity on both the invoice record and the company record,
 * persists queryable audit records in `invoice_rate_changes`,
 * and sends a notification email to mailplusit@mailplus.com.au.
 */
export async function notifyAndLogInvoiceRateChanges(
  db: Firestore,
  params: NotifyAndLogInvoiceRateChangesParams
): Promise<void> {
  const {
    mode,
    companyId,
    companyName,
    franchiseeId,
    franchiseeName,
    invoiceId,
    invoiceDocumentId,
    billingMonth,
    periodStartDate,
    periodEndDate,
    rateChanges,
    source,
    authorName,
    authorEmail,
    requestorUid,
    baseUrl: rawBaseUrl,
  } = params;

  if (!Array.isArray(rateChanges) || rateChanges.length === 0) return;

  const displayInvoiceId = String(invoiceDocumentId || invoiceId).trim();
  const actionLabel = mode === 'create' ? 'Created' : 'Edited';

  // 1. Log activity on both the invoice record and the parent company/lead record
  const activityDiffs: InvoiceFieldDiff[] = rateChanges.map((c) => ({
    field: `rate:${c.itemCode || c.itemName}`,
    label: `${c.itemName} Rate (${c.updateRateMovingForward ? 'Moving Forward' : '1-Off'})`,
    oldValue: `$${c.previousRate.toFixed(2)}`,
    newValue: `$${c.newRate.toFixed(2)}`,
  }));

  const summaryParts = rateChanges.map(
    (c) =>
      `${c.itemName}: $${c.previousRate.toFixed(2)} → $${c.newRate.toFixed(2)} (${
        c.updateRateMovingForward ? 'Moving Forward' : '1-Off'
      })`
  );

  await logInvoiceActivity(db, {
    companyId,
    invoiceId,
    type: 'Update',
    source,
    notes: `Rate change detected while ${mode === 'create' ? 'creating' : 'editing'} Invoice #${displayInvoiceId} — ${summaryParts.join('; ')}.`,
    changes: activityDiffs,
    author: authorName,
    authorEmail,
    requestorUid,
    metadata: {
      event: 'invoice_item_rate_change',
      mode,
      rateChanges,
    },
  });

  // 1b. Persist structured audit documents in `invoice_rate_changes` for the Rate Changes Audit Page
  try {
    const nowIso = new Date().toISOString();
    const resolvedBillingMonth =
      String(billingMonth || '').trim() ||
      (periodStartDate && /^\d{4}-\d{2}/.test(periodStartDate)
        ? periodStartDate.slice(0, 7)
        : nowIso.slice(0, 7));

    await Promise.all(
      rateChanges.map((c) =>
        db.collection('invoice_rate_changes').add({
          companyId: String(companyId).trim(),
          companyName: String(companyName || 'Customer').trim(),
          franchiseeId: String(franchiseeId || '').trim() || null,
          franchiseeName: String(franchiseeName || '').trim() || null,
          invoiceId: String(invoiceId).trim(),
          invoiceDocumentId: displayInvoiceId,
          billingMonth: resolvedBillingMonth,
          periodStartDate: periodStartDate ? String(periodStartDate).trim() : null,
          periodEndDate: periodEndDate ? String(periodEndDate).trim() : null,
          mode,
          itemName: c.itemName,
          itemCode: c.itemCode || null,
          previousRate: c.previousRate,
          newRate: c.newRate,
          rateSource: c.rateSource,
          companyRateAtChange: c.companyRate ?? null,
          updateRateMovingForward: c.updateRateMovingForward,
          status: 'pending_review',
          changedBy: String(authorName || authorEmail || 'ProspectPlus User').trim(),
          changedByEmail: authorEmail ? String(authorEmail).trim() : null,
          changedByUid: requestorUid ? String(requestorUid).trim() : null,
          changedAt: nowIso,
          source,
          franchiseeChecks: [],
        })
      )
    );
  } catch (persistErr) {
    console.warn('[notifyAndLogInvoiceRateChanges] Failed to persist invoice_rate_changes:', persistErr);
  }

  // 2. Send email notification to mailplusit@mailplus.com.au
  try {
    const baseUrl = (
      rawBaseUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospect.mailplus.com.au'
    ).replace(/\/$/, '');
    const companyProfileUrl = `${baseUrl}/companies/${encodeURIComponent(companyId)}`;
    const unsubscribeLink = `${baseUrl}/unsubscribe`;

    const cleanAuthorEmail = String(authorEmail || '').trim();
    const cleanAuthorName = String(authorName || cleanAuthorEmail || 'ProspectPlus User').trim();
    const cc =
      cleanAuthorEmail && cleanAuthorEmail.toLowerCase() !== IT_EMAIL
        ? cleanAuthorEmail
        : undefined;
    const customFrom = cleanAuthorEmail
      ? `${cleanAuthorName} <${cleanAuthorEmail}>`
      : undefined;

    const safeCompany = escapeHtml(companyName || 'Customer');
    const safeInvoice = escapeHtml(displayInvoiceId);
    const safeAuthor = escapeHtml(cleanAuthorName);
    const safeAuthorEmail = escapeHtml(cleanAuthorEmail);
    const periodText =
      periodStartDate && periodEndDate
        ? `${escapeHtml(periodStartDate)} – ${escapeHtml(periodEndDate)}`
        : billingMonth
          ? escapeHtml(billingMonth)
          : 'N/A';

    const subject = `Invoice Rate Change (${
      mode === 'create' ? 'New Invoice' : 'Edited Invoice'
    }) – ${companyName || 'Customer'} (#${displayInvoiceId})`;

    const rowsHtml = rateChanges
      .map((c) => {
        const badgeBg = c.updateRateMovingForward ? '#e0f2fe' : '#fef3c7';
        const badgeColor = c.updateRateMovingForward ? '#075985' : '#92400e';
        const badgeText = c.updateRateMovingForward ? 'Moving Forward' : '1-Off Only';
        const sourceNote =
          c.rateSource === 'previous_invoice' &&
          c.companyRate !== null &&
          c.companyRate !== undefined
            ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px;">Company record: $${c.companyRate.toFixed(2)}</div>`
            : '';

        return `
          <tr>
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; font-weight: 600; color: #0f172a;">
              ${escapeHtml(c.itemName)}${sourceNote}
            </td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #64748b; text-align: right; font-family: monospace;">
              $${c.previousRate.toFixed(2)}
            </td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; font-weight: 700; color: #095c7b; text-align: right; font-family: monospace;">
              $${c.newRate.toFixed(2)}
            </td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; text-align: center;">
              <span style="display: inline-block; padding: 3px 8px; border-radius: 9999px; font-size: 11px; font-weight: 600; background-color: ${badgeBg}; color: ${badgeColor};">
                ${badgeText}
              </span>
            </td>
          </tr>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Invoice Rate Change Notification</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; }
      .email-padding { padding: 20px 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img
                src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD"
                alt="MailPlus Logo"
                width="135"
                style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;"
              />
            </td>
          </tr>
          <tr>
            <td class="email-padding" style="padding: 32px 28px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <p style="margin: 0 0 10px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #095c7b;">
                Customer Invoicing &bull; Rate Change Alert
              </p>
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                Invoice Item Rate Changed (${actionLabel})
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.6;">
                Hi MailPlus IT Team,<br /><br />
                An item rate was modified while ${mode === 'create' ? 'creating' : 'editing'} an invoice for <strong>${safeCompany}</strong>.
              </p>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 14px 18px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; width: 150px;">Company</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 700; color: #0f172a;">${safeCompany}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b;">Invoice #</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 700; color: #095c7b;">#${safeInvoice}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b;">Billing Period</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${periodText}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b;">Changed By</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeAuthor}${safeAuthorEmail ? ` (${safeAuthorEmail})` : ''}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse; margin-bottom: 24px;">
                <thead>
                  <tr style="background-color: #f1f5f9;">
                    <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #475569; text-align: left; border-bottom: 1px solid #e2e8f0;">Item</th>
                    <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #475569; text-align: right; border-bottom: 1px solid #e2e8f0;">Previous</th>
                    <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #475569; text-align: right; border-bottom: 1px solid #e2e8f0;">New Rate</th>
                    <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: #475569; text-align: center; border-bottom: 1px solid #e2e8f0;">Scope</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHtml}
                </tbody>
              </table>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 12px;">
                <tr>
                  <td align="center" style="padding: 6px 0;">
                    <a
                      href="${companyProfileUrl}"
                      target="_blank"
                      style="display: inline-block; background-color: #095c7b; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 26px; border-radius: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;"
                    >
                      Open Company Profile in ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved. <br />
                If you no longer wish to receive marketing communications, you can&nbsp;
                <a href="${unsubscribeLink}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    await sendPhysicalEmail({
      to: IT_EMAIL,
      cc,
      customFrom,
      subject,
      html,
      leadId: companyId,
      skipTracking: true,
    });
  } catch (emailErr) {
    console.warn('[notifyAndLogInvoiceRateChanges] Failed to send rate change email:', emailErr);
  }
}
