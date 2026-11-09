import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

function extractCleanEmail(raw: string): string {
  if (!raw) return '';
  const match = raw.match(/<([^>]+)>/);
  if (match) {
    return match[1].trim().toLowerCase();
  }
  return raw.split(',')[0].trim().toLowerCase();
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawEmail = searchParams.get('email') || '';
    const cleanEmail = extractCleanEmail(rawEmail);

    if (!cleanEmail) {
      return NextResponse.json({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'empty',
        message: 'No email address provided.'
      });
    }

    if (!cleanEmail.endsWith('@mailplus.com.au')) {
      return NextResponse.json({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'domain_invalid',
        message: 'Outbound sender must belong to @mailplus.com.au domain.'
      });
    }

    // 1. Fetch active Outlook integration config
    const configSnap = await db.collection('outlook_integrations').doc('active_config').get();
    if (!configSnap.exists) {
      return NextResponse.json({
        valid: true,
        canSendDirect: true,
        savesToSentItems: false,
        status: 'simulated',
        message: 'Simulation mode: No active Outlook integration configured.'
      });
    }

    const config = configSnap.data();
    if (!config) {
      return NextResponse.json({
        valid: true,
        canSendDirect: true,
        savesToSentItems: false,
        status: 'simulated',
        message: 'Simulation mode: Config empty.'
      });
    }

    const { type, clientId, tenantId, clientSecret, senderEmail } = config;

    if (type !== 'graph') {
      return NextResponse.json({
        valid: true,
        canSendDirect: true,
        savesToSentItems: true,
        status: 'ready',
        message: `SMTP integration active. Emails will be dispatched using SMTP host: ${config.host || 'Default'}.`
      });
    }

    if (!clientId || !tenantId || !clientSecret || clientSecret === 'invalid' || clientSecret === 'test' || clientSecret === '') {
      return NextResponse.json({
        valid: true,
        canSendDirect: true,
        savesToSentItems: false,
        status: 'simulated',
        message: 'Graph API running in simulation mode (credentials placeholder).'
      });
    }

    // 2. Request Microsoft Graph App Token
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
      return NextResponse.json({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'auth_failed',
        message: `Azure AD Auth Failed: ${errText}`
      }, { status: 500 });
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    // 3. Check if user exists in Azure AD / Entra ID tenant
    const userUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cleanEmail)}?$select=id,displayName,mail,userPrincipalName,accountEnabled`;
    const userRes = await fetch(userUrl, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (userRes.status === 404) {
      return NextResponse.json({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'not_found',
        message: `Mailbox '${cleanEmail}' not found in Microsoft 365. It may be an alias, external address, or typed incorrectly.`
      });
    }

    if (userRes.status === 403) {
      return NextResponse.json({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'forbidden',
        message: `Access denied to '${cleanEmail}'. Exchange ApplicationAccessPolicy or permissions block access.`
      });
    }

    let userData: any = {};
    if (userRes.ok) {
      try {
        userData = await userRes.json();
      } catch {}
    }

    // 4. Check if mailbox has an active Exchange Mailbox & accessible Sent Items folder
    const sentItemsUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cleanEmail)}/mailFolders/SentItems?$select=id,displayName,totalItemCount`;
    const sentItemsRes = await fetch(sentItemsUrl, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (sentItemsRes.ok) {
      const sentItemsData = await sentItemsRes.json();
      return NextResponse.json({
        valid: true,
        canSendDirect: true,
        savesToSentItems: true,
        status: 'ready',
        displayName: userData.displayName || cleanEmail,
        message: `Verified Microsoft 365 Exchange mailbox. Emails will be dispatched directly and saved to '${cleanEmail}' Sent Items folder.`
      });
    }

    // If Sent Items check returned 404 or 403
    const sentItemsErr = await sentItemsRes.text();
    let specificReason = 'Active Exchange mailbox not detected.';
    if (sentItemsErr.includes('MailboxNotEnabledForRESTAPI') || sentItemsErr.includes('ResourceNotFound')) {
      specificReason = 'This address exists in directory but does not have an active Exchange Online mailbox (it may be an alias or distribution list).';
    } else if (sentItemsErr.includes('ErrorAccessDenied') || sentItemsRes.status === 403) {
      specificReason = 'Exchange Online ApplicationAccessPolicy restricts access to this mailbox.';
    }

    return NextResponse.json({
      valid: true,
      canSendDirect: false,
      savesToSentItems: false,
      status: 'fallback_relay',
      displayName: userData.displayName || cleanEmail,
      message: `${specificReason} Emails will be relayed via fallback (${senderEmail}) and will NOT be attached to '${cleanEmail}' Sent Items.`,
      errorDetails: sentItemsErr
    });

  } catch (error: any) {
    console.error('[Verify Sender] Error:', error);
    return NextResponse.json({
      valid: false,
      canSendDirect: false,
      savesToSentItems: false,
      status: 'error',
      message: error.message || 'System error validating mailbox.'
    }, { status: 500 });
  }
}

