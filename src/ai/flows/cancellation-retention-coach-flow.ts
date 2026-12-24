/**
 * @fileOverview Genkit flow analyzing an account's call transcripts, tickets, and notes
 * to classify churn intent, suggest structured cancellation hierarchy codes, and draft save scripts/win-back emails.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { getMergedCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';
import { RETENTION_STRATEGIES } from '@/lib/types';
import type { RetentionCoachResult } from '@/lib/churn-risk-types';

const RetentionCoachInputSchema = z.object({
  leadId: z.string(),
  companyName: z.string(),
  notes: z.string().optional(),
  existingThemeId: z.string().optional(),
  existingWhyId: z.string().optional(),
  existingReasonId: z.string().optional(),
});

export type RetentionCoachInput = z.infer<typeof RetentionCoachInputSchema>;

const RetentionCoachOutputSchema = z.object({
  summary: z.string(),
  intentClassification: z.enum([
    'genuinely_closing',
    'price_shopping',
    'service_issue',
    'temporarily_paused',
    'unclear',
  ]),
  intentConfidence: z.enum(['High', 'Medium', 'Low']),
  intentEvidence: z.array(z.string()),
  suggestedThemeId: z.string(),
  suggestedThemeName: z.string(),
  suggestedWhyId: z.string(),
  suggestedWhyName: z.string(),
  suggestedReasonId: z.string(),
  suggestedReasonName: z.string(),
  suggestedSaveStrategy: z.string(),
  saveScript: z.string(),
  winBackEmailSubject: z.string(),
  winBackEmailBody: z.string(),
});

async function loadAccountContext(leadId: string) {
  const db = getFirestore(adminApp);
  const transcriptSnippets: string[] = [];
  const ticketSnippets: string[] = [];

  try {
    const companyDoc = await db.collection('companies').doc(leadId).get();
    const companyData = companyDoc.exists ? companyDoc.data() : null;

    // Fetch recent transcripts for this company/lead
    const transcriptSnap = await db
      .collection('transcripts')
      .where('leadId', '==', leadId)
      .limit(5)
      .get();

    transcriptSnap.forEach((doc) => {
      const d = doc.data();
      const summary =
        d.analysis?.summary ||
        (typeof d.content === 'string' ? d.content.slice(0, 450) : '');
      if (summary) {
        transcriptSnippets.push(
          `[${d.callDate || d.createdAt || 'Call'}] ${summary}`
        );
      }
    });

    // Fetch recent tickets linked by companyId or companyName
    const ticketSnap = await db
      .collection('tickets')
      .where('companyId', '==', leadId)
      .limit(6)
      .get();

    ticketSnap.forEach((doc) => {
      const t = doc.data();
      ticketSnippets.push(
        `[${t.status || 'Open'} | ${t.enquiryType || t.category || 'Support'}] ${t.subject || t.description || 'Ticket'}`
      );
    });

    if (ticketSnippets.length === 0 && companyData?.companyName) {
      const byNameSnap = await db
        .collection('tickets')
        .where('customerCompany', '==', companyData.companyName)
        .limit(5)
        .get();
      byNameSnap.forEach((doc) => {
        const t = doc.data();
        const enquiry = Array.isArray(t.enquiryType) ? t.enquiryType.join(', ') : (t.enquiryType || t.category || 'Support');
        ticketSnippets.push(
          `[${t.status || 'Open'} | ${enquiry}] ${t.subject || t.description || 'Ticket'}`
        );
      });
    }
  } catch (err) {
    console.warn('[cancellationRetentionCoach] Non-fatal context lookup warning:', err);
  }

  return { transcriptSnippets, ticketSnippets };
}

export async function runCancellationRetentionCoach(
  input: RetentionCoachInput
): Promise<{ coach: RetentionCoachResult; error?: string }> {
  try {
    const result = await cancellationRetentionCoachFlow(input);
    return { coach: result };
  } catch (error: any) {
    console.error('[runCancellationRetentionCoach] Error:', error);
    return {
      coach: {
        summary: `Unable to analyze history for ${input.companyName}.`,
        intentClassification: 'unclear',
        intentConfidence: 'Low',
        intentEvidence: [],
        suggestedThemeId: input.existingThemeId || '',
        suggestedThemeName: '',
        suggestedWhyId: input.existingWhyId || '',
        suggestedWhyName: '',
        suggestedReasonId: input.existingReasonId || '',
        suggestedReasonName: '',
        suggestedSaveStrategy: RETENTION_STRATEGIES[0],
        saveScript: `Hi there, I'm calling from MailPlus Customer Success regarding your cancellation request for ${input.companyName}. Before we finalize anything, I wanted to understand what's driving the change and see if we can adjust your service or pricing to keep working together.`,
        winBackEmailSubject: `Checking in from MailPlus — ${input.companyName}`,
        winBackEmailBody: `Hi team,\n\nWe're sorry to see ${input.companyName} looking to wrap up services with MailPlus. If anything around pricing, pickup timing, or support can be improved, we'd love the chance to put together a tailored option for you.\n\nBest regards,\nMailPlus Customer Success`,
      },
      error: error?.message || 'Failed to run Retention Coach.',
    };
  }
}

const PromptInputSchema = z.object({
  companyName: z.string(),
  notes: z.string(),
  transcriptSnippets: z.array(z.string()),
  ticketSnippets: z.array(z.string()),
  hierarchyJson: z.string(),
  retentionStrategies: z.array(z.string()),
});

const retentionCoachPrompt = ai.definePrompt({
  name: 'cancellationRetentionCoachPrompt',
  input: { schema: PromptInputSchema },
  output: { schema: RetentionCoachOutputSchema },
  prompt: `You are an expert Customer Retention Coach for MailPlus Australia.
Analyze the account's call transcripts, support tickets, and cancellation notes to help Customer Service & Customer Success:
1. Summarize what happened across calls and tickets.
2. Detect the customer's true intent:
   - "genuinely_closing" (business closing, relocating out of area, sold/no longer operating)
   - "price_shopping" (cost, competitor quote, fuel surcharge, low volume vs price)
   - "service_issue" (missed pickups, damaged/delayed parcels, support frustration)
   - "temporarily_paused" (seasonal / temporary hold)
   - "unclear" (insufficient evidence)
3. Select the single best-matching Theme, Why, and Reason IDs + Names from the provided Cancellation Hierarchy JSON.
4. Select the best Save Strategy from the exact list of valid Retention Strategies.
5. Draft a practical, empathetic Save Script (for a live call) and a concise Win-Back Email.

### Company
{{{companyName}}}

### Cancellation Notes
{{{notes}}}

### Recent Call Transcripts
{{#if transcriptSnippets.length}}
{{#each transcriptSnippets}}
- {{{this}}}
{{/each}}
{{else}}
- No call transcripts recorded.
{{/if}}

### Recent Support Tickets
{{#if ticketSnippets.length}}
{{#each ticketSnippets}}
- {{{this}}}
{{/each}}
{{else}}
- No support tickets recorded.
{{/if}}

### Valid Cancellation Hierarchy (use exact IDs and Names)
{{{hierarchyJson}}}

### Valid Retention Strategies (pick one exact string)
{{#each retentionStrategies}}
- {{{this}}}
{{/each}}`,
});

const cancellationRetentionCoachFlow = ai.defineFlow(
  {
    name: 'cancellationRetentionCoachFlow',
    inputSchema: RetentionCoachInputSchema,
    outputSchema: RetentionCoachOutputSchema,
  },
  async (input) => {
    const { transcriptSnippets, ticketSnippets } = await loadAccountContext(input.leadId);
    const hierarchy = getMergedCancellationHierarchy();
    const compactHierarchy = hierarchy.map((t) => ({
      id: t.id,
      name: t.name,
      whys: (t.whys || []).map((w: any) => ({
        id: w.id,
        name: w.name,
        reasons: (w.reasons || []).map((r: any) => ({ id: r.id, name: r.name })),
      })),
    }));

    const { output } = await retentionCoachPrompt({
      companyName: input.companyName,
      notes: input.notes || 'None provided',
      transcriptSnippets,
      ticketSnippets,
      hierarchyJson: JSON.stringify(compactHierarchy),
      retentionStrategies: [...RETENTION_STRATEGIES],
    });

    if (!output) {
      throw new Error('AI failed to generate Retention Coach output.');
    }
    return output;
  }
);
