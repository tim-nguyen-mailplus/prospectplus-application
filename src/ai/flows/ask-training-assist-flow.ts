'use server';

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { ALLOWED_COLLECTIONS, COLLECTION_FIELDS, KNOWN_FIELD_ENUMS } from '@/lib/ask/query-spec';

const AskTrainingAssistInputSchema = z.object({
  originalQuestion: z.string().optional(),
  userExplanation: z.string(),
  preferredRuleType: z.enum(['vocabulary', 'correction', 'instruction']).optional(),
  failedCollection: z.string().optional(),
});

export type AskTrainingAssistInput = z.infer<typeof AskTrainingAssistInputSchema>;

const AskTrainingAssistOutputSchema = z.object({
  ruleType: z.enum(['vocabulary', 'correction', 'instruction']),
  phrase: z.string().optional(),
  questionPattern: z.string().optional(),
  schemaRuleText: z.string(),
  targetCollection: z.enum(ALLOWED_COLLECTIONS),
  mappedFiltersSummary: z.array(z.string()),
  humanExplanation: z.string(),
  suggestedTestQuery: z.string(),
});

export type AskTrainingAssistOutput = z.infer<typeof AskTrainingAssistOutputSchema>;

const schemaSummaryText = Object.entries(COLLECTION_FIELDS)
  .map(([col, fields]) => `- ${col}: ${(fields as readonly string[]).slice(0, 28).join(', ')}`)
  .join('\n');

const enumsSummaryText = Object.entries(KNOWN_FIELD_ENUMS)
  .map(([field, vals]) => `- ${field}: ${vals.join(' | ')}`)
  .join('\n');

const trainingAssistPrompt = ai.definePrompt({
  name: 'askTrainingAssistPrompt',
  input: { schema: AskTrainingAssistInputSchema },
  output: { schema: AskTrainingAssistOutputSchema },
  prompt: `You are the Schema Training Assistant for Ask Prospect+ (MailPlus Outbound Leads CRM).
A user is teaching the AI how to find something in the database after a search returned 0 results, failed, or missed what they meant.
Your job is to translate the user's plain-English explanation into an exact, schema-accurate training rule using ONLY the real collections, field names, and enum values below.

AVAILABLE COLLECTIONS & FIELDS:
${schemaSummaryText}

EXACT ENUM VALUES:
${enumsSummaryText}

INSTRUCTIONS:
1. Determine if this is best saved as:
   - 'vocabulary': when the user is defining a business term, shorthand, or status phrase (e.g., "active customers", "VIP leads", "golden tickets", "my team"). Set 'phrase' to the short term and 'schemaRuleText' to the exact collection + field filter definition.
   - 'correction': when the user is correcting how a specific question should be answered (e.g., "When I ask 'Show active LPOs', query lpo_leads where isConverted == true and inactive != true"). Set 'questionPattern' to the question and 'schemaRuleText' to the exact query instruction.
   - 'instruction': when the user is setting a general personal preference (e.g., "Always filter by NSW unless I specify another state").
2. In 'schemaRuleText', ALWAYS cite the exact collection key (e.g. 'companies', 'leads', 'lpo_leads', 'cs_requests', 'invoices', 'tickets') and exact field names & operators (e.g. "Query collection 'companies' where customerStatus == 'Won'").
3. Populate 'mappedFiltersSummary' with 1-4 concise filter badges (e.g. ["collection: companies", "customerStatus == 'Won'"]).
4. Set 'humanExplanation' to a friendly 1-sentence confirmation of what Ask Prospect+ will do next time.
5. Set 'suggestedTestQuery' to the exact natural-language question the user can run right now to test this rule (default to originalQuestion if provided).

Original Question (if any): {{{originalQuestion}}}
Previously Searched Collection (if any): {{{failedCollection}}}
Preferred Rule Type (if any): {{{preferredRuleType}}}
User's Plain-English Teaching Input: {{{userExplanation}}}`,
});

export const askTrainingAssistFlow = ai.defineFlow(
  {
    name: 'askTrainingAssistFlow',
    inputSchema: AskTrainingAssistInputSchema,
    outputSchema: AskTrainingAssistOutputSchema,
  },
  async (input) => {
    const { output } = await trainingAssistPrompt(input);
    if (!output) {
      throw new Error('Failed to translate explanation into a training rule.');
    }
    return output;
  }
);
