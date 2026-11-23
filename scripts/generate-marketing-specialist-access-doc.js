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
  BorderStyle,
  AlignmentType,
  HeadingLevel,
  ShadingType,
  Header,
  Footer,
  PageNumber,
} = require('docx');

const NAVY = '095C7B';
const DARK_SLATE = '1E293B';
const LIGHT_BG = 'F8FAFC';
const SAGE_BG = 'EEF4ED';
const GREEN = '059669';
const ROSE = 'BE123C';
const AMBER = 'B45309';
const BORDER_GREY = 'CBD5E1';
const TEXT_MUTED = '64748B';

const cleanBorders = {
  top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
  left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
  right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
};

function createHeading1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 110 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 28,
        color: NAVY,
        font: 'Calibri',
      }),
    ],
  });
}

function createHeading2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 200, after: 80 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 23,
        color: DARK_SLATE,
        font: 'Calibri',
      }),
    ],
  });
}

function createParagraph(text, options = {}) {
  return new Paragraph({
    spacing: { after: options.after ?? 100, line: 268 },
    children: [
      new TextRun({
        text,
        bold: options.bold,
        italics: options.italic,
        color: options.color || DARK_SLATE,
        size: options.size || 21,
        font: 'Calibri',
      }),
    ],
  });
}

function createBullet(boldPrefix, text) {
  const children = [];
  if (boldPrefix) {
    children.push(
      new TextRun({
        text: boldPrefix,
        bold: true,
        color: DARK_SLATE,
        size: 21,
        font: 'Calibri',
      })
    );
  }
  children.push(
    new TextRun({
      text,
      color: DARK_SLATE,
      size: 21,
      font: 'Calibri',
    })
  );
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 70, line: 260 },
    children,
  });
}

