"use client";

import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useExistingServices } from '@/hooks/use-existing-services';
import type { ServiceSelection } from '@/lib/types';
import { Trash2 } from 'lucide-react';

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export function parseFrequencyDays(freq: any): DayOfWeek[] {
  if (Array.isArray(freq)) {
    return freq.filter((d): d is DayOfWeek => DAYS_OF_WEEK.includes(d as any));
  }
  if (typeof freq === 'string') {
    if (freq === 'Adhoc') return [];
    if (freq.includes('5') || freq.toLowerCase() === 'daily') return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    if (freq.includes('3')) return ['Mon', 'Wed', 'Fri'];
    if (freq.includes('2')) return ['Tue', 'Thu'];
    if (freq.includes('1')) return ['Mon'];
    if (freq.includes('4')) return ['Mon', 'Tue', 'Wed', 'Thu'];
    if (freq.includes(',')) {
      const parts = freq.split(',').map((s) => s.trim());
      return parts.filter((d): d is DayOfWeek => DAYS_OF_WEEK.includes(d as any));
    }
    if (DAYS_OF_WEEK.includes(freq as any)) return [freq as DayOfWeek];
  }
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
}

export function calculateServiceMonthlyCost(
  rate: number,
  frequency: any,
  rateType?: 'per_service' | 'monthly'
): number {
  if (!rate || Number.isNaN(rate)) return 0;
  if (rateType === 'monthly') return Math.round(rate * 100) / 100;
  if (frequency === 'Adhoc') return Math.round(rate * 4.33 * 100) / 100;
  const days = parseFrequencyDays(frequency);
  if (days.length === 0) return Math.round(rate * 1 * 100) / 100;
  return Math.round(rate * days.length * 4.33 * 100) / 100;
}

export function calculateServicesTotalMRR(services: ServiceSelection[]): number {
  if (!services || !Array.isArray(services)) return 0;
  const total = services.reduce((sum, srv) => {
    const rate = typeof srv.rate === 'number' ? srv.rate : parseFloat(String(srv.rate || 0)) || 0;
    return sum + calculateServiceMonthlyCost(rate, srv.frequency, srv.rateType);
  }, 0);
  return Math.round(total * 100) / 100;
}

export function normalizeServiceSelections(services: any[]): ServiceSelection[] {
  if (!services || !Array.isArray(services)) return [];
  return services.map((s) => {
    const rateNum =
      typeof s.rate === 'number'
        ? s.rate
        : parseFloat(String(s.rate ?? s.price ?? 0)) || 0;
    const rateType: 'per_service' | 'monthly' =
      s.rateType === 'monthly' ? 'monthly' : 'per_service';
    if (s.frequency === 'Adhoc') {
      return {
        ...s,
        name: String(s.name || s.serviceName || 'Service'),
        frequency: 'Adhoc',
        rate: rateNum,
        rateType,
      };
    }
    const days = parseFrequencyDays(s.frequency);
    return {
      ...s,
      name: String(s.name || s.serviceName || 'Service'),
      frequency: days.length > 0 ? days : 'Adhoc',
      rate: rateNum,
      rateType,
    };
  });
}

export interface ServiceScheduleEditorProps {
  services: ServiceSelection[];
  onChange: (services: ServiceSelection[]) => void;
  title?: string;
  subtitle?: string;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  disabled?: boolean;
  showBillingBasis?: boolean;
}

