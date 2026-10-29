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
  ImageRun,
  Header,
  Footer,
  PageNumber,
  PageBreak,
} = require('docx');

const NAVY = '095C7B';
const DARK_SLATE = '1E293B';
const LIGHT_BG = 'F8FAFC';
const ACCENT_BLUE = '0284C7';
const GREEN = '059669';
const RED = 'DC2626';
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
    spacing: { before: 320, after: 140 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 30, // 15pt
        color: NAVY,
        font: 'Calibri',
      }),
    ],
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
        size: 24, // 12pt
        color: DARK_SLATE,
        font: 'Calibri',
      }),
    ],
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
        size: 21, // 10.5pt
        color: ACCENT_BLUE,
        font: 'Calibri',
      }),
    ],
  });
}

function createParagraph(text, options = {}) {
  return new Paragraph({
    spacing: { after: options.after ?? 120, line: 276 },
    children: [
      new TextRun({
        text,
        bold: options.bold,
        italics: options.italic,
        color: options.color || DARK_SLATE,
        size: options.size || 21, // 10.5pt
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
        size: 20,
        font: 'Calibri',
      }),
      new TextRun({
        text: desc,
        color: DARK_SLATE,
        size: 20,
        font: 'Calibri',
      }),
    ],
  });
}

function createCalloutBullet(num, title, desc) {
  return new Paragraph({
    spacing: { after: 90, line: 260 },
    indent: { left: 200 },
    children: [
      new TextRun({
        text: `[${num}] `,
        bold: true,
        color: RED,
        size: 20,
        font: 'Calibri',
      }),
      new TextRun({
        text: `${title}: `,
        bold: true,
        color: NAVY,
        size: 20,
        font: 'Calibri',
      }),
      new TextRun({
        text: desc,
        color: DARK_SLATE,
        size: 20,
        font: 'Calibri',
      }),
    ],
  });
}

