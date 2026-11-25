import type { DebtCallOutcome } from '@/lib/debt-management-types';

export type DebtNoteTemplateColor =
  | 'emerald'
  | 'amber'
  | 'purple'
  | 'orange'
  | 'sky'
  | 'rose'
  | 'teal'
  | 'slate';

export interface DebtNoteTemplate {
  id: string;
  label: string;
  outcome: DebtCallOutcome;
  text: string;
  color: DebtNoteTemplateColor;
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEBT_CALL_OUTCOME_OPTIONS: Array<{ label: string; value: DebtCallOutcome }> = [
  { label: 'Spoke - Payment Promised', value: 'Spoke - Payment Promised' },
  { label: 'Spoke - Payment Disputed', value: 'Spoke - Payment Disputed' },
  { label: 'Spoke - Customer Hardship', value: 'Spoke - Customer Hardship' },
  { label: 'Left Voicemail', value: 'Left Voicemail' },
  { label: 'Sent Email / SMS Reminder', value: 'Sent Email / SMS' },
  { label: 'No Answer', value: 'No Answer' },
  { label: 'Contact Left / Wrong Number', value: 'Contact Left / Wrong Number' },
  { label: 'Escalated to CS', value: 'Escalated to CS' },
  { label: 'General Note', value: 'General Note' },
];

export const NOTE_TEMPLATE_COLOR_STYLES: Record<
  DebtNoteTemplateColor,
  {
    label: string;
    chipClass: string;
    iconClass: string;
    dotClass: string;
  }
> = {
  emerald: {
    label: 'Green',
    chipClass: 'bg-emerald-50 text-emerald-800 border-emerald-200/90 hover:bg-emerald-100 hover:border-emerald-300',
    iconClass: 'text-emerald-600',
    dotClass: 'bg-emerald-500',
  },
  amber: {
    label: 'Amber',
    chipClass: 'bg-amber-50 text-amber-800 border-amber-200/90 hover:bg-amber-100 hover:border-amber-300',
    iconClass: 'text-amber-600',
    dotClass: 'bg-amber-500',
  },
  purple: {
    label: 'Purple',
    chipClass: 'bg-purple-50 text-purple-800 border-purple-200/90 hover:bg-purple-100 hover:border-purple-300',
    iconClass: 'text-purple-600',
    dotClass: 'bg-purple-500',
  },
  orange: {
    label: 'Orange',
    chipClass: 'bg-orange-50 text-orange-800 border-orange-200/90 hover:bg-orange-100 hover:border-orange-300',
    iconClass: 'text-orange-600',
    dotClass: 'bg-orange-500',
  },
  sky: {
    label: 'Blue',
    chipClass: 'bg-sky-50 text-sky-800 border-sky-200/90 hover:bg-sky-100 hover:border-sky-300',
    iconClass: 'text-sky-600',
    dotClass: 'bg-sky-500',
  },
  rose: {
    label: 'Red',
    chipClass: 'bg-rose-50 text-rose-800 border-rose-200/90 hover:bg-rose-100 hover:border-rose-300',
    iconClass: 'text-rose-600',
    dotClass: 'bg-rose-500',
  },
  teal: {
    label: 'Teal',
    chipClass: 'bg-teal-50 text-teal-800 border-teal-200/90 hover:bg-teal-100 hover:border-teal-300',
    iconClass: 'text-teal-600',
    dotClass: 'bg-teal-500',
  },
  slate: {
    label: 'Slate',
    chipClass: 'bg-slate-100 text-slate-800 border-slate-200/90 hover:bg-slate-200/80 hover:border-slate-300',
    iconClass: 'text-slate-600',
    dotClass: 'bg-slate-500',
  },
};

export const DEFAULT_DEBT_NOTE_TEMPLATES: DebtNoteTemplate[] = [
  {
    id: 'promised_eft_payment',
    label: 'Promised EFT Payment',
    outcome: 'Spoke - Payment Promised',
    text: 'Spoke to accounts payable. Customer confirmed EFT payment is scheduled. Remittance will be sent once processed.',
    color: 'emerald',
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'left_voicemail',
    label: 'Left Voicemail',
    outcome: 'Left Voicemail',
    text: 'Placed call to accounts contact. Call went to voicemail. Left message requesting prompt callback regarding overdue invoices.',
    color: 'amber',
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'sent_email',
    label: 'Sent Email',
    outcome: 'Sent Email / SMS',
    text: 'Sent follow-up email to accounts payable regarding overdue balance and requested remittance or payment update.',
    color: 'sky',
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'disputed_fuel_rates',
    label: 'Disputed Fuel / Rates',
    outcome: 'Spoke - Payment Disputed',
    text: 'Customer disputing billing amounts (invoicing charges / fuel surcharge). Provided statement breakdown and escalated review.',
    color: 'purple',
    isActive: true,
    sortOrder: 4,
  },
  {
    id: 'temporary_cash_flow_delay',
    label: 'Temporary Cash Flow Delay',
    outcome: 'Spoke - Customer Hardship',
    text: 'Customer cited temporary cash flow constraint. Agreed to an immediate partial payment with the remaining balance to follow.',
    color: 'orange',
    isActive: true,
    sortOrder: 5,
  },
  {
    id: 'statement_sent_via_email',
    label: 'Statement Sent via Email',
    outcome: 'Sent Email / SMS',
    text: 'Emailed updated account statement showing overdue line items and direct deposit banking details for remittance.',
    color: 'teal',
    isActive: true,
    sortOrder: 6,
  },
  {
    id: 'contact_left_wrong_number',
    label: 'Contact Left / Wrong #',
    outcome: 'Contact Left / Wrong Number',
    text: 'Called contact number on file — advised contact no longer works at the company / wrong number. Need updated accounts payable contact.',
    color: 'rose',
    isActive: true,
    sortOrder: 7,
  },
  {
    id: 'payment_plan_agreed',
    label: 'Payment Plan Agreed',
    outcome: 'Spoke - Payment Promised',
    text: 'Agreed to a structured payment plan with scheduled instalments to clear the overdue balance.',
    color: 'emerald',
    isActive: true,
    sortOrder: 8,
  },
  {
    id: 'requested_copy_of_invoice',
    label: 'Requested Copy of Invoice',
    outcome: 'Sent Email / SMS',
    text: 'Customer requested a copy of overdue invoice(s) for AP processing. Re-sent invoice PDF(s) via email.',
    color: 'sky',
    isActive: true,
    sortOrder: 9,
  },
  {
    id: 'awaiting_remittance_advice',
    label: 'Awaiting Remittance Advice',
    outcome: 'Spoke - Payment Promised',
    text: 'Customer advised payment has already been processed. Requested remittance advice to reconcile.',
    color: 'teal',
    isActive: true,
    sortOrder: 10,
  },
  {
    id: 'no_answer_follow_up',
    label: 'No Answer – Follow-up Scheduled',
    outcome: 'No Answer',
    text: 'Called accounts payable contact; no answer and no voicemail option available. Scheduled next follow-up call.',
    color: 'slate',
    isActive: true,
    sortOrder: 11,
  },
  {
    id: 'credit_card_portal_payment',
    label: 'Credit Card / Portal Payment',
    outcome: 'Spoke - Payment Promised',
    text: 'Guided customer to settle overdue invoices via the invoice portal / credit card payment link.',
    color: 'emerald',
    isActive: true,
    sortOrder: 12,
  },
  {
    id: 'escalated_to_am_cs',
    label: 'Escalated to Account Manager / CS',
    outcome: 'Escalated to CS',
    text: 'Escalated customer service/billing enquiry to Account Manager / Customer Service before collection continues.',
    color: 'purple',
    isActive: true,
    sortOrder: 13,
  },
  {
    id: 'account_closed_ceased_trading',
    label: 'Account Closed / Ceased Trading',
    outcome: 'General Note',
    text: 'Customer advised business has closed or ceased trading. Flagged account for manager review.',
    color: 'rose',
    isActive: true,
    sortOrder: 14,
  },
  {
    id: 'broken_promise_chased',
    label: 'Broken Promise – Chased Again',
    outcome: 'Left Voicemail',
    text: 'Previous promise-to-pay date passed without payment receipt. Followed up with customer for urgent update.',
    color: 'amber',
    isActive: true,
    sortOrder: 15,
  },
];

export function isValidNoteTemplateColor(val: unknown): val is DebtNoteTemplateColor {
  return typeof val === 'string' && val in NOTE_TEMPLATE_COLOR_STYLES;
}
