import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  TextRun,
} from 'docx';
import { requireSurveyManager } from '@/lib/survey-server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(request.url);
  const format = (searchParams.get('format') || 'xlsx').toLowerCase();

  if (format === 'docx') {
    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              text: 'Title: Sample Customer Feedback Survey',
              heading: HeadingLevel.HEADING_1,
            }),
            new Paragraph({
              text: 'Description: Help us improve your MailPlus experience. Takes less than 2 minutes.',
            }),
            new Paragraph({ text: 'Audience: customers' }),
            new Paragraph({ text: 'Status: draft' }),
            new Paragraph({ text: '' }),
            new Paragraph({
              text: 'Option A: Structured Table Format (Recommended)',
              heading: HeadingLevel.HEADING_2,
            }),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [
                new TableRow({
                  children: ['Section / Description', 'Question', 'Type', 'Required', 'Options', 'Page'].map(
                    (h) =>
                      new TableCell({
                        children: [
                          new Paragraph({
                            children: [new TextRun({ text: h, bold: true })],
                          }),
                        ],
                      })
                  ),
                }),
                new TableRow({
                  children: [
                    '1. Overall Experience',
                    'How satisfied are you with MailPlus?',
                    'rating',
                    'Yes',
                    '',
                    '1',
                  ].map((v) => new TableCell({ children: [new Paragraph(v)] })),
                }),
                new TableRow({
                  children: [
                    '1. Overall Experience',
                    'How likely are you to recommend MailPlus?',
                    'nps',
                    'Yes',
                    '',
                    '1',
                  ].map((v) => new TableCell({ children: [new Paragraph(v)] })),
                }),
                new TableRow({
                  children: [
                    '2. Service Preferences',
                    'Which services do you use most?',
                    'checkboxes',
                    'No',
                    'Daily Pickups | Express Satchels | Tracking Portal',
                    '2',
                  ].map((v) => new TableCell({ children: [new Paragraph(v)] })),
                }),
                new TableRow({
                  children: [
                    '2. Service Preferences',
                    'Any additional feedback?',
                    'long_text',
                    'No',
                    '',
                    '2',
                  ].map((v) => new TableCell({ children: [new Paragraph(v)] })),
                }),
              ],
            }),
          ],
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': 'attachment; filename="mailplus-survey-template.docx"',
      },
    });
  }

  // Default: Excel (.xlsx)
  const wb = XLSX.utils.book_new();
  const metadataRows = [
    { Field: 'Title', Value: 'Sample Customer Feedback Survey' },
    {
      Field: 'Description',
      Value: 'Help us improve your MailPlus experience. Takes less than 2 minutes.',
    },
    { Field: 'Target Audience', Value: 'customers' },
    { Field: 'Status', Value: 'draft' },
    { Field: 'Thank You Title', Value: 'Thank you for your feedback!' },
    {
      Field: 'Thank You Message',
      Value: 'We appreciate you taking the time to share your thoughts.',
    },
  ];
  const metaSheet = XLSX.utils.json_to_sheet(metadataRows);
  XLSX.utils.book_append_sheet(wb, metaSheet, 'Metadata');

  const questionRows = [
    {
      'Section / Description': '1. Overall Experience',
      Question: 'How satisfied are you with MailPlus?',
      Type: 'rating',
      Required: 'Yes',
      Options: '',
      Page: 1,
      'Min Label': 'Very Dissatisfied',
      'Max Label': 'Very Satisfied',
    },
    {
      'Section / Description': '1. Overall Experience',
      Question: 'How likely are you to recommend MailPlus to a colleague?',
      Type: 'nps',
      Required: 'Yes',
      Options: '',
      Page: 1,
      'Min Label': 'Not at all likely',
      'Max Label': 'Extremely likely',
    },
    {
      'Section / Description': '2. Service Details',
      Question: 'Do you use our Express Satchel service?',
      Type: 'yes_no',
      Required: 'Yes',
      Options: '',
      Page: 2,
      'Min Label': '',
      'Max Label': '',
    },
    {
      'Section / Description': '2. Service Details',
      Question: 'Which features matter most to you?',
      Type: 'checkboxes',
      Required: 'No',
      Options: 'Daily Scheduled Pickups | Competitive Rates | Friendly Franchisee | Online Tracking',
      Page: 2,
      'Min Label': '',
      'Max Label': '',
    },
    {
      'Section / Description': '2. Service Details',
      Question: 'Any additional comments or suggestions?',
      Type: 'long_text',
      Required: 'No',
      Options: '',
      Page: 2,
      'Min Label': '',
      'Max Label': '',
    },
  ];
  const qSheet = XLSX.utils.json_to_sheet(questionRows);
  XLSX.utils.book_append_sheet(wb, qSheet, 'Questions');

  const xlsxBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new NextResponse(new Uint8Array(xlsxBuffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="mailplus-survey-template.xlsx"',
    },
  });
}
