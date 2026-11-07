import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { calculateMonthlyValue } from '@/lib/mrr';

const db = getFirestore(adminApp);

export interface LeadSignupItNotificationParams {
  leadId: string;
  converterUid?: string;
  converterEmail?: string;
  converterName?: string;
  startDateOverride?: string;
  servicesOverride?: any[];
  productsOverride?: any[];
  baseUrl?: string;
}

function escapeHtml(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateAu(rawDate: any): string {
  if (!rawDate) return 'To be confirmed';
  try {
    let dateObj: Date;
    if (typeof rawDate === 'object' && ('_seconds' in rawDate || 'seconds' in rawDate)) {
      const secs = rawDate._seconds ?? rawDate.seconds;
      dateObj = new Date(Number(secs) * 1000);
    } else if (rawDate instanceof Date) {
      dateObj = rawDate;
    } else {
      const str = String(rawDate).trim();
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
        const [d, m, y] = str.split('/').map(Number);
        dateObj = new Date(y, m - 1, d);
      } else {
        dateObj = new Date(str);
      }
    }
    if (isNaN(dateObj.getTime())) return String(rawDate);
    return dateObj.toLocaleDateString('en-AU', {
      timeZone: 'Australia/Sydney',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(rawDate);
  }
}

function formatDateTimeAu(rawDate: any): string {
  if (!rawDate) return 'N/A';
  try {
    let dateObj: Date;
    if (typeof rawDate === 'object' && ('_seconds' in rawDate || 'seconds' in rawDate)) {
      const secs = rawDate._seconds ?? rawDate.seconds;
      dateObj = new Date(Number(secs) * 1000);
    } else if (rawDate instanceof Date) {
      dateObj = rawDate;
    } else {
      dateObj = new Date(String(rawDate));
    }
    if (isNaN(dateObj.getTime())) return String(rawDate);
    return dateObj.toLocaleString('en-AU', {
      timeZone: 'Australia/Sydney',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(rawDate);
  }
}

function formatAddressObject(addr: any, fallbackObj?: any): string {
  if (!addr && !fallbackObj) return 'N/A';
  const a = addr && typeof addr === 'object' ? addr : {};
  const f = fallbackObj && typeof fallbackObj === 'object' ? fallbackObj : {};
  const address1 = a.address1 || f.address1 || '';
  const street = a.street || f.street || '';
  const city = a.city || a.suburb || f.city || f.suburb || '';
  const state = a.state || f.state || '';
  const zip = a.zip || a.postCode || a.postcode || f.zip || f.postCode || f.postcode || '';

  const streetPart =
    address1 && street && address1.toLowerCase() !== street.toLowerCase()
      ? `${address1}, ${street}`
      : street || address1;
  const localityPart = [city, state, zip].filter(Boolean).join(' ');
  const full = [streetPart, localityPart].filter(Boolean).join(', ');
  return full || 'N/A';
}

export async function sendLeadSignupItNotificationEmail(params: LeadSignupItNotificationParams) {
  try {
    const {
      leadId,
      converterUid,
      converterEmail,
      converterName,
      startDateOverride,
      servicesOverride,
      productsOverride,
      baseUrl: rawBaseUrl,
    } = params;

    if (!leadId) {
      return { success: false, message: 'leadId is required' };
    }

    const baseUrl = (rawBaseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');

    // 1. Fetch newly created company document & original lead document
    const companyRef = db.collection('companies').doc(leadId);
    const leadRef = db.collection('leads').doc(leadId);
    const [companySnap, leadSnap] = await Promise.all([companyRef.get(), leadRef.get()]);

    if (!companySnap.exists && !leadSnap.exists) {
      return { success: false, message: `Lead or company ${leadId} not found.` };
    }

    const companyData = companySnap.exists ? companySnap.data() || {} : {};
    const leadData = leadSnap.exists ? leadSnap.data() || {} : {};
    const record: Record<string, any> = { ...leadData, ...companyData };

    const activeRef = companySnap.exists ? companyRef : leadRef;

    // 2. Fetch subcollections (contacts, scfs, addresses, services)
    const [contactsSnap, scfsSnap, addressesSnap, servicesSubSnap] = await Promise.all([
      activeRef.collection('contacts').get().catch(() => ({ empty: true, docs: [] as any[] })),
      activeRef.collection('scfs').get().catch(() => ({ empty: true, docs: [] as any[] })),
      activeRef.collection('addresses').get().catch(() => ({ empty: true, docs: [] as any[] })),
      activeRef.collection('services').get().catch(() => ({ empty: true, docs: [] as any[] })),
    ]);

    // Fallback to leads subcollections if companies subcollections were empty
    let contactDocs = contactsSnap.docs;
    if (contactDocs.length === 0 && companySnap.exists) {
      const fallbackContacts = await leadRef.collection('contacts').get().catch(() => ({ docs: [] as any[] }));
      contactDocs = fallbackContacts.docs;
    }

    let scfDocs = scfsSnap.docs;
    if (scfDocs.length === 0 && companySnap.exists) {
      const fallbackScfs = await leadRef.collection('scfs').get().catch(() => ({ docs: [] as any[] }));
      scfDocs = fallbackScfs.docs;
    }

    let addressDocs = addressesSnap.docs;
    if (addressDocs.length === 0 && companySnap.exists) {
      const fallbackAddresses = await leadRef.collection('addresses').get().catch(() => ({ docs: [] as any[] }));
      addressDocs = fallbackAddresses.docs;
    }

    const scfList = scfDocs
      .map((d: any) => ({ id: d.id, ...d.data() }))
      .filter((s: any) => s.status !== 'Cancelled')
      .sort((a: any, b: any) => new Date(b.createdAt || b.updatedAt || 0).getTime() - new Date(a.createdAt || a.updatedAt || 0).getTime());

    const latestAcceptedScf = scfList.find(
      (s: any) => s.status === 'Accepted' || s.status === 'Signed' || s.status === 'Quote Accepted' || !!s.acceptedAt || !!s.signedAt
    );
    const latestScf = latestAcceptedScf || scfList[0] || null;

    // 3. Resolve the User who converted the lead to a Signed Customer
    let resolvedConverterEmail = (converterEmail || record.convertedByEmail || '').trim();
    let resolvedConverterName = (converterName || record.convertedBy || '').trim();
    let resolvedConverterUid = (converterUid || record.convertedByUid || '').trim();
    let resolvedConverterPhone = '';
    let resolvedConverterRole = '';

    const usersSnap = await db.collection('users').get().catch(() => ({ docs: [] as any[] }));
    const allUsers = usersSnap.docs.map((d: any) => ({ uid: d.id, ...d.data() }));

    let matchedUser: any = null;
    if (resolvedConverterUid) {
      matchedUser = allUsers.find((u: any) => u.uid === resolvedConverterUid);
    }
    if (!matchedUser && resolvedConverterEmail) {
      matchedUser = allUsers.find(
        (u: any) => u.email && u.email.toLowerCase().trim() === resolvedConverterEmail.toLowerCase().trim()
      );
    }
    if (!matchedUser && resolvedConverterName) {
      matchedUser = allUsers.find((u: any) => {
        const disp = (u.displayName || '').toLowerCase().trim();
        const full = `${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase();
        return disp === resolvedConverterName.toLowerCase() || full === resolvedConverterName.toLowerCase();
      });
    }
    // Fallback to latest SCF creator or assigned Account Manager / Sales Rep if converter wasn't explicitly passed
    if (!matchedUser && !resolvedConverterEmail) {
      const candidateEmail = latestScf?.createdByEmail || '';
      const candidateName =
        latestScf?.createdByName ||
        record.accountManagerAssigned ||
        record.salesRepAssigned ||
        record.fieldRepAssigned ||
        '';
      if (candidateEmail) {
        matchedUser = allUsers.find(
          (u: any) => u.email && u.email.toLowerCase().trim() === candidateEmail.toLowerCase().trim()
        );
        resolvedConverterEmail = candidateEmail;
      }
      if (!matchedUser && candidateName) {
        matchedUser = allUsers.find((u: any) => {
          const disp = (u.displayName || '').toLowerCase().trim();
          const full = `${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase();
          return disp === candidateName.toLowerCase().trim() || full === candidateName.toLowerCase().trim();
        });
        if (!resolvedConverterName) resolvedConverterName = candidateName;
      }
    }

    if (matchedUser) {
      resolvedConverterEmail = matchedUser.email || resolvedConverterEmail;
      resolvedConverterName =
        matchedUser.displayName ||
        `${matchedUser.firstName || ''} ${matchedUser.lastName || ''}`.trim() ||
        resolvedConverterName;
      resolvedConverterPhone = matchedUser.phoneNumber || matchedUser.mobile || '';
      resolvedConverterRole = matchedUser.activeRole || matchedUser.role || '';
    }

    if (!resolvedConverterEmail && resolvedConverterName) {
      const cleanSlug = resolvedConverterName.toLowerCase().replace(/[^a-z0-9\s.]/g, '').trim().replace(/\s+/g, '.');
      if (cleanSlug) {
        resolvedConverterEmail = `${cleanSlug}@mailplus.com.au`;
      }
    }
    if (!resolvedConverterEmail) {
      resolvedConverterEmail = 'info@mailplus.com.au';
    }
    if (!resolvedConverterName) {
      resolvedConverterName = resolvedConverterEmail.split('@')[0];
    }

    const customFrom = `${resolvedConverterName} <${resolvedConverterEmail}>`;

    // 4. Resolve Franchisee details
    let franchiseeName = record.franchisee || 'Unassigned';
    const franchiseeId = record.franchisee_id || record.franchiseeInternalId || record.franchiseeId || '';
    let franchiseeEmail = '';
    let franchiseeContact = '';
    let franchiseeMobile = '';

    if (franchiseeId || (franchiseeName && franchiseeName !== 'Unassigned')) {
      const franSnap = await db.collection('franchisees').get().catch(() => ({ docs: [] as any[] }));
      const matchedFran = franSnap.docs.find((d: any) => {
        const fd = d.data();
        return (
          (franchiseeId &&
            (d.id === String(franchiseeId) ||
              String(fd.internalid || fd.internalId || '') === String(franchiseeId))) ||
          (franchiseeName && fd.name && fd.name.toLowerCase().trim() === String(franchiseeName).toLowerCase().trim())
        );
      });
      if (matchedFran) {
        const fd = matchedFran.data();
        franchiseeName = fd.name || franchiseeName;
        franchiseeEmail = fd.email || '';
        franchiseeContact = fd.mainContact || fd.contactName || '';
        franchiseeMobile = fd.mobile || fd.phone || '';
      }
    }

    // 5. Resolve Services & Products & Start Date
    const subServices = servicesSubSnap.docs.map((d: any) => d.data());
    const servicesList: any[] =
      (Array.isArray(servicesOverride) && servicesOverride.length > 0 ? servicesOverride : null) ||
      (Array.isArray(record.services) && record.services.length > 0 ? record.services : null) ||
      (subServices.length > 0 ? subServices : null) ||
      (Array.isArray(latestScf?.services) && latestScf.services.length > 0 ? latestScf.services : []);

    const productsList: any[] =
      (Array.isArray(productsOverride) && productsOverride.length > 0 ? productsOverride : null) ||
      (Array.isArray(record.products) && record.products.length > 0 ? record.products : null) ||
      (Array.isArray(latestScf?.products) && latestScf.products.length > 0 ? latestScf.products : []);

    const serviceWithStartDate = servicesList.find((s: any) => s?.startDate);
    const rawStartDate =
      startDateOverride ||
      record.startDate ||
      serviceWithStartDate?.startDate ||
      latestScf?.startDate ||
      latestScf?.effectiveDate ||
      record.signedUpAt ||
      new Date().toISOString();

    const formattedStartDate = formatDateAu(rawStartDate);
    const formattedSignedUpAt = formatDateTimeAu(record.signedUpAt || new Date().toISOString());

    // 6. Resolve Contacts
    const contacts = contactDocs.map((d: any) => ({ id: d.id, ...d.data() }));
    if (contacts.length === 0 && (record.contactName || record.customerServiceEmail || record.customerEmail || record.customerPhone)) {
      contacts.push({
        id: 'primary',
        name: record.contactName || 'Primary Contact',
        email: record.customerServiceEmail || record.customerEmail || '',
        phone: record.customerPhone || '',
        title: 'Primary Contact',
        isPrimary: true,
      });
    }
    contacts.sort((a: any, b: any) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));

    // 7. Resolve Addresses & Special Locations
    const siteAddressStr = formatAddressObject(record.address, record);
    const postalAddressStr = record.postalAddress ? formatAddressObject(record.postalAddress) : 'Same as Site Address / N/A';
    const billingAddressStr = record.billingAddress ? formatAddressObject(record.billingAddress) : (record.billingAddressType || 'Standard');

    const taggedAddresses = addressDocs.map((d: any) => ({ id: d.id, ...d.data() }));
    const h2hTagged = taggedAddresses.find((a: any) => (a.tag || '').toLowerCase().includes('h2h'));
    const bankTagged = taggedAddresses.find((a: any) => (a.tag || '').toLowerCase().includes('bank'));

    const bankDetailsStr = record.bankLocation
      ? `${record.bankLocation.name || record.bankLocationName || ''} (${formatAddressObject(record.bankLocation)})`
      : record.bankLocationName
      ? record.bankLocationName
      : bankTagged
      ? formatAddressObject(bankTagged)
      : '';

    const h2hDetailsStr = h2hTagged ? formatAddressObject(h2hTagged) : '';

    // 8. Calculate Estimated Monthly Value (MRR)
    const totalMrr = calculateMonthlyValue({ ...record, services: servicesList, customerStatus: 'Won', status: 'Won' }, true);

    // 9. Determine Platform Access & Plans
    const hasLocalMile = Boolean(
      record.createLocalMileAccount ||
        record.localmileAccess ||
        record.hasCreatedJob ||
        record.localMileTrialsRemaining !== undefined ||
        contacts.some((c: any) => c.accessToLocalMile === 'yes')
    );
    const hasShipMate = Boolean(
      record.createShipMateAccount ||
        record.shipmateAccess ||
        productsList.length > 0 ||
        (record.chosenPremiumPlan && record.chosenPremiumPlan !== 'None') ||
        (record.chosenExpressPlan && record.chosenExpressPlan !== 'None')
    );
    const chosenPremiumPlan = record.chosenPremiumPlan || (productsList.length > 0 ? 'Merchant' : 'None');
    const chosenExpressPlan = record.chosenExpressPlan || 'None';

    // 10. Identifiers & Links
    const companyName = record.companyName || 'Signed Customer';
    const prospectPlusId = record.prospectPlusId || leadId;
    const netsuiteId = record.internalid || record.internalId || record.netsuiteId || (/^\d+$/.test(String(leadId)) ? String(leadId) : 'N/A');
    const entityId = record.entityId || record.customerEntityId || 'N/A';
    const salesRecordId = record.salesRecordInternalId || 'N/A';
    const commRegId = record.commRegId || 'N/A';
    const abn = record.abn || 'N/A';
    const accountType = record.accountType || latestScf?.accountType || 'BAU';
    const industry = [record.industryCategory, record.industrySubCategory].filter(Boolean).join(' / ') || 'N/A';
    const campaign = record.campaign || record.customerCampaign || 'N/A';
    const leadSource = record.customerSource || record.source || record.leadSource || 'N/A';

    const companyProfileUrl = `${baseUrl}/companies/${encodeURIComponent(leadId)}`;
    const scfLink = record.scfLink || (latestScf?.id ? `${baseUrl}/scf/${latestScf.id}` : '');
    const manualScfUrl = record.manualScfUrl || latestScf?.uploadedPdfUrl || '';
    const sofLink = record.sofLink || '';

    // Build Services HTML Table Rows
    const servicesRowsHtml =
      servicesList.length > 0
        ? servicesList
            .map((s: any) => {
              const svcName = escapeHtml(s.name || s.service || 'Service');
              const freqVal = Array.isArray(s.frequency)
                ? s.frequency.join(', ')
                : s.frequency || s.freq || 'Adhoc';
              const rateNum = Number(s.rate ?? s.price ?? 0);
              const rateStr = !isNaN(rateNum) ? `$${rateNum.toFixed(2)}` : 'N/A';
              const svcStart = s.startDate ? formatDateAu(s.startDate) : formattedStartDate;
              return `
                <tr>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; color: #1a202c;">${svcName}</td>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #4a5568;">${escapeHtml(freqVal)}</td>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #4a5568;">${escapeHtml(svcStart)}</td>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700; color: #095c7b; text-align: right;">${rateStr}</td>
                </tr>
              `;
            })
            .join('')
        : `
          <tr>
            <td colspan="4" style="padding: 12px; text-align: center; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #718096;">
              No recurring courier/mail services selected (Products / Shipping only)
            </td>
          </tr>
        `;

    // Build Products HTML Table Rows
    const productsRowsHtml =
      productsList.length > 0
        ? productsList
            .map((p: any) => {
              const prodName = escapeHtml(p.productName || p.name || p.itemName || p.description || 'Product');
              const speed = escapeHtml(p.deliverySpeed || p.category || 'Standard');
              const basePrice = Number(p.salesPriceIncGst || (p.salesPriceExcGst ? Number(p.salesPriceExcGst) * 1.1 : p.price || 0));
              const totalVal = Number(p.totalVal || basePrice);
              const surchargeStr = p.surchargePerc !== undefined ? `${p.surchargePerc}%` : 'Inc.';
              return `
                <tr>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; color: #1a202c;">${prodName}</td>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #4a5568;">${speed}</td>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #4a5568; text-align: right;">$${basePrice.toFixed(2)} (${escapeHtml(surchargeStr)} fuel)</td>
                  <td style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700; color: #095c7b; text-align: right;">$${totalVal.toFixed(2)}</td>
                </tr>
              `;
            })
            .join('')
        : '';

    // Build Contacts HTML Table Rows
    const contactsRowsHtml =
      contacts.length > 0
        ? contacts
            .map((c: any) => {
              const cName = escapeHtml(c.name || 'Contact');
              const cTitle = escapeHtml(c.title || (c.isPrimary ? 'Primary Contact' : 'Contact'));
              const cEmail = escapeHtml(c.email || 'N/A');
              const cPhone = escapeHtml(c.phone || c.mobile || 'N/A');
              const badges: string[] = [];
              if (c.isPrimary) badges.push('Primary');
              if (c.accessToLocalMile === 'yes') badges.push('LocalMile');
              if (c.sendEmail === 'yes' || c.sendEmail === true) badges.push('Billing/Comms');
              const badgeHtml =
                badges.length > 0
                  ? `<span style="display: inline-block; margin-left: 6px; padding: 2px 6px; font-size: 10px; font-weight: 700; color: #095c7b; background-color: #e6f4f8; border-radius: 4px;">${escapeHtml(badges.join(' • '))}</span>`
                  : '';
              return `
                <tr>
                  <td style="padding: 8px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #1a202c;">
                    <strong>${cName}</strong>${badgeHtml}<br />
                    <span style="font-size: 11px; color: #718096;">${cTitle}</span>
                  </td>
                  <td style="padding: 8px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #095c7b;">
                    ${c.email ? `<a href="mailto:${cEmail}" style="color: #095c7b; text-decoration: underline;">${cEmail}</a>` : 'N/A'}
                  </td>
                  <td style="padding: 8px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #2d3748;">
                    ${cPhone}
                  </td>
                </tr>
              `;
            })
            .join('')
        : `
          <tr>
            <td colspan="3" style="padding: 10px 12px; text-align: center; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #718096;">
              No contact records found
            </td>
          </tr>
        `;

    const subject = `New Signed Customer Onboarding: ${companyName} (${prospectPlusId}) — Start Date: ${formattedStartDate}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>New Signed Customer Notification</title>
  <style>
    @media screen and (max-width: 600px) {
      .email-inner-table { width: 100% !important; max-width: 100% !important; }
      .content-padding { padding: 20px 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-inner-table" align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="content-padding" style="padding: 32px 30px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #2d3748; font-size: 14px; line-height: 1.6;">
              <!-- Top Status & ID Row -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 14px;">
                <tr>
                  <td align="left" style="vertical-align: middle;">
                    <span style="display: inline-block; background-color: #def7ec; color: #03543f; border: 1px solid #84e1bc; border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                      Signed Customer Created
                    </span>
                  </td>
                  <td align="right" style="vertical-align: middle; font-size: 12px; color: #718096; font-weight: 600;">
                    Prospect+ ID: <strong style="color: #095c7b;">${escapeHtml(prospectPlusId)}</strong>
                  </td>
                </tr>
              </table>

              <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                New Signed Customer: ${escapeHtml(companyName)}
              </h2>

              <p style="margin: 0 0 20px 0; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi MailPlus IT Team,<br />
                <strong>${escapeHtml(companyName)}</strong> has been converted to a <strong>Signed Customer</strong> via the sign-up process by <strong>${escapeHtml(resolvedConverterName)}</strong> (<a href="mailto:${escapeHtml(resolvedConverterEmail)}" style="color: #095c7b; text-decoration: underline;">${escapeHtml(resolvedConverterEmail)}</a>), and its customer record has been created in the <code>companies</code> collection.
              </p>

              <!-- Highlighted Start Date & Summary Banner -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #e6f4f8; border-left: 4px solid #095c7b; border-radius: 8px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 18px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <table width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #095c7b; font-weight: 700; padding-bottom: 4px;">
                          Scheduled Service / Account Start Date
                        </td>
                        <td align="right" style="font-size: 12px; color: #4a5568; font-weight: 600; padding-bottom: 4px;">
                          Account Type: <strong style="color: #095c7b;">${escapeHtml(accountType)}</strong>
                        </td>
                      </tr>
                      <tr>
                        <td style="font-size: 18px; font-weight: 800; color: #095c7b;">
                          ${escapeHtml(formattedStartDate)}
                        </td>
                        <td align="right" style="font-size: 13px; color: #2d3748; font-weight: 600;">
                          ${totalMrr > 0 ? `Est. Monthly Value: <strong style="color: #03543f;">$${totalMrr.toFixed(2)} / mo</strong>` : ''}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Section 1: Lead / Company & Identifiers -->
              <h3 style="margin: 0 0 10px 0; font-size: 15px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; border-bottom: 2px solid #edf2f7; padding-bottom: 6px;">
                1. Lead &amp; Company Details
              </h3>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 22px; overflow: hidden;">
                <tr>
                  <td width="175" style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Company Name:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #1a202c;">${escapeHtml(companyName)}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Prospect+ ID / Doc ID:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748; font-family: monospace;">${escapeHtml(prospectPlusId)} (Firestore ID: ${escapeHtml(leadId)})</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">NetSuite Customer ID:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748; font-family: monospace;">${escapeHtml(netsuiteId)}${entityId !== 'N/A' && entityId !== netsuiteId ? ` (Entity ID: ${escapeHtml(entityId)})` : ''}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Sales Record / CommReg ID:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748; font-family: monospace;">Sales Rec: ${escapeHtml(salesRecordId)} | CommReg: ${escapeHtml(commRegId)}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">ABN:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748;">${escapeHtml(abn)}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Industry &amp; Website:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748;">
                    ${escapeHtml(industry)}${record.websiteUrl ? ` — <a href="${escapeHtml(record.websiteUrl)}" target="_blank" style="color: #095c7b; text-decoration: underline;">${escapeHtml(record.websiteUrl)}</a>` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Franchisee Territory:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 600; color: #095c7b;">
                    ${escapeHtml(franchiseeName)}${franchiseeId ? ` (ID: ${escapeHtml(franchiseeId)})` : ''}
                    ${franchiseeContact || franchiseeEmail ? `<br /><span style="font-size: 12px; font-weight: 400; color: #4a5568;">${escapeHtml(franchiseeContact)}${franchiseeEmail ? ` • ${escapeHtml(franchiseeEmail)}` : ''}${franchiseeMobile ? ` • ${escapeHtml(franchiseeMobile)}` : ''}</span>` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Converted By:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748;">
                    <strong>${escapeHtml(resolvedConverterName)}</strong> (${escapeHtml(resolvedConverterEmail)})${resolvedConverterRole ? ` — ${escapeHtml(resolvedConverterRole)}` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Assigned Team:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748;">
                    AM: <strong>${escapeHtml(record.accountManagerAssigned || 'Unassigned')}</strong>
                    ${record.salesRepAssigned ? ` | Sales Rep: ${escapeHtml(record.salesRepAssigned)}` : ''}
                    ${record.dialerAssigned ? ` | BDR/Dialer: ${escapeHtml(record.dialerAssigned)}` : ''}
                    ${record.fieldRepAssigned ? ` | Field Sales: ${escapeHtml(record.fieldRepAssigned)}` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; font-size: 13px; font-weight: 700; color: #4a5568;">Source / Signed At:</td>
                  <td style="padding: 9px 12px; font-size: 13px; color: #2d3748;">
                    Source: ${escapeHtml(leadSource)} (Campaign: ${escapeHtml(campaign)})<br />
                    Signed Up: ${escapeHtml(formattedSignedUpAt)}
                  </td>
                </tr>
              </table>

              <!-- Section 2: Addresses & Special Locations -->
              <h3 style="margin: 0 0 10px 0; font-size: 15px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; border-bottom: 2px solid #edf2f7; padding-bottom: 6px;">
                2. Addresses &amp; Operational Locations
              </h3>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 22px; overflow: hidden;">
                <tr>
                  <td width="175" style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Site / Physical Address:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #1a202c; font-weight: 600;">${escapeHtml(siteAddressStr)}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Postal / PO Box Address:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748;">${escapeHtml(postalAddressStr)}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; ${bankDetailsStr || h2hDetailsStr ? 'border-bottom: 1px solid #edf2f7;' : ''} font-size: 13px; font-weight: 700; color: #4a5568;">Billing Address:</td>
                  <td style="padding: 9px 12px; ${bankDetailsStr || h2hDetailsStr ? 'border-bottom: 1px solid #edf2f7;' : ''} font-size: 13px; color: #2d3748;">${escapeHtml(billingAddressStr)}</td>
                </tr>
                ${
                  bankDetailsStr
                    ? `
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; ${h2hDetailsStr ? 'border-bottom: 1px solid #edf2f7;' : ''} font-size: 13px; font-weight: 700; color: #095c7b;">EB / CB Bank Location:</td>
                  <td style="padding: 9px 12px; ${h2hDetailsStr ? 'border-bottom: 1px solid #edf2f7;' : ''} font-size: 13px; font-weight: 600; color: #095c7b;">${escapeHtml(bankDetailsStr)}</td>
                </tr>`
                    : ''
                }
                ${
                  h2hDetailsStr
                    ? `
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; font-size: 13px; font-weight: 700; color: #095c7b;">H2H Service Address:</td>
                  <td style="padding: 9px 12px; font-size: 13px; font-weight: 600; color: #095c7b;">${escapeHtml(h2hDetailsStr)}</td>
                </tr>`
                    : ''
                }
              </table>

              <!-- Section 3: Contacts -->
              <h3 style="margin: 0 0 10px 0; font-size: 15px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; border-bottom: 2px solid #edf2f7; padding-bottom: 6px;">
                3. Customer Contacts
              </h3>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 22px; overflow: hidden;">
                <thead>
                  <tr style="background-color: #f8fafc;">
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Name &amp; Role</th>
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Email</th>
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Phone</th>
                  </tr>
                </thead>
                <tbody>
                  ${contactsRowsHtml}
                </tbody>
              </table>

              <!-- Section 4: Signed Services -->
              <h3 style="margin: 0 0 10px 0; font-size: 15px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; border-bottom: 2px solid #edf2f7; padding-bottom: 6px;">
                4. Signed Services &amp; Schedule
              </h3>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 22px; overflow: hidden;">
                <thead>
                  <tr style="background-color: #f8fafc;">
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Service</th>
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Frequency</th>
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Start Date</th>
                    <th align="right" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Rate (Ex GST)</th>
                  </tr>
                </thead>
                <tbody>
                  ${servicesRowsHtml}
                </tbody>
              </table>

              <!-- Section 5: Products, Shipping Plans & Platform Provisioning -->
              <h3 style="margin: 0 0 10px 0; font-size: 15px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; border-bottom: 2px solid #edf2f7; padding-bottom: 6px;">
                5. Products, Shipping Plans &amp; Platform Access
              </h3>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: ${productsRowsHtml ? '14px' : '22px'}; overflow: hidden;">
                <tr>
                  <td width="175" style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">ShipMate Account:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 600; color: ${hasShipMate ? '#03543f' : '#4a5568'};">${hasShipMate ? 'Yes — Provisioned / Enabled' : 'No'}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">LocalMile Account:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 600; color: ${hasLocalMile ? '#03543f' : '#4a5568'};">${hasLocalMile ? 'Yes — Provisioned / Enabled' : 'No'}</td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; border-bottom: 1px solid #edf2f7; font-size: 13px; font-weight: 700; color: #4a5568;">Shipping Rate Plans:</td>
                  <td style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748;">
                    Premium Plan: <strong>${escapeHtml(chosenPremiumPlan)}</strong> | Express Plan: <strong>${escapeHtml(chosenExpressPlan)}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 9px 12px; background-color: #f8fafc; font-size: 13px; font-weight: 700; color: #4a5568;">SCF / Agreement Status:</td>
                  <td style="padding: 9px 12px; font-size: 13px; color: #2d3748;">
                    <strong>${escapeHtml(latestScf?.status || record.scfStatus || 'Accepted')}</strong>
                    ${latestScf?.acceptedAt ? ` (Accepted: ${escapeHtml(formatDateTimeAu(latestScf.acceptedAt))})` : ''}
                    ${scfLink ? `<br /><a href="${escapeHtml(scfLink)}" target="_blank" style="color: #095c7b; text-decoration: underline;">View Online SCF</a>` : ''}
                    ${manualScfUrl ? ` • <a href="${escapeHtml(manualScfUrl)}" target="_blank" style="color: #095c7b; text-decoration: underline;">View Uploaded Signed SCF PDF</a>` : ''}
                    ${sofLink ? ` • <a href="${escapeHtml(sofLink)}" target="_blank" style="color: #095c7b; text-decoration: underline;">View Standing Order Form (SOF)</a>` : ''}
                  </td>
                </tr>
              </table>

              ${
                productsRowsHtml
                  ? `
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 22px; overflow: hidden;">
                <thead>
                  <tr style="background-color: #f8fafc;">
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">MP Product</th>
                    <th align="left" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Speed / Type</th>
                    <th align="right" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Base + Fuel</th>
                    <th align="right" style="padding: 9px 12px; border-bottom: 1px solid #edf2f7; font-size: 11px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Total (Inc GST)</th>
                  </tr>
                </thead>
                <tbody>
                  ${productsRowsHtml}
                </tbody>
              </table>`
                  : ''
              }

              <!-- Action Button -->
              <table align="center" cellpadding="0" cellspacing="0" border="0" style="margin: 26px auto 18px auto;">
                <tr>
                  <td align="center" bgcolor="#095c7b" style="background-color: #095c7b; border-radius: 8px;">
                    <a href="${escapeHtml(companyProfileUrl)}" target="_blank" style="display: inline-block; padding: 12px 26px; font-size: 14px; font-weight: 700; color: #ffffff; text-decoration: none; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      View Signed Customer in Prospect+ &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 18px 0 4px 0; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 14px; color: #1a202c; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong>${escapeHtml(resolvedConverterName)}</strong><br />
                <span style="font-size: 12px; color: #718096;">
                  ${resolvedConverterPhone ? `${escapeHtml(resolvedConverterPhone)} • ` : ''}<a href="mailto:${escapeHtml(resolvedConverterEmail)}" style="color: #095c7b; text-decoration: underline;">${escapeHtml(resolvedConverterEmail)}</a>
                </span>
              </p>
            </td>
          </tr>

          <!-- Standardized Brand and Legal Footer -->
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved. <br />
                If you no longer wish to receive marketing communications, you can&nbsp;
                <a href="${baseUrl}/unsubscribe" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const sendRes = await sendPhysicalEmail({
      to: 'mailplusit@mailplus.com.au',
      customFrom,
      subject,
      html,
      leadId,
      prospectPlusId,
      trackingCategory: 'signup',
      skipTracking: true,
    });

    // Record the sent notification on the company and lead documents
    const nowIso = new Date().toISOString();
    const emailLogRecord = {
      subject,
      bodyHtml: html,
      sentAt: nowIso,
      sender: resolvedConverterEmail,
      recipient: 'mailplusit@mailplus.com.au',
      status: sendRes.simulated ? 'simulated' : sendRes.success ? 'sent' : 'failed',
      category: 'it_signup_notification',
    };
    const activityLogRecord = {
      type: 'Email',
      date: nowIso,
      notes: `Automated Signed Customer onboarding notification sent to mailplusit@mailplus.com.au from ${resolvedConverterName} (${resolvedConverterEmail}). Start Date: ${formattedStartDate}.`,
      author: resolvedConverterName,
      email: resolvedConverterEmail,
      syncedWithNetSuite: false,
    };

    await Promise.all([
      companySnap.exists ? companyRef.collection('emails').add(emailLogRecord).catch(() => {}) : Promise.resolve(),
      companySnap.exists ? companyRef.collection('activity').add(activityLogRecord).catch(() => {}) : Promise.resolve(),
      companySnap.exists
        ? companyRef.update({ signupItNotificationSentAt: nowIso, convertedBy: resolvedConverterName, convertedByEmail: resolvedConverterEmail }).catch(() => {})
        : Promise.resolve(),
      leadSnap.exists ? leadRef.collection('emails').add(emailLogRecord).catch(() => {}) : Promise.resolve(),
      leadSnap.exists ? leadRef.collection('activity').add(activityLogRecord).catch(() => {}) : Promise.resolve(),
      leadSnap.exists
        ? leadRef.update({ signupItNotificationSentAt: nowIso, convertedBy: resolvedConverterName, convertedByEmail: resolvedConverterEmail }).catch(() => {})
        : Promise.resolve(),
    ]);

    return {
      ...sendRes,
      senderEmail: resolvedConverterEmail,
      senderName: resolvedConverterName,
    };
  } catch (error: any) {
    console.error('[Lead Signup IT Email Error]:', error);
    return {
      success: false,
      simulated: false,
      error: error.message || 'Failed to send IT signup notification email.',
    };
  }
}

