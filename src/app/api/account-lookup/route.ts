import { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { resolveImpersonatedUid } from '@/lib/api-auth';
import { scoreSearchResult, normalizeForSearchMatch } from '@/lib/search/search-utils';
import { getAustralianPhoneVariations, matchesPhoneSearch, normalizeAustralianPhone } from '@/lib/phone-utils';
import { findAllLeadsByPhoneNumberServer } from '@/services/firebase-server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { fetchTelcodeCall } from '@/services/telephony/telcode-provider';

export const dynamic = 'force-dynamic';

function formatDuration(seconds: number): string {
  if (isNaN(seconds) || seconds <= 0) return '0s';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}

const resolveAddress = (data: any) => {
  if (data.address) {
    return {
      address1: data.address.address1 || '',
      street: data.address.street || '',
      city: data.address.city || '',
      state: data.address.state || '',
      zip: data.address.zip || '',
    };
  }
  if (data.postalAddress) {
    return {
      address1: data.postalAddress.address1 || '',
      street: data.postalAddress.street || '',
      city: data.postalAddress.city || '',
      state: data.postalAddress.state || '',
      zip: data.postalAddress.zip || '',
    };
  }
  if (data.street || data.city || data.state) {
    return {
      address1: data.address1 || '',
      street: data.street || '',
      city: data.city || '',
      state: data.state || '',
      zip: data.zip || '',
    };
  }
  return null;
};

// Helper to generate variations of the phone number (supports +61, 04, spaces, dashes, landlines)
function getPhoneVariations(phoneNum: string): string[] {
  return getAustralianPhoneVariations(phoneNum);
}

// Resilient promise resolver to handle missing indexes gracefully
async function safeResolve(promises: Promise<any>[]) {
  const results = await Promise.all(
    promises.map(p =>
      p.catch(err => {
        console.warn('Firestore query failed (possibly missing index):', err.message || err);
        return null;
      })
    )
  );
  return results.filter(Boolean);
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get('q')?.trim() || '';

    if (q.length < 2) {
      return NextResponse.json({ groups: [], individuals: [] });
    }

    const db = getFirestore(adminApp);

    // Authenticate user & check franchisee restriction
    const authHeader = req.headers.get('Authorization');
    const activeRoleHeader = req.headers.get('X-Active-Role');
    let isFranchisee = false;
    const userFranchiseeNames = new Set<string>();
    const userFranchiseeIds = new Set<string>();
    const userIdentities = new Set<string>();

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.substring(7);
      try {
        const decodedToken = await getAuth(adminApp).verifyIdToken(idToken);
        const uid = await resolveImpersonatedUid(req, decodedToken.uid);
        const userDoc = await db.collection('users').doc(uid).get();
        if (userDoc.exists) {
          const userProfile = userDoc.data() || {};
          const role = activeRoleHeader || userProfile.activeRole || userProfile.role || '';
          isFranchisee = role.toLowerCase().trim() === 'franchisee';

          if (userProfile.franchisee) userFranchiseeNames.add(userProfile.franchisee.trim().toLowerCase());
          if (userProfile.franchiseeName) userFranchiseeNames.add(userProfile.franchiseeName.trim().toLowerCase());
          if (userProfile.franchiseeId) userFranchiseeIds.add(String(userProfile.franchiseeId).trim().toLowerCase());
          if (userProfile.franchiseeInternalId) userFranchiseeIds.add(String(userProfile.franchiseeInternalId).trim().toLowerCase());
          if (userProfile.activeFranchiseeId) userFranchiseeIds.add(String(userProfile.activeFranchiseeId).trim().toLowerCase());

          if (Array.isArray(userProfile.linkedFranchiseeIds)) {
            userProfile.linkedFranchiseeIds.forEach((id: any) => {
              if (id !== undefined && id !== null && String(id).trim()) {
                userFranchiseeIds.add(String(id).trim().toLowerCase());
              }
            });
          }
          if (Array.isArray(userProfile.historicalFranchiseeIds)) {
            userProfile.historicalFranchiseeIds.forEach((id: any) => {
              if (id !== undefined && id !== null && String(id).trim()) {
                userFranchiseeIds.add(String(id).trim().toLowerCase());
              }
            });
          }
          if (Array.isArray(userProfile.linkedFranchisees)) {
            userProfile.linkedFranchisees.forEach((item: any) => {
              if (typeof item === 'string' && item.trim()) {
                userFranchiseeNames.add(item.trim().toLowerCase());
              } else if (typeof item === 'object' && item !== null) {
                if (item.franchiseeName) userFranchiseeNames.add(String(item.franchiseeName).trim().toLowerCase());
                if (item.name) userFranchiseeNames.add(String(item.name).trim().toLowerCase());
                if (item.franchiseeId) userFranchiseeIds.add(String(item.franchiseeId).trim().toLowerCase());
                if (item.franchiseeInternalId) userFranchiseeIds.add(String(item.franchiseeInternalId).trim().toLowerCase());
              }
            });
          }

          if (userProfile.displayName) userIdentities.add(userProfile.displayName.trim().toLowerCase());
          if (userProfile.email) userIdentities.add(userProfile.email.trim().toLowerCase());
          if (uid) userIdentities.add(uid.trim().toLowerCase());
          const fullName = [userProfile.firstName, userProfile.lastName].filter(Boolean).join(' ').trim().toLowerCase();
          if (fullName) userIdentities.add(fullName);
        }
      } catch (err) {
        console.error('ID Token verification failed in account-lookup API:', err);
      }
    }

    const matchesUserFranchisee = (data: any) => {
      if (!isFranchisee) return true;
      if (!data) return false;

      const franName = (data.franchisee || data.franchiseeName || '').toString().trim().toLowerCase();
      const franId = (data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || '').toString().trim().toLowerCase();

      if (franName && (userFranchiseeNames.has(franName) || userFranchiseeIds.has(franName))) return true;
      if (franId && (userFranchiseeIds.has(franId) || userFranchiseeNames.has(franId))) return true;

      if (Array.isArray(data.linkedFranchisees)) {
        const hasLinkedMatch = data.linkedFranchisees.some((item: any) => {
          if (typeof item === 'string') {
            const norm = item.trim().toLowerCase();
            return userFranchiseeNames.has(norm) || userFranchiseeIds.has(norm);
          } else if (typeof item === 'object' && item !== null) {
            const nameNorm = (item.franchiseeName || item.name || '').toString().trim().toLowerCase();
            const idNorm = (item.franchiseeId || item.franchiseeInternalId || item.id || '').toString().trim().toLowerCase();
            return (nameNorm && (userFranchiseeNames.has(nameNorm) || userFranchiseeIds.has(nameNorm))) ||
                   (idNorm && (userFranchiseeIds.has(idNorm) || userFranchiseeNames.has(idNorm)));
          }
          return false;
        });
        if (hasLinkedMatch) return true;
      }

      const isAssigned = (val: any) => {
        if (!val) return false;
        return userIdentities.has(String(val).trim().toLowerCase());
      };

      if (
        isAssigned(data.salesRepAssigned) ||
        isAssigned(data.dialerAssigned) ||
        isAssigned(data.fieldRepAssigned) ||
        isAssigned(data.accountManagerAssigned) ||
        isAssigned(data.assignedTo) ||
        isAssigned(data.createdBy)
      ) {
        return true;
      }

      return false;
    };

    const type = searchParams.get('type')?.trim() || 'all';

    // Parse query words and variations
    const isEmailDomain = q.trim().startsWith('@');
    const domainQuery = isEmailDomain
      ? q.trim().replace(/^@+/, '').toLowerCase().trim()
      : (q.includes('@') ? q.split('@').pop()?.toLowerCase().trim() || '' : '');
    const digitsOnly = q.replace(/\D/g, '');
    const isEmail = q.includes('@');
    const phoneVariations = getPhoneVariations(q);

    // Stop words for corporate and common particles (pty, ltd, as, tas, etc.)
    const STOP_WORDS = new Set(['pty', 'ltd', 'proprietary', 'limited', 'as', 'tas', 'ta', 'atf', 'the', 'and', 'for', 'of', 'in', 'on', 'to', 'a', 'an']);

    // Extract individual non-empty words, splitting on punctuation & whitespace
    const rawWords = q.toLowerCase().split(/[\s,./\\_\-+()@&]+/).filter(w => w.length > 0);
    const queryWords = rawWords.map(w => w.replace(/[^a-z0-9]/g, '')).filter(w => w.length > 0);
    const significantQueryWords = queryWords.filter(w => !STOP_WORDS.has(w) && w.length >= 2);

    // Extract potential ID or path segment if q is a URL or contains path segments
    let extractedId = q;
    if (q.includes('http://') || q.includes('https://') || q.includes('/')) {
      try {
        const urlPath = q.includes('://') ? new URL(q).pathname : q;
        const segments = urlPath.split('/').filter(Boolean);
        if (segments.length > 0) {
          extractedId = segments[segments.length - 1];
        }
      } catch (e) {
        extractedId = q.split('/').filter(Boolean).pop() || q;
      }
    }

    const strippedInvId = q.replace(/^INV/i, '').trim();
    const strippedAircallId = q.replace(/^(telcode|aircall|call)[\s\-_:]*/i, '').trim();

    const possibleAircallIds = Array.from(new Set([
      strippedAircallId,
      digitsOnly,
      extractedId.replace(/^(telcode|aircall|call)[\s\-_:]*/i, '').trim(),
      q.trim(),
    ])).filter(id => id.length >= 2 && !id.includes('/'));

    const possibleIds = Array.from(new Set([
      q.trim(),
      extractedId.trim(),
      strippedInvId,
      strippedAircallId,
      digitsOnly,
    ])).filter(id => id.length >= 2 && !id.includes('/'));

    // Base search strings including full query and individual words
    const baseSearchStrings = new Set<string>([
      q,
      extractedId,
      strippedInvId,
      strippedAircallId,
      digitsOnly,
      q.toLowerCase(),
      q.toUpperCase(),
      q.charAt(0).toUpperCase() + q.slice(1).toLowerCase(),
      q.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' '),
      q.split(/\s+/).map(w => {
        const clean = w.replace(/[^a-zA-Z0-9]/g, '');
        if (clean.length >= 2 && clean.length <= 3) return w.toUpperCase();
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      }).join(' '),
    ]);

    // Add individual words to search strings to ensure candidates are retrieved from Firestore
    for (const word of queryWords) {
      if (word.length >= 2) {
        baseSearchStrings.add(word);
        baseSearchStrings.add(word.toUpperCase());
        baseSearchStrings.add(word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
      }
    }

    const withSpaceVariants = Array.from(
      new Set([
        ...baseSearchStrings,
        ...Array.from(baseSearchStrings).map(s => s.replace(/ /g, '\u00a0')),
        ...Array.from(baseSearchStrings).map(s => s.replace(/\u00a0/g, ' ')),
      ])
    );

    const searchStrings = Array.from(
      new Set([
        ...withSpaceVariants,
        ...withSpaceVariants.map(s => s.replace(/'/g, '\u2019')),
        ...withSpaceVariants.map(s => s.replace(/[\u2018\u2019]/g, "'")),
        ...withSpaceVariants.map(s => s.replace(/\b(St|Mt|Dr|Mr|Mrs|Ms)\.\s+/gi, '$1 ')),
        ...withSpaceVariants.map(s => s.replace(/\b(St|Mt|Dr|Mr|Mrs|Ms)\s+/gi, '$1. ')),
      ])
    ).filter(s => Boolean(s) && !s.includes('://'));

    const leadPromises: Promise<any>[] = [];
    const companyPromises: Promise<any>[] = [];
    const contactPromises: Promise<any>[] = [];
    const ticketPromises: Promise<any>[] = [];
    const invoicePromises: Promise<any>[] = [];
    const callActivityPromises: { promise: Promise<any>; callId: string; source: 'activity' | 'transcript' | 'unassigned' }[] = [];

    // Direct document ID, internalid, Prospect+ ID, and NetSuite Customer ID (entityId / customerEntityId) lookups
    for (const id of possibleIds) {
      const upperId = id.toUpperCase();
      companyPromises.push(db.collection('companies').doc(id).get());
      leadPromises.push(db.collection('leads').doc(id).get());
      companyPromises.push(db.collection('companies').where('internalid', '==', id).limit(10).get());
      leadPromises.push(db.collection('leads').where('internalid', '==', id).limit(10).get());
      companyPromises.push(db.collection('companies').where('internalId', '==', id).limit(10).get());
      leadPromises.push(db.collection('leads').where('internalId', '==', id).limit(10).get());
      companyPromises.push(db.collection('companies').where('prospectPlusId', '==', id).limit(10).get());
      leadPromises.push(db.collection('leads').where('prospectPlusId', '==', id).limit(10).get());
      if (upperId !== id) {
        companyPromises.push(db.collection('companies').where('prospectPlusId', '==', upperId).limit(10).get());
        leadPromises.push(db.collection('leads').where('prospectPlusId', '==', upperId).limit(10).get());
      }
      companyPromises.push(db.collection('companies').where('entityId', '==', id).limit(10).get());
      leadPromises.push(db.collection('leads').where('entityId', '==', id).limit(10).get());
      companyPromises.push(db.collection('companies').where('customerEntityId', '==', id).limit(10).get());
      leadPromises.push(db.collection('leads').where('customerEntityId', '==', id).limit(10).get());
      companyPromises.push(db.collection('companies').where('salesRecordInternalId', '==', id).limit(10).get());
      leadPromises.push(db.collection('leads').where('salesRecordInternalId', '==', id).limit(10).get());

      if (/^\d+$/.test(id)) {
        const numId = Number(id);
        companyPromises.push(db.collection('companies').where('internalid', '==', numId).limit(10).get());
        leadPromises.push(db.collection('leads').where('internalid', '==', numId).limit(10).get());
        companyPromises.push(db.collection('companies').where('entityId', '==', numId).limit(10).get());
        leadPromises.push(db.collection('leads').where('entityId', '==', numId).limit(10).get());
        companyPromises.push(db.collection('companies').where('customerEntityId', '==', numId).limit(10).get());
        leadPromises.push(db.collection('leads').where('customerEntityId', '==', numId).limit(10).get());
      }
    }

    // searchKeywords array indexing lookup (Fast candidate retrieval)
    const rawLowerQuery = q.toLowerCase().trim();
    const queryBigrams: string[] = [];
    for (let i = 0; i < queryWords.length - 1; i++) {
      const w1 = queryWords[i];
      const w2 = queryWords[i + 1];
      if (!STOP_WORDS.has(w1) || !STOP_WORDS.has(w2)) {
        queryBigrams.push(`${w1} ${w2}`);
      }
    }

    const nonStopWords = queryWords.filter(w => !STOP_WORDS.has(w) && w.length >= 2).sort((a, b) => b.length - a.length);
    const distinctiveWords = nonStopWords.filter(w => w.length >= 4);
    const distinctiveBigrams = queryBigrams.filter(bg => bg.split(' ').some(w => w.length >= 4));
    const apostrophePossessiveVariants = Array.from(new Set(
      rawWords.flatMap(rw => {
        const clean = rw.replace(/[^a-z0-9]/g, '');
        const variants: string[] = [];
        if (/['’\u2018\u2019]s$/i.test(rw) && clean.length >= 4) {
          variants.push(clean.slice(0, -1));
        } else if (!/['’\u2018\u2019]/.test(rw) && clean.length >= 4 && !clean.endsWith('s')) {
          variants.push(`${clean}s`);
        }
        return variants;
      })
    ));

    // When the query contains distinctive longer words (e.g. "SC - Imaging Associates Footscray"),
    // exclude 2-3 letter prefixes like "sc" from the array-contains-any query so Firestore doesn't
    // fill the 60-doc limit with arbitrary "SC - ..." records before reaching the specific site.
    let arrayQueryWords = Array.from(new Set(
      distinctiveWords.length > 0
        ? [...distinctiveBigrams, ...distinctiveWords, ...apostrophePossessiveVariants, rawLowerQuery]
        : [...queryBigrams, ...nonStopWords, ...apostrophePossessiveVariants, rawLowerQuery]
    )).filter(w => w.length >= 2).slice(0, 10);

    if (isEmailDomain && domainQuery) {
      const domainParts = domainQuery.split('.').filter(Boolean);
      const domainRoot = domainParts[0] || domainQuery;
      arrayQueryWords = Array.from(new Set([
        `@${domainQuery}`,
        domainQuery,
        domainRoot,
        `@${domainRoot}`,
        ...domainParts.filter(p => p.length >= 2 && !STOP_WORDS.has(p)),
        ...arrayQueryWords,
      ])).filter(w => w.length >= 2).slice(0, 10);
    } else if (arrayQueryWords.length === 0) {
      arrayQueryWords = queryWords.filter(w => w.length >= 2).slice(0, 10);
    }

    if (arrayQueryWords.length > 0) {
      leadPromises.push(
        db.collection('leads')
          .where('searchKeywords', 'array-contains-any', arrayQueryWords)
          .limit(60)
          .get()
      );
      companyPromises.push(
        db.collection('companies')
          .where('searchKeywords', 'array-contains-any', arrayQueryWords)
          .limit(60)
          .get()
      );

      if (isEmailDomain || type === 'email') {
        contactPromises.push(
          db.collectionGroup('contacts')
            .where('searchKeywords', 'array-contains-any', arrayQueryWords)
            .limit(40)
            .get()
        );
      }

      // Per-term array-contains queries so generic words/bigrams (e.g. "storage", "storage king")
      // cannot crowd out distinctive words (e.g. "woodville") within the 60-doc array-contains-any limit.
      if (arrayQueryWords.length > 1 && !isEmailDomain) {
        const perTermCandidates = Array.from(new Set([
          ...distinctiveWords.slice(0, 5),
          ...distinctiveBigrams.slice(0, 2),
          ...(distinctiveWords.length === 0 ? nonStopWords.slice(0, 4) : []),
        ])).slice(0, 6);

        for (const term of perTermCandidates) {
          leadPromises.push(
            db.collection('leads')
              .where('searchKeywords', 'array-contains', term)
              .limit(20)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('searchKeywords', 'array-contains', term)
              .limit(20)
              .get()
          );
        }
      }
    }

    // 1. Account / Search Strings Queries
    if (type === 'all' || type === 'company' || type === 'id') {
      for (const searchStr of searchStrings) {
        if (type === 'all' || type === 'company') {
          // Company Name prefix
          leadPromises.push(
            db.collection('leads')
              .where('companyName', '>=', searchStr)
              .where('companyName', '<=', searchStr + '\uf8ff')
              .limit(30)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('companyName', '>=', searchStr)
              .where('companyName', '<=', searchStr + '\uf8ff')
              .limit(30)
              .get()
          );
        }

        if (type === 'all' || type === 'id') {
          // Prospect+ ID
          leadPromises.push(
            db.collection('leads')
              .where('prospectPlusId', '>=', searchStr.toUpperCase())
              .where('prospectPlusId', '<=', searchStr.toUpperCase() + '\uf8ff')
              .limit(20)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('prospectPlusId', '>=', searchStr.toUpperCase())
              .where('prospectPlusId', '<=', searchStr.toUpperCase() + '\uf8ff')
              .limit(20)
              .get()
          );

          // NetSuite ID (entityId & customerEntityId)
          leadPromises.push(
            db.collection('leads')
              .where('entityId', '>=', searchStr)
              .where('entityId', '<=', searchStr + '\uf8ff')
              .limit(20)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('entityId', '>=', searchStr)
              .where('entityId', '<=', searchStr + '\uf8ff')
              .limit(20)
              .get()
          );
          leadPromises.push(
            db.collection('leads')
              .where('customerEntityId', '>=', searchStr)
              .where('customerEntityId', '<=', searchStr + '\uf8ff')
              .limit(20)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('customerEntityId', '>=', searchStr)
              .where('customerEntityId', '<=', searchStr + '\uf8ff')
              .limit(20)
              .get()
          );
        }
      }
    }

    // 2. Address Prefix Queries
    if (type === 'all' || type === 'address') {
      for (const searchStr of searchStrings) {
        leadPromises.push(
          db.collection('leads')
            .where('street', '>=', searchStr)
            .where('street', '<=', searchStr + '\uf8ff')
            .limit(40)
            .get()
        );
        leadPromises.push(
          db.collection('leads')
            .where('address1', '>=', searchStr)
            .where('address1', '<=', searchStr + '\uf8ff')
            .limit(40)
            .get()
        );
        leadPromises.push(
          db.collection('leads')
            .where('address.street', '>=', searchStr)
            .where('address.street', '<=', searchStr + '\uf8ff')
            .limit(40)
            .get()
        );

        companyPromises.push(
          db.collection('companies')
            .where('street', '>=', searchStr)
            .where('street', '<=', searchStr + '\uf8ff')
            .limit(40)
            .get()
        );
        companyPromises.push(
          db.collection('companies')
            .where('address1', '>=', searchStr)
            .where('address1', '<=', searchStr + '\uf8ff')
            .limit(40)
            .get()
        );
        companyPromises.push(
          db.collection('companies')
            .where('address.street', '>=', searchStr)
            .where('address.street', '<=', searchStr + '\uf8ff')
            .limit(40)
            .get()
        );
      }
    }

    // 3. Smart Phone Prefix & Normalized Keyword Queries
    const isPhoneLikeQuery = digitsOnly.length >= 3 && !/[a-zA-Z]/.test(q.trim());
    if (type === 'all' || type === 'phone') {
      if (digitsOnly.length >= 3) {
        const prefixes = new Set<string>();
        for (const variation of phoneVariations) {
          if (variation.length >= 3) {
            prefixes.add(variation.substring(0, 5));
          }
        }
        for (const prefix of prefixes) {
          leadPromises.push(
            db.collection('leads')
              .where('customerPhone', '>=', prefix)
              .where('customerPhone', '<=', prefix + '\uf8ff')
              .limit(30)
              .get()
          );
          leadPromises.push(
            db.collection('leads')
              .where('accountsPhone', '>=', prefix)
              .where('accountsPhone', '<=', prefix + '\uf8ff')
              .limit(30)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('customerPhone', '>=', prefix)
              .where('customerPhone', '<=', prefix + '\uf8ff')
              .limit(30)
              .get()
          );
          companyPromises.push(
            db.collection('companies')
              .where('accountsPhone', '>=', prefix)
              .where('accountsPhone', '<=', prefix + '\uf8ff')
              .limit(30)
              .get()
          );
          contactPromises.push(
            db.collectionGroup('contacts')
              .where('phone', '>=', prefix)
              .where('phone', '<=', prefix + '\uf8ff')
              .limit(30)
              .get()
          );
        }

        // Also query searchKeywords with normalized domestic/international digit variants
        if (isPhoneLikeQuery) {
          const normPhone = normalizeAustralianPhone(q);
          const phoneKeywordCandidates = Array.from(new Set([
            digitsOnly,
            normPhone,
            ...(normPhone.startsWith('0') && normPhone.length === 10
              ? [`61${normPhone.substring(1)}`, normPhone.substring(1)]
              : []),
            ...phoneVariations.map(v => v.replace(/\D/g, '')).filter(d => d.length >= 3),
          ])).filter(Boolean).slice(0, 10);

          if (phoneKeywordCandidates.length > 0) {
            leadPromises.push(
              db.collection('leads')
                .where('searchKeywords', 'array-contains-any', phoneKeywordCandidates)
                .limit(30)
                .get()
            );
            companyPromises.push(
              db.collection('companies')
                .where('searchKeywords', 'array-contains-any', phoneKeywordCandidates)
                .limit(30)
                .get()
            );
          }

          // For full-length phone queries, also resolve via findAllLeadsByPhoneNumberServer
          // (covers leads, companies, contacts, cs_requests, cancellations, onboarding_requests)
          if (digitsOnly.length >= 6) {
            const phoneMatchesPromise = findAllLeadsByPhoneNumberServer(q).catch(() => []);
            leadPromises.push(
              phoneMatchesPromise.then(async (matches) => {
                const leadMatches = matches.filter(m => m.type === 'leads').slice(0, 20);
                const docs = await Promise.all(
                  leadMatches.map(m => db.collection('leads').doc(m.id).get().catch(() => null))
                );
                return { docs: docs.filter((d): d is FirebaseFirestore.DocumentSnapshot => Boolean(d && d.exists)) };
              })
            );
            companyPromises.push(
              phoneMatchesPromise.then(async (matches) => {
                const companyMatches = matches.filter(m => m.type === 'companies').slice(0, 20);
                const docs = await Promise.all(
                  companyMatches.map(m => db.collection('companies').doc(m.id).get().catch(() => null))
                );
                return { docs: docs.filter((d): d is FirebaseFirestore.DocumentSnapshot => Boolean(d && d.exists)) };
              })
            );
          }
        }
      }
    }

    // 4. Email Queries
    if (type === 'all' || type === 'email') {
      if (isEmail || q.length >= 2) {
        leadPromises.push(
          db.collection('leads')
            .where('customerServiceEmail', '>=', q.toLowerCase())
            .where('customerServiceEmail', '<=', q.toLowerCase() + '\uf8ff')
            .limit(20)
            .get()
        );
        companyPromises.push(
          db.collection('companies')
            .where('customerServiceEmail', '>=', q.toLowerCase())
            .where('customerServiceEmail', '<=', q.toLowerCase() + '\uf8ff')
            .limit(20)
            .get()
        );
        contactPromises.push(
          db.collectionGroup('contacts')
            .where('email', '>=', q.toLowerCase())
            .where('email', '<=', q.toLowerCase() + '\uf8ff')
            .limit(20)
            .get()
        );
      }
    }

    // 5. Ticket ID & Ticket Queries
    if (type === 'all' || type === 'ticket') {
      if (q.length >= 2) {
        for (const id of possibleIds) {
          ticketPromises.push(db.collection('tickets').doc(id).get());
          ticketPromises.push(db.collection('tickets').doc(id.toUpperCase()).get());
        }
        for (const searchStr of searchStrings) {
          ticketPromises.push(
            db.collection('tickets')
              .where('ticketNumber', '>=', searchStr.toUpperCase())
              .where('ticketNumber', '<=', searchStr.toUpperCase() + '\uf8ff')
              .limit(20)
              .get()
          );
          ticketPromises.push(
            db.collection('tickets')
              .where('customerCompany', '>=', searchStr)
              .where('customerCompany', '<=', searchStr + '\uf8ff')
              .limit(20)
              .get()
          );
        }
      }
    }

    // 6. Invoice Number / Document ID Queries (subcollection collectionGroup & main doc)
    const strippedHashId = q.replace(/^#/, '').trim();
    const invoiceLookupIds = Array.from(
      new Set([
        ...possibleIds,
        ...(strippedHashId.length >= 2 && !strippedHashId.includes('/') ? [strippedHashId] : []),
        ...(digitsOnly.length >= 2 ? [`INV${digitsOnly}`, `INV-${digitsOnly}`] : []),
      ])
    );

    if (type === 'all' || type === 'id' || type === 'invoice') {
      if (q.length >= 2) {
        const invoiceFields = ['invoiceDocumentID', 'invoiceNum', 'documentId', 'invoiceInternalID', 'tranId', 'tranid', 'number', 'id'];

        for (const id of invoiceLookupIds) {
          // Check lastInvoiceNumber on main lead/company docs
          leadPromises.push(db.collection('leads').where('lastInvoiceNumber', '==', id).limit(10).get());
          leadPromises.push(db.collection('leads').where('lastInvoiceNumber', '==', id.toUpperCase()).limit(10).get());
          companyPromises.push(db.collection('companies').where('lastInvoiceNumber', '==', id).limit(10).get());
          companyPromises.push(db.collection('companies').where('lastInvoiceNumber', '==', id.toUpperCase()).limit(10).get());

          // Check subcollection invoices
          for (const field of invoiceFields) {
            invoicePromises.push(
              db.collectionGroup('invoices')
                .where(field, '==', id)
                .limit(10)
                .get()
            );
            invoicePromises.push(
              db.collectionGroup('invoices')
                .where(field, '==', id.toUpperCase())
                .limit(10)
                .get()
            );
          }
        }

        for (const searchStr of searchStrings) {
          if (searchStr.length >= 2) {
            companyPromises.push(
              db.collection('companies')
                .where('lastInvoiceNumber', '>=', searchStr)
                .where('lastInvoiceNumber', '<=', searchStr + '\uf8ff')
                .limit(20)
                .get()
            );
            companyPromises.push(
              db.collection('companies')
                .where('lastInvoiceNumber', '>=', searchStr.toUpperCase())
                .where('lastInvoiceNumber', '<=', searchStr.toUpperCase() + '\uf8ff')
                .limit(20)
                .get()
            );

            for (const field of ['invoiceDocumentID', 'invoiceNum', 'documentId']) {
              invoicePromises.push(
                db.collectionGroup('invoices')
                  .where(field, '>=', searchStr)
                  .where(field, '<=', searchStr + '\uf8ff')
                  .limit(20)
                  .get()
              );
              invoicePromises.push(
                db.collectionGroup('invoices')
                  .where(field, '>=', searchStr.toUpperCase())
                  .where(field, '<=', searchStr.toUpperCase() + '\uf8ff')
                  .limit(20)
                  .get()
              );
            }
          }
        }
      }
    }

    // 7. Call ID / Activity Queries (Telcode, Dialpad, AirCall)
    if (type === 'all' || type === 'id' || type === 'aircall' || type === 'telcode' || type === 'call') {
      if (q.length >= 2) {
        for (const callId of possibleAircallIds) {
          // Direct document ID lookups for unassigned calls
          callActivityPromises.push({
            promise: db.collection('unassigned_calls').doc(callId).get(),
            callId,
            source: 'unassigned'
          });
          callActivityPromises.push({
            promise: db.collection('unassigned_calls').where('callId', '==', callId).limit(10).get(),
            callId,
            source: 'unassigned'
          });

          // Activity subcollection matches across all leads & companies
          callActivityPromises.push({
            promise: db.collectionGroup('activity').where('callId', '==', callId).limit(20).get(),
            callId,
            source: 'activity'
          });
          callActivityPromises.push({
            promise: db.collectionGroup('activity').where('aircallId', '==', callId).limit(20).get(),
            callId,
            source: 'activity'
          });

          // Transcripts subcollection matches
          callActivityPromises.push({
            promise: db.collectionGroup('transcripts').where('callId', '==', callId).limit(20).get(),
            callId,
            source: 'transcript'
          });

          // Numeric queries if applicable
          if (!isNaN(Number(callId))) {
            const numCallId = Number(callId);
            callActivityPromises.push({
              promise: db.collectionGroup('activity').where('callId', '==', numCallId).limit(20).get(),
              callId,
              source: 'activity'
            });
            callActivityPromises.push({
              promise: db.collectionGroup('transcripts').where('callId', '==', numCallId).limit(20).get(),
              callId,
              source: 'transcript'
            });
          }

          // Top-level fields on leads and companies
          leadPromises.push(db.collection('leads').where('callId', '==', callId).limit(10).get());
          leadPromises.push(db.collection('leads').where('aircallId', '==', callId).limit(10).get());
          leadPromises.push(db.collection('leads').where('lastCallId', '==', callId).limit(10).get());
          leadPromises.push(db.collection('leads').where('recentCallIds', 'array-contains', callId).limit(10).get());
          leadPromises.push(db.collection('leads').where('searchKeywords', 'array-contains', callId).limit(10).get());
          companyPromises.push(db.collection('companies').where('callId', '==', callId).limit(10).get());
          companyPromises.push(db.collection('companies').where('aircallId', '==', callId).limit(10).get());
          companyPromises.push(db.collection('companies').where('lastCallId', '==', callId).limit(10).get());
          companyPromises.push(db.collection('companies').where('recentCallIds', 'array-contains', callId).limit(10).get());
          companyPromises.push(db.collection('companies').where('searchKeywords', 'array-contains', callId).limit(10).get());
        }
      }
    }

    // Resolve all initial queries in parallel using safe resolver
    const [leadSnaps, companySnaps, contactSnaps, ticketSnaps, invoiceSnaps, callSnaps] = await Promise.all([
      safeResolve(leadPromises),
      safeResolve(companyPromises),
      safeResolve(contactPromises),
      safeResolve(ticketPromises),
      safeResolve(invoicePromises),
      Promise.all(
        callActivityPromises.map(item =>
          item.promise
            .then(res => ({ res, callId: item.callId, source: item.source }))
            .catch(err => {
              console.warn('Call activity query failed:', err.message || err);
              return null;
            })
        )
      ),
    ]);

    // Keep track of direct matches
    const rawMatchedDocs = new Map<string, { type: 'lead' | 'company'; data: any; id: string }>();

    for (const snap of leadSnaps) {
      if (snap.exists) {
        rawMatchedDocs.set(`lead-${snap.id}`, { type: 'lead', id: snap.id, data: snap.data() });
      } else if (snap.docs) {
        for (const doc of snap.docs) {
          rawMatchedDocs.set(`lead-${doc.id}`, { type: 'lead', id: doc.id, data: doc.data() });
        }
      }
    }
    for (const snap of companySnaps) {
      if (snap.exists) {
        rawMatchedDocs.set(`company-${snap.id}`, { type: 'company', id: snap.id, data: snap.data() });
      } else if (snap.docs) {
        for (const doc of snap.docs) {
          rawMatchedDocs.set(`company-${doc.id}`, { type: 'company', id: doc.id, data: doc.data() });
        }
      }
    }

    // Fetch parents for matched contacts and invoices with explicit item mapping
    const parentFetchItems: {
      ref: any;
      type: 'lead' | 'company';
      matchedInvoice?: string;
      matchedInvoiceId?: string;
      matchedContactEmail?: string;
      matchedContactPhone?: string;
    }[] = [];
    const matchedInvoicesRaw = new Map<
      string,
      {
        docId: string;
        invoiceNumber: string;
        parentType: 'lead' | 'company';
        parentId: string;
        status: string | null;
        invoiceDate: string | null;
        totalAmount: number | null;
      }
    >();

    for (const snap of contactSnaps) {
      if (snap.docs) {
        for (const doc of snap.docs) {
          const cData = doc.data() || {};
          const parentRef = doc.ref.parent.parent;
          if (parentRef) {
            const type = parentRef.path.startsWith('leads') ? 'lead' : 'company';
            const key = `${type}-${parentRef.id}`;
            if (!rawMatchedDocs.has(key)) {
              parentFetchItems.push({
                ref: parentRef,
                type,
                matchedContactEmail: cData.email,
                matchedContactPhone: cData.phone,
              });
            } else {
              const existing = rawMatchedDocs.get(key);
              if (existing && existing.data) {
                if (cData.email) existing.data._matchedContactEmail = cData.email;
                if (cData.phone) existing.data._matchedContactPhone = cData.phone;
              }
            }
          }
        }
      }
    }

    for (const snap of invoiceSnaps) {
      if (snap.docs) {
        for (const doc of snap.docs) {
          const invData = doc.data() || {};
          const invDocId = String(
            invData.invoiceDocumentID ||
              invData.invoiceNum ||
              invData.documentId ||
              invData.tranId ||
              invData.tranid ||
              invData.number ||
              doc.id
          );
          const parentRef = doc.ref.parent.parent;
          if (parentRef) {
            const type: 'lead' | 'company' = parentRef.path.startsWith('leads') ? 'lead' : 'company';
            const key = `${type}-${parentRef.id}`;
            const invKey = `${key}-${doc.id}`;
            if (!matchedInvoicesRaw.has(invKey)) {
              const rawDate = invData.invoiceDate || invData.tranDate || invData.date || null;
              let formattedDate: string | null = null;
              if (typeof rawDate === 'string' && rawDate.trim()) {
                formattedDate = rawDate.trim().slice(0, 10);
              } else if (rawDate && typeof rawDate.toDate === 'function') {
                try {
                  formattedDate = rawDate.toDate().toISOString().slice(0, 10);
                } catch {
                  formattedDate = null;
                }
              }
              const rawTotal =
                invData.totalAmountIncGst ?? invData.totalAmount ?? invData.total ?? invData.amount ?? null;
              const numericTotal =
                typeof rawTotal === 'number' && Number.isFinite(rawTotal)
                  ? rawTotal
                  : typeof rawTotal === 'string' && rawTotal.trim() && Number.isFinite(Number(rawTotal.replace(/[$,\s]/g, '')))
                    ? Number(rawTotal.replace(/[$,\s]/g, ''))
                    : null;

              matchedInvoicesRaw.set(invKey, {
                docId: doc.id,
                invoiceNumber: invDocId,
                parentType: type,
                parentId: parentRef.id,
                status: invData.status || invData.invoiceStatus || null,
                invoiceDate: formattedDate,
                totalAmount: numericTotal,
              });
            }

            if (!rawMatchedDocs.has(key)) {
              parentFetchItems.push({ ref: parentRef, type, matchedInvoice: invDocId, matchedInvoiceId: doc.id });
            } else {
              const existing = rawMatchedDocs.get(key);
              if (existing && existing.data) {
                existing.data._matchedInvoiceNumber = invDocId;
                existing.data._matchedInvoiceId = doc.id;
              }
            }
          }
        }
      }
    }

    // Process matched AirCall call activities, transcripts, and unassigned calls
    const callParentFetchItems: { ref: any; type: 'lead' | 'company'; matchedCallId: string; callDetails?: any }[] = [];

    for (const item of (callSnaps || []).filter(Boolean) as any[]) {
      const snap = item.res;
      if (!snap) continue;

      if (item.source === 'unassigned') {
        const docs = snap.docs || (snap.exists ? [snap] : []);
        for (const uDoc of docs) {
          const uData = uDoc.data() || {};
          const callDetails = {
            callId: String(uData.callId || uDoc.id || item.callId),
            date: uData.date || null,
            notes: uData.notes || 'Unassigned AirCall Call',
            duration: uData.duration || null,
            author: uData.author || 'AirCall',
            aircallStatus: uData.aircallStatus || 'unassigned',
            unassigned: true,
          };

          if (Array.isArray(uData.matches)) {
            for (const m of uData.matches) {
              if (m.id && m.type) {
                const colName = m.type.startsWith('lead') ? 'leads' : 'companies';
                const colType = m.type.startsWith('lead') ? 'lead' : 'company';
                callParentFetchItems.push({
                  ref: db.collection(colName).doc(m.id),
                  type: colType,
                  matchedCallId: callDetails.callId,
                  callDetails,
                });
              }
            }
          }

          if (uData.phoneNumber) {
            try {
              const phoneMatches = await findAllLeadsByPhoneNumberServer(uData.phoneNumber);
              for (const pm of phoneMatches) {
                const colName = pm.type;
                const colType = pm.type.startsWith('lead') ? 'lead' : 'company';
                callParentFetchItems.push({
                  ref: db.collection(colName).doc(pm.id),
                  type: colType,
                  matchedCallId: callDetails.callId,
                  callDetails,
                });
              }
            } catch (pErr) {
              console.warn('Error matching phone in unassigned call:', pErr);
            }
          }
        }
      } else {
        // Activity or Transcripts subcollection
        const docs = snap.docs || (snap.exists ? [snap] : []);
        for (const doc of docs) {
          const actData = doc.data() || {};
          const parentRef = doc.ref.parent.parent;
          if (parentRef) {
            const colType = parentRef.path.startsWith('leads') ? 'lead' : 'company';
            const key = `${colType}-${parentRef.id}`;
            const callDetails = {
              callId: String(actData.callId || item.callId),
              date: actData.date || null,
              notes: actData.notes || (item.source === 'transcript' ? 'AirCall Transcript available' : 'AirCall Call Record'),
              duration: actData.duration || null,
              author: actData.author || '',
              aircallStatus: actData.aircallStatus || '',
              recordingUrl: actData.recordingUrl || null,
            };

            if (!rawMatchedDocs.has(key)) {
              callParentFetchItems.push({
                ref: parentRef,
                type: colType,
                matchedCallId: callDetails.callId,
                callDetails,
              });
            } else {
              const existing = rawMatchedDocs.get(key);
              if (existing && existing.data) {
                existing.data._matchedCallId = callDetails.callId;
                existing.data._matchedCallDetails = callDetails;
              }
            }
          }
        }
      }
    }

    // Live Telephony API fallback (Telcode first, then AirCall if enabled)
    const shouldTryCallApi = (type === 'aircall' || type === 'telcode' || type === 'call' || (type === 'all' && callParentFetchItems.length === 0)) && possibleAircallIds.length > 0;
    if (shouldTryCallApi) {
      const teleSettings = await getTelephonySettingsServer();
      if (teleSettings.telcode?.enabled !== false) {
        for (const cId of possibleAircallIds) {
          try {
            const tcCall = await fetchTelcodeCall(cId);
            if (tcCall) {
              const phone = tcCall.direction === 'outbound'
                ? (tcCall.to || tcCall.callee_number || tcCall.destination)
                : (tcCall.from || tcCall.caller_number || tcCall.caller);
              const callDetails = {
                callId: String(tcCall.call_id || tcCall.id || cId),
                date: tcCall.started_at ? new Date(tcCall.started_at).toISOString() : null,
                notes: tcCall.summary || `Telcode ${tcCall.direction || ''} call`,
                duration: formatDuration(tcCall.duration_seconds ?? tcCall.duration ?? 0),
                author: tcCall.agent_name || 'Telcode',
                telephonyProvider: 'telcode',
                telephonyStatus: tcCall.status || '',
                recordingUrl: tcCall.recording_url || null,
              };
              if (phone) {
                const phoneMatches = await findAllLeadsByPhoneNumberServer(phone);
                for (const pm of phoneMatches) {
                  const colName = pm.type;
                  const colType = pm.type.startsWith('lead') ? 'lead' : 'company';
                  callParentFetchItems.push({
                    ref: db.collection(colName).doc(pm.id),
                    type: colType,
                    matchedCallId: String(cId),
                    callDetails,
                  });
                }
              }
            }
          } catch (tcErr) {
            console.warn('[Telcode API Lookup] Error fetching call by ID:', tcErr);
          }
        }
      }

      const apiId = (process.env.AIRCALL_API_ID || process.env.NEXT_PUBLIC_AIRCALL_API_ID || '').trim().replace(/^["']|["']$/g, '');
      const apiToken = (process.env.AIRCALL_API_TOKEN || process.env.NEXT_PUBLIC_AIRCALL_API_TOKEN || '').trim().replace(/^["']|["']$/g, '');

      if (teleSettings.aircall?.enabled !== false && apiId && apiToken && callParentFetchItems.length === 0) {
        const credentials = Buffer.from(`${apiId}:${apiToken}`).toString('base64');
        for (const cId of possibleAircallIds) {
          if (/^\d{4,15}$/.test(cId)) {
            try {
              const aircallRes = await fetch(`https://api.aircall.io/v1/calls/${cId}`, {
                headers: { Authorization: `Basic ${credentials}` }
              });
              if (aircallRes.ok) {
                const aircallData = await aircallRes.json();
                const callObj = aircallData.call || aircallData;
                const phone = callObj.contact?.phone_number || callObj.raw_digits;
                const callDetails = {
                  callId: String(callObj.id || cId),
                  date: callObj.started_at ? new Date(callObj.started_at * 1000).toISOString() : (callObj.created_at ? new Date(callObj.created_at * 1000).toISOString() : null),
                  notes: callObj.note || `AirCall ${callObj.direction || ''} call`,
                  duration: formatDuration(callObj.duration || 0),
                  author: callObj.user?.name || 'Aircall',
                  aircallStatus: callObj.status || '',
                  recordingUrl: callObj.recording || null,
                };
                if (phone) {
                  const phoneMatches = await findAllLeadsByPhoneNumberServer(phone);
                  for (const pm of phoneMatches) {
                    const colName = pm.type;
                    const colType = pm.type.startsWith('lead') ? 'lead' : 'company';
                    callParentFetchItems.push({
                      ref: db.collection(colName).doc(pm.id),
                      type: colType,
                      matchedCallId: String(cId),
                      callDetails,
                    });
                  }
                }
              }
            } catch (aircallErr) {
              console.warn('[AirCall API Lookup] Error fetching call by ID:', aircallErr);
            }
          }
        }
      }
    }

    if (parentFetchItems.length > 0) {
      const parentSnaps = await Promise.all(
        parentFetchItems.map(item =>
          item.ref.get().catch((err: any) => {
            console.warn('Failed fetching parent doc for contact/invoice:', err);
            return null;
          })
        )
      );

      parentSnaps.forEach((snap, idx) => {
        if (snap && snap.exists) {
          const item = parentFetchItems[idx];
          const data = snap.data() || {};
          if (item.matchedInvoice) {
            data._matchedInvoiceNumber = item.matchedInvoice;
          }
          if (item.matchedInvoiceId) {
            data._matchedInvoiceId = item.matchedInvoiceId;
          }
          if (item.matchedContactEmail) {
            data._matchedContactEmail = item.matchedContactEmail;
          }
          if (item.matchedContactPhone) {
            data._matchedContactPhone = item.matchedContactPhone;
          }
          rawMatchedDocs.set(`${item.type}-${snap.id}`, { type: item.type, id: snap.id, data });
        }
      });
    }

    if (callParentFetchItems.length > 0) {
      const callParentSnaps = await Promise.all(
        callParentFetchItems.map(item =>
          item.ref.get().catch((err: any) => {
            console.warn('Failed fetching parent doc for call:', err);
            return null;
          })
        )
      );

      callParentSnaps.forEach((snap, idx) => {
        if (snap && snap.exists) {
          const item = callParentFetchItems[idx];
          const data = snap.data() || {};
          data._matchedCallId = item.matchedCallId;
          if (item.callDetails) {
            data._matchedCallDetails = item.callDetails;
          }
          rawMatchedDocs.set(`${item.type}-${snap.id}`, { type: item.type, id: snap.id, data });
        }
      });
    }

    // Robust post-filtering: Ensure EVERY word in query matches across searchable fields of the document
    const matchedDocs = new Map<string, { type: 'lead' | 'company'; data: any; id: string }>();
    for (const [key, item] of rawMatchedDocs.entries()) {
      const data = item.data;

      // Direct ID or URL extracted ID match check
      const isDirectIdMatch =
        possibleIds.some(id =>
          item.id.toLowerCase() === id.toLowerCase() ||
          String(data.internalid || '').toLowerCase() === id.toLowerCase() ||
          String(data.internalId || '').toLowerCase() === id.toLowerCase() ||
          String(data.salesRecordInternalId || '').toLowerCase() === id.toLowerCase() ||
          String(data.prospectPlusId || data.prospectplusId || data.prospect_plus_id || '').toLowerCase() === id.toLowerCase() ||
          String(data.entityId || data.customerEntityId || '').toLowerCase() === id.toLowerCase() ||
          String(data._matchedInvoiceNumber || '').toLowerCase() === id.toLowerCase() ||
          String(data.lastInvoiceNumber || '').toLowerCase() === id.toLowerCase() ||
          String(data._matchedCallId || '').toLowerCase() === id.toLowerCase() ||
          String(data.callId || '').toLowerCase() === id.toLowerCase() ||
          String(data.aircallId || '').toLowerCase() === id.toLowerCase()
        ) ||
        invoiceLookupIds.some(id =>
          String(data._matchedInvoiceNumber || '').toLowerCase() === id.toLowerCase() ||
          String(data.lastInvoiceNumber || '').toLowerCase() === id.toLowerCase()
        );

      if (isDirectIdMatch) {
        (item as any).score = 100;
        (item as any).isDirectIdMatch = true;
        matchedDocs.set(key, item);
        continue;
      }

      const companyNameStr = (data.companyName || '').toLowerCase();
      const altNamesStr = [data.tradingName, data.businessName, data.legalName]
        .filter(Boolean)
        .map(n => String(n).toLowerCase())
        .join(' ');
      const prospectPlusIdStr = (data.prospectPlusId || data.prospectplusId || data.prospect_plus_id || '').toLowerCase();
      const entityIdStr = (data.entityId || data.customerEntityId || '').toLowerCase();
      const emailFieldStr = (data.customerServiceEmail || data.email || '').toLowerCase();
      const phoneFieldStr = (data.customerPhone || data.phone || data.accountsPhone || '').toString();
      const docPhones: string[] = [
        data.customerPhone,
        data.phone,
        data.accountsPhone,
        data._matchedContactPhone,
      ].filter(Boolean).map(p => String(p).trim());
      if (Array.isArray(data.contacts)) {
        data.contacts.forEach((c: any) => {
          if (c && c.phone) docPhones.push(String(c.phone).trim());
        });
      }
      const phoneDigits = docPhones.map(p => p.replace(/\D/g, '')).filter(Boolean).join(' ');

      const matchedInvoiceStr = (data._matchedInvoiceNumber || '').toLowerCase();
      const lastInvoiceNumberStr = (data.lastInvoiceNumber || '').toLowerCase();

      // Collect all possible emails attached to this record
      const docEmails: string[] = [
        data.customerServiceEmail,
        data.email,
        data.contactEmail,
        data.billingEmail,
        data.accountsEmail,
        data._matchedContactEmail,
      ].filter(Boolean).map(e => String(e).toLowerCase().trim());

      if (Array.isArray(data.contacts)) {
        data.contacts.forEach((c: any) => {
          if (c && c.email) docEmails.push(String(c.email).toLowerCase().trim());
        });
      }

      const resolvedAddr = resolveAddress(data);
      const addressStr = resolvedAddr
        ? `${resolvedAddr.address1} ${resolvedAddr.street} ${resolvedAddr.city} ${resolvedAddr.state} ${resolvedAddr.zip}`.toLowerCase()
        : '';

      const fullCombinedStr = `${companyNameStr} ${altNamesStr} ${prospectPlusIdStr} ${entityIdStr} ${emailFieldStr} ${docEmails.join(' ')} ${addressStr} ${docPhones.join(' ')} ${phoneDigits} ${matchedInvoiceStr} ${lastInvoiceNumberStr}`.toLowerCase();
      const companyNameNormalized = normalizeForSearchMatch(companyNameStr);
      const addressNormalized = normalizeForSearchMatch(addressStr);
      const fullCombinedNormalized = normalizeForSearchMatch(fullCombinedStr);

      const checkWords = significantQueryWords.length > 0 ? significantQueryWords : queryWords;

      // Handle Email Domain search (@domain.com.au or @domain)
      if (isEmailDomain) {
        const matchesDomain = docEmails.some(e => {
          if (e.endsWith(`@${domainQuery}`) || e === domainQuery || e === `@${domainQuery}`) return true;
          if (e.includes(`@${domainQuery}`) || (domainQuery.includes('.') && e.endsWith(domainQuery))) return true;
          const root = domainQuery.split('.')[0];
          if (root && root.length >= 3 && (e.includes(`@${root}.`) || e.includes(`@${root}`))) return true;
          return false;
        });
        if (!matchesDomain) continue;
      } else if (type === 'company') {
        const matches = checkWords.every(w => companyNameStr.includes(w) || companyNameNormalized.includes(w));
        if (!matches) continue;
      } else if (type === 'id') {
        const matches = queryWords.every(w => {
          const cleanW = w.replace(/^inv/i, '');
          return prospectPlusIdStr.includes(w) || entityIdStr.includes(w) || matchedInvoiceStr.includes(w) || (cleanW.length >= 2 && matchedInvoiceStr.includes(cleanW)) || lastInvoiceNumberStr.includes(w) || (cleanW.length >= 2 && lastInvoiceNumberStr.includes(cleanW));
        });
        if (!matches) continue;
      } else if (type === 'invoice') {
        const matches = queryWords.every(w => {
          const cleanW = w.replace(/^inv/i, '');
          return matchedInvoiceStr.includes(w) || (cleanW.length >= 2 && matchedInvoiceStr.includes(cleanW)) || lastInvoiceNumberStr.includes(w) || (cleanW.length >= 2 && lastInvoiceNumberStr.includes(cleanW));
        });
        if (!matches) continue;
      } else if (type === 'aircall') {
        const matchesCall = possibleAircallIds.some(cId => {
          const clean = cId.toLowerCase().trim();
          return (
            String(data._matchedCallId || '').toLowerCase() === clean ||
            String(data.callId || '').toLowerCase() === clean ||
            String(data.aircallId || '').toLowerCase() === clean ||
            String(data.aircallCallId || '').toLowerCase() === clean ||
            String(data.lastCallId || '').toLowerCase() === clean
          );
        });
        if (!matchesCall) continue;
      } else if (type === 'address') {
        const matches = queryWords.every(w => addressStr.includes(w) || addressNormalized.includes(w));
        if (!matches) continue;
      } else if (type === 'email') {
        const matches = docEmails.some(e => {
          if (domainQuery) {
            if (e.endsWith(`@${domainQuery}`) || e.includes(`@${domainQuery}`)) return true;
          }
          return queryWords.every(w => e.includes(w));
        }) || queryWords.every(w => emailFieldStr.includes(w));
        if (!matches) continue;
      } else if (type === 'phone') {
        if (digitsOnly.length >= 3) {
          const matchesPhone = docPhones.some(p => matchesPhoneSearch(p, q));
          if (!matchesPhone) continue;
        } else {
          const matches = queryWords.every(w => docPhones.some(p => p.toLowerCase().includes(w)) || phoneFieldStr.toLowerCase().includes(w));
          if (!matches) continue;
        }
      } else {
        // 'all' type: match normalized phone numbers directly when query is phone-like,
        // or require every significant query word to appear somewhere in the combined document text
        const matchesPhone = isPhoneLikeQuery && docPhones.some(p => matchesPhoneSearch(p, q));
        const matches = matchesPhone || checkWords.every(w => {
          const cleanW = w.replace(/^inv/i, '');
          return (
            fullCombinedStr.includes(w) ||
            fullCombinedNormalized.includes(w) ||
            (cleanW.length >= 2 && (fullCombinedStr.includes(cleanW) || fullCombinedNormalized.includes(cleanW))) ||
            (digitsOnly.length >= 3 && phoneDigits.includes(w))
          );
        });
        if (!matches) continue;
      }

      const score = scoreSearchResult(item, queryWords, q, possibleIds);
      (item as any).score = score;

      matchedDocs.set(key, item);
    }

    // Helper to resolve parent ID from a record
    const getParentId = (data: any): string | null => {
      const pId = data?.parentLeadId || data?.parentCompanyId;
      return pId ? String(pId).trim() : null;
    };

    // Determine parent groups to fetch and expand
    const parentIdsToFetch = new Set<string>();
    for (const item of matchedDocs.values()) {
      const pId = getParentId(item.data);
      if (pId) {
        parentIdsToFetch.add(pId);
      }
    }

    // Fetch sibling/grouped leads and companies in parallel
    const groupItemsMap = new Map<string, any[]>();
    const groupDetailsMap = new Map<string, { name: string; id: string }>();

    if (parentIdsToFetch.size > 0) {
      const groupQueries: Promise<any>[] = [];
      for (const parentId of parentIdsToFetch) {
        // Query sibling leads (by parentLeadId and parentCompanyId)
        groupQueries.push(
          db.collection('leads')
            .where('parentLeadId', '==', parentId)
            .get()
        );
        groupQueries.push(
          db.collection('leads')
            .where('parentCompanyId', '==', parentId)
            .get()
        );
        // Query sibling companies (by parentLeadId and parentCompanyId)
        groupQueries.push(
          db.collection('companies')
            .where('parentLeadId', '==', parentId)
            .get()
        );
        groupQueries.push(
          db.collection('companies')
            .where('parentCompanyId', '==', parentId)
            .get()
        );
        // Also fetch the parent document by internalid, internalId, or doc ID
        groupQueries.push(
          db.collection('leads').where('internalid', '==', parentId).limit(1).get()
        );
        groupQueries.push(
          db.collection('companies').where('internalid', '==', parentId).limit(1).get()
        );
        groupQueries.push(
          db.collection('leads').where('internalId', '==', parentId).limit(1).get()
        );
        groupQueries.push(
          db.collection('companies').where('internalId', '==', parentId).limit(1).get()
        );
        groupQueries.push(
          db.collection('leads').doc(parentId).get()
        );
        groupQueries.push(
          db.collection('companies').doc(parentId).get()
        );
      }

      const groupSnaps = await safeResolve(groupQueries);
      let snapIdx = 0;
      for (const parentId of parentIdsToFetch) {
        const siblingLeadsSnap = groupSnaps[snapIdx++];
        const siblingLeadsByCompSnap = groupSnaps[snapIdx++];
        const siblingCompaniesSnap = groupSnaps[snapIdx++];
        const siblingCompaniesByCompSnap = groupSnaps[snapIdx++];
        const parentLeadInternalSnap = groupSnaps[snapIdx++];
        const parentCompanyInternalSnap = groupSnaps[snapIdx++];
        const parentLeadInternalIDSnap = groupSnaps[snapIdx++];
        const parentCompanyInternalIDSnap = groupSnaps[snapIdx++];
        const parentLeadDocSnap = groupSnaps[snapIdx++];
        const parentCompanyDocSnap = groupSnaps[snapIdx++];

        let parentName = 'Unknown Group';

        const getCompanyName = (snap: any) => {
          if (!snap) return null;
          if (snap.docs && snap.docs.length > 0) {
            return snap.docs[0].data()?.companyName || null;
          }
          if (snap.exists) {
            return snap.data()?.companyName || null;
          }
          return null;
        };

        parentName =
          getCompanyName(parentCompanyInternalSnap) ||
          getCompanyName(parentLeadInternalSnap) ||
          getCompanyName(parentCompanyInternalIDSnap) ||
          getCompanyName(parentLeadInternalIDSnap) ||
          getCompanyName(parentCompanyDocSnap) ||
          getCompanyName(parentLeadDocSnap) ||
          parentName;

        const allCompanyDocs = [
          ...(siblingCompaniesSnap?.docs || []),
          ...(siblingCompaniesByCompSnap?.docs || []),
        ];
        const allLeadDocs = [
          ...(siblingLeadsSnap?.docs || []),
          ...(siblingLeadsByCompSnap?.docs || []),
        ];

        if (parentName === 'Unknown Group') {
          // Fallback to check if one of the resolved siblings itself is the parent
          const siblingParent = [...allCompanyDocs, ...allLeadDocs].find(
            d => d.id === parentId || d.data()?.internalid === parentId || d.data()?.internalId === parentId
          );
          if (siblingParent) {
            parentName = siblingParent.data()?.companyName || parentName;
          } else {
            const matchedItem = Array.from(matchedDocs.values()).find(i => getParentId(i.data) === parentId);
            if (matchedItem) {
              parentName = matchedItem.data.companyName;
            }
          }
        }

        groupDetailsMap.set(parentId, { id: parentId, name: parentName });

        const groupItems: any[] = [];
        const seenKeys = new Set<string>();

        // Add companies first (serviced)
        for (const doc of allCompanyDocs) {
          const key = `company-${doc.id}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            groupItems.push({ id: doc.id, type: 'company', data: doc.data() });
          }
        }

        // Add leads
        for (const doc of allLeadDocs) {
          const key = `lead-${doc.id}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            groupItems.push({ id: doc.id, type: 'lead', data: doc.data() });
          }
        }

        // Ensure any directly matched item for this parentId is included in groupItems
        for (const [mKey, mItem] of matchedDocs.entries()) {
          if (getParentId(mItem.data) === parentId && !seenKeys.has(mKey)) {
            seenKeys.add(mKey);
            groupItems.push({ id: mItem.id, type: mItem.type, data: mItem.data });
          }
        }

        groupItemsMap.set(parentId, groupItems);
      }
    }

    // Helper to extract normalized IDs for matching & deduplication
    const getNormalizedIds = (id: any, data: any): string[] => {
      const ids = new Set<string>();
      if (id) ids.add(String(id).toLowerCase().trim());
      const ppId = data?.prospectPlusId || data?.prospectplusId || data?.prospect_plus_id;
      if (ppId) ids.add(String(ppId).toLowerCase().trim());
      const entId = data?.entityId || data?.customerEntityId;
      if (entId) ids.add(String(entId).toLowerCase().trim());
      const intId = data?.internalid || data?.internalId;
      if (intId) ids.add(String(intId).toLowerCase().trim());
      return Array.from(ids).filter(Boolean);
    };

    // Index matchedDocs by all normalized IDs so sibling sites can be accurately flagged as matched
    const matchedByNormalizedId = new Map<string, any>();
    for (const [mKey, mItem] of matchedDocs.entries()) {
      matchedByNormalizedId.set(mKey, mItem);
      for (const normId of getNormalizedIds(mItem.id, mItem.data)) {
        const existing = matchedByNormalizedId.get(normId);
        if (!existing || ((mItem as any).score || 0) > ((existing as any).score || 0)) {
          matchedByNormalizedId.set(normId, mItem);
        }
      }
    }

    // Now organize the final response structure
    const groups: any[] = [];
    const individualItems: any[] = [];

    // Process matched items into groups or individual items
    for (const [key, item] of matchedDocs.entries()) {
      const parentId = getParentId(item.data);
      if (parentId && groupItemsMap.has(parentId)) {
        // Skip duplicate additions of groups
        if (!groups.some(g => g.id === parentId)) {
          let siblingItems = groupItemsMap.get(parentId) || [];
          if (isFranchisee) {
            siblingItems = siblingItems.filter(i => matchesUserFranchisee(i.data));
          }

          if (siblingItems.length > 0) {
            const groupDetails = groupDetailsMap.get(parentId)!;

            // Enrich each sibling with match status, score, and matched call/invoice metadata
            const enrichedSiblings = siblingItems.map(site => {
              const directMatchedItem = matchedDocs.get(`${site.type}-${site.id}`);
              const normIds = getNormalizedIds(site.id, site.data);
              let fallbackMatchedItem: any = null;
              for (const nId of normIds) {
                const candidate = matchedByNormalizedId.get(nId);
                if (candidate && (!fallbackMatchedItem || ((candidate as any).score || 0) > ((fallbackMatchedItem as any).score || 0))) {
                  fallbackMatchedItem = candidate;
                }
              }
              const matchedSource = directMatchedItem || fallbackMatchedItem;
              const isMatched = Boolean(matchedSource);
              const isDirectIdMatch = Boolean(matchedSource && (matchedSource as any).isDirectIdMatch);
              const score = matchedSource ? ((matchedSource as any).score || 80) : 0;

              return {
                id: site.id,
                type: site.type,
                companyName: site.data.companyName,
                prospectPlusId: site.data.prospectPlusId || site.data.prospectplusId || site.data.prospect_plus_id || null,
                entityId: site.data.entityId || site.data.customerEntityId || null,
                status: site.data.status || (site.type === 'company' ? 'Signed' : 'New'),
                customerStatus: site.data.customerStatus || site.data.status || (site.type === 'company' ? 'Signed' : 'New'),
                franchisee: site.data.franchisee || 'Unassigned',
                accountManagerAssigned: site.data.accountManagerAssigned || 'Unassigned',
                address: resolveAddress(site.data),
                lastInvoiceDate: site.data.lastInvoiceDate || null,
                lastInvoiceNumber: site.data.lastInvoiceNumber || site.data._matchedInvoiceNumber || matchedSource?.data?._matchedInvoiceNumber || null,
                matchedInvoiceNumber: site.data._matchedInvoiceNumber || matchedSource?.data?._matchedInvoiceNumber || null,
                matchedInvoiceId: site.data._matchedInvoiceId || matchedSource?.data?._matchedInvoiceId || null,
                matchedCallId: site.data._matchedCallId || matchedSource?.data?._matchedCallId || site.data.callId || site.data.aircallId || null,
                matchedCallDetails: site.data._matchedCallDetails || matchedSource?.data?._matchedCallDetails || null,
                isMatched,
                isDirectIdMatch,
                score,
                _normIds: normIds,
              };
            });

            // Deduplicate leads that have a corresponding company record in the same group
            const groupCompanyNormIds = new Set<string>();
            enrichedSiblings.forEach(s => {
              if (s.type === 'company') {
                s._normIds.forEach((nId: string) => groupCompanyNormIds.add(nId));
              }
            });

            const deduplicatedSites = enrichedSiblings.filter(s => {
              if (s.type !== 'lead') return true;
              return !s._normIds.some((nId: string) => groupCompanyNormIds.has(nId));
            });

            // Sort sites: Matched sites ALWAYS at the top (by direct ID match & score desc), then serviced companies, then alphabetical
            deduplicatedSites.sort((a, b) => {
              if (a.isMatched !== b.isMatched) return a.isMatched ? -1 : 1;
              if (a.isDirectIdMatch !== b.isDirectIdMatch) return a.isDirectIdMatch ? -1 : 1;
              if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
              const aServiced = a.type === 'company' || a.customerStatus === 'Won';
              const bServiced = b.type === 'company' || b.customerStatus === 'Won';
              if (aServiced !== bServiced) return aServiced ? -1 : 1;
              return String(a.companyName || '').localeCompare(String(b.companyName || ''));
            });

            const servicedCount = deduplicatedSites.filter(i => i.type === 'company' || i.status === 'Won' || i.customerStatus === 'Won').length;
            const opportunityCount = deduplicatedSites.length - servicedCount;
            const matchedCount = deduplicatedSites.filter(i => i.isMatched).length;
            const maxGroupScore = deduplicatedSites.reduce((max, s) => Math.max(max, s.score || 0), 0);

            groups.push({
              id: parentId,
              name: groupDetails.name,
              type: 'group',
              score: maxGroupScore,
              meta: {
                total: deduplicatedSites.length,
                serviced: servicedCount,
                toWin: opportunityCount,
                matched: matchedCount,
              },
              sites: deduplicatedSites.map(({ _normIds, ...cleanSite }) => cleanSite),
            });
          }
        }
      } else {
        // Individual item with no group/parent
        if (isFranchisee && !matchesUserFranchisee(item.data)) {
          continue;
        }
        individualItems.push({
          id: item.id,
          type: item.type,
          companyName: item.data.companyName,
          prospectPlusId: item.data.prospectPlusId || item.data.prospectplusId || item.data.prospect_plus_id || null,
          entityId: item.data.entityId || item.data.customerEntityId || null,
          status: item.data.status || (item.type === 'company' ? 'Signed' : 'New'),
          customerStatus: item.data.customerStatus || item.data.status || (item.type === 'company' ? 'Signed' : 'New'),
          franchisee: item.data.franchisee || 'Unassigned',
          accountManagerAssigned: item.data.accountManagerAssigned || 'Unassigned',
          address: resolveAddress(item.data),
          lastInvoiceDate: item.data.lastInvoiceDate || null,
          lastInvoiceNumber: item.data.lastInvoiceNumber || item.data._matchedInvoiceNumber || null,
          matchedInvoiceNumber: item.data._matchedInvoiceNumber || null,
          matchedInvoiceId: item.data._matchedInvoiceId || null,
          matchedCallId: item.data._matchedCallId || item.data.callId || item.data.aircallId || null,
          matchedCallDetails: item.data._matchedCallDetails || null,
          isMatched: true,
          isDirectIdMatch: Boolean((item as any).isDirectIdMatch),
          score: (item as any).score || 0,
        });
      }
    }

    // Sort groups by highest matched site score
    groups.sort((a, b) => (b.score || 0) - (a.score || 0));

    // Sort individual items by relevance score
    individualItems.sort((a, b) => (b.score || 0) - (a.score || 0));

    // Collect all company IDs and Prospect+ IDs for deduplication (prefer companies over leads when Prospect+ IDs match)
    const companyIdsSet = new Set<string>();
    const getDocIds = (doc: any) => {
      const ids = new Set<string>();
      if (doc.id) ids.add(String(doc.id).toLowerCase().trim());
      if (doc.prospectPlusId) ids.add(String(doc.prospectPlusId).toLowerCase().trim());
      if (doc.entityId) ids.add(String(doc.entityId).toLowerCase().trim());
      return ids;
    };

    individualItems.forEach(item => {
      if (item.type === 'company') {
        getDocIds(item).forEach(id => companyIdsSet.add(id));
      }
    });

    for (const [key, item] of matchedDocs.entries()) {
      if (item.type === 'company') {
        const ids = getDocIds({ id: item.id, ...item.data });
        ids.forEach(id => companyIdsSet.add(id));
      }
    }

    const deduplicatedIndividualItems = individualItems.filter(item => {
      if (item.type !== 'lead') return true;
      const leadIds = getDocIds(item);
      for (const id of leadIds) {
        if (companyIdsSet.has(id)) {
          return false; // Omit lead if company with same Prospect+ ID / doc ID exists
        }
      }
      return true;
    });

    // Process matched tickets
    const ticketItems: any[] = [];
    const seenTicketIds = new Set<string>();

    for (const snap of ticketSnaps) {
      const processTicketDoc = (id: string, data: any) => {
        if (!data || seenTicketIds.has(id)) return;
        if (isFranchisee && !matchesUserFranchisee(data)) return;

        const ticketNumberStr = String(data.ticketNumber || id).toLowerCase();
        const companyStr = String(data.customerCompany || data.customerName || '').toLowerCase();
        const companyNormalized = normalizeForSearchMatch(companyStr);
        const enquiryStr = String(typeof data.enquiryType === 'string' ? data.enquiryType : (data.enquiryType?.label || data.enquiryType?.name || '')).toLowerCase();
        const combinedTicket = `${ticketNumberStr} ${companyStr} ${enquiryStr}`;
        const combinedTicketNormalized = normalizeForSearchMatch(combinedTicket);

        if (type === 'ticket') {
          if (!queryWords.every(w => ticketNumberStr.includes(w))) return;
        } else if (type === 'company') {
          if (!queryWords.every(w => companyStr.includes(w) || companyNormalized.includes(w))) return;
        } else if (type === 'all') {
          if (!queryWords.every(w => combinedTicket.includes(w) || combinedTicketNormalized.includes(w))) return;
        } else {
          return;
        }

        seenTicketIds.add(id);
        ticketItems.push({
          id,
          ticketNumber: data.ticketNumber || id,
          enquiryType: data.enquiryType || 'Other',
          status: data.status || 'Open',
          priority: data.priority || 'Standard',
          companyName: data.customerCompany || data.customerName || 'Unknown Company',
          franchisee: data.franchisee || data.franchiseeName || '',
          franchiseeId: data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || '',
          createdAt: data.createdAt ? (data.createdAt.toDate ? data.createdAt.toDate().toISOString() : data.createdAt) : null
        });
      };

      if (snap.exists) {
        processTicketDoc(snap.id, snap.data());
      } else if (snap.docs) {
        for (const doc of snap.docs) {
          processTicketDoc(doc.id, doc.data());
        }
      }
    }

    // Process matched invoices with parent context
    const invoiceItems: any[] = [];
    const seenInvoiceKeys = new Set<string>();
    const invoiceLookupSet = new Set(invoiceLookupIds.map(id => id.toLowerCase()));

    for (const inv of matchedInvoicesRaw.values()) {
      const parentKey = `${inv.parentType}-${inv.parentId}`;
      const parentEntry = matchedDocs.get(parentKey) || rawMatchedDocs.get(parentKey);
      if (!parentEntry) continue;
      const parentData = parentEntry.data || {};
      if (parentData.isDuplicate) continue;
      if (isFranchisee && !matchesUserFranchisee(parentData)) continue;

      const dedupeKey = `${inv.parentId}-${inv.docId}`;
      if (seenInvoiceKeys.has(dedupeKey)) continue;
      seenInvoiceKeys.add(dedupeKey);

      invoiceItems.push({
        id: inv.docId,
        invoiceNumber: inv.invoiceNumber,
        companyId: inv.parentId,
        companyType: inv.parentType,
        companyName: parentData.companyName || (inv.parentType === 'lead' ? 'Unknown Lead' : 'Unknown Company'),
        status: inv.status,
        invoiceDate: inv.invoiceDate,
        totalAmount: inv.totalAmount,
        franchisee: parentData.franchisee || parentData.franchiseeName || 'Unassigned',
        franchiseeId: parentData.franchisee_id || parentData.franchiseeId || parentData.franchiseeInternalId || '',
        url: `/companies/${inv.parentId}/invoices/${encodeURIComponent(inv.docId)}`,
      });
    }

    // Fallback: if an account matched via lastInvoiceNumber on the parent doc without a subcollection hit
    if (type === 'all' || type === 'id' || type === 'invoice') {
      for (const item of matchedDocs.values()) {
        const parentData = item.data || {};
        if (parentData.isDuplicate) continue;
        if (isFranchisee && !matchesUserFranchisee(parentData)) continue;
        const lastInv = parentData.lastInvoiceNumber ? String(parentData.lastInvoiceNumber).trim() : '';
        if (!lastInv) continue;

        const lastInvLower = lastInv.toLowerCase();
        const matchesLastInv =
          invoiceLookupSet.has(lastInvLower) ||
          queryWords.every(w => {
            const cleanW = w.replace(/^inv/i, '');
            return lastInvLower.includes(w) || (cleanW.length >= 2 && lastInvLower.includes(cleanW));
          });
        if (!matchesLastInv) continue;

        const alreadyIncluded = invoiceItems.some(
          existing =>
            existing.companyId === item.id &&
            String(existing.invoiceNumber || '').toLowerCase() === lastInvLower
        );
        if (alreadyIncluded) continue;

        invoiceItems.push({
          id: lastInv,
          invoiceNumber: lastInv,
          companyId: item.id,
          companyType: item.type,
          companyName: parentData.companyName || (item.type === 'lead' ? 'Unknown Lead' : 'Unknown Company'),
          status: null,
          invoiceDate: parentData.lastInvoiceDate || null,
          totalAmount: null,
          franchisee: parentData.franchisee || parentData.franchiseeName || 'Unassigned',
          franchiseeId: parentData.franchisee_id || parentData.franchiseeId || parentData.franchiseeInternalId || '',
          url: `/companies/${item.id}/invoices/${encodeURIComponent(lastInv)}`,
        });
      }
    }

    invoiceItems.sort((a, b) => {
      const aExact =
        invoiceLookupSet.has(String(a.invoiceNumber || '').toLowerCase()) ||
        invoiceLookupSet.has(String(a.id || '').toLowerCase());
      const bExact =
        invoiceLookupSet.has(String(b.invoiceNumber || '').toLowerCase()) ||
        invoiceLookupSet.has(String(b.id || '').toLowerCase());
      if (aExact !== bExact) return aExact ? -1 : 1;
      return String(b.invoiceDate || '').localeCompare(String(a.invoiceDate || ''));
    });

    return NextResponse.json({
      groups,
      individuals: deduplicatedIndividualItems,
      tickets: ticketItems,
      invoices: invoiceItems,
    });
  } catch (error: any) {
    console.error('API account-lookup error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
