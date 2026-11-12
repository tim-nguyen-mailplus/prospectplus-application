import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { generateFranchiseeProfileToken } from '@/lib/franchisee-token';

const db = getFirestore(adminApp);

export interface FranchiseeIdentity {
  franchiseeId: string;
  franchiseeName: string;
  contactName: string;
  contactMobile: string;
  email: string;
  uid: string;
}

export interface FranchiseeLeaveLinks extends FranchiseeIdentity {
  token: string;
  leaveRegisterLink: string;
  noLeaveLink: string;
  contactUpdateLink: string;
}

/**
 * Resolves the franchisee territory and contact identity by email, known franchiseeId, or uid.
 */
export async function resolveFranchiseeIdentity(params: {
  email?: string;
  franchiseeId?: string;
  uid?: string;
}): Promise<FranchiseeIdentity> {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  let searchId = (params.franchiseeId || '').trim();
  let matchedUid = (params.uid || '').trim();

  let userData: Record<string, any> | null = null;
  let franData: Record<string, any> | null = null;
  let franDocId = '';

  // 1. Try resolving via users collection
  try {
    if (matchedUid) {
      const uSnap = await db.collection('users').doc(matchedUid).get();
      if (uSnap.exists) {
        userData = uSnap.data() || {};
        matchedUid = uSnap.id;
      }
    }

    if (!userData && cleanEmail) {
      const emailSnap = await db
        .collection('users')
        .where('email', '==', cleanEmail)
        .limit(1)
        .get();
      if (!emailSnap.empty) {
        userData = emailSnap.docs[0].data() || {};
        matchedUid = emailSnap.docs[0].id;
      }
    }
  } catch (err) {
    console.warn('[Franchisee Identity] Error querying users:', err);
  }

  if (userData) {
    searchId =
      searchId ||
      String(
        userData.activeFranchiseeId ||
          userData.franchiseeId ||
          userData.franchiseeInternalId ||
          (Array.isArray(userData.linkedFranchisees) && userData.linkedFranchisees[0]?.franchiseeId) ||
          ''
      ).trim();
  }

  // 2. Try resolving via franchisees collection
  try {
    if (searchId) {
      const fSnap = await db.collection('franchisees').doc(searchId).get();
      if (fSnap.exists) {
        franData = fSnap.data() || {};
        franDocId = fSnap.id;
      } else {
        const internalSnap = await db
          .collection('franchisees')
          .where('internalId', '==', searchId)
          .limit(1)
          .get();
        if (!internalSnap.empty) {
          franData = internalSnap.docs[0].data() || {};
          franDocId = internalSnap.docs[0].id;
        } else if (!isNaN(Number(searchId))) {
          const numSnap = await db
            .collection('franchisees')
            .where('internalId', '==', Number(searchId))
            .limit(1)
            .get();
          if (!numSnap.empty) {
            franData = numSnap.docs[0].data() || {};
            franDocId = numSnap.docs[0].id;
          }
        }
      }
    }

    // If still not resolved and email is available, search franchisees collection by email
    if (!franData && cleanEmail) {
      const emailSnap = await db
        .collection('franchisees')
        .where('email', '==', cleanEmail)
        .limit(1)
        .get();
      if (!emailSnap.empty) {
        franData = emailSnap.docs[0].data() || {};
        franDocId = emailSnap.docs[0].id;
      } else {
        const contactEmailSnap = await db
          .collection('franchisees')
          .where('contactEmail', '==', cleanEmail)
          .limit(1)
          .get();
        if (!contactEmailSnap.empty) {
          franData = contactEmailSnap.docs[0].data() || {};
          franDocId = contactEmailSnap.docs[0].id;
        } else {
          // Fallback scan across franchisees collection for case-insensitive email match
          const allSnap = await db.collection('franchisees').get();
          for (const doc of allSnap.docs) {
            const d = doc.data() || {};
            const candidates = [
              String(d.email || '').trim().toLowerCase(),
              String(d.contactEmail || '').trim().toLowerCase(),
              String(d.primaryEmail || '').trim().toLowerCase(),
              String(d.customerServiceEmail || '').trim().toLowerCase(),
            ];
            if (candidates.includes(cleanEmail)) {
              franData = d;
              franDocId = doc.id;
              break;
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('[Franchisee Identity] Error querying franchisees:', err);
  }

  // 3. Fallback name derivation from email address if not found in database
  const emailUsername = cleanEmail ? cleanEmail.split('@')[0] : '';
  const prettyTerritoryName = emailUsername
    ? emailUsername
        .replace(/[._-]/g, ' ')
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')
    : '';

  const effectiveFranId = String(
    franData?.internalId ||
      franDocId ||
      searchId ||
      userData?.franchiseeId ||
      matchedUid ||
      (emailUsername ? `zee_${emailUsername}` : 'franchisee_guest')
  ).trim();

  const resolvedFranName = String(
    franData?.name ||
      userData?.franchisee ||
      (Array.isArray(userData?.linkedFranchisees) && userData.linkedFranchisees[0]?.franchiseeName) ||
      (prettyTerritoryName ? `MailPlus ${prettyTerritoryName}` : 'MailPlus Franchise')
  ).trim();

  const contactName = String(
    franData?.mainContact ||
      userData?.displayName ||
      `${userData?.firstName || ''} ${userData?.lastName || ''}`.trim() ||
      userData?.name ||
      resolvedFranName ||
      'Franchise Partner'
  ).trim();

  const contactMobile = String(
    franData?.mobile ||
      franData?.phone ||
      userData?.mobileNumber ||
      userData?.phoneNumber ||
      ''
  ).trim();

  const finalUid = String(
    matchedUid ||
      userData?.uid ||
      franData?.currentOwnerUserId ||
      franDocId ||
      effectiveFranId ||
      'franchisee_guest'
  ).trim();

  const finalEmail = String(cleanEmail || franData?.email || userData?.email || '').trim();

  return {
    franchiseeId: effectiveFranId,
    franchiseeName: resolvedFranName,
    contactName,
    contactMobile,
    email: finalEmail,
    uid: finalUid,
  };
}

/**
 * Resolves franchisee identity and returns unique Leave Register and No-Leave links with encrypted token.
 */
export async function getFranchiseeLeaveLinks(params: {
  email: string;
  franchiseeId?: string;
  uid?: string;
  baseUrl?: string;
}): Promise<FranchiseeLeaveLinks> {
  const identity = await resolveFranchiseeIdentity(params);
  const token = generateFranchiseeProfileToken({
    uid: identity.uid,
    email: identity.email,
    franchiseeId: identity.franchiseeId || undefined,
  });

  const rawBase =
    params.baseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
  const baseUrl = rawBase.replace(/\/+$/, '');
  const tokenParam = encodeURIComponent(token);
  const emailParam = identity.email ? `&email=${encodeURIComponent(identity.email)}` : '';

  const directLeavePath = `/franchisee/leave-register?token=${tokenParam}`;
  const directNoLeavePath = `/franchisee/leave-register?token=${tokenParam}&action=no_leave`;
  const directUpdatePath = `/franchisee/update-details?token=${tokenParam}`;

  const leaveRegisterLink = `${baseUrl}/signin?redirect=${encodeURIComponent(directLeavePath)}${emailParam}`;
  const noLeaveLink = `${baseUrl}/signin?redirect=${encodeURIComponent(directNoLeavePath)}${emailParam}`;
  const contactUpdateLink = `${baseUrl}/signin?redirect=${encodeURIComponent(directUpdatePath)}${emailParam}`;

  return {
    ...identity,
    token,
    leaveRegisterLink,
    noLeaveLink,
    contactUpdateLink,
  };
}

/**
 * Injects tokenized Leave Register links and franchisee merge tags into HTML email content.
 */
export function tokenizeLeaveRegisterLinksInHtml(
  html: string,
  links: FranchiseeLeaveLinks
): string {
  if (!html) return '';
  let content = html;

  // 1. Replace placeholder tokens
  content = content
    .replace(
      /\{\{\s*(?:franchisee_leave_register_link|Franchisee\.LeaveRegisterLink|leave_register_link|leave_register_url)\s*\}\}/gi,
      links.leaveRegisterLink
    )
    .replace(
      /\{\{\s*(?:franchisee_no_leave_link|Franchisee\.NoLeaveLink|no_leave_link|no_leave_url)\s*\}\}/gi,
      links.noLeaveLink
    )
    .replace(
      /\{\{\s*(?:franchisee_contact_update_link|Franchisee\.ContactUpdateLink|contact_update_link|contact_update_url|update_link)\s*\}\}/gi,
      links.contactUpdateLink
    )
    .replace(
      /\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi,
      links.franchiseeName
    )
    .replace(
      /\{\{\s*(?:Franchisee\.MainContact|Contact\.Name)\s*\}\}/gi,
      links.contactName
    )
    .replace(/\{\{\s*Franchisee\.Email\s*\}\}/gi, links.email)
    .replace(/\{\{\s*Franchisee\.Mobile\s*\}\}/gi, links.contactMobile);

  // 2. Upgrade any /franchisee/leave-register URLs in href attributes so they route via /signin
  content = content.replace(
    /href=(["'])([^"']*(?:\/franchisee\/leave-register)[^"']*)\1/gi,
    (match, quote, url) => {
      if (url.includes('/signin?redirect=')) {
        return match;
      }
      if (url.includes('action=no_leave') || url.includes('action=not_taking_leave')) {
        return `href=${quote}${links.noLeaveLink}${quote}`;
      }
      return `href=${quote}${links.leaveRegisterLink}${quote}`;
    }
  );

  // 3. Upgrade any /franchisee/update-details URLs in href attributes so they route via /signin
  content = content.replace(
    /href=(["'])([^"']*(?:\/franchisee\/update-details)[^"']*)\1/gi,
    (match, quote, url) => {
      if (url.includes('/signin?redirect=')) {
        return match;
      }
      return `href=${quote}${links.contactUpdateLink}${quote}`;
    }
  );

  return content;
}

