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
  const imgStep1Hub = fs.readFileSync(path.join(imgDir, 'live_step1_hub.png'));
  const imgStep2Create = fs.readFileSync(path.join(imgDir, 'live_step2_create_invoice.png'));
  const imgStep3Complete1 = fs.readFileSync(path.join(imgDir, 'live_step3_complete_step1.png'));
  const imgStep4Complete2 = fs.readFileSync(path.join(imgDir, 'live_step4_complete_step2.png'));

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

          createCalloutBox(
            'Good to Know: How the Billing Month Auto-Selects',
            'If you log in between the 1st and 14th of the month, ProspectPlus automatically opens last month so you can finish billing for the month that just ended. From the 15th onward, it opens the current month. Need a different month? Just use the < and > arrows in the Filter bar.',
            GREEN,
            'ECFDF5'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 1: HUB
          createHeading1('Step 1: Open Your Customer Invoicing Hub'),
          createParagraph(
            'This is your home base for monthly billing. At a glance, you can see how many customers are invoiced, who is still waiting, and launch your invoicing queue.'
          ),

          ...createImageBlock(
            imgStep1Hub,
            600,
            474,
            'Figure 1: Your Customer Invoicing Hub — track progress, filter customers, and start invoicing.'
          ),

          createBullet(
            'Customer Invoicing',
            'Select Customer Invoicing under Finance & Accounting in the left navigation menu to see all of your signed customers for the month.'
          ),
          createBullet(
            'Start Invoicing Queue',
            'Click Start Invoicing Queue to jump straight to your first customer who still needs an invoice. Clicking this — or clicking + Create Invoice on any row — opens the invoice screen in a new browser tab so your main list stays open in the background.'
          ),
          createBullet(
            'Needs Invoicing Summary',
            'Click Needs Invoicing in the summary bar anytime to filter your list down to customers still waiting on an invoice.'
          ),
          createBullet(
            '+ Create Invoice',
            'Click + Create Invoice next to any customer to open their invoice in a new tab. Customers with a green Template Saved badge load your saved services, days, and rates automatically.'
          ),
          createBullet(
            'Complete Invoicing',
            'Once you’ve invoiced everyone who had services this month, click Complete Invoicing for [Month] to review your numbers, account for uninvoiced customers, and lock the month.'
          ),

          new Paragraph({ spacing: { after: 60 } }),
          createCalloutBox(
            'Good to Know: MP Products Invoices',
            'If a customer already has an MP Products invoice for the month, you’ll see an MP Products badge. You only need to create an invoice if they also received courier or postal services — otherwise, you can mark them as "No Services" in one click when completing the month.',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 2: CREATE INVOICE
          createHeading1('Step 2: Create & Submit Your Customer Invoice'),
          createParagraph(
            'Inside the invoice screen, your customer details, weekday schedule, public holiday deductions, and live Tax Invoice preview are all in one place.'
          ),

          ...createImageBlock(
            imgStep2Create,
            600,
            475,
            'Figure 2: Create Invoice Screen — customer details, weekday schedule, searchable services, and live Tax Invoice preview.'
          ),

          createHeading2('Move Smoothly Through Your Customer List'),
          createBullet(
            'Back to Customer Invoicing',
            'Click ← Customer Invoicing in the top bar anytime to return to your main list.'
          ),
          createBullet(
            'Customer Switcher & Next Uninvoiced',
            'Use the customer dropdown (e.g. 1 / 49) to jump to any account, or click Next Uninvoiced to skip past customers you have already invoiced.'
          ),
          createBullet(
            'Auto-Next (Recommended)',
            'Turn Auto-Next ON if you want ProspectPlus to move on for you — 1.5 seconds after you submit an invoice, it automatically opens the next customer in your queue. (Keyboard shortcuts: Alt + Left, Alt + Right, Alt + N.)'
          ),

          createHeading2('Check Customer Details'),
          createBullet(
            'Customer Name & Territory',
            'Your customer’s name and territory are already filled in and locked for you.'
          ),
          createBullet(
            'Customer PO#',
            'If the customer has a purchase order number saved on their profile, it appears automatically — or you can type one in if they need a PO on their invoice.'
          ),
          createParagraph(
            'Everything else — their billing address, billing period, invoice date, and payment terms — is set up and locked automatically, so you don’t need to touch any of it.',
            { italic: true, color: TEXT_MUTED }
          ),

          createHeading2('Add Services, Pick Service Days & Save Templates'),
          createBullet(
            '+ Add Service / + Add Extra',
            'Use the search box inside + Add Service to find regular services (AMPO, PMPO, D2D, BNK), or + Add Extra for one-off items (Additional Pick Up, Extra Bags, Wait Time).'
          ),
          createBullet(
            'Save as Template',
            'For regular customers, click Save as Template (or Update Template) so their services, days, rates, and fee settings load in one click next month.'
          ),
          createBullet(
            'Weekday Schedule & Public Holidays',
            'Tap M, T, W, T, F (or choose a preset) to match the days you serviced the customer. ProspectPlus counts the working days in the month and automatically deducts state public holidays.'
          ),
          createBullet(
            'Days / Qty, Rate & Memo',
            'Adjust the number of days or quantity if needed, click any Rate (ex GST) to update it, or click + Memo to add a note to that line.'
          ),
          createBullet(
            'Account Administration Fee & Fuel Surcharge',
            'Applied automatically based on the customer’s profile settings and the current MailPlus monthly fuel surcharge rate. (Every invoice needs at least one service or extra — you can’t submit an invoice with only the Admin Fee.)'
          ),

          createHeading2('Preview the Tax Invoice & Submit'),
          createBullet(
            'Live Tax Invoice Preview',
            'As you make changes on the left, the Tax Invoice preview on the right updates straight away so you can double-check everything before sending.'
          ),
          createBullet(
            'Submit Invoice',
            'When everything looks right, click Submit Invoice ($XXX.XX AUD) to send the invoice to NetSuite. If you need to tweak something before wrapping up the month, you can still click View / Edit from the hub until you lock the month.'
          ),

          new Paragraph({ spacing: { after: 60 } }),
          createCalloutBox(
            'What If an Invoice Fails to Submit?',
            'If NetSuite ever shows a red error banner, don’t worry! You’ll see three handy buttons right in the banner: Copy Error, Screenshot, and Send Email. Click "Send Email" to send the exact details straight to Support (ankith.ravindran@mailplus.com.au) so we can fix it fast.',
            RED,
            'FEF2F2'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          // STEP 3: COMPLETE MONTH (2 STEPS)
          createHeading1('Step 3: Wrap Up, Compare & Lock the Month'),
          createParagraph(
            'Once you’ve finished invoicing your active customers, click Complete Invoicing for [Month] to walk through a quick 2-step check before closing off the month.'
          ),

          createHeading2('Step 1 of 2: Compare This Month Against Your 3-Month Average'),
          ...createImageBlock(
            imgStep3Complete1,
            560,
            523,
            'Figure 3: Complete Monthly Invoicing (Step 1) — compare your current month against your past 3 months average.'
          ),
          createParagraph(
            'Check your Monthly Total Invoiced, Avg Rate / Customer, and Customers Invoiced against your past 3 months average, along with the customer-by-customer table below, so you can spot any unusual jumps or drops before locking things in. When everything looks good, click Next: Uninvoiced Customers.'
          ),

          new Paragraph({ children: [new PageBreak()] }),

          createHeading2('Step 2 of 2: Account for Uninvoiced Customers & Lock the Month'),
          ...createImageBlock(
            imgStep4Complete2,
            460,
            550,
            'Figure 4: Complete Monthly Invoicing (Step 2) — choose No Services or Need to Cancel for any uninvoiced customers, then Confirm, Lock & Send.'
          ),

          createBullet(
            'Missing a Customer?',
            'If you serviced a customer this month who isn’t showing in your list, expand "Can’t find a customer in your list?", type their name and any helpful details, and add them so Accounts can follow up.'
          ),
          createBullet(
            'Quick Bulk Options',
            'If your remaining uninvoiced customers are ad-hoc accounts with no pickups this month (or only have an MP Products invoice), you can clear them in one click using Mark MP Products as "No Services" or Mark Unselected as "No Services".'
          ),
          createBullet(
            'No Services for Month vs. Need to Cancel',
            'For each remaining customer, pick "No Services for Month" if they are still active with no pickups this month, or "Need to Cancel" if they have permanently stopped or closed (enter a reason and effective date to raise a Cancellation Request for Customer Success). Need to invoice someone you missed? Click Invoice Now on their row.'
          ),
          createBullet(
            'Confirm, Lock & Send',
            'Click Confirm, Lock & Send to email your monthly summary to accounts@mailplus.com.au and lock all invoices for that month. Once locked, invoices can’t be edited or changed, and your hub will show View Summary (Locked). (If something needs to be adjusted after locking, reach out to Head Office Finance to raise a Credit Memo.)'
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
