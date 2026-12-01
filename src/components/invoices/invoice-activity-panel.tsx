'use client';

import React, { useMemo, useState } from 'react';
import {
  Clock,
  CreditCard,
  Edit3,
  FilePlus2,
  History,
  Loader2,
  MessageSquarePlus,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { safeFormatDate } from '@/lib/utils';

export interface InvoiceActivityDiff {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface InvoiceActivityEntry {
  id: string;
  type: string;
  source?: string;
  notes: string;
  author: string;
  authorEmail?: string;
  authorUid?: string;
  date: string;
  isAutomated?: boolean;
  changes?: InvoiceActivityDiff[];
}

interface InvoiceActivityPanelProps {
  companyId: string;
  invoiceId: string;
  requestorUid?: string;
  requestorName?: string;
  requestorEmail?: string;
  activities: InvoiceActivityEntry[];
  onActivityAdded?: (entry: InvoiceActivityEntry) => void;
}

type FilterBucket = 'all' | 'edits' | 'financial' | 'api';

const SOURCE_LABELS: Record<string, { label: string; className: string }> = {
  app_ui: { label: 'App UI', className: 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20' },
  api: { label: 'API', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  bulk_import: { label: 'Bulk Import', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  monthly_completion: {
    label: 'Monthly Close',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  system_cron: { label: 'System Sync', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

function getTypeIcon(type: string) {
  const t = (type || '').toLowerCase();
  if (t.includes('create')) return <FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />;
  if (t.includes('payment')) return <CreditCard className="h-3.5 w-3.5 text-emerald-600" />;
  if (t.includes('credit')) return <ReceiptText className="h-3.5 w-3.5 text-teal-600" />;
  if (t.includes('import')) return <UploadCloud className="h-3.5 w-3.5 text-slate-600" />;
  if (t.includes('sync') || t.includes('completion'))
    return <RefreshCw className="h-3.5 w-3.5 text-amber-600" />;
  if (t.includes('delete')) return <Trash2 className="h-3.5 w-3.5 text-rose-600" />;
  if (t.includes('note')) return <MessageSquarePlus className="h-3.5 w-3.5 text-[#095c7b]" />;
  return <Edit3 className="h-3.5 w-3.5 text-[#095c7b]" />;
}

export function InvoiceActivityPanel({
  companyId,
  invoiceId,
  requestorUid,
  requestorName,
  requestorEmail,
  activities,
  onActivityAdded,
}: InvoiceActivityPanelProps) {
  const [filter, setFilter] = useState<FilterBucket>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [noteText, setNoteText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((act) => {
      const t = (act.type || '').toLowerCase();
      const s = (act.source || '').toLowerCase();

      if (filter === 'edits' && !(t === 'update' || t === 'created' || t === 'note' || t === 'deleted')) {
        return false;
      }
      if (filter === 'financial' && !(t === 'payment' || t === 'credit memo')) {
        return false;
      }
      if (
        filter === 'api' &&
        !(s === 'api' || s === 'bulk_import' || s === 'system_cron' || s === 'monthly_completion')
      ) {
        return false;
      }

      if (q) {
        const hay = [
          act.type,
          act.notes,
          act.author,
          act.authorEmail,
          act.source,
          ...(act.changes || []).flatMap((c) => [c.label, c.oldValue, c.newValue]),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activities, filter, searchQuery]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(companyId)}/invoices/${encodeURIComponent(invoiceId)}/activity`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            notes: trimmed,
            requestorUid,
            requestorName,
            requestorEmail,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save audit note.');
      }

      const newEntry: InvoiceActivityEntry = {
        id: data.activityId || `local-${Date.now()}`,
        type: 'Note',
        source: 'app_ui',
        notes: trimmed,
        author: requestorName || requestorEmail || 'User',
        authorEmail: requestorEmail,
        authorUid: requestorUid,
        date: new Date().toISOString(),
      };
      onActivityAdded?.(newEntry);
      setNoteText('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not add note.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
      {/* Header + Filter Bar */}
      <div className="px-6 py-4 border-b border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <History className="h-4 w-4 text-[#095c7b]" />
          <h2 className="text-sm font-semibold text-slate-900">Activity &amp; Audit Log</h2>
          <Badge
            variant="outline"
            className="text-[11px] font-medium tabular-nums bg-slate-50 text-slate-700"
          >
            {filteredActivities.length} of {activities.length}{' '}
            {activities.length === 1 ? 'event' : 'events'}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search actor, field, or note..."
              className="h-8 pl-8 pr-3 text-xs w-56 bg-slate-50/70 border-slate-200"
            />
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200/80">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'edits', label: 'Edits & Notes' },
                { id: 'financial', label: 'Payments & Credits' },
                { id: 'api', label: 'API / Sync' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#095c7b] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Add Audit Note */}
      <form
        onSubmit={handleAddNote}
        className="px-6 py-4 border-b border-slate-100 bg-slate-50/40 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
      >
        <div className="flex-1 space-y-1">
          <Textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Add an internal finance audit note about this invoice..."
            rows={2}
            className="text-xs resize-none bg-white border-slate-200 focus-visible:ring-[#095c7b]"
          />
          {errorMsg && <p className="text-xs text-rose-600">{errorMsg}</p>}
        </div>
        <Button
          type="submit"
          size="sm"
          disabled={!noteText.trim() || submitting}
          className="h-9 px-4 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5 shrink-0"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Add Audit Note
        </Button>
      </form>

      {/* Full-Width Audit Ledger */}
      {filteredActivities.length === 0 ? (
        <div className="py-14 text-center space-y-1.5">
          <Clock className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="text-xs font-medium text-slate-600">No matching activity recorded yet</p>
          <p className="text-[11px] text-slate-400">
            Changes made via the app or API will appear here automatically with author, field diffs,
            and timestamp.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filteredActivities.map((act) => {
            const sourceMeta = SOURCE_LABELS[act.source || 'app_ui'] || {
              label: act.source || 'System',
              className: 'bg-slate-100 text-slate-700 border-slate-200',
            };
            return (
              <div
                key={act.id}
                className="px-6 py-4 hover:bg-slate-50/60 transition-colors grid grid-cols-1 md:grid-cols-12 gap-3 items-start"
              >
                {/* Timestamp & Actor */}
                <div className="md:col-span-3 space-y-1">
                  <div className="text-xs font-semibold text-slate-900 tabular-nums">
                    {act.date ? safeFormatDate(act.date, 'dd MMM yyyy, HH:mm') : '—'}
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    {act.author || 'System'}
                  </div>
                  {act.authorEmail && (
                    <div className="text-[11px] text-slate-400 truncate">{act.authorEmail}</div>
                  )}
                </div>

                {/* Type & Source */}
                <div className="md:col-span-2 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
                    {getTypeIcon(act.type)}
                    {act.type}
                  </span>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-medium px-1.5 py-0 ${sourceMeta.className}`}
                  >
                    {sourceMeta.label}
                  </Badge>
                </div>

                {/* Summary & Field Diffs */}
                <div className="md:col-span-7 space-y-2">
                  <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {act.notes}
                  </p>

                  {Array.isArray(act.changes) && act.changes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {act.changes.map((ch, idx) => (
                        <div
                          key={`${act.id}-ch-${idx}`}
                          className="text-[11px] bg-slate-50 rounded-md border border-slate-200/80 px-2.5 py-1 inline-flex flex-wrap items-center gap-1.5"
                        >
                          <span className="font-semibold text-slate-700">{ch.label}:</span>
                          <span className="text-slate-500 line-through tabular-nums">
                            {ch.oldValue}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="font-semibold text-[#095c7b] tabular-nums">
                            {ch.newValue}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
