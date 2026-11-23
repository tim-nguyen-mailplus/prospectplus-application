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
  PageBreak,
} = require('docx');

const NAVY = '095C7B';
const DARK_SLATE = '1E293B';
const LIGHT_BG = 'F8FAFC';
const GREEN = '059669';
const AMBER = 'D97706';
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
    spacing: { before: 280, after: 120 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 30,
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
    spacing: { after: options.after ?? 110, line: 268 },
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

function createBullet(title, desc) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 80, line: 260 },
    children: [
      new TextRun({
        text: `${title}: `,
        bold: true,
        color: DARK_SLATE,
        size: 21,
        font: 'Calibri',
      }),
      new TextRun({
        text: desc,
        color: DARK_SLATE,
        size: 21,
        font: 'Calibri',
      }),
    ],
  });
}

function createCalloutBox(title, bodyText, accentColor = NAVY, bgColor = 'F0F9FF') {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
              right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREY },
              left: { style: BorderStyle.SINGLE, size: 24, color: accentColor },
            },
            shading: { fill: bgColor, type: ShadingType.CLEAR },
            margins: { top: 140, bottom: 140, left: 200, right: 200 },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: title,
                    bold: true,
                    size: 21,
                    color: accentColor,
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 0, line: 250 },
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
    children: headers.map(
      (h, idx) =>
        new TableCell({
          width: colWidths?.[idx] ? { size: colWidths[idx], type: WidthType.PERCENTAGE } : undefined,
          borders: cleanBorders,
          shading: { fill: NAVY, type: ShadingType.CLEAR },
          margins: { top: 100, bottom: 100, left: 140, right: 140 },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  color: 'FFFFFF',
                  size: 19,
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (r, rIdx) =>
      new TableRow({
        children: r.map(
          (cellText, cIdx) =>
            new TableCell({
              width: colWidths?.[cIdx] ? { size: colWidths[cIdx], type: WidthType.PERCENTAGE } : undefined,
              borders: cleanBorders,
              shading: { fill: rIdx % 2 === 1 ? LIGHT_BG : 'FFFFFF', type: ShadingType.CLEAR },
              margins: { top: 90, bottom: 90, left: 140, right: 140 },
              children: [
                new Paragraph({
                  spacing: { line: 240 },
                  children: [
                    new TextRun({
                      text: cellText,
                      bold: cIdx === 0,
                      color: cIdx === 0 ? NAVY : DARK_SLATE,
                      size: 19,
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...dataRows],
  });
}

async function generateHeadOfficeInvoicingDocx() {
  const roleMatrixTable = createStyledTable(
    ['Portal Page', 'Route', 'Allowed Roles', 'Primary Purpose'],
    [
      [
        'Customer Invoicing',
        '/admin/customer-invoicing',
        'Admin, Super Admin, Finance, Finance Manager, Debt Management',
        'View/manage any territory queue, create/edit unlocked invoices, send completion reminders.',
      ],
      [
        'Invoicing Completion',
        '/admin/invoicing-completion',
        'Admin, Super Admin, Finance, Finance Manager',
        'Track monthly completion rates across all active franchisees, inspect reconciliation details, export CSV.',
      ],
      [
        'Invoices & Credits',
        '/admin/invoices',
        'Admin, Super Admin, Finance, Finance Manager, Debt Management',
        'Search all customer invoices across territories, inspect AR balances, raise NetSuite Credit Memos.',
      ],
      [
        'Invoicing Catalog',
        '/admin/services, /admin/products, /admin/surcharges-fees, /admin/non-customer-items',
        'Admin, Super Admin, Finance, Finance Manager',
        'Maintain NetSuite-mapped services, MP Products, fuel surcharges, admin fees, and non-customer items.',
      ],
    ],
    [20, 24, 26, 30]
  );

  const reconciliationTable = createStyledTable(
    ['Disposition Group', 'Color / Badge', 'Head Office Action'],
    [
      [
        'Accounts Assistance Requested',
        'Amber',
        'Accounts team reviews franchisee notes and assists with billing or customer setup.',
      ],
      [
        'Sales Follow-Up (Service Not Started)',
        'Sky Blue',
        'Assigned Sales Rep is displayed for follow-up on signed customers who have not started pickups.',
      ],
      [
        'No Services This Month',
        'Slate',
        'Confirmed ad-hoc or paused accounts with zero billable pickups for the billing month.',
      ],
      [
        'Cancelled Customers',
        'Red',
        'Linked to formal Cancellation Requests raised in CS Requests for Customer Success processing.',
      ],
    ],
    [30, 18, 52]
  );

  const workflowStepsTable = createStyledTable(
    ['Phase', 'Owner', 'Key Action & System Outcome'],
    [
      [
        '1. Monitor & Remind',
        'Admin / Finance',
        'Open /admin/invoicing-completion or /admin/customer-invoicing (All Territories) to track completion % and send Email + In-App reminders to pending franchisees.',
      ],
      [
        '2. Franchisee Sign-Off & Lock',
        'Franchisee -> System',
        'Franchisee completes 2-step wizard; system emails accounts@mailplus.com.au, escalates missing companies to mailplusit@mailplus.com.au, and sets isLocked: true on all territory invoices for that month.',
      ],
      [
        '3. Audit & Export',
        'Admin / Finance',
        'Open Completion Detail Drawer in /admin/invoicing-completion to audit reconciliations and export franchisee-invoicing-completion-YYYY-MM.csv.',
      ],
      [
        '4. Post-Lock Adjustments',
        'Finance / Debt Mgmt',
        'Open /admin/invoices, filter Open/Partial/Paid invoices, and raise a NetSuite Credit Memo via the Credit Memo Drawer (/api/credit-memos/create).',
      ],
    ],
    [22, 20, 58]
  );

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
            margin: { top: 820, bottom: 820, left: 820, right: 820 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'MailPlus ProspectPlus  |  Head Office Customer Invoicing Guide (Admin & Finance)',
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
                    text: 'MailPlus Head Office SOP  •  Page ',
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
                  new TextRun({
                    text: ' of ',
                    size: 17,
                    color: TEXT_MUTED,
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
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
          // COVER BANNER
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    shading: { fill: NAVY, type: ShadingType.CLEAR },
                    margins: { top: 260, bottom: 260, left: 260, right: 260 },
                    children: [
                      new Paragraph({
                        spacing: { after: 60 },
                        children: [
                          new TextRun({
                            text: 'MAILPLUS HEAD OFFICE SOP — ADMIN & FINANCE',
                            bold: true,
                            size: 19,
                            color: 'EAF143',
                            font: 'Calibri',
                          }),
                        ],
                      }),
                      new Paragraph({
                        spacing: { after: 80 },
                        children: [
                          new TextRun({
                            text: 'Head Office Customer Invoicing, Completion & Credits Guide',
                            bold: true,
                            size: 36,
                            color: 'FFFFFF',
                            font: 'Calibri',
                          }),
                        ],
                      }),
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: 'Operational guide for Administrators, Finance, and Debt Management covering territory oversight, monthly completion tracking, invoice locking, and NetSuite Credit Memos.',
                            size: 21,
                            color: 'E0F2FE',
                            font: 'Calibri',
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),

          new Paragraph({ spacing: { after: 140 } }),

          createHeading1('1. Overview & Role Permissions'),
          createParagraph(
            'Head Office teams oversee, support, and audit monthly customer invoicing across all MailPlus territories in ProspectPlus and NetSuite. Access to each invoicing workspace is governed by role permissions:'
          ),
          roleMatrixTable,
          new Paragraph({ spacing: { after: 120 } }),

          createHeading2('End-to-End Monthly Head Office Workflow'),
          workflowStepsTable,

          new Paragraph({ children: [new PageBreak()] }),

          createHeading1('2. Monthly Invoicing Completion (/admin/invoicing-completion)'),
          createParagraph(
            'The Monthly Invoicing Completion dashboard is Finance and Admin’s central control tower for tracking franchisee sign-off each billing month.'
          ),
          createBullet(
            '4-Card KPI Summary Strip',
            'Displays Completed Franchisees (X / Y active), Completion Rate % (with progress bar and pending count), Customers Invoiced (vs. signed), and Total Invoiced (Inc GST).'
          ),
          createBullet(
            'Staged Filters & CSV Export',
            'Filter by Billing Month (last 14 months), Status (Completed, Pending, All Franchisees), Franchisee (alphabetically sorted & searchable), or Search. Click Apply Filters (or press Enter), then click Export CSV to download franchisee-invoicing-completion-YYYY-MM.csv.'
          ),
          createBullet(
            'Completion Detail Drawer',
            'Click any franchisee row to inspect their Status & Locked badge, Customers Invoiced / Total Invoiced / Reconciled metrics, Completion Audit Trail (Submitted By, Completed At, Email) or Reminder count, and a direct "Open Customer Invoicing" link for that territory.'
          ),
          new Paragraph({ spacing: { after: 80 } }),
          createHeading2('Uninvoiced Customer Reconciliation Groups'),
          reconciliationTable,

          new Paragraph({ children: [new PageBreak()] }),

          createHeading1('3. Territory Management & Reminders (/admin/customer-invoicing)'),
          createBullet(
            'Specific Territory Mode',
            'Select any franchisee from the header switcher (or via ?month=YYYY-MM&franchisee=...) to review their customer queue, create invoices on their behalf, or edit unlocked invoices.'
          ),
          createBullet(
            'All Territories Mode & Admin Tracker',
            'Monitor Pending and Ready-but-Unmarked territories across the network. Click Remind on an individual franchisee or Bulk Remind All Pending (/api/invoices/remind-franchisee) to send both an email and an in-app notification.'
          ),
          createBullet(
            'Missing Company IT Escalations',
            'When franchisees submit missing companies in Step 2 of their completion dialog, ProspectPlus emails mailplusit@mailplus.com.au and logs the submission in missing_company_it_notifications.'
          ),
          new Paragraph({ spacing: { after: 80 } }),
          createCalloutBox(
            'Important Rule: Monthly Invoice Locking (isLocked: true)',
            'Once a territory’s monthly invoicing completion is submitted, all invoices for that territory and billing month are automatically locked. Locked invoices cannot be edited or re-submitted from the Customer Invoicing workbench. Any post-lock billing correction must be handled via a Credit Memo in /admin/invoices.',
            AMBER,
            'FFFBEB'
          ),

          new Paragraph({ spacing: { after: 120 } }),

          createHeading1('4. Invoices & Credits Workbench (/admin/invoices)'),
          createParagraph(
            'The Invoices & Credits page is Head Office’s cross-territory ledger for searching all customer invoices, monitoring Accounts Receivable balances, and issuing NetSuite Credit Memos.'
          ),
          createBullet(
            'Summary KPIs & Ledger Table',
            'Shows Total Invoices, Open/Partial count, Credited count, Total Invoiced (Inc GST), Total Credited (Inc GST), and Total Balance Due. All columns are sortable.'
          ),
          createBullet(
            'Staged Search & Filters',
            'Search by Invoice #, Customer Name, Account #, or NetSuite ID (shortcut "/" to focus). Filter by Franchisee, Status (Open [default], Partial, Credited, Paid, Voided, All), and Date Range (All Time, Last 60 Days, This/Last Billing Month, Last 90 Days, or Custom Date Range).'
          ),
          createBullet(
            'Raising a NetSuite Credit Memo',
            'Click any invoice row to open the Credit Memo Drawer. Select line items (auto-selected for uncredited Open invoices), adjust Qty or Rate for partial credits, pick a Reason Chip (Service not performed, Billing rate adjustment, Duplicate charge, Customer goodwill credit) or enter a custom memo, and complete the 2-step confirmation to create the Credit Memo in NetSuite (/api/credit-memos/create).'
          ),
          createBullet(
            'Built-in Safeguards',
            'Credited and Voided invoices are locked against further credits. The drawer blocks duplicate NetSuite item IDs and enforces an explicit override warning if the credit exceeds remaining creditable balance.'
          ),

          new Paragraph({ spacing: { after: 120 } }),

          createHeading1('5. Invoicing Catalog & Bulk Data Tools'),
          createBullet(
            'Invoicing Catalog',
            'Manage NetSuite-mapped services (/admin/services), MP Products (/admin/products), monthly fuel surcharges & admin fees (/admin/surcharges-fees), and non-customer items (/admin/non-customer-items).'
          ),
          createBullet(
            'Bulk Import & Export (/admin/data)',
            'Use Admin Data Management for Bulk Export Invoices, Bulk Import Invoices (CSV), and Bulk Import Invoice Templates (CSV) to pre-populate recurring customer line items.'
          ),
          new Paragraph({ spacing: { after: 100 } }),
          createCalloutBox(
            'Support & Escalation Contacts',
            '• Accounts & Reconciliation Enquiries: accounts@mailplus.com.au\n• Missing Company / NetSuite Mapping Requests: mailplusit@mailplus.com.au',
            GREEN,
            'ECFDF5'
          ),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const outDocxPath = path.join(__dirname, '../docs/ProspectPlus_Head_Office_Customer_Invoicing_Guide.docx');
  const rootDocxPath = path.join(__dirname, '../MailPlus_Head_Office_Customer_Invoicing_Guide.docx');
  fs.writeFileSync(outDocxPath, buffer);
  fs.writeFileSync(rootDocxPath, buffer);
  console.log('Successfully generated Head Office Word document:', outDocxPath);
  console.log('Successfully generated Head Office Word document in root:', rootDocxPath);
}

generateHeadOfficeInvoicingDocx().catch((err) => {
  console.error('Error generating Head Office docx:', err);
  process.exit(1);
});
