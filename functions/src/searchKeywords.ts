import * as functions from "firebase-functions/v1";

/**
 * Generates normalized search keywords for Firestore documents
 * (leads, companies, tickets, contacts) to power Universal Account Lookup.
 */
export function generateSearchKeywords(data: Record<string, any> | undefined): string[] {
  if (!data) return [];

  const keywords = new Set<string>();

  const addText = (val: unknown) => {
    if (!val) return;
    const str = String(val).toLowerCase().trim();
    if (!str || str === "- none -" || str === "undefined" || str === "null") return;

    if (str.length >= 2 && str.length <= 80) {
      keywords.add(str);
    }

    const words = str.split(/[\s,./\\_\-+()@&]+/).filter(Boolean);
    const cleanWords: string[] = [];
    for (const w of words) {
      const cleanWord = w.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (cleanWord.length >= 2) {
        keywords.add(cleanWord);
        cleanWords.push(cleanWord);
      }
      // Index apostrophe-split parts (e.g. "vincent's" / "vincent’s" -> "vincent", "o'connor" -> "connor")
      if (/['’\u2018\u2019]/.test(w)) {
        const subParts = w.split(/['’\u2018\u2019]+/).filter(Boolean);
        for (const sub of subParts) {
          const cleanSub = sub.toLowerCase().replace(/[^a-z0-9]/g, "");
          if (cleanSub.length >= 2) {
            keywords.add(cleanSub);
          }
        }
      }
    }

    for (let i = 0; i < cleanWords.length - 1; i++) {
      keywords.add(`${cleanWords[i]} ${cleanWords[i + 1]}`);
    }
  };

  const addEmail = (emailVal: unknown) => {
    if (!emailVal) return;
    const str = String(emailVal).toLowerCase().trim();
    if (!str || str === "- none -" || str === "undefined" || str === "null") return;
    addText(str);
    const atIdx = str.lastIndexOf("@");
    if (atIdx !== -1 && atIdx < str.length - 1) {
      const domain = str.substring(atIdx + 1).trim();
      if (domain.length >= 2) {
        keywords.add(`@${domain}`);
        keywords.add(domain);
        const domainParts = domain.split(".").filter(Boolean);
        domainParts.forEach((part) => {
          if (part.length >= 2) keywords.add(part);
        });
        if (domainParts.length > 2) {
          keywords.add(domainParts.slice(1).join("."));
          keywords.add(`@${domainParts.slice(1).join(".")}`);
        }
      }
    }
  };

  const addPhone = (phoneVal: unknown) => {
    if (!phoneVal) return;
    const rawPhone = String(phoneVal);
    addText(rawPhone);
    const digits = rawPhone.replace(/\D/g, "");
    if (digits.length >= 3) {
      keywords.add(digits);
      if (digits.startsWith("61")) {
        keywords.add(`0${digits.substring(2)}`);
      }
    }
  };

  // 1. Company / Account / Ticket names & IDs
  if (data.companyName) {
    const raw = String(data.companyName).trim();
    addText(raw);

    const tasMatch = raw.match(/(?:t\/as|t\/a|trading\s+as)\s+(.+)$/i);
    if (tasMatch && tasMatch[1]) {
      addText(tasMatch[1].trim());
    }

    const parenMatch = raw.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1]) {
      addText(parenMatch[1].trim());
    }

    const dashParts = raw.split(/\s+-\s+/);
    if (dashParts.length > 1) {
      dashParts.forEach((p) => addText(p.trim()));
    }
  }

  addText(data.id);
  addText(data.name);
  addText(data.tradingName);
  addText(data.businessName);
  addText(data.legalName);
  addText(data.customerCompany);
  addText(data.customerName);
  addText(data.ticketNumber);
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

  // 2. Emails, Contacts & Phones
  addEmail(data.customerServiceEmail);
  addEmail(data.email);
  addEmail(data.contactEmail);
  addEmail(data.billingEmail);
  addEmail(data.accountsEmail);
  if (Array.isArray(data.contacts)) {
    data.contacts.forEach((c: Record<string, unknown>) => {
      if (c && c.email) addEmail(c.email);
      if (c && c.name) addText(c.name);
      if (c && c.phone) addText(c.phone);
    });
  }

  addText(data.contactPerson);
  addText(data.contactName);
  addText(data.primaryContact);

  addPhone(data.customerPhone || data.phone);
  addPhone(data.accountsPhone);

  // 3. Address components
  if (data.address && typeof data.address === "object") {
    const addr = data.address as Record<string, unknown>;
    addText(addr.address1);
    addText(addr.street);
    addText(addr.city);
    addText(addr.state);
    addText(addr.zip);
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

function arraysEqual(a: unknown, b: string[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Creates an onWrite trigger that keeps `searchKeywords` in sync for a Firestore path.
 * Exits early without writing when `searchKeywords` is unchanged to prevent trigger loops.
 */
function createSearchKeywordsTrigger(documentPath: string) {
  return functions
    .region("australia-southeast1")
    .firestore.document(documentPath)
    .onWrite(async (change, context) => {
      if (!change.after.exists) {
        return null;
      }

      const afterData = change.after.data() || {};
      const nextKeywords = generateSearchKeywords({ ...afterData, id: change.after.id });

      if (arraysEqual(afterData.searchKeywords, nextKeywords)) {
        return null;
      }

      await change.after.ref.update({ searchKeywords: nextKeywords });
      functions.logger.info(
        `Updated searchKeywords (${nextKeywords.length} terms) for ${change.after.ref.path}`,
        { params: context.params }
      );
      return null;
    });
}

export const syncLeadSearchKeywords = createSearchKeywordsTrigger("leads/{leadId}");
export const syncCompanySearchKeywords = createSearchKeywordsTrigger("companies/{companyId}");
export const syncTicketSearchKeywords = createSearchKeywordsTrigger("tickets/{ticketId}");
export const syncLeadContactSearchKeywords = createSearchKeywordsTrigger("leads/{leadId}/contacts/{contactId}");
export const syncCompanyContactSearchKeywords = createSearchKeywordsTrigger("companies/{companyId}/contacts/{contactId}");
