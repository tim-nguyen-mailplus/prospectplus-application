import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { sendPhysicalEmail } from '../src/lib/email-dispatcher';
import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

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

async function main() {
  const syncOnly = process.argv.includes('--sync-only');
  const args = process.argv.slice(2).filter((a) => a !== '--sync-only');
  const recipient = args[0] || 'ankith.ravindran@mailplus.com.au';
  const deckPath = args[1] || path.resolve(process.cwd(), 'docs/november-2026-release-deck.html');

  const { rangeLabel, attachmentName } = getSevenDayWindowSydney();
  const periodLabel = args[2] || rangeLabel;

  if (!fs.existsSync(deckPath)) {
    console.error(`[Weekly Release Deck] Presentation file not found at: ${deckPath}`);
    process.exit(1);
  }

  const deckHtml = fs.readFileSync(deckPath, 'utf-8');
  if (
    !deckHtml.includes(`<meta name="release-deck-period" content="${periodLabel}"`) &&
    !deckHtml.includes(`(${periodLabel})`)
  ) {
    console.error(
      `[Weekly Release Deck] Deck HTML at ${deckPath} does not match target period "${periodLabel}". Run "npx tsx scripts/generate-weekly-release-deck.ts" first.`
    );
    process.exit(1);
  }

  const summaryPath = path.resolve(process.cwd(), 'docs/weekly-release-deck-summary.json');
  let repoSummaries = {
    prospectplus: { count: 0, summary: 'See attached presentation deck for full ProspectPlus CRM release notes.' },
    localmile: { count: 0, summary: 'See attached presentation deck for LocalMile Plus status.' },
    lpo: { count: 0, summary: 'See attached presentation deck for LPO Plus status.' },
    website: { count: 0, summary: 'See attached presentation deck for MailPlus Corporate Website status.' },
  };
  if (fs.existsSync(summaryPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(summaryPath, 'utf-8'));
      if (parsed?.periodLabel === periodLabel && parsed?.repos) {
        repoSummaries = parsed.repos;
      }
    } catch (err) {
      console.warn('[Weekly Release Deck] Could not parse weekly-release-deck-summary.json:', err);
    }
  }

  const subject = `MailPlus Digital Platforms — Weekly Release Deck (${periodLabel} • Last 7 Days)`;

  const html = `<!DOCTYPE html>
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
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 32px 30px 24px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 15px; line-height: 1.6;">
              <div style="display: inline-block; background-color: #e6f2f6; color: #095c7b; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; padding: 4px 10px; border-radius: 999px; margin-bottom: 10px;">
                7-Day Sprint Window: ${periodLabel}
              </div>
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Weekly Platform Updates &amp; Management Presentation Deck
              </h2>
              <p style="margin: 0 0 18px; font-size: 14px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Ankith, please find attached the <strong>MailPlus Digital Ecosystem Weekly Release Presentation Deck</strong> strictly covering production deployments from the <strong>last 7 days (${periodLabel})</strong> across all four core repositories:
              </p>

              <!-- Structured Table Bullet List (Outlook-safe) -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 20px;">
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">📊</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">ProspectPlus CRM (${repoSummaries.prospectplus.count} Releases):</strong> ${repoSummaries.prospectplus.summary}
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">🚚</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">LocalMile Plus (${repoSummaries.localmile.count} Releases):</strong> ${repoSummaries.localmile.summary}
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">🏤</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">LPO Plus (${repoSummaries.lpo.count} Releases):</strong> ${repoSummaries.lpo.summary}
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">🌐</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">MailPlus Corporate Website (${repoSummaries.website.count} Releases):</strong> ${repoSummaries.website.summary}
                  </td>
                </tr>
              </table>

              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin: 0 0 16px;">
                <tr>
                  <td style="font-size: 13px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    📎 <strong>Attached 7-Day Deck:</strong> <code>${attachmentName}</code><br />
                    <span style="color: #64748b; font-size: 12px;">Open the attached HTML deck in any browser and click <strong>Export PDF / Print Deck</strong> in the top-right corner to save a 16:9 PDF copy for management.</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Standardized Brand and Legal Footer -->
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

  const db = getFirestore(adminApp);
  await db.collection('settings').doc('weekly_release_deck').set(
    {
      enabled: true,
      recipients: recipient.split(',').map((e) => e.trim()).filter(Boolean),
      fileName: attachmentName,
      periodLabel,
      subject,
      emailHtml: html,
      deckHtml,
      schedule: '30 8 * * 2 (Australia/Sydney)',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  console.log(`[Weekly Release Deck] Synced 7-day deck (${attachmentName}, ${deckHtml.length} bytes) to Firestore settings/weekly_release_deck.`);

  if (syncOnly) {
    return;
  }

  const result = await sendPhysicalEmail({
    to: recipient,
    subject,
    html,
    skipTracking: true,
    trackingCategory: 'system',
    attachments: [
      {
        name: attachmentName,
        url: `file://${deckPath}`,
      },
    ],
  });

  if (!result.success) {
    console.error('[Weekly Release Deck] Failed to dispatch email:', result.error);
    process.exit(1);
  }

  console.log(`[Weekly Release Deck] Successfully dispatched 7-day deck (${attachmentName}) to ${recipient} (simulated=${result.simulated})`);
}

main().catch((err) => {
  console.error('[Weekly Release Deck] Unhandled error:', err);
  process.exit(1);
});