function createCalloutBox(title, text, borderColor = NAVY, bgColor = 'F0F9FF') {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
      left: { style: BorderStyle.SINGLE, size: 28, color: borderColor },
      right: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { fill: bgColor, type: ShadingType.CLEAR },
            margins: { top: 140, bottom: 140, left: 180, right: 180 },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: title,
                    bold: true,
                    size: 21,
                    color:
                      borderColor === GREEN
                        ? GREEN
                        : borderColor === AMBER
                        ? AMBER
                        : borderColor === RED
                        ? RED
                        : NAVY,
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { line: 260 },
                children: [
                  new TextRun({
                    text,
                    size: 19,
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

function tableHeaderCell(text, widthPercent) {
  return new TableCell({
    width: { size: widthPercent, type: WidthType.PERCENTAGE },
    shading: { fill: NAVY, type: ShadingType.CLEAR },
    margins: { top: 100, bottom: 100, left: 100, right: 100 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold: true,
            color: 'FFFFFF',
            size: 18,
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function tableBodyCell(text, widthPercent, isBold = false, bg = 'FFFFFF', color = DARK_SLATE) {
  return new TableCell({
    width: { size: widthPercent, type: WidthType.PERCENTAGE },
    shading: { fill: bg, type: ShadingType.CLEAR },
    borders: cleanBorders,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    children: [
      new Paragraph({
        spacing: { line: 250 },
        children: [
          new TextRun({
            text,
            bold: isBold,
            size: 18,
            color,
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function createImageBlock(imgBuffer, widthPx, heightPx, captionText) {
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 80 },
      children: [
        new ImageRun({
          type: 'png',
          data: imgBuffer,
          transformation: { width: widthPx, height: heightPx },
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: captionText,
          italics: true,
          size: 18,
          color: TEXT_MUTED,
          font: 'Calibri',
        }),
      ],
    }),
  ];
}

async function generateFranchiseeInvoicingDocx() {
  const imgDir = path.join(__dirname, '../docs/images');
  const imgStep1 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step1_hub.png'));
  const imgStep2 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step2_queue.png'));
  const imgStep3 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step3_customer_details.png'));
  const imgStep4 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step4_line_items.png'));
  const imgStep5 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step5_preview_submit.png'));
  const imgStep6 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step6_complete_month.png'));

  // Metadata Summary Table
  const metadataTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          tableBodyCell('Document Title', 25, true, LIGHT_BG, NAVY),
          tableBodyCell('Franchisee Monthly Customer Invoicing — Standard Operating Procedure & User Guide', 75, true, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Target Audience', 25, true, LIGHT_BG, NAVY),
          tableBodyCell('MailPlus Franchisees, Territory Owners & Franchise Operations Support', 75, false, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Portal Location', 25, true, LIGHT_BG, NAVY),
          tableBodyCell('ProspectPlus Portal -> Left Sidebar -> Customer Invoicing (/admin/customer-invoicing)', 75, false, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Billing Cycle Window', 25, true, LIGHT_BG, NAVY),
          tableBodyCell('1st–14th of Month: Automatically defaults to Previous Month | 15th+ of Month: Defaults to Current Month', 75, false, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Accounts & Support', 25, true, LIGHT_BG, NAVY),
          tableBodyCell('Accounts Team: accounts@mailplus.com.au | System Support: ankith.ravindran@mailplus.com.au', 75, false, 'FFFFFF'),
        ],
      }),
    ],
  });

  // 6-Step Overview Table
  const workflowSummaryRows = [
    ['Step 1', 'Open Customer Invoicing Hub', 'Navigate to Customer Invoicing, verify the active Billing Month, and review your territory KPIs (Signed, Needs Invoicing, Invoiced).'],
    ['Step 2', 'Launch Your Customer Queue', 'Click "Start / Continue Invoicing Queue" (or "+ Create Invoice" on a row) and use the Top Queue Switcher or Auto-Next to move through customers.'],
    ['Step 3', 'Verify Customer & Billing Details', 'Check Customer PO#, Location/Dept, and Billing Address. Select a saved company branch/PO Box address or override fields if needed.'],
    ['Step 4', 'Configure Services, Schedule & Fees', 'Use your Saved Customer Template or add Services/Extras. Select weekday schedules (M–F); state public holidays are automatically deducted.'],
    ['Step 5', 'Preview Tax Invoice & Submit', 'Review the live NetSuite Tax Invoice preview on the right and click "Submit Invoice". Submitted invoices are immediately locked for the month.'],
    ['Step 6', 'Complete Month & Reconcile', 'Click "Complete Invoicing for [Month]", mark any uninvoiced customers as "No Services" or "Need to Cancel", and notify Accounts.'],
  ].map((r, i) =>
    new TableRow({
      children: [
        tableBodyCell(r[0], 12, true, i % 2 === 0 ? 'FFFFFF' : LIGHT_BG, NAVY),
        tableBodyCell(r[1], 28, true, i % 2 === 0 ? 'FFFFFF' : LIGHT_BG),
        tableBodyCell(r[2], 60, false, i % 2 === 0 ? 'FFFFFF' : LIGHT_BG),
      ],
    })
  );

  const workflowOverviewTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          tableHeaderCell('Stage', 12),
          tableHeaderCell('Process Step', 28),
          tableHeaderCell('What You Need to Do', 60),
        ],
      }),
      ...workflowSummaryRows,
    ],
  });

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 }, // 0.75 inch margins for wide screenshots
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'MailPlus ProspectPlus | Franchisee Customer Invoicing SOP & User Guide',
                    size: 16,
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
                alignment: AlignmentType.SPACE_BETWEEN,
                children: [
                  new TextRun({
                    text: 'MailPlus Australia — Franchisee Operations & Billing Documentation',
                    size: 16,
                    color: TEXT_MUTED,
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: TEXT_MUTED,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          // Document Title Banner
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: 'MAILPLUS FRANCHISEE OPERATIONS MANUAL',
                bold: true,
                size: 20,
                color: ACCENT_BLUE,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: 'How to Create & Complete Monthly Customer Invoices',
                bold: true,
                size: 44,
                color: NAVY,
                font: 'Calibri',
              }),
            ],
          }),
          createParagraph(
            'A step-by-step visual guide for MailPlus Franchisees to review their signed customer list, generate monthly NetSuite Tax Invoices, save recurring templates, and submit monthly billing reconciliations.',
            { size: 22, color: TEXT_MUTED, after: 200 }
          ),

          metadataTable,
          new Paragraph({ spacing: { after: 200 } }),

          // Executive Overview
          createHeading1('Overview: The 6-Step Monthly Invoicing Process'),
          createParagraph(
            'At the end of each monthly billing cycle, Franchisees use the Customer Invoicing Portal in ProspectPlus to generate and submit official Tax Invoices directly to NetSuite for all active signed customers in their territory. The table below summarises the end-to-end process:'
          ),
          workflowOverviewTable,
          new Paragraph({ spacing: { after: 180 } }),

          createCalloutBox(
            'IMPORTANT: Automatic Billing Month Selection (First 2 Weeks Rule)',
            'When you open Customer Invoicing during the first two weeks of a calendar month (1st to 14th), ProspectPlus automatically selects the PREVIOUS month as your active billing period (for example, logging in between 1–14 October automatically selects September). From the 15th of the month onward, the portal defaults to the current month. You can also switch months manually at any time using the Month Switcher in the top banner.',
            NAVY,
            'F0F9FF'
          ),

          // STEP 1
          createHeading1('Step 1: Accessing the Customer Invoicing Hub & Reviewing Your Customers'),
          createParagraph(
            'Log in to the ProspectPlus portal with your Franchisee account. The Customer Invoicing Hub displays all Signed / Won customers assigned to your franchise territory along with their real-time billing status for the selected month.'
          ),

          ...createImageBlock(
            imgStep1,
            600,
            304,
            'Figure 1: Franchisee Customer Invoicing Hub — Top Banner, KPI Summary Cards, Filter Bar & Signed Customers List.'
          ),

          createHeading2('Key Controls on the Customer Invoicing Hub (Refer to Figure 1)'),
          createCalloutBullet(
            1,
            'Customer Invoicing Menu Item',
            'Click "Customer Invoicing" in the left-hand navigation sidebar under your Franchise Workspace to open the portal.'
          ),
          createCalloutBullet(
            2,
            'Billing Month Switcher',
            'Verify the active billing month (e.g., "September 2026 (Default)"). Use the left/right arrows (< / >) or click the dropdown to view or invoice a different month.'
          ),
          createCalloutBullet(
            3,
            'Start / Continue Invoicing Queue Button',
            'Click this white button to immediately open the first uninvoiced customer in your territory and step sequentially through your remaining customers one by one.'
          ),
          createCalloutBullet(
            4,
            'Complete Invoicing for [Month] Button',
            'Once you have finished creating invoices for all customers who had services during the month, click this yellow button to reconcile any uninvoiced accounts and notify Accounts.'
          ),
          createCalloutBullet(
            5,
            'Interactive KPI Filter Cards',
            'Click the "Needs Invoicing" (Amber) card to filter the table down to customers still awaiting an invoice, or click "Invoiced" (Green) to view completed invoices and your running monthly revenue total.'
          ),
          createCalloutBullet(
            6,
            'Create Invoice / View Submitted Action Button',
            'Click "+ Create Invoice" on any individual customer row to open their Invoicing Workbench. Once an invoice is submitted for the month, the row turns green and changes to "View Submitted" with a lock badge.'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 2
          createHeading1('Step 2: Navigating Your Customer Queue in the Invoicing Workbench'),
          createParagraph(
            'When you click "Start / Continue Invoicing Queue" or "+ Create Invoice", ProspectPlus opens the full-screen Split-View Invoicing Workbench. At the top of the screen is a sticky Command Bar that lets you move rapidly through your entire customer list without returning to the main table.'
          ),

          ...createImageBlock(
            imgStep2,
            600,
            196,
            'Figure 2: Sticky Top Command Bar & Sequential Customer Queue Switcher Popover.'
          ),

          createHeading2('Using the Sequential Queue Bar (Refer to Figure 2)'),
          createCalloutBullet(
            1,
            'Back to Customer Invoicing Hub',
            'Click "<- Customer Invoicing" at any time to return to your main territory customer list.'
          ),
          createCalloutBullet(
            2,
            'Customer Queue Dropdown & Progress Tracker',
            'Shows your current position in the territory list (e.g., "3/28"). Click it to open the Queue Popover where you can filter by All, Pending, or Done, see your completion percentage, or search for a customer by name or ID.'
          ),
          createCalloutBullet(
            3,
            'Next Uninvoiced Button',
            'Skips over customers that have already been invoiced and jumps straight to the next customer still marked as Pending for the billing month.'
          ),
          createCalloutBullet(
            4,
            'Auto-Next Toggle (ON / OFF)',
            'Turn "Auto-Next" ON to enable hands-free progression. Every time you submit an invoice, ProspectPlus will automatically advance to the next uninvoiced customer after 1.5 seconds (you can click "Stay Here" if you wish to remain on the page).'
          ),

          createCalloutBox(
            'PRO TIP: Keyboard Shortcuts for Fast Queue Navigation',
            'While inside the Invoicing Workbench, you can navigate between customers using your keyboard:\n• Alt + Left Arrow: Go to Previous Customer\n• Alt + Right Arrow: Go to Next Customer\n• Alt + N: Jump directly to the Next Uninvoiced Customer',
            GREEN,
            'ECFDF5'
          ),
          new Paragraph({ spacing: { after: 140 } }),

          // STEP 3
          createHeading1('Step 3: Verifying Customer Information, Address & Billing Period'),
          createParagraph(
            'The left side of the workbench contains your invoice configuration cards. Start by reviewing Card 1 (Customer Information) and Card 2 (Billing Period & Invoice Date).'
          ),

          ...createImageBlock(
            imgStep3,
            570,
            274,
            'Figure 3: Card 1 (Customer Information & Billing Address) and Card 2 (Billing Period & Invoice Date).'
          ),

          createHeading2('Customer Details & Billing Range Rules (Refer to Figure 3)'),
          createCalloutBullet(
            1,
            'Franchisee / Territory & Invoice Type (Auto-Synced & Locked)',
            'Your Franchisee Name, NetSuite Franchisee ID, and the "Service" Invoice Type are automatically populated and locked to ensure accurate territory commission and revenue attribution.'
          ),
          createCalloutBullet(
            2,
            'Customer PO# & Location / Department (Editable)',
            'If your customer requires a Purchase Order Number (e.g., "PO-98421"), Location, or Department code on their Tax Invoice, enter it here. It will appear immediately on the live Tax Invoice preview.'
          ),
          createCalloutBullet(
            3,
            'Billing Address Selector & Custom Override',
            'Click "Select Company Address" to choose between the customer’s Primary Billing Address, Head Office, PO Box, or linked Site/Branch addresses. If you need to adjust the Attention line, street, or ABN for this invoice, click "Edit Fields".'
          ),
          createCalloutBullet(
            4,
            'Billing Period, Invoice Date & Payment Terms',
            'Start Date, End Date, and Invoice Date are automatically locked to the selected billing month (e.g., 01/09/2026 to 30/09/2026). Payment Terms (default "Net 15 Days") are managed by Admin/Finance and automatically calculate the Due Date.'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 4
          createHeading1('Step 4: Configuring Services, Weekday Schedules, Templates & Surcharges'),
          createParagraph(
            'Scroll down to Card 3 (Line Items), Card 4 (Account Administration Fee), and Card 5 (Fuel Surcharge) to configure the billable services and extras for the customer.'
          ),

          ...createImageBlock(
            imgStep4,
            570,
            277,
            'Figure 4: Line Items Editor, Interactive Weekday Schedule, Public Holiday Deduction, Saved Templates & Surcharges.'
          ),

          createHeading2('How to Configure Line Items & Surcharges (Refer to Figure 4)'),
          createCalloutBullet(
            1,
            '+ Add Service & + Add Extra Buttons',
            'Click "+ Add Service" to add recurring postal/courier services (e.g., AMPO - Morning Post Office Clear, PMPO - Afternoon Post Office Delivery, D2D - Door to Door Delivery, BNK - Banking). Click "+ Add Extra" to add ad-hoc or ancillary charges (e.g., Extra Pick Up, Additional Mailbags, Wait Time).'
          ),
          createCalloutBullet(
            2,
            'Save / Update Customer Invoice Template',
            'Click "Save as Template" (or "Update Template") to save a customer’s recurring services, weekday schedules, rates, and fee settings. Next month, the green "Saved Customer Invoice Template Applied" banner will load their entire setup automatically!'
          ),
          createCalloutBullet(
            3,
            'Interactive Weekday Schedule & Automatic Public Holiday Deduction',
            'For every Service line, click the weekday buttons (M, T, W, T, F) or use the "Presets" menu (Daily Mon–Fri, 3 Days Mon/Wed/Fri, 2 Days Tue/Thu). ProspectPlus automatically counts the exact working days in that month and automatically deducts state public holidays based on the customer’s state (displaying a badge such as "-1 NSW holiday(s) deducted").'
          ),
          createCalloutBullet(
            4,
            'Days / Qty, Rate (ex GST), GST Toggle & Line Memo',
            'Verify or edit the calculated Days/Qty and the ex-GST unit Rate. The GST button defaults to "10%" (Taxable) and displays both ex-GST and inc-GST amounts; click it if an item is GST Free. Click "+ Memo" to add an optional custom description under any line item.'
          ),
          createCalloutBullet(
            5,
            'Account Administration Fee ($9.00 ex GST / $9.90 inc GST)',
            'Checked by default unless the customer is marked exempt in their company profile. Note: NetSuite does not allow submitting an invoice with ONLY an Administration Fee—at least one Service or Extra line item must be present.'
          ),
          createCalloutBullet(
            6,
            'Include Fuel Surcharge',
            'Tick "Include Fuel Surcharge" to apply the percentage surcharge to the invoice subtotal. The rate automatically pulls from the customer’s specific profile rate or defaults to the official MailPlus monthly fuel surcharge rate.'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 5
          createHeading1('Step 5: Live Tax Invoice Preview, Special Customers & Submitting to NetSuite'),
          createParagraph(
            'As you configure line items on the left, the right column displays a real-time preview of the official NetSuite Tax Invoice. Always verify the preview before clicking Submit.'
          ),

          ...createImageBlock(
            imgStep5,
            585,
            278,
            'Figure 5: Live NetSuite Tax Invoice Preview, Submit Invoice Button, Post-Submission Lock & Secure Cash Split Rule.'
          ),

          createHeading2('Reviewing, Submitting & Understanding Special Rules (Refer to Figure 5)'),
          createCalloutBullet(
            1,
            'Live Tax Invoice Preview',
            'Verify the Bill To address, Customer PO#, Invoice Date, Due Date, line item descriptions, working days count, Subtotal (Ex GST), GST (10%), and Total (Inc GST), as well as your franchisee remittance details at the bottom.'
          ),
          createCalloutBullet(
            2,
            'Submit Invoice Button',
            'Click "Submit Invoice ($XXX.XX AUD)" (located at the bottom of the preview or in the top-right command bar) to push the invoice live into NetSuite.'
          ),
          createCalloutBullet(
            3,
            'Post-Submission Read-Only Lock Banner',
            'Immediately after submission, NetSuite returns an official Invoice Document ID (e.g., "#INV-409281") and locks the customer’s invoice for that billing period so it cannot be accidentally duplicated or altered. Click "Next Uninvoiced" to continue your queue.'
          ),
          createCalloutBullet(
            4,
            'Special Customer Rule: Secure Cash Multi-Account Billing',
            'When invoicing a Secure Cash Parent Account, ProspectPlus automatically enforces the dual-account billing rule: Section A bills ONLY Counter Banking services to the Secure Cash Parent Account, while Section B automatically routes all other services (AMPO, PMPO, extras, Admin Fee, and Fuel Surcharge) to the Linked End-Customer Account. Clicking "Submit 2 Invoices" creates both NetSuite invoices in one step.'
          ),

          new Paragraph({ spacing: { after: 140 } }),

          // STEP 6
          createHeading1('Step 6: Completing Monthly Invoicing & Reconciling Uninvoiced Customers'),
          createParagraph(
            'After you have created invoices for all active customers who received services during the month, you must formally complete your monthly invoicing run so the MailPlus Accounts team knows your territory billing is finalised.'
          ),

          ...createImageBlock(
            imgStep6,
            550,
            359,
            'Figure 6: Complete Monthly Invoicing Dialog — Reconciling Uninvoiced Customers & Notifying Accounts.'
          ),

          createHeading2('How to Reconcile Uninvoiced Customers & Notify Accounts (Refer to Figure 6)'),
          createParagraph(
            'Click the yellow "Complete Invoicing for [Month]" button on the Customer Invoicing Hub (or "Complete Month" inside the workbench). If any signed customers in your territory do not have an invoice for the month, the dialog will ask you to select a reason for each remaining customer:'
          ),
          createCalloutBullet(
            1,
            'Bulk "Mark Unselected as No Services" Shortcut',
            'If several uninvoiced customers simply had no ad-hoc pickups or services during the month, click "Mark Unselected as No Services" to assign them in one click.'
          ),
          createCalloutBullet(
            2,
            'Option A — "No Services for Month" (Customer Remains Active)',
            'Select "No Services for Month" if the customer is still an active client but did not use any billable services during this specific billing period (e.g., holiday closure, seasonal pause, or ad-hoc account). You can enter an optional note for Accounts.'
          ),
          createCalloutBullet(
            3,
            'Option B — "Need to Cancel" (Raises Formal CS Cancellation Request)',
            'Select "Need to Cancel" if the customer has permanently ceased service or closed their business. You will be prompted to select a Cancellation Reason, Effective Last Service Date, and optional notes. Submitting this will automatically create a formal Cancellation Request in the CS Requests queue for Customer Success to process.'
          ),
          createCalloutBullet(
            4,
            'Confirm & Notify Accounts Button',
            'Once every uninvoiced customer has been assigned either "No Services for Month" or "Need to Cancel" (0 unselected remaining), click "Confirm & Notify Accounts". ProspectPlus immediately sends an official completion summary report to accounts@mailplus.com.au and displays a green "Monthly Invoicing Completed" badge on your portal.'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // SECTION 7: TROUBLESHOOTING & QUICK CHECKLIST
          createHeading1('Section 7: Troubleshooting & Monthly Franchisee Checklist'),
          createHeading2('What to Do If a NetSuite Invoice Submission Error Occurs'),
          createParagraph(
            'If NetSuite rejects an invoice submission (for example, due to a customer record sync issue or network timeout), a red diagnostic banner will appear at the top of the workbench with three built-in support actions:'
          ),
          createBullet(
            'Copy Error',
            'Copies the full technical NetSuite diagnostic payload to your clipboard.'
          ),
          createBullet(
            'Screenshot',
            'Automatically captures and downloads a PNG screenshot of your current invoice screen.'
          ),
          createBullet(
            'Send Email',
            'Opens a pre-filled support email addressed to Ankith Ravindran (ankith.ravindran@mailplus.com.au) containing the customer ID, franchisee ID, and error details so it can be resolved quickly.'
          ),

          new Paragraph({ spacing: { after: 120 } }),
          createHeading2('Quick Monthly Invoicing Checklist for Franchisees'),
          createBullet(
            '1. Check Your Billing Period',
            'Confirm the month selector at the top of Customer Invoicing shows the correct billing month (auto-defaults to the previous month between the 1st and 14th).'
          ),
          createBullet(
            '2. Filter by "Needs Invoicing"',
            'Click the amber "Needs Invoicing" KPI card or click "Start Invoicing Queue" to work through your pending signed customers.'
          ),
          createBullet(
            '3. Save Templates for Repeat Customers',
            'Click "Save as Template" on any customer with regular monthly services so future months load in one click.'
          ),
          createBullet(
            '4. Verify Weekday Schedules & Holiday Deductions',
            'Check that M–F service frequencies match the customer’s schedule and review the automatic state public holiday deduction badge.'
          ),
          createBullet(
            '5. Check Admin Fee & Fuel Surcharge',
            'Confirm Account Administration Fee ($9.00 ex GST) and Fuel Surcharge settings before clicking "Submit Invoice".'
          ),
          createBullet(
            '6. Click "Complete Invoicing for [Month]"',
            'Reconcile any remaining uninvoiced accounts as "No Services for Month" or "Need to Cancel", then click "Confirm & Notify Accounts" to send your completion report to accounts@mailplus.com.au.'
          ),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const outDocxPath = path.join(__dirname, '../docs/ProspectPlus_Franchisee_Customer_Invoicing_Guide.docx');
  const rootDocxPath = path.join(__dirname, '../MailPlus_Franchisee_Customer_Invoicing_Guide.docx');
  fs.writeFileSync(outDocxPath, buffer);
  fs.writeFileSync(rootDocxPath, buffer);
  console.log('Successfully generated Word document:', outDocxPath);
  console.log('Successfully generated Word document in root:', rootDocxPath);
}

generateFranchiseeInvoicingDocx().catch((err) => {
  console.error('Error generating docx:', err);
  process.exit(1);
});

