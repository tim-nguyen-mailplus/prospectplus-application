import nodemailer from 'nodemailer';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

export interface EmailAttachment {
  name: string;
  url?: string;
  contentBase64?: string;
  contentType?: string;
}

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB decoded cap
const ATTACHMENT_FETCH_TIMEOUT_MS = 10_000;
const ALLOWED_ATTACHMENT_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
  'lh3.googleusercontent.com',
  'prospect.mailplus.com.au',
  'prospectplus.com.au',
]);

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  // Reject IPv4 literals (including private, loopback, link-local, metadata 169.254.169.254)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return true;
  }
  // Reject IPv6 literals
  if (host.includes(':')) {
    return true;
  }
  return false;
}

async function resolveSafeAttachmentBytes(
  att: EmailAttachment
): Promise<{ filename: string; contentBase64: string; contentType?: string } | null> {
  const filename = (att?.name || 'attachment').trim() || 'attachment';

  if (typeof att?.contentBase64 === 'string' && att.contentBase64.length > 0) {
    const cleanB64 = att.contentBase64.replace(/\s+/g, '');
    const estimatedBytes = Math.floor((cleanB64.length * 3) / 4);
    if (estimatedBytes > MAX_ATTACHMENT_BYTES) {
      console.warn(`[Email Dispatcher] Attachment ${filename} exceeds ${MAX_ATTACHMENT_BYTES} byte limit.`);
      return null;
    }
    return { filename, contentBase64: cleanB64, contentType: att.contentType };
  }

  const rawUrl = typeof att?.url === 'string' ? att.url.trim() : '';
  if (!rawUrl) return null;

  if (rawUrl.startsWith('data:')) {
    const commaIdx = rawUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const meta = rawUrl.slice(5, commaIdx);
    const payload = rawUrl.slice(commaIdx + 1);
    const isBase64 = /;base64/i.test(meta);
    const buf = isBase64
      ? Buffer.from(payload, 'base64')
      : Buffer.from(decodeURIComponent(payload), 'utf8');
    if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
      console.warn(`[Email Dispatcher] Data URI attachment ${filename} invalid or exceeds size limit.`);
      return null;
    }
    const contentType = meta.split(';')[0] || att.contentType;
    return { filename, contentBase64: buf.toString('base64'), contentType };
  }

  // Block local filesystem paths and non-HTTPS schemes
  if (rawUrl.startsWith('/') || rawUrl.startsWith('file://')) {
    console.warn(`[Email Dispatcher] Rejected local path attachment for ${filename}. Pass contentBase64 from trusted server callers.`);
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    console.warn(`[Email Dispatcher] Rejected invalid attachment URL for ${filename}.`);
    return null;
  }

  if (parsed.protocol !== 'https:') {
    console.warn(`[Email Dispatcher] Rejected non-HTTPS attachment URL for ${filename}.`);
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isDisallowedHostname(hostname) || !ALLOWED_ATTACHMENT_HOSTS.has(hostname)) {
    console.warn(`[Email Dispatcher] Rejected untrusted attachment host "${hostname}" for ${filename}.`);
    return null;
  }

  try {
    const fetchRes = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(ATTACHMENT_FETCH_TIMEOUT_MS),
    });
    if (!fetchRes.ok) {
      console.warn(`[Email Dispatcher] Attachment fetch failed (${fetchRes.status}) for ${filename}.`);
      return null;
    }
    const contentLengthHeader = fetchRes.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_ATTACHMENT_BYTES) {
      console.warn(`[Email Dispatcher] Attachment ${filename} Content-Length exceeds size limit.`);
      return null;
    }
    const arrayBuffer = await fetchRes.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_ATTACHMENT_BYTES) {
      console.warn(`[Email Dispatcher] Attachment ${filename} body exceeds size limit.`);
      return null;
    }
    return {
      filename,
      contentBase64: Buffer.from(arrayBuffer).toString('base64'),
      contentType: fetchRes.headers.get('content-type') || att.contentType,
    };
  } catch (err) {
    console.error(`[Email Dispatcher] Failed to fetch attachment ${filename}:`, err);
    return null;
  }
}

