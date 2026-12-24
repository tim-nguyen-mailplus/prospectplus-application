import { ai } from '@/ai/genkit';
import { z } from 'genkit';

const ClassifyEmailIntentInputSchema = z.object({
  senderEmail: z.string().describe('The email address of the sender.'),
  recipientEmail: z.string().optional().describe('The shared mailbox email address that received this email.'),
  mailboxContext: z.string().optional().describe('Department or playbook context for the receiving shared mailbox.'),
  crmContext: z.string().optional().describe('Matched CRM context (lead, company, or franchisee details).'),
  subject: z.string().describe('The subject line of the email.'),
  body: z.string().describe('The plain text or HTML body content of the email.'),
});

export type ClassifyEmailIntentInput = z.infer<typeof ClassifyEmailIntentInputSchema>;

const ClassifyEmailIntentOutputSchema = z.object({
  intent: z.enum([
    'Unsubscribe Request',
    'Objection/Follow-up',
    'Interested',
    'Out of Office',
    'Other'
  ]).describe('The core CRM lead intent of the email.'),
  category: z.enum([
    'Sales Inquiry',
    'Pricing / Quote',
    'Customer Support',
    'Billing / Invoice',
    'Cancellation / Retention',
    'Account Update',
    'Complaint / Escalation',
    'Unsubscribe Request',
    'Out of Office',
    'Other'
  ]).describe('The shared mailbox triage category to help route and answer the email.'),
  urgency: z.enum(['High', 'Medium', 'Low']).describe('How urgently this email needs a response.'),
  sentiment: z.enum(['Positive', 'Neutral', 'Frustrated']).describe('The detected tone/sentiment of the sender.'),
  keyQuestions: z.array(z.string()).describe('Specific questions or requests from the sender that the reply should address.'),
  suggestedAction: z.string().describe('Concise recommended next step or guidance for the team member answering this email.'),
  reasoning: z.string().describe('The reasoning for the classification decision.'),
  suggestedStatus: z.enum([
    'New',
    'Hot Lead',
    'Priority Lead',
    'Email Brush Off',
    'Future Follow-up',
    'Unqualified',
    'In Progress'
  ]).describe('Suggested lead status update based on response tone and intent.'),
});

export type ClassifyEmailIntentOutput = z.infer<typeof ClassifyEmailIntentOutputSchema>;

const prompt = ai.definePrompt({
  name: 'classifyEmailIntentPrompt',
  input: { schema: ClassifyEmailIntentInputSchema },
  output: { schema: ClassifyEmailIntentOutputSchema },
  prompt: `You are an AI email triage and response assistant for MailPlus CRM. Analyze the incoming email and classify it so the team member assigned to this shared mailbox can prioritize and answer it accurately.

  Receiving Shared Mailbox: {{{recipientEmail}}}
  Mailbox Context / Playbook: {{{mailboxContext}}}
  Matched CRM Context: {{{crmContext}}}

  Email Details:
  Sender: {{{senderEmail}}}
  Subject: {{{subject}}}
  Body:
  """
  {{{body}}}
  """

  1. Classify 'intent' (for CRM lead automation):
     - 'Unsubscribe Request': Explicitly asks to stop receiving emails / unsubscribe / remove from list.
     - 'Objection/Follow-up': Objections (too high, already have a provider, busy, send info later, no thank you).
     - 'Interested': Wants to learn more, asks for pricing/demo/call, positive engagement.
     - 'Out of Office': Automatic vacation/OOO responder.
     - 'Other': Support, billing, general enquiries, or unclear intent.

  2. Classify 'category' (for shared mailbox triage):
     Choose the most accurate category from: 'Sales Inquiry', 'Pricing / Quote', 'Customer Support', 'Billing / Invoice', 'Cancellation / Retention', 'Account Update', 'Complaint / Escalation', 'Unsubscribe Request', 'Out of Office', 'Other'.

  3. Determine 'urgency' ('High', 'Medium', 'Low') and 'sentiment' ('Positive', 'Neutral', 'Frustrated').
     - Complaints, cancellations, urgent parcel/pickup issues, or hot sales leads asking for immediate pricing should be 'High'.
     - Out of Office or automated notices should be 'Low'.

  4. Extract 'keyQuestions':
     List the specific questions, requests, or issues raised in the email that the rep must address in their reply (empty array if none, e.g. Out of Office).

  5. Provide 'suggestedAction':
     A crisp 1-2 sentence recommendation on how the user should respond or what to check before replying.

  6. Suggest 'suggestedStatus':
     - Unsubscribe Request -> 'Unqualified'
     - Objection/Follow-up -> 'Email Brush Off' or 'Future Follow-up'
     - Interested -> 'Hot Lead' or 'Priority Lead'
     - Out of Office -> 'Future Follow-up'
     - Otherwise -> 'In Progress'`,
});

export const classifyEmailIntent = ai.defineFlow(
  {
    name: 'classifyEmailIntent',
    inputSchema: ClassifyEmailIntentInputSchema,
    outputSchema: ClassifyEmailIntentOutputSchema,
  },
  async (input) => {
    const { output } = await prompt(input);
    if (!output) {
      throw new Error('Failed to classify email intent.');
    }
    return output;
  }
);
