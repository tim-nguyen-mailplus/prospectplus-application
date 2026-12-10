'use client';

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Wrench,
  ChevronDown,
  ChevronUp,
  FileText,
  ExternalLink,
  Calendar,
  UserCheck,
} from 'lucide-react';
import type { ActivityAttachment } from '@/lib/activity-attachments';

export interface ServiceChangeHistoryRecord {
  id: string;
  requestType?: string;
  status?: string;
  requestedDate?: string;
  effectiveDate?: string;
  processedAt?: unknown;
  processedBy?: string;
  capturedBy?: string;
  requestedBy?: string;
  serviceChangeCategories?: string[];
  notes?: string;
  attachments?: ActivityAttachment[];
}

interface ServiceChangeHistoryCardProps {
  records: ServiceChangeHistoryRecord[];
}

function formatDisplayDate(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number') {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
    }
  }
  const str = String(raw).trim();
  if (!str) return '';
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return Number.isNaN(d.getTime())
      ? str
      : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime())
    ? str
    : parsed.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getValidAttachments(raw: unknown): ActivityAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ActivityAttachment =>
      Boolean(item && typeof item === 'object' && typeof (item as any).url === 'string' && (item as any).url.trim())
  );
}

/**
 * Displays completed/processed Change of Service requests and their supporting attachments
 * on the Company / Lead Profile.
 */
export function ServiceChangeHistoryCard({ records }: ServiceChangeHistoryCardProps) {
  const [expanded, setExpanded] = useState(false);

  const completedWithDetails = (Array.isArray(records) ? records : []).filter((r) => {
    if (r.requestType !== 'change_of_service') return false;
    const st = String(r.status || '').trim();
    if (!st || st === 'Pending' || st === 'In Progress') return false;
    return true;
  });

  if (completedWithDetails.length === 0) {
    return null;
  }

  const latest = completedWithDetails[0];
  const latestAtts = getValidAttachments(latest.attachments);
  const effectiveLabel = formatDisplayDate(latest.effectiveDate || latest.processedAt || latest.requestedDate);
  const categoriesLabel = Array.isArray(latest.serviceChangeCategories)
    ? latest.serviceChangeCategories.join(', ')
    : '';

  return (
    <Card className="border-sky-200/80 bg-white shadow-xs overflow-hidden">
      <CardHeader className="py-3 px-4 flex flex-row items-center justify-between gap-2 bg-sky-50/50 border-b border-sky-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded-md bg-sky-100 text-[#095c7b] shrink-0">
            <Wrench className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-sm font-semibold text-slate-900">
                Service Change History
              </CardTitle>
              <Badge
                variant="outline"
                className="bg-sky-100/80 text-[#095c7b] border-sky-200 text-[11px] font-semibold"
              >
                {latest.status || 'Completed'}
                {effectiveLabel ? ` • ${effectiveLabel}` : ''}
              </Badge>
              {completedWithDetails.length > 1 && (
                <Badge variant="outline" className="text-[11px] text-slate-600 border-slate-200">
                  {completedWithDetails.length} requests
                </Badge>
              )}
            </div>
            {categoriesLabel && (
              <p className="text-xs text-slate-600 truncate mt-0.5">{categoriesLabel}</p>
            )}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900 shrink-0"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? (
            <>
              Hide <ChevronUp className="w-3.5 h-3.5 ml-1" />
            </>
          ) : (
            <>
              Details <ChevronDown className="w-3.5 h-3.5 ml-1" />
            </>
          )}
        </Button>
      </CardHeader>

      {(latestAtts.length > 0 || expanded) && (
        <CardContent className="p-4 space-y-3 text-xs">
          {!expanded && latestAtts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500">
                Attachments ({latestAtts.length}):
              </span>
              {latestAtts.map((att, idx) => (
                <a
                  key={`${latest.id}-att-${idx}`}
                  href={att.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-[#095c7b] hover:bg-sky-100/80 font-semibold text-xs transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[220px]">{att.name}</span>
                  <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                </a>
              ))}
            </div>
          )}

          {expanded && (
            <div className="space-y-3">
              {completedWithDetails.map((rec) => {
                const atts = getValidAttachments(rec.attachments);
                const effDate = formatDisplayDate(rec.effectiveDate || rec.requestedDate);
                const cats = Array.isArray(rec.serviceChangeCategories)
                  ? rec.serviceChangeCategories.join(', ')
                  : '';
                const actor = rec.processedBy || rec.capturedBy || '';

                return (
                  <div
                    key={rec.id}
                    className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className="bg-sky-100/80 text-[#095c7b] border-sky-200 text-[10px] font-semibold"
                        >
                          {rec.status || 'Completed'}
                        </Badge>
                        {effDate && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            Effective: {effDate}
                          </span>
                        )}
                        {actor && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <UserCheck className="w-3 h-3 text-slate-400" />
                            {actor}
                          </span>
                        )}
                      </div>
                    </div>
                    {cats && (
                      <p className="text-slate-700 font-medium">Categories: {cats}</p>
                    )}
                    {rec.notes && (
                      <p className="text-slate-600 whitespace-pre-line">{rec.notes}</p>
                    )}
                    {atts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {atts.map((att, idx) => (
                          <a
                            key={`${rec.id}-exp-att-${idx}`}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-sky-200 text-[#095c7b] hover:bg-sky-50 font-semibold text-xs transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[220px]">{att.name}</span>
                            <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
