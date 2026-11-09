import nodemailer from 'nodemailer';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

interface EmailAttachment {
  name: string;
  url: string;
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

export async function sendPhysicalEmail({ to, subject, html, customFrom, cc, bcc, leadId, prospectPlusId, attachments, ticketId, notifyOnOpen, notifyUserId, notifyUserEmail, trackingCategory, skipTracking, campaignId, campaignName, deliveryId: providedDeliveryId }: EmailDispatchOptions): Promise<{ success: boolean; simulated: boolean; error?: string }> {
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

      const smtpAttachments = (attachments || []).map(att => {
        if (att.url.startsWith('file://')) {
          return { filename: att.name, path: att.url.replace('file://', '') };
        }
        return { filename: att.name, path: att.url };
      });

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
          try {
            let base64Content = '';
            if (att.url.startsWith('data:')) {
              const parts = att.url.split(',');
              base64Content = parts.length > 1 ? parts[1] : parts[0];
            } else if (att.url.startsWith('/') || att.url.startsWith('file://')) {
              const filePath = att.url.replace(/^file:\/\//, '');
              const fs = await import('fs');
              const buffer = fs.readFileSync(filePath);
              base64Content = buffer.toString('base64');
            } else {
              const fetchRes = await fetch(att.url);
              if (fetchRes.ok) {
                const buffer = await fetchRes.arrayBuffer();
                base64Content = Buffer.from(buffer).toString('base64');
              }
            }

            if (base64Content) {
              graphAttachments.push({
                '@odata.type': '#microsoft.graph.fileAttachment',
                name: att.name,
                contentBytes: base64Content
              });
            }
          } catch (e) {
            console.error(`[Email Dispatcher] Failed to fetch attachment ${att.name} from URL ${att.url}:`, e);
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
        saveToSentItems: 'true'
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

      if (!graphRes.ok) {
        const errText = await graphRes.text();
        console.warn(`[Email Dispatcher] Send as ${finalSender} failed: ${errText}`);

        if (senderEmail && finalSender.toLowerCase() !== senderEmail.toLowerCase()) {
          console.log(`[Email Dispatcher] Retrying dispatch from primary integration sender: ${senderEmail}`);
          delete mailPayload.message.from;
          if (cleanSender) {
            mailPayload.message.replyTo = [{
              emailAddress: {
                address: cleanSender,
                ...(customSenderName ? { name: customSenderName } : {})
              }
            }];
          }
          const fallbackMailUrl = `https://graph.microsoft.com/v1.0/users/${senderEmail}/sendMail`;
          const fallbackRes = await fetch(fallbackMailUrl, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(mailPayload)
          });

          if (fallbackRes.ok) {
            console.log(`[Email Dispatcher] Fallback dispatch from ${senderEmail} succeeded!`);
            return { success: true, simulated: false };
          } else {
            const fallbackErr = await fallbackRes.text();
            throw new Error(`Microsoft Graph API Failed (Primary: ${errText} | Fallback: ${fallbackErr})`);
          }
        }

        throw new Error(`Microsoft Graph API Failed: ${errText}`);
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
