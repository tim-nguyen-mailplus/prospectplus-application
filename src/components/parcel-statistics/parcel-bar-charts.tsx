'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export interface HorizontalBarItem {
  label: string;
  pct: number;
  count?: number;
  secondary?: string;
}

export function formatSharePct(pct: number): string {
  if (pct <= 0) return '–';
  if (pct < 10) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

export function HorizontalShareBars({
  items,
  compactLabel = false,
}: {
  items: HorizontalBarItem[];
  compactLabel?: boolean;
}) {
  if (items.length === 0) {
    return (
      <p className="text-xs text-slate-500 py-2">No destination data recorded for this period.</p>
    );
  }

  const maxPct = Math.max(1, ...items.map((i) => i.pct));

  return (
    <div className="space-y-2">
      {items.map((item) => {
        const barWidth = Math.max(0, Math.min(100, (item.pct / maxPct) * 100));
        return (
          <div
            key={item.label}
            className={cn(
              'grid items-center gap-2.5 text-sm',
              compactLabel ? 'grid-cols-[44px_1fr_48px]' : 'grid-cols-[42%_1fr_48px]'
            )}
          >
            <span className="truncate text-slate-700 font-medium" title={item.label}>
              {item.label}
            </span>
            <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#095c7b] transition-all duration-300"
                style={{ width: `${barWidth}%` }}
              />
            </div>
            <span className="text-right font-semibold text-slate-900 tabular-nums">
              {formatSharePct(item.pct)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export interface VerticalBarColumn {
  label: string;
  pct: number;
  count: number;
  isPeak: boolean;
}

export function VerticalPeakChart({ columns }: { columns: VerticalBarColumn[] }) {
  const maxPct = Math.max(1, ...columns.map((c) => c.pct));

  return (
    <div className="flex items-end gap-2">
      {columns.map((col) => {
        const heightPct = col.pct > 0 ? Math.max(4, (col.pct / maxPct) * 100) : 0;
        return (
          <div
            key={col.label}
            className="flex-1 flex flex-col items-center gap-1.5 min-w-0"
            title={`${col.label}: ${col.count.toLocaleString()} parcels (${formatSharePct(col.pct)})`}
          >
            <span
              className={cn(
                'text-xs tabular-nums',
                col.isPeak ? 'font-bold text-amber-600' : 'font-medium text-slate-700'
              )}
            >
              {formatSharePct(col.pct)}
            </span>
            <div className="w-full h-28 rounded-md bg-slate-100 flex items-end overflow-hidden">
              <div
                className={cn(
                  'w-full rounded-t-md transition-all duration-300',
                  col.isPeak ? 'bg-amber-500' : 'bg-[#095c7b]'
                )}
                style={{ height: `${heightPct}%` }}
              />
            </div>
            <span
              className={cn(
                'text-xs truncate',
                col.isPeak ? 'font-bold text-amber-700' : 'text-slate-500'
              )}
            >
              {col.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
