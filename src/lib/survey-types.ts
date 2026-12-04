export type SurveyQuestionType =
  | 'short_text'
  | 'long_text'
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'rating'
  | 'nps'
  | 'yes_no'
  | 'date'
  | 'matrix'
  | 'ranking';

export type SurveyTargetAudience = 'customers' | 'leads' | 'franchisees' | 'all';

export type SurveyStatus = 'draft' | 'active' | 'closed';

export interface SurveyQuestionCondition {
  questionId: string;
  operator: 'equals' | 'not_equals' | 'contains';
  value: string;
}

export interface SurveyPage {
  id: string;
  title: string;
  description?: string;
}

export interface SurveyQuestion {
  id: string;
  type: SurveyQuestionType;
  title: string;
  description?: string;
  required: boolean;
  page?: number;
  options?: string[];
  rows?: string[];
  columns?: string[];
  minLabel?: string;
  maxLabel?: string;
  condition?: SurveyQuestionCondition | null;
}

export interface SurveyStats {
  totalSent: number;
  totalEmailOpened?: number;
  totalSurveyOpened?: number;
  totalResponses: number;
  lastSentAt?: string;
}

export type SurveyAnswerValue = string | string[] | number | Record<string, string>;

export interface SurveyDocument {
  id: string;
  title: string;
  description?: string;
  status: SurveyStatus;
  targetAudience: SurveyTargetAudience;
  pages?: SurveyPage[];
  questions: SurveyQuestion[];
  thankYouTitle?: string;
  thankYouMessage?: string;
  allowAnonymous?: boolean;
  closesAt?: string;
  maxResponses?: number;
  isTemplate?: boolean;
  logToCrmTimeline?: boolean;
  detractorAlertEmail?: string;
  createdBy: string;
  createdByName?: string;
  createdByRole?: string;
  createdAt: string;
  updatedAt: string;
  stats: SurveyStats;
}

export interface SurveyInvite {
  id: string;
  surveyId: string;
  channel?: 'email' | 'sms';
  recipientEmail: string;
  recipientPhone?: string;
  recipientName: string;
  companyName?: string;
  recipientType: 'customer' | 'lead' | 'franchisee';
  entityId: string;
  franchiseeName?: string;
  sentAt: string;
  sentBy: string;
  status: 'sent' | 'email_opened' | 'opened' | 'completed';
  emailOpenedAt?: string;
  emailOpenCount?: number;
  surveyOpenedAt?: string;
  surveyOpenCount?: number;
  completedAt?: string;
  reminderCount?: number;
  lastRemindedAt?: string;
  partialAnswers?: Record<string, SurveyAnswerValue>;
}

export interface SurveyResponseDocument {
  id: string;
  surveyId: string;
  inviteToken?: string;
  recipientType: 'customer' | 'lead' | 'franchisee' | 'anonymous';
  entityId?: string;
  submittedByUid?: string;
  recipientName?: string;
  recipientEmail?: string;
  companyName?: string;
  franchiseeName?: string;
  state?: string;
  answers: Record<string, SurveyAnswerValue>;
  submittedAt: string;
}

export interface SurveySendAudienceFilters {
  franchisee?: string;
  selectedFranchisees?: string[];
  state?: string;
  leadStatus?: string;
  marketingList?: string;
  salesRepAssigned?: string;
}

export interface SurveyRecipientPreview {
  entityId: string;
  recipientType: 'customer' | 'lead' | 'franchisee';
  name: string;
  email: string;
  phone?: string;
  companyName?: string;
  franchiseeName?: string;
  state?: string;
  status?: string;
}

export const SURVEY_QUESTION_TYPE_LABELS: Record<SurveyQuestionType, string> = {
  short_text: 'Short Text',
  long_text: 'Long Text',
  multiple_choice: 'Multiple Choice',
  checkboxes: 'Checkboxes',
  dropdown: 'Dropdown',
  rating: 'Star Rating (1–5)',
  nps: 'NPS Scale (0–10)',
  yes_no: 'Yes / No',
  date: 'Date Picker',
  matrix: 'Matrix / Rating Grid',
  ranking: 'Ranking (Order)',
};

export const SURVEY_AUDIENCE_LABELS: Record<SurveyTargetAudience, string> = {
  customers: 'Customers',
  leads: 'Leads',
  franchisees: 'Franchisees',
  all: 'All Audiences',
};

export function isQuestionVisible(
  question: SurveyQuestion,
  answers: Record<string, SurveyAnswerValue>
): boolean {
  const cond = question.condition;
  if (!cond || !cond.questionId || !cond.value) return true;

  const targetVal = answers[cond.questionId];
  if (targetVal === undefined || targetVal === null) {
    return cond.operator === 'not_equals';
  }

  const expected = cond.value.trim().toLowerCase();
  if (Array.isArray(targetVal)) {
    const normalized = targetVal.map((v) => String(v).trim().toLowerCase());
    if (cond.operator === 'equals') return normalized.includes(expected);
    if (cond.operator === 'not_equals') return !normalized.includes(expected);
    if (cond.operator === 'contains') return normalized.some((v) => v.includes(expected));
    return true;
  }

  if (typeof targetVal === 'object') {
    return true;
  }

  const actual = String(targetVal).trim().toLowerCase();
  if (cond.operator === 'equals') return actual === expected;
  if (cond.operator === 'not_equals') return actual !== expected;
  if (cond.operator === 'contains') return actual.includes(expected);
  return true;
}