export function ServiceScheduleEditor({
  services,
  onChange,
  title = 'Agreed Services & Frequency',
  subtitle,
  collapsible = false,
  defaultExpanded = true,
  disabled = false,
  showBillingBasis = true,
}: ServiceScheduleEditorProps) {
  const { services: existingServices } = useExistingServices();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState('');
  const [isAddingCustomService, setIsAddingCustomService] = useState(false);
  const [customServiceName, setCustomServiceName] = useState('');

  const availableServiceAddOptions = useMemo(() => {
    const filtered = existingServices.filter(
      (cs) => !services.some((es) => es.name.toLowerCase() === cs.name.toLowerCase())
    );
    return [
      ...filtered.map((s) => ({
        value: s.name,
        label: s.name,
        sublabel: s.description,
      })),
      {
        value: '__custom__',
        label: '+ Custom Service Name...',
        sublabel: 'Enter a custom name',
      },
    ];
  }, [existingServices, services]);

  const totalMrr = useMemo(() => calculateServicesTotalMRR(services), [services]);

  const handleToggleDay = (idx: number, day: DayOfWeek) => {
    const updated = [...services];
    const target = { ...updated[idx] };
    const currentDays = parseFrequencyDays(target.frequency);
    let nextDays: DayOfWeek[];
    if (target.frequency === 'Adhoc') {
      nextDays = [day];
    } else if (currentDays.includes(day)) {
      nextDays = currentDays.filter((d) => d !== day);
    } else {
      nextDays = [...currentDays, day];
      nextDays.sort((a, b) => DAYS_OF_WEEK.indexOf(a) - DAYS_OF_WEEK.indexOf(b));
    }
    target.frequency = nextDays.length === 0 ? 'Adhoc' : nextDays;
    updated[idx] = target;
    onChange(updated);
  };

  const handleSetAllDays = (idx: number) => {
    const updated = [...services];
    updated[idx] = { ...updated[idx], frequency: [...DAYS_OF_WEEK] };
    onChange(updated);
  };

  const handleSetAdhoc = (idx: number) => {
    const updated = [...services];
    updated[idx] = { ...updated[idx], frequency: 'Adhoc' };
    onChange(updated);
  };

  const handleAddService = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const matched = existingServices.find(
      (s) => s.name.toLowerCase() === trimmed.toLowerCase()
    );
    const freqDays = parseFrequencyDays(matched?.defaultFrequency);
    const frequency: any =
      matched?.defaultFrequency === 'Adhoc'
        ? 'Adhoc'
        : freqDays.length > 0
          ? freqDays
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    onChange([
      ...services,
      {
        name: trimmed,
        frequency,
        rate: matched?.defaultRate ?? 14.5,
        rateType: 'per_service',
      },
    ]);
    setSelectedServiceToAdd('');
    setCustomServiceName('');
    setIsAddingCustomService(false);
  };

  const editorBody = (
    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold text-[#095c7b]">
          Adjust Service Frequency &amp; Rates
        </span>
        {!isAddingCustomService && !disabled && (
          <SearchableSelect
            value={selectedServiceToAdd}
            onValueChange={(val) => {
              if (!val) return;
              if (val === '__custom__') {
                setIsAddingCustomService(true);
              } else {
                handleAddService(val);
              }
            }}
            options={availableServiceAddOptions}
            sortAlphabetically={false}
            placeholder="+ Add Service"
            searchPlaceholder="Search services..."
            emptyMessage="No matching services"
            triggerClassName="h-7 w-[170px] text-xs bg-white border-dashed border-[#095c7b] text-[#095c7b] px-2.5 font-semibold"
            contentClassName="w-72"
          />
        )}
      </div>

      {isAddingCustomService && !disabled && (
        <div className="p-2.5 rounded-lg border border-sky-200 bg-sky-50 flex items-center gap-2">
          <Input
            type="text"
            placeholder="Enter custom service name"
            value={customServiceName}
            onChange={(e) => setCustomServiceName(e.target.value)}
            className="h-7 text-xs bg-white flex-1"
            autoFocus
          />
          <Button
            type="button"
            size="sm"
            onClick={() => handleAddService(customServiceName)}
            className="h-7 text-xs bg-[#095c7b] text-white"
          >
            Add
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setIsAddingCustomService(false)}
            className="h-7 text-xs text-slate-500"
          >
            Cancel
          </Button>
        </div>
      )}

      {services.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          No services configured. Use &ldquo;+ Add Service&rdquo; to add one.
        </p>
      ) : (
        <div className="space-y-2">
          {services.map((srv, idx) => {
            const currentDays = parseFrequencyDays(srv.frequency);
            const isAdhoc = srv.frequency === 'Adhoc';
            const serviceMonthlyCost = calculateServiceMonthlyCost(
              srv.rate || 0,
              srv.frequency,
              srv.rateType
            );
            return (
              <div
                key={`${srv.name}-${idx}`}
                className="p-2.5 rounded-md bg-white border border-slate-200 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                      {srv.name}
                    </span>
                    <span className="text-[11px] font-semibold text-[#095c7b] tabular-nums">
                      Est. ${serviceMonthlyCost.toFixed(2)}/mo
                    </span>
                  </div>
                  {!disabled && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onChange(services.filter((_, i) => i !== idx))}
                      className="h-6 px-1.5 text-rose-600 hover:bg-rose-50 text-[11px]"
                    >
                      <Trash2 className="w-3 h-3 mr-1" aria-hidden="true" /> Remove
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1">
                    {DAYS_OF_WEEK.map((day) => {
                      const isSelected = !isAdhoc && currentDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleToggleDay(idx, day)}
                          className={`h-6 px-2 text-[11px] font-bold rounded transition-all ${
                            isSelected
                              ? 'bg-[#095c7b] text-white shadow-2xs'
                              : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSetAllDays(idx)}
                      className="h-6 px-1.5 text-[10px] rounded border bg-white text-slate-600 hover:bg-slate-100"
                    >
                      All (M-F)
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSetAdhoc(idx)}
                      className={`h-6 px-1.5 text-[10px] rounded border transition-all ${
                        isAdhoc
                          ? 'bg-amber-100 text-amber-900 border-amber-300 font-bold'
                          : 'bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Adhoc
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {showBillingBasis && (
                      <Select
                        value={srv.rateType || 'per_service'}
                        disabled={disabled}
                        onValueChange={(val: 'per_service' | 'monthly') =>
                          onChange(
                            services.map((item, i) =>
                              i === idx ? { ...item, rateType: val } : item
                            )
                          )
                        }
                      >
                        <SelectTrigger className="h-7 w-[112px] text-[11px] bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="per_service" className="text-xs">
                            Per Service
                          </SelectItem>
                          <SelectItem value="monthly" className="text-xs">
                            Flat Monthly
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Label className="text-[11px] text-slate-600">Rate ($):</Label>
                      <Input
                        type="number"
                        step="0.01"
                        disabled={disabled}
                        value={srv.rate ?? 0}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          onChange(
                            services.map((item, i) =>
                              i === idx ? { ...item, rate: val } : item
                            )
                          );
                        }}
                        className="h-7 w-20 text-xs text-right bg-white tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (!collapsible) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-800 block">{title}</span>
            <span className="text-[11px] text-slate-500">
              {subtitle ||
                `${services.length} service(s) configured • Total Est. $${totalMrr.toFixed(2)}/mo`}
            </span>
          </div>
        </div>
        {editorBody}
      </div>
    );
  }

  return (
    <div className="pt-2 border-t border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-bold text-slate-800 block">{title}</span>
          <span className="text-[11px] text-slate-500">
            {subtitle ||
              `${services.length} service(s) configured • Total Est. $${totalMrr.toFixed(2)}/mo`}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => setExpanded((prev) => !prev)}
          className="h-7 text-xs border-slate-300 font-semibold shrink-0"
        >
          {expanded ? 'Hide Service Editor' : 'Update Service Frequency'}
        </Button>
      </div>
      {expanded && editorBody}
    </div>
  );
}
