import { sendPhysicalEmail } from '@/lib/email-dispatcher';

const SIGNED_STATUS_SET = new Set([
  'signed',
  'won',
  'signed customer',
  'customer - signed',
  'customer-signed',
]);

export function isSignedStatusValue(val: unknown): boolean {
  return typeof val === 'string' && SIGNED_STATUS_SET.has(val.trim().toLowerCase());
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface LostStatusMismatchAlertParams {
  leadId: string;
  collectionName: string;
  endpoint: string;
  existingData: Record<string, any>;
  attemptedValues: {
    customerStatus?: unknown;
    status?: unknown;
    netsuiteLeadStatus?: unknown;
  };
  strippedFields: string[];
  preservedStatus: string;
}

/**
 * Sends an alert email to ankith.ravindran@mailplus.com.au and mailplusit@mailplus.com.au
 * when an external API sync attempts to revert a Lost Customer in the `companies` collection back to Signed.
 */
export async function notifyLostCustomerStatusMismatch(
  params: LostStatusMismatchAlertParams
): Promise<void> {
  const {
    leadId,
    collectionName,
    endpoint,
    existingData,
    attemptedValues,
    strippedFields,
    preservedStatus,
  } = params;

  if (collectionName !== 'companies') {
    return;
  }

  const hasSignedAttempt =
    (strippedFields.includes('customerStatus') && isSignedStatusValue(attemptedValues.customerStatus)) ||
    (strippedFields.includes('status') && isSignedStatusValue(attemptedValues.status)) ||
    (strippedFields.includes('netsuiteLeadStatus') && isSignedStatusValue(attemptedValues.netsuiteLeadStatus));

  if (!hasSignedAttempt) {
    return;
  }

  const companyName = String(existingData.companyName || 'Unknown Company').trim();
  const prospectPlusId = String(existingData.prospectPlusId || '').trim();
  const netsuiteId = String(
    existingData.netsuiteId || existingData.internalid || existingData.internalId || ''
  ).trim();
  const cancelDate = String(
    existingData.cancellationDate || existingData.cancellationdate || ''
  ).trim();

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');
  const recordPath = collectionName === 'companies' ? `/companies/${leadId}` : `/leads/${leadId}`;
  const recordUrl = `${appUrl}${recordPath}`;

  const attemptedSummary = strippedFields
    .map((field) => `${field}: "${String((attemptedValues as Record<string, unknown>)[field] ?? '')}"`)
    .join(', ');

  const subject = `Status Mismatch Alert: ${companyName} (${prospectPlusId || leadId}) — NetSuite vs ProspectPlus`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 30px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <h2 style="margin: 0 0 12px; font-size: 18px; color: #095c7b; font-weight: 700;">
                NetSuite vs ProspectPlus Status Mismatch
              </h2>
              <p style="margin: 0 0 16px; color: #334155;">
                An external API update attempted to change a <strong>Lost Customer</strong> back to <strong>Signed</strong> in Firebase.
                The status in ProspectPlus was <strong>not updated</strong> (blocked by the status guard), so NetSuite and ProspectPlus are currently out of sync and need to be checked.
              </p>
              <table width="100%" cellpadding="8" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 20px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
                <tr style="background-color: #f8fafc;">
                  <td width="180" style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Company Name</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(companyName)}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Prospect+ ID / Doc ID</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(prospectPlusId || 'N/A')} (${escapeHtml(collectionName)}/${escapeHtml(leadId)})</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">NetSuite ID</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(netsuiteId || 'N/A')}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">ProspectPlus Status (Kept)</td>
                  <td style="color: #b91c1c; font-weight: 600; border-bottom: 1px solid #e2e8f0;">${escapeHtml(preservedStatus || 'Lost Customer')}</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Attempted External Status</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(attemptedSummary)}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Cancellation Date</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(cancelDate || 'N/A')}</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569;">API Endpoint</td>
                  <td style="color: #0f172a;">${escapeHtml(endpoint)}</td>
                </tr>
              </table>
              <p style="margin: 0 0 8px;">
                <a href="${escapeHtml(recordUrl)}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: 600; font-size: 13px;">
                  View Record in ProspectPlus
                </a>
              </p>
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
                Automated system alert from ProspectPlus.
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
    to: 'ankith.ravindran@mailplus.com.au',
    cc: 'mailplusit@mailplus.com.au',
    subject,
    html,
    customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
    leadId,
    prospectPlusId: prospectPlusId || undefined,
    trackingCategory: 'system',
    skipTracking: true,
    saveToSentItems: false,
  }).catch((err) => {
    console.error(`[LostStatusMismatchAlert] Failed to send alert email for ${leadId}:`, err);
  });
}

export interface MissingCompanyExternalApiAlertParams {
  docId: string;
  method: string;
  endpoint: string;
  payload?: Record<string, any> | null;
}

/**
 * Sends an alert email to ankith.ravindran@mailplus.com.au when /api/v1/companies/[id]
 * is called for a `companies/{docId}` document that does not exist.
 */
