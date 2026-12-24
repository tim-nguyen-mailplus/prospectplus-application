import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const GenerateEmailDraftInputSchema = z.object({
  emailHistory: z.string().describe('The summary or history of recent emails in the thread.'),
  leadProfile: z.string().describe('The profile details of the lead, customer company, or franchisee from the CRM.'),
  mailboxPlaybook: z.string().optional().describe('Shared mailbox name, department, and response guidelines/playbook.'),
  classificationSummary: z.string().optional().describe('AI classification, key questions to answer, and suggested action.'),
  customInstruction: z.string().optional().describe('Custom instructions or points the user wants to include.'),
});

export type GenerateEmailDraftInput = z.infer<typeof GenerateEmailDraftInputSchema>;

const GenerateEmailDraftOutputSchema = z.object({
  subject: z.string().describe('Suggested subject line for the email.'),
  body: z.string().describe('The suggested plain text body of the email response.'),
});

export type GenerateEmailDraftOutput = z.infer<typeof GenerateEmailDraftOutputSchema>;

const prompt = ai.definePrompt({
  name: 'generateEmailDraftPrompt',
  input: { schema: GenerateEmailDraftInputSchema },
  output: { schema: GenerateEmailDraftOutputSchema },
  prompt: `You are an expert customer service, account management, and sales assistant for MailPlus. Generate a clear, helpful, and accurate email reply draft.

  Shared Mailbox & Playbook:
  {{{mailboxPlaybook}}}

  CRM Context (Lead / Customer / Franchisee):
  {{{leadProfile}}}

  AI Triage & Key Questions to Answer:
  {{{classificationSummary}}}

  Email History:
  {{{emailHistory}}}

  Custom Instructions from Team Member:
  {{{customInstruction}}}

  Guidelines:
  - Directly address every question or issue listed in the AI Triage / Key Questions.
  - Match the tone appropriate for the sender's sentiment and the shared mailbox's department.
  - Keep it concise, professional, trustworthy, and actionable.
  - If key details (such as an exact invoice number or tracking update) are not in the provided context, leave a clear bracketed placeholder like [Insert Tracking Number] instead of inventing facts.
  - Sign off cleanly using the shared mailbox team name (no markdown headers).`,
});

export const generateEmailDraft = ai.defineFlow(
  {
    name: 'generateEmailDraft',
    inputSchema: GenerateEmailDraftInputSchema,
    outputSchema: GenerateEmailDraftOutputSchema,
  },
  async (input) => {
    const { output } = await prompt(input);
    if (!output) {
      throw new Error('Failed to generate email draft.');
    }
    return output;
  }
);
