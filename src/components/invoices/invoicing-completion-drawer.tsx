'use client';

import React from 'react';
import Link from 'next/link';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  CheckCircle2,
  Clock,
  Lock,
  ExternalLink,
  UserCheck,
  Ban,
  AlertTriangle,
  CalendarOff,
  PhoneCall,
  RotateCcw,
} from 'lucide-react';
import type {
  CancellationCsStage,
  FranchiseeCompletionRow,
  ReconciliationCustomerItem,
} from '@/lib/invoicing-completion-utils';

interface InvoicingCompletionDrawerProps {
  row: FranchiseeCompletionRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canUndo?: boolean;
  onRequestUndo?: (row: FranchiseeCompletionRow) => void;
}

function formatAud(amount: number): string {
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function ReconciliationGroup({
  title,
  icon,
  badgeClass,
  items,
  emptyLabel,
}: {
  title: string;
  icon: React.ReactNode;
  badgeClass: string;
  items: ReconciliationCustomerItem[];
  emptyLabel?: string;
}) {
  if (items.length === 0) {
    if (!emptyLabel) return null;
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-500">
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          {icon}
          <span>{title}</span>
        </div>
        <Badge variant="outline" className={badgeClass}>
          {items.length}
        </Badge>
      </div>
      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {items.map((item, idx) => (
          <div
            key={`${item.companyId}-${idx}`}
            className="flex items-start justify-between gap-3 p-3 text-xs"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                {item.companyId && !item.isMissingCustomer ? (
                  <Link
                    href={`/companies/${encodeURIComponent(item.companyId)}`}
                    className="font-semibold text-[#095c7b] hover:underline truncate"
                  >
                    {item.companyName}
                  </Link>
                ) : (
                  <span className="font-semibold text-slate-900 truncate">
                    {item.companyName}
                  </span>
                )}
                {item.entityId && (
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    #{item.entityId}
                  </span>
                )}
              </div>
              {(item.issueReason || item.cancellationReason || item.notes) && (
                <p className="text-slate-600 leading-relaxed">
                  {item.issueReason || item.cancellationReason || item.notes}
                </p>
              )}
              {item.salesRepAssigned && (
                <p className="text-[11px] text-slate-500">
                  Sales Rep: {item.salesRepAssigned}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function getStageBadgeStyles(stage?: CancellationCsStage | null): string {
  switch (stage) {
    case 'saved':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'cancelled':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'scheduled':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'in_progress':
      return 'bg-sky-50 text-[#095c7b] border-sky-200';
    case 'pending':
    default:
      return 'bg-amber-50 text-amber-800 border-amber-200';
  }
}

function CancellationPipelineGroup({
  items,
}: {
  items: ReconciliationCustomerItem[];
}) {
  if (items.length === 0) return null;

  const steps = [
    { step: 1, label: 'Requested' },
    { step: 2, label: 'CS Review' },
    { step: 3, label: 'Finalized' },
  ] as const;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Ban className="h-3.5 w-3.5 text-rose-600" />
          <span>Cancellation Requests — Customer Success Progress</span>
          <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 tabular-nums">
            {items.length}
          </Badge>
        </div>
        <Link
          href="/customer-success/cancellations"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#095c7b] hover:underline"
        >
          Open CS Queue
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      <div className="space-y-2.5">
        {items.map((item, idx) => {
          const currentStep = item.csStageStep ?? 1;
          const stage = item.csStage ?? 'pending';
          const stageLabel = item.csStageLabel || 'Awaiting CS Review';
          const isSaved = stage === 'saved';
          const isCancelled = stage === 'cancelled';

          return (
            <div
              key={`${item.companyId}-${idx}`}
              className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    {item.companyId && !item.isMissingCustomer ? (
                      <Link
                        href={`/companies/${encodeURIComponent(item.companyId)}`}
                        className="font-semibold text-[#095c7b] hover:underline truncate"
                      >
                        {item.companyName}
                      </Link>
                    ) : (
                      <span className="font-semibold text-slate-900 truncate">
                        {item.companyName}
                      </span>
                    )}
                    {item.entityId && (
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        #{item.entityId}
                      </span>
                    )}
                  </div>
                  {(item.cancellationReason || item.issueReason || item.notes) && (
                    <p className="text-slate-600 leading-relaxed">
                      {item.cancellationReason || item.issueReason || item.notes}
                    </p>
                  )}
                </div>

                <Badge
                  variant="outline"
                  role="status"
                  className={`shrink-0 text-[11px] font-medium ${getStageBadgeStyles(stage)}`}
                >
                  {stageLabel}
                </Badge>
              </div>

              {/* 3-Step CS Processing Stepper */}
              <div
                className="rounded-lg bg-slate-50/80 border border-slate-100 px-3 py-2.5"
                aria-label={`Cancellation stage: Step ${currentStep} of 3 — ${stageLabel}`}
              >
                <div className="flex items-center justify-between gap-2">
                  {steps.map((s, sIdx) => {
                    const isDone = currentStep > s.step || (currentStep === 3 && s.step === 3);
                    const isCurrent = currentStep === s.step && currentStep < 3;

                    const dotClass = isDone
                      ? isSaved
                        ? 'bg-emerald-600 text-white'
                        : isCancelled
                          ? 'bg-rose-600 text-white'
                          : 'bg-[#095c7b] text-white'
                      : isCurrent
                        ? 'bg-[#095c7b] text-white ring-2 ring-[#095c7b]/20'
                        : 'bg-slate-200 text-slate-500';

                    const stepText =
                      s.step === 3 && currentStep === 3
                        ? isSaved
                          ? 'Saved'
                          : 'Cancelled'
                        : s.label;

                    return (
                      <React.Fragment key={s.step}>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums ${dotClass}`}
                          >
                            {isDone ? '✓' : s.step}
                          </span>
                          <span
                            className={`text-[11px] truncate ${isDone || isCurrent
                                ? 'font-semibold text-slate-800'
                                : 'font-normal text-slate-400'
                              }`}
                          >
                            {stepText}
                          </span>
                        </div>
                        {sIdx < steps.length - 1 && (
                          <div
                            className={`h-0.5 flex-1 rounded-full ${currentStep > s.step ? 'bg-[#095c7b]' : 'bg-slate-200'
                              }`}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {/* CS Processing Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {item.cancellationDate && (
                    <span className="tabular-nums">
                      Effective: <strong className="font-medium text-slate-700">{item.cancellationDate}</strong>
                    </span>
                  )}
                  {item.csProcessedBy ? (
                    <span>
                      CS Owner: <strong className="font-medium text-slate-700">{item.csProcessedBy}</strong>
                    </span>
                  ) : (
                    <span>Awaiting Customer Success pickup</span>
                  )}
                </div>
                {item.csProcessedAt && (
                  <span className="tabular-nums text-slate-400">
                    Updated {formatDateTime(item.csProcessedAt)}
                  </span>
                )}
              </div>

              {item.csSaveStrategy && (
                <div className="rounded-md bg-emerald-50/70 border border-emerald-200/80 px-2.5 py-1.5 text-[11px] text-emerald-800">
                  <span className="font-semibold">Save Strategy:</span> {item.csSaveStrategy}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function InvoicingCompletionDrawer({
  row,
  open,
  onOpenChange,
  canUndo = false,
  onRequestUndo,
}: InvoicingCompletionDrawerProps) {
  if (!row) return null;

  const customerInvoicingHref = `/admin/customer-invoicing?month=${encodeURIComponent(
    row.billingMonth
  )}&franchisee=${encodeURIComponent(row.franchiseeName)}`;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[600px] flex flex-col p-0 bg-white"
      >
        <SheetHeader className="px-6 pt-6 pb-4 border-b border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <SheetTitle className="text-xl font-semibold text-[#1A3D33]">
              {row.franchiseeName}
            </SheetTitle>
            {row.franchiseeId && (
              <Badge variant="outline" className="text-xs tabular-nums text-slate-600">
                ID: {row.franchiseeId}
              </Badge>
            )}
            {row.state && (
              <Badge variant="outline" className="text-xs text-slate-600">
                {row.state}
              </Badge>
            )}
          </div>
          <SheetDescription className="flex flex-wrap items-center gap-2 text-xs">
            {row.isCompleted ? (
              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Completed ({row.billingMonthLabel})
              </Badge>
            ) : (
              <Badge className="bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-50 gap-1">
                <Clock className="h-3.5 w-3.5" />
                Pending ({row.billingMonthLabel})
              </Badge>
            )}
            {row.isLocked && (
              <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 gap-1">
                <Lock className="h-3 w-3" />
                Locked
              </Badge>
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Metrics Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Customers Invoiced</div>
              <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
                {row.invoicedCustomersCount}
                <span className="text-xs font-normal text-slate-500">
                  {' '}
                  / {row.totalSignedCustomers}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Total Invoiced</div>
              <div className="mt-1 text-lg font-semibold text-[#095c7b] tabular-nums">
                {formatAud(row.totalInvoicedAmount)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Reconciled</div>
              <div className="mt-1 text-lg font-semibold text-slate-900 tabular-nums">
                {row.totalReconciledCount}
              </div>
            </div>
          </div>

          {/* Submission Metadata */}
          {row.isCompleted ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <UserCheck className="h-4 w-4 text-emerald-600" />
                <span>Completion Audit Trail</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600">
                <div>
                  <span className="text-slate-400">Submitted By:</span>{' '}
                  <span className="font-medium text-slate-800">
                    {row.submittedByName || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Completed At:</span>{' '}
                  <span className="font-medium text-slate-800 tabular-nums">
                    {formatDateTime(row.completedAt)}
                  </span>
                </div>
                {row.submittedByEmail && (
                  <div className="sm:col-span-2">
                    <span className="text-slate-400">Email:</span>{' '}
                    <span className="font-medium text-slate-800">{row.submittedByEmail}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-amber-800 space-y-1">
              <div className="font-semibold">Not Yet Completed</div>
              <p>
                This franchisee has not submitted their monthly invoicing completion for{' '}
                {row.billingMonthLabel}.
                {row.reminderCount > 0 &&
                  ` (${row.reminderCount} reminder${row.reminderCount === 1 ? '' : 's'} sent, last on ${formatDateTime(
                    row.lastRemindedAt
                  )})`}
              </p>
            </div>
          )}

          {/* Reconciliation Breakdown */}
          {row.isCompleted && (
            <div className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Uninvoiced Customer Reconciliations
              </h3>
              {row.totalReconciledCount === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs text-emerald-800">
                  All signed customers were invoiced directly with zero uninvoiced exceptions.
                </div>
              ) : (
                <div className="space-y-4">
                  <ReconciliationGroup
                    title="Accounts Assistance Requested"
                    icon={<AlertTriangle className="h-3.5 w-3.5 text-amber-600" />}
                    badgeClass="bg-amber-50 text-amber-700 border-amber-200"
                    items={row.accountsAssistanceCustomers}
                  />
                  <ReconciliationGroup
                    title="Sales Follow-Up (Service Not Started)"
                    icon={<PhoneCall className="h-3.5 w-3.5 text-sky-600" />}
                    badgeClass="bg-sky-50 text-sky-700 border-sky-200"
                    items={row.salesFollowupCustomers}
                  />
                  <ReconciliationGroup
                    title="No Services This Month"
                    icon={<CalendarOff className="h-3.5 w-3.5 text-slate-500" />}
                    badgeClass="bg-slate-100 text-slate-700 border-slate-200"
                    items={row.noServicesCustomers}
                  />
                  <CancellationPipelineGroup items={row.cancelledCustomers} />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <div className="flex items-center gap-2">
            {canUndo && row.isCompleted && onRequestUndo && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onRequestUndo(row)}
                className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Undo Completion
              </Button>
            )}
            <Button
              asChild
              size="sm"
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              <Link href={customerInvoicingHref}>
                Open Customer Invoicing
                <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