function createCalloutBox(title, bodyText, bgHex = SAGE_BG, accentColor = NAVY) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, fill: bgHex },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
              right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
              left: { style: BorderStyle.SINGLE, size: 18, color: accentColor },
            },
            margins: { top: 140, bottom: 140, left: 180, right: 160 },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: title,
                    bold: true,
                    size: 22,
                    color: accentColor,
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 0, line: 260 },
                children: [
                  new TextRun({
                    text: bodyText,
                    size: 20,
                    color: DARK_SLATE,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function createStyledTable(headers, rows, colWidths) {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map((h, idx) =>
      new TableCell({
        width: colWidths ? { size: colWidths[idx], type: WidthType.PERCENTAGE } : undefined,
        shading: { type: ShadingType.CLEAR, fill: NAVY },
        borders: cleanBorders,
        margins: { top: 100, bottom: 100, left: 120, right: 120 },
        children: [
          new Paragraph({
            spacing: { after: 0 },
            children: [
              new TextRun({
                text: h,
                bold: true,
                size: 20,
                color: 'FFFFFF',
                font: 'Calibri',
              }),
            ],
          }),
        ],
      })
    ),
  });

  const dataRows = rows.map((row, rowIdx) =>
    new TableRow({
      children: row.map((cellText, colIdx) => {
        const isObj = typeof cellText === 'object' && cellText !== null;
        const text = isObj ? cellText.text : cellText;
        const color = isObj && cellText.color ? cellText.color : DARK_SLATE;
        const bold = isObj && cellText.bold ? true : colIdx === 0;
        return new TableCell({
          width: colWidths ? { size: colWidths[colIdx], type: WidthType.PERCENTAGE } : undefined,
          shading: { type: ShadingType.CLEAR, fill: rowIdx % 2 === 1 ? LIGHT_BG : 'FFFFFF' },
          borders: cleanBorders,
          margins: { top: 90, bottom: 90, left: 120, right: 120 },
          children: [
            new Paragraph({
              spacing: { after: 0, line: 245 },
              children: [
                new TextRun({
                  text,
                  bold,
                  size: 19,
                  color,
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        });
      }),
    })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...dataRows],
  });
}

async function generateDoc() {
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: 'Calibri',
            size: 21,
            color: DARK_SLATE,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 900, bottom: 900, left: 950, right: 950 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'MailPlus Australia  |  ProspectPlus CRM — Marketing Specialist Access Summary',
                    size: 17,
                    color: TEXT_MUTED,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'Internal Management Reference  |  Confidential  |  Page ',
                    size: 17,
                    color: TEXT_MUTED,
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 17,
                    color: TEXT_MUTED,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          // Title Banner
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: 'ProspectPlus CRM',
                bold: true,
                size: 22,
                color: NAVY,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: 'User Access & Permissions Summary',
                bold: true,
                size: 40,
                color: DARK_SLATE,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: 'Role: Marketing Specialist  |  Prepared for Management Review',
                size: 22,
                color: TEXT_MUTED,
                font: 'Calibri',
              }),
            ],
          }),

          // Metadata Table
          createStyledTable(
            ['Account Detail', 'Value'],
            [
              ['User Name', 'Aleyna Harnett'],
              ['Email Address', 'aleyna.harnett@mailplus.com.au'],
              ['Assigned Role', 'Marketing Specialist'],
              ['Effective Date', '23 November 2026'],
              ['Access Model', 'Role-based allowlist with targeted administrative guardrails'],
            ],
            [32, 68]
          ),

          new Paragraph({ spacing: { after: 160 } }),

          createCalloutBox(
            'Executive Overview',
            'Aleyna Harnett’s ProspectPlus account has been transitioned to the dedicated "Marketing Specialist" role. This role provides full operational access to Marketing, Lead/CRM workflows, Field & Logistics, Scans, Service Desk, Franchisee Training, and core Sales/Call reporting—while strictly restricting Finance/Accounting, Invoicing, Debt Management, Customer Success, Brand Bot, Partners/LPOs, Executive Dashboards, and sensitive System Configuration.'
          ),

          // Section 1: Accessible Pages & Capabilities
          createHeading1('1. Accessible Modules & What She Can Do'),
          createParagraph(
            'The table below outlines every section visible in her navigation menu and the actions permitted within each module.'
          ),
          createStyledTable(
            ['Module', 'Accessible Pages', 'Permitted Actions & Notes'],
            [
              [
                'Search & AI',
                'Universal Lookup (/account-lookup)\nAsk Prospect+ (/ask)',
                'Search across companies, leads, invoices, calls, parcels, and tickets; query the Ask Prospect+ AI assistant.',
              ],
              [
                'Sales & CRM',
                'New Lead, Outbound Leads, Inbound Leads, Import Leads, Franchisee Lead Review, In Review Leads, Mass Link Customers, Master Leads Directory, Unassigned Leads, Archived Leads, AM Overview, AM Pipeline, MultiSites, Signed Customers, Lost Customers',
                'Create, import, review, link, and manage leads across outbound, inbound, and multisite pipelines. View signed and lost customer records. (My Inbound Calls also appears if a telephony number is linked.)',
              ],
              [
                'Marketing',
                'Lead Campaigns, Campaigns & Queues, Nurture Journeys, Nurture Reporting, Templates & Library, Real-Time Analytics, Marketing Lists, Opt-Outs & Suppressions',
                'Full access to create and manage lead campaigns, email/SMS campaigns, nurture journeys, templates, lists, suppressions, and real-time marketing analytics. Brand Bot is excluded.',
              ],
              [
                'Field & Logistics',
                'Door-to-Door, Capture Visit, Visit Notes, Saved Routes, Prospecting Areas, Team Schedules, Completed Routes, Route Planner Map',
                'View and manage field sales routes, visit notes, prospecting areas, and team schedules.',
              ],
              [
                'Products & Usage',
                'Scan Events, Top Users, Top Users Contact Report',
                'Monitor customer parcel scan events and top barcode users. (Scan Reporting is excluded.)',
              ],
              [
                'Service Desk',
                'Service Desk Overview, All Tickets, Create Ticket, Barcode & Notes Extractor, Operations Tickets, IT Tickets, Archived Tickets',
                'Create, view, and manage support tickets and extract barcode/note details.',
              ],
              [
                'Operations & History',
                'Customer Run Schedules, Franchisee Training, All Appointments, All Calls, Unassigned Calls, Check-ins',
                'Manage customer run schedules and Franchisee Training bookings/appointments; review call logs and check-ins. (All Transcripts is excluded.)',
              ],
              [
                'Analytics & Reports',
                'Sales Snapshot, Outbound Reporting, Outbound Dialer Performance, Appointment Reporting, Inbound Reporting, Missed Calls Report, Ticket Reporting',
                'View core sales, dialer, appointment, inbound, missed call, and ticket reports.',
              ],
              [
                'Network',
                'Franchisees Directory (/admin/franchisees/directory)',
                {
                  text: 'View-only access to the Franchisees Directory, fee data, and agreements. Editing franchisee records or campaign priorities is blocked.',
                  color: AMBER,
                },
              ],
            ],
            [18, 37, 45]
          ),

          // Section 2: Scoped Administrative Access
          createHeading1('2. Scoped Administrative Tools (With Guardrails)'),
          createParagraph(
            'Aleyna retains access to two administrative areas needed for her day-to-day operations, each with strict system-enforced safeguards:'
          ),

          createHeading2('2.1 User & Role Settings (/admin/settings)'),
          createBullet(
            'What she CAN do: ',
            'Create new standard users (e.g. Dialers/BDRs, Franchisees, Lead Gen, Field Sales, Operations, Customer Service/Success) and edit/reset passwords/enable/disable those non-admin, non-manager accounts.'
          ),
          createBullet(
            'What she CANNOT do: ',
            'She cannot edit, change roles, reset passwords/2FA, disable, or delete her own account or any Admin or Manager account (these rows display as Protected). She also cannot assign Admin or Manager roles when creating or editing users.'
          ),

          createHeading2('2.2 Data Management (/admin/data)'),
          createBullet(
            'What she CAN do: ',
            'Run Lead & CRM Bulk Operations (Tags, Status, Bucket, Account Manager Round-Robin, Dialer Assignment Dates), use the MailPlus Pty Ltd Territory Coverage Auditor, export Companies and Leads to CSV, and use Danger Zone deletion for Campaigns, Activities, Granular Lead sub-collections, and Leads.'
          ),
          createBullet(
            'What she CANNOT do: ',
            'Daily Report Email Management, Bulk Delete Signed Customers, Delete LPO Leads, Delete Support Tickets, and all Finance/NetSuite CSV import & export tools are completely hidden and blocked.'
          ),

          // Section 3: Restricted & Removed Access
          createHeading1('3. Explicitly Restricted & Hidden Modules'),
          createParagraph(
            'The following modules and pages are hidden from her navigation menu and blocked if accessed directly by URL:'
          ),
          createStyledTable(
            ['Category', 'Blocked Pages / Capabilities'],
            [
              ['Dashboards', 'Executive Dashboard (/admin/dashboard), AI Mailbox (/admin/mailbox)'],
              ['Marketing', 'Brand Bot (/admin/brand-bot)'],
              [
                'Customer Success',
                'CS Overview, Onboarding Requests, CS Pipeline, CS Requests, CS Reporting, Cancellation Reporting, Accounts Enquiries Report',
              ],
              [
                'Finance, Accounting & Debt',
                'Chart of Accounts & GL, Customer Invoicing, Invoicing Completion, Invoices & Credits, Franchisee Commission, Financial Management Report, Invoicing Catalog (Services, Products, Surcharges & Fees, Non-Customer Items), Debt Overview, Debt Management & Collections, Accounts Enquiries, Debt Collections Report, and all NetSuite/Billing CSV Imports & Exports',
              ],
              ['Partners / LPOs', 'Participating LPOs, Shared Opportunities, LPO.Plus Reporting, Import LPOs'],
              [
                'Excluded Analytics & Reports',
                'PostHog Analytics, MultiSite Reporting, Lifecycle Dashboard, AM Reporting, Revenue Analysis, Scan Reporting, Field Activity, Deployment History, Franchisee Invoicing',
              ],
              [
                'Excluded Network Pages',
                'Partner Locations, Territory Presales, Franchise Prospects, Operators Directory, Franchisee Leave Register, Leave & Coverage Tracker, Franchisee Territory Map, Suburb & Lodgement Mapping',
              ],
              [
                'Excluded System & Config',
                'Login Activity, Menu & Page Access, App Tickets, AM Calendars, AM Leave Settings, Cancellation Reasons, Locations Import, All Transcripts',
              ],
            ],
            [28, 72]
          ),

          new Paragraph({ spacing: { after: 140 } }),
          createCalloutBox(
            'Summary for Management',
            'With the Marketing Specialist role active, Aleyna has everything required to run marketing campaigns, manage leads, coordinate franchisee training, and onboard standard BDR/Franchisee users—with zero access to financial/billing data, customer success/debt workflows, executive reporting, or admin/manager account controls.',
            LIGHT_BG,
            GREEN
          ),
        ],
      },
    ],
  });

  const outPath = path.join(
    process.cwd(),
    'docs',
    'ProspectPlus_Marketing_Specialist_Access_Summary.docx'
  );
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);
  console.log('Generated:', outPath);
}

generateDoc().catch((err) => {
  console.error(err);
  process.exit(1);
});