export async function notifyMissingCompanyOnExternalApi(
  params: MissingCompanyExternalApiAlertParams
): Promise<void> {
  const { docId, method, endpoint, payload } = params;
  const companyName = String(payload?.companyName || payload?.name || '').trim();
  const entityId = String(payload?.entityId || payload?.customerEntityId || '').trim();
  const franchisee = String(payload?.franchisee || payload?.franchiseeName || '').trim();

  const subject = `Missing Company Alert: companies/${docId}${companyName ? ` (${companyName})` : ''} not found — ${method}`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 30px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <h2 style="margin: 0 0 12px; font-size: 18px; color: #095c7b; font-weight: 700;">
                Company Document Not Found on External API
              </h2>
              <p style="margin: 0 0 16px; color: #334155;">
                An external API request to <strong>${escapeHtml(endpoint)}</strong> (${escapeHtml(method)}) targeted a document ID that does not exist in the <code>companies</code> collection.
              </p>
              <table width="100%" cellpadding="8" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 20px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
                <tr style="background-color: #f8fafc;">
                  <td width="180" style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Requested Doc ID</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">companies/${escapeHtml(docId)}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">HTTP Method</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(method)}</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Payload Company Name</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(companyName || 'N/A')}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Payload Entity ID</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(entityId || 'N/A')}</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569;">Payload Franchisee</td>
                  <td style="color: #0f172a;">${escapeHtml(franchisee || 'N/A')}</td>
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
                Automated system alert from ProspectPlus.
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
    to: 'ankith.ravindran@mailplus.com.au',
    subject,
    html,
    customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
    leadId: docId,
    trackingCategory: 'system',
    skipTracking: true,
    saveToSentItems: false,
  }).catch((err) => {
    console.error(`[MissingCompanyExternalApiAlert] Failed to send alert email for ${docId}:`, err);
  });
}

export interface CompanyEntityIdMismatchAlertParams {
  docId: string;
  method: string;
  endpoint: string;
  existingData: Record<string, any>;
  existingEntityId: string;
  incomingEntityId: string;
  payload: Record<string, any>;
}

/**
 * Sends an alert email to ankith.ravindran@mailplus.com.au when /api/v1/companies/[id]
 * attempts to update a company whose existing `entityId` (Customer ID) differs from the payload's.
 * The update is blocked before any Firestore write occurs.
 */
export async function notifyCompanyEntityIdMismatch(
  params: CompanyEntityIdMismatchAlertParams
): Promise<void> {
  const {
    docId,
    method,
    endpoint,
    existingData,
    existingEntityId,
    incomingEntityId,
    payload,
  } = params;

  const existingCompanyName = String(existingData.companyName || 'Unknown Company').trim();
  const incomingCompanyName = String(payload.companyName || payload.name || '').trim();
  const incomingFranchisee = String(payload.franchisee || payload.franchiseeName || '').trim();

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');
  const recordUrl = `${appUrl}/companies/${docId}`;

  const subject = `Blocked Update (Customer ID Mismatch): companies/${docId} (${existingEntityId} vs ${incomingEntityId})`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 30px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <h2 style="margin: 0 0 12px; font-size: 18px; color: #b91c1c; font-weight: 700;">
                External API Update Blocked — Customer ID Mismatch
              </h2>
              <p style="margin: 0 0 16px; color: #334155;">
                An external API request to <strong>${escapeHtml(endpoint)}</strong> (${escapeHtml(method)}) attempted to update <code>companies/${escapeHtml(docId)}</code> with a different <strong>Customer ID (<code>entityId</code>)</strong>.
                The request was <strong>stopped</strong> and <strong>no changes were saved</strong> to Firestore.
              </p>
              <table width="100%" cellpadding="8" cellspacing="0" border="0" style="border-collapse: collapse; margin: 0 0 20px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px;">
                <tr style="background-color: #f8fafc;">
                  <td width="190" style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Target Doc ID</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">companies/${escapeHtml(docId)}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Existing Company Name</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(existingCompanyName)}</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Existing Customer ID</td>
                  <td style="color: #0f172a; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${escapeHtml(existingEntityId)}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Incoming Customer ID</td>
                  <td style="color: #b91c1c; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${escapeHtml(incomingEntityId)}</td>
                </tr>
                <tr style="background-color: #f8fafc;">
                  <td style="font-weight: 600; color: #475569; border-bottom: 1px solid #e2e8f0;">Incoming Company Name</td>
                  <td style="color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(incomingCompanyName || 'N/A')}</td>
                </tr>
                <tr>
                  <td style="font-weight: 600; color: #475569;">Incoming Franchisee</td>
                  <td style="color: #0f172a;">${escapeHtml(incomingFranchisee || 'N/A')}</td>
                </tr>
              </table>
              <p style="margin: 0 0 8px;">
                <a href="${escapeHtml(recordUrl)}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: 600; font-size: 13px;">
                  View Record in ProspectPlus
                </a>
              </p>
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
                Automated system alert from ProspectPlus.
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
    to: 'ankith.ravindran@mailplus.com.au',
    subject,
    html,
    customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
    leadId: docId,
    trackingCategory: 'system',
    skipTracking: true,
    saveToSentItems: false,
  }).catch((err) => {
    console.error(`[CompanyEntityIdMismatchAlert] Failed to send alert email for ${docId}:`, err);
  });
}
