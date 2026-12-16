/**
 * Search Utilities for Prospect+ Universal Lookup
 */

import { matchesPhoneSearch, normalizeAustralianPhone } from '@/lib/phone-utils';

// Normalize text for token matching by splitting on delimiters and stripping punctuation (e.g. apostrophes)
export function normalizeForSearchMatch(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .split(/[\s,./\\_\-+()@&]+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean)
    .join(' ');
}

// Generate normalized search keywords array for a Firestore document (lead / company / ticket)
export function generateSearchKeywords(data: any): string[] {
  if (!data) return [];

  const keywords = new Set<string>();

  const addText = (val: any) => {
    if (!val) return;
    const str = String(val).toLowerCase().trim();
    if (!str || str === '- none -' || str === 'undefined' || str === 'null') return;

    // Add full string if reasonable length
    if (str.length >= 2 && str.length <= 80) {
      keywords.add(str);
    }

    // Split words
    const words = str.split(/[\s,./\\_\-+()@&]+/).filter(Boolean);
    const cleanWords: string[] = [];
    for (const w of words) {
      const cleanWord = w.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (cleanWord.length >= 2) {
        keywords.add(cleanWord);
        cleanWords.push(cleanWord);
      }
      // Also index apostrophe-split parts (e.g. "vincent's" / "vincent’s" -> "vincent", "o'connor" -> "connor")
      if (/['’\u2018\u2019]/.test(w)) {
        const subParts = w.split(/['’\u2018\u2019]+/).filter(Boolean);
        for (const sub of subParts) {
          const cleanSub = sub.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (cleanSub.length >= 2) {
            keywords.add(cleanSub);
          }
        }
      }
    }

    // Add 2-word bigrams for multi-word phrases (e.g. "subway yarrabilba")
    for (let i = 0; i < cleanWords.length - 1; i++) {
      keywords.add(`${cleanWords[i]} ${cleanWords[i + 1]}`);
    }
  };

  // 1. Company Name & Trading Name Patterns
  if (data.companyName) {
    const raw = String(data.companyName).trim();
    addText(raw);

    // Extract Australian trading name patterns: "t/as ...", "t/a ...", "trading as ..."
    const tasMatch = raw.match(/(?:t\/as|t\/a|trading\s+as)\s+(.+)$/i);
    if (tasMatch && tasMatch[1]) {
      addText(tasMatch[1].trim());
    }

    // Extract parentheses e.g. "(Subway - Marsden)"
    const parenMatch = raw.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1]) {
      addText(parenMatch[1].trim());
    }

    // Extract dash separated branches e.g. "Company - Branch"
    const dashParts = raw.split(/\s+-\s+/);
    if (dashParts.length > 1) {
      dashParts.forEach(p => addText(p.trim()));
    }
  }

  addText(data.tradingName);
  addText(data.businessName);
  addText(data.legalName);
  addText(data.prospectPlusId);
  addText(data.internalid);
  addText(data.internalId);
  addText(data.entityId);
  addText(data.customerEntityId);
  addText(data.abn);
  addText(data.acn);
  addText(data.lastInvoiceNumber);
  addText(data.callId);
  addText(data.aircallId);
  addText(data.aircallCallId);
  addText(data.lastCallId);
  addText(data.aircallUserId);

  // 2. Email & Domain & Phone & Contacts
  const addEmail = (emailVal: any) => {
    if (!emailVal) return;
    const str = String(emailVal).toLowerCase().trim();
    if (!str || str === '- none -' || str === 'undefined' || str === 'null') return;
    addText(str);
    const atIdx = str.lastIndexOf('@');
    if (atIdx !== -1 && atIdx < str.length - 1) {
      const domain = str.substring(atIdx + 1).trim();
      if (domain.length >= 2) {
        keywords.add(`@${domain}`);
        keywords.add(domain);
        const domainParts = domain.split('.').filter(Boolean);
        domainParts.forEach(part => {
          if (part.length >= 2) keywords.add(part);
        });
        if (domainParts.length > 2) {
          keywords.add(domainParts.slice(1).join('.'));
          keywords.add(`@${domainParts.slice(1).join('.')}`);
        }
      }
    }
  };

  if (data.customerServiceEmail) addEmail(data.customerServiceEmail);
  if (data.email) addEmail(data.email);
  if (data.contactEmail) addEmail(data.contactEmail);
  if (data.billingEmail) addEmail(data.billingEmail);
  if (data.accountsEmail) addEmail(data.accountsEmail);
  const addPhone = (phoneVal: any) => {
    if (!phoneVal) return;
    const rawPhone = String(phoneVal);
    addText(rawPhone);
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length >= 3) {
      keywords.add(digits);
      if (digits.startsWith('61') && digits.length > 2) {
        keywords.add(`0${digits.substring(2)}`);
      } else if (digits.startsWith('0') && digits.length > 1) {
        keywords.add(`61${digits.substring(1)}`);
      }
      const norm = normalizeAustralianPhone(rawPhone);
      if (norm && norm.length >= 3) {
        keywords.add(norm);
        if (norm.startsWith('0') && norm.length === 10) {
          keywords.add(`61${norm.substring(1)}`);
          keywords.add(norm.substring(1));
        }
      }
    }
  };

  if (Array.isArray(data.contacts)) {
    data.contacts.forEach((c: any) => {
      if (c && c.email) addEmail(c.email);
      if (c && c.name) addText(c.name);
      if (c && c.phone) addPhone(c.phone);
    });
  }

  if (data.contactPerson) addText(data.contactPerson);
  if (data.contactName) addText(data.contactName);
  if (data.primaryContact) addText(data.primaryContact);

  if (data.customerPhone) addPhone(data.customerPhone);
  if (data.phone) addPhone(data.phone);
  if (data.accountsPhone) addPhone(data.accountsPhone);

  // 3. Address components
  if (data.address) {
    addText(data.address.address1);
    addText(data.address.street);
    addText(data.address.city);
    addText(data.address.state);
    addText(data.address.zip);
  }
  addText(data.street);
  addText(data.city);
  addText(data.suburb);
  addText(data.state);
  addText(data.zip);
  addText(data.postcode);

  // 4. Franchisee & Team
  addText(data.franchisee);
  addText(data.franchiseeName);
  addText(data.accountManagerAssigned);
  addText(data.salesRepAssigned);

  return Array.from(keywords).slice(0, 150);
}

