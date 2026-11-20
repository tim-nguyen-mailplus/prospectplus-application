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
    spacing: { before: 280, after: 120 },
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
    spacing: { before: 200, after: 80 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 23, // 11.5pt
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
        size: options.size || 21, // 10.5pt
        font: 'Calibri',
      }),
    ],
  });
}

function createBullet(title, desc) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 75, line: 255 },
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
    spacing: { after: 75, line: 255 },
    indent: { left: 160 },
    children: [
      new TextRun({
        text: `[${num}] `,
        bold: true,
        color: RED,
        size: 20,
        font: 'Calibri',
      }),
      new TextRun({
        text: `${title} — `,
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
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
            children: [
              new Paragraph({
                spacing: { after: 50 },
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
                spacing: { line: 255 },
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
    margins: { top: 90, bottom: 90, left: 100, right: 100 },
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
    margins: { top: 75, bottom: 75, left: 100, right: 100 },
    children: [
      new Paragraph({
        spacing: { line: 245 },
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
      spacing: { before: 100, after: 60 },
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
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: captionText,
          italics: true,
          size: 17,
          color: TEXT_MUTED,
          font: 'Calibri',
        }),
      ],
    }),
  ];
}

async function generateFranchiseeInvoicingDocx() {
  const imgDir = path.join(__dirname, '../docs/images');
  const imgOverviewFlow = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_overview_flow.png'));
  const imgStep1 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step1_hub.png'));
  const imgStep2 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step2_queue.png'));
  const imgStep3 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step3_customer_details.png'));
  const imgStep4 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step4_line_items.png'));
  const imgStep5 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step5_preview_submit.png'));
  const imgStep6 = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_step6_complete_month.png'));
  const imgRecGuide = fs.readFileSync(path.join(imgDir, 'franchisee_invoicing_reconciliation_guide.png'));

  // Quick-Reference Info Table (Friendly & Concise)
  const quickInfoTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          tableBodyCell('Where to Go', 26, true, LIGHT_BG, NAVY),
          tableBodyCell('ProspectPlus Portal → Left Menu → Customer Invoicing', 74, false, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Who This Is For', 26, true, LIGHT_BG, NAVY),
          tableBodyCell('All MailPlus Franchisees & Territory Partners', 74, false, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Which Month Opens?', 26, true, LIGHT_BG, NAVY),
          tableBodyCell('1st–14th of the month: Last month opens automatically  |  15th onward: Current month opens', 74, false, 'FFFFFF'),
        ],
      }),
      new TableRow({
        children: [
          tableBodyCell('Need Help?', 26, true, LIGHT_BG, NAVY),
          tableBodyCell('Accounts: accounts@mailplus.com.au  |  Tech Support: ankith.ravindran@mailplus.com.au', 74, false, 'FFFFFF'),
        ],
      }),
    ],
  });

  // Quick Checklist Table at the end
  const checklistRows = [
    ['1. Check the Month', 'Make sure the billing month at the top is the one you want to invoice.'],
    ['2. Start Your Queue', 'Click "Start / Continue Invoicing Queue" and turn Auto-Next ON to save clicks.'],
    ['3. Save Templates', 'Click "Save as Template" on regular customers so next month loads in 1 click.'],
    ['4. Check Days & Holidays', 'Verify M–F days — state public holidays are automatically deducted for you.'],
    ['5. Submit & Lock', 'Review the live Tax Invoice on the right, then click "Submit Invoice".'],
    ['6. Complete the Month', 'Click "Complete Invoicing for [Month]", pick a reason for any uninvoiced accounts, and notify Accounts!'],
  ].map((r, i) =>
    new TableRow({
      children: [
        tableBodyCell(r[0], 30, true, i % 2 === 0 ? 'FFFFFF' : LIGHT_BG, NAVY),
        tableBodyCell(r[1], 70, false, i % 2 === 0 ? 'FFFFFF' : LIGHT_BG),
      ],
    })
  );

  const checklistTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          tableHeaderCell('Monthly Step', 30),
          tableHeaderCell('What to Check Before You Move On', 70),
        ],
      }),
      ...checklistRows,
    ],
  });

  const doc = new Document({
    creator: 'MailPlus ProspectPlus Operations',
    title: 'MailPlus Franchisee Customer Invoicing Guide',
    description: 'Visual step-by-step guide for MailPlus franchisees to create monthly customer invoices in ProspectPlus.',
    sections: [
      {
        properties: {
          page: {
            margin: { top: 820, right: 820, bottom: 820, left: 820 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'MailPlus ProspectPlus  |  Franchisee Customer Invoicing Guide',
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
                    text: 'MailPlus Australia — Franchisee Quick-Start Guide   |   Page ',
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
          // COVER / INTRO HEADER BANNER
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
                            text: 'MAILPLUS FRANCHISEE GUIDE',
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
                            text: 'How to Invoice Your Customers in ProspectPlus',
                            bold: true,
                            size: 38,
                            color: 'FFFFFF',
                            font: 'Calibri',
                          }),
                        ],
                      }),
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: 'A simple, visual walkthrough for creating monthly customer invoices, saving templates, and closing off your month with Accounts.',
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

          createParagraph(
            'Welcome! Creating your monthly customer invoices in ProspectPlus is designed to be fast and stress-free. Everything lives in one place, public holidays are deducted automatically, and once you save a customer template, future months take just a couple of clicks.'
          ),

          quickInfoTable,

          new Paragraph({ spacing: { after: 120 } }),

          // VISUAL 6-STEP JOURNEY DIAGRAM
          ...createImageBlock(
            imgOverviewFlow,
            610,
            158,
            'At a Glance: Your 6-step monthly invoicing flow from start to finish.'
          ),

          createCalloutBox(
            'Good to Know: How the Billing Month Auto-Selects',
            'If you log in between the 1st and 14th of the month, ProspectPlus automatically opens last month so you can finish billing for the month that just ended. From the 15th onward, it opens the current month. Need a different month? Just use the < and > arrows at the top.',
            GREEN,
            'ECFDF5'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 1
          createHeading1('Step 1: Open Your Customer Invoicing Hub'),
          createParagraph(
            'This is your home base for monthly billing. At a glance, you can see how many customers are invoiced, who is still waiting, and your 3-step progress bar for the month.'
          ),

          ...createImageBlock(
            imgStep1,
            610,
            351,
            'Figure 1: Your Customer Invoicing Hub — track progress, filter customers, and launch your queue.'
          ),

          createCalloutBullet(
            1,
            'Customer Invoicing',
            'Click Customer Invoicing in the left menu to open your territory hub.'
          ),
          createCalloutBullet(
            2,
            'Billing Month Switcher',
            'Check the month shown here (or use < / > to switch). Between the 1st–14th it defaults to last month.'
          ),
          createCalloutBullet(
            3,
            'Start / Continue Invoicing Queue',
            'Click this to jump straight into your first uninvoiced customer and work through your list one by one.'
          ),
          createCalloutBullet(
            4,
            'Complete Invoicing Button',
            'Once you have invoiced all customers who had services this month, click this yellow button to wrap up and notify Accounts.'
          ),
          createCalloutBullet(
            5,
            'Needs Invoicing Card',
            'Click this amber card anytime to filter your table down to only the customers still waiting for an invoice.'
          ),
          createCalloutBullet(
            6,
            '+ Create Invoice',
            'Want to invoice a specific customer? Click + Create Invoice on their row. Rows with a green "Template Saved" tag load your saved setup automatically!'
          ),

          new Paragraph({ spacing: { after: 60 } }),
          createCalloutBox(
            'Good to Know: MP Products Invoices',
            'If a customer already has an MP Products invoice for the month, you’ll see a purple "MP Products: $XXX.XX" badge under Needs Invoicing (and inside Complete Month). You only need to create an invoice if they also received courier/postal services — otherwise, use the 1-click "Mark MP Products as No Services" button when completing the month.',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ spacing: { after: 60 } }),
          createCalloutBox(
            'Tip: Using the Filter Bar',
            'If you search by customer name, ID, or status in the filter bar, click the blue "Apply Filters" button on the right to refresh the list.',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 2
          createHeading1('Step 2: Glide Through Your Customer Queue'),
          createParagraph(
            'Inside the Invoicing Workbench, the top bar helps you move smoothly from one customer to the next without ever having to go back to the main list.'
          ),

          ...createImageBlock(
            imgStep2,
            610,
            199,
            'Figure 2: The Top Command Bar — switch customers, search your queue, or turn on Auto-Next.'
          ),

          createCalloutBullet(
            1,
            'Back to Hub',
            'Click ← Customer Invoicing anytime to return to your main customer table.'
          ),
          createCalloutBullet(
            2,
            'Queue Switcher (e.g. 3 / 28)',
            'Click to open your full customer list. Filter by Pending or Done, or search by name/ID to jump to anyone.'
          ),
          createCalloutBullet(
            3,
            'Next Uninvoiced',
            'Skips anyone you have already invoiced and jumps straight to the next pending customer.'
          ),
          createCalloutBullet(
            4,
            'Auto-Next Toggle (Recommended!)',
            'Switch Auto-Next ON for hands-free flow — 1.5 seconds after you submit an invoice, ProspectPlus automatically opens your next uninvoiced customer.'
          ),

          new Paragraph({ spacing: { after: 60 } }),
          createCalloutBox(
            'Keyboard Shortcuts for Power Users',
            'Alt + Left Arrow = Previous Customer   |   Alt + Right Arrow = Next Customer   |   Alt + N = Jump to Next Uninvoiced Customer',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ spacing: { after: 100 } }),

          // STEP 3
          createHeading1('Step 3: Quick Check of Customer & Billing Details'),
          createParagraph(
            'Most of this card is filled in for you automatically. Just give the address and PO number a quick glance before adding your services.'
          ),

          ...createImageBlock(
            imgStep3,
            580,
            279,
            'Figure 3: Customer Info & Billing Period — PO#, address selector, and automatic payment due dates.'
          ),

          createCalloutBullet(
            1,
            'Your Territory & Invoice Type',
            'Pre-filled and locked to your franchisee name and "Service" invoice type.'
          ),
          createCalloutBullet(
            2,
            'Customer PO# & Location / Dept',
            'If a Customer PO# is saved on their profile, it appears here automatically. You can also type or update it anytime.'
          ),
          createCalloutBullet(
            3,
            'Billing Address',
            'Need a different branch or PO Box? Click "Select Company Address" to pick a saved address, or click "Edit Fields" to tweak the Attention line, street, or ABN.'
          ),
          createCalloutBullet(
            4,
            'Billing Dates & Payment Terms',
            'The month start/end dates and invoice date are set for you. Payment Terms (usually Net 15 Days) follow the customer’s profile rules.'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 4
          createHeading1('Step 4: Set Services, Days & Save Your Template'),
          createParagraph(
            'This is where you confirm what services the customer received. Select their pickup days (M–F) and ProspectPlus does the calendar math — including deducting state public holidays!'
          ),

          ...createImageBlock(
            imgStep4,
            580,
            282,
            'Figure 4: Services & Line Items — pick weekday schedules, auto-deduct public holidays, and save templates.'
          ),

          createCalloutBullet(
            1,
            '+ Add Service / + Add Extra',
            'Add regular services (AMPO, PMPO, D2D, BNK) or one-off extras (Additional Pick Up, Extra Bags, Wait Time).'
          ),
          createCalloutBullet(
            2,
            'Save as Template (Huge Time-Saver!)',
            'Click "Save as Template" once you set up a regular customer. Next month, their services, days, rates, and fee settings load automatically.'
          ),
          createCalloutBullet(
            3,
            'M–F Weekday Schedule & Holiday Deduction',
            'Tap M, T, W, T, F (or pick a preset like Daily Mon–Fri). ProspectPlus counts the exact working days and automatically subtracts state public holidays (shown with the ⚡ holiday badge).'
          ),
          createCalloutBullet(
            4,
            'Days / Qty, Rate & Memo',
            'Adjust Days/Qty or click any Rate (ex GST) to type a custom price. You can also toggle GST (10% vs Free) or add a quick + Memo note.'
          ),
          createCalloutBullet(
            5,
            'Account Admin Fee ($9.00 ex GST)',
            'Included automatically unless the customer is marked exempt. (Note: An invoice needs at least one service or extra — it cannot be Admin Fee only.)'
          ),
          createCalloutBullet(
            6,
            'Include Fuel Surcharge',
            'Tick this box to apply the customer’s fuel rate or the official MailPlus monthly fuel surcharge (automatically hidden if the customer is exempt).'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 5
          createHeading1('Step 5: Preview the Tax Invoice & Submit'),
          createParagraph(
            'Check the live Tax Invoice preview on the right side of your screen. When everything looks right, hit Submit — your invoice is sent straight to NetSuite and locked so it can never be double-billed.'
          ),

          ...createImageBlock(
            imgStep5,
            600,
            285,
            'Figure 5: Live Tax Invoice Preview & Submission — what you see is what your customer receives.'
          ),

          createCalloutBullet(
            1,
            'Live Tax Invoice Preview',
            'Updates instantly as you edit services, PO#, or fees — showing GST, Subtotal, Total (Inc GST), and payment details.'
          ),
          createCalloutBullet(
            2,
            'Submit Invoice',
            'Click "Submit Invoice ($XXX.XX AUD)" to create the official Tax Invoice in NetSuite.'
          ),
          createCalloutBullet(
            3,
            'Locked After Submission',
            'Once submitted, you’ll see the official NetSuite ID (e.g. #INV-409281) and a green lock banner. If Auto-Next is ON, you’ll move to the next customer automatically!'
          ),
          createCalloutBullet(
            4,
            'Secure Cash Accounts',
            'For Secure Cash parent accounts, ProspectPlus automatically splits Counter Banking (Section A → Secure Cash) from all other services/fees (Section B → End-Customer) and submits both invoices in one click.'
          ),

          new Paragraph({ spacing: { after: 60 } }),
          createCalloutBox(
            'What If an Invoice Fails to Submit?',
            'If NetSuite ever shows a red error banner, don’t worry! You’ll see three handy buttons right in the banner: Copy Error, Screenshot, and Send Email. Click "Send Email" to send the exact details straight to Support (ankith.ravindran@mailplus.com.au) so we can fix it fast.',
            RED,
            'FEF2F2'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 6
          createHeading1('Step 6: Complete the Month & Reconcile'),
          createParagraph(
            'Once you’ve invoiced everyone who had services this month, there’s one final step: click the yellow "Complete Invoicing for [Month]" button so Accounts knows you’re finished.'
          ),

          ...createImageBlock(
            imgRecGuide,
            600,
            141,
            'Quick Guide: The 3 things you can do when wrapping up your month.'
          ),

          ...createImageBlock(
            imgStep6,
            575,
            440,
            'Figure 6: Complete Monthly Invoicing Dialog — report any missing companies, reconcile uninvoiced accounts, and notify Accounts.'
          ),

          createCalloutBullet(
            1,
            'Can’t Find a Company in Your List?',
            'If you serviced a customer this month who doesn’t appear in your list, type their Company Name (and any helpful details) right at the top and click "+ Add Company". Accounts will be notified to add them for you.'
          ),
          createCalloutBullet(
            2,
            'Mark Unselected as "No Services"',
            'Got several ad-hoc customers who didn’t use MailPlus this month? Click this shortcut to mark all remaining unselected customers as "No Services" in one click.'
          ),
          createCalloutBullet(
            3,
            'No Services for Month',
            'Pick this for active customers who simply had no pickups or jobs this month (e.g. ad-hoc or seasonal pause). You can add an optional note.'
          ),
          createCalloutBullet(
            4,
            'Need to Cancel',
            'Pick this if the customer has permanently stopped or closed. Add a reason and last service date — this automatically creates a Cancellation Request for Customer Success.'
          ),
          createCalloutBullet(
            5,
            'Confirm & Notify Accounts',
            'Once every uninvoiced customer is marked (and any missing companies are added), click "Confirm & Notify Accounts" to send your monthly wrap-up to accounts@mailplus.com.au. You’re done for the month!'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // QUICK CHEAT SHEET
          createHeading1('Monthly Invoicing Cheat Sheet'),
          createParagraph(
            'Keep this 1-minute checklist handy each month to make sure nothing gets missed:'
          ),
          new Paragraph({ spacing: { after: 80 } }),
          checklistTable,
          new Paragraph({ spacing: { after: 160 } }),
          createCalloutBox(
            'Still Need a Hand?',
            '• Billing or customer rate questions: accounts@mailplus.com.au\n• Portal bugs or NetSuite submission errors: Use the "Send Email" button on the error banner or email ankith.ravindran@mailplus.com.au',
            NAVY,
            'F0F9FF'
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
