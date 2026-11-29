"use client";

import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ShieldCheck, ChevronDown, ChevronUp, FileText, ExternalLink, Calendar, UserCheck } from 'lucide-react';
import { extractCancellationAttachments } from '@/lib/scheduled-cancellation-helper';

interface RetentionHistoryCardProps {
  savedRecords: any[];
}

function formatDisplayDate(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'object' && raw !== null && typeof (raw as any).toDate === 'function') {
    const d = (raw as any).toDate();
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const str = String(raw).trim();
  if (!str) return '';
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return isNaN(d.getTime()) ? str : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? str : parsed.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function RetentionHistoryCard({ savedRecords }: RetentionHistoryCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (!Array.isArray(savedRecords) || savedRecords.length === 0) {
    return null;
  }

  const latest = savedRecords[0];
  const savedDateLabel = formatDisplayDate(latest.savedDate || latest.processedAt);
  const originalStopLabel = formatDisplayDate(latest.trueServiceCancellationDate || latest.cancellationDate);
  const originalReason = [latest.cancellationTheme, latest.cancellationWhy || latest.cancellationCategory, latest.cancellationReason]
    .filter(Boolean)
    .join(' • ');
  const attachments = extractCancellationAttachments(latest);

  return (
    <Card className="border-emerald-200/80 bg-emerald-50/30 dark:bg-emerald-950/10 shadow-xs overflow-hidden">
      <CardHeader className="py-3 px-4 flex flex-row items-center justify-between gap-2 bg-white/70 dark:bg-slate-900/50 border-b border-emerald-100 dark:border-emerald-900/30">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Retention &amp; Save History
              </CardTitle>
              <Badge variant="outline" className="bg-emerald-100/80 text-emerald-800 border-emerald-200 text-[11px] font-semibold">
                Saved{savedDateLabel ? ` • ${savedDateLabel}` : ''}
              </Badge>
              {savedRecords.length > 1 && (
                <Badge variant="outline" className="text-[11px] text-slate-600 border-slate-200">
                  {savedRecords.length} saves recorded
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 truncate">
              {latest.saveStrategy ? `Strategy: ${latest.saveStrategy}` : 'Customer retained from prior cancellation request'}
              {latest.processedBy ? ` • Saved by ${latest.processedBy}` : ''}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setExpanded((prev) => !prev)}
          className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900 shrink-0"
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

      {expanded && (
        <CardContent className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-300">
          {savedRecords.map((rec, idx) => {
            const recSavedDate = formatDisplayDate(rec.savedDate || rec.processedAt);
            const recStopDate = formatDisplayDate(rec.trueServiceCancellationDate || rec.cancellationDate);
            const recReason = [rec.cancellationTheme, rec.cancellationWhy || rec.cancellationCategory, rec.cancellationReason]
              .filter(Boolean)
              .join(' • ');
            const recAtts = idx === 0 ? attachments : extractCancellationAttachments(rec);

            return (
              <div
                key={rec.id || idx}
                className={idx > 0 ? 'pt-3 border-t border-emerald-100 dark:border-emerald-900/30 space-y-2' : 'space-y-2'}
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  {recSavedDate && (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-800 dark:text-emerald-300">
                      <Calendar className="w-3.5 h-3.5" />
                      Saved on {recSavedDate}
                    </span>
                  )}
                  {rec.processedBy && (
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <UserCheck className="w-3.5 h-3.5" />
                      By {rec.processedBy}
                    </span>
                  )}
                  {rec.saveStrategy && (
                    <span className="text-slate-700 dark:text-slate-300">
                      Strategy: <strong>{rec.saveStrategy}</strong>
                    </span>
                  )}
                </div>

                {(recReason || recStopDate) && (
                  <div className="rounded-md bg-white/80 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Prior Cancellation Request: </span>
                    {recStopDate && <span>Scheduled for {recStopDate}</span>}
                    {recStopDate && recReason && <span> — </span>}
                    {recReason && <span>{recReason}</span>}
                  </div>
                )}

                {rec.notes && (
                  <p className="whitespace-pre-line text-slate-600 dark:text-slate-400 leading-relaxed">
                    {rec.notes}
                  </p>
                )}

                {recAtts.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {recAtts.map((att, attIdx) => (
                      <a
                        key={`${att.url}-${attIdx}`}
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate max-w-[200px]">{att.name}</span>
                        <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      )}
    </Card>
  );
}