// Levenshtein distance for fuzzy matching
export function levenshteinDistance(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix: number[][] = [];

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }

  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

// Compute relevance score for a search result document
export function scoreSearchResult(item: { id: string; type: string; data: any }, queryWords: string[], queryRaw: string, possibleIds: string[]): number {
  const data = item.data || {};
  let score = 0;

  const rawLower = queryRaw.toLowerCase().trim();
  const rawNormalized = normalizeForSearchMatch(rawLower);
  const companyNameLower = String(data.companyName || '').toLowerCase().trim();
  const companyNameNormalized = normalizeForSearchMatch(companyNameLower);
  const prospectPlusIdLower = String(data.prospectPlusId || '').toLowerCase().trim();
  const internalidLower = String(data.internalid || data.internalId || '').toLowerCase().trim();
  const entityIdLower = String(data.entityId || data.customerEntityId || '').toLowerCase().trim();
  const matchedCallIdLower = String(data._matchedCallId || data.callId || data.aircallId || data.aircallCallId || '').toLowerCase().trim();

  // 1. Direct ID / URL / AirCall ID match: Highest score (100)
  const isDirectId = possibleIds.some(id => {
    const cleanId = id.toLowerCase().trim();
    const strippedAircallId = cleanId.replace(/^(aircall|call)[\s\-_:]*/i, '');
    return (
      item.id.toLowerCase() === cleanId ||
      prospectPlusIdLower === cleanId ||
      internalidLower === cleanId ||
      entityIdLower === cleanId ||
      (matchedCallIdLower && (
        matchedCallIdLower === cleanId ||
        matchedCallIdLower === strippedAircallId ||
        cleanId.includes(matchedCallIdLower)
      ))
    );
  });

  if (isDirectId) {
    return 100;
  }

  // 2. Exact Company Name match: 95
  if (companyNameLower === rawLower || (rawNormalized && companyNameNormalized === rawNormalized)) {
    return 95;
  }

  // 3. Company Name starts with full query: 90
  if (companyNameLower.startsWith(rawLower) || (rawNormalized && companyNameNormalized.startsWith(rawNormalized))) {
    score = Math.max(score, 90);
  }

  // 4. Company Name contains full query: 80
  if (companyNameLower.includes(rawLower) || (rawNormalized && companyNameNormalized.includes(rawNormalized))) {
    score = Math.max(score, 80);
  }

  // 5. Every query word matches company name: 75
  const allWordsInCompany =
    queryWords.length > 0 &&
    queryWords.every(w => companyNameLower.includes(w) || companyNameNormalized.includes(w));
  if (allWordsInCompany) {
    score = Math.max(score, 75);
  }

  // 6. Fuzzy match on company name words (typo tolerance)
  if (queryWords.length > 0) {
    const compWords = companyNameLower.split(/\s+/).filter(Boolean);
    let fuzzyMatches = 0;

    for (const qWord of queryWords) {
      if (qWord.length < 3) continue;
      const matched = compWords.some(cWord => {
        if (cWord.includes(qWord)) return true;
        if (Math.abs(cWord.length - qWord.length) <= 2) {
          const dist = levenshteinDistance(qWord, cWord);
          return dist <= 1 || (qWord.length >= 6 && dist <= 2);
        }
        return false;
      });
      if (matched) fuzzyMatches++;
    }

    if (fuzzyMatches === queryWords.length) {
      score = Math.max(score, 65);
    } else if (fuzzyMatches > 0) {
      score = Math.max(score, 40 + Math.floor((fuzzyMatches / queryWords.length) * 20));
    }
  }

  // 7. Email domain match boost (when query starts with '@' or is an email/domain)
  if (rawLower.startsWith('@') || rawLower.includes('@')) {
    const domainQuery = rawLower.startsWith('@') ? rawLower.substring(1).trim() : rawLower;
    const emailsToCheck: string[] = [
      data.customerServiceEmail,
      data.email,
      data.contactEmail,
      data.billingEmail,
      data.accountsEmail,
      data._matchedContactEmail,
    ].filter(Boolean).map(e => String(e).toLowerCase().trim());

    if (Array.isArray(data.contacts)) {
      data.contacts.forEach((c: any) => {
        if (c && c.email) emailsToCheck.push(String(c.email).toLowerCase().trim());
      });
    }

    const hasExactDomain = emailsToCheck.some(e => e.endsWith(`@${domainQuery}`) || e === domainQuery || e === `@${domainQuery}`);
    const hasSubDomain = emailsToCheck.some(e => e.includes(`@${domainQuery}`) || (domainQuery.length >= 3 && e.includes(domainQuery)));

    if (hasExactDomain) {
      score = Math.max(score, 90);
    } else if (hasSubDomain) {
      score = Math.max(score, 80);
    }
  }

  // 7b. Phone number match boost (handles +61 / 04 / spaced / landline normalization)
  const rawDigits = rawLower.replace(/\D/g, '');
  if (rawDigits.length >= 3 && !/[a-z]/i.test(rawLower)) {
    const docPhones: string[] = [
      data.customerPhone,
      data.phone,
      data.accountsPhone,
      data._matchedContactPhone,
    ].filter(Boolean).map(p => String(p));

    if (Array.isArray(data.contacts)) {
      data.contacts.forEach((c: any) => {
        if (c && c.phone) docPhones.push(String(c.phone));
      });
    }

    if (docPhones.some(p => matchesPhoneSearch(p, rawLower))) {
      score = Math.max(score, rawDigits.length >= 8 ? 92 : 80);
    }
  }

  // 8. Serviced / Active status boost (+5)
  if (item.type === 'company' || data.status === 'Won' || data.customerStatus === 'Signed') {
    score += 5;
  }

  return score;
}

