import { NextResponse } from 'next/server';
import { TicketFormSchema } from '@/lib/ticket-schema';
import { z } from 'zod';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

const db = getFirestore(adminApp);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PUT, DELETE',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders,
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    
    let dataToValidate = { ...body };

    // Check if the payload is in the website JSON format and normalize it
    if ('carrier_tracking_numbers' in body || 'receiver' in body) {
      const trackingNumbers = body.carrier_tracking_numbers || [];
      const trackingCode = trackingNumbers[0]?.code || 'N/A';
      const receiver = body.receiver || {};

      const rawEnquiryType = body.what_can_we_help_with || 'Other';
      const validEnquiryTypes = [
        'Alternate Delivery Point / Post Office',
        'ATL image requested',
        'Check Address',
        'Damaged Item',
        'Dangerous Goods',
        'Delayed Item',
        'Delivered to Incorrect Address',
        'Dispute of Delivery',
        'Duplicate Shipment / Duplicate Label',
        'ETA Requested',
        'General Enquiry',
        'Lost In Transit',
        'Missorted',
        'Not Dispatched',
        'Other',
        'Packaging Issue',
        'POD Request',
        'Returned to Sender',
        'Unable to Deliver',
        'Unserviced / Remote Area'
      ];
      const enquiryType = validEnquiryTypes.includes(rawEnquiryType) ? rawEnquiryType : 'Other';

      let notes = body.comments_on_contents_and_packaging || body.additional_comments || 'No description provided.';
      if (notes.length < 10) {
        notes = `${notes} (Submitted via Website API)`;
      }

      const email = (body.email || receiver.email || '').trim();
      const phone = (body.phone || receiver.contact_number || receiver.phone || '').trim();
      const source = email ? 'Email' : (phone ? 'Phone' : 'Email');

      dataToValidate = {
        ...body,
        trackingIdentifier: trackingCode,
        issueCategory: [enquiryType],
        enquirySource: source,
        enquirerName: receiver.name || 'Unknown Enquirer',
        notes: notes,
        customerName: '',
        receiverDetails: {
          name: receiver.name || '',
          address: receiver.delivery_address || ''
        },
        senderDetails: {
          name: '',
          address: ''
        },
        attachments: [],
        enquiryType: enquiryType,
        raisedBy: 'Receiver',
        priority: 'Standard',
        description: notes,
        customerCompany: 'Website Customer',
        customerAccountNumber: 'N/A',
        receiverName: receiver.name || 'Unknown Recipient',
        receiverAddress: receiver.delivery_address || 'No delivery address provided',
        receiverPhone: phone,
        source: source,
        assignedUser: 'Kaley Drummond'
      };

      const newAddr = receiver.new_delivery_address || body.new_delivery_address;
      if (newAddr && newAddr.trim()) {
        dataToValidate.hasNewReceiverDetails = true;
        dataToValidate.newReceiverAddress = newAddr;
        dataToValidate.newReceiverName = receiver.name || '';
        dataToValidate.newReceiverPhone = phone;
      }

      if (email) {
        dataToValidate.enquirerEmail = email;
      }
      if (phone) {
        dataToValidate.enquirerPhone = phone;
      }
    }

    // Check if the payload is in the legacy/alternative format and normalize it
    if ('codes' in body || 'delivery' in body) {
      const codes = body.codes || [];
      const company = body.company || {};
      const delivery = body.delivery || {};
      
      const enquirerFirstName = company.firstName || '';
      const enquirerLastName = company.lastName || '';
      const enquirerFullName = [enquirerFirstName, enquirerLastName].filter(Boolean).join(' ') || 'Unknown Enquirer';

      const deliveryFirstName = delivery.firstName || '';
      const deliveryLastName = delivery.lastName || '';
      const deliveryFullName = [deliveryFirstName, deliveryLastName].filter(Boolean).join(' ') || 'Unknown Recipient';

      const deliveryAddressParts = [
        delivery.unit ? `Unit ${delivery.unit}` : '',
        delivery.Address || delivery.address || '',
        delivery.city || '',
        delivery.state || '',
        delivery.postcode || ''
      ].filter(Boolean).join(', ');

      const rawEnquiryType = body.enquiryType || 'Other';
      const validCategories = [
        'Incorrect Address: Incomplete', 'Incorrect Address: No Address', 'Incorrect Address: P.O. Box',
        'Address: Unserviced Remote Area', 'Address: Receiver No Longer at Address', 'Missorted',
        'Address: Not Safe to Leave - Re-delivery Organised', 'Alternate Delivery Point / Post Office',
        'Alternative Delivery Point', 'Delivered to Incorrect Address', 'Dispute of Delivery',
        'Check Address (Incorrect Address)', 'Check Address (Other)', 'Check Address (PO/Parcel Locker)',
        'Check Address (Receiver Unknown)', 'Delayed Item', 'Delayed +1 Day', 'Delayed +2 Days',
        'Delayed >2 Days', 'Damaged Item', 'Lost Item', 'Other'
      ];
      const category = validCategories.includes(rawEnquiryType) ? rawEnquiryType : 'Other';

      const email = (company.email || '').trim();
      const phone = (company.phone || '').trim();
      const source = email ? 'Email' : (phone ? 'Phone' : 'Email');

      let notes = body.description || body.notes || 'No description provided.';
      if (notes.length < 10) {
        notes = `${notes} (Submitted via API)`;
      }

      dataToValidate = {
        ...body,
        trackingIdentifier: codes[0] || 'N/A',
        issueCategory: [category],
        enquirySource: source,
        enquirerName: enquirerFullName,
        notes: notes,
        customerName: company.name || '',
        receiverDetails: {
          name: deliveryFullName,
          address: deliveryAddressParts || 'No delivery address provided'
        },
        senderDetails: {
          name: company.name || '',
          address: ''
        },
        attachments: [],
        enquiryType: rawEnquiryType,
        raisedBy: 'Receiver',
        priority: 'Standard',
        description: notes,
        customerCompany: body.customerCompany || company.name || 'Unknown Company',
        customerAccountNumber: body.customerAccountNumber || company.accountNumber || 'N/A',
        receiverName: body.receiverName || deliveryFullName || 'Unknown Recipient',
        receiverAddress: body.receiverAddress || deliveryAddressParts || 'No delivery address provided',
        source: body.source || (source === 'Phone' ? 'Phone' : 'Email'),
        assignedUser: body.assignedUser || 'Kaley Drummond'
      };

      if (email) {
        dataToValidate.enquirerEmail = email;
      }
      if (phone) {
        dataToValidate.enquirerPhone = phone;
      }
    }

    // Auto-enrich package/customer details if trackingIdentifier is provided (e.g. from API calls)
    let trackingId = dataToValidate.trackingIdentifier;
    if (trackingId && trackingId !== 'N/A') {
      try {
        const packagesRef = db.collection('packages');
        const byCode = await packagesRef.where('code', '==', trackingId).limit(1).get();
        const byOrder = await packagesRef.where('order_number', '==', trackingId).limit(1).get();
        const byConnote = await packagesRef.where('connote_numbers', 'array-contains', trackingId).limit(1).get();
        
        let pkgDoc = byCode.docs[0] || byOrder.docs[0] || byConnote.docs[0];
        if (pkgDoc) {
          const pkgData = pkgDoc.data();
          
          let customerName = pkgData.customer_name || '';
          let customerAccountNumber = '';
          
          let customerNsId = null;
          if (pkgData.scans && Array.isArray(pkgData.scans) && pkgData.scans.length > 0) {
            const scanWithNsId = pkgData.scans.find((s: any) => s.customer_ns_id);
            if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id;
          }
          
          if (customerNsId) {
            const companySnap = await db.collection('companies').where('internalid', 'in', [String(customerNsId), Number(customerNsId)]).limit(1).get();
            if (!companySnap.empty) {
              const compData = companySnap.docs[0].data();
              customerName = compData.companyName || customerName;
              customerAccountNumber = compData.customerEntityId || compData.entityId || String(customerNsId);
            }
          }
          
          const latestScan = pkgData.scans && pkgData.scans.length > 0 ? pkgData.scans[pkgData.scans.length - 1] : null;
          const receiverName = latestScan?.receiver_name || 'Unknown Recipient';
          const receiverAddress = [
            latestScan?.address1,
            latestScan?.address2,
            latestScan?.receiver_suburb,
            latestScan?.state,
            latestScan?.post_code
          ].filter(Boolean).join(', ') || 'No delivery address provided';

          const connoteNumber = pkgData.connote_number || (pkgData.scans && pkgData.scans.length > 0 ? pkgData.scans[pkgData.scans.length - 1].connote_number : '');
          if (connoteNumber) {
            dataToValidate.connoteNumber = connoteNumber;
          }
          if (pkgData.service_type && !dataToValidate.serviceType) {
            dataToValidate.serviceType = pkgData.service_type;
          }

          if (!dataToValidate.customerCompany || dataToValidate.customerCompany === 'Unknown Company') {
            dataToValidate.customerCompany = customerName || 'Unknown Company';
          }
          if (!dataToValidate.customerAccountNumber || dataToValidate.customerAccountNumber === 'N/A') {
            dataToValidate.customerAccountNumber = customerAccountNumber || 'N/A';
          }
          if (!dataToValidate.receiverName || dataToValidate.receiverName === 'Unknown Recipient') {
            dataToValidate.receiverName = receiverName;
          }
          if (!dataToValidate.receiverAddress || dataToValidate.receiverAddress === 'No delivery address provided') {
            dataToValidate.receiverAddress = receiverAddress;
          }
          if (!dataToValidate.receiverDetails) {
            dataToValidate.receiverDetails = {
              name: receiverName,
              address: receiverAddress
            };
          }
          if (!dataToValidate.senderDetails) {
            dataToValidate.senderDetails = {
              name: customerName || 'Unknown Sender',
              address: ''
            };
          }
        }
      } catch (err) {
        console.error('Error auto-enriching ticket from package:', err);
      }
    }

    const isApiCreation = 'codes' in body || 'delivery' in body || 'carrier_tracking_numbers' in body || 'receiver' in body;

    if (isApiCreation) {
      dataToValidate.assignedUser = 'unassigned';
    } else if (!dataToValidate.assignedUser || dataToValidate.assignedUser === 'unassigned') {
      dataToValidate.assignedUser = 'Kaley Drummond';
    }

    const validatedData = TicketFormSchema.parse(dataToValidate);

    const ticketsRef = db.collection('tickets');
    
    const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let ticketSuffix = '';
    for (let i = 0; i < 6; i++) {
      ticketSuffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const ticketNumber = `MP-${ticketSuffix}`;
    
    const isWebsiteSubmission = isApiCreation || validatedData.source === 'Website';

    const docRef = await ticketsRef.add({
      ...validatedData,
      ticketNumber,
      createdAt: FieldValue.serverTimestamp(),
      status: 'Open',
      source: isWebsiteSubmission ? 'Website' : (validatedData.source || 'CRM'),
      createdViaWebsiteApi: isWebsiteSubmission,
      createdBy: isWebsiteSubmission ? 'website' : (validatedData.createdBy || null),
      createdByName: isWebsiteSubmission ? 'Website' : (validatedData.createdByName || 'CRM Staff'),
    });

    // Send welcome/confirmation email if created via website API
    if (isWebsiteSubmission) {
      const recipient = validatedData.customerEmail;
      if (recipient) {
        try {
          const customerName = validatedData.customerContactName || validatedData.enquirerName || 'Customer';
          const enquiryType = Array.isArray(validatedData.enquiryType) 
            ? validatedData.enquiryType[0] 
            : (validatedData.enquiryType || 'General Enquiry');
          const barcode = validatedData.trackingIdentifier || 'N/A';
          const displayTicketId = ticketNumber || docRef.id;

          const subject = `We've received your enquiry — ${displayTicketId}`;
          const firstName = customerName ? customerName.trim().split(' ')[0] : 'Customer';
          const html = `
            <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e1e8ed; padding: 20px; border-radius: 8px;">
              <p>Hi ${firstName},</p>
              <p>Thanks for getting in touch. We've logged your enquiry about consignment <strong>${barcode || 'N/A'}</strong> and our support team is on it.</p>
              
              <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background-color: #f8f9fa; border-radius: 6px; overflow: hidden;">
                <tr>
                  <td style="padding: 10px 15px; border-bottom: 1px solid #dee2e6; font-weight: bold; width: 140px;">Your reference:</td>
                  <td style="padding: 10px 15px; border-bottom: 1px solid #dee2e6;">${displayTicketId}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 15px; font-weight: bold;">Enquiry type:</td>
                  <td style="padding: 10px 15px;">${enquiryType || 'General Enquiry'}</td>
                </tr>
              </table>

              <p>A team member will review and be in touch within 48 hours. You don't need to do anything — we'll keep you posted here.</p>
              
              <p style="margin-top: 25px; font-size: 13px; color: #666; border-top: 1px solid #dee2e6; padding-top: 15px;">
                Need us sooner? Call <strong>1300 65 65 95</strong>, Mon–Fri 9am–5pm AEST.<br>
                <strong>— MailPlus Support</strong>
              </p>
            </div>
          `;

          await sendPhysicalEmail({
            to: recipient,
            subject,
            html,
            customFrom: 'tracking@mailplus.com.au',
            ticketId: docRef.id
          });
          console.log(`[Tickets API] Sent confirmation email to ${recipient} for ticket ${displayTicketId}`);

          // Send internal notification email with all details
          const internalSubject = `New Ticket Created via Web API — ${displayTicketId} (${barcode})`;
          const ticketUrl = `https://prospectplus.com.au/admin/tickets/${docRef.id}`;
          const internalHtml = `
            <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <tr>
                <td align="center">
                  <table cellpadding="0" cellspacing="0" border="0" width="600" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
                    <!-- Brand Banner -->
                    <tr>
                      <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
                        <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
                      </td>
                    </tr>
                    <!-- Main Body Content -->
                    <tr>
                      <td style="padding: 30px 25px; color: #2d3748;">
                        <h2 style="margin-top: 0; margin-bottom: 20px; font-size: 20px; color: #095c7b; font-weight: 700;">New Web API Ticket</h2>
                        <p style="margin-top: 0; margin-bottom: 20px; font-size: 14px; line-height: 1.6; color: #4a5568;">
                          A new ticket has been submitted via the website/API and is currently <strong>Unassigned</strong>. Please review the details below:
                        </p>
                        
                        <!-- Details Grid Table -->
                        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom: 25px; border-collapse: collapse;">
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td width="150" style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Ticket Number:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c; font-family: monospace; font-weight: bold;">${displayTicketId}</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Barcode/Ref:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c; font-family: monospace;">${barcode}</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Enquiry Type:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;">${enquiryType}</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Source:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;">Website (API)</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Customer:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;">${validatedData.customerCompany || '—'} (${validatedData.customerAccountNumber || 'N/A'})</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Enquirer Name:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;">${validatedData.enquirerName || '—'}</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Enquirer Email:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;"><a href="mailto:${validatedData.enquirerEmail || ''}" style="color: #095c7b; text-decoration: underline;">${validatedData.enquirerEmail || '—'}</a></td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Enquirer Phone:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;">${validatedData.enquirerPhone || '—'}</td>
                          </tr>
                          <tr style="border-bottom: 1px solid #edf2f7;">
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Receiver:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c;">${validatedData.receiverName || '—'}<br />${validatedData.receiverAddress || '—'}</td>
                          </tr>
                          <tr>
                            <td style="padding: 10px 0; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Description:</td>
                            <td style="padding: 10px 0; font-size: 13px; color: #1a202c; white-space: pre-wrap; line-height: 1.5;">${validatedData.description || '—'}</td>
                          </tr>
                        </table>

                        <!-- CTA Button -->
                        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top: 10px; margin-bottom: 10px;">
                          <tr>
                            <td align="center">
                              <a href="${ticketUrl}" target="_blank" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; padding: 12px 24px; font-size: 14px; font-weight: bold; border-radius: 6px; border: 1px solid #095c7b; text-align: center;">View Ticket in ProspectPlus</a>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                    <!-- Standard Legal/Brand Footer -->
                    <tr>
                      <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; line-height: 1.5;">
                        <p style="margin: 0 0 6px; font-size: 12px;">
                          <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
                        </p>
                        <p style="margin: 0 0 15px; font-size: 12px;">
                          Powered by MailPlus Australia
                        </p>
                        <p style="margin: 0; font-size: 11px; color: #a0aec0;">
                          &copy; 2026 MailPlus. All rights reserved.
                        </p>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          `;

          await sendPhysicalEmail({
            to: 'tracking@mailplus.com.au',
            subject: internalSubject,
            html: internalHtml,
            customFrom: 'customerservice@mailplus.com.au',
            ticketId: docRef.id
          });
          console.log(`[Tickets API] Sent notification email to tracking@mailplus.com.au for ticket ${displayTicketId}`);
        } catch (emailErr) {
          console.error('[Tickets API] Failed to send ticket created email:', emailErr);
        }
      } else {
        console.warn(`[Tickets API] Ticket ${docRef.id} created without customerEmail. Skipping email trigger.`);
      }
    }

    // Create follow-up task if assigned user and date are specified
    if (validatedData.assignedUser && validatedData.assignedUser !== 'unassigned' && validatedData.followUpDate) {
      const taskRef = db.collection('tickets').doc(docRef.id).collection('tasks');
      await taskRef.add({
        title: `Ticket Follow-up: ${validatedData.enquiryType} - ${validatedData.trackingIdentifier}`,
        dueDate: validatedData.followUpDate,
        author: 'System',
        dialerAssigned: validatedData.assignedUser,
        isCompleted: false,
        createdAt: new Date().toISOString()
      });
    }

    // Save Customer Tier back to companies or leads level if companyId is provided
    if (body.companyId && validatedData.customerTier) {
      try {
        const companyRef = db.collection('companies').doc(body.companyId);
        await companyRef.update({
          customerTier: validatedData.customerTier,
          tier: validatedData.customerTier
        });
      } catch (err) {
        try {
          const leadRef = db.collection('leads').doc(body.companyId);
          await leadRef.update({
            customerTier: validatedData.customerTier,
            tier: validatedData.customerTier
          });
        } catch (e) {
          console.error("Failed to update customer/lead tier:", e);
        }
      }
    }

    return NextResponse.json({
      success: true,
      ticketId: docRef.id,
      ticketNumber: ticketNumber,
      message: 'Ticket created successfully'
    }, { status: 201, headers: corsHeaders });

  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({
        success: false,
        error: 'Validation failed',
        details: error.errors
      }, { status: 400, headers: corsHeaders });
    }
    
    console.error('Error creating ticket:', error);
    return NextResponse.json({
      success: false,
      error: 'Internal server error'
    }, { status: 500, headers: corsHeaders });
  }
}

