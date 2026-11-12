'use server';

/**
 * @fileOverview Genkit flow for analyzing debt collection calls and transcripts,
 * extracting payment commitments (amount, date), outcomes, disputes, and synthesizing
 * professional structured audit notes.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { format, addBusinessDays, isValid, parseISO } from 'date-fns';

const DebtCallOutcomeEnum = z.enum([
  'Spoke - Payment Promised',
  'Spoke - Payment Disputed',
  'Spoke - Customer Hardship',
  'Left Voicemail',
  'Sent Email / SMS',
  'No Answer',
  'Escalated to CS',
  'General Note',
]);

const DisputeTypeEnum = z.enum([
  'Fuel Surcharge',
  'Service Fee',
  'Missing Invoice',
  'Damaged/Lost Goods',
  'Cash Flow / Hardship',
  'None',
]);

export const AnalyzeDebtCallInputSchema = z.object({
  sourceType: z.enum(['transcript', 'rough_notes']).default('transcript'),
  content: z.string().describe('The call transcript or collector shorthand notes.'),
  companyName: z.string().describe('Name of the company/customer being called.'),
  totalOverdueBalance: z.number().optional().describe('Total overdue balance in AUD.'),
  overdueInvoices: z.array(z.string()).optional().describe('List of overdue invoice IDs.'),
});
export type AnalyzeDebtCallInput = z.infer<typeof AnalyzeDebtCallInputSchema>;

export const AnalyzeDebtCallOutputSchema = z.object({
  outcome: DebtCallOutcomeEnum,
  promisedAmount: z.number().nullable().describe('Promised payment amount in AUD, or null if no promise.'),
  promiseToPayDate: z.string().nullable().describe('ISO YYYY-MM-DD date when payment was promised, or null.'),
  paymentMethod: z.string().nullable().describe('E.g. EFT / Direct Deposit, Credit Card, Portal, Cheque, or null.'),
  disputeType: DisputeTypeEnum,
  disputeSummary: z.string().nullable().describe('Details of any dispute raised by customer, or null.'),
  recommendedCallbackDate: z.string().nullable().describe('ISO YYYY-MM-DD suggested next callback date, or null.'),
  structuredNote: z.string().describe('Professional structured credit audit note formatted in clear sections.'),
});
export type AnalyzeDebtCallOutput = z.infer<typeof AnalyzeDebtCallOutputSchema>;

const analyzeDebtCallPrompt = ai.definePrompt({
  name: 'analyzeDebtCallPrompt',
  input: {
    schema: z.object({
      content: z.string(),
      sourceType: z.string(),
      companyName: z.string(),
      totalOverdueBalance: z.number().optional(),
      overdueInvoicesSummary: z.string().optional(),
      todayIsoDate: z.string(),
      todayDayOfWeek: z.string(),
    }),
  },
  output: { schema: AnalyzeDebtCallOutputSchema },
  prompt: `You are an expert Australian logistics credit controller and debt recovery specialist for MailPlus.
Your job is to analyze debt collection call transcripts OR rough collector notes and extract high-accuracy structured data.

Today's date is {{todayIsoDate}} ({{todayDayOfWeek}}).
Customer Name: "{{companyName}}"
Total Overdue Balance: \${{totalOverdueBalance}} AUD
Overdue Invoices: {{overdueInvoicesSummary}}

Content to analyze (Source Type: {{sourceType}}):
"""
{{{content}}}
"""

Instructions:
1. OUTCOME:
   - "Spoke - Payment Promised": Customer agreed or promised to pay part or all of the balance.
   - "Spoke - Payment Disputed": Customer raised objections about fuel surcharges, billing rates, missing invoice copies, or proof of delivery.
   - "Spoke - Customer Hardship": Customer cited cash flow distress or temporary inability to pay.
   - "Left Voicemail": A voicemail message was left requesting an urgent callback.
   - "Sent Email / SMS": Agreed to email statements or invoices.
   - "No Answer": Customer did not answer / busy signal.
   - "General Note": General conversation or query.

2. PAYMENT COMMITMENT:
   - promisedAmount: Extract numeric figure. If customer promised to pay the "whole balance" or "full amount", use {{totalOverdueBalance}}. If no payment was promised, return null.
   - promiseToPayDate: Convert relative dates (e.g. "this Friday", "next Tuesday", "by month end", "in 3 days") into an absolute YYYY-MM-DD date based on today's date ({{todayIsoDate}}). If no promise date, return null.
   - paymentMethod: E.g. 'EFT / Direct Deposit', 'Credit Card', 'Portal', 'Cheque', or null.

3. DISPUTE / HARDSHIP:
   - disputeType: Categorize as 'Fuel Surcharge', 'Service Fee', 'Missing Invoice', 'Damaged/Lost Goods', 'Cash Flow / Hardship', or 'None'.
   - disputeSummary: Concise description of customer objection, or null if none.

4. RECOMMENDED CALLBACK DATE:
   - If customer asked to be called back on a specific day, resolve that date into YYYY-MM-DD.
   - If a payment promise was made, suggest a callback date 1 to 2 business days AFTER the promise date to confirm receipt of funds.
   - If left voicemail, suggest a callback in 2 business days.

5. STRUCTURED NOTE:
   Generate a clean, high-density structured credit audit note formatted like this:
   [CALL SUMMARY]
   Brief 1-2 sentence overview of contact attempt and customer response.

   [OUTCOME & COMMITMENT]
   Promised amount, agreed date, and payment channel (or Voicemail details).

   [KEY DISCUSSION POINTS]
   • Bullet points summarizing conversation, invoices discussed, and customer statements.

   [NEXT ACTION]
   Clear statement on callback schedule or required email / invoice resend.
`,
});

export const analyzeDebtCallFlow = ai.defineFlow(
  {
    name: 'analyzeDebtCallFlow',
    inputSchema: AnalyzeDebtCallInputSchema,
    outputSchema: AnalyzeDebtCallOutputSchema,
  },
  async (input) => {
    const today = new Date();
    const todayIsoDate = format(today, 'yyyy-MM-dd');
    const todayDayOfWeek = format(today, 'EEEE');
    const overdueInvoicesSummary = input.overdueInvoices?.length
      ? input.overdueInvoices.join(', ')
      : 'All current overdue invoices';

    const { output } = await analyzeDebtCallPrompt({
      content: input.content,
      sourceType: input.sourceType || 'transcript',
      companyName: input.companyName,
      totalOverdueBalance: input.totalOverdueBalance ?? 0,
      overdueInvoicesSummary,
      todayIsoDate,
      todayDayOfWeek,
    });

    if (!output) {
      throw new Error('AI failed to analyze debt call content.');
    }

    return output;
  }
);

/**
 * Server Action for client-side invocation.
 */
export async function analyzeDebtCall(input: AnalyzeDebtCallInput): Promise<{
  success: boolean;
  data?: AnalyzeDebtCallOutput;
  error?: string;
}> {
  try {
    if (!input.content || !input.content.trim()) {
      return { success: false, error: 'No content provided to analyze.' };
    }

    const data = await analyzeDebtCallFlow({
      sourceType: input.sourceType || 'transcript',
      content: input.content.trim(),
      companyName: input.companyName || 'Unknown Company',
      totalOverdueBalance: input.totalOverdueBalance,
      overdueInvoices: input.overdueInvoices,
    });

    return { success: true, data };
  } catch (err: any) {
    console.error('Error analyzing debt call:', err);
    return { success: false, error: err?.message || 'Failed to analyze call.' };
  }
}

