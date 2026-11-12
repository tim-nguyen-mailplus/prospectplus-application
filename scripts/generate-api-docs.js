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
              spacing: { before: 15, after: 15 },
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

          createCallout('Audience & Scope', 'This document specifies all RESTful endpoints in ProspectPlus CRM for NetSuite, ERPs, portals, billing gateways, telephony platforms, and logistics management systems. It details all 9 core entities and contains an exhaustive dictionary of all fields supported in the companies and leads collections.'),

          createHeading1('1. Architecture & Security Standards'),
          createHeading2('1.1 Base URL & Environment Configuration'),
          createBody('All external APIs are accessible on the ProspectPlus application domain. Both versioned (/api/v1/...) and unversioned (/api/...) endpoint paths are supported.'),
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
          createBody('ProspectPlus stores active/won accounts in the companies collection and prospecting accounts in the leads collection. All APIs performing account lookups automatically resolve records across both collections, supporting:'),
          createBody('• Firestore Document ID (e.g. "mp_comp_1002")\n• NetSuite Internal ID (e.g. 142981 or "142981")\n• ProspectPlus Public Code (e.g. "MPX8Y2A")\n• NetSuite Entity ID (e.g. "CUST1024")'),

          // SECTION 2: EXHAUSTIVE FIELD DICTIONARY
          createHeading1('2. Exhaustive Data Dictionary (Companies & Leads Collections)'),
          createBody('The following dictionary defines EVERY field available across the companies and leads collections that can be created or updated via POST /api/v1/companies or PATCH /api/v1/companies/[id] and /api/leads/[id]:'),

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

          createHeading2('2.2 Company Master Data & Identity'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['companyName', 'string', 'Official trading or legal company name (Required for create).'],
              ['abn', 'string', 'Australian Business Number (11 numeric digits).'],
              ['websiteUrl', 'string', 'Company website URL (e.g. "https://apexdist.com.au").'],
              ['companyDescription', 'string', 'Overview of customer business and activities.'],
              ['industryCategory', 'string', 'High-level sector (e.g. "Manufacturing", "Retail", "Healthcare").'],
              ['industrySubCategory', 'string', 'Detailed niche classification.'],
              ['avatarUrl', 'string', 'URL to company logo / branding avatar image.'],
              ['profile', 'string', 'Company profile overview / background text summary.']
            ]
          ),

          createHeading2('2.3 Status, Lifecycle & Routing'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['status', 'string', 'Lead/customer stage: "New", "Attempting Contact", "Qualified", "Won", "Customer", "Lost".'],
              ['customerStatus', 'string', 'Operational customer status: "Customer", "LocalMile Pending", "Active", "Inactive".'],
              ['statusReason', 'string', 'Context notes for status changes.'],
              ['netsuiteLeadStatus', 'string', 'Direct NetSuite status string mapped from ERP.'],
              ['bucket', 'string', 'Routing queue: "outbound", "field_sales", "account_manager", "inbound", "lpo_network", "lpo_plus".'],
              ['originalBucket', 'string', 'Initial queue where lead entered the CRM.'],
              ['isCompany', 'boolean', 'Flag indicating won active customer status (true in companies).']
            ]
          ),

          createHeading2('2.4 Contact Details & Site Communications'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['customerPhone', 'string', 'Primary business phone number (e.g. "02 9876 5432").'],
              ['accountsPhone', 'string', 'Direct telephone for accounts payable.'],
              ['customerEmail', 'string', 'General contact email address.'],
              ['customerServiceEmail', 'string', 'Customer service, dispatch, or primary operational notification email.'],
              ['decisionMakerName', 'string', 'Primary commercial decision maker contact name.'],
              ['decisionMakerTitle', 'string', 'Decision maker role / position title (e.g. "Operations Director").'],
              ['contactCount', 'number', 'Total number of associated contacts in subcollection.']
            ]
          ),

          createHeading2('2.5 Physical Collection Address (Site Address)'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['address', 'object', 'Full site address: { street, address1, city, state, zip, lat, lng }.'],
              ['street / address1', 'string', 'Street address / unit number (e.g. "14 Market Street").'],
              ['city', 'string', 'Australian suburb / locality (e.g. "Sydney").'],
              ['state', 'string', 'State abbreviation: "NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT".'],
              ['zip', 'string', '4-digit Australian postal code (e.g. "2000").'],
              ['latitude', 'number', 'Geocoded coordinate latitude.'],
              ['longitude', 'number', 'Geocoded coordinate longitude.'],
              ['geofenceRadius', 'number', 'Geofence trigger radius in meters for driver mobile scanning.']
            ]
          ),

          createHeading2('2.6 Postal & Billing Address'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['postalAddress', 'object', 'Billing / postal address: { street, address1, city, state, zip, country }.'],
              ['billingAddress', 'object', 'Secondary custom billing address override.'],
              ['billingAddressType', 'string', 'Billing routing: "site", "postal", or "custom".']
            ]
          ),

          createHeading2('2.7 Franchisee & Territory Information'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['franchisee_id', 'string', 'MailPlus Franchisee internal ID number (e.g. "104").'],
              ['franchisee', 'string', 'Territory name (e.g. "Sydney City Core").'],
              ['franchiseeName', 'string', 'Franchise legal trading entity name.'],
              ['outsideTerritoryConfirmed', 'boolean', 'Flag if delivery territory is explicitly outside standard boundary.'],
              ['potentialFranchisees', 'array', 'List of candidate territory franchisee IDs for boundary edge cases.']
            ]
          ),

          createHeading2('2.8 Internal Sales & Account Management Team Assignments'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['salesRepAssigned', 'string', 'Name of assigned Business Development Manager / Sales Rep.'],
              ['salesRepAssignedCalendlyLink', 'string', 'Sales Rep calendar booking link.'],
              ['accountManagerAssigned', 'string', 'Assigned Customer Success / Account Manager.'],
              ['dialerAssigned', 'string', 'Assigned SDR / Telemarketing agent.'],
              ['fieldRepAssigned', 'string', 'Assigned local territory field representative.'],
              ['customerSuccessAssigned', 'string', 'Assigned customer onboarding / CS specialist.']
            ]
          ),

          createHeading2('2.9 Commercial Terms, Invoicing & Billing Rules'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['accountType', 'string', 'Account classification: "BAU", "Standard", "J2", "Corporate / Multisite", "Secure Cash".'],
              ['customerInvoiceTerms / invoiceTerms', 'string', 'Commercial credit terms (e.g. "Net 14", "Net 30", "COD").'],
              ['mpexInvoicingCycle', 'string', 'Invoicing cadence: "Monthly", "Fortnightly", "Weekly".'],
              ['paymentTerms', 'string', 'Payment terms description text.'],
              ['creditLimit', 'number', 'Approved credit limit amount in AUD.'],
              ['accountAdminFee', 'string | number', 'Administrative billing fee applied per invoice.'],
              ['accountAdminFeeNotApplicable', 'string', '"Yes" if admin fee is waived; "No" otherwise.'],
              ['serviceFuelSurcharge', 'string', 'Fuel surcharge code or formula.'],
              ['serviceFuelSurchargeValue', 'number | string', 'Applied percentage rate (e.g. 12.5).'],
              ['customerPO / poNumber', 'string', 'Customer Purchase Order requirement for invoices.'],
              ['debtStatus', 'string', 'Debt collection status: "Current", "Promise to Pay", "Overdue", "Suspended".'],
              ['debtPromiseDate', 'string', 'Promise-to-pay date (YYYY-MM-DD).'],
              ['debtPromiseAmount', 'number', 'Promised repayment amount.']
            ]
          ),

          createHeading2('2.10 Contracted Services & Pricing Rates'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['services', 'array', 'List of active service objects: [{ name, rate, frequency, quantity, startDate }].'],
              ['ampoRate', 'number', 'Morning PO Box collection rate in AUD.'],
              ['pmpoRate', 'number', 'Afternoon PO Box lodgement rate in AUD.'],
              ['packageRate', 'number', 'Standard parcel unit rate in AUD.'],
              ['additionalBagRate', 'number', 'Overflow mailbag unit rate in AUD.'],
              ['weeklyParcels', 'string', 'Estimated weekly parcel volume range (e.g. "20-50").'],
              ['pricingNotes', 'string', 'Contractual notes regarding pricing tiers.']
            ]
          ),

          createHeading2('2.11 Logistics Portals (LocalMile & ShipMate)'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['createShipMateAccount', 'boolean', 'Triggers automated creation of ShipMate shipping portal account.'],
              ['createLocalMileAccount', 'boolean', 'Triggers automated creation of LocalMile portal account.'],
              ['localMileTermsAccepted', 'boolean', 'Whether customer accepted LocalMile electronic terms.'],
              ['localMileTermsAcceptedAt', 'string', 'ISO timestamp of terms acceptance.'],
              ['localMileRegistrationLink', 'string', 'Unique registration magic link for customer signup.'],
              ['hasCreatedJob', 'boolean', 'True if customer has submitted at least one booking.'],
              ['jobCount', 'number', 'Total volume of bookings dispatched.']
            ]
          ),

          createHeading2('2.12 Partner Locations & Hub Linkages'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['partnerLocationId', 'string', 'Identifier of linked Australia Post depot, hub, or facility.'],
              ['partnerLocationName', 'string', 'Name of depot facility (e.g. "Chatswood Business Centre").'],
              ['bankLocationId', 'string', 'Identifier of linked banking branch.'],
              ['bankLocationName', 'string', 'Name of banking facility (e.g. "CBA George St Branch").']
            ]
          ),

          createHeading2('2.13 Multi-site, Corporate Parent & Child Hierarchies'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['parentLeadId', 'string', 'ID of parent corporate entity / head office.'],
              ['isParentLead', 'boolean', 'True if this record acts as a parent to other sites.'],
              ['isChildLead', 'boolean', 'True if this record is a subsidiary site location.'],
              ['createdChildLeadIds', 'array', 'Array of child lead / company document IDs.'],
              ['multiSiteLocations', 'array', 'List of physical addresses across multi-branch customer networks.']
            ]
          ),

          createHeading2('2.14 Marketing Attribution & Inbound Source Tracking'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['source / customerSource', 'string', 'Lead source: "NetSuite Sync", "Website Inbound", "Referral", "Telemarketing".'],
              ['campaign / customerCampaign', 'string', 'Marketing campaign identifier.'],
              ['marketingChannel', 'string', 'Channel: "Google Search", "Meta Ads", "LinkedIn", "Direct".'],
              ['attribution', 'object', 'UTM tracking object: { utmSource, utmMedium, utmCampaign, utmContent, utmTerm, adClickId }.'],
              ['posthogSessionUrl', 'string', 'Link to user session recording replay.']
            ]
          ),

          createHeading2('2.15 Cancellation & Churn Management'),
          createFieldTable(
            ['Field Name', 'Type', 'Description & Examples'],
            [
              ['cancellationRequested', 'boolean', 'True if cancellation notice has been submitted.'],
              ['cancellationDate', 'string', 'Scheduled effective termination date (YYYY-MM-DD).'],
              ['cancellationCategory', 'string', 'High-level reason category: "Price", "Relocated", "Ceased Trading".'],
              ['cancellationReason', 'string', 'Detailed cancellation reason description.'],
              ['cancellationNotes', 'string', 'Retention attempt notes and exit survey feedback.']
            ]
          ),

          // SECTION 3: API ENDPOINT REFERENCE
          createHeading1('3. Core API Endpoint Catalog'),

          createHeading2('3.1 Company Creation & Updates'),
          createApiHeaderTable('POST', '/api/v1/companies', 'x-api-key'),
          createBody('Creates a new company record or upserts an existing one when "allowUpsert": true. Accepts any field from the data dictionary.'),
          createCodeBlock(`{\n  "companyName": "Apex Logistics Group",\n  "internalid": "204819",\n  "entityId": "CUST-9014",\n  "abn": "51824753556",\n  "customerPhone": "02 9876 5432",\n  "customerServiceEmail": "dispatch@apexlogistics.com.au",\n  "franchisee_id": "104",\n  "franchisee": "Sydney City Core",\n  "accountType": "BAU",\n  "customerInvoiceTerms": "Net 14",\n  "mpexInvoicingCycle": "Monthly",\n  "address": {\n    "street": "14 Market Street",\n    "city": "Sydney",\n    "state": "NSW",\n    "zip": "2000"\n  },\n  "services": [\n    {\n      "name": "Pick up and Delivery from PO",\n      "rate": 13.50,\n      "frequency": ["Mon","Tue","Wed","Thu","Fri"]\n    }\n  ],\n  "allowUpsert": true\n}`),

          createHeading2('3.2 Invoices, Contacts, Notes & Services'),
          createBody('See Section 2 of this guide for individual endpoints covering Invoices (/api/v1/companies/[id]/invoices), Contacts (/api/v1/contacts), Notes (/api/v1/companies/[id]/notes), Services (/api/v1/companies/[id]/services), Franchisees, Operators, and Partner Locations.')
        ]
      }
    ]
  });

  const outputPath = path.resolve(__dirname, '../ProspectPlus_External_APIs_Integration_Guide.docx');
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputPath, buffer);
  console.log(`Successfully generated updated document at: ${outputPath}`);
}

buildDocument().catch(err => {
  console.error('Failed to generate document:', err);
  process.exit(1);
});
