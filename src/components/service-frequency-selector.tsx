'use client';

import React from 'react';
import { CalendarDays, Check, Repeat, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isFortnightlyFrequency, normalizeFrequencyDays } from '@/lib/australian-state-holidays';

export type ServiceDay = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';
export type ServiceFrequencyValue = ServiceDay[] | 'Adhoc' | string;
type CadenceMode = 'weekly' | 'fortnightly' | 'adhoc';

const WEEKDAYS: { short: ServiceDay; full: string }[] = [
  { short: 'Mon', full: 'Monday' },
  { short: 'Tue', full: 'Tuesday' },
  { short: 'Wed', full: 'Wednesday' },
  { short: 'Thu', full: 'Thursday' },
  { short: 'Fri', full: 'Friday' },
];

const DAY_ORDER: Record<ServiceDay, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
};

interface ServiceFrequencySelectorProps {
  value: ServiceFrequencyValue | string[] | undefined;
  onChange: (next: ServiceFrequencyValue) => void;
  variant?: 'default' | 'compact';
  className?: string;
}

function resolveCadence(value: ServiceFrequencyValue | string[] | undefined): CadenceMode {
  if (value === 'Adhoc' || (typeof value === 'string' && value.trim().toLowerCase() === 'adhoc')) {
    return 'adhoc';
  }
  if (isFortnightlyFrequency(value)) {
    return 'fortnightly';
  }
  return 'weekly';
}

function formatSummary(cadence: CadenceMode, days: ServiceDay[]): { text: string; needsAttention?: boolean } {
  if (cadence === 'adhoc') {
    return { text: 'On-demand / non-recurring — billed per occurrence' };
  }
  if (cadence === 'fortnightly') {
    if (days.length === 0) {
      return { text: 'Select the day of the week for this fortnightly service', needsAttention: true };
    }
    if (days.length === 1) {
      const fullName = WEEKDAYS.find((d) => d.short === days[0])?.full || days[0];
      return { text: `Every 2 weeks on ${fullName}` };
    }
    return { text: `Every 2 weeks on ${days.join(', ')}` };
  }
  if (days.length === 0) {
    return { text: 'Select at least one weekday', needsAttention: true };
  }
  if (days.length === 5) {
    return { text: 'Every week · Mon–Fri (5 days/wk)' };
  }
  return { text: `Every week · ${days.join(', ')} (${days.length} ${days.length === 1 ? 'day' : 'days'}/wk)` };
}

