import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { sendPhysicalEmail } from '../src/lib/email-dispatcher';
import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

async function main() {
  const syncOnly = process.argv.includes('--sync-only');
  const args = process.argv.slice(2).filter((a) => a !== '--sync-only');
  const recipient = args[0] || 'ankith.ravindran@mailplus.com.au';
  const deckPath = args[1] || path.resolve(process.cwd(), 'docs/november-2026-release-deck.html');
  const periodLabel = args[2] || new Date().toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  if (!fs.existsSync(deckPath)) {
    console.error(`[Weekly Release Deck] Presentation file not found at: ${deckPath}`);
    process.exit(1);
  }

  const deckHtml = fs.readFileSync(deckPath, 'utf-8');
  const db = getFirestore(adminApp);
  await db.collection('settings').doc('weekly_release_deck').set(
    {
      enabled: true,
      recipients: recipient.split(',').map((e) => e.trim()).filter(Boolean),
      fileName: path.basename(deckPath),
      deckHtml,
      schedule: '30 8 * * 2 (Australia/Sydney)',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  console.log(`[Weekly Release Deck] Synced ${path.basename(deckPath)} (${deckHtml.length} bytes) to Firestore settings/weekly_release_deck.`);

  if (syncOnly) {
    return;
  }

  const subject = `MailPlus Digital Platforms — Weekly Release & Engineering Deck (${periodLabel})`;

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
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Weekly Platform Updates &amp; Management Presentation Deck
              </h2>
              <p style="margin: 0 0 18px; font-size: 14px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Ankith, please find attached the latest <strong>MailPlus Digital Ecosystem Release Presentation Deck</strong> covering production updates across all four core repositories:
              </p>

              <!-- Structured Table Bullet List (Outlook-safe) -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 20px;">
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 16px;">📊</td>
                  <td valign="top" style="padding: 6px 0; font-size: 14px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong style="color: #0f172a;">ProspectPlus CRM:</strong> Invoicing, Accounting Workbench, NetSuite sync, Customer Cancellations &amp; Loss Intelligence, Public T&amp;Cs, SCF sync, Marketing permissions, and 2FA/Security updates.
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
                    📎 <strong>Attached File:</strong> <code>${path.basename(deckPath)}</code><br />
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

  const result = await sendPhysicalEmail({
    to: recipient,
    subject,
    html,
    skipTracking: true,
    trackingCategory: 'system',
    attachments: [
      {
        name: path.basename(deckPath),
        url: `file://${deckPath}`,
      },
    ],
  });

  if (!result.success) {
    console.error('[Weekly Release Deck] Failed to dispatch email:', result.error);
    process.exit(1);
  }

  console.log(`[Weekly Release Deck] Successfully dispatched deck (${path.basename(deckPath)}) to ${recipient} (simulated=${result.simulated})`);
}

main().catch((err) => {
  console.error('[Weekly Release Deck] Unhandled error:', err);
  process.exit(1);
});
