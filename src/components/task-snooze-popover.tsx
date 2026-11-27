'use client';

import React, { useState } from 'react';
import { addDays, addHours, format, setHours, setMinutes, setSeconds } from 'date-fns';
import { AlarmClock, BellOff, Calendar as CalendarIcon, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { Task } from '@/lib/types';

export function isTaskSnoozed(task: Pick<Task, 'isCompleted' | 'snoozedUntil'>): boolean {
  if (task.isCompleted || !task.snoozedUntil) return false;
  const snoozeTime = new Date(task.snoozedUntil).getTime();
  return !isNaN(snoozeTime) && snoozeTime > Date.now();
}

interface TaskSnoozePopoverProps {
  task: Pick<Task, 'id' | 'title' | 'isCompleted' | 'snoozedUntil'>;
  onSnooze: (snoozedUntilIso: string) => Promise<void> | void;
  onClearSnooze?: () => Promise<void> | void;
  size?: 'icon' | 'sm';
  align?: 'start' | 'center' | 'end';
  className?: string;
}

export function TaskSnoozePopover({
  task,
  onSnooze,
  onClearSnooze,
  size = 'icon',
  align = 'end',
  className,
}: TaskSnoozePopoverProps) {
  const [open, setOpen] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [customDate, setCustomDate] = useState<Date | undefined>(() => addDays(new Date(), 1));
  const [customTime, setCustomTime] = useState('09:00');
  const [busy, setBusy] = useState(false);

  if (task.isCompleted) return null;

  const snoozed = isTaskSnoozed(task);

  const applyPreset = async (targetDate: Date) => {
    setBusy(true);
    try {
      await onSnooze(targetDate.toISOString());
      setOpen(false);
      setShowCustom(false);
    } finally {
      setBusy(false);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customDate) return;
    const [hStr, mStr] = customTime.split(':');
    const h = parseInt(hStr || '9', 10);
    const m = parseInt(mStr || '0', 10);
    const target = setSeconds(setMinutes(setHours(customDate, h), m), 0);
    if (target.getTime() <= Date.now()) return;
    await applyPreset(target);
  };

  const handleClear = async () => {
    if (!onClearSnooze) return;
    setBusy(true);
    try {
      await onClearSnooze();
      setOpen(false);
      setShowCustom(false);
    } finally {
      setBusy(false);
    }
  };

  const now = new Date();
  const morningAtNine = (daysOffset: number) =>
    setSeconds(setMinutes(setHours(addDays(now, daysOffset), 9), 0), 0);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setShowCustom(false);
      }}
    >
      <PopoverTrigger asChild>
        {size === 'sm' ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            className={cn(
              'h-7 px-2 text-xs gap-1',
              snoozed && 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100',
              className
            )}
            title={
              snoozed && task.snoozedUntil
                ? `Snoozed until ${format(new Date(task.snoozedUntil), 'PP p')}`
                : 'Snooze task / reminder'
            }
          >
            {snoozed ? <BellOff className="h-3.5 w-3.5" /> : <AlarmClock className="h-3.5 w-3.5" />}
            <span>{snoozed ? 'Snoozed' : 'Snooze'}</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy}
            className={cn(
              'h-8 w-8 text-muted-foreground hover:text-amber-700',
              snoozed && 'text-amber-700 bg-amber-50 hover:bg-amber-100',
              className
            )}
            title={
              snoozed && task.snoozedUntil
                ? `Snoozed until ${format(new Date(task.snoozedUntil), 'PP p')}`
                : 'Snooze task / reminder'
            }
          >
            {snoozed ? <BellOff className="h-4 w-4" /> : <AlarmClock className="h-4 w-4" />}
            <span className="sr-only">Snooze task</span>
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align={align}>
        <div className="flex items-center justify-between px-2 py-1.5 border-b border-slate-100 mb-1">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <AlarmClock className="h-3.5 w-3.5 text-amber-600" />
            Snooze Reminder
          </span>
          {snoozed && onClearSnooze && (
            <button
              type="button"
              disabled={busy}
              onClick={handleClear}
              className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-0.5 cursor-pointer"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        {snoozed && task.snoozedUntil && (
          <div className="mx-1 mb-1.5 px-2 py-1 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
            Snoozed until <strong>{format(new Date(task.snoozedUntil), 'PP p')}</strong>
          </div>
        )}

        {!showCustom ? (
          <div className="space-y-0.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset(addHours(now, 1))}
              className="w-full text-left text-xs font-medium text-slate-700 hover:bg-slate-100 rounded px-2.5 py-1.5 flex items-center justify-between cursor-pointer"
            >
              <span>In 1 hour</span>
              <span className="text-[11px] text-slate-400">{format(addHours(now, 1), 'p')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset(addHours(now, 3))}
              className="w-full text-left text-xs font-medium text-slate-700 hover:bg-slate-100 rounded px-2.5 py-1.5 flex items-center justify-between cursor-pointer"
            >
              <span>In 3 hours</span>
              <span className="text-[11px] text-slate-400">{format(addHours(now, 3), 'p')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset(morningAtNine(1))}
              className="w-full text-left text-xs font-medium text-slate-700 hover:bg-slate-100 rounded px-2.5 py-1.5 flex items-center justify-between cursor-pointer"
            >
              <span>Tomorrow</span>
              <span className="text-[11px] text-slate-400">{format(morningAtNine(1), 'EEE p')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset(morningAtNine(3))}
              className="w-full text-left text-xs font-medium text-slate-700 hover:bg-slate-100 rounded px-2.5 py-1.5 flex items-center justify-between cursor-pointer"
            >
              <span>In 3 days</span>
              <span className="text-[11px] text-slate-400">{format(morningAtNine(3), 'MMM d, p')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPreset(morningAtNine(7))}
              className="w-full text-left text-xs font-medium text-slate-700 hover:bg-slate-100 rounded px-2.5 py-1.5 flex items-center justify-between cursor-pointer"
            >
              <span>Next week</span>
              <span className="text-[11px] text-slate-400">{format(morningAtNine(7), 'MMM d, p')}</span>
            </button>
            <div className="pt-1 mt-1 border-t border-slate-100">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowCustom(true)}
                className="w-full text-left text-xs font-semibold text-[#095c7b] hover:bg-sky-50 rounded px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer"
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                <span>Pick date &amp; time...</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCustomSubmit} className="space-y-2 p-1">
            <Calendar
              mode="single"
              selected={customDate}
              onSelect={setCustomDate}
              disabled={(d) => d < setHours(setMinutes(setSeconds(new Date(), 0), 0), 0)}
              initialFocus
            />
            <div className="flex items-center gap-2">
              <Input
                type="time"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                className="h-8 text-xs flex-1"
                required
              />
              <Button type="submit" size="sm" disabled={busy || !customDate} className="h-8 text-xs bg-[#095c7b] hover:bg-[#074760]">
                Snooze
              </Button>
            </div>
            <button
              type="button"
              onClick={() => setShowCustom(false)}
              className="w-full text-center text-[11px] text-slate-500 hover:text-slate-700 py-0.5 cursor-pointer"
            >
              Back to presets
            </button>
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}
