import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';
import fetch = require('node-fetch');
import { sendAutomatedEmail, AutomatedEmailAttachment } from './services/emailDispatcher';

/**
 * Scheduled Cloud Function that runs every Tuesday at 8:30 AM (Australia/Sydney)
 * and emails the MailPlus Digital Platforms Release Presentation Deck.
 */
export const sendWeeklyReleaseDeckReport = functions
  .region('australia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 300 })
  .pubsub.schedule('30 8 * * 2')
  .timeZone('Australia/Sydney')
  .onRun(async () => {
    functions.logger.info('Executing scheduled sendWeeklyReleaseDeckReport (Tuesday 8:30 AM Australia/Sydney)...');

    const db = admin.firestore();
    let recipients = ['ankith.ravindran@mailplus.com.au'];
    let fileName = 'november-2026-release-deck.html';
    let deckHtml = '';
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
    const liveDeckUrl = `${appUrl}/november-2026-release-deck.html`;

    try {
      const settingsSnap = await db.collection('settings').doc('weekly_release_deck').get();
      if (settingsSnap.exists) {
        const data = settingsSnap.data();
        if (data) {
          if (data.enabled === false) {
            functions.logger.info('weekly_release_deck is disabled in settings. Skipping.');
            return null;
          }
          if (Array.isArray(data.recipients) && data.recipients.length > 0) {
            recipients = data.recipients;
          }
          if (typeof data.fileName === 'string' && data.fileName.trim()) {
            fileName = data.fileName.trim();
          }
          if (typeof data.deckHtml === 'string' && data.deckHtml.trim()) {
            deckHtml = data.deckHtml;
          }
        }
      }
    } catch (err) {
      functions.logger.error('Failed to read settings/weekly_release_deck from Firestore:', err);
    }

    // Fallback: fetch from live hosted URL if not stored in Firestore
    if (!deckHtml) {
      try {
        const resp = await fetch(liveDeckUrl);
        if (resp.ok) {
          deckHtml = await resp.text();
        }
      } catch (fetchErr) {
        functions.logger.warn('Could not fetch live deck HTML from URL:', fetchErr);
      }
    }

    const periodLabel = new Date().toLocaleDateString('en-AU', {
      timeZone: 'Australia/Sydney',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    const subject = `MailPlus Digital Platforms — Weekly Release & Engineering Deck (${periodLabel})`;

    const emailHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 30px 24px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 15px; line-height: 1.6;">
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Weekly Platform Updates &amp; Management Presentation Deck
              </h2>
              <p style="margin: 0 0 18px; font-size: 14px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Ankith, please find attached the latest <strong>MailPlus Digital Ecosystem Release Presentation Deck</strong> covering production updates across all four core repositories:
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 20px;">
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">📊</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">ProspectPlus CRM:</strong> Invoicing, Accounting Workbench, Bulk Invoice Importer, Ask Prospect+ AI Assistant, NetSuite sync, Customer Cancellations &amp; Loss Intelligence, Public T&amp;Cs, SCF sync, Marketing permissions, and 2FA/Security updates.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">🏤</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">LPO Plus (LPO Connect):</strong> Two-way ProspectPlus CRM sub-customer integration, server-side sync safety net, Admin LPO Impersonation, and Service Area LPO filtering.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">🚚</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">LocalMile Plus:</strong> Bulk Stop Schedules modal, scheduled <code>stopDate</code> support, and automated Franchisee &amp; Dispatcher schedule notifications.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">🌐</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">MailPlus Corporate Website:</strong> Fuel &amp; Logistics Surcharge Terms (Clause 3o), 32.80% surcharge cap disclosure, and shipping surcharge rate updates.
                  </td>
                </tr>
              </table>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin: 0 0 16px;">
                <tr>
                  <td style="font-size: 13px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    📎 <strong>Attached File:</strong> <code>${fileName}</code><br />
                    <span style="color: #64748b; font-size: 12px;">Open the attached HTML deck in any browser and click <strong>Export PDF / Print Deck</strong> in the top-right corner to save a 16:9 PDF copy for management.</span>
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const attachments: AutomatedEmailAttachment[] = [];
    if (deckHtml) {
      attachments.push({
        name: fileName,
        contentBytesBase64: Buffer.from(deckHtml, 'utf-8').toString('base64'),
        contentType: 'text/html',
      });
    }

    const result = await sendAutomatedEmail({
      to: recipients.join(', '),
      subject,
      html: emailHtml,
      attachments,
    });

    await db.collection('settings').doc('weekly_release_deck').set(
      {
        lastSentAt: new Date().toISOString(),
        lastSentSuccess: result.success,
        lastSentSimulated: result.simulated,
        lastSentError: result.error || null,
      },
      { merge: true }
    );

    if (!result.success) {
      functions.logger.error('Failed to send weekly release deck report:', result.error);
    } else {
      functions.logger.info(`Successfully sent weekly release deck report to ${recipients.join(', ')} (simulated=${result.simulated})`);
    }

    return null;
  });

