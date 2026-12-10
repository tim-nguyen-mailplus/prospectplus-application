'use client';

import React from 'react';
import { Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ServiceLineSummary } from '@/lib/sales-commission-types';

interface ServiceBreakdownPopoverProps {
  companyName: string;
  services: ServiceLineSummary[];
  mrr: number;
}

const currencyFmt = new Intl.NumberFormat('en-AU', {
  style: 'currency',
  currency: 'AUD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function ServiceBreakdownPopover({
  companyName,
  services,
  mrr,
}: ServiceBreakdownPopoverProps) {
  if (!services || services.length === 0) {
    return <span className="text-xs text-slate-400 italic">No services recorded</span>;
  }

  const visible = services.slice(0, 2);
  const remaining = services.length - visible.length;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map((s, idx) => (
        <Badge
          key={`${s.name}-${idx}`}
          variant="secondary"
          className="bg-slate-100 text-slate-700 border border-slate-200/80 font-medium text-[11px] px-2 py-0.5"
        >
          <span className="truncate max-w-[150px]">{s.name}</span>
          <span className="ml-1 text-slate-500 tabular-nums">
            · {currencyFmt.format(s.rate)} ({s.frequencyLabel})
          </span>
        </Badge>
      ))}

      {remaining > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-full bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/15 px-2 py-0.5 text-[11px] font-semibold transition-colors"
            >
              <Layers className="h-3 w-3" />
              +{remaining} more
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 p-3 bg-white">
            <div className="text-xs font-semibold text-slate-900 mb-2 truncate">
              {companyName} — Signed Services ({services.length})
            </div>
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {services.map((s, idx) => (
                <div key={`${s.name}-full-${idx}`} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500">{s.frequencyLabel}</div>
                  </div>
                  <div className="font-semibold text-slate-900 tabular-nums shrink-0">
                    {currencyFmt.format(s.rate)}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-900">
              <span>Calculated MRR (Ex-GST)</span>
              <span className="tabular-nums text-[#095c7b]">{currencyFmt.format(mrr)}</span>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
