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
      new TextRun({
        text,
        bold: true,
        size: 48, // 24pt
        color: NAVY,
        font: 'Segoe UI'
      })
    ]
  });
}

function createSubtitle(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 360 },
    children: [
      new TextRun({
        text,
        italics: true,
        size: 26, // 13pt
        color: MUTED_GRAY,
        font: 'Segoe UI'
      })
    ]
  });
}

function createHeading1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 140 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 32, // 16pt
        color: NAVY,
        font: 'Segoe UI'
      })
    ]
  });
}

function createHeading2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 100 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 26, // 13pt
        color: TEAL,
        font: 'Segoe UI'
      })
    ]
  });
}

function createHeading3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 22, // 11pt
        color: DARK_SLATE,
        font: 'Segoe UI'
      })
    ]
  });
}

function createBody(text, options = {}) {
  return new Paragraph({
    spacing: { before: 60, after: 80 },
    children: [
      new TextRun({
        text,
        size: 20, // 10pt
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
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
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
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            children: lines.map(line => new Paragraph({
              spacing: { before: 20, after: 20 },
              children: [
                new TextRun({
                  text: line,
                  size: 18, // 9pt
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

function createApiHeaderTable(method, path, auth = 'X-API-KEY') {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 20, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: NAVY },
            borders: cellBorders,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: method, bold: true, color: WHITE, size: 20, font: 'Segoe UI' })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: 60, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: 'E2E8F0' },
            borders: cellBorders,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: path, bold: true, color: DARK_SLATE, size: 20, font: 'Consolas' })
                ]
              })
            ]
          }),
          new TableCell({
            width: { size: 20, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: 'CBD5E1' },
            borders: cellBorders,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: `Auth: ${auth}`, size: 18, color: DARK_SLATE, font: 'Segoe UI' })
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
        children: headers.map((h, i) => new TableCell({
          shading: { type: ShadingType.CLEAR, fill: NAVY },
          borders: cellBorders,
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: h, bold: true, color: WHITE, size: 19, font: 'Segoe UI' })
              ]
            })
          ]
        }))
      }),
      ...rows.map((row, rIdx) => new TableRow({
        children: row.map((cellText, cIdx) => new TableCell({
          shading: { type: ShadingType.CLEAR, fill: rIdx % 2 === 0 ? WHITE : LIGHT_BG },
          borders: cellBorders,
          margins: { top: 60, bottom: 60, left: 100, right: 100 },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: cellText,
                  size: 18,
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
              top: convertInchesToTwip(0.8),
              right: convertInchesToTwip(0.8),
              bottom: convertInchesToTwip(0.8),
              left: convertInchesToTwip(0.8)
            }
          }
        },
        children: [
          createTitle('MailPlus ProspectPlus CRM'),
          createSubtitle('External Systems Integration & REST API Reference Guide'),

          createCallout('Audience & Scope', 'This document specifies all RESTful endpoints available in ProspectPlus CRM for external ERPs (NetSuite), customer portals, billing gateways, telephony platforms, and logistics management systems. It covers create, read, and update capabilities across all 9 core entities.'),

          createHeading1('1. Architecture & Security Standards'),
          createHeading2('1.1 Base URL & Environment Configuration'),
          createBody('All external APIs are hosted on the ProspectPlus application domain. Both versioned (/api/v1/...) and standard (/api/...) endpoint URLs are supported.'),
          createCodeBlock(`Production Base URL: https://prospectplus.mailplus.com.au\nSandbox / UAT Base URL: https://prospectplus-dev.web.app`),

          createHeading2('1.2 Authentication'),
          createBody('All endpoints require authorization via one of the following methods:'),
          createFieldTable(
            ['Method', 'Header / Parameter', 'Example', 'Description'],
            [
              ['Header (Recommended)', 'x-api-key', 'x-api-key: <PROSPECTPLUS_API_KEY>', 'Standard server-to-server API key authentication.'],
              ['Bearer Token', 'Authorization', 'Authorization: Bearer <API_KEY_OR_TOKEN>', 'Supports API key or verified Firebase Auth ID Token.'],
              ['URL Parameter', 'api_key', '?api_key=<PROSPECTPLUS_API_KEY>', 'Supported for webhooks where headers cannot be configured.']
            ]
          ),

          createHeading2('1.3 Entity Resolution & Dual-Collection Architecture'),
          createBody('ProspectPlus stores active/won customer accounts in the companies collection and prospecting accounts in the leads collection. All APIs performing account lookups automatically resolve records across both collections, supporting:'),
          createBody('• Firestore Document ID (e.g. "mp_comp_1002")\n• NetSuite Internal ID (e.g. 142981 or "142981")\n• ProspectPlus Public Code (e.g. "MPX8Y2A")\n• NetSuite Entity ID (e.g. "CUST1024")'),

          // SECTION 2: ENDPOINT DIRECTORY
          createHeading1('2. Entity Integration Catalog'),

          // 2.1 COMPANY / LEAD DETAILS
          createHeading2('2.1 Company & Lead Details'),
          createBody('Used to create and synchronize accounts, company master data, corporate identities, status flags, and physical site addresses.'),
          
          createHeading3('Endpoint 2.1.1: Create Customer Company'),
          createApiHeaderTable('POST', '/api/v1/companies', 'x-api-key'),
          createBody('Creates a new active customer record directly in the companies collection. Automatically indexes search keywords and logs an activity entry.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['companyName', 'string', 'Yes', 'Official trading or legal company name.'],
              ['internalid', 'string | number', 'No', 'NetSuite Internal Customer ID. Used for cross-system syncing.'],
              ['entityId', 'string', 'No', 'Customer Code / Entity ID in NetSuite (e.g., "CUST-9021").'],
              ['customerPhone', 'string', 'No', 'Primary site telephone number.'],
              ['customerServiceEmail', 'string', 'No', 'Primary customer service / operational email address.'],
              ['abn', 'string', 'No', 'Australian Business Number (11 digits).'],
              ['franchisee_id', 'string', 'No', 'Assigned MailPlus territory franchisee internal ID.'],
              ['address', 'object', 'No', 'Physical site address object (street, city, state, zip, lat, lng).'],
              ['postalAddress', 'object', 'No', 'Billing/postal address object (street, city, state, zip).'],
              ['allowUpsert', 'boolean', 'No', 'If true, updates existing company if internalid or id already exists.']
            ]
          ),
          createBody('Request Body Example (Create Company):', { bold: true }),
          createCodeBlock(`{\n  "companyName": "Apex Distribution Pty Ltd",\n  "internalid": "204819",\n  "entityId": "CUST-4091",\n  "abn": "12345678901",\n  "customerPhone": "02 9876 5432",\n  "customerServiceEmail": "dispatch@apexdist.com.au",\n  "franchisee_id": "104",\n  "franchiseeName": "Sydney City Core",\n  "address": {\n    "street": "14 Market Street",\n    "city": "Sydney",\n    "state": "NSW",\n    "zip": "2000"\n  },\n  "allowUpsert": true\n}`),

          createHeading3('Endpoint 2.1.2: Retrieve Company Details'),
          createApiHeaderTable('GET', '/api/v1/companies/[id]', 'x-api-key'),
          createBody('Fetches company or lead details including active services, contacts, postalAddress, and additional addresses. [id] can be doc ID, internalid, or prospectPlusId.'),

          createHeading3('Endpoint 2.1.3: Update Company Details'),
          createApiHeaderTable('PATCH', '/api/v1/companies/[id]', 'x-api-key'),
          createBody('Partially updates company properties. Protects immutable system fields and automatically re-indexes search keywords.'),

          createHeading3('Endpoint 2.1.4: Create Sales Lead'),
          createApiHeaderTable('POST', '/api/leads', 'x-api-key'),
          createBody('Creates a new sales opportunity lead in the leads collection. Automatically generates a unique prospectPlusId, assigns account managers according to routing rules, and pushes to NetSuite.'),

          // 2.2 INVOICES
          createHeading2('2.2 Invoices & Accounts Receivable'),
          createBody('Synchronizes billing data, tax invoices, line items, and payment statuses from NetSuite into ProspectPlus. Automatically computes franchisee bills and general ledger entries.'),

          createHeading3('Endpoint 2.2.1: Upsert Customer Invoice'),
          createApiHeaderTable('POST', '/api/v1/companies/[id]/invoices', 'x-api-key'),
          createBody('[id] represents the company document ID or NetSuite internalid. Automatically creates or updates the invoice record and syncs linked franchisee compensation.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['invoiceNum', 'string', 'Yes', 'Tax Invoice number (e.g. "INV-98231").'],
              ['invoiceInternalID', 'string | number', 'No', 'NetSuite Internal ID of the invoice transaction.'],
              ['totalAmount', 'number', 'Yes', 'Total invoice amount including GST.'],
              ['amountRemaining', 'number', 'No', 'Outstanding unpaid balance. 0 indicates fully paid.'],
              ['status', 'string', 'No', '"Paid In Full", "Open", "Overdue", or "Pending".'],
              ['tranDate', 'string', 'No', 'Invoice transaction date (YYYY-MM-DD).'],
              ['dueDate', 'string', 'No', 'Payment due date (YYYY-MM-DD).'],
              ['items', 'array', 'No', 'List of line item objects (item, description, rate, amount, quantity).']
            ]
          ),
          createBody('Request Body Example (Upsert Invoice):', { bold: true }),
          createCodeBlock(`{\n  "invoiceNum": "INV-109284",\n  "invoiceInternalID": "847291",\n  "totalAmount": 286.00,\n  "amountRemaining": 0.00,\n  "status": "Paid In Full",\n  "tranDate": "2026-11-01",\n  "dueDate": "2026-11-15",\n  "items": [\n    {\n      "item": "AMPO",\n      "description": "AM Mail Pickup from Post Office",\n      "quantity": 20,\n      "rate": 13.00,\n      "amount": 260.00\n    }\n  ]\n}`),

          createHeading3('Endpoint 2.2.2: Update Specific Invoice'),
          createApiHeaderTable('PATCH', '/api/v1/companies/[id]/invoices/[invoiceId]', 'x-api-key'),
          createBody('Updates payment status or outstanding balance of a specific invoice transaction.'),

          // 2.3 NOTES
          createHeading2('2.3 Company & Lead Notes (Call & Activity Memos)'),
          createBody('Allows external telephony, customer service, or ERP systems to attach notes, meeting summaries, and customer service call logs to an account.'),

          createHeading3('Endpoint 2.3.1: Add Note to Company or Lead'),
          createApiHeaderTable('POST', '/api/v1/companies/[id]/notes', 'x-api-key'),
          createBody('Adds a note under companies/{id}/notes or leads/{id}/notes, updates parent lastNoteAt metadata, and appends to the unified audit activity feed.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['content', 'string', 'Yes', 'Full body text of the note or transcript.'],
              ['title', 'string', 'No', 'Short subject or topic summary.'],
              ['author', 'string', 'No', 'Name or identifier of the agent / system creating the note.'],
              ['type', 'string', 'No', '"Note", "Call", "CS Call", or "Meeting". Default is "Note".'],
              ['outcome', 'string', 'No', 'Call outcome e.g. "Spoke with Decision Maker", "Left Voicemail".']
            ]
          ),
          createBody('Request Body Example (Add Note):', { bold: true }),
          createCodeBlock(`{\n  "title": "Delivery Window Update",\n  "content": "Customer requested morning sweeps between 08:30 and 09:15 AM due to mailroom closing early.",\n  "author": "NetSuite Memo Sync",\n  "type": "Note"\n}`),

          createHeading3('Endpoint 2.3.2: List Notes'),
          createApiHeaderTable('GET', '/api/v1/companies/[id]/notes', 'x-api-key'),
          createBody('Returns chronological notes for the account, sorted latest first.'),

          createHeading3('Endpoint 2.3.3: Update Note'),
          createApiHeaderTable('PATCH', '/api/v1/companies/[id]/notes/[noteId]', 'x-api-key'),
          createBody('Updates content or outcome of an existing note.'),

          // 2.4 ADDRESSES
          createHeading2('2.4 Company & Lead Addresses (Site & Billing)'),
          createBody('Maintains physical collection addresses, postal billing addresses, and multi-site locations.'),

          createHeading3('Endpoint 2.4.1: Update Postal/Billing or Add Site Address'),
          createApiHeaderTable('POST', '/api/companies/[id]/addresses', 'x-api-key'),
          createBody('Manages postal/billing address on the root document or registers additional collection site addresses in the addresses subcollection.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['type', 'string', 'Yes', '"postal" for billing/postal address; "additional" for extra site location.'],
              ['tag', 'string', 'Cond.', 'Required if type is "additional" (e.g. "Warehouse Bay 3", "Branch Office").'],
              ['addressId', 'string', 'No', 'Identifier for existing additional address document to update.'],
              ['address', 'object', 'Yes', 'Address details: { street, city, state, zip, lat, lng, partnerLocationId }']
            ]
          ),
          createBody('Request Body Example (Update Billing Address):', { bold: true }),
          createCodeBlock(`{\n  "type": "postal",\n  "address": {\n    "street": "PO Box 450",\n    "city": "Sydney",\n    "state": "NSW",\n    "zip": "2001",\n    "country": "Australia"\n  }\n}`),

          // 2.5 CONTACTS
          createHeading2('2.5 Company & Lead Contacts'),
          createBody('Manages operational contacts, decision makers, and accounts payable representatives.'),

          createHeading3('Endpoint 2.5.1: Create Contact'),
          createApiHeaderTable('POST', '/api/v1/contacts', 'x-api-key'),
          createBody('Adds a contact to companies/{id}/contacts or leads/{id}/contacts. Automatically enforces single primary contact rules.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['parentId', 'string', 'Yes', 'Company ID, Lead ID, or NetSuite internalid of parent account.'],
              ['parentType', 'string', 'No', '"companies" or "leads". Defaults to auto-resolution.'],
              ['name', 'string', 'Yes', 'Full contact name (or firstName & lastName).'],
              ['email', 'string', 'No', 'Email address for operational notifications or billing.'],
              ['phone', 'string', 'No', 'Direct dial or mobile phone number.'],
              ['title', 'string', 'No', 'Job role (e.g. "Accounts Payable Manager", "Logistics Coordinator").'],
              ['isPrimary', 'boolean', 'No', 'If true, sets this contact as primary and clears other primaries.'],
              ['isAccountsPayable', 'boolean', 'No', 'Flags contact for electronic invoice distribution.'],
              ['accessToShipMate', 'string', 'No', '"yes" or "no" for shipping portal access.']
            ]
          ),
          createBody('Request Body Example (Create Contact):', { bold: true }),
          createCodeBlock(`{\n  "parentId": "204819",\n  "name": "Sarah Jenkins",\n  "email": "sarah.j@apexdist.com.au",\n  "phone": "0412 345 678",\n  "title": "Office Administrator",\n  "isPrimary": true,\n  "isAccountsPayable": false\n}`),

          createHeading3('Endpoint 2.5.2: Update Contact'),
          createApiHeaderTable('PATCH', '/api/v1/contacts/[id]', 'x-api-key'),
          createBody('Updates contact fields by ID. Provide parentId in request body.'),

          // 2.6 SERVICES
          createHeading2('2.6 Company & Lead Services Schedule'),
          createBody('Configures recurring mail and parcel pickup schedules, adhoc services, contracted rates, and monthly recurring revenue (MRR).'),

          createHeading3('Endpoint 2.6.1: Upsert Service Schedule'),
          createApiHeaderTable('POST', '/api/v1/companies/[id]/services', 'x-api-key'),
          createBody('Adds or merges service offerings into the customer service contract. Recalculates MRR/ARR automatically.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['services', 'array', 'Yes', 'Array of service item objects.'],
              ['services[].name', 'string', 'Yes', 'Service title (e.g. "Pick up and Delivery from PO").'],
              ['services[].rate', 'number', 'No', 'Contracted per-service rate in AUD.'],
              ['services[].frequency', 'string | array', 'No', 'Days of week e.g. ["Mon","Wed","Fri"] or "Adhoc".'],
              ['services[].quantity', 'number', 'No', 'Standard unit quantity per visit (default 1).'],
              ['mode', 'string', 'No', '"merge" (default) or "replace" (overwrites all services).']
            ]
          ),
          createBody('Request Body Example (Add Services):', { bold: true }),
          createCodeBlock(`{\n  "mode": "merge",\n  "services": [\n    {\n      "name": "Pick up and Delivery from PO",\n      "rate": 13.50,\n      "frequency": ["Mon", "Tue", "Wed", "Thu", "Fri"],\n      "quantity": 1\n    },\n    {\n      "name": "Banking Run",\n      "rate": 15.00,\n      "frequency": "Adhoc",\n      "quantity": 1\n    }\n  ]\n}`),

          // 2.7 FRANCHISEES
          createHeading2('2.7 Franchisee Records'),
          createBody('Manages MailPlus franchise territories, royalty and administrative fee structures, and authorized franchisee user accounts.'),

          createHeading3('Endpoint 2.7.1: Create or Upsert Franchisee'),
          createApiHeaderTable('POST', '/api/v1/franchisees', 'x-api-key'),
          createBody('Validates against FranchiseeSchema, provisions user accounts, and updates franchisees/{internalId}.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['internalId', 'string', 'Yes', 'Unique territory identifier (e.g. "104", "SYD01").'],
              ['name', 'string', 'Yes', 'Franchise territory name (e.g. "MailPlus Sydney Central").'],
              ['state', 'string', 'Yes', 'Australian State (NSW, VIC, QLD, WA, SA, TAS, ACT, NT).'],
              ['status', 'string', 'No', '"Active", "Suspended", or "Terminated".'],
              ['adminFee', 'number', 'No', 'Head office administrative fee percentage or flat rate.'],
              ['marketingFee', 'number', 'No', 'Marketing fund contribution fee.'],
              ['users', 'array', 'No', 'List of franchisee user accounts: { email, firstName, lastName, phone }']
            ]
          ),

          createHeading3('Endpoint 2.7.2: Partial Update Franchisee'),
          createApiHeaderTable('PATCH', '/api/v1/franchisees/[internalId]', 'x-api-key'),
          createBody('Updates territory attributes or fee overrides.'),

          createHeading3('Endpoint 2.7.3: Bulk Ingest Franchisees'),
          createApiHeaderTable('POST', '/api/franchisees/ingest', 'x-api-key'),
          createBody('Ingests a JSON array of franchisee objects in a single batch request.'),

          // 2.8 OPERATORS
          createHeading2('2.8 Operator (Driver) Records'),
          createBody('Manages run operators, van drivers, relief drivers, and field scanning credentials.'),

          createHeading3('Endpoint 2.8.1: Create Operator'),
          createApiHeaderTable('POST', '/api/v1/operators', 'x-api-key'),
          createBody('Registers a new operator in the operators collection.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['internalId', 'string', 'Yes', 'Unique operator identifier (e.g. "OP-302").'],
              ['name', 'string', 'Yes', 'Full name of the operator.'],
              ['email', 'string', 'Yes', 'Operator contact and login email.'],
              ['mobile', 'string', 'No', 'Mobile phone number.'],
              ['franchiseeId', 'string', 'Yes', 'Assigned territory franchisee internal ID.'],
              ['status', 'string', 'No', '"Active", "Inactive", or "Pending".'],
              ['roles', 'array', 'No', 'Roles e.g. ["operator", "driver"].']
            ]
          ),

          createHeading3('Endpoint 2.8.2: Update Operator'),
          createApiHeaderTable('PATCH', '/api/v1/operators/[internalId]', 'x-api-key'),
          createBody('Updates operator attributes or reassigns franchisee territory. (PUT is also supported).'),

          createHeading3('Endpoint 2.8.3: Bulk Ingest Operators'),
          createApiHeaderTable('POST', '/api/operators/ingest', 'x-api-key'),
          createBody('Batch ingest array of operator objects in atomic chunks.'),

          // 2.9 PARTNER LOCATIONS
          createHeading2('2.9 Partner Locations (Depots, AusPost LPOs & Hubs)'),
          createBody('Maintains third-party logistics facilities, Australia Post depots, bank branches, and carrier transfer hubs.'),

          createHeading3('Endpoint 2.9.1: List & Search Partner Locations'),
          createApiHeaderTable('GET', '/api/v1/partner-locations', 'x-api-key'),
          createBody('Filters partner locations by locationType (AusPost, Bank, Depot, Hub, LPO), state, suburb, postCode, or text search.'),

          createHeading3('Endpoint 2.9.2: Create Partner Location'),
          createApiHeaderTable('POST', '/api/v1/partner-locations', 'x-api-key'),
          createBody('Registers a partner location in partner_locations. Supports allowUpsert: true.'),
          createFieldTable(
            ['Field', 'Type', 'Required', 'Description'],
            [
              ['internalId', 'string', 'Yes', 'Depot or Location Code (e.g. "DEPOT-401", "PO-2000").'],
              ['name', 'string', 'Yes', 'Facility name (e.g. "Chatswood Delivery Facility").'],
              ['locationType', 'string', 'Yes', '"AusPost", "Bank", "Depot", "Hub", "LPO", "Toll", or "Other".'],
              ['address1', 'string', 'No', 'Street address.'],
              ['suburb', 'string', 'Yes', 'Suburb name.'],
              ['state', 'string', 'Yes', 'Australian State (e.g. "NSW").'],
              ['postCode', 'string', 'Yes', '4-digit postcode (e.g. "2067").'],
              ['phone', 'string', 'No', 'Depot contact number.'],
              ['siteAccessCode', 'string', 'No', 'Security gate or dock access PIN/code.']
            ]
          ),
          createBody('Request Body Example (Create Partner Location):', { bold: true }),
          createCodeBlock(`{\n  "internalId": "DEPOT-2067",\n  "name": "Chatswood Business Delivery Hub",\n  "locationType": "AusPost",\n  "address1": "283 Victoria Avenue",\n  "suburb": "Chatswood",\n  "state": "NSW",\n  "postCode": "2067",\n  "phone": "02 9410 1234",\n  "siteAccessCode": "GATE-B2",\n  "allowUpsert": true\n}`),

          createHeading3('Endpoint 2.9.3: Update Partner Location'),
          createApiHeaderTable('PATCH', '/api/v1/partner-locations/[internalId]', 'x-api-key'),
          createBody('Updates location metadata or access codes.'),

          createHeading3('Endpoint 2.9.4: Bulk Ingest Partner Locations'),
          createApiHeaderTable('POST', '/api/v1/partner-locations/ingest', 'x-api-key'),
          createBody('Ingests up to 500 partner locations in an efficient chunked batch transaction.'),

          // SECTION 3: HTTP STATUS CODES & ERRORS
          createHeading1('3. Standard Response Codes & Error Handling'),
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

          // SECTION 4: NETSUITE INTEGRATION SAMPLE
          createHeading1('4. NetSuite SuiteScript 2.1 Integration Example'),
          createBody('Below is a production-ready SuiteScript 2.1 snippet demonstrating how a NetSuite UserEvent or Scheduled Script can push customer and invoice updates into ProspectPlus:'),
          createCodeBlock(`/**\n * @NApiVersion 2.1\n * @NScriptType UserEventScript\n */\ndefine(['N/https', 'N/log'], (https, log) => {\n  const PROSPECTPLUS_URL = 'https://prospectplus.mailplus.com.au/api/v1/companies';\n  const API_KEY = 'YOUR_PROSPECTPLUS_API_KEY';\n\n  function afterSubmit(context) {\n    const newRec = context.newRecord;\n    const internalId = newRec.id;\n    const companyName = newRec.getValue({ fieldId: 'companyname' });\n    const phone = newRec.getValue({ fieldId: 'phone' });\n    const email = newRec.getValue({ fieldId: 'email' });\n\n    const payload = {\n      internalid: String(internalId),\n      companyName: companyName,\n      customerPhone: phone,\n      customerServiceEmail: email,\n      allowUpsert: true\n    };\n\n    try {\n      const response = https.post({\n        url: PROSPECTPLUS_URL,\n        headers: {\n          'Content-Type': 'application/json',\n          'x-api-key': API_KEY\n        },\n        body: JSON.stringify(payload)\n      });\n      log.audit({ title: 'ProspectPlus Sync Success', details: response.body });\n    } catch (e) {\n      log.error({ title: 'ProspectPlus Sync Failed', details: e });\n    }\n  }\n\n  return { afterSubmit };\n});`)
        ]
      }
    ]
  });

  const outputPath = path.resolve(__dirname, '../ProspectPlus_External_APIs_Integration_Guide.docx');
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputPath, buffer);
  console.log(`Successfully generated document at: ${outputPath}`);
}

buildDocument().catch(err => {
  console.error('Failed to generate document:', err);
  process.exit(1);
});
