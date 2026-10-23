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
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  ImageRun,
  Header,
  Footer,
  ShadingType,
  PageNumber,
} = require('docx');

async function generateFranchisee2FADocx() {
  const logoPath = path.join(__dirname, '../public/downloads/mailplus_logo.png');
  let logoBuffer = null;
  if (fs.existsSync(logoPath)) {
    logoBuffer = fs.readFileSync(logoPath);
  }

  const PRIMARY_COLOR = '095C7B'; // MailPlus Deep Navy/Teal
  const SECONDARY_COLOR = '0284C7'; // Sky Blue Accent
  const DARK_TEXT = '1E293B'; // Slate 800
  const MUTED_TEXT = '64748B'; // Slate 500
  const BG_LIGHT = 'F8FAFC'; // Slate 50
  const BORDER_COLOR = 'CBD5E1'; // Slate 300
  const HIGHLIGHT_BG = 'F0FDF4'; // Mint Light Green
  const CALLOUT_BORDER = '10B981'; // Emerald 500
  const AMBER_BG = 'FEF3C7'; // Amber Light
  const AMBER_BORDER = 'F59E0B'; // Amber 500

  const cleanBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
    left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
    right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
  };

  const tableHeaderBorders = {
    top: { style: BorderStyle.SINGLE, size: 6, color: PRIMARY_COLOR },
    bottom: { style: BorderStyle.SINGLE, size: 12, color: PRIMARY_COLOR },
    left: { style: BorderStyle.NONE },
    right: { style: BorderStyle.NONE },
  };

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: 'Arial',
            size: 21, // 10.5pt
            color: DARK_TEXT,
          },
          paragraph: {
            spacing: { line: 280, after: 140 },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1200,
              bottom: 1200,
              left: 1200,
              right: 1200,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'MailPlus Prospect+  |  Franchisee Operational Guide',
                    size: 16,
                    color: MUTED_TEXT,
                    font: 'Arial',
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
                    text: 'MailPlus Australia  •  Commercial In Confidence',
                    size: 16,
                    color: MUTED_TEXT,
                    font: 'Arial',
                  }),
                  new TextRun({
                    text: '          Page ',
                    size: 16,
                    color: MUTED_TEXT,
                    font: 'Arial',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    color: MUTED_TEXT,
                    font: 'Arial',
                  }),
                  new TextRun({
                    text: ' of ',
                    size: 16,
                    color: MUTED_TEXT,
                    font: 'Arial',
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: MUTED_TEXT,
                    font: 'Arial',
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          // Logo Section
          ...(logoBuffer
            ? [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [
                    new ImageRun({
                      data: logoBuffer,
                      transformation: {
                        width: 140,
                        height: 42,
                      },
                    }),
                  ],
                  spacing: { after: 200 },
                }),
              ]
            : []),

          // Document Title
          new Paragraph({
            children: [
              new TextRun({
                text: 'Franchisee Contact Confirmation & 2FA Setup Guide',
                bold: true,
                size: 40, // 20pt
                color: PRIMARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { before: 100, after: 80 },
          }),

          // Subtitle
          new Paragraph({
            children: [
              new TextRun({
                text: 'Standard Operating Procedure for Mobile Number Verification & Two-Factor Authentication Onboarding',
                italics: true,
                size: 24, // 12pt
                color: SECONDARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { after: 240 },
          }),

          // Meta Information Box (Table)
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    borders: cleanBorders,
                    shading: { fill: BG_LIGHT, type: ShadingType.CLEAR },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({ text: 'Target Audience: ', bold: true, size: 18 }),
                          new TextRun({ text: 'All MailPlus Franchise Owners & Primary Contacts', size: 18 }),
                        ],
                      }),
                      new Paragraph({
                        children: [
                          new TextRun({ text: 'Application: ', bold: true, size: 18 }),
                          new TextRun({ text: 'Prospect+ (prospectplus.com.au)', size: 18 }),
                        ],
                      }),
                      new Paragraph({
                        children: [
                          new TextRun({ text: 'Security Requirement: ', bold: true, size: 18 }),
                          new TextRun({ text: 'Australian Cyber Security Centre (ACSC) Mandatory 2FA Compliance', size: 18 }),
                        ],
                      }),
                      new Paragraph({
                        children: [
                          new TextRun({ text: 'IT Support Contact: ', bold: true, size: 18 }),
                          new TextRun({ text: 'mailplusit@mailplus.com.au', size: 18, color: PRIMARY_COLOR, underline: {} }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 200 } }),

          // Section 1: Executive Overview
          new Paragraph({
            children: [
              new TextRun({
                text: '1. Executive Overview',
                bold: true,
                size: 28, // 14pt
                color: PRIMARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { before: 240, after: 120 },
          }),

          new Paragraph({
            children: [
              new TextRun({
                text: 'To protect your MailPlus franchise territory and business customer records, MailPlus is introducing mandatory ',
              }),
              new TextRun({
                text: 'Two-Factor Authentication (2FA)',
                bold: true,
              }),
              new TextRun({
                text: ' across Prospect+. Before 2FA is officially enabled, every franchise owner must review and verify their active Australian mobile number and personal backup email address.',
              }),
            ],
          }),

          new Paragraph({
            children: [
              new TextRun({
                text: 'Why Mobile Pre-Verification is Required:',
                bold: true,
              }),
            ],
            spacing: { before: 80, after: 40 },
          }),

          new Paragraph({
            children: [
              new TextRun({ text: '•  Ensures we have your current, direct mobile phone number rather than an old or office landline number.' }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({ text: '•  Guarantees you can receive SMS login verification codes instantly without account lockouts.' }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({ text: '•  Provides an emergency external personal email address in case your phone is misplaced or replaced.' }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 150 } }),

          // Section 2: Part 1 - Reviewing & Confirming Details
          new Paragraph({
            children: [
              new TextRun({
                text: '2. Part 1: How to Review & Confirm Your Details',
                bold: true,
                size: 28, // 14pt
                color: PRIMARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { before: 240, after: 120 },
          }),

          new Paragraph({
            children: [
              new TextRun({
                text: 'Follow these steps when you receive your personalized invitation email:',
                italics: true,
              }),
            ],
            spacing: { after: 120 },
          }),

          // Step 1
          new Paragraph({
            children: [
              new TextRun({ text: 'Step 1: Open Your Email and Click the Link', bold: true, color: PRIMARY_COLOR }),
            ],
            spacing: { before: 100, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Open the notification email sent to your official MailPlus inbox (@mailplus.com.au) and click the primary button: ',
              }),
              new TextRun({ text: '"Review & Confirm Your Details"', bold: true }),
              new TextRun({
                text: '. You do not need to log in or enter a password. The link contains a secure, 14-day encrypted security token tied directly to your franchise profile.',
              }),
            ],
          }),

          // Step 2
          new Paragraph({
            children: [
              new TextRun({ text: 'Step 2: Review Your Franchise Territory Banner', bold: true, color: PRIMARY_COLOR }),
            ],
            spacing: { before: 100, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Verify the information shown in the top banner: Territory Name (e.g. West Brisbane), Territory ID number, and your name as Account Holder. Your MailPlus work login email is locked for security.',
              }),
            ],
          }),

          // Step 3
          new Paragraph({
            children: [
              new TextRun({ text: 'Step 3: Enter & Verify Your Mobile Number (SMS Passcode)', bold: true, color: PRIMARY_COLOR }),
            ],
            spacing: { before: 100, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: '1. Type your Australian mobile number (e.g. 0412 345 678 or +61 412 345 678) in the Australian Mobile Number field.\n',
              }),
              new TextRun({
                text: '2. Click the ',
              }),
              new TextRun({ text: '"Send Passcode"', bold: true }),
              new TextRun({
                text: ' button next to the input.\n',
              }),
              new TextRun({
                text: '3. A 6-digit text message code will arrive on your phone (valid for 10 minutes).\n',
              }),
              new TextRun({
                text: '4. Enter the 6 digits into the passcode box and click ',
              }),
              new TextRun({ text: '"Verify Code"', bold: true }),
              new TextRun({
                text: '.\n5. Once validated, a green badge ',
              }),
              new TextRun({ text: '"Verified via Passcode ✓"', bold: true, color: '059669' }),
              new TextRun({
                text: ' will appear on your screen.',
              }),
            ],
          }),

          // Callout Box for Verification
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    borders: {
                      left: { style: BorderStyle.SINGLE, size: 24, color: CALLOUT_BORDER },
                      top: { style: BorderStyle.NONE },
                      bottom: { style: BorderStyle.NONE },
                      right: { style: BorderStyle.NONE },
                    },
                    shading: { fill: HIGHLIGHT_BG, type: ShadingType.CLEAR },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({ text: 'Important Security Note: ', bold: true, color: '065F46' }),
                          new TextRun({
                            text: 'The "Save & Confirm Details" button remains disabled until your mobile number has been successfully validated with the one-time SMS passcode. If you alter the mobile number, re-verification is required.',
                            color: '065F46',
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 120 } }),

          // Step 4
          new Paragraph({
            children: [
              new TextRun({ text: 'Step 4: Enter an External Personal Backup Email', bold: true, color: PRIMARY_COLOR }),
            ],
            spacing: { before: 100, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Provide an external personal email address (e.g. Gmail, Outlook, iCloud). This backup address is used strictly for emergency recovery and administrative notifications if you ever lose access to your mobile phone.',
              }),
            ],
          }),

          // Step 5
          new Paragraph({
            children: [
              new TextRun({ text: 'Step 5: Select Preferred 2FA Method & Save', bold: true, color: PRIMARY_COLOR }),
            ],
            spacing: { before: 100, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Select your preferred 2FA method (SMS Text Message is recommended for ease of use). Finally, click ',
              }),
              new TextRun({ text: '"Save & Confirm Details"', bold: true }),
              new TextRun({
                text: '. A success screen will confirm that your credentials have been registered.',
              }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 200 } }),

          // Section 3: Part 2 - Signing in Once 2FA is Active
          new Paragraph({
            children: [
              new TextRun({
                text: '3. Part 2: Signing in Once 2FA is Active',
                bold: true,
                size: 28, // 14pt
                color: PRIMARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { before: 240, after: 120 },
          }),

          new Paragraph({
            children: [
              new TextRun({
                text: 'Once MailPlus IT turns on Two-Factor Authentication for your franchise account, logging into Prospect+ follows a straightforward 2-step verification process:',
              }),
            ],
          }),

          // Option A: SMS Flow
          new Paragraph({
            children: [
              new TextRun({ text: 'Option A: If You Chose SMS Text Message (Default & Recommended)', bold: true, color: SECONDARY_COLOR }),
            ],
            spacing: { before: 120, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({ text: '1. Navigate to ' }),
              new TextRun({ text: 'https://prospectplus.com.au/signin', bold: true }),
              new TextRun({ text: ' in your web browser.\n' }),
              new TextRun({ text: '2. Enter your MailPlus work email and password, then click ' }),
              new TextRun({ text: '"Sign In"', bold: true }),
              new TextRun({ text: '.\n' }),
              new TextRun({ text: '3. A 2FA challenge screen will appear asking you to confirm your registered mobile number.\n' }),
              new TextRun({ text: '4. A 6-digit verification code will be sent to your phone: ' }),
              new TextRun({ text: '"Your ProspectPlus verification code is: 123456. Valid for 5 minutes."', italics: true }),
              new TextRun({ text: '\n5. Type the 6 digits and click ' }),
              new TextRun({ text: '"Verify"', bold: true }),
              new TextRun({ text: '. You will immediately be granted access to your dashboard.' }),
            ],
          }),

          // Option B: Google Authenticator Flow
          new Paragraph({
            children: [
              new TextRun({ text: 'Option B: If You Chose Google Authenticator (App-Based)', bold: true, color: SECONDARY_COLOR }),
            ],
            spacing: { before: 120, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({ text: 'First-Time Setup:\n', bold: true }),
              new TextRun({ text: '1. Sign in with your email and password.\n' }),
              new TextRun({ text: '2. A QR code and setup secret key will appear on screen.\n' }),
              new TextRun({ text: '3. Open the Google Authenticator app on your smartphone.\n' }),
              new TextRun({ text: '4. Tap "+" (Add Account) > Scan QR Code, and point your camera at the screen.\n' }),
              new TextRun({ text: '5. Enter the 6-digit code shown in your Authenticator app to finalize setup.\n\n' }),
              new TextRun({ text: 'Subsequent Sign-Ins:\n', bold: true }),
              new TextRun({ text: 'Simply open Google Authenticator, find the rotating 6-digit Prospect+ code, and enter it during login.' }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 150 } }),

          // Section 4: 2FA Method Comparison Table
          new Paragraph({
            children: [
              new TextRun({
                text: '4. Comparison: SMS Text Message vs. Authenticator App',
                bold: true,
                size: 28, // 14pt
                color: PRIMARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { before: 240, after: 120 },
          }),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    borders: tableHeaderBorders,
                    shading: { fill: PRIMARY_COLOR, type: ShadingType.CLEAR },
                    children: [new Paragraph({ children: [new TextRun({ text: 'Feature', bold: true, color: 'FFFFFF' })] })],
                  }),
                  new TableCell({
                    borders: tableHeaderBorders,
                    shading: { fill: PRIMARY_COLOR, type: ShadingType.CLEAR },
                    children: [new Paragraph({ children: [new TextRun({ text: 'SMS Text Message (Recommended)', bold: true, color: 'FFFFFF' })] })],
                  }),
                  new TableCell({
                    borders: tableHeaderBorders,
                    shading: { fill: PRIMARY_COLOR, type: ShadingType.CLEAR },
                    children: [new Paragraph({ children: [new TextRun({ text: 'Google Authenticator (App)', bold: true, color: 'FFFFFF' })] })],
                  }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ children: [new TextRun({ text: 'Setup Required', bold: true })] })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Zero app installation required' })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Requires installing Authenticator app' })],
                  }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ children: [new TextRun({ text: 'Code Delivery', bold: true })] })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Texted directly to mobile handset' })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Generates rotating code in-app' })],
                  }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ children: [new TextRun({ text: 'Cellular Coverage', bold: true })] })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Requires standard mobile reception' })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Works offline & without cellular service' })],
                  }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ children: [new TextRun({ text: 'Best Suited For', bold: true })] })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Day-to-day franchise operations' })],
                  }),
                  new TableCell({
                    borders: cleanBorders,
                    children: [new Paragraph({ text: 'Franchisees frequently overseas/remote' })],
                  }),
                ],
              }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 200 } }),

          // Section 5: FAQs & Troubleshooting
          new Paragraph({
            children: [
              new TextRun({
                text: '5. Frequently Asked Questions & Troubleshooting',
                bold: true,
                size: 28, // 14pt
                color: PRIMARY_COLOR,
                font: 'Arial',
              }),
            ],
            spacing: { before: 240, after: 120 },
          }),

          new Paragraph({
            children: [
              new TextRun({ text: 'Q: What if my verification link says "Invalid or Expired"?', bold: true }),
            ],
            spacing: { before: 80, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'A: Links expire after 14 days. On the screen that appears, enter your official @mailplus.com.au email address and click "Send Secure Verification Link". A fresh link will be dispatched to your inbox immediately.',
              }),
            ],
          }),

          new Paragraph({
            children: [
              new TextRun({ text: 'Q: Do I need to enter a 2FA code every single time I click a page?', bold: true }),
            ],
            spacing: { before: 80, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'A: No. Your 2FA authorization remains active throughout your active work session. You will only be prompted again if you sign out, remain inactive for more than 2 hours, or during the universal daily midnight security reset.',
              }),
            ],
          }),

          new Paragraph({
            children: [
              new TextRun({ text: 'Q: What if I lose my phone or change mobile numbers later?', bold: true }),
            ],
            spacing: { before: 80, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'A: Contact MailPlus IT Support immediately at mailplusit@mailplus.com.au. An administrator can verify your identity and update your mobile phone records.',
              }),
            ],
          }),

          new Paragraph({ text: '', spacing: { after: 200 } }),

          // Sign-off / Footer note
          new Paragraph({
            children: [
              new TextRun({
                text: 'MailPlus Information Technology Support Team\n',
                bold: true,
                color: PRIMARY_COLOR,
              }),
              new TextRun({
                text: 'MailPlus Australia  •  Email: mailplusit@mailplus.com.au  •  Web: prospectplus.com.au',
                size: 18,
                color: MUTED_TEXT,
              }),
            ],
            spacing: { before: 120 },
          }),
        ],
      },
    ],
  });

  const outputPath = path.join(__dirname, '../public/downloads/MailPlus_Franchisee_Contact_Confirmation_and_2FA_Guide.docx');
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputPath, buffer);
  console.log(`Document successfully generated at: ${outputPath}`);
}

generateFranchisee2FADocx().catch(console.error);
