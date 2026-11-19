import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import {
  buildOverdueInvoicesEmailHtml,
  OverdueInvoicesEmailParams,
} from './debt-management-email-templates';

export { buildOverdueInvoicesEmailHtml, type OverdueInvoicesEmailParams };

/**
 * Dispatches the overdue invoices / account statement email to the specified customer recipients.
 */
export async function sendOverdueInvoicesEmail(params: OverdueInvoicesEmailParams) {
  const html = buildOverdueInvoicesEmailHtml(params);

  const cleanRecipients = params.recipientEmails
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));

  if (cleanRecipients.length === 0) {
    throw new Error('At least one valid recipient email address is required.');
  }

  const cleanCc = (params.ccEmails || [])
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));

  return await sendPhysicalEmail({
    to: cleanRecipients.join(', '),
    cc: cleanCc.length > 0 ? cleanCc.join(', ') : undefined,
    subject: params.subject,
    html,
    attachments: params.attachments,
    customFrom: params.collectorEmail
      ? `${params.collectorName || 'MailPlus Credit Management'} <${params.collectorEmail}>`
      : undefined,
    trackingCategory: 'debt_management_statement',
  });
}
