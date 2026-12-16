import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { formatMobileForDisplay } from '@/lib/template-replacer';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { getRepresentativePhoneNumber } from '@/lib/telephony';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { leadId, contactId, scfUrl, startDate, services, products } = body;

    if (!leadId || !scfUrl) {
      return NextResponse.json({ success: false, message: 'Missing required fields (leadId, scfUrl)' }, { status: 400 });
    }

    // 1. Fetch Lead or Company details
    let colName: 'companies' | 'leads' = 'companies';
    let leadSnap = await db.collection('companies').doc(leadId).get();
    if (!leadSnap.exists) {
      leadSnap = await db.collection('leads').doc(leadId).get();
      colName = 'leads';
    }

    if (!leadSnap.exists) {
      return NextResponse.json({ success: false, message: 'Lead or company not found' }, { status: 404 });
    }

    // 1b. Fetch Contact to get name and email (supports comma-separated contactId)
    const contactsData = [];
    if (contactId && typeof contactId === 'string' && contactId.trim()) {
      const contactIds = contactId.includes(',') ? contactId.split(',') : [contactId];
      for (const cId of contactIds) {
        const trimmedId = cId.trim();
        if (!trimmedId) continue;
        let contactSnap = await db.collection(colName).doc(leadId).collection('contacts').doc(trimmedId).get();
        if (!contactSnap.exists) {
          const altCol = colName === 'companies' ? 'leads' : 'companies';
          contactSnap = await db.collection(altCol).doc(leadId).collection('contacts').doc(trimmedId).get();
        }
        if (contactSnap.exists) {
          contactsData.push(contactSnap.data());
        }
      }
    }

    if (contactsData.length === 0) {
      // Fallback: If specified contactId(s) weren't found, try looking up contacts subcollection
      const fallbackSnap = await db.collection(colName).doc(leadId).collection('contacts').get();
      let foundContact = fallbackSnap.docs.find(d => d.data()?.isPrimary) || (fallbackSnap.docs.length > 0 ? fallbackSnap.docs[0] : null);
      if (!foundContact) {
        const altCol = colName === 'companies' ? 'leads' : 'companies';
        const altFallbackSnap = await db.collection(altCol).doc(leadId).collection('contacts').get();
        foundContact = altFallbackSnap.docs.find(d => d.data()?.isPrimary) || (altFallbackSnap.docs.length > 0 ? altFallbackSnap.docs[0] : null);
      }
      if (foundContact) {
        contactsData.push(foundContact.data());
      }
    }

    if (contactsData.length === 0) {
      const leadDocData = leadSnap.data() || {};
      if (Array.isArray(leadDocData.contacts) && leadDocData.contacts.length > 0) {
        const primaryOrFirst = leadDocData.contacts.find((c: any) => c?.isPrimary) || leadDocData.contacts[0];
        if (primaryOrFirst && (primaryOrFirst.email || primaryOrFirst.name)) {
          contactsData.push(primaryOrFirst);
        }
      } else if (leadDocData.customerServiceEmail || leadDocData.customerEmail || leadDocData.contactEmail) {
        contactsData.push({
          name: leadDocData.contactName || leadDocData.companyName || 'Valued Customer',
          email: leadDocData.customerServiceEmail || leadDocData.customerEmail || leadDocData.contactEmail
        });
      }
    }

    if (contactsData.length === 0) {
      return NextResponse.json({ success: false, message: 'Contact not found' }, { status: 404 });
    }

    const contactEmails = contactsData.map(c => c?.email).filter(Boolean);
    const contactName = contactsData[0]?.name || '';
    const contactFirstName = contactName.split(' ')[0];

    if (contactEmails.length === 0) {
      return NextResponse.json({ success: false, message: 'Selected contacts have no email address' }, { status: 400 });
    }
    const contactEmail = contactEmails.join(', ');

    const leadData = leadSnap.data() || {};
    const companyName = leadData.companyName || '';
    const salesRepName = leadData.accountManagerAssigned || leadData.dialerAssigned || leadData.salesRepAssigned || 'Sales Representative';
    const franchiseeName = leadData.franchisee || 'MailPlus';

    // 1c. Fetch Brand Profile
    const brandSnap = await db.collection('brandProfiles').doc('default_company').get();
    const brandData = brandSnap.exists ? brandSnap.data() : null;
    const primaryColor = brandData?.designTokens?.primaryColor || '#095C7B';
    const fontFamily = brandData?.designTokens?.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const logoUrl = brandData?.designTokens?.logoUrl || '';

    // 2. Fetch the "Service Quote" Template
    const templatesSnap = await db.collection('marketing_templates').where('name', '==', 'Service Quote').limit(1).get();
    let templateHtml = '';
    let templateSubject = 'Your MailPlus Custom Quote';

    if (!templatesSnap.empty) {
      const templateData = templatesSnap.docs[0].data();
      templateHtml = templateData.htmlContent || templateData.content || templateData.body || '';
      templateSubject = templateData.subject || templateSubject;
    } else {
      // Fallback template if "Service Quote" doesn't exist
      templateHtml = `
        <div style="font-family: sans-serif; max-w: 600px; margin: 0 auto; color: #333333;">
          <h2 style="color: #095c7b;">Your MailPlus Custom Quote</h2>
          <p>Hi {{Contact.FirstName}},</p>
          <p>Thank you for considering MailPlus. Please find the details of your quote below. Services are scheduled to start on {{service_start_date}}.</p>
          <div style="margin: 20px 0;">
            {{service_details_html}}
          </div>
          <p>To review and accept the terms and conditions, please click the button below:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="{{scf_link}}" style="background-color: #095c7b; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold; display: inline-block;">Review & Accept Quote</a>
          </div>
          <p>If you have any questions, please reach out to your Account Manager.</p>
        </div>
      `;
    }

    // 3. Generate Service Details HTML Table
    let serviceDetailsHtml = `
      <table style="width: 100%; border-collapse: collapse; margin-top: 10px;">
        <thead>
          <tr style="background-color: #075d7b; text-align: left; color: #ffffff;">
            <th style="padding: 10px; border-bottom: 2px solid #e2e8f0; background-color: #075d7b; color: #ffffff;">Service</th>
            <th style="padding: 10px; border-bottom: 2px solid #e2e8f0; background-color: #075d7b; color: #ffffff;">Frequency</th>
            <th style="padding: 10px; border-bottom: 2px solid #e2e8f0; text-align: right; background-color: #075d7b; color: #ffffff;">Rate</th>
          </tr>
        </thead>
        <tbody>
    `;

    (services || []).forEach((s: any) => {
      let freqStr = s.frequency;
      if (Array.isArray(freqStr)) freqStr = freqStr.join(', ');
      serviceDetailsHtml += `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${s.name}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">${freqStr}</td>
          <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: right;">$${parseFloat(s.rate).toFixed(2)}</td>
        </tr>
      `;
    });
    serviceDetailsHtml += `</tbody></table>`;

    // 3b. Generate Products Details HTML Table (if any)
    let productsDetailsHtml = '';
    const hasProducts = Array.isArray(products) && products.length > 0;
    const hasServices = Array.isArray(services) && services.length > 0;

    if (hasProducts) {
      productsDetailsHtml = `
        <table style="width: 100%; border-collapse: collapse; margin-top: 15px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; border-bottom: 1px solid #e2e8f0;">
          <thead>
            <tr style="background-color: #f7f6f4; text-align: left; border-bottom: 1px solid #e2e8f0; color: #4b5563;">
              <th style="padding: 12px 10px; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Product</th>
              <th style="padding: 12px 10px; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Weight</th>
              <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Base Price</th>
              <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Surcharge</th>
              <th style="padding: 12px 10px; text-align: right; font-weight: 500; background-color: #f7f6f4; color: #4b5563;">Total</th>
            </tr>
          </thead>
          <tbody>
      `;

      // Fetch surcharge rates
      const surchargeRates = { express: 12.5, premium: 12.5 }; // Default fallback
      try {
        const snap = await db.collection('settings').doc('surcharges').get();
        if (snap.exists) {
          const sData = snap.data();
          if (sData?.express !== undefined) surchargeRates.express = Number(sData.express);
          if (sData?.premium !== undefined) surchargeRates.premium = Number(sData.premium);
        }
      } catch (err) {
        console.error("Error loading surcharges inside api:", err);
      }

      const EXCLUDED_PRODUCTS = [
        "MailPlus Premium - Small Merchant 1kg (D: REM)",
        "MailPlus Premium - Medium Merchant 3kg (D: REM)",
        "MailPlus Premium - Large Merchant 5kg (D: REM)"
      ];

      products
        .filter((p: any) => !EXCLUDED_PRODUCTS.includes(p.name))
        .forEach((p: any) => {
          const basePrice = Number(p.salesPriceExcGst || 0);
        const speed = (p.deliverySpeed || '').toLowerCase();
        const surchargePerc = speed === 'premium' ? surchargeRates.premium : (speed === 'express' ? surchargeRates.express : 0);
        const surchargeAmt = basePrice * (surchargePerc / 100);
        const total = basePrice + surchargeAmt;

        const surchargeText = surchargePerc === 0 ? '-' : `$${surchargeAmt.toFixed(2)}<br/><span style="font-size: 12px; color: #6b7280;">(${surchargePerc}%)</span>`;

        productsDetailsHtml += `
          <tr style="border-bottom: 1px solid #e2e8f0; color: #1f2937;">
            <td style="padding: 12px 10px; vertical-align: middle;">${p.name || p.id}</td>
            <td style="padding: 12px 10px; vertical-align: middle;">${p.productWeight || '-'}</td>
            <td style="padding: 12px 10px; text-align: right; vertical-align: middle;">$${basePrice.toFixed(2)}</td>
            <td style="padding: 12px 10px; text-align: right; vertical-align: middle; line-height: 1.2;">${surchargeText}</td>
            <td style="padding: 12px 10px; text-align: right; vertical-align: middle; font-weight: bold;">$${total.toFixed(2)}</td>
          </tr>
        `;
      });
      productsDetailsHtml += `</tbody></table>`;
    }

    // 4. Construct combined HTML detail sections
    let combinedDetailsHtml = '';
    if (hasServices) {
      combinedDetailsHtml += `
        <h3 style="color: #095c7b; font-size: 16px; margin-top: 24px; margin-bottom: 12px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">Requested Services</h3>
        ${serviceDetailsHtml}
      `;
    }
    if (hasProducts) {
      combinedDetailsHtml += `
        <h3 style="color: #095c7b; font-size: 16px; margin-top: 24px; margin-bottom: 12px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px;">Product Pricing</h3>
        ${productsDetailsHtml}
      `;
    }

    // Fetch AM details to resolve mobile & calendly
    let amMobile = '';
    let amTelcodeNumber = '';
    let amCalendly = '';
    try {
      const usersSnap = await db.collection('users').get();
      const targetRep = salesRepName.trim().toLowerCase();
      const matchedUser = usersSnap.docs.find(doc => {
        const d = doc.data() || {};
        const fullName = `${d.firstName || ''} ${d.lastName || ''}`.trim().toLowerCase();
        const dispName = (d.displayName || '').trim().toLowerCase();
        const name = (d.name || '').trim().toLowerCase();
        const email = (d.email || '').trim().toLowerCase();
        return fullName === targetRep || dispName === targetRep || name === targetRep || email === targetRep || doc.id.toLowerCase() === targetRep;
      });
      if (matchedUser) {
        const d = matchedUser.data() || {};
        const activeProvider = (await getTelephonySettingsServer()).activeProvider;
        amMobile = formatMobileForDisplay(getRepresentativePhoneNumber(d, activeProvider) || d.mobileNumber || d.mobile || d.phoneNumber || d.phone || '');
        amTelcodeNumber = formatMobileForDisplay(d.telcodePhoneNumber || d.telcodePhone || '') || amMobile;
        amCalendly = d.calendlyLink || d.calendly || '';
      }
    } catch (err) {
      console.error("Error fetching AM details in generate-quote-preview:", err);
    }

    // 5. Replace Variables case-insensitively
    templateHtml = templateHtml.replace(/\{\{Contact\.Name\}\}/gi, contactName);
    templateHtml = templateHtml.replace(/\{\{Contact\.FirstName\}\}/gi, contactFirstName);
    templateHtml = templateHtml.replace(/\{\{contact_first_name\}\}/gi, contactFirstName);
    
    templateHtml = templateHtml.replace(/\{\{Company\.Name\}\}/gi, companyName);
    templateHtml = templateHtml.replace(/\{\{company_name\}\}/gi, companyName);
    
    templateHtml = templateHtml.replace(/\{\{SalesRep\.Name\}\}/gi, salesRepName);
    templateHtml = templateHtml.replace(/\{\{sales_rep_name\}\}/gi, salesRepName);
    
    templateHtml = templateHtml.replace(/\{\{Franchisee\.Name\}\}/gi, franchiseeName);
    templateHtml = templateHtml.replace(/\{\{franchisee_name\}\}/gi, franchiseeName);
    
    templateHtml = templateHtml.replace(/\{\{service_start_date\}\}/gi, startDate);
    templateHtml = templateHtml.replace(/\{\{serviceStartDate\}\}/gi, startDate);
    templateHtml = templateHtml.replace(/\{\{Schedule\.ServiceDate\}\}/gi, startDate);
    
    templateHtml = templateHtml.replace(/\{\{AccountManager\.Name\}\}/gi, salesRepName);
    templateHtml = templateHtml.replace(/\{\{AccountManager\.TelcodeNumber\}\}/gi, amTelcodeNumber || amMobile);
    templateHtml = templateHtml.replace(/\{\{AccountManager\.TelephonyNumber\}\}/gi, amTelcodeNumber || amMobile);
    templateHtml = templateHtml.replace(/\{\{AccountManager\.Mobile\}\}/gi, amMobile);
    templateHtml = templateHtml.replace(/\{\{AccountManager\.Calendly\}\}/gi, amCalendly);
    
    // Replace placeholders
    if (templateHtml.includes('{{service_details_html}}') || templateHtml.includes('{{serviceDetailsHtml}}')) {
      templateHtml = templateHtml.replace(/\{\{service_details_html\}\}/gi, combinedDetailsHtml);
      templateHtml = templateHtml.replace(/\{\{serviceDetailsHtml\}\}/gi, combinedDetailsHtml);
    } else {
      // Append if placeholder not found
      templateHtml += `<br/>${combinedDetailsHtml}`;
    }

    templateHtml = templateHtml.replace(/\{\{products_details_html\}\}/gi, productsDetailsHtml);
    templateHtml = templateHtml.replace(/\{\{products_table\}\}/gi, productsDetailsHtml);
    templateHtml = templateHtml.replace(/\{\{products_section_html\}\}/gi, productsDetailsHtml);
    
    const serviceNames = (services || []).map((s:any) => s.name).join('<br/>');
    const serviceFrequencies = (services || []).map((s:any) => Array.isArray(s.frequency)?s.frequency.join(', '):s.frequency).join('<br/>');
    const serviceRates = (services || []).map((s:any) => parseFloat(s.rate).toFixed(2)).join('<br/>');
    
    templateHtml = templateHtml.replace(/\{\{serviceName\}\}/gi, serviceNames || 'N/A');
    templateHtml = templateHtml.replace(/\{\{serviceFrequency\}\}/gi, serviceFrequencies || 'N/A');
    templateHtml = templateHtml.replace(/\{\{serviceRate\}\}/gi, serviceRates || '0.00');
    templateHtml = templateHtml.replace(/\{\{scf_link\}\}/gi, scfUrl);
    templateHtml = templateHtml.replace(/\{\{scf_url\}\}/gi, scfUrl);
    templateHtml = templateHtml.replace(/\{\{Lead\.SCFLink\}\}/gi, scfUrl);
    templateHtml = templateHtml.replace(/\{\{acceptUrl\}\}/gi, scfUrl);
    templateHtml = templateHtml.replace(/\{\{unsubscribe_link\}\}/gi, '#');
    templateHtml = templateHtml.replace(/\{\{unsubscribe_url\}\}/gi, '#');
    
    // Fallback for {{service_details}} in case they use that
    const plainList = (services || []).map((s:any) => `- ${s.name} (${Array.isArray(s.frequency)?s.frequency.join(', '):s.frequency}) at $${parseFloat(s.rate).toFixed(2)}`).join('<br/>');
    templateHtml = templateHtml.replace(/\{\{service_details\}\}/gi, plainList);

    return NextResponse.json({ 
      success: true, 
      subject: templateSubject, 
      html: templateHtml,
      contactEmail: contactEmail,
      primaryColor,
      fontFamily,
      logoUrl
    });

  } catch (error: any) {
    console.error('API Error generating quote preview:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
