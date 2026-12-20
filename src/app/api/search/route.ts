import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { resolveImpersonatedUid } from '@/lib/api-auth';
import { findAllLeadsByPhoneNumberServer } from '@/services/firebase-server';
import { filterInvoicesByOwnershipPeriod } from '@/lib/invoice-visibility';
import { loadFranchiseeOwnershipRecords } from '@/lib/invoice-visibility-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get('q')?.trim() || '';
    const includeDuplicates = searchParams.get('includeDuplicates') === 'true';
    const includeFranchiseesAndOperators = searchParams.get('includeFranchiseesAndOperators') === 'true';

    if (q.length < 2) {
      return NextResponse.json({ results: [] });
    }

    const db = getFirestore(adminApp);

    // Authenticate user & check franchisee restriction
    const authHeader = req.headers.get('Authorization');
    const activeRoleHeader = req.headers.get('X-Active-Role');
    let isFranchisee = false;
    let viewerProfileForVisibility: Record<string, any> | null = null;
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
          viewerProfileForVisibility = {
            uid,
            ...userProfile,
            activeRole: role,
          };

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
        console.error('ID Token verification failed in search API:', err);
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

    // Generate query variations for case-sensitive prefix matching
    const searchStrings = Array.from(
      new Set(
        [
          q,
          q.toLowerCase(),
          q.toUpperCase(),
          q.charAt(0).toUpperCase() + q.slice(1).toLowerCase(), // Capitalized
          q.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' '), // Title Case
        ].filter(Boolean)
      )
    );

    // Prepare arrays to hold parallel query promises
    const leadPromises: Promise<any>[] = [];
    const companyPromises: Promise<any>[] = [];

    // Direct document ID and numeric prospectPlusId lookup
    if (!q.includes('/')) {
      leadPromises.push(
        db.collection('leads').doc(q).get()
          .then(snap => ({ docs: snap.exists ? [snap] : [] }))
          .catch(() => ({ docs: [] }))
      );
      companyPromises.push(
        db.collection('companies').doc(q).get()
          .then(snap => ({ docs: snap.exists ? [snap] : [] }))
          .catch(() => ({ docs: [] }))
      );
      if (/^\d+$/.test(q)) {
        const numId = Number(q);
        leadPromises.push(
          db.collection('leads').where('prospectPlusId', '==', numId).limit(5).get().catch(() => ({ docs: [] }))
        );
        companyPromises.push(
          db.collection('companies').where('prospectPlusId', '==', numId).limit(5).get().catch(() => ({ docs: [] }))
        );
      }
    }
    const contactPromises: Promise<any>[] = [];
    const invoicePromises: Promise<any>[] = [];
    const creditMemoPromises: Promise<any>[] = [];
    const callActivityPromises: { promise: Promise<any>; callId: string; source: 'activity' | 'transcript' | 'unassigned' }[] = [];

    const strippedAircallId = q.replace(/^(aircall|call)[\s\-_:]*/i, '').trim();
    const digitsOnly = q.replace(/\D/g, '');
    const possibleAircallIds = Array.from(new Set([
      strippedAircallId,
      digitsOnly,
      q.trim(),
    ])).filter(id => id.length >= 2 && !id.includes('/'));

    if (possibleAircallIds.length > 0) {
      for (const callId of possibleAircallIds) {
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
        callActivityPromises.push({
          promise: db.collectionGroup('activity').where('callId', '==', callId).limit(10).get(),
          callId,
          source: 'activity'
        });
        callActivityPromises.push({
          promise: db.collectionGroup('activity').where('aircallId', '==', callId).limit(10).get(),
          callId,
          source: 'activity'
        });
        callActivityPromises.push({
          promise: db.collectionGroup('transcripts').where('callId', '==', callId).limit(10).get(),
          callId,
          source: 'transcript'
        });

        if (!isNaN(Number(callId))) {
          const numCallId = Number(callId);
          callActivityPromises.push({
            promise: db.collectionGroup('activity').where('callId', '==', numCallId).limit(10).get(),
            callId,
            source: 'activity'
          });
          callActivityPromises.push({
            promise: db.collectionGroup('transcripts').where('callId', '==', numCallId).limit(10).get(),
            callId,
            source: 'transcript'
          });
        }

        leadPromises.push(db.collection('leads').where('callId', '==', callId).limit(5).get());
        leadPromises.push(db.collection('leads').where('aircallId', '==', callId).limit(5).get());
        leadPromises.push(db.collection('leads').where('lastCallId', '==', callId).limit(5).get());
        leadPromises.push(db.collection('leads').where('recentCallIds', 'array-contains', callId).limit(5).get());
        leadPromises.push(db.collection('leads').where('searchKeywords', 'array-contains', callId).limit(5).get());
        companyPromises.push(db.collection('companies').where('callId', '==', callId).limit(5).get());
        companyPromises.push(db.collection('companies').where('aircallId', '==', callId).limit(5).get());
        companyPromises.push(db.collection('companies').where('lastCallId', '==', callId).limit(5).get());
        companyPromises.push(db.collection('companies').where('recentCallIds', 'array-contains', callId).limit(5).get());
        companyPromises.push(db.collection('companies').where('searchKeywords', 'array-contains', callId).limit(5).get());
      }
    }

    // Query candidates using searchKeywords
    const isEmailDomain = q.trim().startsWith('@');
    const domainQuery = isEmailDomain
      ? q.trim().replace(/^@+/, '').toLowerCase().trim()
      : (q.includes('@') ? q.split('@').pop()?.toLowerCase().trim() || '' : '');

    const queryWords = q.toLowerCase().split(/[\s,./\\_\-+()@&]+/).filter(w => w.length >= 2);
    let arrayQueryWords = Array.from(new Set([
      ...queryWords,
      q.toLowerCase(),
    ])).filter(w => w.length >= 2).slice(0, 10);

    if (isEmailDomain && domainQuery) {
      const domainParts = domainQuery.split('.').filter(Boolean);
      const domainRoot = domainParts[0] || domainQuery;
      arrayQueryWords = Array.from(new Set([
        `@${domainQuery}`,
        domainQuery,
        domainRoot,
        `@${domainRoot}`,
        ...domainParts.filter(p => p.length >= 2),
        ...arrayQueryWords,
      ])).filter(w => w.length >= 2).slice(0, 10);
    }

    if (arrayQueryWords.length > 0) {
      leadPromises.push(
        db.collection('leads')
          .where('searchKeywords', 'array-contains-any', arrayQueryWords)
          .limit(20)
          .get()
      );
      companyPromises.push(
        db.collection('companies')
          .where('searchKeywords', 'array-contains-any', arrayQueryWords)
          .limit(20)
          .get()
      );

      // Per-word array-contains queries so generic words (e.g. "accountants") cannot crowd out distinctive words (e.g. "messnerco")
      for (const word of queryWords.slice(0, 3)) {
        leadPromises.push(
          db.collection('leads')
            .where('searchKeywords', 'array-contains', word)
            .limit(15)
            .get()
        );
        companyPromises.push(
          db.collection('companies')
            .where('searchKeywords', 'array-contains', word)
            .limit(15)
            .get()
        );
      }

      if (isEmailDomain) {
        contactPromises.push(
          db.collectionGroup('contacts')
            .where('searchKeywords', 'array-contains-any', arrayQueryWords)
            .limit(20)
            .get()
        );
      }
    }

    // Lowercase prefix search + first-word prefix fallback for multi-word queries
    const qLower = q.toLowerCase();
    leadPromises.push(
      db.collection('leads')
        .where('companyNameLower', '>=', qLower)
        .where('companyNameLower', '<=', qLower + '\uf8ff')
        .limit(15)
        .get()
        .catch(() => ({ docs: [] }))
    );
    companyPromises.push(
      db.collection('companies')
        .where('companyNameLower', '>=', qLower)
        .where('companyNameLower', '<=', qLower + '\uf8ff')
        .limit(15)
        .get()
        .catch(() => ({ docs: [] }))
    );

    if (queryWords.length > 1 && queryWords[0].length >= 2) {
      const firstWordLower = queryWords[0];
      const firstWordVariants = Array.from(
        new Set([
          firstWordLower,
          firstWordLower.charAt(0).toUpperCase() + firstWordLower.slice(1),
          firstWordLower.toUpperCase(),
        ])
      );
      leadPromises.push(
        db.collection('leads')
          .where('companyNameLower', '>=', firstWordLower)
          .where('companyNameLower', '<=', firstWordLower + '\uf8ff')
          .limit(10)
          .get()
          .catch(() => ({ docs: [] }))
      );
      companyPromises.push(
        db.collection('companies')
          .where('companyNameLower', '>=', firstWordLower)
          .where('companyNameLower', '<=', firstWordLower + '\uf8ff')
          .limit(10)
          .get()
          .catch(() => ({ docs: [] }))
      );
      for (const fw of firstWordVariants) {
        leadPromises.push(
          db.collection('leads')
            .where('companyName', '>=', fw)
            .where('companyName', '<=', fw + '\uf8ff')
            .limit(10)
            .get()
        );
        companyPromises.push(
          db.collection('companies')
            .where('companyName', '>=', fw)
            .where('companyName', '<=', fw + '\uf8ff')
            .limit(10)
            .get()
        );
      }
    }

    // Search invoices by invoice number / document ID and resolve to parent company/lead
    const qUpper = q.toUpperCase();
    const invoiceCandidates = Array.from(
      new Set([q, qUpper, q.replace(/^#/, ''), qUpper.replace(/^#/, '')])
    ).filter(c => c.length >= 2 && !c.includes('/'));

    for (const candidate of invoiceCandidates) {
      for (const field of ['invoiceDocumentID', 'invoiceNum', 'documentId', 'invoiceInternalID', 'tranId', 'tranid']) {
        invoicePromises.push(
          db.collectionGroup('invoices')
            .where(field, '==', candidate)
            .limit(5)
            .get()
            .catch(() => null)
        );
      }
    }
    if (qUpper.length >= 3 && !qUpper.includes('/')) {
      const prefixClean = qUpper.replace(/^#/, '');
      if (prefixClean.length >= 3) {
        invoicePromises.push(
          db.collectionGroup('invoices')
            .where('invoiceDocumentID', '>=', prefixClean)
            .where('invoiceDocumentID', '<=', prefixClean + '\uf8ff')
            .limit(8)
            .get()
            .catch(() => null),
          db.collectionGroup('invoices')
            .where('invoiceNum', '>=', prefixClean)
            .where('invoiceNum', '<=', prefixClean + '\uf8ff')
            .limit(8)
            .get()
            .catch(() => null)
        );
      }
    }

    // Search customer_credit_memos by creditMemoNumber / creditMemoInternalId
    for (const candidate of invoiceCandidates) {
      creditMemoPromises.push(
        db.collection('customer_credit_memos')
          .where('creditMemoNumber', '==', candidate)
          .limit(5)
          .get()
          .catch(() => null),
        db.collection('customer_credit_memos')
          .where('creditMemoInternalId', '==', candidate)
          .limit(5)
          .get()
          .catch(() => null)
      );
    }
    if (qUpper.length >= 3 && !qUpper.includes('/')) {
      const prefixClean = qUpper.replace(/^#/, '');
      if (prefixClean.length >= 3) {
        creditMemoPromises.push(
          db.collection('customer_credit_memos')
            .where('creditMemoNumber', '>=', prefixClean)
            .where('creditMemoNumber', '<=', prefixClean + '\uf8ff')
            .limit(8)
            .get()
            .catch(() => null)
        );
      }
    }

    for (const searchStr of searchStrings) {
      // 1. Search leads by companyName
      leadPromises.push(
        db.collection('leads')
          .where('companyName', '>=', searchStr)
          .where('companyName', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );

      // 2. Search companies by companyName
      companyPromises.push(
        db.collection('companies')
          .where('companyName', '>=', searchStr)
          .where('companyName', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );

      // 3. Search by entityId & customerEntityId
      // Note: entityId is sometimes numeric or string. We query as string prefix.
      leadPromises.push(
        db.collection('leads')
          .where('entityId', '>=', searchStr)
          .where('entityId', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );
      leadPromises.push(
        db.collection('leads')
          .where('customerEntityId', '>=', searchStr)
          .where('customerEntityId', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );
      companyPromises.push(
        db.collection('companies')
          .where('entityId', '>=', searchStr)
          .where('entityId', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );
      companyPromises.push(
        db.collection('companies')
          .where('customerEntityId', '>=', searchStr)
          .where('customerEntityId', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );

      // Search by prospectPlusId
      leadPromises.push(
        db.collection('leads')
          .where('prospectPlusId', '>=', searchStr)
          .where('prospectPlusId', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );
      companyPromises.push(
        db.collection('companies')
          .where('prospectPlusId', '>=', searchStr)
          .where('prospectPlusId', '<=', searchStr + '\uf8ff')
          .limit(10)
          .get()
      );

      // 4. Search contacts by email prefix
      contactPromises.push(
        db.collectionGroup('contacts')
          .where('email', '>=', searchStr.toLowerCase())
          .where('email', '<=', searchStr.toLowerCase() + '\uf8ff')
          .limit(10)
          .get()
      );
    }

    // Resolve all queries in parallel
    const [leadSnapshots, companySnapshots, contactSnapshots, invoiceSnapshots, creditMemoSnapshots, callSnapshots, franchiseeSnap, operatorSnap] = await Promise.all([
      Promise.all(leadPromises),
      Promise.all(companyPromises),
      Promise.all(contactPromises),
      Promise.all(invoicePromises),
      Promise.all(creditMemoPromises),
      Promise.all(
        callActivityPromises.map(item =>
          item.promise
            .then(res => ({ res, callId: item.callId, source: item.source }))
            .catch(err => {
              console.warn('Call query failed in search API:', err.message || err);
              return null;
            })
        )
      ),
      includeFranchiseesAndOperators
        ? db.collection('franchisees').get().catch(() => null)
        : Promise.resolve(null),
      includeFranchiseesAndOperators
        ? db.collection('operators').get().catch(() => null)
        : Promise.resolve(null),
    ]);

    const resultsMap = new Map<string, any>();

    const resolveSearchStatus = (docData: any, type: 'lead' | 'company'): string => {
      const raw = String(docData?.customerStatus || docData?.status || '').trim();
      if (raw) {
        if (raw === 'Won') return 'Signed';
        return raw;
      }
      return type === 'company' ? 'Signed' : 'New';
    };

    // Process leads
    for (const snap of leadSnapshots) {
      for (const doc of snap.docs) {
        if (!includeDuplicates && doc.data().isDuplicate) continue;
        const data = doc.data();
        if (isFranchisee && !matchesUserFranchisee(data)) continue;
        const entityId = data.customerEntityId || data.entityId || '';
        const prospectPlusId = data.prospectPlusId ? ` • ${data.prospectPlusId}` : '';
        const actualStatus = resolveSearchStatus(data, 'lead');
        resultsMap.set(`lead-${doc.id}`, {
          type: 'lead',
          id: doc.id,
          title: data.companyName || 'Unknown Lead',
          description: `Lead • ${actualStatus}${entityId ? ` (${entityId})` : ''}${prospectPlusId}`,
          entityId,
        });
      }
    }

    // Process companies
    for (const snap of companySnapshots) {
      for (const doc of snap.docs) {
        const data = doc.data();
        if (isFranchisee && !matchesUserFranchisee(data)) continue;
        const entityId = data.customerEntityId || data.entityId || '';
        const prospectPlusId = data.prospectPlusId ? ` • ${data.prospectPlusId}` : '';
        const actualStatus = resolveSearchStatus(data, 'company');
        resultsMap.set(`company-${doc.id}`, {
          type: 'company',
          id: doc.id,
          title: data.companyName || 'Unknown Company',
          description: `Company • ${actualStatus}${entityId ? ` (${entityId})` : ''}${prospectPlusId}`,
          entityId,
        });
      }
    }

    // Process franchisees & operators when requested
    if (includeFranchiseesAndOperators) {
      const qLower = q.toLowerCase().trim();
      const matchesQueryText = (fields: Array<unknown>) => {
        const combined = fields
          .map((v) => String(v || '').trim().toLowerCase())
          .filter(Boolean)
          .join(' ');
        if (!combined) return false;
        if (combined.includes(qLower)) return true;
        return queryWords.length > 0 && queryWords.every((w) => combined.includes(w));
      };

      if (franchiseeSnap && !franchiseeSnap.empty) {
        franchiseeSnap.docs.forEach((doc) => {
          const data = doc.data() || {};
          const internalId = String(data.internalId || doc.id).trim();
          const name = String(data.name || data.franchiseeName || '').trim();
          const mainContact = String(data.mainContact || '').trim();
          const email = String(data.email || '').trim();
          const mobile = String(data.mobile || '').trim();
          const state = String(data.state || '').trim();

          if (isFranchisee) {
            const matchesOwnFranchisee =
              userFranchiseeIds.has(doc.id.toLowerCase()) ||
              userFranchiseeIds.has(internalId.toLowerCase()) ||
              (name && userFranchiseeNames.has(name.toLowerCase()));
            if (!matchesOwnFranchisee) return;
          }

          if (!matchesQueryText([doc.id, internalId, data.prospectPlusId, name, mainContact, email, mobile, state])) {
            return;
          }

          const contactPart = mainContact ? ` • Contact: ${mainContact}` : '';
          const statePart = state ? ` • ${state}` : '';
          resultsMap.set(`franchisee-${doc.id}`, {
            type: 'franchisee',
            id: doc.id,
            title: name || mainContact || `Franchisee ${internalId}`,
            description: `Franchisee • ID: ${internalId}${statePart}${contactPart}`,
            entityId: internalId,
          });
        });
      }

      if (operatorSnap && !operatorSnap.empty) {
        operatorSnap.docs.forEach((doc) => {
          const data = doc.data() || {};
          const internalId = String(data.internalId || doc.id).trim();
          const mainFranchiseeId = String(data.mainFranchiseeId || '').trim();
          const linkedFranchiseeIds = Array.isArray(data.linkedFranchiseeIds)
            ? data.linkedFranchiseeIds.map((id: unknown) => String(id).trim())
            : [];

          if (isFranchisee) {
            const matchesOwnOperator =
              (mainFranchiseeId && userFranchiseeIds.has(mainFranchiseeId.toLowerCase())) ||
              linkedFranchiseeIds.some((id) => userFranchiseeIds.has(id.toLowerCase()));
            if (!matchesOwnOperator) return;
          }

          const fullName =
            String(data.operatorName || '').trim() ||
            [data.givenNames, data.surname].filter(Boolean).join(' ').trim() ||
            [data.firstName, data.lastName].filter(Boolean).join(' ').trim() ||
            'Unknown Operator';
          const contactPhone = String(data.contactPhone || data.phone || data.mobile || data.phoneNumber || '').trim();
          const contactEmail = String(data.contactEmail || data.email || '').trim();
          const franchiseeName = String(data.franchiseeName || '').trim();
          const status = String(data.operatorStatus || 'Active').trim();

          if (
            !matchesQueryText([
              doc.id,
              internalId,
              fullName,
              contactPhone,
              contactEmail,
              franchiseeName,
              mainFranchiseeId,
            ])
          ) {
            return;
          }

          const franPart = franchiseeName
            ? ` • ${franchiseeName}`
            : mainFranchiseeId
              ? ` • Franchisee #${mainFranchiseeId}`
              : '';
          resultsMap.set(`operator-${doc.id}`, {
            type: 'operator',
            id: doc.id,
            title: fullName,
            description: `Operator • ${status}${franPart} • ID: ${internalId}`,
            entityId: internalId,
          });
        });
      }
    }

    // Process AirCall call activities, transcripts, and unassigned calls
    const callParentFetchPromises: Promise<any>[] = [];
    const callMatches: { parentPath: string; parentId: string; type: 'lead' | 'company'; callId: string; notes?: string }[] = [];

    for (const item of (callSnapshots || []).filter(Boolean) as any[]) {
      const snap = item.res;
      if (!snap) continue;

      if (item.source === 'unassigned') {
        const docs = snap.docs || (snap.exists ? [snap] : []);
        for (const uDoc of docs) {
          const uData = uDoc.data() || {};
          const callId = String(uData.callId || uDoc.id || item.callId);
          if (Array.isArray(uData.matches)) {
            for (const m of uData.matches) {
              if (m.id && m.type) {
                const colName = m.type.startsWith('lead') ? 'leads' : 'companies';
                const colType = m.type.startsWith('lead') ? 'lead' : 'company';
                const key = `${colType}-${m.id}`;
                if (resultsMap.has(key)) {
                  const existing = resultsMap.get(key);
                  if (!existing.description.includes(`Call #${callId}`)) {
                    existing.description += ` • Call #${callId}`;
                  }
                  continue;
                }
                callMatches.push({ parentPath: `${colName}/${m.id}`, parentId: m.id, type: colType, callId, notes: uData.notes });
                callParentFetchPromises.push(db.collection(colName).doc(m.id).get());
              }
            }
          }
          if (uData.phoneNumber) {
            try {
              const phoneMatches = await findAllLeadsByPhoneNumberServer(uData.phoneNumber);
              for (const pm of phoneMatches) {
                const colName = pm.type;
                const colType = pm.type.startsWith('lead') ? 'lead' : 'company';
                const key = `${colType}-${pm.id}`;
                if (resultsMap.has(key)) {
                  const existing = resultsMap.get(key);
                  if (!existing.description.includes(`Call #${callId}`)) {
                    existing.description += ` • Call #${callId}`;
                  }
                  continue;
                }
                callMatches.push({ parentPath: `${colName}/${pm.id}`, parentId: pm.id, type: colType, callId, notes: uData.notes });
                callParentFetchPromises.push(db.collection(colName).doc(pm.id).get());
              }
            } catch (pErr) {
              console.warn('Error matching phone in unassigned call search:', pErr);
            }
          }
        }
      } else {
        const docs = snap.docs || (snap.exists ? [snap] : []);
        for (const doc of docs) {
          const actData = doc.data() || {};
          const parentRef = doc.ref.parent.parent;
          if (parentRef) {
            const parentId = parentRef.id;
            const parentPath = parentRef.path;
            const type = parentPath.startsWith('leads') ? 'lead' : 'company';
            const callId = String(actData.callId || item.callId);
            const key = `${type}-${parentId}`;
            if (resultsMap.has(key)) {
              const existing = resultsMap.get(key);
              if (!existing.description.includes(`Call #${callId}`)) {
                existing.description += ` • Call #${callId}`;
              }
              continue;
            }
            callMatches.push({ parentPath, parentId, type, callId, notes: actData.notes });
            callParentFetchPromises.push(parentRef.get());
          }
        }
      }
    }

    /* Live AirCall API fallback disabled — AirCall licenses have been suspended
    if (callMatches.length === 0 && possibleAircallIds.length > 0) {
      const { getTelephonySettingsServer } = await import('@/services/telephony-server');
      const teleSettings = await getTelephonySettingsServer();
      const apiId = (process.env.AIRCALL_API_ID || process.env.NEXT_PUBLIC_AIRCALL_API_ID || '').trim().replace(/^["']|["']$/g, '');
      const apiToken = (process.env.AIRCALL_API_TOKEN || process.env.NEXT_PUBLIC_AIRCALL_API_TOKEN || '').trim().replace(/^["']|["']$/g, '');
      if (teleSettings.aircall?.enabled !== false && apiId && apiToken) {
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
                if (phone) {
                  const phoneMatches = await findAllLeadsByPhoneNumberServer(phone);
                  for (const pm of phoneMatches) {
                    const colName = pm.type;
                    const colType = pm.type.startsWith('lead') ? 'lead' : 'company';
                    const key = `${colType}-${pm.id}`;
                    if (resultsMap.has(key)) {
                      const existing = resultsMap.get(key);
                      if (!existing.description.includes(`AirCall #${cId}`)) {
                        existing.description += ` • AirCall #${cId}`;
                      }
                      continue;
                    }
                    callMatches.push({ parentPath: `${colName}/${pm.id}`, parentId: pm.id, type: colType, callId: cId, notes: callObj.note });
                    callParentFetchPromises.push(db.collection(colName).doc(pm.id).get());
                  }
                }
              }
            } catch (aErr) {
              console.warn('[AirCall API fallback in /api/search] Error:', aErr);
            }
          }
        }
      }
    }
    */

    if (callParentFetchPromises.length > 0) {
      const callParentSnaps = await Promise.all(callParentFetchPromises);
      callParentSnaps.forEach((snap, idx) => {
        if (snap && snap.exists) {
          const match = callMatches[idx];
          const data = snap.data();
          if (isFranchisee && !matchesUserFranchisee(data)) return;
          const entityId = data.customerEntityId || data.entityId || '';
          const prospectPlusId = data.prospectPlusId ? ` • ${data.prospectPlusId}` : '';
          const key = `${match.type}-${match.parentId}`;
          const actualStatus = resolveSearchStatus(data, match.type);
          resultsMap.set(key, {
            type: match.type,
            id: match.parentId,
            title: data.companyName || (match.type === 'lead' ? 'Unknown Lead' : 'Unknown Company'),
            description: `${match.type === 'lead' ? 'Lead' : 'Company'} • ${actualStatus}${entityId ? ` (${entityId})` : ''}${prospectPlusId} • Call #${match.callId}`,
            entityId,
          });
        }
      });
    }

    // Process contact matches
    const parentFetchPromises: Promise<any>[] = [];
    const contactMatches: { parentPath: string; parentId: string; type: 'lead' | 'company'; email: string; name: string }[] = [];

    for (const snap of contactSnapshots) {
      for (const doc of snap.docs) {
        const contactData = doc.data();
        const parentRef = doc.ref.parent.parent;
        if (parentRef) {
          const parentId = parentRef.id;
          const parentPath = parentRef.path; // e.g. "leads/123" or "companies/456"
          const type = parentPath.startsWith('leads') ? 'lead' : 'company';
          
          const key = `${type}-${parentId}`;
          // If we already have this parent in results, maybe append description but don't fetch
          if (resultsMap.has(key)) {
            const existing = resultsMap.get(key);
            if (!existing.description.includes(contactData.email)) {
              existing.description += ` • Contact: ${contactData.email}`;
            }
            continue;
          }

          contactMatches.push({
            parentPath,
            parentId,
            type,
            email: contactData.email || '',
            name: contactData.name || '',
          });
          parentFetchPromises.push(parentRef.get());
        }
      }
    }

    // Fetch parent documents for matched contacts
    if (parentFetchPromises.length > 0) {
      const parentSnaps = await Promise.all(parentFetchPromises);
      parentSnaps.forEach((snap, idx) => {
        if (snap.exists) {
          const match = contactMatches[idx];
          const data = snap.data();
          if (isFranchisee && !matchesUserFranchisee(data)) return;
          const entityId = data.customerEntityId || data.entityId || '';
          const key = `${match.type}-${match.parentId}`;
          const actualStatus = resolveSearchStatus(data, match.type);

          resultsMap.set(key, {
            type: match.type,
            id: match.parentId,
            title: data.companyName || (match.type === 'lead' ? 'Unknown Lead' : 'Unknown Company'),
            description: `${match.type === 'lead' ? 'Lead' : 'Company'} • ${actualStatus}${entityId ? ` (${entityId})` : ''} • Contact: ${match.name} (${match.email})`,
            entityId,
          });
        }
      });
    }

    // Process invoice matches -> resolve to parent company/lead
    const invoiceParentQueue: Array<{
      ref: FirebaseFirestore.DocumentReference;
      type: 'lead' | 'company';
      parentId: string;
      invoiceNo: string;
    }> = [];
    const seenInvoiceParentKeys = new Set<string>();

    const franOwnershipForSearch =
      isFranchisee && viewerProfileForVisibility
        ? await loadFranchiseeOwnershipRecords(db)
        : [];

    for (const snap of invoiceSnapshots) {
      if (!snap || snap.empty) continue;
      for (const invDoc of snap.docs) {
        const parentRef = invDoc.ref.parent.parent;
        if (!parentRef) continue;
        const parentType: 'lead' | 'company' = parentRef.parent.id === 'leads' ? 'lead' : 'company';
        const parentId = parentRef.id;
        const invData = invDoc.data() || {};
        if (
          isFranchisee &&
          viewerProfileForVisibility &&
          filterInvoicesByOwnershipPeriod(
            [{ id: invDoc.id, ...invData }],
            viewerProfileForVisibility,
            franOwnershipForSearch
          ).length === 0
        ) {
          continue;
        }
        const invNo = String(
          invData.invoiceDocumentID ||
          invData.invoiceNum ||
          invData.documentId ||
          invData.tranId ||
          invData.tranid ||
          invData.invoiceInternalID ||
          invDoc.id
        );
        const dedupeKey = `${parentType}-${parentId}-${invNo}`;
        if (seenInvoiceParentKeys.has(dedupeKey)) continue;
        seenInvoiceParentKeys.add(dedupeKey);

        const existingKey = `${parentType}-${parentId}`;
        if (resultsMap.has(existingKey)) {
          const existing = resultsMap.get(existingKey);
          if (!existing.matchedInvoiceNumber) {
            existing.matchedInvoiceNumber = invNo;
          }
          if (!existing.description.includes(`Invoice: ${invNo}`)) {
            existing.description += ` • Matched Invoice: ${invNo}`;
          }
        } else {
          invoiceParentQueue.push({ ref: parentRef, type: parentType, parentId, invoiceNo: invNo });
        }
      }
    }

    if (invoiceParentQueue.length > 0) {
      const parentSnaps = await Promise.all(
        invoiceParentQueue.map(item => item.ref.get().catch(() => null))
      );
      parentSnaps.forEach((snap, idx) => {
        if (!snap || !snap.exists) return;
        const match = invoiceParentQueue[idx];
        const data = snap.data() || {};
        if (!includeDuplicates && data.isDuplicate) return;
        if (isFranchisee && !matchesUserFranchisee(data)) return;
        const entityId = data.customerEntityId || data.entityId || '';
        const prospectPlusId = data.prospectPlusId ? ` • ${data.prospectPlusId}` : '';
        const actualStatus = resolveSearchStatus(data, match.type);
        const key = `${match.type}-${match.parentId}`;
        if (resultsMap.has(key)) {
          const existing = resultsMap.get(key);
          if (!existing.matchedInvoiceNumber) {
            existing.matchedInvoiceNumber = match.invoiceNo;
          }
          if (!existing.description.includes(`Invoice: ${match.invoiceNo}`)) {
            existing.description += ` • Matched Invoice: ${match.invoiceNo}`;
          }
          return;
        }
        resultsMap.set(key, {
          type: match.type,
          id: match.parentId,
          title: data.companyName || (match.type === 'lead' ? 'Unknown Lead' : 'Unknown Company'),
          description: `${match.type === 'lead' ? 'Lead' : 'Company'} • ${actualStatus}${entityId ? ` (${entityId})` : ''}${prospectPlusId} • Matched Invoice: ${match.invoiceNo}`,
          entityId,
          matchedInvoiceNumber: match.invoiceNo,
        });
      });
    }

    // Resolve matched credit memos to their parent company
    const cmParentQueue: Array<{
      companyId: string;
      cmNumber: string;
      invNumber: string;
    }> = [];
    const seenCmKeys = new Set<string>();

    for (const snap of creditMemoSnapshots) {
      if (!snap || snap.empty) continue;
      for (const cmDoc of snap.docs) {
        const cmData = cmDoc.data() || {};
        if (
          isFranchisee &&
          viewerProfileForVisibility &&
          filterInvoicesByOwnershipPeriod(
            [{ id: cmDoc.id, ...cmData }],
            viewerProfileForVisibility,
            franOwnershipForSearch
          ).length === 0
        ) {
          continue;
        }
        const companyId = String(cmData.linkedCompanyId || '').trim();
        if (!companyId) continue;
        const cmNumber = String(cmData.creditMemoNumber || cmData.creditMemoInternalId || cmDoc.id).trim();
        const invNumber = String(cmData.invoiceDocumentNumber || cmData.linkedInvoiceId || '').trim();
        const dedupeKey = `${companyId}-${cmNumber}`;
        if (seenCmKeys.has(dedupeKey)) continue;
        seenCmKeys.add(dedupeKey);

        const existingKey = `company-${companyId}`;
        if (resultsMap.has(existingKey)) {
          const existing = resultsMap.get(existingKey);
          if (!existing.matchedCreditMemoNumber) {
            existing.matchedCreditMemoNumber = cmNumber;
          }
          if (!existing.description.includes(`Credit Memo: ${cmNumber}`)) {
            existing.description += ` • Matched Credit Memo: ${cmNumber}`;
          }
        } else {
          cmParentQueue.push({ companyId, cmNumber, invNumber });
        }
      }
    }

    if (cmParentQueue.length > 0) {
      const compSnaps = await Promise.all(
        cmParentQueue.map(item => db.collection('companies').doc(item.companyId).get().catch(() => null))
      );
      compSnaps.forEach((snap, idx) => {
        if (!snap || !snap.exists) return;
        const match = cmParentQueue[idx];
        const data = snap.data() || {};
        if (!includeDuplicates && data.isDuplicate) return;
        if (isFranchisee && !matchesUserFranchisee(data)) return;
        const entityId = data.customerEntityId || data.entityId || '';
        const prospectPlusId = data.prospectPlusId ? ` • ${data.prospectPlusId}` : '';
        const actualStatus = resolveSearchStatus(data, 'company');
        const key = `company-${match.companyId}`;
        if (resultsMap.has(key)) {
          const existing = resultsMap.get(key);
          if (!existing.matchedCreditMemoNumber) {
            existing.matchedCreditMemoNumber = match.cmNumber;
          }
          if (!existing.description.includes(`Credit Memo: ${match.cmNumber}`)) {
            existing.description += ` • Matched Credit Memo: ${match.cmNumber}`;
          }
          return;
        }
        resultsMap.set(key, {
          type: 'company',
          id: match.companyId,
          title: data.companyName || 'Unknown Company',
          description: `Company • ${actualStatus}${entityId ? ` (${entityId})` : ''}${prospectPlusId} • Matched Credit Memo: ${match.cmNumber}${match.invNumber ? ` (Inv ${match.invNumber})` : ''}`,
          entityId,
          matchedCreditMemoNumber: match.cmNumber,
        });
      });
    }

    // Score and rank results so exact/full matches and matched invoices surface above generic single-word overlaps
    const qNorm = q.toLowerCase().trim();
    const invoiceCandidateSet = new Set(invoiceCandidates.map(c => c.toLowerCase()));

    const scoreResult = (item: any): number => {
      const titleLower = String(item.title || '').toLowerCase().trim();
      const entityLower = String(item.entityId || '').toLowerCase().trim();
      const descLower = String(item.description || '').toLowerCase();
      const invLower = String(item.matchedInvoiceNumber || '').toLowerCase().trim();
      const cmLower = String(item.matchedCreditMemoNumber || '').toLowerCase().trim();

      let score = 0;

      if (titleLower === qNorm || (entityLower && entityLower === qNorm)) {
        score += 1000;
      } else if (
        (invLower && invoiceCandidateSet.has(invLower)) ||
        (cmLower && invoiceCandidateSet.has(cmLower))
      ) {
        score += 950;
      } else if (titleLower.startsWith(qNorm)) {
        score += 800;
      } else if (titleLower.includes(qNorm)) {
        score += 700;
      } else if (invLower && invLower.startsWith(qNorm.replace(/^#/, ''))) {
        score += 650;
      }

      if (queryWords.length > 0) {
        const matchedWords = queryWords.filter(
          w => titleLower.includes(w) || descLower.includes(w)
        );
        const matchedTitleWords = queryWords.filter(w => titleLower.includes(w));
        score += Math.round((matchedTitleWords.length / queryWords.length) * 500);
        score += Math.round((matchedWords.length / queryWords.length) * 100);
        if (matchedTitleWords.length === queryWords.length) {
          score += 200;
        }
      }

      // Slight tie-breaker favoring active companies over leads
      if (item.type === 'company') {
        score += 25;
      }

      return score;
    };

    const results = Array.from(resultsMap.values())
      .map(item => ({ item, score: scoreResult(item) }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return String(a.item.title || '').localeCompare(String(b.item.title || ''));
      })
      .slice(0, 20)
      .map(entry => entry.item);

    return NextResponse.json({ results });
  } catch (error: any) {
    console.error('API global search error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