export function ServiceFrequencySelector({
  value,
  onChange,
  variant = 'default',
  className,
}: ServiceFrequencySelectorProps) {
  const cadence = resolveCadence(value);
  const norm = normalizeFrequencyDays(value);
  const selectedDays: ServiceDay[] = Array.isArray(norm)
    ? [...norm].sort((a, b) => DAY_ORDER[a] - DAY_ORDER[b])
    : [];

  const isCompact = variant === 'compact';
  const summary = formatSummary(cadence, selectedDays);

  const handleCadenceChange = (nextCadence: CadenceMode) => {
    if (nextCadence === cadence) return;

    if (nextCadence === 'adhoc') {
      onChange('Adhoc');
      return;
    }

    if (nextCadence === 'fortnightly') {
      // Preserve a single chosen weekday if coming from a 1-day weekly schedule;
      // otherwise prompt the user to pick the specific day of the week.
      if (selectedDays.length === 1) {
        onChange(`Fortnightly (${selectedDays[0]})`);
      } else {
        onChange('Fortnightly');
      }
      return;
    }

    // Switching to weekly
    if (selectedDays.length > 0) {
      onChange(selectedDays);
    } else {
      onChange(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    }
  };

  const handleDayClick = (day: ServiceDay) => {
    if (cadence === 'fortnightly') {
      // Fortnightly services run on a specific day of the week (single-select toggle)
      if (selectedDays.length === 1 && selectedDays[0] === day) {
        onChange('Fortnightly');
      } else {
        onChange(`Fortnightly (${day})`);
      }
      return;
    }

    // Weekly multi-select
    const exists = selectedDays.includes(day);
    const nextDays = exists
      ? selectedDays.filter((d) => d !== day)
      : [...selectedDays, day].sort((a, b) => DAY_ORDER[a] - DAY_ORDER[b]);
    onChange(nextDays);
  };

  const handleDailyPreset = () => {
    onChange(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  };

  const cadenceOptions: { id: CadenceMode; label: string; icon: React.ReactNode }[] = [
    { id: 'weekly', label: 'Weekly', icon: <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
    { id: 'fortnightly', label: 'Fortnightly', icon: <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
    { id: 'adhoc', label: 'Adhoc', icon: <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
  ];

  return (
    <div className={cn('space-y-2.5', isCompact && 'space-y-2', className)}>
      {/* Cadence Segmented Control (shadcn Tabs-style track) */}
      <div
        role="radiogroup"
        aria-label="Service cadence"
        className={cn(
          'inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200/80 max-w-full',
          isCompact ? 'gap-0.5' : 'gap-1'
        )}
      >
        {cadenceOptions.map((opt) => {
          const isActive = cadence === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => handleCadenceChange(opt.id)}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40',
                isCompact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
                isActive
                  ? 'bg-white text-[#095c7b] shadow-xs ring-1 ring-slate-200/80'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/40'
              )}
            >
              {!isCompact && opt.icon}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Day of Week Selector (Weekly or Fortnightly) */}
      {cadence !== 'adhoc' ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600">
              {cadence === 'fortnightly' ? 'Day of week (every 2 weeks)' : 'Service days'}
            </span>
            {cadence === 'weekly' && selectedDays.length < 5 && (
              <button
                type="button"
                onClick={handleDailyPreset}
                className="text-[11px] font-semibold text-[#095c7b] hover:text-[#07475f] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1"
              >
                Select Mon–Fri
              </button>
            )}
          </div>

          <div
            role={cadence === 'fortnightly' ? 'radiogroup' : 'group'}
            aria-label={cadence === 'fortnightly' ? 'Fortnightly service day of week' : 'Weekly service days'}
            className={cn(
              'grid grid-cols-5',
              isCompact ? 'gap-1 w-full max-w-[260px]' : 'gap-1.5 w-full max-w-[340px]'
            )}
          >
            {WEEKDAYS.map((day) => {
              const isSelected = selectedDays.includes(day.short);
              return (
                <button
                  key={day.short}
                  type="button"
                  role={cadence === 'fortnightly' ? 'radio' : undefined}
                  aria-checked={cadence === 'fortnightly' ? isSelected : undefined}
                  aria-pressed={cadence === 'weekly' ? isSelected : undefined}
                  aria-label={day.full}
                  onClick={() => handleDayClick(day.short)}
                  className={cn(
                    'inline-flex items-center justify-center gap-1 rounded-md font-semibold border transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40',
                    isCompact ? 'h-7 px-1 text-[11px]' : 'h-8 px-2 text-xs',
                    isSelected
                      ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-xs hover:bg-[#07475f]'
                      : 'bg-slate-50/80 text-slate-500 border-slate-200 hover:bg-white hover:text-slate-800 hover:border-slate-300'
                  )}
                >
                  {!isCompact && isSelected && (
                    <Check className="w-3 h-3 shrink-0 stroke-[2.5]" aria-hidden="true" />
                  )}
                  <span>{day.short}</span>
                </button>
              );
            })}
          </div>

          <p
            className={cn(
              'text-[11px] leading-snug',
              summary.needsAttention ? 'text-amber-700 font-medium' : 'text-slate-500'
            )}
          >
            {summary.text}
          </p>
        </div>
      ) : (
        <div className="rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 text-[11px] text-slate-600">
          {summary.text}
        </div>
      )}
    </div>
  );
}
