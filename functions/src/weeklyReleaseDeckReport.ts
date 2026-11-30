import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';
import fetch = require('node-fetch');
import { sendAutomatedEmail, AutomatedEmailAttachment } from './services/emailDispatcher';

function getSevenDayWindowSydney() {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const fmtShort = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  });
  const fmtFull = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const startStr = fmtShort.format(sevenDaysAgo);
  const endStr = fmtFull.format(now);
  const rangeLabel = `${startStr} – ${endStr}`;
  const slug = `${startStr}-${endStr}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    rangeLabel,
    attachmentName: `mailplus-weekly-release-deck-${slug}.html`,
  };
}

function isDeckHtmlForPeriod(html: string, rangeLabel: string): boolean {
  if (!html) return false;
  if (html.includes(`<meta name="release-deck-period" content="${rangeLabel}"`)) {
    return true;
  }
  return html.includes(`Weekly Release Deck (${rangeLabel})`) || html.includes(`(${rangeLabel})`);
}

/**
 * Scheduled Cloud Function that runs every Tuesday at 8:30 AM (Australia/Sydney)
 * and emails the MailPlus Digital Platforms 7-Day Release Presentation Deck.
 */
export const sendWeeklyReleaseDeckReport = functions
  .region('australia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 300 })
  .pubsub.schedule('30 8 * * 2')
  .timeZone('Australia/Sydney')
  .onRun(async () => {
    functions.logger.info('Executing scheduled sendWeeklyReleaseDeckReport (Tuesday 8:30 AM Australia/Sydney)...');

    const db = admin.firestore();
    const { rangeLabel, attachmentName } = getSevenDayWindowSydney();

    let recipients = ['ankith.ravindran@mailplus.com.au'];
    let fileName = attachmentName;
    let deckHtml = '';
    let customEmailHtml = '';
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
          const isCurrentPeriod = typeof data.periodLabel === 'string' && data.periodLabel.trim() === rangeLabel;
          if (isCurrentPeriod) {
            if (typeof data.fileName === 'string' && data.fileName.trim()) {
              fileName = data.fileName.trim();
            }
            if (typeof data.deckHtml === 'string' && data.deckHtml.trim()) {
              deckHtml = data.deckHtml;
            }
            if (typeof data.emailHtml === 'string' && data.emailHtml.trim()) {
              customEmailHtml = data.emailHtml;
            }
          } else {
            functions.logger.info(
              `Firestore settings/weekly_release_deck periodLabel ("${data.periodLabel || ''}") does not match current window ("${rangeLabel}"); ignoring stale cached deck/email/fileName.`
            );
          }
        }
      }
    } catch (err) {
      functions.logger.error('Failed to read settings/weekly_release_deck from Firestore:', err);
    }

    if (!deckHtml) {
      try {
        const resp = await fetch(liveDeckUrl);
        if (resp.ok) {
          const fetchedHtml = await resp.text();
          if (isDeckHtmlForPeriod(fetchedHtml, rangeLabel)) {
            deckHtml = fetchedHtml;
          } else {
            functions.logger.error(
              `Fetched live deck HTML from ${liveDeckUrl} is stale and does not match current window "${rangeLabel}". Refusing to attach stale deck.`
            );
          }
        }
      } catch (fetchErr) {
        functions.logger.warn('Could not fetch live deck HTML from URL:', fetchErr);
      }
    }

    if (!deckHtml) {
      const errorMsg = `No up-to-date release deck HTML found for "${rangeLabel}" in Firestore or ${liveDeckUrl}. Skipping email dispatch to avoid sending a stale deck.`;
      functions.logger.error(errorMsg);
      await db.collection('settings').doc('weekly_release_deck').set(
        {
          lastSentAt: new Date().toISOString(),
          lastSentSuccess: false,
          lastSentSimulated: false,
          lastSentError: errorMsg,
        },
        { merge: true }
      );
      return null;
    }

    const subject = `MailPlus Digital Platforms — Weekly Release Deck (${rangeLabel} • Last 7 Days)`;

    const emailHtml = customEmailHtml || `<!DOCTYPE html>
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
              <div style="display: inline-block; background-color: #e6f2f6; color: #095c7b; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; padding: 4px 10px; border-radius: 999px; margin-bottom: 10px;">
                7-Day Sprint Window: ${rangeLabel}
              </div>
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Weekly Platform Updates &amp; Management Presentation Deck
              </h2>
              <p style="margin: 0 0 18px; font-size: 14px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Ankith, please find attached the <strong>MailPlus Digital Ecosystem Weekly Release Presentation Deck</strong> strictly covering production deployments from the <strong>last 7 days (${rangeLabel})</strong> across all four core repositories.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin: 0 0 16px;">
                <tr>
                  <td style="font-size: 13px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    📎 <strong>Attached 7-Day Deck:</strong> <code>${fileName}</code><br />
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