export function getVisibleQuestions(
  questions: SurveyQuestion[],
  answers: Record<string, SurveyAnswerValue>
): SurveyQuestion[] {
  return questions.filter((q) => isQuestionVisible(q, answers));
}

export interface SurveyPresetTemplate {
  id: string;
  name: string;
  targetAudience: SurveyTargetAudience;
  title: string;
  description: string;
  thankYouTitle: string;
  thankYouMessage: string;
  questions: SurveyQuestion[];
}

export const SURVEY_PRESET_TEMPLATES: SurveyPresetTemplate[] = [
  {
    id: 'customer-csat',
    name: 'Customer Satisfaction (CSAT)',
    targetAudience: 'customers',
    title: 'MailPlus Customer Experience Survey',
    description: 'Help us improve your MailPlus delivery and account experience. This quick survey takes less than 2 minutes.',
    thankYouTitle: 'Thank you for your feedback!',
    thankYouMessage: 'We truly appreciate you taking the time to share your thoughts with the MailPlus team.',
    questions: [
      {
        id: 'q-csat-rating',
        type: 'rating',
        title: 'Overall, how satisfied are you with MailPlus?',
        required: true,
        minLabel: 'Very Dissatisfied',
        maxLabel: 'Very Satisfied',
      },
      {
        id: 'q-csat-nps',
        type: 'nps',
        title: 'How likely are you to recommend MailPlus to a colleague or another business?',
        required: true,
        minLabel: 'Not at all likely',
        maxLabel: 'Extremely likely',
      },
      {
        id: 'q-csat-best',
        type: 'checkboxes',
        title: 'Which aspects of our service do you value most?',
        required: false,
        options: [
          'Reliable daily collections',
          'Friendly local franchisee',
          'Competitive pricing',
          'Customer support responsiveness',
          'Tracking & portal tools',
        ],
      },
      {
        id: 'q-csat-improve',
        type: 'long_text',
        title: 'What is one thing we could do better to serve your business?',
        required: false,
      },
    ],
  },
  {
    id: 'franchisee-pulse',
    name: 'Franchisee Pulse Check',
    targetAudience: 'franchisees',
    title: 'MailPlus Franchisee Feedback Survey',
    description: 'Share your thoughts on marketing support, operations, and tools so we can better support your franchise.',
    thankYouTitle: 'Thank you for your input!',
    thankYouMessage: 'Your feedback helps shape our upcoming franchisee initiatives and support programs.',
    questions: [
      {
        id: 'q-fran-support',
        type: 'rating',
        title: 'How satisfied are you with the head office support & resources provided?',
        required: true,
        minLabel: 'Needs Improvement',
        maxLabel: 'Excellent',
      },
      {
        id: 'q-fran-leads',
        type: 'multiple_choice',
        title: 'How would you rate the quality of leads you have received recently?',
        required: true,
        options: ['Excellent', 'Good', 'Average', 'Below Average', 'N/A'],
      },
      {
        id: 'q-fran-tools',
        type: 'yes_no',
        title: 'Do you feel you have the marketing materials you need to win new customers?',
        required: true,
      },
      {
        id: 'q-fran-comments',
        type: 'long_text',
        title: 'Any additional feedback or suggestions for the Marketing & Operations teams?',
        required: false,
      },
    ],
  },
  {
    id: 'lead-feedback',
    name: 'Lead / Prospect Feedback',
    targetAudience: 'leads',
    title: 'Quick Question About Your Business Shipping Needs',
    description: 'We would love to understand your current shipping and mail requirements so we can tailor the best solution.',
    thankYouTitle: 'Thanks for letting us know!',
    thankYouMessage: 'Our team will use your preferences to ensure we only send you relevant information.',
    questions: [
      {
        id: 'q-lead-volume',
        type: 'multiple_choice',
        title: 'Roughly how many parcels or satchels does your business send per week?',
        required: true,
        options: ['1–10 per week', '11–50 per week', '51–200 per week', '200+ per week', 'Not currently shipping'],
      },
      {
        id: 'q-lead-priority',
        type: 'checkboxes',
        title: 'What matters most to you in a courier & postal partner?',
        required: false,
        options: ['Lower shipping rates', 'Daily scheduled pickups', 'Same-day / express options', 'Dedicated account manager', 'Easy label printing'],
      },
      {
        id: 'q-lead-followup',
        type: 'yes_no',
        title: 'Would you like a MailPlus specialist to reach out with a tailored quote?',
        required: true,
      },
    ],
  },
];
