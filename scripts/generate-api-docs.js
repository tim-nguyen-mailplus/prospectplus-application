const fs = require('fs');
const path = require('path');
const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  HeadingLevel,
  AlignmentType,
  BorderStyle,
  ShadingType,
  convertInchesToTwip
} = require('docx');

const NAVY = '095C7B';
const TEAL = '0D9488';
const DARK_SLATE = '1E293B';
const MUTED_GRAY = '64748B';
const LIGHT_BG = 'F8FAFC';
const CODE_BG = 'F1F5F9';
const WHITE = 'FFFFFF';
const BORDER_COLOR = 'CBD5E1';

const thinBorder = {
  style: BorderStyle.SINGLE,
  size: 1,
  color: BORDER_COLOR
};

const cellBorders = {
  top: thinBorder,
  bottom: thinBorder,
  left: thinBorder,
  right: thinBorder
};

function createTitle(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 240, after: 120 },
    children: [
      new TextRun({ text, bold: true, size: 44, color: NAVY, font: 'Segoe UI' })
    ]
  });
}

function createSubtitle(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 300 },
    children: [
      new TextRun({ text, italics: true, size: 24, color: MUTED_GRAY, font: 'Segoe UI' })
    ]
  });
}

function createHeading1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 140 },
    children: [
      new TextRun({ text, bold: true, size: 30, color: NAVY, font: 'Segoe UI' })
    ]
  });
}

function createHeading2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 100 },
    children: [
      new TextRun({ text, bold: true, size: 24, color: TEAL, font: 'Segoe UI' })
    ]
  });
}

function createHeading3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({ text, bold: true, size: 21, color: DARK_SLATE, font: 'Segoe UI' })
    ]
  });
}

function createBody(text, options = {}) {
  return new Paragraph({
    spacing: { before: 50, after: 70 },
    children: [
      new TextRun({
        text,
        size: 20,
        color: options.color || DARK_SLATE,
        bold: !!options.bold,
        italics: !!options.italics,
        font: 'Segoe UI'
      })
    ]
  });
}

function createCallout(title, text) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: {
              left: { style: BorderStyle.SINGLE, size: 24, color: NAVY },
              top: BorderStyle.NONE,
              bottom: BorderStyle.NONE,
              right: BorderStyle.NONE
            },
            shading: { type: ShadingType.CLEAR, fill: LIGHT_BG },
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: `${title}: `, bold: true, color: NAVY, size: 20, font: 'Segoe UI' }),
                  new TextRun({ text, color: DARK_SLATE, size: 20, font: 'Segoe UI' })
                ]
              })
            ]
          })
        ]
      })
    ]
  });
}

function createCodeBlock(code) {
  const lines = code.trim().split('\n');
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: cellBorders,
            shading: { type: ShadingType.CLEAR, fill: CODE_BG },
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: lines.map(line => new Paragraph({
              spacing: { before: 14, after: 14 },
              children: [
                new TextRun({
                  text: line,
                  size: 17,
                  font: 'Consolas',
                  color: '0F172A'
                })
              ]
            }))
          })
        ]
      })
    ]
  });
}

function createExampleRequest(method, endpoint, body) {
  let headerText = `${method} ${endpoint} HTTP/1.1\nHost: prospectplus.mailplus.com.au\nx-api-key: YOUR_PROSPECTPLUS_API_KEY\nContent-Type: application/json`;
  if (body) {
    headerText += `\n\n${typeof body === 'string' ? body : JSON.stringify(body, null, 2)}`;
  }
  return [
    createBody('Example Request:', { bold: true, color: NAVY }),
    createCodeBlock(headerText)
  ];
}

function createExampleResponse(statusCode, statusText, body) {
  let resText = `HTTP/1.1 ${statusCode} ${statusText}\nContent-Type: application/json`;
  if (body) {
    resText += `\n\n${typeof body === 'string' ? body : JSON.stringify(body, null, 2)}`;
  }
  return [
    createBody(`Example Response (${statusCode} ${statusText}):`, { bold: true, color: TEAL }),
    createCodeBlock(resText)
  ];
}

function createApiHeaderTable(method, path, auth = 'X-API-KEY') {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 18, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: NAVY },
            borders: cellBorders,
            margins: { top: 70, bottom: 70, left: 90, right: 90 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: method, bold: true, color: WHITE, size: 19, font: 'Segoe UI' })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: 62, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: 'E2E8F0' },
            borders: cellBorders,
            margins: { top: 70, bottom: 70, left: 90, right: 90 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: path, bold: true, color: DARK_SLATE, size: 19, font: 'Consolas' })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: 20, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: 'CBD5E1' },
            borders: cellBorders,
            margins: { top: 70, bottom: 70, left: 90, right: 90 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: `Auth: ${auth}`, size: 17, color: DARK_SLATE, font: 'Segoe UI' })
                ]
              })
            ]
          })
        ]
      })
    ]
  });
}

