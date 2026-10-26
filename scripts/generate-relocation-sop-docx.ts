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
                    color: borderColor === GREEN ? GREEN : borderColor === AMBER ? AMBER : NAVY,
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
                    text: 'MailPlus Australia · Customer Relocation SOP (Cross-Franchise & LocalMile)',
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
          // LOGO HEADER (if available)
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
                text: 'Customer Relocation Standard Operating Procedure',
                bold: true,
                size: 36, // 18pt
                color: NAVY,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 260 },
            children: [
              new TextRun({
                text: 'Staff & Operations Guide for Managing Cross-Franchise Business Moves and Automated LocalMile Portal Transfer',
                italics: true,
                size: 21,
                color: TEXT_MUTED,
                font: 'Calibri',
              }),
            ],
          }),

          // METADATA TABLE
          createStyledTable(
            ['Document Parameter', 'Details'],
            [
              ['Document Title', 'Customer Relocation Standard Operating Procedure (SOP)'],
              ['Systems Covered', 'ProspectPlus CRM, LocalMile Platform, NetSuite ERP, Firestore'],
              ['Target Audience', 'Customer Success, Sales Representatives, Franchise Operations, Admin Staff'],
              ['Operational Scope', 'Cross-Franchise Relocations (Scenario A: LocalMile Portal; Scenario B: Core Services)'],
              ['Current Status', 'Approved Standard Operating Procedure — Production Ready'],
              ['Effective Date', 'October 2026 (Version 1.0)'],
            ],
            [35, 65]
          ),

          new Paragraph({ spacing: { after: 200 } }),

          // SECTION 1: OPERATIONAL OVERVIEW & CONTEXT
          createHeading1('1. Operational Overview & Franchise Architecture'),
          createParagraph(
            'In the MailPlus franchise network, every geographical territory is an independently owned and operated small business franchise with its own driver run sheets, designated collection windows, equipment inventory, and royalty/revenue allocation. Because accounts in NetSuite and LocalMile are strictly mapped to individual franchise territories, a customer moving physical business premises across territory boundaries requires a deliberate and structured operational procedure.'
          ),
          createParagraph(
            'When an existing client relocates across territory borders (for example, moving from MailPlus Brendale to MailPlus Sunshine Coast):'
          ),
          createBullet(
            'Prior Territory Account Closure',
            'The customer record under the prior franchisee (e.g. MPJZFYWZ) must be formally closed in NetSuite and coded specifically to protect the prior operator from churn penalties.'
          ),
          createBullet(
            'New Territory Account Creation',
            'A new customer entity (e.g. MP2JFYB5) is generated under the incoming franchisee once the new site Service Commencement Form (SCF) is executed.'
          ),
          createBullet(
            'Digital Portal Re-Association',
            'If the client uses the LocalMile portal for on-demand bookings, their digital login and company profile must be migrated to the new territory in ProspectPlus so bookings seamlessly appear on the new driver’s run sheet.'
          ),

          new Paragraph({ spacing: { after: 120 } }),
          createCalloutBox(
            'Core Operational Principle: Zero Service Interruption & Zero Manual Invoicing',
            'A business relocation should never cause customer friction, password resets, or missing jobs. With the ProspectPlus automated relocation transfer engine, the customer keeps their existing login, and the new franchisee receives live bookings directly on their run sheet—eliminating the need for manual one-off invoices.',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ spacing: { after: 200 } }),

          // THE TWO WORKFLOW SCENARIOS
          createHeading2('The Two Relocation Pathways'),
          createParagraph(
            'Before initiating action, staff must verify whether the client uses the LocalMile booking portal. This determines which of the two workflows must be followed:'
          ),
          createBullet(
            'Scenario A: Relocation with LocalMile Access Transfer',
            'MANDATORY when the client actively uses (or is on trial with) the LocalMile on-demand parcel portal. Requires 1-click execution in ProspectPlus to migrate the portal company, user logins, and address book.'
          ),
          createBullet(
            'Scenario B: Standard Relocation (Core Logistics Services Only)',
            'Standard MailPlus physical services only (daily PMPO mail lodgement, DX exchange, regular parcel pickups, PO Box clearance). Does NOT use LocalMile; handled via NetSuite SCF and driver run-sheet coordination.'
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 2: SCENARIO A
          createHeading1('2. Scenario A: Relocation with LocalMile Access Transfer'),
          createParagraph(
            'Use this procedure whenever an existing client who has an active or trial LocalMile login relocates to a premise serviced by a different MailPlus franchise territory.'
          ),

          createHeading2('The Problem This Workflow Solves'),
          createParagraph(
            'In the past, when a customer moved, their LocalMile login remained hard-linked to the old cancelled company ID. The customer was unable to place bookings for their new address, or worse, bookings were routed to the old franchisee who no longer serviced them. Meanwhile, the new franchisee saw ZERO jobs on their driver run sheet and was forced to type manual invoices by hand at the end of the month.'
          ),
          createParagraph(
            'The ProspectPlus Relocation Transfer Engine completely automates this transition in under 30 seconds.'
          ),

          createHeading2('Step-by-Step Procedure in ProspectPlus'),

          createStepBullet(
            1,
            'Open the New Customer Profile in ProspectPlus',
            'Navigate to "Signed Customers" or "Leads" in ProspectPlus. Search for and open the NEW customer account generated for the new territory (e.g. MP2JFYB5 / #2042715).'
          ),

          createStepBullet(
            2,
            'Launch the LocalMile Transfer Assistant',
            'You can trigger the transfer assistant from either of two convenient locations on the company profile:\n' +
              '• Option 1 (Header Status Badge): Click the LocalMile status badge in the header (e.g. "LocalMile: Not Registered" or "LocalMile: Active") and select "Transfer from Prior Account (Relocation)".\n' +
              '• Option 2 (Actions Sidebar): In the right-hand sidebar under LocalMile Actions, click "Transfer from Prior Account (Relocation)".'
          ),

          createStepBullet(
            3,
            'Search & Select the Prior Account',
            'In the search modal, enter the client’s prior NetSuite Account Code (e.g. MPJZFYWZ), prior NetSuite Internal ID (e.g. 2026870), or Company Name (e.g. Lepidora Entomology) and click "Search". Review the candidate card showing the prior franchisee, prior address, completed job count, and user login email. Click the card to select it.'
          ),

          createStepBullet(
            4,
            'Review the Routing Preview & Configuration',
            'ProspectPlus displays a side-by-side routing card showing the Source (Prior Franchisee, Old Address) and Target (New Franchisee, New Address). Verify two crucial checkboxes:\n' +
              '• [x] Maintain existing trial balance (Checked by default): If the customer already completed their 5 free trial collections at the old location, their balance remains 0 so they are not granted duplicate free collections.\n' +
              '• [x] Transfer saved client delivery addresses (Checked by default): Copies all client-saved recipient addresses into the new account so the customer does not have to re-enter them.'
          ),

          createStepBullet(
            5,
            'Execute the 1-Click Relocation Transfer',
            'Click the blue "Complete Relocation Transfer" button. In real time, the background migration engine:\n' +
              '1. Provisions the new company profile in the localmile-plus database with the new franchisee territory JSON and lodgement hub.\n' +
              '2. Re-assigns the customer’s existing login credentials (in the users collection) to the new company ID.\n' +
              '3. Copies all address book contacts into the new account.\n' +
              '4. Sets the old company document status to "relocated" with a pointer to the new ID.\n' +
              '5. Flags accessToLocalMile = "yes" on the new ProspectPlus contacts.\n' +
              '6. Generates permanent audit activity entries on both old and new CRM timelines.'
          ),

          createStepBullet(
            6,
            'Customer & Franchisee Confirmation',
            'The client logs in at https://localmile.plus with their EXISTING email and password (no password reset required). Their portal immediately displays their new business address and new franchisee. All bookings now feed directly into the new franchisee’s driver run sheet and billing stream.'
          ),

          new Paragraph({ spacing: { after: 120 } }),
          createCalloutBox(
            'Trial Balance Best Practice',
            'Always keep "Maintain existing trial balance" checked unless Sales Management has explicitly authorized a second free trial. This guarantees fair royalty attribution and prevents revenue leakage across franchise boundaries.',
            AMBER,
            'FFFBEB'
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 3: SCENARIO B
          createHeading1('3. Scenario B: Standard Relocation (Core Logistics Services Only)'),
          createParagraph(
            'Use this procedure when a customer receives standard physical MailPlus logistics services (daily PMPO mail lodgement, DX exchange, regular satchel/box pickups, PO Box clearances) and DOES NOT utilize the LocalMile on-demand portal.'
          ),

          createHeading2('Step-by-Step Procedure:'),

          createStepBullet(
            1,
            'Verify the New Site Address & Franchisee Territory',
            'When the client provides relocation notice, collect the full new site address (unit/suite, street, suburb, postcode) and exact move dates. In ProspectPlus, use the Territory Coverage Lookup to verify which franchisee owns the new suburb. If the address lies on a border zone, escalate to Operations (Aleyna) to confirm run boundaries before promising collection windows.'
          ),

          createStepBullet(
            2,
            'Offboard the Old Account & Protect Franchisee Churn Metrics',
            'Follow these 4 mandatory offboarding actions:\n' +
              '1. Agree on the final service date with the outgoing franchisee.\n' +
              '2. Outgoing franchisee collects all MailPlus red tubs, satchel display stands, and barcode scanners, and returns any customer gate fobs or office keys.\n' +
              '3. In NetSuite / ProspectPlus, cancel the old account using the MANDATORY relocation codes:\n' +
              '   • Theme: Business Changes (Theme ID: 5)\n' +
              '   • Category / Why: Relocation - New Franchisee (Why ID: 15)\n' +
              '   • Reason: Moving locations, signed new SCF (Reason ID: 24)\n' +
              '4. Complete final billing reconciliation under the old account code.'
          ),

          new Paragraph({ spacing: { after: 100 } }),
          createCalloutBox(
            'CRITICAL: Non-True Churn Classification (GREEN)',
            'Selecting Theme 5, Why 15, Reason 24 is essential. This classification marks the cancellation as Non-True Churn (GREEN / Relocation) in NetSuite and executive reporting. This ensures the prior franchisee is NOT penalized on their retention scorecard or franchise KPI metrics.',
            GREEN,
            'F0FDF4'
          ),
          new Paragraph({ spacing: { after: 100 } }),

          createStepBullet(
            3,
            'Issue New Service Commencement Form (SCF)',
            'Confirm the desired collection window with the incoming franchisee (e.g. daily between 2:30 PM – 3:30 PM). Create a new agreement in ProspectPlus for the new site address, select the agreed core services and visit rates, and send the digital SCF link. Upon customer electronic signature, NetSuite automatically creates the new customer entity (e.g. MP2JFYB5).'
          ),

          createStepBullet(
            4,
            'Operational Handoff & Dispatch Coordination',
            'Send a joint introductory email connecting the customer with the new franchisee operator (including operator name, mobile number, and depot contact). Provide the driver with building-specific access details: suite/level, loading dock entry, security intercom codes, and mail tray location. Confirm whether an Australia Post Mail Redirection or PO Box clearance is required.'
          ),

          createStepBullet(
            5,
            'Day 1 Go-Live & 48-Hour Customer Check-In',
            'The new franchisee executes the first run on the scheduled go-live date. Within 48 hours, Customer Success or the Account Manager places a brief check-in call to confirm the collection run was seamless, driver timing was met, and the client has all needed supplies.'
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 4: REAL-WORLD CASE STUDY
          createHeading1('4. Real-World Case Study: Lepidora Entomology'),
          createParagraph(
            'To understand how this procedure works in practice, consider the recent relocation of Lepidora Entomology, which established the operational standard for cross-franchise transfers:'
          ),

          createStyledTable(
            ['Case Dimension', 'Prior Account (Brendale)', 'New Account (Sunshine Coast)'],
            [
              ['NetSuite Account Code', 'MPJZFYWZ', 'MP2JFYB5'],
              ['NetSuite Internal ID', '#2026870', '#2042715'],
              ['Franchise Territory', 'MailPlus Brendale (Craig & Team)', 'MailPlus Sunshine Coast (Territory 1933917)'],
              ['Physical Premises', 'Kallangur QLD 4503', 'Maroochydore QLD 4558 (22 Eliza Way)'],
              ['Trial Balance Status', '5 of 5 Free Collections Used (Balance: 0)', 'Balance maintained at 0 (No double trial)'],
              ['Customer Contact', 'Demi (demi121413@gmail.com)', 'Same user login preserved seamlessly'],
              ['Prior Challenge', 'User stuck under Brendale company', 'Sunshine Coast had to manual-invoice'],
              ['ProspectPlus Resolution', 'Marked as Relocated to 2042715', 'Company provisioned, user linked, live run sheet active'],
            ],
            [25, 37.5, 37.5]
          ),

          new Paragraph({ spacing: { after: 120 } }),
          createCalloutBox(
            'Key Takeaway from Lepidora Entomology',
            'By executing the relocation transfer in ProspectPlus, Demi retained her existing login at localmile.plus, all her Kallangur booking history was preserved, and her new Maroochydore parcel pickups appeared immediately on the Sunshine Coast driver run sheet—completely eliminating manual invoices.',
            NAVY,
            'F0F9FF'
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 5: COMPREHENSIVE WORKFLOW COMPARISON MATRIX
          createHeading1('5. Comprehensive Workflow Comparison Matrix'),
          createParagraph(
            'The following matrix provides a side-by-side reference of operational differences between Scenario A (LocalMile Portal) and Scenario B (Core Logistics Services):'
          ),

          createStyledTable(
            ['Operational Dimension', 'Scenario A: LocalMile Portal Transfer', 'Scenario B: Standard Core Services'],
            [
              [
                'Applicable Services',
                'On-demand parcel collections booked via LocalMile portal',
                'Daily PMPO mail lodgement, DX exchange, regular satchel/box pickups, PO Box clearance',
              ],
              [
                'Old Account Cancellation',
                'Mandatory: Theme 5, Why 15, Reason 24',
                'Mandatory: Theme 5, Why 15, Reason 24',
              ],
              [
                'Churn Scorecard Impact',
                'Non-True Churn (GREEN – Zero penalty to prior franchisee)',
                'Non-True Churn (GREEN – Zero penalty to prior franchisee)',
              ],
              [
                'New SCF Agreement Required?',
                'Yes (Signed for new site address & territory)',
                'Yes (Signed for new site address & territory)',
              ],
              [
                'New NetSuite Customer ID?',
                'Yes (Generated automatically upon SCF signature)',
                'Yes (Generated automatically upon SCF signature)',
              ],
              [
                'ProspectPlus Relocation Tool',
                'MANDATORY: Run "Transfer from Prior Account"',
                'NOT APPLICABLE (Do not grant LocalMile access)',
              ],
              [
                'Customer Login Impact',
                'Keeps exact same email & password; portal repointed',
                'N/A (Customer does not have a portal login)',
              ],
              [
                'Franchisee Invoicing',
                '100% automated via LocalMile booking engine',
                'Automated monthly via NetSuite recurring billing',
              ],
              [
                'Estimated Processing Time',
                'Under 2 minutes via ProspectPlus Transfer Tool',
                '15 minutes (SCF setup, dispatch handoff, check-in)',
              ],
            ],
            [25, 37.5, 37.5]
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 6: FAQS & TROUBLESHOOTING
          createHeading1('6. Frequently Asked Questions & Troubleshooting'),

          createHeading2('Q1: The customer says their LocalMile password is not working after moving. What should I do?'),
          createParagraph(
            'Answer: Password resets are NOT required. The customer continues logging in with their existing email and password. If they are locked out or seeing their old franchisee’s details, it means the ProspectPlus Relocation Transfer tool has not yet been executed on their new account. Run the tool on their new company profile to link their user record to the new company ID.'
          ),

          createHeading2('Q2: Why can’t the new franchisee see LocalMile bookings on their driver run sheet?'),
          createParagraph(
            'Answer: This occurs when the customer is booking jobs under their old orphaned account. Open the new company in ProspectPlus, click "Transfer from Prior Account", select the prior account, and click "Complete Relocation Transfer". Bookings will immediately shift to the incoming franchisee’s run sheet.'
          ),

          createHeading2('Q3: What if the customer moves business premises within the SAME franchisee’s territory?'),
          createParagraph(
            'Answer: If the move is within the same franchise area, a new NetSuite account is NOT required. Simply open the existing company record in ProspectPlus, click "Edit Address", and enter the new street address. ProspectPlus will update NetSuite and LocalMile automatically without altering account IDs or user logins.'
          ),

          createHeading2('Q4: Can we grant the customer additional free trial credits for their new location?'),
          createParagraph(
            'Answer: Yes. When opening the Transfer LocalMile dialog, uncheck "Maintain existing trial balance" and enter the approved number of trial credits (e.g. 5 free collections) if Sales Management has authorized a trial extension for the new branch.'
          ),

          createHeading2('Q5: What if the customer moves to a regional area not serviced by any MailPlus franchisee?'),
          createParagraph(
            'Answer: Check the national coverage directory. If no MailPlus franchisee operates in the new suburb, the account must be closed as "Business Changes > Relocation - Non-Serviced Area". Provide the client with final billing and offer National Linehaul parcel services via our freight partner network where available.'
          ),

          createHeading2('Q6: What if the customer has multiple staff members with individual LocalMile logins?'),
          createParagraph(
            'Answer: The ProspectPlus Relocation Transfer engine automatically re-assigns ALL active user accounts associated with that client’s company ID. Every staff member retains their login credentials and will seamlessly see the new location.'
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 7: QUICK-ACTION CHECKLISTS
          createHeading1('7. Staff Quick-Reference Action Checklists'),

          createHeading2('Checklist 1: Scenario A (LocalMile Relocation)'),
          createBullet('Step 1', 'Confirm new site address, move date, and verify incoming franchisee territory.'),
          createBullet('Step 2', 'Cancel old NetSuite account using Theme 5, Why 15, Reason 24 (Non-True Churn).'),
          createBullet('Step 3', 'Issue new digital SCF via ProspectPlus and obtain customer signature.'),
          createBullet('Step 4', 'Open the new company profile in ProspectPlus and click "Transfer from Prior Account".'),
          createBullet('Step 5', 'Search prior account, verify routing preview, and click "Complete Relocation Transfer".'),
          createBullet('Step 6', 'Send confirmation to customer (same login) and new franchisee (live run sheet).'),

          createHeading2('Checklist 2: Scenario B (Standard Core Services Relocation)'),
          createBullet('Step 1', 'Confirm new site address and run collection times with incoming franchisee.'),
          createBullet('Step 2', 'Collect physical equipment (red tubs, satchel stands) and return client keys.'),
          createBullet('Step 3', 'Cancel old NetSuite account using Theme 5, Why 15, Reason 24 (Non-True Churn).'),
          createBullet('Step 4', 'Send new digital SCF agreement and confirm automatic generation of new NetSuite ID.'),
          createBullet('Step 5', 'Send joint welcome email introducing new franchisee operator with mobile contact.'),
          createBullet('Step 6', 'Perform Day 1 go-live and complete 48-hour customer check-in call.'),

          new Paragraph({ spacing: { after: 240 } }),

          // SECTION 8: CONTACT DIRECTORY & ESCALATIONS
          createHeading1('8. Key Internal Contacts & Escalations'),
          createStyledTable(
            ['Department / Role', 'Contact Name', 'Email / Phone', 'Escalation Scenarios'],
            [
              [
                'Franchise Operations & Territories',
                'Aleyna / Ops Team',
                'operations@mailplus.com.au',
                'Territory boundary disputes, split suburb borders, driver run sheet timing',
              ],
              [
                'LocalMile Platform Support',
                'Systems Team',
                'techsupport@mailplus.com.au',
                'Complex user login re-assignment, portal database sync, API questions',
              ],
              [
                'Billing & NetSuite Accounts',
                'Finance & Accounts',
                'accounts@mailplus.com.au',
                'Final invoice reconciliation, credit adjustments, direct debit migration',
              ],
              [
                'Customer Success & Sales Support',
                'CS Support Desk',
                'support@mailplus.com.au',
                'SCF signing assistance, customer check-in calls, trial credit approval',
              ],
            ],
            [25, 20, 25, 30]
          ),

          new Paragraph({ spacing: { after: 240 } }),

          // SIGN-OFF FOOTER BLOCK
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 240, after: 60 },
            children: [
              new TextRun({
                text: 'MailPlus Australia · ProspectPlus Intelligence & Customer Operations',
                bold: true,
                size: 21,
                color: NAVY,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: 'Business logistics, made simple. Confidentially prepared for internal staff and franchise operations.',
                italics: true,
                size: 18,
                color: TEXT_MUTED,
                font: 'Calibri',
              }),
            ],
          }),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const docxPath = path.join(
    process.cwd(),
    'docs',
    'ProspectPlus_Customer_Relocation_Standard_Operating_Procedure.docx'
  );
  const publicDocxPath = path.join(
    process.cwd(),
    'public',
    'docs',
    'ProspectPlus_Customer_Relocation_Standard_Operating_Procedure.docx'
  );

  fs.writeFileSync(docxPath, buffer);
  fs.writeFileSync(publicDocxPath, buffer);

  console.log(`Document created successfully at:\n- ${docxPath}\n- ${publicDocxPath}`);
}

buildDocument().catch(console.error);
