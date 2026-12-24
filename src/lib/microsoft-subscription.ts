import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

export interface SubscriptionStatusInfo {
  isConfigured: boolean;
  type: string;
  senderEmail?: string;
  roles: string[];
  hasMailSend: boolean;
  hasMailRead: boolean;
  activeSubscription: {
    id?: string;
    resource?: string;
    notificationUrl?: string;
    expirationDateTime?: string;
    status: 'active' | 'expired' | 'none';
    minutesRemaining?: number;
  } | null;
  remoteSubscriptions: any[];
}

export async function getMicrosoftGraphAppToken(): Promise<{
  accessToken: string;
  roles: string[];
  senderEmail: string;
  clientId: string;
  tenantId: string;
}> {
  const configSnap = await db.collection('outlook_integrations').doc('active_config').get();
  if (!configSnap.exists) {
    throw new Error('No active Outlook / Microsoft configuration found in Firestore.');
  }

  const config = configSnap.data();
  if (!config || config.type !== 'graph') {
    throw new Error('Current email configuration is not set to Microsoft Graph API (OAuth 2.0).');
  }

  const { clientId, tenantId, clientSecret, senderEmail } = config;
  if (!clientId || !tenantId || !clientSecret) {
    throw new Error('Microsoft Graph Client ID, Tenant ID, or Client Secret is missing.');
  }

  const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
  const tokenBody = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
  });

  const tokenRes = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Failed to obtain Microsoft Graph access token: ${errText}`);
  }

  const tokenData = await tokenRes.json();
  const accessToken = tokenData.access_token;

  let roles: string[] = [];
  try {
    const payloadBase64 = accessToken.split('.')[1];
    const payloadJson = Buffer.from(payloadBase64, 'base64').toString('utf8');
    const decoded = JSON.parse(payloadJson);
    roles = decoded.roles || (decoded.scp ? decoded.scp.split(' ') : []);
  } catch (e) {
    console.warn('[MS Graph Subscriptions] Failed to parse JWT payload roles:', e);
  }

  return {
    accessToken,
    roles,
    senderEmail: senderEmail || '',
    clientId,
    tenantId,
  };
}

export async function listGraphSubscriptions(): Promise<any[]> {
  const { accessToken } = await getMicrosoftGraphAppToken();
  const res = await fetch('https://graph.microsoft.com/v1.0/subscriptions', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to list Graph subscriptions: ${errText}`);
  }

  const data = await res.json();
  return data.value || [];
}