interface EmailDispatchOptions {
  to: string;
  subject: string;
  html: string;
  customFrom?: string;
  cc?: string;
  bcc?: string;
  leadId?: string;
  prospectPlusId?: string;
  attachments?: EmailAttachment[];
  ticketId?: string;
  notifyOnOpen?: boolean;
  notifyUserId?: string;
  notifyUserEmail?: string;
  trackingCategory?: 'quote' | 'signup' | 'nurture' | 'custom' | 'system' | string;
  skipTracking?: boolean;
  campaignId?: string;
  campaignName?: string;
  deliveryId?: string;
  saveToSentItems?: boolean;
}

function extractCleanEmail(toField: string): string {
  const match = toField.match(/<([^>]+)>/);
  if (match) {
    return match[1].trim().toLowerCase();
  }
  return toField.split(',')[0].trim().toLowerCase();
}

function extractSenderDisplayName(fromField?: string): string {
  if (!fromField) return '';
  const match = fromField.match(/^([^<]+)<[^>]+>/);
  if (match && match[1]) {
    return match[1].trim().replace(/^["']|["']$/g, '').trim();
  }
  return '';
}

function isInternalRecipient(toField: string): boolean {
  if (!toField) return false;
  const parts = toField.split(',');
  for (const part of parts) {
    const match = part.match(/<([^>]+)>/);
    const email = match ? match[1].trim().toLowerCase() : part.trim().toLowerCase();
    if (email && !email.endsWith('@mailplus.com.au')) {
      return false;
    }
  }
  return true;
}

/**
 * Wraps HTML <a> hyperlinks into click tracking redirects.
 * Extracts button text or labels (such as "[Review & Confirm Your Details]") so that click analytics
 * accurately identifies which action button was clicked in real-time.
 */
export function wrapLinksWithTracking(html: string, deliveryId: string, baseUrl: string): string {
  if (!html || !deliveryId) return html;

  // Regex to match <a ... href="..." ...>...</a>
  const fullAnchorRegex = /<a([\s\S]*?)href=(["'])([\s\S]*?)\2([\s\S]*?)>([\s\S]*?)<\/a>/gi;

  return html.replace(fullAnchorRegex, (fullMatch, beforeHref, quote, rawUrl, afterHref, innerText) => {
    let url = (rawUrl || '').trim();

    // Ignore non-http, mailto, tel, anchors or already-tracked urls
    if (
      !url ||
      url.startsWith('mailto:') ||
      url.startsWith('tel:') ||
      url.startsWith('#') ||
      url.includes('/api/campaigns/track/')
    ) {
      return fullMatch;
    }

    // Convert relative URLs to full absolute URLs
    if (url.startsWith('/')) {
      url = `${baseUrl}${url}`;
    }

    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      return fullMatch;
    }

    // Extract button or link label
    // 1. Check data-btn-label="XYZ" or data-label="XYZ"
    // 2. Check aria-label="XYZ" or title="XYZ"
    // 3. Clean inner text (strip HTML tags, decode entities)
    let label = '';
    const labelMatch =
      (beforeHref + afterHref).match(/data-btn-label=(["'])(.*?)\1/i) ||
      (beforeHref + afterHref).match(/data-label=(["'])(.*?)\1/i) ||
      (beforeHref + afterHref).match(/aria-label=(["'])(.*?)\1/i) ||
      (beforeHref + afterHref).match(/title=(["'])(.*?)\1/i);

    if (labelMatch && labelMatch[2]) {
      label = labelMatch[2].trim();
    } else {
      const cleaned = innerText
        .replace(/<[^>]+>/g, '') // remove inner HTML tags like <span> or <strong>
        .replace(/&amp;/g, '&')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned && cleaned.length <= 120) {
        label = cleaned;
      }
    }

    const btnParam = label ? `&btn=${encodeURIComponent(label)}` : '';
    const trackingUrl = `${baseUrl}/api/campaigns/track/click?id=${deliveryId}&url=${encodeURIComponent(url)}${btnParam}`;

    return `<a${beforeHref}href=${quote}${trackingUrl}${quote}${afterHref}>${innerText}</a>`;
  });
}

const alertCooldowns = new Map<string, number>();
const ALERT_COOLDOWN_MS = 15 * 60 * 1000; // 15-minute cooldown per sender/campaign to prevent inbox flooding during bulk campaigns

async function notifyAdminOfSenderFallback({
  failedSender,
  primaryFallbackSender,
  campaignName,
  campaignId,
  recipientEmail,
  subject,
  graphError,
  accessToken
}: {
  failedSender: string;
  primaryFallbackSender: string;
  campaignName?: string;
  campaignId?: string;
  recipientEmail: string;
  subject: string;
  graphError: string;
  accessToken: string;
}) {
  const adminAlertEmail = 'ankith.ravindran@mailplus.com.au';
  const cooldownKey = `${failedSender.toLowerCase()}:${campaignId || 'direct'}`;
  const now = Date.now();
  const lastSent = alertCooldowns.get(cooldownKey) || 0;

  if (now - lastSent < ALERT_COOLDOWN_MS) {
    console.log(`[Email Dispatcher] Alert for failed sender ${failedSender} throttled (already sent in last 15m).`);
    return;
  }
  alertCooldowns.set(cooldownKey, now);

  const cleanError = graphError.length > 500 ? graphError.slice(0, 500) + '...' : graphError;
  const alertSubject = `[Action Required] Sent Items Warning: Unable to send as ${failedSender}`;

  const alertHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${alertSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 32px 28px; color: #2d3748; line-height: 1.6; font-size: 14px;">
              <div style="background-color: #fff5f5; border-left: 4px solid #e53e3e; padding: 14px 16px; border-radius: 6px; margin-bottom: 24px;">
                <p style="margin: 0; font-weight: 700; color: #9b2c2c; font-size: 15px;">
                  Sent Items Dispatch Warning
                </p>
                <p style="margin: 6px 0 0; color: #742a2a; font-size: 13px;">
                  Outbound email could not be sent directly via <strong>${failedSender}</strong>. Consequently, sent messages <strong>could not be attached to ${failedSender}'s Sent Items folder</strong>.
                </p>
              </div>

              <p style="margin: 0 0 16px; color: #4a5568; font-size: 14px;">
                Hi Ankith,
              </p>

              <p style="margin: 0 0 18px; color: #4a5568; font-size: 14px; line-height: 1.6;">
                A campaign or automated outbound message was dispatched with <strong>${failedSender}</strong> as the designated sender. However, Microsoft 365 Exchange rejected direct transmission via this mailbox.
              </p>

              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 22px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #718096; width: 35%; border-bottom: 1px solid #e2e8f0;">Attempted Sender:</td>
                  <td style="padding: 12px 16px; font-size: 13px; font-weight: 600; color: #1a202c; border-bottom: 1px solid #e2e8f0;">${failedSender}</td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #718096; border-bottom: 1px solid #e2e8f0;">Campaign:</td>
                  <td style="padding: 12px 16px; font-size: 13px; color: #1a202c; border-bottom: 1px solid #e2e8f0;">${campaignName || campaignId || 'Direct Outbound'}</td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #718096; border-bottom: 1px solid #e2e8f0;">Sample Recipient:</td>
                  <td style="padding: 12px 16px; font-size: 13px; color: #1a202c; border-bottom: 1px solid #e2e8f0;">${recipientEmail}</td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #718096; border-bottom: 1px solid #e2e8f0;">Subject:</td>
                  <td style="padding: 12px 16px; font-size: 13px; color: #1a202c; border-bottom: 1px solid #e2e8f0;">${subject}</td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #718096;">Relayed Via:</td>
                  <td style="padding: 12px 16px; font-size: 13px; color: #095c7b; font-weight: 600;">${primaryFallbackSender} (Reply-To preserved)</td>
                </tr>
              </table>

              <h4 style="margin: 0 0 8px; font-size: 13px; color: #4a5568; text-transform: uppercase; letter-spacing: 0.5px;">
                Microsoft 365 Error Diagnostic
              </h4>
              <div style="background-color: #2d3748; color: #e2e8f0; padding: 12px; border-radius: 6px; font-family: monospace; font-size: 12px; margin-bottom: 22px; word-break: break-all;">
                ${cleanError}
              </div>

              <h4 style="margin: 0 0 8px; font-size: 13px; color: #4a5568; text-transform: uppercase; letter-spacing: 0.5px;">
                How to resolve in Microsoft 365
              </h4>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 16px;">
                <tr>
                  <td width="24" valign="top" style="padding-top: 2px; color: #095c7b; font-weight: 700;">1.</td>
                  <td style="font-size: 13px; color: #4a5568; padding-bottom: 8px;">
                    Ensure <strong>${failedSender}</strong> exists as a licensed User Mailbox or a free <strong>Shared Mailbox</strong> in Microsoft 365 Admin Center (aliases and distribution groups do not have their own Sent Items folder).
                  </td>
                </tr>
                <tr>
                  <td width="24" valign="top" style="padding-top: 2px; color: #095c7b; font-weight: 700;">2.</td>
                  <td style="font-size: 13px; color: #4a5568;">
                    If an Exchange Online <code>ApplicationAccessPolicy</code> is active in PowerShell, ensure <strong>${failedSender}</strong> is added to the authorized mail-enabled security group for the Azure App Registration.
                  </td>
                </tr>
              </table>

              <p style="margin: 18px 0 0; font-size: 12px; color: #718096; line-height: 1.5; font-style: italic;">
                Note: The customer/lead still received this email via relay. Additional failure alerts for this mailbox are muted for 15 minutes to prevent inbox flooding.
              </p>
            </td>
          </tr>

          <!-- Standard Brand Footer -->
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 25px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                Automated System Notification &bull; MailPlus Outbound CRM Platform
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    const alertSendUrl = `https://graph.microsoft.com/v1.0/users/${primaryFallbackSender}/sendMail`;
    await fetch(alertSendUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          subject: alertSubject,
          body: {
            contentType: 'HTML',
            content: alertHtml
          },
          toRecipients: [{ emailAddress: { address: adminAlertEmail } }]
        },
        saveToSentItems: false
      })
    });
    console.log(`[Email Dispatcher] Sent Items Warning alert email dispatched to ${adminAlertEmail} for failed sender ${failedSender}.`);
  } catch (alertErr) {
    console.error(`[Email Dispatcher] Failed to send fallback alert email:`, alertErr);
  }
}

export async function sendPhysicalEmail({ to, subject, html, customFrom, cc, bcc, leadId, prospectPlusId, attachments, ticketId, notifyOnOpen, notifyUserId, notifyUserEmail, trackingCategory, skipTracking, campaignId, campaignName, deliveryId: providedDeliveryId, saveToSentItems }: EmailDispatchOptions): Promise<{ success: boolean; simulated: boolean; error?: string }> {
  try {
    const configSnap = await db.collection('outlook_integrations').doc('active_config').get();
    if (!configSnap.exists) {
      console.warn('[Email Dispatcher] No active config found. Defaulting to simulation mode.');
      return { success: true, simulated: true };
    }

    const config = configSnap.data();
    if (!config) {
      return { success: true, simulated: true };
    }

    const { type, senderEmail } = config;
    
    // Extract clean email address from customFrom if present
    const cleanCustomFrom = customFrom ? extractCleanEmail(customFrom) : '';
    const lowerSubject = (subject || '').toLowerCase();
    const isWelcomeOrResetEmail = lowerSubject.includes('welcome') || lowerSubject.includes('password') || lowerSubject.includes('reset');

    let cleanSender = cleanCustomFrom;
    let effectiveCustomFrom = customFrom;

    if (!cleanSender && isWelcomeOrResetEmail) {
      cleanSender = 'mailplusit@mailplus.com.au';
      effectiveCustomFrom = 'MailPlus IT Support <mailplusit@mailplus.com.au>';
    }

    // Determine the actual active sender to route from
    let finalSender = (cleanSender && cleanSender.endsWith('@mailplus.com.au')) ? cleanSender : senderEmail;
    if (subject && subject.trim().toLowerCase().startsWith('message from customer')) {
      finalSender = 'customerservice@mailplus.com.au';
    }

    let finalCc = cc;
    if (ticketId) {
      const ccList = finalCc ? finalCc.split(',').map(e => e.trim()).filter(Boolean) : [];
      if (!ccList.some(e => e.toLowerCase() === 'tracking@mailplus.com.au')) {
        ccList.push('tracking@mailplus.com.au');
      }
      finalCc = ccList.join(', ');
    }

    // Resolve prospectPlusId
    let finalProspectPlusId = prospectPlusId;
    if (!finalProspectPlusId) {
      try {
        if (leadId) {
          const leadSnap = await db.collection('leads').doc(leadId).get();
          if (leadSnap.exists) {
            finalProspectPlusId = leadSnap.data()?.prospectPlusId;
          }
        } else {
          const cleanEmail = extractCleanEmail(to);
          if (cleanEmail) {
            const contactsSnap = await db.collectionGroup('contacts').where('email', '==', cleanEmail).limit(1).get();
            if (!contactsSnap.empty) {
              const leadRef = contactsSnap.docs[0].ref.parent.parent;
              if (leadRef) {
                const leadSnap = await leadRef.get();
                if (leadSnap.exists) {
                  finalProspectPlusId = leadSnap.data()?.prospectPlusId;
                }
              }
            }
          }
        }
      } catch (lookupErr) {
        console.error('[Email Dispatcher] Error looking up prospectPlusId:', lookupErr);
      }
    }

    let updatedHtml = html;
    let deliveryId: string | null = providedDeliveryId || null;

    if (!skipTracking && html) {
      try {
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
        const deliveryRef = deliveryId 
          ? db.collection('campaign_deliveries').doc(deliveryId) 
          : db.collection('campaign_deliveries').doc();
        deliveryId = deliveryRef.id;

        // Wrap links in click tracking if not already wrapped
        if (!updatedHtml.includes('/api/campaigns/track/click')) {
          updatedHtml = wrapLinksWithTracking(updatedHtml, deliveryId, baseUrl);
        }

        let resolvedCompanyName: string | null = null;
        let resolvedLeadName: string | null = null;

        if (leadId) {
          try {
            const leadSnap = await db.collection('leads').doc(leadId).get();
            if (leadSnap.exists) {
              const leadData = leadSnap.data();
              resolvedCompanyName = leadData?.companyName || leadData?.company_name || null;
              resolvedLeadName = leadData?.displayName || leadData?.firstName || null;
            } else {
              const compSnap = await db.collection('companies').doc(leadId).get();
              if (compSnap.exists) {
                const compData = compSnap.data();
                resolvedCompanyName = compData?.companyName || compData?.company_name || null;
              }
            }
          } catch (e) {
            console.error('[Email Dispatcher] Error looking up companyName:', e);
          }
        }

        // Inject open tracking pixel if not already present
        if (!updatedHtml.includes('/api/campaigns/track/open')) {
          const trackingPixel = `<img src="${baseUrl}/api/campaigns/track/open?id=${deliveryId}" width="1" height="1" border="0" alt="" style="display:block; width:1px; height:1px; border:0; outline:none; text-decoration:none;" />`;

          if (updatedHtml.toLowerCase().includes('</body>')) {
            const bodyCloseIndex = updatedHtml.toLowerCase().lastIndexOf('</body>');
            updatedHtml = updatedHtml.slice(0, bodyCloseIndex) + trackingPixel + updatedHtml.slice(bodyCloseIndex);
          } else if (updatedHtml.toLowerCase().includes('</td>')) {
            const tdCloseIndex = updatedHtml.toLowerCase().lastIndexOf('</td>');
            updatedHtml = updatedHtml.slice(0, tdCloseIndex) + trackingPixel + updatedHtml.slice(tdCloseIndex);
          } else {
            updatedHtml += trackingPixel;
          }
        }

        await deliveryRef.set({
          id: deliveryId,
          campaignId: campaignId || 'direct',
          campaignName: campaignName || 'Direct Outbound',
          leadId: leadId || null,
          leadEmail: extractCleanEmail(to),
          companyName: resolvedCompanyName || null,
          leadName: resolvedLeadName || null,
          subject,
          sentAt: new Date().toISOString(),
          status: 'delivered',
          openedAt: [],
          clickedAt: [],
          clickEvents: [],
          clickedButtons: [],
          notifyOnOpen: !!notifyOnOpen,
          notifyUserId: notifyUserId || null,
          notifyUserEmail: notifyUserEmail || null,
          trackingCategory: trackingCategory || 'custom',
          customFrom: finalSender
        }, { merge: true });
      } catch (trackErr) {
        console.error('[Email Dispatcher] Error initializing tracking pixel:', trackErr);
      }
    }

    if (finalProspectPlusId && !isInternalRecipient(to)) {
      const idBadge = `<div class="prospectplus-id-badge" style="text-align: center; font-size: 10px; color: #a0aec0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 15px 0; user-select: all;">ID: ${finalProspectPlusId}</div>`;
      const bodyCloseIndex = updatedHtml.toLowerCase().lastIndexOf('</body>');
      if (bodyCloseIndex !== -1) {
        updatedHtml = updatedHtml.slice(0, bodyCloseIndex) + '\n' + idBadge + '\n' + updatedHtml.slice(bodyCloseIndex);
      } else {
        updatedHtml = updatedHtml + '\n' + idBadge;
      }
    }

    // Check if credentials are mock/test values or missing
    if (type === 'smtp') {
      const { host, port, username, password } = config;
      if (!host || host.includes('example.com') || !password || password === 'invalid' || password === 'test' || password === '') {
        console.log('[Email Dispatcher] SMTP using mock/placeholder credentials. Running in Simulation mode.');
        return { success: true, simulated: true };
      }

      // Real SMTP Dispatch
      const transporter = nodemailer.createTransport({
        host,
        port: parseInt(port || '587', 10),
        secure: config.secure === 'ssl',
        auth: {
          user: username || senderEmail,
          pass: password
        },
        tls: {
          rejectUnauthorized: false
        }
      });

      const smtpAttachments: Array<{ filename: string; content: Buffer; contentType?: string }> = [];
      if (attachments && attachments.length > 0) {
        for (const att of attachments) {
          const resolved = await resolveSafeAttachmentBytes(att);
          if (resolved) {
            smtpAttachments.push({
              filename: resolved.filename,
              content: Buffer.from(resolved.contentBase64, 'base64'),
              ...(resolved.contentType ? { contentType: resolved.contentType } : {}),
            });
          }
        }
      }

      const activeCustomFrom = effectiveCustomFrom || customFrom;
      const fromHeader = activeCustomFrom ? activeCustomFrom : `"${config.senderName || 'MailPlus Outbound'}" <${finalSender}>`;

      const validToString = (to || '').split(',').map(e => e.trim()).filter(Boolean).join(', ');
      const validCcString = finalCc ? finalCc.split(',').map(e => e.trim()).filter(Boolean).join(', ') : undefined;
      const validBccString = bcc ? bcc.split(',').map(e => e.trim()).filter(Boolean).join(', ') : undefined;

      await transporter.sendMail({
        from: fromHeader,
        replyTo: activeCustomFrom || undefined,
        to: validToString,
        cc: validCcString,
        bcc: validBccString,
        subject,
        html: updatedHtml,
        attachments: smtpAttachments
      });

      return { success: true, simulated: false };

    } else if (type === 'graph') {
      const { clientId, tenantId, clientSecret } = config;
      if (!clientId || !tenantId || !clientSecret || clientSecret === 'invalid' || clientSecret === 'test' || clientSecret === '') {
        console.log('[Email Dispatcher] MS Graph using mock/placeholder credentials. Running in Simulation mode.');
        return { success: true, simulated: true };
      }

      // Real Microsoft Graph API Modern Auth Dispatch
      const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
      const tokenBody = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'https://graph.microsoft.com/.default'
      });

      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString()
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        throw new Error(`Azure AD Auth Failed: ${errText}`);
      }

      const tokenData = await tokenRes.json();
      const accessToken = tokenData.access_token;

      const graphAttachments = [];
      if (attachments && attachments.length > 0) {
        for (const att of attachments) {
          const resolved = await resolveSafeAttachmentBytes(att);
          if (resolved) {
            graphAttachments.push({
              '@odata.type': '#microsoft.graph.fileAttachment',
              name: resolved.filename,
              contentBytes: resolved.contentBase64,
            });
          }
        }
      }

      const validToRecipients = (to || '')
        .split(',')
        .map(e => e.trim())
        .filter(Boolean)
        .map(address => ({ emailAddress: { address } }));

      if (validToRecipients.length === 0) {
        console.warn('[Email Dispatcher] No valid recipients in "to" field. Skipping transmission.');
        return { success: false, simulated: false, error: 'No valid recipient email address specified.' };
      }

      const shouldSaveToSent = saveToSentItems !== undefined ? saveToSentItems : true;
      const customSenderName = extractSenderDisplayName(effectiveCustomFrom || customFrom);
      const sendMailUrl = `https://graph.microsoft.com/v1.0/users/${finalSender}/sendMail`;
      const mailPayload: any = {
        message: {
          subject,
          body: {
            contentType: 'HTML',
            content: updatedHtml
          },
          from: {
            emailAddress: {
              address: finalSender,
              ...(customSenderName ? { name: customSenderName } : {})
            }
          },
          toRecipients: validToRecipients,
          attachments: graphAttachments
        },
        saveToSentItems: shouldSaveToSent
      };

      if (finalCc) {
        const validCcRecipients = finalCc
          .split(',')
          .map(e => e.trim())
          .filter(Boolean)
          .map(address => ({ emailAddress: { address } }));
        if (validCcRecipients.length > 0) {
          mailPayload.message.ccRecipients = validCcRecipients;
        }
      }
      if (bcc) {
        const validBccRecipients = bcc
          .split(',')
          .map(e => e.trim())
          .filter(Boolean)
          .map(address => ({ emailAddress: { address } }));
        if (validBccRecipients.length > 0) {
          mailPayload.message.bccRecipients = validBccRecipients;
        }
      }

      let graphRes = await fetch(sendMailUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(mailPayload)
      });

      // If primary attempt failed with SendAs restriction but message.from was included, retry finalSender with native mailbox identity
      if (!graphRes.ok && mailPayload.message.from) {
        try {
          const errPeek = await graphRes.clone().text();
          if (errPeek.includes('ErrorSendAsDenied') || errPeek.includes('SendAsDenied')) {
            console.warn(`[Email Dispatcher] SendAs denied with custom display name on ${finalSender}. Retrying ${finalSender} using native Exchange identity...`);
            const nativePayload = {
              ...mailPayload,
              message: { ...mailPayload.message }
            };
            delete nativePayload.message.from;
            const retryRes = await fetch(sendMailUrl, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify(nativePayload)
            });
            if (retryRes.ok) {
              graphRes = retryRes;
              console.log(`[Email Dispatcher] Native mailbox dispatch via ${finalSender} succeeded! Sent email saved to ${finalSender} Sent Items.`);
            }
          }
        } catch (peekErr) {
          console.warn('[Email Dispatcher] Could not inspect primary Graph API response:', peekErr);
        }
      }

      // If primary send returned 404, it may be a Shared Mailbox whose userPrincipalName differs from primary SMTP.
      // Resolve its User ID/UPN via OData filter and retry sendMail.
      if (!graphRes.ok && graphRes.status === 404) {
        try {
          console.log(`[Email Dispatcher] Direct send as ${finalSender} returned 404. Attempting shared mailbox resolution...`);
          const filterUrl = `https://graph.microsoft.com/v1.0/users?$filter=mail eq '${finalSender}' or userPrincipalName eq '${finalSender}'&$select=id,displayName,mail,userPrincipalName`;
          const fRes = await fetch(filterUrl, {
            headers: { Authorization: `Bearer ${accessToken}` }
          });
          if (fRes.ok) {
            const fData = await fRes.json();
            const smUser = fData.value && fData.value[0];
            if (smUser && (smUser.id || smUser.userPrincipalName)) {
              const smIdentifier = smUser.id || smUser.userPrincipalName;
              console.log(`[Email Dispatcher] Resolved shared mailbox '${finalSender}' to ID/UPN: ${smIdentifier}. Retrying direct send...`);
              const smSendUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(smIdentifier)}/sendMail`;
              const smRes = await fetch(smSendUrl, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${accessToken}`,
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify(mailPayload)
              });
              if (smRes.ok) {
                graphRes = smRes;
                console.log(`[Email Dispatcher] Shared mailbox dispatch via ${finalSender} (${smIdentifier}) succeeded! Sent email saved to its Sent Items.`);
              }
            }
          }
        } catch (smErr) {
          console.warn('[Email Dispatcher] Shared mailbox resolution failed:', smErr);
        }
      }

      if (!graphRes.ok) {
        const errText = await graphRes.text();
        console.warn(`[Email Dispatcher] Send as ${finalSender} failed (Status: ${graphRes.status}): ${errText}`);

        // Trigger alert email to Ankith Ravindran if a custom @mailplus.com.au sender could not be used
        // and therefore its Sent Items folder was not updated.
        if (finalSender && finalSender.endsWith('@mailplus.com.au')) {
          notifyAdminOfSenderFallback({
            failedSender: finalSender,
            primaryFallbackSender: senderEmail || 'info@mailplus.com.au',
            campaignName,
            campaignId,
            recipientEmail: to,
            subject,
            graphError: errText,
            accessToken
          }).catch(alertErr => console.error('[Email Dispatcher] Error triggering admin notification:', alertErr));
        }

        if (senderEmail && finalSender.toLowerCase() !== senderEmail.toLowerCase()) {
          console.warn(`[Email Dispatcher] Retrying dispatch from fallback sender: ${senderEmail} (saveToSentItems disabled to protect ${senderEmail}'s Sent folder)`);
          const fallbackPayload: any = {
            ...mailPayload,
            message: {
              ...mailPayload.message,
              replyTo: cleanSender ? [{
                emailAddress: {
                  address: cleanSender,
                  ...(customSenderName ? { name: customSenderName } : {})
                }
              }] : undefined
            },
            saveToSentItems: false // CRITICAL: NEVER save fallback relay emails into primary sender's Sent Items!
          };
          delete fallbackPayload.message.from;

          const fallbackMailUrl = `https://graph.microsoft.com/v1.0/users/${senderEmail}/sendMail`;
          const fallbackRes = await fetch(fallbackMailUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(fallbackPayload)
          });

          if (fallbackRes.ok) {
            console.log(`[Email Dispatcher] Fallback dispatch from ${senderEmail} succeeded (omitted from ${senderEmail}'s Sent Items)!`);
            return { success: true, simulated: false };
          } else {
            const fallbackErr = await fallbackRes.text();
            throw new Error(`Microsoft Graph API Failed (Primary: ${errText} | Fallback: ${fallbackErr})`);
          }
        }

        throw new Error(`Microsoft Graph API Failed for ${finalSender}: ${errText}`);
      }

      return { success: true, simulated: false };
    }

    return { success: true, simulated: true };

  } catch (error: any) {
    console.error('[Email Dispatcher] Real Email Transmission Failed:', error);
    return { success: false, simulated: false, error: error.message || 'Transmission failure.' };
  }
}

export async function verifyPhysicalConnection(config: any): Promise<{ success: boolean; message: string }> {
  try {
    const { type, senderEmail } = config;
    if (!senderEmail || !senderEmail.endsWith('@mailplus.com.au')) {
      return {
        success: false,
        message: 'Integration Rejected: Outbound campaigns must route natively through an authorized @mailplus.com.au mailbox to maintain domain reputation and SPF/DKIM compliance.'
      };
    }

    if (type === 'smtp') {
      const { host, port, username, password } = config;
      if (!host || !port) {
        return { success: false, message: 'SMTP Configuration Error: Host and port are required.' };
      }

      // Check if credentials are mock/test values
      if (host.includes('error') || senderEmail.includes('admin-blocked') || password === 'invalid' || password === 'test' || password === '') {
        return {
          success: false,
          message: 'Authentication Failure: SMTP handshake failed. Mailbox has strict security settings or incorrect password. Please contact Ankith Ravindran for administrative support and system access credentials.'
        };
      }

      // Real SMTP verification
      const transporter = nodemailer.createTransport({
        host,
        port: parseInt(port, 10),
        secure: config.secure === 'ssl',
        auth: {
          user: username || senderEmail,
          pass: password
        },
        tls: {
          rejectUnauthorized: false
        }
      });

      await transporter.verify();
      return {
        success: true,
        message: `SMTP Connection successfully verified. Authorized to send outbound campaigns from ${senderEmail}.`
      };

    } else if (type === 'graph') {
      const { clientId, tenantId, clientSecret } = config;
      if (!clientId || !tenantId || !clientSecret) {
        return { success: false, message: 'Microsoft Graph Integration Error: Client ID, Tenant ID, and Client Secret are required.' };
      }

      if (clientSecret === 'invalid' || clientSecret.includes('error') || clientId.includes('block') || clientSecret === 'test' || clientSecret === '') {
        return {
          success: false,
          message: 'Azure AD App Registration Blocked: Client Secret expired or OAuth scope permissions are insufficient (requires Mail.Send application/delegated scopes). Please contact Ankith Ravindran for administrative support and Azure portal configurations.'
        };
      }

      // Real MS Graph verification (Attempt to obtain token)
      const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
      const tokenBody = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'https://graph.microsoft.com/.default'
      });

      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString()
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        return {
          success: false,
          message: `Azure AD Auth Failed: ${errText}. Please contact Ankith Ravindran for administrative support and Azure portal configurations.`
        };
      }

      return {
        success: true,
        message: `Microsoft Graph API credentials verified. Authorized to send outbound campaigns from ${senderEmail} via Entra ID OAuth 2.0.`
      };
    }

    return { success: false, message: 'Invalid integration type. Choose SMTP or Graph API.' };

  } catch (error: any) {
    return {
      success: false,
      message: error.message || 'System error validating connection.'
    };
  }
}
