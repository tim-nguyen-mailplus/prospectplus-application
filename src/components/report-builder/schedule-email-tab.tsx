'use client';

import React from 'react';
import { CalendarClock } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type {
  AudienceUserOption,
  ReportSchedule,
  ScheduleFrequency,
} from '@/lib/report-builder-types';

const DAY_OF_WEEK_OPTIONS = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
  { value: '0', label: 'Sunday' },
];

interface ScheduleEmailTabProps {
  schedule: ReportSchedule;
  onChange: (next: ReportSchedule) => void;
  userOptions: AudienceUserOption[];
  disabled?: boolean;
}

export function ScheduleEmailTab({
  schedule,
  onChange,
  userOptions,
  disabled = false,
}: ScheduleEmailTabProps) {
  const eligibleUsers = userOptions.filter((u) => u.hasCollectionAccess && u.email);

  const handleRecipientUsersChange = (uids: string[]) => {
    const emails = uids
      .map((uid) => eligibleUsers.find((u) => u.uid === uid)?.email)
      .filter((e): e is string => Boolean(e));
    onChange({
      ...schedule,
      recipientUserIds: uids,
      recipientEmails: emails,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
        <div className="flex items-center gap-2.5">
          <CalendarClock className="h-4 w-4 text-[#095c7b]" />
          <div>
            <Label htmlFor="sched-enabled" className="text-sm font-semibold text-slate-900 cursor-pointer">
              Scheduled Email Delivery
            </Label>
            <p className="text-xs text-slate-500">
              Automatically run this report and email results to eligible recipients (AEST).
            </p>
          </div>
        </div>
        <Switch
          id="sched-enabled"
          disabled={disabled}
          checked={schedule.enabled}
          onCheckedChange={(enabled) => onChange({ ...schedule, enabled })}
        />
      </div>

      {schedule.enabled && (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="space-y-1">
              <Label htmlFor="sched-freq" className="text-xs font-semibold text-slate-700">
                Frequency
              </Label>
              <SearchableSelect
                id="sched-freq"
                value={schedule.frequency}
                disabled={disabled}
                options={[
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'monthly', label: 'Monthly' },
                ]}
                onValueChange={(v) =>
                  onChange({ ...schedule, frequency: v as ScheduleFrequency })
                }
              />
            </div>

            {schedule.frequency === 'weekly' && (
              <div className="space-y-1">
                <Label htmlFor="sched-dow" className="text-xs font-semibold text-slate-700">
                  Day of Week
                </Label>
                <SearchableSelect
                  id="sched-dow"
                  value={String(schedule.dayOfWeek ?? 1)}
                  disabled={disabled}
                  options={DAY_OF_WEEK_OPTIONS}
                  onValueChange={(v) => onChange({ ...schedule, dayOfWeek: Number(v) })}
                />
              </div>
            )}

            {schedule.frequency === 'monthly' && (
              <div className="space-y-1">
                <Label htmlFor="sched-dom" className="text-xs font-semibold text-slate-700">
                  Day of Month (1–28)
                </Label>
                <Input
                  id="sched-dom"
                  type="number"
                  min={1}
                  max={28}
                  disabled={disabled}
                  value={schedule.dayOfMonth ?? 1}
                  onChange={(e) =>
                    onChange({
                      ...schedule,
                      dayOfMonth: Math.min(28, Math.max(1, Number(e.target.value) || 1)),
                    })
                  }
                  className="h-9 text-sm focus-visible:ring-[#095c7b]"
                />
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="sched-time" className="text-xs font-semibold text-slate-700">
                Time (AEST)
              </Label>
              <Input
                id="sched-time"
                type="time"
                disabled={disabled}
                value={schedule.timeAest || '08:00'}
                onChange={(e) => onChange({ ...schedule, timeAest: e.target.value })}
                className="h-9 text-sm focus-visible:ring-[#095c7b]"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="sched-fmt" className="text-xs font-semibold text-slate-700">
                Email Format
              </Label>
              <SearchableSelect
                id="sched-fmt"
                value={schedule.format || 'html_and_csv'}
                disabled={disabled}
                options={[
                  { value: 'html_and_csv', label: 'HTML Summary + CSV Attachment' },
                  { value: 'csv_only', label: 'CSV Attachment Only' },
                ]}
                onValueChange={(v) =>
                  onChange({ ...schedule, format: v as 'html_and_csv' | 'csv_only' })
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">
              Eligible Recipients ({eligibleUsers.length} available)
            </Label>
            <MultiSelectCombobox
              options={eligibleUsers.map((u) => ({
                value: u.uid,
                label: u.displayName,
                sublabel: u.email,
              }))}
              selected={schedule.recipientUserIds || []}
              onSelectedChange={handleRecipientUsersChange}
              placeholder="Select eligible recipients..."
              searchPlaceholder="Search users..."
              sortAlphabetically
              showBulkActions
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="sched-subj" className="text-xs font-semibold text-slate-700">
                Email Subject
              </Label>
              <Input
                id="sched-subj"
                disabled={disabled}
                value={schedule.subject || ''}
                placeholder="e.g. Weekly Active Accounts by Franchisee"
                onChange={(e) => onChange({ ...schedule, subject: e.target.value })}
                className="h-9 text-sm focus-visible:ring-[#095c7b]"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sched-note" className="text-xs font-semibold text-slate-700">
                Intro Note
              </Label>
              <Textarea
                id="sched-note"
                rows={2}
                disabled={disabled}
                value={schedule.introNote || ''}
                placeholder="Optional note included above the summary table..."
                onChange={(e) => onChange({ ...schedule, introNote: e.target.value })}
                className="text-sm focus-visible:ring-[#095c7b]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