export async function getSubscriptionDiagnostics(): Promise<SubscriptionStatusInfo> {
  const configSnap = await db.collection('outlook_integrations').doc('active_config').get();
  if (!configSnap.exists) {
    return {
      isConfigured: false,
      type: 'none',
      roles: [],
      hasMailSend: false,
      hasMailRead: false,
      activeSubscription: null,
      remoteSubscriptions: [],
    };
  }

  const config = configSnap.data()!;
  if (config.type !== 'graph') {
    return {
      isConfigured: true,
      type: config.type || 'smtp',
      senderEmail: config.senderEmail,
      roles: [],
      hasMailSend: false,
      hasMailRead: false,
      activeSubscription: null,
      remoteSubscriptions: [],
    };
  }

  let roles: string[] = [];
  let remoteSubscriptions: any[] = [];
  try {
    const { roles: tokenRoles } = await getMicrosoftGraphAppToken();
    roles = tokenRoles;
    remoteSubscriptions = await listGraphSubscriptions();
  } catch (err: any) {
    console.warn('[MS Graph Diagnostics] Could not fetch remote subscriptions:', err.message);
  }

  const hasMailSend = roles.includes('Mail.Send');
  const hasMailRead = roles.includes('Mail.Read') || roles.includes('Mail.ReadWrite');

  // Check stored active subscription in Firestore
  const subDocSnap = await db.collection('outlook_integrations').doc('active_subscription').get();
  let activeSubData: any = null;

  if (subDocSnap.exists) {
    const data = subDocSnap.data()!;
    const expTime = new Date(data.expirationDateTime).getTime();
    const nowTime = Date.now();
    const minutesRemaining = Math.round((expTime - nowTime) / (60 * 1000));
    const isStillActive = expTime > nowTime;

    // Check if remote still knows about it
    const matchingRemote = remoteSubscriptions.find((s) => s.id === data.subscriptionId);

    activeSubData = {
      id: data.subscriptionId,
      resource: data.resource,
      notificationUrl: data.notificationUrl,
      expirationDateTime: data.expirationDateTime,
      status: isStillActive && (matchingRemote || remoteSubscriptions.length === 0) ? 'active' : 'expired',
      minutesRemaining,
    };
  } else if (remoteSubscriptions.length > 0) {
    const firstRemote = remoteSubscriptions[0];
    const expTime = new Date(firstRemote.expirationDateTime).getTime();
    const nowTime = Date.now();
    activeSubData = {
      id: firstRemote.id,
      resource: firstRemote.resource,
      notificationUrl: firstRemote.notificationUrl,
      expirationDateTime: firstRemote.expirationDateTime,
      status: expTime > nowTime ? 'active' : 'expired',
      minutesRemaining: Math.round((expTime - nowTime) / (60 * 1000)),
    };
  }

  return {
    isConfigured: true,
    type: 'graph',
    senderEmail: config.senderEmail,
    roles,
    hasMailSend,
    hasMailRead,
    activeSubscription: activeSubData,
    remoteSubscriptions,
  };
}

