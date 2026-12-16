'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { WeeklyEnquiryReportMetrics } from '@/lib/accounts-enquiry-types';
import {
  formatOwnerWithUserName,
  getEnquiryNoActionStatus,
  getEnquiryTypeLabel,
  getStatusMetadata,
} from '@/lib/accounts-enquiry-helper';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
  Mail,
  Phone,
} from 'lucide-react';

export type ReportScope = 'all' | 'fuel_surcharge' | 'other';
export type ReportSortField =
  | 'companyName'
  | 'enquiryType'
  | 'status'
  | 'currentHandler'
  | 'closedBy'
  | 'emailsSentCount'
  | 'callsMadeCount'
  | 'franchiseeChaseCount'
  | 'monthlySpend'
  | 'createdAt';

type ReportRow = WeeklyEnquiryReportMetrics['enquiryRows'][number];

interface ExcelMasterReportTableProps {
  rows: ReportRow[];
  scope: ReportScope;
  typeLabelMap: Record<string, string>;
  sortField: ReportSortField;
  sortDir: 'asc' | 'desc';
  onSort: (field: ReportSortField) => void;
}

function fmtDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-AU', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function fmtCurrency(val?: number, showDashIfZero = false): string {
  const num = Number(val || 0);
  if (showDashIfZero && num === 0) return '—';
  return `$${num.toLocaleString('en-AU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function getStatusPill(row: ReportRow): { label: string; cls: string } {
  if (row.dateInvoicePaid && row.status !== 'cancelled') {
    return {
      label: 'Closed — Invoice Paid',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  switch (row.status) {
    case 'resolved_full_rate':
      return {
        label: 'Closed — Full Rate',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'offer_applied':
      return {
        label: 'Closed — Rate Reduced',
        cls: 'bg-teal-50 text-teal-800 border-teal-200',
      };
    case 'saved':
    case 'saved_service_change':
    case 'service_change_completed':
      return {
        label: 'Closed — Saved',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'closed_credit_issued':
      return {
        label: 'Closed — Credit Issued',
        cls: 'bg-teal-50 text-teal-800 border-teal-200',
      };
    case 'closed_no_change':
      return {
        label: 'Closed — No Change',
        cls: 'bg-slate-100 text-slate-700 border-slate-300',
      };
    case 'cancelled':
      return {
        label: 'Closed — Cancelled',
        cls: 'bg-rose-50 text-rose-800 border-rose-200',
      };
    case 'sarah_cancellation_risk':
      return {
        label: row.isHighValue500Plus
          ? 'Escalate to Sarah ($500+)'
          : 'Open — With Sarah',
        cls: 'bg-rose-50 text-rose-800 border-rose-200 font-semibold',
      };
    case 'sarah_followup':
      return {
        label: 'Open — Sarah Follow-up',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'am_followup':
      return {
        label: row.assignedAmName ? `Open — With AM (${row.assignedAmName})` : 'Open — With AM',
        cls: 'bg-amber-100 text-amber-900 border-amber-300 font-semibold',
      };
    case 'franchisee_followup':
      return {
        label: 'Open — Chasing Franchisee',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'offer_sent':
    case 'logged_explaining':
      return {
        label: 'Open — Awaiting Customer',
        cls: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'logged_not_actioned':
    default:
      return {
        label: getStatusMetadata(row.status).label,
        cls: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function AuditField({
  label,
  value,
  highlight,
}: {
  label: string;
  value: React.ReactNode;
  highlight?: 'amber' | 'emerald' | 'rose' | 'teal';
}) {
  const valueCls =
    highlight === 'amber'
      ? 'text-amber-800 font-semibold'
      : highlight === 'emerald'
      ? 'text-emerald-800 font-semibold'
      : highlight === 'rose'
      ? 'text-rose-800 font-semibold'
      : highlight === 'teal'
      ? 'text-teal-800 font-semibold'
      : 'text-slate-900 font-medium';

  return (
    <div className="flex items-baseline justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0">
      <span className="text-[11px] text-slate-500 shrink-0">{label}</span>
      <span className={`text-xs text-right tabular-nums ${valueCls}`}>
        {value || '—'}
      </span>
    </div>
  );
}

export function ExcelMasterReportTable({
  rows,
  scope,
  typeLabelMap,
  sortField,
  sortDir,
  onSort,
}: ExcelMasterReportTableProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderSortHeader = (
    field: ReportSortField,
    label: string,
    align: 'left' | 'right' = 'left'
  ) => {
    const active = sortField === field;
    const Icon = active ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded ${
          align === 'right' ? 'ml-auto' : ''
        }`}
      >
        <span>{label}</span>
        <Icon
          className={`h-3 w-3 ${active ? 'text-[#095c7b]' : 'text-slate-400'}`}
          aria-hidden="true"
        />
      </button>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-slate-50/90 border-y border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
            <th className="w-9 px-3 py-3 text-center">
              <span className="sr-only">Expand row</span>
            </th>
            <th className="px-3 py-3 text-left min-w-[230px]">
              {renderSortHeader('companyName', 'Customer')}
            </th>
            <th className="px-3 py-3 text-left min-w-[190px]">
              {renderSortHeader('enquiryType', 'Enquiry & Invoice')}
            </th>
            <th className="px-3 py-3 text-left min-w-[130px]">
              Invoice Status
            </th>
            <th className="px-3 py-3 text-left min-w-[165px]">
              <div className="inline-flex items-center gap-1">
                {renderSortHeader('createdAt', 'First Reply Time')}
                <span
                  title="Time from when the customer reached out to our first reply (working days, excl. weekends). 'Same-day reply' = replied same day; 'Xwd open' = working days open."
                  className="text-slate-400 hover:text-slate-600 cursor-help"
                  aria-label="First reply time explanation"
                >
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
            </th>
            <th className="px-3 py-3 text-right min-w-[180px]">
              {renderSortHeader(
                'monthlySpend',
                scope === 'other' ? 'Credits & Follow-ups' : 'Monthly Value',
                'right'
              )}
            </th>
            <th className="px-3 py-3 text-left min-w-[210px]">
              {renderSortHeader('status', 'Status & Owner')}
            </th>
            <th className="px-3 py-3 text-left min-w-[210px]">
              Latest Note &amp; Links
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {rows.map((row) => {
            const isExpanded = Boolean(expandedIds[row.id]);
            const statusInfo = getStatusPill(row);
            const types = (
              row.enquiryTypes && row.enquiryTypes.length > 0
                ? row.enquiryTypes
                : [row.enquiryType]
            ).map((t) => getEnquiryTypeLabel(t, typeLabelMap));

            const replyWarning =
              row.workingDaysToReply !== null && row.workingDaysToReply >= 4;
            const replyFast =
              row.workingDaysToReply !== null && row.workingDaysToReply <= 1;
            const {
              awaitingReplyUrgent,
              noAction3PlusWorkingDays,
              workingDaysWaiting,
            } = getEnquiryNoActionStatus(row);
            const isRateReduced =
              row.finalSurchargeRate !== undefined && row.finalSurchargeRate < 32.8;

            return (
              <React.Fragment key={row.id}>
                <tr
                  className={`transition-colors duration-150 ${
                    noAction3PlusWorkingDays
                      ? isExpanded
                        ? 'bg-rose-100'
                        : 'bg-rose-100/70 hover:bg-rose-100'
                      : awaitingReplyUrgent
                      ? isExpanded
                        ? 'bg-rose-50/70'
                        : 'bg-rose-50/40 hover:bg-rose-50/70'
                      : isExpanded
                      ? 'bg-slate-50/90'
                      : 'hover:bg-slate-50/70'
                  }`}
                >
                  {/* Expand Toggle */}
                  <td
                    className={`px-2 py-3 text-center align-top ${
                      noAction3PlusWorkingDays ? 'border-l-4 border-l-rose-600' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpand(row.id)}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Collapse' : 'Expand'} full audit details for ${row.companyName}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-[#095c7b] hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </td>

                  {/* Customer & Account */}
                  <td className="px-3 py-3 align-top">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Link
                            href={`/admin/accounts-enquiries?enquiryId=${row.id}`}
                            className="font-semibold text-sm text-[#095c7b] hover:text-[#07475f] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
                          >
                            {row.companyName}
                          </Link>
                          {row.isHighValue500Plus && (
                            <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              $500+
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          {row.netsuiteId && (
                            <span className="font-mono text-slate-600">
                              #{row.netsuiteId}
                            </span>
                          )}
                          <span>{row.franchisee}</span>
                          {row.contactName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-600">{row.contactName}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Enquiry & Invoice */}
                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className="inline-flex items-center justify-center h-5 w-5 rounded bg-slate-100 text-slate-600 shrink-0"
                        title={`Channel: ${row.channel}`}
                      >
                        {row.channel === 'phone' ? (
                          <Phone className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Mail className="h-3 w-3" aria-hidden="true" />
                        )}
                      </span>
                      {types.map((label) => (
                        <Badge
                          key={label}
                          variant="outline"
                          className="text-[10px] bg-white font-medium text-slate-700 border-slate-200"
                        >
                          {label}
                        </Badge>
                      ))}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                      {row.invoiceNumber && (
                        <span>
                          Inv <span className="font-mono text-slate-700">{row.invoiceNumber}</span>
                        </span>
                      )}
                      <span>
                        AVE Inv{' '}
                        <span className="font-medium text-slate-700">
                          {fmtCurrency(row.aveInvValueExFuelGst)}
                        </span>
                      </span>
                    </div>
                  </td>

                  {/* Invoice Status */}
                  <td className="px-3 py-3 align-top">
                    {(() => {
                      const invStatus =
                        row.invoiceStatus || (row.dateInvoicePaid ? 'Paid in Full' : undefined);
                      if (!invStatus) {
                        return (
                          <span className="text-[11px] text-slate-400">
                            {row.invoiceNumber ? 'Unknown' : '—'}
                          </span>
                        );
                      }
                      const lower = invStatus.toLowerCase();
                      const cls = lower.includes('paid')
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : lower.includes('overdue')
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : 'border-amber-200 bg-amber-50 text-amber-800';
                      return (
                        <div className="space-y-0.5">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${cls}`}
                          >
                            {invStatus}
                          </span>
                          {row.dateInvoicePaid && (
                            <div className="text-[10px] text-emerald-700 tabular-nums">
                              Paid {fmtDate(row.dateInvoicePaid)}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </td>

                  {/* First Reply Time */}
                  <td className="px-3 py-3 align-top tabular-nums">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {row.workingDaysToReply !== null ? (
                        <span
                          title={
                            row.workingDaysToReply === 0
                              ? 'First reply sent on the same working day the customer reached out'
                              : `${row.workingDaysToReply} working ${
                                  row.workingDaysToReply === 1 ? 'day' : 'days'
                                } between customer enquiry and our first reply (excl. weekends)`
                          }
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border cursor-help ${
                            replyWarning
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : replyFast
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {row.workingDaysToReply === 0
                            ? 'Replied same day'
                            : `Replied in ${row.workingDaysToReply} working ${
                                row.workingDaysToReply === 1 ? 'day' : 'days'
                              }`}
                        </span>
                      ) : noAction3PlusWorkingDays ? (
                        <span
                          title={`No action or reply recorded in ${workingDaysWaiting} working days (flagged critical after 3+ working days)`}
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold border bg-rose-600 text-white border-rose-700 shadow-xs cursor-help"
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          No action · {workingDaysWaiting}wd
                        </span>
                      ) : awaitingReplyUrgent ? (
                        <span
                          title="No reply or CS contact recorded yet (flagged red after 24 hours or 1+ working day)"
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold border bg-rose-50 text-rose-800 border-rose-300 cursor-help"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-600" aria-hidden="true" />
                          Needs reply
                        </span>
                      ) : (
                        <span
                          title="No reply or CS contact recorded yet"
                          className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium border bg-slate-50 text-slate-600 border-slate-200 cursor-help"
                        >
                          Awaiting reply
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                      {row.firstAccountsReplyAt ? (
                        <span>
                          {fmtDate(row.firstCustomerContactAt)} → {fmtDate(row.firstAccountsReplyAt)}
                        </span>
                      ) : (
                        <span>Asked {fmtDate(row.firstCustomerContactAt)}</span>
                      )}
                      {row.daysOpen !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            title="Working days since enquiry was first logged (excl. weekends)"
                            className={`cursor-help ${
                              row.daysOpen >= 10 || awaitingReplyUrgent
                                ? 'text-rose-700 font-semibold'
                                : 'text-slate-500'
                            }`}
                          >
                            {row.daysOpen === 0
                              ? 'Opened today'
                              : `Open ${row.daysOpen} working ${
                                  row.daysOpen === 1 ? 'day' : 'days'
                                }`}
                          </span>
                        </>
                      )}
                    </div>
                  </td>

                  {/* Financial Impact / Credits */}
                  <td className="px-3 py-3 align-top text-right tabular-nums">
                    {row.isFuelSurcharge ? (
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-900">
                          {row.finalSurchargeRate !== undefined ? (
                            <span
                              className={
                                isRateReduced ? 'text-teal-700' : 'text-emerald-700'
                              }
                            >
                              Final {row.finalSurchargeRate.toFixed(1)}%
                            </span>
                          ) : (
                            <span>Est. {fmtCurrency(row.surchargeBilledEst)}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.totalConcededPerMonth > 0 ? (
                            <span className="text-teal-700 font-medium">
                              -{fmtCurrency(row.totalConcededPerMonth)}/mo conceded
                            </span>
                          ) : (
                            <span>Surcharge {fmtCurrency(row.surchargeBilledEst)}</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-900">
                          {row.creditIssuedAmount > 0
                            ? `${fmtCurrency(row.creditIssuedAmount)} credit`
                            : row.otherMonthlyReduction > 0
                            ? `-${fmtCurrency(row.otherMonthlyReduction)}/mo`
                            : `${fmtCurrency(row.monthlySpend)}/mo`}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center justify-end gap-1.5">
                          {row.franchiseeChaseCount > 0 && (
                            <span className="text-sky-700 font-medium">
                              Chased {row.franchiseeChaseCount}×
                            </span>
                          )}
                          {row.isParallelOwnership && (
                            <span className="text-indigo-700 font-medium">
                              CS + Finance
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Status & Ownership */}
                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusInfo.cls}`}
                      >
                        {statusInfo.label}
                      </span>
                      {row.isFollowUpDue && (
                        <span
                          title="No outbound follow-up recorded in 3+ working days — reach out to confirm with customer"
                          className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 cursor-help"
                        >
                          Follow-up due · {row.workingDaysSinceLastContact}wd
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span>
                        Owner:{' '}
                        <span className="font-medium text-slate-700">
                          {row.closedAt
                            ? formatOwnerWithUserName('Closed', row.closedBy || row.currentHandler)
                            : formatOwnerWithUserName(row.owner, row.currentHandler)}
                        </span>
                      </span>
                      {row.ppPic && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>PIC {row.ppPic}</span>
                        </>
                      )}
                      {row.dateInvoicePaid && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium tabular-nums">
                            Paid {fmtDate(row.dateInvoicePaid)}
                          </span>
                        </>
                      )}
                    </div>
                  </td>

                  {/* Next Step & Links */}
                  <td className="px-3 py-3 align-top">
                    {row.nextStepComments ? (
                      <p className="text-[11px] text-slate-700 line-clamp-2 max-w-[240px]">
                        {row.nextStepComments}
                      </p>
                    ) : (
                      <span className="text-[11px] text-slate-400">No notes recorded</span>
                    )}
                    <div className="mt-1 flex items-center gap-3 text-[11px]">
                      <Link
                        href={`/admin/accounts-enquiries?enquiryId=${row.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#095c7b] hover:underline"
                      >
                        <span>Open enquiry</span>
                        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                      </Link>
                      {row.emailThreadUrl && (
                        <a
                          href={row.emailThreadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-[#095c7b] hover:underline"
                        >
                          <span>Email thread</span>
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </td>
                </tr>

                {/* Expandable Full Audit Drawer */}
                {isExpanded && (
                  <tr className="bg-slate-50/80 border-b border-slate-200">
                    <td colSpan={8} className="px-5 py-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 bg-white rounded-lg border border-slate-200 p-4 shadow-2xs">
                        <div>
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                            First Contact
                          </h4>
                          <AuditField label="Contact method" value={row.channel} />
                          <AuditField
                            label="Customer reached out"
                            value={fmtDate(row.firstCustomerContactAt)}
                          />
                          <AuditField
                            label="Template sent"
                            value={row.templateSentLabel || '—'}
                          />
                          <AuditField
                            label="First reply sent"
                            value={fmtDate(row.firstAccountsReplyAt)}
                          />
                          <AuditField
                            label="Reply time"
                            value={
                              row.workingDaysToReply === 0
                                ? 'Same-day reply (0 working days)'
                                : row.workingDaysToReply !== null
                                ? `${row.workingDaysToReply} ${
                                    row.workingDaysToReply === 1 ? 'day' : 'days'
                                  }`
                                : 'Awaiting reply'
                            }
                            highlight={replyWarning ? 'amber' : undefined}
                          />
                        </div>

                        <div>
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                            Offer &amp; Escalation
                          </h4>
                          <AuditField
                            label="22.8% offer sent"
                            value={row.isFuelSurcharge ? fmtDate(row.offerSentAt) : 'N/A'}
                          />
                          <AuditField
                            label="Customer response"
                            value={row.customerResponseLabel || '—'}
                          />
                          <AuditField
                            label="Escalated to Sarah"
                            value={fmtDate(row.dateEscalatedToSarah)}
                          />
                          <AuditField
                            label="Escalation reason"
                            value={row.escalationReasonLabel || '—'}
                          />
                          <AuditField
                            label="Sarah attempts"
                            value={
                              row.sarahAttemptCount > 0
                                ? `${row.sarahAttemptCount}/3`
                                : '—'
                            }
                          />
                          <AuditField
                            label="Escalation chain"
                            value={row.escalationChainLabel || '—'}
                          />
                          <AuditField
                            label="Escalated to AM"
                            value={row.escalatedToAm ? `${fmtDate(row.dateEscalatedToAm)}${row.assignedAmName ? ` (${row.assignedAmName})` : ''}` : 'No'}
                          />
                          <AuditField
                            label="AM outcome"
                            value={row.amOutcomeLabel || '—'}
                          />
                        </div>

                        <div>
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                            Outcome &amp; Rate Agreed
                          </h4>
                          <AuditField
                            label="CS outcome"
                            value={row.sarahOutcomeLabel || '—'}
                          />
                          <AuditField
                            label="Agreed surcharge %"
                            value={
                              row.isFuelSurcharge && row.finalSurchargeRate !== undefined
                                ? `${row.finalSurchargeRate.toFixed(2)}%`
                                : '—'
                            }
                            highlight={isRateReduced ? 'teal' : undefined}
                          />
                          <AuditField
                            label="Monthly fuel discount"
                            value={
                              row.isFuelSurcharge
                                ? fmtCurrency(
                                    row.fuelSurchargeConcededPerMonth,
                                    row.finalSurchargeRate === undefined
                                  )
                                : '—'
                            }
                          />
                          <AuditField
                            label="Monthly service reduction"
                            value={fmtCurrency(row.otherMonthlyReduction, true)}
                          />
                          <AuditField
                            label="One-off credit"
                            value={fmtCurrency(row.creditIssuedAmount, true)}
                            highlight={row.creditIssuedAmount > 0 ? 'emerald' : undefined}
                          />
                        </div>

                        <div>
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                            Follow-up &amp; Payment
                          </h4>
                          <AuditField
                            label="Last contact"
                            value={fmtDate(row.latestCorrespondenceAt)}
                          />
                          <AuditField
                            label="Franchisee follow-ups"
                            value={
                              row.franchiseeChaseCount > 0
                                ? `${row.franchiseeChaseCount}× (${fmtDate(row.lastFranchiseeChasedAt)})`
                                : '0'
                            }
                          />
                          <AuditField
                            label="Invoice paid on"
                            value={fmtDate(row.dateInvoicePaid)}
                            highlight={row.dateInvoicePaid ? 'emerald' : undefined}
                          />
                          <AuditField label="Account owner" value={row.ppPic || '—'} />
                          <div className="pt-2">
                            <span className="block text-[11px] text-slate-500 mb-1">
                              Notes
                            </span>
                            <p className="text-xs text-slate-800 bg-slate-50 rounded border border-slate-200/80 p-2 leading-relaxed">
                              {row.nextStepComments || 'No notes recorded yet.'}
                            </p>
                          </div>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
