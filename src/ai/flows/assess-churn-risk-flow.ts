/**
 * @fileOverview Genkit flow generating tailored save playbooks for at-risk active accounts.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import type { SavePlaybookRecommendation } from '@/lib/churn-risk-types';

const AssessChurnRiskInputSchema = z.object({
  companyId: z.string(),
  companyName: z.string(),
  franchisee: z.string().optional(),
  currentMrr: z.number().optional(),
  riskScore: z.number(),
  riskTier: z.string(),
  signalReasons: z.array(z.string()),
  recentScanCount: z.number().optional(),
  priorScanCount: z.number().optional(),
  openTicketCount: z.number().optional(),
  negativeTicketCount: z.number().optional(),
  overdueInvoiceCount: z.number().optional(),
  overdueAmount: z.number().optional(),
  hasShipMate: z.boolean().optional(),
  hasLocalMile: z.boolean().optional(),
  recentTicketSummaries: z.array(z.string()).optional(),
  recentCallSummaries: z.array(z.string()).optional(),
});

export type AssessChurnRiskInput = z.infer<typeof AssessChurnRiskInputSchema>;

const SavePlaybookOutputSchema = z.object({
  recommendedOffer: z.enum([
    'rate_review',
    'shipmate_trial',
    'localmile_trial',
    'am_escalation',
    'service_recovery_call',
  ]),
  headline: z.string(),
  rationale: z.string(),
  talkingPoints: z.array(z.string()),
  draftOutreachSubject: z.string(),
  draftOutreachBody: z.string(),
});

export async function assessChurnRisk(
  input: AssessChurnRiskInput
): Promise<{ playbook: SavePlaybookRecommendation; error?: string }> {
  try {
    const result = await assessChurnRiskFlow(input);
    return { playbook: result };
  } catch (error: any) {
    console.error('[assessChurnRisk] Error:', error);
    return {
      playbook: {
        recommendedOffer: 'service_recovery_call',
        headline: `Proactive check-in for ${input.companyName}`,
        rationale: 'Unable to generate AI playbook; fallback to a standard service recovery call.',
        talkingPoints: input.signalReasons.slice(0, 3),
        draftOutreachSubject: `Quick check-in on your MailPlus services`,
        draftOutreachBody: `Hi team,\n\nWe wanted to check in on how your MailPlus pickups and deliveries have been running recently and see if there is anything we can help optimize.\n\nBest regards,\nMailPlus Customer Success`,
      },
      error: error?.message || 'Failed to generate save playbook.',
    };
  }
}

const assessChurnRiskPrompt = ai.definePrompt({
  name: 'assessChurnRiskPrompt',
  input: { schema: AssessChurnRiskInputSchema },
  output: { schema: SavePlaybookOutputSchema },
  prompt: `You are a Customer Retention Strategist for MailPlus Australia.
An active customer account has been flagged for early churn risk before submitting a cancellation request.
Recommend the single best retention offer and a concise, practical save playbook for Customer Success / Customer Service.

### Account Snapshot
- Company: {{{companyName}}}
- Franchisee: {{{franchisee}}}
- Current MRR: \${{{currentMrr}}}
- Risk Score: {{{riskScore}}}/100 ({{{riskTier}}})
- Has ShipMate: {{{hasShipMate}}}
- Has LocalMile: {{{hasLocalMile}}}

### Risk Signals
{{#each signalReasons}}
- {{{this}}}
{{/each}}

### Recent Ticket Context
{{#if recentTicketSummaries.length}}
{{#each recentTicketSummaries}}
- {{{this}}}
{{/each}}
{{else}}
- No recent ticket summaries provided.
{{/if}}

### Recent Call Context
{{#if recentCallSummaries.length}}
{{#each recentCallSummaries}}
- {{{this}}}
{{/each}}
{{else}}
- No recent call summaries provided.
{{/if}}

### Available Offers (pick exactly one for recommendedOffer)
- "rate_review": Best when volume dropped or customer is price-sensitive / high MRR at risk.
- "shipmate_trial": Best when customer does NOT have ShipMate yet and needs easier shipping/tracking/label automation.
- "localmile_trial": Best when customer does NOT have LocalMile yet and sends local same-day/next-day parcels.
- "am_escalation": Best for high-MRR or complex multi-signal accounts needing Account Manager intervention.
- "service_recovery_call": Best when negative/delayed/damaged tickets or overdue billing friction need immediate human resolution.

Return clear, empathetic, Australian-English copy without generic fluff.`,
});

const assessChurnRiskFlow = ai.defineFlow(
  {
    name: 'assessChurnRiskFlow',
    inputSchema: AssessChurnRiskInputSchema,
    outputSchema: SavePlaybookOutputSchema,
  },
  async (input) => {
    const { output } = await assessChurnRiskPrompt(input);
    if (!output) {
      throw new Error('AI failed to generate a save playbook.');
    }
    return output;
  }
);
