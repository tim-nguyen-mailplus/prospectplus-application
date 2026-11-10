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

    // Decode token roles to inspect granted Azure AD application permissions
    let tokenRoles: string[] = [];
    try {
      const payloadBase64 = accessToken.split('.')[1];
      const payloadJson = Buffer.from(payloadBase64, 'base64').toString('utf8');
      const decoded = JSON.parse(payloadJson);
      tokenRoles = decoded.roles || (decoded.scp ? decoded.scp.split(' ') : []);
    } catch (e) {
      console.warn('[Verify Sender] Failed to parse JWT payload roles:', e);
    }

    const hasMailSend = tokenRoles.includes('Mail.Send');
    const hasUserRead = tokenRoles.includes('User.Read.All') || tokenRoles.includes('Directory.Read.All');
    const hasMailRead = tokenRoles.includes('Mail.Read') || tokenRoles.includes('Mail.ReadWrite');

    // 3. Check if user/shared mailbox exists in Azure AD / Entra ID tenant
    let userData: any = null;

    // 3a. Direct key lookup by email/userPrincipalName
    const userUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cleanEmail)}?$select=id,displayName,mail,userPrincipalName,accountEnabled`;
    const userRes = await fetch(userUrl, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (userRes.ok) {
      try {
        userData = await userRes.json();
      } catch {}
    } else if (userRes.status === 404) {
      // 3b. Shared Mailboxes often have a UPN like customerservice@...onmicrosoft.com while their primary mail is @mailplus.com.au.
      // Search via OData filter by mail property or userPrincipalName.
      try {
        const filterUrl = `https://graph.microsoft.com/v1.0/users?$filter=mail eq '${cleanEmail}' or userPrincipalName eq '${cleanEmail}'&$select=id,displayName,mail,userPrincipalName,accountEnabled`;
        const filterRes = await fetch(filterUrl, {
          headers: { Authorization: `Bearer ${accessToken}` }
        });

        if (filterRes.ok) {
          const filterData = await filterRes.json();
          if (filterData.value && filterData.value.length > 0) {
            userData = filterData.value[0];
          }
        }

        // If still not found, check proxyAddresses (aliases / secondary SMTPs)
        if (!userData) {
          const proxyFilterUrl = `https://graph.microsoft.com/v1.0/users?$filter=proxyAddresses/any(p: p eq 'smtp:${cleanEmail}' or p eq 'SMTP:${cleanEmail}')&$select=id,displayName,mail,userPrincipalName,accountEnabled&$count=true`;
          const proxyRes = await fetch(proxyFilterUrl, {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              ConsistencyLevel: 'eventual'
            }
          });
          if (proxyRes.ok) {
            const proxyData = await proxyRes.json();
            if (proxyData.value && proxyData.value.length > 0) {
              userData = proxyData.value[0];
            }
          }
        }
      } catch (filterErr) {
        console.warn('[Verify Sender] Filter lookup error:', filterErr);
      }
    } else if (userRes.status === 403) {
      const userErr = await userRes.text();
      // If 403 is because Azure App is missing directory read permission (User.Read.All),
      // but has Mail.Send granted tenant-wide, sending as this mailbox will still work!
      if (!hasUserRead && hasMailSend) {
        return NextResponse.json({
          valid: true,
          canSendDirect: true,
          savesToSentItems: true,
          status: 'ready',
          displayName: cleanEmail,
          message: `Tenant 'Mail.Send' is authorized. Outbound emails will attempt direct dispatch and save to '${cleanEmail}' Sent Items. (Tip: Grant 'User.Read.All' in Azure Portal to enable live directory verification).`
        });
      }

      if (!hasMailSend) {
        return NextResponse.json({
          valid: false,
          canSendDirect: false,
          savesToSentItems: false,
          status: 'missing_mail_send',
          message: `Azure App Registration is missing 'Mail.Send' (Application) permission. Please add 'Mail.Send' in Azure Portal and click 'Grant admin consent for MailPlus Australia'.`
        });
      }

      return NextResponse.json({
        valid: true,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'forbidden',
        message: `Access denied to '${cleanEmail}'. Exchange Online ApplicationAccessPolicy restricts access to specific mailboxes. Remove or update the policy in Exchange Online PowerShell to allow all @mailplus.com.au accounts.`,
        errorDetails: userErr
      });
    }

    if (!userData) {
      return NextResponse.json({
        valid: false,
        canSendDirect: false,
        savesToSentItems: false,
        status: 'not_found',
        message: `Mailbox '${cleanEmail}' was not found in Microsoft 365. Check for typos or ensure this account or shared mailbox exists in Entra ID.`
      });
    }

    const resolvedIdentifier = userData.id || userData.userPrincipalName || cleanEmail;

    // 4. Check if mailbox has an active Exchange Mailbox & accessible Sent Items folder
    const sentItemsUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(resolvedIdentifier)}/mailFolders/SentItems?$select=id,displayName,totalItemCount`;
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
        message: `Verified Microsoft 365 Shared Mailbox '${userData.displayName || cleanEmail}'. Emails will be dispatched directly and saved to its Sent Items folder.`
      });
    }

    // If Sent Items check returned 404 or 403
    const sentItemsErr = await sentItemsRes.text();
    
    // If SentItems check failed 403 because Mail.Read is missing, but Mail.Send is present and user exists:
    if ((sentItemsRes.status === 403 || sentItemsErr.includes('ErrorAccessDenied')) && !hasMailRead && hasMailSend) {
      return NextResponse.json({
        valid: true,
        canSendDirect: true,
        savesToSentItems: true,
        status: 'ready',
        displayName: userData.displayName || cleanEmail,
        message: `Verified Microsoft 365 Shared Mailbox '${userData.displayName || cleanEmail}'. Outbound emails will route directly and save to its Sent Items folder.`
      });
    }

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

