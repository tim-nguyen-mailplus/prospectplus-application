import fs from 'fs';
import path from 'path';
import {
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
} from 'docx';

const NAVY = '095C7B';
const DARK_SLATE = '1E293B';
const LIGHT_BG = 'F8FAFC';
const ACCENT_BLUE = '0284C7';
const GREEN = '16A34A';
const RED = 'DC2626';
const AMBER = 'D97706';
const BORDER_GREY = 'CBD5E1';
const TEXT_MUTED = '64748B';

function createHeading1(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 340, after: 140 },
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

function createHeading2(text: string): Paragraph {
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

function createHeading3(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 22, // 11pt
        color: ACCENT_BLUE,
        font: 'Calibri',
      }),
    ],
  });
}

function createParagraph(
  text: string,
  options?: { bold?: boolean; italic?: boolean; color?: string; after?: number }
): Paragraph {
  return new Paragraph({
    spacing: { after: options?.after ?? 120, line: 276 },
    children: [
      new TextRun({
        text,
        bold: options?.bold,
        italics: options?.italic,
        color: options?.color || DARK_SLATE,
        size: 21, // 10.5pt
        font: 'Calibri',
      }),
    ],
  });
}

function createBullet(title: string, desc: string): Paragraph {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 70, line: 260 },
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

function createStepBullet(stepNum: number, stepTitle: string, stepDesc: string): Paragraph {
  return new Paragraph({
    spacing: { after: 100, line: 270 },
    children: [
      new TextRun({
        text: `Step ${stepNum}: `,
        bold: true,
        color: NAVY,
        size: 22,
        font: 'Calibri',
      }),
      new TextRun({
        text: `${stepTitle} – `,
        bold: true,
        color: DARK_SLATE,
        size: 21,
        font: 'Calibri',
      }),
      new TextRun({
        text: stepDesc,
        color: DARK_SLATE,
        size: 21,
        font: 'Calibri',
      }),
    ],
  });
}