/**
 * Returns true if the active/effective role on the profile is Franchisee.
 */
export function isFranchiseeRole(userProfile: any): boolean {
  const role = (userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || '')
    .toString()
    .trim()
    .toLowerCase();
  return role === 'franchisee';
}

/**
 * Builds a localStorage key scoped to the effective user, role, and active franchisee
 * so recent searches never leak across users, roles, or franchisees.
 */
export function getScopedRecentSearchKey(
  baseKey: string,
  user: { uid?: string | null } | null | undefined,
  userProfile: any
): string | null {
  const uid = (userProfile?.uid || user?.uid || '').toString().trim();
  if (!uid) return null;

  const role = (userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || '')
    .toString()
    .trim()
    .toLowerCase();

  if (role === 'franchisee') {
    const franchiseeScope = (
      userProfile?.activeFranchiseeId ||
      userProfile?.franchiseeId ||
      userProfile?.franchiseeInternalId ||
      userProfile?.franchisee ||
      userProfile?.franchiseeName ||
      ''
    )
      .toString()
      .trim()
      .toLowerCase();
    return `${baseKey}:${uid}:franchisee:${franchiseeScope || 'default'}`;
  }

  return `${baseKey}:${uid}:${role || 'user'}`;
}

/**
 * Checks whether a cached search result item belongs to the current franchisee user.
 */
export function matchesFranchiseeScope(
  item: { franchisee?: string; franchiseeId?: string },
  userProfile: any
): boolean {
  if (!isFranchiseeRole(userProfile)) return true;
  if (!userProfile) return false;

  const franName = (item.franchisee || '').toString().trim().toLowerCase();
  const franId = (item.franchiseeId || '').toString().trim().toLowerCase();

  // If the item has no franchisee metadata (e.g. Unassigned or legacy ticket), rely on the scoped storage key.
  if (!franId && (!franName || franName === 'unassigned')) {
    return true;
  }

  const userFranchiseeNames = new Set<string>();
  const userFranchiseeIds = new Set<string>();

  if (userProfile.franchisee) userFranchiseeNames.add(String(userProfile.franchisee).trim().toLowerCase());
  if (userProfile.franchiseeName) userFranchiseeNames.add(String(userProfile.franchiseeName).trim().toLowerCase());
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
    userProfile.linkedFranchisees.forEach((entry: any) => {
      if (typeof entry === 'string' && entry.trim()) {
        userFranchiseeNames.add(entry.trim().toLowerCase());
      } else if (typeof entry === 'object' && entry !== null) {
        if (entry.franchiseeName) userFranchiseeNames.add(String(entry.franchiseeName).trim().toLowerCase());
        if (entry.name) userFranchiseeNames.add(String(entry.name).trim().toLowerCase());
        if (entry.franchiseeId) userFranchiseeIds.add(String(entry.franchiseeId).trim().toLowerCase());
        if (entry.franchiseeInternalId) userFranchiseeIds.add(String(entry.franchiseeInternalId).trim().toLowerCase());
      }
    });
  }

  if (franId && (userFranchiseeIds.has(franId) || userFranchiseeNames.has(franId))) return true;
  if (franName && franName !== 'unassigned' && (userFranchiseeNames.has(franName) || userFranchiseeIds.has(franName))) return true;

  return false;
}
