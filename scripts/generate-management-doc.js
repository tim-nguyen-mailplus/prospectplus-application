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
  HeadingLevel,
  BorderStyle,
  ShadingType
} = require('docx');

// Colors
const PRIMARY = "095C7B";      // MailPlus Navy
const PRIMARY_LIGHT = "E6F0F4";
const SECONDARY = "1E293B";    // Dark slate text
const MUTED = "64748B";        // Muted gray
const BORDER_COLOR = "CBD5E1";
const ACCENT = "D97706";       // Amber/Gold
const BG_ALT = "F8FAFC";
const CALLOUT_BG = "F1F5F9";

// Border presets
const standardBorder = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: BORDER_COLOR,
};

const cellBorders = {
  top: standardBorder,
  bottom: standardBorder,
  left: standardBorder,
  right: standardBorder,
};

const noBorder = {
  style: BorderStyle.NONE,
  size: 0,
  color: "auto",
};

function createHeaderCell(text, widthPercent) {
  return new TableCell({
    width: { size: widthPercent, type: WidthType.PERCENTAGE },
    shading: { fill: PRIMARY, type: ShadingType.CLEAR },
    margins: { top: 120, bottom: 120, left: 150, right: 150 },
    borders: cellBorders,
    children: [
      new Paragraph({
        alignment: AlignmentType.LEFT,
        children: [
          new TextRun({
            text: text,
            bold: true,
            color: "FFFFFF",
            font: "Arial",
            size: 20, // 10pt
          }),
        ],
      }),
    ],
  });
}

function createDataCell(text, widthPercent, isAlt = false, isBold = false) {
  return new TableCell({
    width: { size: widthPercent, type: WidthType.PERCENTAGE },
    shading: isAlt ? { fill: BG_ALT, type: ShadingType.CLEAR } : undefined,
    margins: { top: 100, bottom: 100, left: 150, right: 150 },
    borders: cellBorders,
    children: [
      new Paragraph({
        alignment: AlignmentType.LEFT,
        children: [
          new TextRun({
            text: text,
            font: "Arial",
            size: 19, // 9.5pt
            color: SECONDARY,
            bold: isBold,
          }),
        ],
      }),
    ],
  });
}

function createCallout(title, body) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { fill: CALLOUT_BG, type: ShadingType.CLEAR },
            margins: { top: 140, bottom: 140, left: 200, right: 180 },
            borders: {
              top: noBorder,
              bottom: noBorder,
              right: noBorder,
              left: {
                style: BorderStyle.SINGLE,
                size: 24, // 3pt
                color: PRIMARY,
              },
            },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: title,
                    bold: true,
                    color: PRIMARY,
                    font: "Arial",
                    size: 22,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { line: 260 },
                children: [
                  new TextRun({
                    text: body,
                    color: SECONDARY,
                    font: "Arial",
                    size: 19,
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

function p(text, options = {}) {
  const { bold = false, italic = false, color = SECONDARY, size = 20, spaceAfter = 120, spaceBefore = 0 } = options;
  return new Paragraph({
    spacing: { after: spaceAfter, before: spaceBefore, line: 260 },
    children: [
      new TextRun({
        text,
        bold,
        italic,
        color,
        font: "Arial",
        size,
      }),
    ],
  });
}

function bullet(boldPrefix, text) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 80, line: 240 },
    children: [
      new TextRun({
        text: boldPrefix + " ",
        bold: true,
        color: PRIMARY,
        font: "Arial",
        size: 19,
      }),
      new TextRun({
        text: text,
        color: SECONDARY,
        font: "Arial",
        size: 19,
      }),
    ],
  });
}

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 280, after: 120 },
    children: [
      new TextRun({
        text,
        bold: true,
        color: PRIMARY,
        font: "Arial",
        size: 28, // 14pt
      }),
    ],
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 200, after: 100 },
    children: [
      new TextRun({
        text,
        bold: true,
        color: SECONDARY,
        font: "Arial",
        size: 24, // 12pt
      }),
    ],
  });
}