function createCalloutBox(
  title: string,
  text: string,
  borderColor: string = NAVY,
  bgColor: string = 'F0F9FF'
): Table {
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
                    size: 22,
                    color: borderColor === GREEN ? GREEN : borderColor === AMBER ? AMBER : borderColor === RED ? RED : NAVY,
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { line: 260 },
                children: [
                  new TextRun({
                    text,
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

function createStyledTable(headers: string[], rows: string[][], colWidths?: number[]): Table {
  const tableRows: TableRow[] = [];

  // Header Row
  tableRows.push(
    new TableRow({
      tableHeader: true,
      children: headers.map((h, i) =>
        new TableCell({
          width: colWidths ? { size: colWidths[i], type: WidthType.PERCENTAGE } : undefined,
          shading: { fill: NAVY, type: ShadingType.CLEAR },
          margins: { top: 120, bottom: 120, left: 140, right: 140 },
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: h,
                  bold: true,
                  color: 'FFFFFF',
                  size: 20,
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        })
      ),
    })
  );

  // Data Rows
  rows.forEach((row, rowIndex) => {
    const isEven = rowIndex % 2 === 0;
    tableRows.push(
      new TableRow({
        children: row.map((cellText, i) =>
          new TableCell({
            width: colWidths ? { size: colWidths[i], type: WidthType.PERCENTAGE } : undefined,
            shading: { fill: isEven ? 'FFFFFF' : LIGHT_BG, type: ShadingType.CLEAR },
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GREY },
              bottom: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GREY },
              left: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GREY },
              right: { style: BorderStyle.SINGLE, size: 1, color: BORDER_GREY },
            },
            children: [
              new Paragraph({
                spacing: { line: 250 },
                children: [
                  new TextRun({
                    text: cellText,
                    size: 19,
                    color: DARK_SLATE,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          })
        ),
      })
    );
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tableRows,
  });
}

async function buildDocument() {
  const logoPath = path.join(process.cwd(), 'public', 'downloads', 'mailplus_logo.png');
  let logoRun: ImageRun | null = null;
  if (fs.existsSync(logoPath)) {
    const imgData = fs.readFileSync(logoPath);
    logoRun = new ImageRun({
      data: imgData,
      type: 'png' as any,
      transformation: {
        width: 175,
        height: 62.9,
      },
    });
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 }, // 1 inch
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { after: 120 },
                children: [
                  new TextRun({
                    text: 'MailPlus Australia · Franchisee Presales & Sales SOP',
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
                alignment: AlignmentType.RIGHT,
                spacing: { before: 120 },
                children: [
                  new TextRun({
                    text: 'MailPlus ProspectPlus Internal SOP · Page ',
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
          // LOGO HEADER
          ...(logoRun
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 120 },
                  children: [logoRun],
                }),
              ]
            : []),

          // TITLE BLOCK
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: 'MailPlus ProspectPlus CRM',
                bold: true,
                size: 26,
                color: ACCENT_BLUE,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: 'Franchisee Presales and Sales Standard Operating Procedure',
                bold: true,
                size: 34, // 17pt
                color: NAVY,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: 'End-to-End Operational Manual: Managing Territory Exits, Valuations, Deeds of Variation, Candidate Vetting, Statutory Disclosures, and Franchise Onboarding',
                italics: true,
                size: 20,
                color: TEXT_MUTED,
                font: 'Calibri',
              }),
            ],
          }),

          // METADATA TABLE
          createStyledTable(
            ['Document Parameter', 'Operational Specification'],
            [
              ['Document ID', 'SOP-OPS-FPS-001 (Version 1.0)'],
              ['Target Department', 'Operations, Franchise Sales, Legal Counsel, and Executive Management'],
              ['System Platform', 'MailPlus ProspectPlus Leads CRM & Administration Portal'],
              ['Effective Date', 'October 2026 (Live System Release)'],
              ['Key Regulations', 'Franchising Code of Conduct (Competition & Consumer Act 2010), Corporations Act 2001 (Cth) s 127'],
            ],
            [30, 70]
          ),

          new Paragraph({ spacing: { after: 180 } }),

          // SECTION 1: EXECUTIVE OVERVIEW
          createHeading1('1. Executive Overview & System Architecture'),
          createParagraph(
            'The ProspectPlus CRM platform centralizes two deeply interconnected business workflows within the MailPlus national franchise network: Franchisee Presales (territory exit, valuation, and listing preparation) and Franchise Sales (candidate vetting, compliance disclosure, settlement, and onboarding).'
          ),
          createParagraph(
            'This standard operating procedure instructs the Operations Team on how to execute each milestone accurately, maintain strict statutory compliance with the Australian Franchising Code of Conduct, and leverage the platform’s dynamic data synchronization between seller records and buyer packets.'
          ),

          createCalloutBox(
            'Key Operational Objective',
            'To ensure 100% data integrity, error-free financial and run schedule disclosures, legally compliant dual execution of contracts, and a seamless transition from territory listing to new franchisee launch.',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ spacing: { after: 140 } }),

          // SECTION 2: RACI MATRIX
          createHeading1('2. Roles & Responsibility Matrix (RACI)'),
          createParagraph(
            'The following matrix defines the operational responsibilities across the presales and sales lifecycles:'
          ),

          createStyledTable(
            ['Stakeholder Role', 'Personnel / Reference', 'Primary Operational Responsibilities'],
            [
              ['Operations Lead / Ops Manager', 'Operations Team (isAdminOrOps)', 'Manages territory listings, verifies ABNs and addresses, uploads maps, formulates IM schedules, tracks deposits, dispatches legal briefs, coordinates training.'],
              ['Exiting Franchisee (Seller)', 'Current Territory Owner', 'Provides trading history, executes Deed of Variation, reviews financial performance, and e-signs the Franchisee IM Confirmation.'],
              ['Franchise Candidate (Buyer)', 'Prospective Franchisee', 'Executes NDA, completes EOI application, provides statement of assets/liabilities, pays deposit, signs disclosure receipt, executes Franchise Agreement.'],
              ['Mail Plus Pty Ltd Director', 'Chris Burgess (Sole Director)', 'Executes the Deed of Variation on behalf of Mail Plus Pty Ltd under Section 127(1) of the Corporations Act 2001.'],
              ['Internal Legal Reviewer', 'Matt (reviewedByMatt)', 'Conducts commercial and legal review of the Request for Docs instruction sheet prior to solicitor dispatch.'],
              ['Legal & Admin Chaser', 'Maddie (chasedByMaddie)', 'Tracks documentation milestones, chases outstanding lawyer responses, candidate signatures, and deposit confirmations.'],
              ['Franchisor Solicitor', 'Lawyer Anna Trist', 'External legal counsel receiving structured instructions to draft customized Franchise Agreements and Deeds of Assignment.'],
              ['NAB Accreditation Liaison', 'Michael McDaid', 'Reviews prospective buyer accreditation finance requests and issues mandatory credit approval before legal release.'],
              ['Sales Induction Trainer', 'Aleyna (salesTraining)', 'Conducts Module 1: Territory sales, customer acquisition, LocalMile pitch, and outbound CRM prospecting.'],
              ['App & Operations Trainer', 'Operational Lead (appPustraining)', 'Conducts Module 2: AppPlus mobile scanner workflow, barcode handling, run route navigation, and AusPost lodgement.'],
              ['Billing & Finance Trainer', 'Popie (billingTraining)', 'Conducts Module 3: Customer billing portal, rate cards, direct debits, fuel surcharges, and credit dispute resolution.'],
              ['National Operations Calendar', 'Greg (gregCalendarSynced)', 'Coordinates central operations schedule for vehicle handovers, start dates, and trainer allocations.'],
            ],
            [25, 25, 50]
          ),

          new Paragraph({ spacing: { after: 180 } }),

          // SECTION 3: PART A - FRANCHISEE PRESALES PROCESS
          createHeading1('3. Part A: Franchisee Presales Process (4-Step Territory Exit Wizard)'),
          createParagraph(
            'When an existing franchisee requests to put their territory up for sale or exit the network, Operations must execute the 4-step presales wizard via /admin/franchisees/presales/[franchiseeId].'
          ),

          createHeading2('3.1 Step 1: Main Details & Territory Identification'),
          createParagraph(
            'The initial step establishes verified corporate identity, contact details, and agreement timelines.'
          ),
          createBullet('Franchisee & Trading Entity', 'Verify legal entity name (e.g. Sydney Parcel Express Pty Ltd) and operating territory name.'),
          createBullet('ABN Verification (ATO Modulus 89 Checksum)', 'Enter the 11-digit ABN and click "Verify ABN". The system executes an ATO Modulus 89 checksum verification and queries the Australian Business Register via /api/abn-lookup. The Trading Entity is automatically updated upon validation.'),
          createBullet('Google Places Address Autocomplete', 'Type into "Street No & Name". Selecting an Australian address auto-segments into Street, Suburb, State, and Postcode.'),
          createBullet('Contract Term & 5-Year Calculation', 'Enter the Business Started Date. The system automatically computes the 5-Year Expiry Date (Business Started Date + 5 Years). Specify Ultimate Expiry Date and Unlimited Term Offer status.'),
          createParagraph('Operations clicks "Save Presale Process" to advance status to "Step 1 Completed".', { italic: true, color: TEXT_MUTED }),

          createHeading2('3.2 Step 2: Deed of Variation (Exit Program Assistance Offer)'),
          createParagraph(
            'The Deed of Variation is a formal legal covenant between Mail Plus Pty Ltd (ACN 609 801 195) and the exiting Franchisee, establishing the agreed commission structure, exit assistance terms, and operational obligations under s 127(1) of the Corporations Act 2001.'
          ),
          createBullet('Deed Options', 'Select Option 1, Option 2 (Standard), or Option 3 depending on management terms.'),
          createBullet('Dual Digital Execution Structure', 'Party 3 (Mail Plus Pty Ltd) is pre-executed by Sole Director Chris Burgess. Party 1/2 (Franchisee) signs via digital canvas or uploads a signed PDF.'),
          createBullet('Dispatching Public Link', 'Click "Send Deed Email" to send the encrypted link (/deed-of-variation/[token]) directly to the franchisee email, or click "Copy Link" to copy it to clipboard.'),
          createBullet('Wet-Ink Upload Fallback', 'If the franchisee provides a physical scanned copy, click "Complete Online Signing Modal" -> "Upload Signed PDF".'),
          createParagraph('Step 2 advances to "Completed" (signed_online or pdf_uploaded).', { italic: true, color: TEXT_MUTED }),

          createHeading2('3.3 Step 3: Signed Status & Lead Verification'),
          createParagraph(
            'Step 3 acts as an operational gatekeeper. The system enforces a strict lockout: Step 3 and Step 4 cannot be accessed until Step 2 is fully executed.'
          ),
          createCalloutBox(
            'Mandatory Operational Gatekeeper',
            'Do not attempt to discuss asking prices, distribute run times, or compile Information Memorandums until the Deed of Variation is fully executed and verified in Step 3.',
            AMBER,
            'FFFBEB'
          ),
          createParagraph('Operations verifies counter-signatures, validates timestamps, and clicks "Proceed to Step 4 Presales Details".'),

          createHeading2('3.4 Step 4: Presales Details, Financial Schedule & Franchisee IM Confirmation'),
          createParagraph(
            'Step 4 compiles the commercial profile and financial figures that will appear in the official Information Memorandum given to buyer prospects.'
          ),
          createBullet('Territory Profile & Reason for Sale', 'State official territory name, business inception date, number of active owners, and clear reason for sale (relocation, retirement, career change).'),
          createBullet('Financial Revenue Schedule', 'Enter preceding 12 months NetSuite service revenue (ex GST), franchise fee %, marketing levy %, and preceding 12 months Express/MPEX product commissions.'),
          createBullet('Commercial Pricing', 'Enter agreed asking sale price (e.g. $335,000.00 NEG), along with optional valuation price brackets.'),
          createBullet('Shift Scheduling & Run Times', 'Document daily operational parameters: average daily run time (e.g. 8.5 to 9.5 hours/day), morning shift hours (6:00am - 11:00am), and afternoon shift hours (1:00pm - 4:00pm).'),
          createBullet('Territory Map Attachment', 'Upload high-resolution territory route and boundary map (JPEG/PNG up to 8MB). A map must be attached before confirmation can be sent.'),
          createBullet('Franchisee IM Digital Confirmation', 'Click "Send Confirmation Email". Franchisee accesses /franchisee-im/[token], reviews the full schedule and map, and signs online. Status elevates to "Active Presale".'),

          createHeading2('3.5 Handling Presale Cancellations'),
          createParagraph(
            'If an exiting franchisee withdraws from sale, click "Remove from Presales (Not Selling)". Operations selects a mandatory cancellation reason (decided not to sell, relocated internally, renegotiated targets), enters explanatory notes, and confirms. The territory is removed from buyer listings. If required, click "Re-open Presale Process" to reactivate.'
          ),

          new Paragraph({ spacing: { after: 180 } }),

          // SECTION 4: THE BRIDGE
          createHeading1('4. The Presale-to-Sales Synchronization Bridge'),
          createParagraph(
            'Once a presale reaches "Active Presale" status, it seamlessly links into the Franchise Sales pipeline. When vetting a prospective buyer in Step 2 of the sales funnel, Operations simply selects the territory from the "Linked Franchisee Auto-Sync" dropdown and clicks "Sync IM Data".'
          ),
          createParagraph(
            'The system instantly pulls the verified Service Revenue, Asking Price, Commission, Shift Hours, Daily Run Time, and Territory Map directly into the buyer’s Information Memorandum and Legal Instruction packs, eliminating manual re-keying and preventing data discrepancy.'
          ),

          new Paragraph({ spacing: { after: 180 } }),

          // SECTION 5: PART B - FRANCHISE SALES PIPELINE
          createHeading1('5. Part B: Franchise Sales & Prospect Pipeline (9-Step Candidate Workflow)'),
          createParagraph(
            'The sales pipeline guides Operations through the 9 sequential milestones required to convert an applicant into an operational franchise owner.'
          ),

          createStepBullet(1, 'Confidentiality Deed (Run-Along & NDA)', 'Enforce execution of the initial non-disclosure agreement before any commercial figures, run times, or customer data are disclosed. Candidate signs online via /confidentiality-deed/[token] or provides scanned PDF. Status: Deed Signed.'),
          createStepBullet(2, 'Information Memorandum (IM) Dispatch', 'Link prospect to the target Active Presale territory, click "Sync IM Data" to prefill schedule figures, verify disclosures, and click "Send Official IM Packet Email". Status: IM Sent.'),
          createStepBullet(3, 'Expression of Interest (EOI Application)', 'Candidate completes comprehensive application: entity structure, personal profiles, 5-year employment, trade references, household budget, statement of assets and liabilities, and ACCC information statement confirmation. Status: EOI Signed / Under Review.'),
          createStepBullet(4, '5%–10% Franchise Deposit Tracking', 'When deposit clears, Operations logs deposit percentage (5% or 10%), amount, cleared payment date, payment method, bank receipt reference, and receipt attachment. Status: Deposit Paid.'),
          createStepBullet(5, 'NAB Funding & Legal Dispatch Branching', 'If candidate requires NAB accreditation finance, the system routes the record to Michael McDaid. Step 6 is locked until Michael issues formal credit approval with timestamp and notes. Status: NAB Confirmed.'),
          createStepBullet(6, 'Request for Docs Legal Instructions (Lawyer Anna Trist)', 'Compile complete instruction sheet for Franchisor Solicitor Anna Trist, including incoming entity, guarantors, territory map URL, term, and fee schedules. Internally reviewed by Matt and chased by Maddie. Status: Legal Instructions Sent.'),
          createStepBullet(7, 'Disclosure Document & 14-Day Statutory Rule', 'Statutory compliance milestone under the Franchising Code of Conduct. Candidate signs receipt upon delivery. System calculates Earliest Execution Date = Receipt Signed Date + 14 Days and enforces a hard system lock with countdown timer. Status: Disclosure 14-Day Lock.'),
          createStepBullet(8, 'Franchise Agreement Execution & NetSuite Sync', 'Once the 14-day lock expires, execute via R-Sign digital signature or wet-ink upload. Verify settlement funds, click "Auto-Sync to NetSuite" to provision franchisee entity and mark presale territory as "Sold". Status: FA Executed / Converted.'),
          createStepBullet(9, 'Role-Sequenced Operational Training Module', 'Schedule 3 sequential training modules within the T-14 start window: Sales Training (Aleyna), AppPlus/Route Operations (Operational Lead), and Invoicing/Billing (Popie). Click "Sync to Greg\'s Calendar" to coordinate launch. Status: Training Scheduled -> Completed.'),

          new Paragraph({ spacing: { after: 180 } }),

          // STATUTORY WARNING CALLOUT
          createCalloutBox(
            'Statutory Compliance Rule: 14-Day Disclosure Waiting Period',
            'Under Clause 9 of the Australian Franchising Code of Conduct, a franchisor must not enter into a franchise agreement or accept non-refundable money unless the candidate has received the formal Disclosure Document, Franchise Agreement, and Key Fact Sheet at least 14 clear days prior. ProspectPlus programmatically blocks Step 8 until this countdown expires. Never attempt to bypass this statutory hold.',
            RED,
            'FEF2F2'
          ),

          new Paragraph({ spacing: { after: 180 } }),

          // SECTION 6: DATA DICTIONARY
          createHeading1('6. Key Data Dictionary & Validation Rules'),
          createStyledTable(
            ['Stage', 'Field Identifier', 'Data Type', 'Validation & Operational Rule'],
            [
              ['Presale 1', 'tradingEntity', 'String', 'Legal business name; populated from ABN lookup.'],
              ['Presale 1', 'abn', 'String (11)', 'Must pass ATO Modulus 89 algorithm checksum.'],
              ['Presale 1', 'dateBusinessStarted', 'Date (YYYY-MM-DD)', 'Sets expiryDate automatically to BusinessStarted + 5 Years.'],
              ['Presale 2', 'directorSignerName', 'String', 'Pre-configured: Chris Burgess (Sole Director, Mail Plus Pty Ltd).'],
              ['Presale 4', 'serviceRevenue', 'Currency (AUD)', 'Preceding 12 months NetSuite service revenue ex GST.'],
              ['Presale 4', 'salePrice', 'Currency (AUD)', 'Asking price displayed on public listing and IM schedule.'],
              ['Presale 4', 'territoryMapUrl', 'Image URL / Base64', 'Mandatory attachment; IM email dispatch is blocked if absent.'],
              ['Sales 1', 'confidentialityDeed', 'Object', 'Captures digital signature, signer IP, and execution timestamp.'],
              ['Sales 3', 'eoiData', 'Object', 'Statement of assets/liabilities, budget, directorships, references.'],
              ['Sales 4', 'depositDetails', 'Object', 'Tracks 5–10% deposit amount, payment date, and bank reference.'],
              ['Sales 5', 'nabStatus', 'Enum', 'Must be "confirmed" by Michael McDaid if funding required.'],
              ['Sales 6', 'requestForDocs', 'Object', 'Legal instruction brief; requires reviewedByMatt sign-off.'],
              ['Sales 7', 'earliestExecutionDate', 'Date (ISO)', 'receiptSignedAt + 14 days; hard lock enforced on Step 8.'],
              ['Sales 8', 'netSuiteSyncStatus', 'Enum', 'Auto-syncs franchisee entity and marks presale as "Sold".'],
              ['Sales 9', 'trainingSchedule', 'Object', 'Dates for Aleyna (Sales), Ops Lead (App), Popie (Billing), Greg Sync.'],
            ],
            [15, 25, 20, 40]
          ),

          new Paragraph({ spacing: { after: 180 } }),

          // SECTION 7: CHECKLISTS
          createHeading1('7. Operations Quality Checklist & Audit Readiness'),
          createHeading2('7.1 Presales Quality Checklist'),
          createBullet('ABN Check', 'ATO Modulus 89 checksum passes and trading entity name matches ABR records.'),
          createBullet('Address Segregation', 'Street, suburb, state, and postcode verified via Google Places autocomplete.'),
          createBullet('Deed Counter-Signature', 'Chris Burgess signature present and franchisee signature/scanned PDF verified.'),
          createBullet('Financial Reconciliation', '12-month service revenue reconciled with NetSuite invoice reports.'),
          createBullet('Territory Map Quality', 'Boundary map clearly legible and attached prior to IM email dispatch.'),
          createBullet('Franchisee IM Sign-Off', 'Franchisee has completed online sign-off via /franchisee-im/[token].'),

          createHeading2('7.2 Franchise Sales Quality Checklist'),
          createBullet('NDA Pre-condition', 'Confidentiality Deed executed before disclosing commercial data or IM.'),
          createBullet('Presale Data Auto-Sync', 'Target presale territory selected and IM schedule data synchronized.'),
          createBullet('Financial Capacity', 'EOI statement of assets and net worth verified against purchase price.'),
          createBullet('Deposit Cleared', '5% or 10% deposit cleared in bank account with receipt reference logged.'),
          createBullet('NAB Credit Gate', 'Written approval by Michael McDaid recorded if candidate requires financing.'),
          createBullet('Legal Instruction Review', 'Instruction pack signed off by Matt and chased by Maddie for Anna Trist.'),
          createBullet('Statutory 14-Day Hold', 'Full 14-day cooling window observed following disclosure receipt acknowledgment.'),
          createBullet('NetSuite Provisioning', 'Franchise Agreement executed and NetSuite auto-sync verified.'),
          createBullet('Operational Induction', 'Aleyna, Operational Lead, and Popie booked; synced to Greg\'s calendar.'),

          new Paragraph({ spacing: { after: 200 } }),

          createCalloutBox(
            'Document Administration',
            'This standard operating procedure is governed by MailPlus Operations. For questions or system enhancement requests, contact the Operations Systems Lead.',
            NAVY,
            'F8FAFC'
          ),
        ],
      },
    ],
  });

  const outputDir = path.join(process.cwd(), 'docs');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(
    outputDir,
    'ProspectPlus_Franchisee_Presales_and_Sales_Standard_Operating_Procedure.docx'
  );

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputPath, buffer);
  console.log(`Document successfully created at: ${outputPath}`);
}

buildDocument().catch((err) => {
  console.error('Failed to generate document:', err);
  process.exit(1);
});
