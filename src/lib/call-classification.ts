import type { CallClassificationCategory, CallClassificationType } from '@/lib/types';

export interface CallClassificationOption {
  value: CallClassificationCategory;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
}

export const CALL_CLASSIFICATION_OPTIONS: CallClassificationOption[] = [
  {
    value: 'receiver',
    label: 'Receiver / Recipient',
    shortLabel: 'Receiver',
    description: 'Parcel recipient calling about a delivery (not a customer)',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    value: 'non_customer',
    label: 'Non-Customer / General',
    shortLabel: 'Non-Customer',
    description: 'Supplier, courier, personal, or general non-customer inquiry',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  {
    value: 'internal',
    label: 'Internal / Staff',
    shortLabel: 'Internal',
    description: 'Internal team, driver, or franchisee number not in a profile',
    badgeClass: 'bg-sky-50 text-[#095c7b] border-sky-200',
  },
  {
    value: 'spam',
    label: 'Spam / Telemarketer',
    shortLabel: 'Spam',
    description: 'Automated, marketing, or unwanted spam caller',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
];

export const VALID_CLASSIFICATION_CATEGORIES = new Set<CallClassificationCategory>([
  'receiver',
  'non_customer',
  'internal',
  'spam',
]);

export function getClassificationMeta(
  classification?: CallClassificationType | string | null
): { label: string; shortLabel: string; badgeClass: string } {
  if (classification === 'skipped') {
    return {
      label: 'Skipped',
      shortLabel: 'Skipped',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }

  const found = CALL_CLASSIFICATION_OPTIONS.find((opt) => opt.value === classification);
  if (found) {
    return {
      label: found.label,
      shortLabel: found.shortLabel,
      badgeClass: found.badgeClass,
    };
  }

  return {
    label: 'Classified',
    shortLabel: 'Classified',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}
