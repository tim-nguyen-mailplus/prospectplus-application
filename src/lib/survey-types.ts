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
  conditions?: SurveyQuestionCondition[];
  conditionLogic?: 'and' | 'or';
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

function evaluateSingleCondition(
  cond: SurveyQuestionCondition,
  answers: Record<string, SurveyAnswerValue>
): boolean {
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

export function isQuestionVisible(
  question: SurveyQuestion,
  answers: Record<string, SurveyAnswerValue>
): boolean {
  if (Array.isArray(question.conditions) && question.conditions.length > 0) {
    const validConditions = question.conditions.filter((c) => c && c.questionId && c.value);
    if (validConditions.length > 0) {
      return question.conditionLogic === 'or'
        ? validConditions.some((c) => evaluateSingleCondition(c, answers))
        : validConditions.every((c) => evaluateSingleCondition(c, answers));
    }
  }

  if (!question.condition) return true;
  return evaluateSingleCondition(question.condition, answers);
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
  pages?: SurveyPage[];
  questions: SurveyQuestion[];
}

function buildSecureCashPersonQuestions(personNum: 1 | 2 | 3): SurveyQuestion[] {
  const prefix = `person_${personNum}`;
  const label = `Person ${personNum}`;
  const isRequired = personNum === 1;
  const optionalHint = isRequired
    ? undefined
    : 'Optional — complete only if another person will deliver the service.';

  return [
    {
      id: `${prefix}_name`,
      type: 'short_text',
      title: `${label} — Full name of the person delivering the service`,
      description: optionalHint,
      required: isRequired,
      page: 5,
    },
    {
      id: `${prefix}_police_check`,
      type: 'yes_no',
      title: `${label} — Is this person prepared to complete a police check?`,
      required: isRequired,
      page: 5,
    },
    {
      id: `${prefix}_cert_ii_held`,
      type: 'yes_no',
      title: `${label} — Does this person hold a Certificate II in Security Operations?`,
      required: isRequired,
      page: 5,
    },
    {
      id: `${prefix}_cert_ii_obtain`,
      type: 'yes_no',
      title: `${label} — Is this person prepared to obtain a Certificate II in Security Operations?`,
      required: isRequired,
      page: 5,
      condition: {
        questionId: `${prefix}_cert_ii_held`,
        operator: 'equals',
        value: 'No',
      },
    },
    {
      id: `${prefix}_licence_course`,
      type: 'yes_no',
      title: `${label} — Is this person prepared to complete the course to become licensed in your state to carry cash? (10 consecutive days or five weekends.)`,
      required: isRequired,
      page: 5,
    },
    {
      id: `${prefix}_course_format`,
      type: 'multiple_choice',
      title: `${label} — Which course format suits this person?`,
      required: isRequired,
      page: 5,
      options: ['10 consecutive days', 'Five weekends', 'Either'],
      condition: {
        questionId: `${prefix}_licence_course`,
        operator: 'equals',
        value: 'Yes',
      },
    },
  ];
}

export const SURVEY_PRESET_TEMPLATES: SurveyPresetTemplate[] = [
  {
    id: 'securecash-participation',
    name: 'SecureCash Participation',
    targetAudience: 'franchisees',
    title: 'SecureCash Service Participation Survey',
    description:
      'Please complete this survey to confirm your territory coverage, capacity, banking access, cash-carrying readiness, and licensing details for delivering SecureCash services.',
    thankYouTitle: 'Thank you for completing the SecureCash survey!',
    thankYouMessage:
      'Your response has been recorded. Our team will review your territory coverage, capacity, and licensing details and follow up with next steps.',
    pages: [
      { id: 'page-1', title: 'Coverage' },
      { id: 'page-2', title: 'Capacity' },
      { id: 'page-3', title: 'Banking services' },
      { id: 'page-4', title: 'Carrying cash' },
      {
        id: 'page-5',
        title: 'People, licensing and checks',
        description:
          'Answer for every person who will deliver the service, including yourself. Each person needs a police check and a security licence to carry cash in your state. The licence course takes 10 consecutive days or five weekends. It is a formal licensing course, not SecureCash training.',
      },
      { id: 'page-6', title: 'Commitment' },
    ],
    questions: [
      {
        id: 'territories',
        type: 'long_text',
        title: 'Which territory or territories are you proposing to service?',
        required: true,
        page: 1,
      },
      {
        id: 'neighbouring',
        type: 'yes_no',
        title: 'Would you be willing to service neighbouring or currently unallocated territories, if required?',
        required: true,
        page: 1,
      },
      {
        id: 'capacity_existing',
        type: 'yes_no',
        title: 'Do you have the capacity to service the existing SecureCash work in your territory or territories?',
        required: true,
        page: 2,
      },
      {
        id: 'capacity_new',
        type: 'yes_no',
        title: 'Do you have the capacity to take on new SecureCash work in your area as it comes on?',
        required: true,
        page: 2,
      },
      {
        id: 'capacity_limits',
        type: 'long_text',
        title: 'What limits your capacity?',
        required: false,
        page: 2,
        conditionLogic: 'or',
        conditions: [
          { questionId: 'capacity_existing', operator: 'equals', value: 'No' },
          { questionId: 'capacity_new', operator: 'equals', value: 'No' },
        ],
      },
      {
        id: 'banks_all',
        type: 'yes_no',
        title: 'Do you have access to all the major banks in the area you will service?',
        required: true,
        page: 3,
      },
      {
        id: 'banks_missing',
        type: 'short_text',
        title: 'Which banks can you not reach?',
        required: true,
        page: 3,
        condition: {
          questionId: 'banks_all',
          operator: 'equals',
          value: 'No',
        },
      },
      {
        id: 'express_banking',
        type: 'yes_no',
        title: 'Are you able to do express banking?',
        required: true,
        page: 3,
      },
      {
        id: 'otc_petty_cash',
        type: 'yes_no',
        title: 'Are you available to do over-the-counter petty cash services from time to time?',
        required: true,
        page: 3,
      },
      {
        id: 'cash_limit',
        type: 'multiple_choice',
        title: 'What is the most cash you are prepared to carry at one time?',
        required: true,
        page: 4,
        options: ['Up to $25,000', 'Up to $50,000'],
      },
      {
        id: 'safe_box',
        type: 'multiple_choice',
        title: 'Are you prepared to install a safe box in your vehicle?',
        required: true,
        page: 4,
        options: ['Yes', 'Already installed', 'No'],
      },
      {
        id: 'petty_cash_float',
        type: 'yes_no',
        title: 'Are you prepared to maintain a petty cash float?',
        required: true,
        page: 4,
      },
      ...buildSecureCashPersonQuestions(1),
      ...buildSecureCashPersonQuestions(2),
      ...buildSecureCashPersonQuestions(3),
      {
        id: 'confirm',
        type: 'yes_no',
        title: 'Do you confirm your intention to participate, subject to completing the licensing, police check and onboarding?',
        required: true,
        page: 6,
      },
      {
        id: 'concerns',
        type: 'long_text',
        title: 'Is there anything that might prevent you from taking part, or anything else we should know?',
        required: false,
        page: 6,
      },
    ],
  },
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