function createFieldTable(headers, rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: headers.map((h) => new TableCell({
          shading: { type: ShadingType.CLEAR, fill: NAVY },
          borders: cellBorders,
          margins: { top: 70, bottom: 70, left: 90, right: 90 },
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: h, bold: true, color: WHITE, size: 18, font: 'Segoe UI' })
              ]
            })
          ]
        }))
      }),
      ...rows.map((row, rIdx) => new TableRow({
        children: row.map((cellText, cIdx) => new TableCell({
          shading: { type: ShadingType.CLEAR, fill: rIdx % 2 === 0 ? WHITE : LIGHT_BG },
          borders: cellBorders,
          margins: { top: 50, bottom: 50, left: 90, right: 90 },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: cellText,
                  size: 17,
                  font: cIdx === 0 ? 'Consolas' : 'Segoe UI',
                  color: DARK_SLATE,
                  bold: cIdx === 0
                })
              ]
            })
          ]
        }))
      }))
    ]
  });
}

async function buildDocument() {
  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: convertInchesToTwip(0.7),
              right: convertInchesToTwip(0.7),
              bottom: convertInchesToTwip(0.7),
              left: convertInchesToTwip(0.7)
            }
          }
        },
        children: [
          createTitle('MailPlus ProspectPlus CRM'),
          createSubtitle('External Systems Integration & REST API Reference Guide'),

          createCallout('Audience & Scope', 'This document specifies all RESTful endpoints in ProspectPlus CRM for NetSuite, ERPs, customer portals, billing gateways, telephony platforms, and logistics management systems. It details all 9 core entities and includes an exhaustive request and response object example for every API.'),

          createHeading1('1. Architecture & Security Standards'),
          createHeading2('1.1 Base URL & Environment Configuration'),
          createBody('All external APIs are accessible on the ProspectPlus application domain. Both versioned (/api/v1/...) and standard unversioned (/api/...) endpoint paths are supported.'),
          createCodeBlock(`Production Base URL: https://prospectplus.mailplus.com.au\nSandbox / UAT Base URL: https://prospectplus-dev.web.app`),

          createHeading2('1.2 Authentication Methods'),
          createBody('All external endpoints validate caller credentials using one of the following methods:'),
          createFieldTable(
            ['Method', 'Header / Parameter', 'Example', 'Description'],
            [
              ['Header (Recommended)', 'x-api-key', 'x-api-key: <PROSPECTPLUS_API_KEY>', 'Standard server-to-server API key authentication for NetSuite.'],
              ['Bearer Token', 'Authorization', 'Authorization: Bearer <API_KEY_OR_TOKEN>', 'Supports API key or verified Firebase Auth ID Token.'],
              ['URL Parameter', 'api_key', '?api_key=<PROSPECTPLUS_API_KEY>', 'Supported for webhooks where custom headers cannot be set.']
            ]
          ),

          createHeading2('1.3 Dual-Collection Architecture & Auto-Resolution'),
          createBody('ProspectPlus stores active/won customer accounts in the companies collection and prospecting accounts in the leads collection. All APIs performing account lookups automatically resolve records across both collections, supporting:'),
          createBody('• Firestore Document ID (e.g. "mp_comp_1002")\n• NetSuite Internal ID (e.g. 142981 or "142981")\n• ProspectPlus Public Code (e.g. "MPX8Y2A")\n• NetSuite Entity ID (e.g. "CUST1024")'),

          // SECTION 2: EXHAUSTIVE FIELD DICTIONARY
          createHeading1('2. Exhaustive Data Dictionary (Companies & Leads Collections)'),
          createBody('The following dictionary defines the primary fields available across the companies and leads collections:'),

          createHeading2('2.1 Primary Identifiers & External ERP Keys'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['id', 'string', 'Firestore Document ID (generated automatically if omitted).'],
              ['prospectPlusId', 'string', 'MailPlus human-readable reference code (e.g. "MPA9X2Z"). Auto-generated if omitted.'],
              ['internalid / internalId / netsuiteId', 'string | number', 'NetSuite Internal Customer ID (e.g. 204918). Primary cross-system sync key.'],
              ['entityId / customerEntityId', 'string', 'NetSuite Customer Code / Entity ID (e.g. "CUST-9014").'],
              ['salesRecordInternalId', 'string', 'NetSuite Sales Order or Opportunity internal record ID.'],
              ['commRegId', 'string', 'Commercial registration / legal agreement ID.']
            ]
          ),

          createHeading2('2.2 Master Data, Status & Communications'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['companyName', 'string', 'Official trading or legal company name (Required for create).'],
              ['abn', 'string', 'Australian Business Number (11 numeric digits).'],
              ['websiteUrl', 'string', 'Company website URL (e.g. "https://apexdist.com.au").'],
              ['industryCategory', 'string', 'High-level sector (e.g. "Manufacturing", "Retail", "Healthcare").'],
              ['status', 'string', 'Lifecycle stage: "New", "Attempting Contact", "Qualified", "Won", "Customer", "Lost".'],
              ['customerStatus', 'string', 'Operational customer state: "Customer", "Active", "Inactive".'],
              ['customerPhone', 'string', 'Primary business phone number (e.g. "02 9876 5432").'],
              ['customerServiceEmail', 'string', 'Primary email for customer service, shipping dispatches, and notifications.']
            ]
          ),

          createHeading2('2.3 Addresses & Territory'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['address', 'object', 'Physical site address: { street, city, state, zip, lat, lng }.'],
              ['postalAddress', 'object', 'Billing / postal address: { street, city, state, zip, country }.'],
              ['franchisee_id', 'string', 'MailPlus Franchisee internal ID number (e.g. "104").'],
              ['franchisee', 'string', 'Territory name (e.g. "Sydney City Core").']
            ]
          ),

          createHeading2('2.4 Commercial Terms & Services'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['accountType', 'string', 'Account tier: "Standard", "BAU", "J2", "Corporate / Multisite", "Secure Cash".'],
              ['customerInvoiceTerms', 'string', 'Commercial credit terms (e.g. "Net 14", "Net 30", "COD").'],
              ['mpexInvoicingCycle', 'string', 'Invoicing cadence: "Monthly", "Fortnightly", "Weekly".'],
              ['creditLimit', 'number', 'Approved credit limit amount in AUD.'],
              ['services', 'array', 'List of active service objects: [{ name, rate, frequency, quantity, startDate }].']
            ]
          ),

          // SECTION 3: COMPREHENSIVE API CATALOG WITH REQUEST & RESPONSE OBJECTS
          createHeading1('3. Core API Endpoint Catalog & Request / Response Specifications'),

          // 3.1 COMPANY / LEAD DETAILS
          createHeading2('3.1 Company & Lead Details'),

          createHeading3('Endpoint 3.1.1: Create Customer Company (POST /api/v1/companies)'),
          createApiHeaderTable('POST', '/api/v1/companies', 'x-api-key'),
          createBody('Creates an active customer record directly in the companies collection. Auto-generates prospectPlusId, computes search keywords, and creates activity logs.'),
          ...createExampleRequest('POST', '/api/v1/companies', {
            companyName: 'Apex Distribution Pty Ltd',
            internalid: '204819',
            entityId: 'CUST-4091',
            abn: '51824753556',
            status: 'Won',
            customerStatus: 'Customer',
            accountType: 'BAU',
            customerPhone: '02 9876 5432',
            customerServiceEmail: 'dispatch@apexdist.com.au',
            franchisee_id: '104',
            franchisee: 'Sydney City Core',
            salesRepAssigned: 'Michael Chang',
            customerInvoiceTerms: 'Net 14',
            mpexInvoicingCycle: 'Monthly',
            address: {
              street: '14 Market Street',
              city: 'Sydney',
              state: 'NSW',
              zip: '2000'
            },
            postalAddress: {
              street: 'PO Box 450',
              city: 'Sydney',
              state: 'NSW',
              zip: '2001'
            },
            allowUpsert: true
          }),
          ...createExampleResponse(201, 'Created', {
            success: true,
            id: '204819',
            prospectPlusId: 'MPX8Y2A',
            message: 'Company created successfully.',
            company: {
              id: '204819',
              companyName: 'Apex Distribution Pty Ltd',
              internalid: '204819',
              entityId: 'CUST-4091',
              status: 'Won',
              customerStatus: 'Customer',
              prospectPlusId: 'MPX8Y2A',
              customerPhone: '02 9876 5432',
              customerServiceEmail: 'dispatch@apexdist.com.au',
              franchisee_id: '104',
              franchisee: 'Sydney City Core',
              updatedAt: '2026-11-16T12:00:00.000Z'
            }
          }),

          createHeading3('Endpoint 3.1.2: Retrieve Company Details (GET /api/v1/companies/[id])'),
          createApiHeaderTable('GET', '/api/v1/companies/[id]', 'x-api-key'),
          createBody('Fetches company or lead master data, contacts subcollection, and secondary addresses by document ID, NetSuite internalid, or prospectPlusId.'),
          ...createExampleRequest('GET', '/api/v1/companies/204819', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: '204819',
            collection: 'companies',
            company: {
              id: '204819',
              companyName: 'Apex Distribution Pty Ltd',
              internalid: '204819',
              entityId: 'CUST-4091',
              prospectPlusId: 'MPX8Y2A',
              customerStatus: 'Customer',
              customerPhone: '02 9876 5432',
              customerServiceEmail: 'dispatch@apexdist.com.au',
              franchisee_id: '104',
              franchisee: 'Sydney City Core',
              contacts: [
                {
                  id: 'contact-1',
                  name: 'Sarah Jenkins',
                  email: 'sarah.j@apexdist.com.au',
                  phone: '0412 345 678',
                  title: 'Office Administrator',
                  isPrimary: true
                }
              ],
              additionalAddresses: []
            }
          }),

          createHeading3('Endpoint 3.1.3: Update Company Details (PATCH /api/v1/companies/[id])'),
          createApiHeaderTable('PATCH', '/api/v1/companies/[id]', 'x-api-key'),
          createBody('Partially updates fields on an existing company record in companies (or leads as fallback).'),
          ...createExampleRequest('PATCH', '/api/v1/companies/204819', {
            customerPhone: '02 9876 9999',
            customerInvoiceTerms: 'Net 30',
            creditLimit: 7500,
            status: 'Won'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: '204819',
            collection: 'companies',
            message: 'Company updated successfully.'
          }),

          createHeading3('Endpoint 3.1.4: Create Sales Lead (POST /api/leads)'),
          createApiHeaderTable('POST', '/api/leads', 'x-api-key'),
          createBody('Creates a new sales opportunity lead in the leads collection. Auto-generates prospectPlusId and syncs to NetSuite.'),
          ...createExampleRequest('POST', '/api/leads', {
            companyName: 'Bright Horizons Logistics',
            customerPhone: '03 9123 4567',
            customerServiceEmail: 'ops@brighthorizons.com.au',
            street: '45 Collins Street',
            city: 'Melbourne',
            state: 'VIC',
            zip: '3000',
            source: 'Website Inbound',
            interestedIn: 'PO Box Collections & Parcels',
            weeklyParcels: '20-50'
          }),
          ...createExampleResponse(201, 'Created', {
            success: true,
            id: 'lead_vic_9021',
            prospectPlusId: 'MPB7K9L',
            message: 'Lead created successfully.'
          }),

          createHeading3('Endpoint 3.1.5: Update Sales Lead (PATCH /api/leads/[id])'),
          createApiHeaderTable('PATCH', '/api/leads/[id]', 'x-api-key'),
          createBody('Updates fields on an active lead document in the leads collection.'),
          ...createExampleRequest('PATCH', '/api/leads/lead_vic_9021', {
            netsuiteLeadStatus: 'Qualified',
            bucket: 'account_manager',
            accountManagerAssigned: "Kerry O'Neill"
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: 'lead_vic_9021',
            message: 'Lead updated successfully.'
          }),

          // 3.2 INVOICES
          createHeading2('3.2 Invoices & Accounts Receivable'),

          createHeading3('Endpoint 3.2.1: Upsert Customer Invoice (POST /api/v1/companies/[id]/invoices)'),
          createApiHeaderTable('POST', '/api/v1/companies/[id]/invoices', 'x-api-key'),
          createBody('Creates or updates an invoice under companies/{id}/invoices. Automatically generates linked franchisee bills and GL ledger journals.'),
          ...createExampleRequest('POST', '/api/v1/companies/204819/invoices', {
            invoiceNum: 'INV-109284',
            invoiceInternalID: '847291',
            totalAmount: 286.00,
            amountRemaining: 0.00,
            status: 'Paid In Full',
            tranDate: '2026-11-01',
            dueDate: '2026-11-15',
            items: [
              {
                item: 'AMPO',
                description: 'AM Mail Pickup from Post Office',
                quantity: 20,
                rate: 13.00,
                amount: 260.00
              }
            ]
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Invoice processed successfully',
            id: '847291',
            companyDocId: '204819'
          }),

          createHeading3('Endpoint 3.2.2: Update Specific Invoice (PATCH /api/v1/companies/[id]/invoices/[invoiceId])'),
          createApiHeaderTable('PATCH', '/api/v1/companies/[id]/invoices/[invoiceId]', 'x-api-key'),
          createBody('Updates payment balance or line items of a specific invoice transaction.'),
          ...createExampleRequest('PATCH', '/api/v1/companies/204819/invoices/847291', {
            status: 'Paid In Full',
            amountRemaining: 0.00,
            paidDate: '2026-11-10'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Invoice updated successfully',
            id: '847291'
          }),

          createHeading3('Endpoint 3.2.3: Delete Invoice (DELETE /api/v1/companies/[id]/invoices/[invoiceId])'),
          createApiHeaderTable('DELETE', '/api/v1/companies/[id]/invoices/[invoiceId]', 'x-api-key'),
          createBody('Deletes invoice and reverses linked franchisee bill and GL journal entries.'),
          ...createExampleRequest('DELETE', '/api/v1/companies/204819/invoices/847291', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Invoice "847291" deleted successfully.',
            invoiceId: '847291',
            deletedCount: 1
          }),

          // 3.3 NOTES
          createHeading2('3.3 Company & Lead Notes (Call & Activity Memos)'),

          createHeading3('Endpoint 3.3.1: Add Note (POST /api/v1/companies/[id]/notes)'),
          createApiHeaderTable('POST', '/api/v1/companies/[id]/notes', 'x-api-key'),
          createBody('Attaches an activity memo or telephony transcript to companies/{id}/notes or leads/{id}/notes.'),
          ...createExampleRequest('POST', '/api/v1/companies/204819/notes', {
            title: 'Delivery Window Update',
            content: 'Customer requested morning sweeps between 08:30 and 09:15 AM due to mailroom closing early.',
            author: 'NetSuite Memo Sync',
            type: 'Note'
          }),
          ...createExampleResponse(201, 'Created', {
            success: true,
            id: 'note_def456',
            parentId: '204819',
            parentCollection: 'companies',
            message: 'Note created successfully.',
            note: {
              id: 'note_def456',
              title: 'Delivery Window Update',
              content: 'Customer requested morning sweeps between 08:30 and 09:15 AM due to mailroom closing early.',
              author: 'NetSuite Memo Sync',
              date: '2026-11-16T12:00:00.000Z',
              type: 'Note'
            }
          }),

          createHeading3('Endpoint 3.3.2: List Notes (GET /api/v1/companies/[id]/notes)'),
          createApiHeaderTable('GET', '/api/v1/companies/[id]/notes', 'x-api-key'),
          createBody('Returns notes in reverse chronological order for an account.'),
          ...createExampleRequest('GET', '/api/v1/companies/204819/notes', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            parentId: '204819',
            parentCollection: 'companies',
            count: 1,
            notes: [
              {
                id: 'note_def456',
                title: 'Delivery Window Update',
                content: 'Customer requested morning sweeps between 08:30 and 09:15 AM due to mailroom closing early.',
                author: 'NetSuite Memo Sync',
                date: '2026-11-16T12:00:00.000Z',
                type: 'Note'
              }
            ]
          }),

          createHeading3('Endpoint 3.3.3: Update Note (PATCH /api/v1/companies/[id]/notes/[noteId])'),
          createApiHeaderTable('PATCH', '/api/v1/companies/[id]/notes/[noteId]', 'x-api-key'),
          createBody('Modifies content, title, or outcome of an existing note.'),
          ...createExampleRequest('PATCH', '/api/v1/companies/204819/notes/note_def456', {
            content: 'Customer confirmed morning sweep window: 08:30 - 09:00 AM.',
            outcome: 'Confirmed with Operator'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: 'note_def456',
            parentId: '204819',
            message: 'Note updated successfully.'
          }),

          createHeading3('Endpoint 3.3.4: Delete Note (DELETE /api/v1/companies/[id]/notes/[noteId])'),
          createApiHeaderTable('DELETE', '/api/v1/companies/[id]/notes/[noteId]', 'x-api-key'),
          createBody('Removes a note from the subcollection.'),
          ...createExampleRequest('DELETE', '/api/v1/companies/204819/notes/note_def456', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: 'note_def456',
            parentId: '204819',
            message: 'Note deleted successfully.'
          }),

          // 3.4 ADDRESSES
          createHeading2('3.4 Company & Lead Addresses (Site & Billing)'),

          createHeading3('Endpoint 3.4.1: Update Billing Address (POST /api/companies/[id]/addresses - postal)'),
          createApiHeaderTable('POST', '/api/companies/[id]/addresses', 'x-api-key'),
          createBody('Updates the primary postal / billing address on the customer record.'),
          ...createExampleRequest('POST', '/api/companies/204819/addresses', {
            type: 'postal',
            address: {
              street: 'PO Box 450',
              city: 'Sydney',
              state: 'NSW',
              zip: '2001',
              country: 'Australia'
            }
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Postal address updated successfully.'
          }),

          createHeading3('Endpoint 3.4.2: Add Secondary Site Address (POST /api/companies/[id]/addresses - additional)'),
          createApiHeaderTable('POST', '/api/companies/[id]/addresses', 'x-api-key'),
          createBody('Registers a secondary pickup location or warehouse in the addresses subcollection.'),
          ...createExampleRequest('POST', '/api/companies/204819/addresses', {
            type: 'additional',
            tag: 'Secondary Warehouse Dock B',
            address: {
              street: '88 Commercial Road',
              city: 'Alexandria',
              state: 'NSW',
              zip: '2015',
              lat: -33.9102,
              lng: 151.1945,
              partnerLocationId: 'DEPOT-2015'
            }
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Additional address added successfully.',
            addressId: 'addr_sec_102'
          }),

          // 3.5 CONTACTS
          createHeading2('3.5 Company & Lead Contacts'),

          createHeading3('Endpoint 3.5.1: Create Contact (POST /api/v1/contacts)'),
          createApiHeaderTable('POST', '/api/v1/contacts', 'x-api-key'),
          createBody('Adds a contact to companies/{id}/contacts or leads/{id}/contacts with primary contact constraint enforcement.'),
          ...createExampleRequest('POST', '/api/v1/contacts', {
            parentId: '204819',
            name: 'Sarah Jenkins',
            email: 'sarah.j@apexdist.com.au',
            phone: '0412 345 678',
            title: 'Office Administrator',
            isPrimary: true,
            isAccountsPayable: false,
            accessToShipMate: 'yes'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: 'contact_sj_99',
            message: 'Contact created successfully.'
          }),

          createHeading3('Endpoint 3.5.2: Update Contact (PATCH /api/v1/contacts/[id])'),
          createApiHeaderTable('PATCH', '/api/v1/contacts/[id]', 'x-api-key'),
          createBody('Updates properties on an existing contact document.'),
          ...createExampleRequest('PATCH', '/api/v1/contacts/contact_sj_99', {
            parentId: '204819',
            phone: '0412 999 888',
            isAccountsPayable: true
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            id: 'contact_sj_99',
            message: 'Contact updated successfully.'
          }),

          // 3.6 SERVICES
          createHeading2('3.6 Company & Lead Services Schedule'),

          createHeading3('Endpoint 3.6.1: Upsert Service Schedule (POST /api/v1/companies/[id]/services)'),
          createApiHeaderTable('POST', '/api/v1/companies/[id]/services', 'x-api-key'),
          createBody('Adds or merges service offerings into the customer service contract and automatically recalculates MRR and ARR.'),
          ...createExampleRequest('POST', '/api/v1/companies/204819/services', {
            mode: 'merge',
            services: [
              {
                name: 'Pick up and Delivery from PO',
                rate: 13.50,
                frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
                quantity: 1
              },
              {
                name: 'Banking Run',
                rate: 15.00,
                frequency: 'Adhoc',
                quantity: 1
              }
            ]
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Services successfully updated for company.',
            services: [
              {
                name: 'Pick up and Delivery from PO',
                rate: 13.50,
                frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
                quantity: 1
              },
              {
                name: 'Banking Run',
                rate: 15.00,
                frequency: 'Adhoc',
                quantity: 1
              }
            ],
            mrr: 292.50,
            arr: 3510.00
          }),

          createHeading3('Endpoint 3.6.2: Replace Service Schedule (PUT /api/v1/companies/[id]/services)'),
          createApiHeaderTable('PUT', '/api/v1/companies/[id]/services', 'x-api-key'),
          createBody('Overwrites all contracted services with the provided list.'),
          ...createExampleRequest('PUT', '/api/v1/companies/204819/services', {
            services: [
              {
                name: 'Pick up and Delivery from PO',
                rate: 14.00,
                frequency: ['Mon', 'Wed', 'Fri'],
                quantity: 1
              }
            ]
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Services successfully replaced for company.',
            services: [
              {
                name: 'Pick up and Delivery from PO',
                rate: 14.00,
                frequency: ['Mon', 'Wed', 'Fri'],
                quantity: 1
              }
            ],
            mrr: 182.00,
            arr: 2184.00
          }),

          // 3.7 FRANCHISEES
          createHeading2('3.7 Franchisee Records'),

          createHeading3('Endpoint 3.7.1: Create or Upsert Franchisee (POST /api/v1/franchisees)'),
          createApiHeaderTable('POST', '/api/v1/franchisees', 'x-api-key'),
          createBody('Validates against FranchiseeSchema, provisions user accounts, and updates franchisees/{internalId}.'),
          ...createExampleRequest('POST', '/api/v1/franchisees', {
            internalId: '104',
            name: 'MailPlus Sydney Central',
            state: 'NSW',
            status: 'Active',
            adminFee: 5.5,
            marketingFee: 2.0,
            users: [
              {
                email: 'franchisee.syd@mailplus.com.au',
                firstName: 'David',
                lastName: 'Miller',
                phone: '0400 111 222'
              }
            ]
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Franchisee 104 processed successfully',
            internalId: '104',
            linkedUserIds: ['usr_dm_104']
          }),

          createHeading3('Endpoint 3.7.2: Partial Update Franchisee (PATCH /api/v1/franchisees/[internalId])'),
          createApiHeaderTable('PATCH', '/api/v1/franchisees/[internalId]', 'x-api-key'),
          createBody('Updates territory fee structures or attributes.'),
          ...createExampleRequest('PATCH', '/api/v1/franchisees/104', {
            adminFee: 5.0,
            status: 'Active'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Franchisee 104 updated successfully',
            internalId: '104'
          }),

          createHeading3('Endpoint 3.7.3: Bulk Ingest Franchisees (POST /api/franchisees/ingest)'),
          createApiHeaderTable('POST', '/api/franchisees/ingest', 'x-api-key'),
          createBody('Ingests a JSON array of franchisee objects in a single batch request.'),
          ...createExampleRequest('POST', '/api/franchisees/ingest', [
            {
              internalId: '104',
              name: 'MailPlus Sydney Central',
              state: 'NSW',
              status: 'Active'
            },
            {
              internalId: '105',
              name: 'MailPlus Parramatta',
              state: 'NSW',
              status: 'Active'
            }
          ]),
          ...createExampleResponse(200, 'OK', {
            success: true,
            total: 2,
            processed: 2,
            errors: []
          }),

          // 3.8 OPERATORS
          createHeading2('3.8 Operator (Driver) Records'),

          createHeading3('Endpoint 3.8.1: Create Operator (POST /api/v1/operators)'),
          createApiHeaderTable('POST', '/api/v1/operators', 'x-api-key'),
          createBody('Registers a new driver or run operator in operators collection.'),
          ...createExampleRequest('POST', '/api/v1/operators', {
            internalId: 'OP-302',
            name: 'Jason Briggs',
            email: 'jason.b@mailplusoperator.com.au',
            mobile: '0422 333 444',
            franchiseeId: '104',
            status: 'Active',
            roles: ['operator', 'driver']
          }),
          ...createExampleResponse(201, 'Created', {
            success: true,
            message: 'Operator created successfully',
            data: {
              internalId: 'OP-302',
              name: 'Jason Briggs',
              email: 'jason.b@mailplusoperator.com.au',
              mobile: '0422 333 444',
              franchiseeId: '104',
              status: 'Active'
            }
          }),

          createHeading3('Endpoint 3.8.2: Update Operator (PATCH /api/v1/operators/[internalId])'),
          createApiHeaderTable('PATCH', '/api/v1/operators/[internalId]', 'x-api-key'),
          createBody('Updates operator attributes or territory reassignment (PUT is also supported).'),
          ...createExampleRequest('PATCH', '/api/v1/operators/OP-302', {
            mobile: '0422 555 666',
            status: 'Active'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Operator updated successfully',
            data: {
              mobile: '0422 555 666',
              status: 'Active'
            }
          }),

          createHeading3('Endpoint 3.8.3: Delete Operator (DELETE /api/v1/operators/[internalId])'),
          createApiHeaderTable('DELETE', '/api/v1/operators/[internalId]', 'x-api-key'),
          createBody('Removes an operator record.'),
          ...createExampleRequest('DELETE', '/api/v1/operators/OP-302', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            message: 'Operator deleted successfully'
          }),

          createHeading3('Endpoint 3.8.4: Bulk Ingest Operators (POST /api/operators/ingest)'),
          createApiHeaderTable('POST', '/api/operators/ingest', 'x-api-key'),
          createBody('Batch ingests array of operator objects in atomic chunks.'),
          ...createExampleRequest('POST', '/api/operators/ingest', [
            {
              internalId: 'OP-302',
              name: 'Jason Briggs',
              email: 'jason.b@mailplusoperator.com.au',
              franchiseeId: '104'
            },
            {
              internalId: 'OP-303',
              name: 'Marcus Bell',
              email: 'marcus.b@mailplusoperator.com.au',
              franchiseeId: '104'
            }
          ]),
          ...createExampleResponse(200, 'OK', {
            success: true,
            total: 2,
            processedCount: 2,
            errors: []
          }),

          // 3.9 PARTNER LOCATIONS
          createHeading2('3.9 Partner Locations (Depots, AusPost LPOs & Hubs)'),

          createHeading3('Endpoint 3.9.1: List & Search Partner Locations (GET /api/v1/partner-locations)'),
          createApiHeaderTable('GET', '/api/v1/partner-locations', 'x-api-key'),
          createBody('Filters partner facilities by locationType, state, suburb, postCode, or text search.'),
          ...createExampleRequest('GET', '/api/v1/partner-locations?locationType=AusPost&state=NSW&limit=10', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            count: 1,
            locations: [
              {
                id: 'DEPOT-2067',
                internalId: 'DEPOT-2067',
                name: 'Chatswood Business Delivery Hub',
                locationType: 'AusPost',
                address1: '283 Victoria Avenue',
                suburb: 'Chatswood',
                state: 'NSW',
                postCode: '2067',
                phone: '02 9410 1234',
                siteAccessCode: 'GATE-B2'
              }
            ]
          }),

          createHeading3('Endpoint 3.9.2: Create Partner Location (POST /api/v1/partner-locations)'),
          createApiHeaderTable('POST', '/api/v1/partner-locations', 'x-api-key'),
          createBody('Registers a new hub, depot, or post office in partner_locations.'),
          ...createExampleRequest('POST', '/api/v1/partner-locations', {
            internalId: 'DEPOT-2067',
            name: 'Chatswood Business Delivery Hub',
            locationType: 'AusPost',
            address1: '283 Victoria Avenue',
            suburb: 'Chatswood',
            state: 'NSW',
            postCode: '2067',
            phone: '02 9410 1234',
            siteAccessCode: 'GATE-B2',
            allowUpsert: true
          }),
          ...createExampleResponse(201, 'Created', {
            success: true,
            internalId: 'DEPOT-2067',
            message: 'Partner location saved successfully.',
            data: {
              internalId: 'DEPOT-2067',
              name: 'Chatswood Business Delivery Hub',
              locationType: 'AusPost',
              address1: '283 Victoria Avenue',
              suburb: 'Chatswood',
              state: 'NSW',
              postCode: '2067',
              phone: '02 9410 1234',
              siteAccessCode: 'GATE-B2'
            }
          }),

          createHeading3('Endpoint 3.9.3: Retrieve Partner Location (GET /api/v1/partner-locations/[internalId])'),
          createApiHeaderTable('GET', '/api/v1/partner-locations/[internalId]', 'x-api-key'),
          createBody('Fetches a single partner location by its unique internalId.'),
          ...createExampleRequest('GET', '/api/v1/partner-locations/DEPOT-2067', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            partnerLocation: {
              id: 'DEPOT-2067',
              internalId: 'DEPOT-2067',
              name: 'Chatswood Business Delivery Hub',
              locationType: 'AusPost',
              address1: '283 Victoria Avenue',
              suburb: 'Chatswood',
              state: 'NSW',
              postCode: '2067',
              phone: '02 9410 1234',
              siteAccessCode: 'GATE-B2'
            }
          }),

          createHeading3('Endpoint 3.9.4: Update Partner Location (PATCH /api/v1/partner-locations/[internalId])'),
          createApiHeaderTable('PATCH', '/api/v1/partner-locations/[internalId]', 'x-api-key'),
          createBody('Updates location metadata or access codes (PUT is also supported).'),
          ...createExampleRequest('PATCH', '/api/v1/partner-locations/DEPOT-2067', {
            siteAccessCode: 'GATE-C4',
            phone: '02 9410 5678'
          }),
          ...createExampleResponse(200, 'OK', {
            success: true,
            internalId: 'DEPOT-2067',
            message: 'Partner location updated successfully.',
            data: {
              siteAccessCode: 'GATE-C4',
              phone: '02 9410 5678'
            }
          }),

          createHeading3('Endpoint 3.9.5: Delete Partner Location (DELETE /api/v1/partner-locations/[internalId])'),
          createApiHeaderTable('DELETE', '/api/v1/partner-locations/[internalId]', 'x-api-key'),
          createBody('Removes a partner location record.'),
          ...createExampleRequest('DELETE', '/api/v1/partner-locations/DEPOT-2067', null),
          ...createExampleResponse(200, 'OK', {
            success: true,
            internalId: 'DEPOT-2067',
            message: 'Partner location deleted successfully.'
          }),

          createHeading3('Endpoint 3.9.6: Bulk Ingest Partner Locations (POST /api/v1/partner-locations/ingest)'),
          createApiHeaderTable('POST', '/api/v1/partner-locations/ingest', 'x-api-key'),
          createBody('Ingests up to 500 partner locations in an efficient chunked batch transaction.'),
          ...createExampleRequest('POST', '/api/v1/partner-locations/ingest', [
            {
              internalId: 'DEPOT-2067',
              name: 'Chatswood Business Hub',
              locationType: 'AusPost',
              suburb: 'Chatswood',
              state: 'NSW',
              postCode: '2067'
            },
            {
              internalId: 'HUB-3000',
              name: 'Melbourne Central Depot',
              locationType: 'Depot',
              suburb: 'Melbourne',
              state: 'VIC',
              postCode: '3000'
            }
          ]),
          ...createExampleResponse(200, 'OK', {
            success: true,
            total: 2,
            processedCount: 2,
            errorCount: 0,
            message: 'Processed 2 of 2 partner locations.'
          }),

          // SECTION 4: HTTP STATUS CODES & ERRORS
          createHeading1('4. Standard Response Codes & Error Handling'),
          createFieldTable(
            ['Status Code', 'Meaning', 'Description'],
            [
              ['200 OK', 'Success', 'Resource updated, fetched, or deleted successfully.'],
              ['201 Created', 'Resource Created', 'New entity successfully created.'],
              ['207 Multi-Status', 'Partial Ingestion', 'Used in bulk ingest when some records failed validation.'],
              ['400 Bad Request', 'Validation Error', 'Missing required fields or invalid JSON payload format.'],
              ['401 Unauthorized', 'Authentication Failed', 'Missing or invalid x-api-key or Bearer token.'],
              ['404 Not Found', 'Resource Not Found', 'Target record ID does not exist in the database.'],
              ['409 Conflict', 'Duplicate Record', 'Record with internalId already exists without allowUpsert: true.'],
              ['500 Internal Error', 'Server Failure', 'Unexpected server error; contact MailPlus IT Operations.']
            ]
          ),

          createHeading2('Standard Error JSON Structure'),
          createCodeBlock(`{\n  "success": false,\n  "message": "Validation failed: companyName is required.",\n  "errors": [\n    {\n      "code": "invalid_type",\n      "expected": "string",\n      "received": "undefined",\n      "path": ["companyName"],\n      "message": "Required"\n    }\n  ]\n}`),

          // SECTION 5: NETSUITE INTEGRATION SAMPLE
          createHeading1('5. NetSuite SuiteScript 2.1 Integration Example'),
          createBody('Below is a production-ready SuiteScript 2.1 snippet demonstrating how a NetSuite UserEvent or Scheduled Script can push customer and invoice updates into ProspectPlus:'),
          createCodeBlock(`/**\n * @NApiVersion 2.1\n * @NScriptType UserEventScript\n */\ndefine(['N/https', 'N/log'], (https, log) => {\n  const PROSPECTPLUS_URL = 'https://prospectplus.mailplus.com.au/api/v1/companies';\n  const API_KEY = 'YOUR_PROSPECTPLUS_API_KEY';\n\n  function afterSubmit(context) {\n    const newRec = context.newRecord;\n    const internalId = newRec.id;\n    const companyName = newRec.getValue({ fieldId: 'companyname' });\n    const phone = newRec.getValue({ fieldId: 'phone' });\n    const email = newRec.getValue({ fieldId: 'email' });\n\n    const payload = {\n      internalid: String(internalId),\n      companyName: companyName,\n      customerPhone: phone,\n      customerServiceEmail: email,\n      allowUpsert: true\n    };\n\n    try {\n      const response = https.post({\n        url: PROSPECTPLUS_URL,\n        headers: {\n          'Content-Type': 'application/json',\n          'x-api-key': API_KEY\n        },\n        body: JSON.stringify(payload)\n      });\n      log.audit({ title: 'ProspectPlus Sync Success', details: response.body });\n    } catch (e) {\n      log.error({ title: 'ProspectPlus Sync Failed', details: e });\n    }\n  }\n\n  return { afterSubmit };\n});`)
        ]
      }
    ]
  });

  const outputPath = path.resolve(__dirname, '../ProspectPlus_External_APIs_Integration_Guide.docx');
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputPath, buffer);
  console.log(`Successfully generated document with Request/Response objects at: ${outputPath}`);
}

buildDocument().catch(err => {
  console.error('Failed to generate document:', err);
  process.exit(1);
});