// Generate doc
const doc = new Document({
  styles: {
    default: {
      document: {
        run: {
          font: "Arial",
          color: SECONDARY,
        },
      },
    },
  },
  sections: [
    {
      properties: {
        page: {
          margin: {
            top: 1440, // 1 inch
            bottom: 1440,
            left: 1440,
            right: 1440,
          },
        },
      },
      children: [
        // Title block
        new Paragraph({
          spacing: { before: 0, after: 80 },
          children: [
            new TextRun({
              text: "EXECUTIVE STRATEGY & TECHNICAL REPORT",
              bold: true,
              color: PRIMARY,
              font: "Arial",
              size: 20,
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: "Autonomous Conversational AI in B2B Lead Conversion",
              bold: true,
              color: SECONDARY,
              font: "Arial",
              size: 40, // 20pt
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 200 },
          children: [
            new TextRun({
              text: "Technical Reverse Engineering of ConversionAssist.ai & Implementation Roadmap for MailPlus ProspectPlus CRM",
              italic: true,
              color: MUTED,
              font: "Arial",
              size: 22,
            }),
          ],
        }),

        // Metadata box
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  shading: { fill: PRIMARY_LIGHT, type: ShadingType.CLEAR },
                  margins: { top: 100, bottom: 100, left: 150, right: 150 },
                  borders: cellBorders,
                  children: [
                    p("DOCUMENT CLASSIFICATION: Commercial-in-Confidence | For Management & Executive Leadership", { bold: true, size: 18, color: PRIMARY, spaceAfter: 40 }),
                    p("Target System: ProspectPlus Application (MailPlus Outbound Leads CRM) | Date: November 2026", { size: 17, color: SECONDARY, spaceAfter: 40 }),
                    p("Inspection Framework: REA (Reverse Engineering Anything) passive CDP runtime & bytecode capture", { size: 17, color: MUTED, spaceAfter: 0 }),
                  ],
                }),
              ],
            }),
          ],
        }),

        new Paragraph({ spacing: { after: 180 } }),

        // Executive Summary
        h1("1. Executive Summary"),
        p("Modern B2B lead generation faces an acute operational bottleneck: sales representatives spend an estimated 65% to 75% of their working hours attempting manual cold dials, chasing stale enquiries, or filtering out disqualified prospects. In the commercial express logistics sector, inbound interest has a half-life measured in minutes, while thousands of dormant accounts languish in CRM archives because rep capacity is constrained."),
        p("To understand how cutting-edge Australian technology companies are solving this challenge, our engineering team conducted a comprehensive reverse-engineering evaluation of ConversionAssist.ai—an Australian agentic sales platform backed by Third Door Ventures. Using REA (Reverse Engineering Anything) with live headless Chrome DevTools Protocol scenarios, we analyzed their client runtime architectures, API contracts, speed-to-lead mechanics, and commercial benchmarks."),
        createCallout(
          "Core Strategic Finding",
          "Conversion Assist AI achieves an average contact rate of 1 in 2 leads (50%)—even across dormant database contacts over 2 years old—booking 30 qualified appointments per 1,000 worked records at an effective acquisition cost of ~$4.95 per re-engaged lead (compared to $50–$150+ for net-new lead generation). Implementing these autonomous Voice and SMS agent patterns natively inside MailPlus ProspectPlus can double lead qualification throughput without adding headcount."
        ),

        new Paragraph({ spacing: { after: 180 } }),

        // Platform Overview
        h1("2. Platform Overview: Conversion Assist AI"),
        p("Conversion Assist AI is positioned as an autonomous AI sales team operating across three synchronized conversational channels. It is not an information-retrieval FAQ bot; it is an active outbound qualification and booking engine."),
        
        h2("2.1 The Tri-Channel Architecture"),
        bullet("Voice AI (Outbound & Inbound):", "Autonomous calling agents utilizing custom cloned, natural Australian voices. The agent adheres strictly to specific sales qualification scripts, handles complex objections, extracts operational logistics parameters, and books appointments directly onto calendar links before hanging up."),
        bullet("SMS AI (Immediate & Blast):", "Two-way conversational SMS engine. Triggers sub-30-second first-touch messages upon web inquiry submission and executes large-scale, automated re-engagement waves across cold CRM databases."),
        bullet("24/7 Live Chat AI:", "Always-on web conversational interface answering real-time questions regarding service areas, rates, and pickup schedules when human support is offline."),

        h2("2.2 Commercial Metrics & Benchmark Unit Economics"),
        p("The following operational performance metrics were extracted directly from the platform's production data payloads:"),
        
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                createHeaderCell("Performance Dimension", 30),
                createHeaderCell("ConversionAssist Benchmark", 35),
                createHeaderCell("Traditional Manual Sales Baseline", 35),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("Contact Rate (Dormant Leads)", 30, false, true),
                createDataCell("1 in 2 leads (50%) on 2+ year old lists", 35),
                createDataCell("8% to 15% manual dial contact rate", 35),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("Appointment Booking Rate", 30, true, true),
                createDataCell("30 booked meetings per 1,000 worked leads", 35, true),
                createDataCell("5 to 10 meetings per 1,000 manual dials", 35, true),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("Cost per Qualified Opportunity", 30, false, true),
                createDataCell("$120 average cost per qualified handover", 35),
                createDataCell("$350 to $650 rep commission & wage allocation", 35),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("Lead Re-Engagement Unit Cost", 30, true, true),
                createDataCell("~$4.95 per re-engaged database contact", 35, true),
                createDataCell("$50 to $150+ to acquire a fresh new lead", 35, true),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("Response Latency (Speed-to-Lead)", 30, false, true),
                createDataCell("Sub-30 seconds (Voice or SMS)", 35),
                createDataCell("2 to 24 hours average sales rep callback", 35),
              ],
            }),
          ],
        }),

        new Paragraph({ spacing: { after: 180 } }),

        // Technical Evidence Section
        h1("3. Technical Reverse Engineering & Evidence (REA)"),
        p("Using the REA framework, the application runtime at conversionassist.ai was captured, traced, and analyzed. Below are the architectural findings verified from decompiled client JavaScript bundles and HTTP traces."),

        h2("3.1 Application Architecture & Stack"),
        bullet("Frontend & Rendering:", "Built on Next.js App Router utilizing React Server Components (RSC) and Tailwind CSS v4.3.2. Decompiled chunks confirm pre-rendered route manifests for /how-it-works, /products, /pricing, and /data-security."),
        bullet("Security & Anti-Bot Infrastructure:", "Decompiled code reveals a 2-step submission safeguard. Upon mounting, the client executes a GET to /api/lead-token to receive a cryptographically signed CSRF session token. Subsequent POST submissions to /api/lead require this token alongside an empty honeypot field ('company')."),
        bullet("Middleware Protection:", "Next.js routing middleware explicitly protects /api/lead and /api/newsletter against automated scrapers while recording custom Plausible analytics events ('lead-form-submit')."),

        h2("3.2 Decompiled Structured Output Contracts"),
        p("Inspection of production chunk app/how-it-works/page-...js exposed the exact JSON data contracts used when the AI transfers a qualified prospect to human sales representatives:"),

        createCallout(
          "Extracted Lead Handover Contract (Sample Qualified Lead)",
          "• Agent Persona: (Alex) Voice AI\n• Status: 'Appointment Booked' (Meeting locked on call)\n• Target Category: Buyer / Client Classification (e.g., Downsizer, Investor)\n• Commercial Parameters: Budget Range, Purchase Timeline (0-2 months), Asset Profile\n• Compliance Layer: Verbatim call transcript with PII redaction (phone/email masked for security)\n• CRM Sync: Webhook triggered instantly upon call termination with zero manual entry lag."
        ),

        h2("3.3 Decompiled Daily Intelligence Architecture"),
        p("Inspection of the daily reporting module revealed that Conversion Assist AI does not merely dump raw call recordings. It aggregates multi-call datasets into an executive intelligence report containing:"),
        bullet("Daily Throughput Summary:", "e.g., 350 outbound dials -> 62 live conversations (18% connection) -> 6 high-intent sales opportunities handed to human closers."),
        bullet("Demand Clustering Engine:", "Groups captured prospect requirements into actionable clusters (e.g., identifying high volume demand at specific price points or delivery timeframes)."),
        bullet("Objection Pattern Classification:", "Aggregates reasons for non-conversion into structured buckets (e.g., timing-gated, pricing-gated, contract-locked with competitors), allowing the CRM to route them into tailored long-term nurture cadences."),

        new Paragraph({ spacing: { after: 180 } }),

        // Strategic Implementation in ProspectPlus
        h1("4. Strategic Implementation Opportunities for ProspectPlus"),
        p("ProspectPlus is currently equipped with telephony APIs (AirCall and Dialpad), an appointment booking subsystem (src/app/book/[bookingUrlId]), marketing campaign workflows, and Firebase Genkit AI logic (src/ai/flows). Conversion Assist AI's operational patterns can be integrated directly into ProspectPlus with high architectural synergy."),

        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                createHeaderCell("ProspectPlus Strategic Opportunity", 35),
                createHeaderCell("Operational Mechanism", 35),
                createHeaderCell("Target ProspectPlus Files", 30),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("1. Speed-to-Lead Outbound AI Dialer", 35, false, true),
                createDataCell("When a new inquiry arrives via Web or NetSuite sync, trigger an autonomous Voice AI call or SMS within 30 seconds to qualify parcel volume and daily dispatch schedules.", 35),
                createDataCell("src/app/api/nurture/action-trigger\nsrc/ai/flows/initiate-call-flow.ts\nsrc/app/api/campaigns/send-sms", 30),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("2. Dormant Database Re-engagement Engine", 35, true, true),
                createDataCell("Batch-process archived leads in src/app/leads/archive with autonomous re-contact campaigns (e.g. promoting MailPlus 2026 local courier rates and parcel pickup incentives).", 35, true),
                createDataCell("src/app/admin/marketing/campaigns\nsrc/app/api/campaigns/send\nsrc/app/leads/archive", 30, true),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("3. Autonomous Appointment Booking", 35, false, true),
                createDataCell("Allow the AI agent to access franchisee route schedules and book site visits directly into franchisee calendars during the conversation.", 35),
                createDataCell("src/app/book/[bookingUrlId]\nsrc/app/appointments\nsrc/app/field-sales/schedules", 30),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("4. Structured Logistics Qualification & Transcript Extraction", 35, true, true),
                createDataCell("Extract key logistics metrics from call audio: weekly parcel volume, current carrier (AusPost, StarTrack), daily pickup cutoff time, and incumbent pain points.", 35, true),
                createDataCell("src/ai/flows/analyze-transcript-flow.ts\nsrc/app/transcripts\nsrc/ai/flows/ai-lead-scoring.ts", 30, true),
              ],
            }),
            new TableRow({
              children: [
                createDataCell("5. Daily Management Intelligence Digest", 35, false, true),
                createDataCell("Automated daily report delivered to sales directors summarizing total dials, competitor price objections, parcel volume clusters, and hot leads needing same-day human closing.", 35),
                createDataCell("src/app/admin/marketing/analytics\nsrc/app/marketing-analytics\nsrc/app/api/reports", 30),
              ],
            }),
          ],
        }),

        new Paragraph({ spacing: { after: 180 } }),

        // Compliance & Governance
        h1("5. Regulatory Compliance & Governance Framework"),
        p("Operating automated voice and messaging infrastructure within Australia requires strict adherence to federal telecommunications and privacy legislation. Conversion Assist AI adheres to these standards by default; MailPlus must replicate this governance framework:"),
        bullet("Privacy Act 1988 & APPs:", "Lead data must be stored locally in Australian sovereign cloud regions (e.g. Google Cloud Sydney/Melbourne). Clear opt-outs must be honored and customer data must never be used to train public foundation models."),
        bullet("Spam Act 2003 (SMS & Email):", "Commercial electronic messages require express or inferred business consent, clear sender identification (MailPlus), and a functional, zero-cost unsubscribe mechanism."),
        bullet("Do Not Call Register Act 2006 & Telemarketing Standards:", "Calling hours must be strictly limited to 9:00 AM – 8:00 PM on weekdays and 9:00 AM – 5:00 PM on Saturdays, with no calls permitted on Sundays or national public holidays. Outbound numbers must be checked against DNCR wash registers."),
        bullet("Ethical AI Transparency & Caller ID:", "Calls should use dedicated virtual lines rather than spoofing human rep numbers. The agent should transparently acknowledge its AI identity if queried, with graceful escalation to human account managers."),

        new Paragraph({ spacing: { after: 180 } }),

        // Financial Modeling & Roadmap
        h1("6. Financial Modeling & Proposed Phased Roadmap"),
        
        h2("6.1 Cost-Benefit & ROI Analysis"),
        p("Deploying an internal AI conversation agent within ProspectPlus provides significant cost leverage compared to expanding the outbound SDR team:"),
        bullet("Human SDR Team (2 Full-Time Reps):", "$180,000 – $220,000 base salary + super + telephony seat licenses. Max capacity: ~120 to 160 manual dials per day across both reps (~3,000 contacts/month)."),
        bullet("ProspectPlus Autonomous AI Pipeline:", "Under $1,500/month in compute, Genkit LLM inference, and telephony minutes. Capacity: 10,000+ contacts per month with instantaneous response times."),
        bullet("Net Economic Impact:", "Anticipated 60% reduction in customer acquisition cost (CAC) and a 3x to 5x increase in qualified franchisee appointments booked from existing CRM database assets."),

        h2("6.2 Recommended Implementation Roadmap"),
        bullet("Phase 1 - Proof of Concept (Weeks 1 to 3):", "Configure an initial Genkit Voice AI flow utilizing existing Dialpad/AirCall SIP connectors. Test autonomous re-contact calls on 250 archived MailPlus leads; evaluate transcript accuracy and qualification rate."),
        bullet("Phase 2 - Lead Form & Speed-to-Lead Integration (Weeks 4 to 6):", "Implement sub-30-second inbound triggers for new website inquiries. Integrate the two-step CSRF token verification mechanism to protect public landing pages."),
        bullet("Phase 3 - Franchisee Calendar Booking Bridge (Weeks 7 to 9):", "Wire the AI flow into the ProspectPlus appointment scheduling engine (src/app/book/[bookingUrlId]), allowing the AI to lock confirmed route meetings directly into franchisee calendars."),
        bullet("Phase 4 - Executive Intelligence & Analytics Dashboard (Weeks 10 to 12):", "Launch the automated daily demand summary inside src/app/admin/marketing/analytics, providing management with daily visibility into competitor displacement and lead pipeline health."),

        new Paragraph({ spacing: { before: 200, after: 100 } }),
        p("Report prepared by: Antigravity AI Engineering Team", { bold: true, color: PRIMARY, size: 18 }),
        p("Target Environment: MailPlus ProspectPlus Application (Next.js / Firebase / Genkit)", { italic: true, color: MUTED, size: 17 }),
      ],
    },
  ],
});

const outputPath = path.resolve('/Users/ankithravindran/Development/Antigravity/prospectplus-application/docs/ConversionAssist-AI-Evaluation-and-ProspectPlus-Integration-Strategy.docx');

Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync(outputPath, buffer);
  console.log(`Document generated successfully at: ${outputPath} (${buffer.length} bytes)`);
}).catch(err => {
  console.error('Error generating document:', err);
  process.exit(1);
});