export async function createGraphMailboxSubscription(options?: {
  webhookUrl?: string;
  mailboxEmail?: string;
}): Promise<any> {
  const { accessToken, roles, senderEmail } = await getMicrosoftGraphAppToken();

  const hasMailRead = roles.includes('Mail.Read') || roles.includes('Mail.ReadWrite');
  if (!hasMailRead) {
    throw new Error(
      `Azure AD Application Permission 'Mail.Read' is required. Currently assigned roles: [${roles.length > 0 ? roles.join(', ') : 'None'}]. Please open the Azure Portal (portal.azure.com) -> Entra ID -> App Registrations -> API Permissions -> Add 'Mail.Read' (Application) and grant admin consent.`
    );
  }

  const targetEmail = options?.mailboxEmail || senderEmail;
  if (!targetEmail) {
    throw new Error('A senderEmail or target mailbox email address is required.');
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
  const notificationUrl = options?.webhookUrl || `${baseUrl}/api/integrations/microsoft/webhook`;

  // Maximum lifespan for message subscriptions in MS Graph is 4,230 minutes (~2.93 days)
  const expirationDateTime = new Date(Date.now() + 4200 * 60 * 1000).toISOString();

  const subPayload = {
    changeType: 'created',
    notificationUrl,
    resource: `users/${targetEmail}/mailFolders('Inbox')/messages`,
    expirationDateTime,
    clientState: 'prospectplus-inbound-sync',
  };

  const res = await fetch('https://graph.microsoft.com/v1.0/subscriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(subPayload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Microsoft Graph rejected subscription: ${errText}`);
  }

  const createdSub = await res.json();

  // Persist into Firestore
  await db.collection('outlook_integrations').doc('active_subscription').set(
    {
      subscriptionId: createdSub.id,
      resource: createdSub.resource,
      notificationUrl: createdSub.notificationUrl,
      expirationDateTime: createdSub.expirationDateTime,
      clientState: createdSub.clientState,
      mailboxEmail: targetEmail,
      status: 'active',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return createdSub;
}

export async function renewGraphMailboxSubscription(subId?: string): Promise<any> {
  const { accessToken } = await getMicrosoftGraphAppToken();

  let targetId = subId;
  if (!targetId) {
    const subDocSnap = await db.collection('outlook_integrations').doc('active_subscription').get();
    if (!subDocSnap.exists) {
      throw new Error('No active subscription found to renew.');
    }
    targetId = subDocSnap.data()?.subscriptionId;
  }

  if (!targetId) {
    throw new Error('Subscription ID is missing.');
  }

  const newExpiration = new Date(Date.now() + 4200 * 60 * 1000).toISOString();

  const res = await fetch(`https://graph.microsoft.com/v1.0/subscriptions/${targetId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      expirationDateTime: newExpiration,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to renew subscription ${targetId}: ${errText}`);
  }

  const updatedSub = await res.json();

  await db.collection('outlook_integrations').doc('active_subscription').set(
    {
      subscriptionId: updatedSub.id,
      expirationDateTime: updatedSub.expirationDateTime,
      status: 'active',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return updatedSub;
}

export async function deleteGraphMailboxSubscription(subId: string): Promise<boolean> {
  const { accessToken } = await getMicrosoftGraphAppToken();

  const res = await fetch(`https://graph.microsoft.com/v1.0/subscriptions/${subId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok && res.status !== 404) {
    const errText = await res.text();
    throw new Error(`Failed to delete subscription ${subId}: ${errText}`);
  }

  await db.collection('outlook_integrations').doc('active_subscription').delete();
  return true;
}

/**
 * Resolves a Microsoft 365 user or Shared Mailbox email to its Graph user ID / UPN.
 * Shared Mailboxes often have a different UPN (e.g. .onmicrosoft.com) than their primary SMTP address.
 */
export async function resolveGraphMailboxUser(
  mailboxEmail: string,
  accessToken: string
): Promise<{ id: string; userPrincipalName: string; displayName?: string; mail?: string }> {
  const cleanEmail = mailboxEmail.trim().toLowerCase();

  // First try direct lookup
  const directRes = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cleanEmail)}?$select=id,displayName,mail,userPrincipalName`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (directRes.ok) {
    return await directRes.json();
  }

  // Fallback: OData filter by mail or userPrincipalName (common for M365 Shared Mailboxes)
  const filterUrl = `https://graph.microsoft.com/v1.0/users?$filter=mail eq '${cleanEmail}' or userPrincipalName eq '${cleanEmail}'&$select=id,displayName,mail,userPrincipalName`;
  const filterRes = await fetch(filterUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (filterRes.ok) {
    const data = await filterRes.json();
    if (data.value && data.value.length > 0) {
      return data.value[0];
    }
  }

  throw new Error(`Mailbox '${cleanEmail}' was not found in Microsoft 365 / Entra ID.`);
}

export async function createSharedMailboxSubscription(
  mailboxId: string,
  mailboxEmail: string,
  options?: { webhookUrl?: string }
): Promise<any> {
  const { accessToken, roles } = await getMicrosoftGraphAppToken();

  const hasMailRead = roles.includes('Mail.Read') || roles.includes('Mail.ReadWrite');
  if (!hasMailRead) {
    throw new Error(
      `Azure AD Application Permission 'Mail.Read' is required. Currently assigned roles: [${roles.length > 0 ? roles.join(', ') : 'None'}].`
    );
  }

  const resolvedUser = await resolveGraphMailboxUser(mailboxEmail, accessToken);
  const graphIdentifier = resolvedUser.id || resolvedUser.userPrincipalName || mailboxEmail;

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
  const notificationUrl = options?.webhookUrl || `${baseUrl}/api/integrations/microsoft/webhook`;
  const expirationDateTime = new Date(Date.now() + 4200 * 60 * 1000).toISOString();

  const subPayload = {
    changeType: 'created',
    notificationUrl,
    resource: `users/${graphIdentifier}/messages`,
    expirationDateTime,
    clientState: `prospectplus-shared-mailbox:${mailboxId}`,
  };

  const res = await fetch('https://graph.microsoft.com/v1.0/subscriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(subPayload),
  });

  if (!res.ok) {
    const errText = await res.text();
    await db.collection('shared_mailboxes').doc(mailboxId).set(
      {
        subscriptionStatus: 'error',
        lastSyncError: errText,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    throw new Error(`Microsoft Graph rejected subscription for ${mailboxEmail}: ${errText}`);
  }

  const createdSub = await res.json();

  await db.collection('shared_mailboxes').doc(mailboxId).set(
    {
      graphUserId: graphIdentifier,
      subscriptionId: createdSub.id,
      subscriptionResource: createdSub.resource,
      subscriptionExpiration: createdSub.expirationDateTime,
      subscriptionStatus: 'active',
      lastSyncError: null,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return createdSub;
}

export async function renewSharedMailboxSubscription(
  mailboxId: string,
  subscriptionId: string
): Promise<any> {
  const { accessToken } = await getMicrosoftGraphAppToken();
  const newExpiration = new Date(Date.now() + 4200 * 60 * 1000).toISOString();

  const res = await fetch(`https://graph.microsoft.com/v1.0/subscriptions/${subscriptionId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expirationDateTime: newExpiration }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to renew subscription ${subscriptionId}: ${errText}`);
  }

  const updatedSub = await res.json();

  await db.collection('shared_mailboxes').doc(mailboxId).set(
    {
      subscriptionId: updatedSub.id,
      subscriptionExpiration: updatedSub.expirationDateTime,
      subscriptionStatus: 'active',
      lastSyncError: null,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return updatedSub;
}

export async function deleteSharedMailboxSubscription(
  mailboxId: string,
  subscriptionId?: string
): Promise<boolean> {
  if (subscriptionId) {
    const { accessToken } = await getMicrosoftGraphAppToken();
    const res = await fetch(`https://graph.microsoft.com/v1.0/subscriptions/${subscriptionId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok && res.status !== 404) {
      const errText = await res.text();
      throw new Error(`Failed to delete subscription ${subscriptionId}: ${errText}`);
    }
  }

  await db.collection('shared_mailboxes').doc(mailboxId).set(
    {
      subscriptionId: null,
      subscriptionResource: null,
      subscriptionExpiration: null,
      subscriptionStatus: 'none',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return true;
}

const IGNORED_FOLDER_NAMES = new Set([
  'deleted items',
  'drafts',
  'junk email',
  'outbox',
  'conversation history',
  'sync issues',
]);

export interface MailboxFolderInfo {
  id: string;
  displayName: string;
  ignored: boolean;
  isSentItems: boolean;
}

/**
 * Fetches top-level and child mail folders for a Microsoft 365 mailbox so incoming/synced
 * messages can be tagged with their folder name and noise folders (Deleted, Drafts, Junk) skipped.
 */
export async function fetchMailboxFolderMap(
  graphIdentifier: string,
  accessToken: string
): Promise<Map<string, MailboxFolderInfo>> {
  const folderMap = new Map<string, MailboxFolderInfo>();

  try {
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(graphIdentifier)}/mailFolders?$top=100`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return folderMap;

    const data = await res.json();
    const topFolders: any[] = data.value || [];

    for (const f of topFolders) {
      const nameLower = String(f.displayName || '').trim().toLowerCase();
      const ignored = IGNORED_FOLDER_NAMES.has(nameLower);
      const isSentItems = nameLower === 'sent items';
      folderMap.set(f.id, {
        id: f.id,
        displayName: f.displayName || 'Inbox',
        ignored,
        isSentItems,
      });

      if (f.childFolderCount && f.childFolderCount > 0) {
        try {
          const childRes = await fetch(
            `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(graphIdentifier)}/mailFolders/${encodeURIComponent(f.id)}/childFolders?$top=50`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (childRes.ok) {
            const childData = await childRes.json();
            for (const cf of childData.value || []) {
              const cName = `${f.displayName}/${cf.displayName}`;
              folderMap.set(cf.id, {
                id: cf.id,
                displayName: cName,
                ignored,
                isSentItems,
              });
            }
          }
        } catch {
          // Ignore child folder fetch errors
        }
      }
    }
  } catch (err) {
    console.warn('[fetchMailboxFolderMap] Failed:', err);
  }

  return folderMap;
}
