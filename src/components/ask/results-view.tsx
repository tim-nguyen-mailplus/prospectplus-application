"use client";

import React, { useState, useMemo, useId } from "react";
import Papa from "papaparse";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Download,
  Copy,
  PlusCircle,
  CheckCircle2,
  FileText,
  Share2,
  Sparkles,
  Lightbulb,
  BarChart3,
  Table as TableIcon,
  Eye,
  Filter,
  Search,
  Database,
  GraduationCap,
  Play,
  AlertTriangle,
  Mail,
  TrendingUp,
  TrendingDown,
  Loader2,
  X
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { getStatusColor } from "@/lib/status-colors";
import { toast } from "sonner";
import { AskChartView } from "@/components/ask/ask-chart-view";
import { generateExecutiveReportPdf } from "@/components/ask/report-pdf-generator";
import { QuickTaskDialog } from "@/components/ask/quick-task-dialog";
import { RecordPreviewDrawer } from "@/components/ask/record-preview-drawer";
import { AskToolResultCard, AskConfirmationCard } from "@/components/ask/ask-action-cards";
import { AskPendingAction, AskSearchDiagnostic, AskToolResult } from "@/lib/ask/query-spec";

export interface InvoiceLocationSummary {
  name: string;
  invoiceCount: number;
  servicesSummary?: string;
  serviceTotal: number;
  fuelTotal: number;
  avgFuelRatePercent: number | null;
  invoiceTotal: number;
  prevInvoiceTotal?: number | null;
  periodChangePercent?: number | null;
  anomalies?: string[];
}

export interface InvoiceSummaryData {
  title: string;
  subtitle: string;
  serviceTotal: number;
  fuelTotal: number;
  avgFuelRatePercent: number | null;
  grandTotal: number;
  uniqueServices?: string[];
  anomalies?: string[];
  periodComparison?: {
    currentLabel: string;
    previousLabel: string;
    currentTotal: number;
    previousTotal: number;
    deltaPercent: number | null;
  };
  locations?: InvoiceLocationSummary[];
}

interface ResultsViewProps {
  collection: string;
  intent: "list" | "count" | "aggregate" | "tool" | "action";
  rows?: any[];
  columns?: string[];
  value?: any;
  chartType?: "bar" | "pie" | "line" | "table" | "none";
  humanSummary: string;
  insights?: string;
  invoiceSummary?: InvoiceSummaryData;
  toolResult?: AskToolResult;
  pendingAction?: AskPendingAction;
  spec?: any;
  questionText?: string;
  suggestedFollowUps?: string[];
  searchDiagnostic?: AskSearchDiagnostic;
  onFollowUpClick?: (query: string) => void;
  onTeachAiClick?: (question: string, failedSpec?: any) => void;
  userName?: string;
}

const CURRENCY_FIELDS = new Set([
  "invoiceTotal",
  "originalMRR",
  "newMRR",
  "savedMRR",
  "mrrDelta",
  "avg3MonthInvoiceMRR",
  "basePrice",
  "salesPriceExcGst",
  "salesPriceIncGst",
  "purchasePriceExcGst",
  "package_price",
  "order_total_price",
  "rate",
  "ampoRate",
  "pmpoRate",
  "packageRate",
  "serviceAmount",
  "fuelSurchargeAmount"
]);

function formatColumnHeader(col: string): string {
  const map: Record<string, string> = {
    companyName: "Company",
    customerStatus: "Status",
    lpoName: "LPO Name",
    lpoOwnerName: "Owner",
    lpoTier: "Tier",
    linkStatus: "Link Status",
    isConverted: "Converted",
    linkedFranchiseeName: "Franchisee",
    accountManagerAssigned: "Account Manager",
    dialerAssigned: "Dialer",
    salesRepAssigned: "Sales Rep",
    dateLeadEntered: "Date Entered",
    followUpDate: "Follow Up",
    invoiceDocumentID: "Invoice #",
    invoiceNumber: "Invoice #",
    invoiceDate: "Invoice Date",
    invoiceTotal: "Total ($)",
    invoiceStatus: "Status",
    invoiceType: "Type",
    childLocation: "Location",
    services: "Services Charged",
    serviceRate: "Service Rate",
    serviceAmount: "Service Total ($)",
    fuelSurchargeAmount: "Fuel Surcharge ($)",
    fuelSurchargePercent: "Fuel Rate (%)",
    syncedWithNetSuite: "NS Synced",
    requestType: "Request Type",
    cancellationTheme: "Theme",
    originalMRR: "Orig MRR",
    savedMRR: "Saved MRR",
    mrrDelta: "MRR Delta",
    effectiveDate: "Effective Date",
    requestedDate: "Requested",
    netsuiteItemName: "Service Name",
    basePrice: "Base Price",
    salesPriceExcGst: "Price (Ex GST)",
    salesPriceIncGst: "Price (Inc GST)",
    territoryRaw: "Territory",
    ticketNumber: "Ticket #",
    customerCompany: "Customer",
    trackingIdentifier: "Barcode",
    enquiryType: "Enquiry Type",
    assignedUser: "Assignee",
    quoteSent: "Quote Sent",
    inTrial: "In Trial",
    signed: "Signed"
  };
  if (map[col]) return map[col];
  return col
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ResultsView({
  collection,
  intent,
  rows = [],
  columns = [],
  value,
  chartType = "table",
  humanSummary,
  insights,
  invoiceSummary,
  toolResult,
  pendingAction,
  spec,
  questionText,
  suggestedFollowUps = [],
  searchDiagnostic,
  onFollowUpClick,
  onTeachAiClick,
  userName = "Prospect+ User"
}: ResultsViewProps) {
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState<"chart" | "table">(
    intent === "aggregate" && chartType !== "table" ? "chart" : "table"
  );
  const [tableFilter, setTableFilter] = useState("");
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [draftingEmail, setDraftingEmail] = useState(false);
  const [emailDraft, setEmailDraft] = useState<{ subject: string; body: string } | null>(null);
  const [taskDefaultData, setTaskDefaultData] = useState<{
    leadId?: string;
    companyName?: string;
    defaultTitle?: string;
  }>({});
  const [pdfExporting, setPdfExporting] = useState(false);

  const containerUniqueId = useId().replace(/:/g, "_");
  const chartCaptureId = `chart_capture_${containerUniqueId}`;

  const filteredRows = useMemo(() => {
    if (!tableFilter.trim()) return rows;
    const q = tableFilter.toLowerCase();
    return rows.filter((r) =>
      Object.values(r).some(
        (v) => v !== null && v !== undefined && typeof v !== "object" && String(v).toLowerCase().includes(q)
      )
    );
  }, [rows, tableFilter]);

  const handleExportCSV = () => {
    if (!rows || rows.length === 0) {
      toast.error("No data available to export");
      return;
    }
    const dataToExport = rows.map(({ id, ...rest }) => rest);
    const csv = Papa.unparse(dataToExport);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `${collection}_export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV export downloaded!");
  };

  const handleCopyExcelTsv = () => {
    if (!rows || rows.length === 0) return;
    const cols = columns.length > 0 ? columns : Object.keys(rows[0]).filter((k) => k !== "id");
    const headerRow = cols.join("\t");
    const dataRows = rows.map((r) => cols.map((c) => String(r[c] ?? "")).join("\t"));
    const tsv = [headerRow, ...dataRows].join("\n");
    navigator.clipboard.writeText(tsv);
    toast.success("Copied table to clipboard for Excel / Google Sheets!");
  };

  const handleCopySlackEmail = () => {
    const lines = [
      `*${spec?.humanSummary || humanSummary}*`,
      insights ? `Takeaway: ${insights}` : "",
      "",
      intent === "count" ? `*Result:* ${typeof value === "number" ? value.toLocaleString() : value}` : "",
      intent === "aggregate" && typeof value === "object"
        ? Object.entries(value)
            .map(([k, v]) => `• *${k}:* ${typeof v === "number" ? v.toLocaleString() : v}`)
            .join("\n")
        : "",
      intent === "list"
        ? `*Top Records (${Math.min(rows.length, 5)} of ${rows.length}):*\n` +
          rows
            .slice(0, 5)
            .map(
              (r) =>
                `• ${r.companyName || r.lpoName || r.name || r.id} (${
                  r.customerStatus || r.status || "Active"
                })`
            )
            .join("\n")
        : "",
      "",
      `_Generated via Prospect+ AI on ${new Date().toLocaleDateString("en-AU")}_`
    ]
      .filter(Boolean)
      .join("\n");

    navigator.clipboard.writeText(lines);
    toast.success("Formatted summary copied for Slack / Email!");
  };

  const handleExportPdf = async () => {
    setPdfExporting(true);
    try {
      await generateExecutiveReportPdf({
        title: spec?.humanSummary || humanSummary,
        humanSummary,
        insights,
        spec,
        elementIdToCapture: viewMode === "chart" ? chartCaptureId : undefined,
        rows,
        columns,
        userName
      });
      toast.success("Branded PDF Report downloaded!");
    } catch {
      toast.error("Failed to generate PDF");
    } finally {
      setPdfExporting(false);
    }
  };

  const openRecordPreview = (row: any) => {
    setSelectedRecord(row);
    setPreviewOpen(true);
  };

  const openTaskDialog = (row?: any) => {
    const target = row || (rows && rows.length > 0 ? rows[0] : null);
    setTaskDefaultData({
      leadId: target?.leadId || target?.id,
      companyName: target?.companyName || target?.lpoName || target?.name,
      defaultTitle: target
        ? `Follow up with ${target.companyName || target.lpoName || target.name || "contact"}`
        : "Follow up on query results"
    });
    setTaskModalOpen(true);
  };

  const renderBreakdown = () => {
    if (!spec) return null;
    const items: React.ReactNode[] = [];

    items.push(
      <div
        key="collection"
        className="inline-flex items-center gap-1 bg-[#095c7b]/10 border border-[#095c7b]/25 px-2 py-0.5 rounded text-[11px] font-semibold text-[#095c7b]"
      >
        <Database className="h-3 w-3" aria-hidden="true" />
        <span className="font-mono">{spec.collection}</span>
      </div>
    );

    if (spec.filters && spec.filters.length > 0) {
      spec.filters.forEach((f: any, idx: number) => {
        items.push(
          <div
            key={`filter-${idx}`}
            className="inline-flex items-center gap-1 bg-white border border-slate-200 px-2 py-0.5 rounded text-[11px] font-medium text-slate-700"
          >
            <span className="font-mono text-[#095c7b]">{f.field}</span>
            <span className="text-slate-400 font-mono text-[10px]">{f.op}</span>
            <span className="font-semibold text-slate-900">
              {Array.isArray(f.value) ? f.value.join(" | ") : `"${String(f.value)}"`}
            </span>
          </div>
        );
      });
    }

    if (spec.dateRange) {
      items.push(
        <div
          key="daterange"
          className="inline-flex items-center gap-1 bg-white border border-slate-200 px-2 py-0.5 rounded text-[11px] font-medium text-slate-700"
        >
          <span className="font-mono text-[#095c7b]">{spec.dateRange.field}</span>
          <span className="text-slate-400 font-mono text-[10px]">range</span>
          <span className="font-semibold text-slate-900">
            &ldquo;{spec.dateRange.from || spec.dateRange.to}&rdquo;
          </span>
        </div>
      );
    }

    if (spec.aggregateOp === "am_stage_breakdown") {
      items.push(
        <div
          key="am_stages"
          className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-semibold text-emerald-800"
        >
          <span>STAGES:</span>
          <span className="font-mono">Quote Sent | In Trial | Signed</span>
        </div>
      );
    } else if (spec.aggregateOp && spec.aggregateOp !== "count" && spec.aggregateField) {
      items.push(
        <div
          key="aggop"
          className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] font-semibold text-emerald-800"
        >
          <span className="uppercase">{spec.aggregateOp}</span>
          <span className="font-mono">({spec.aggregateField})</span>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/90 border border-slate-200/80 rounded-lg p-2 text-xs">
        <span className="text-slate-600 font-semibold flex items-center gap-1 text-[11px] mr-1">
          <Filter className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
          Query Scope:
        </span>
        <div className="flex flex-wrap gap-1.5">{items}</div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* 1. Executive Insight Takeaway */}
      {(insights || invoiceSummary) && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3.5">
          <div className="flex items-start gap-2.5">
            <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0 mt-0.5">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900">
                  {invoiceSummary ? invoiceSummary.title : "Executive Takeaway"}
                </h4>
                {invoiceSummary?.subtitle && (
                  <span className="text-[11px] text-slate-500 font-medium">
                    {invoiceSummary.subtitle}
                  </span>
                )}
              </div>
              {insights && (
                <p className="text-xs text-slate-600 leading-relaxed mt-1">
                  {insights}
                </p>
              )}
            </div>
          </div>

          {invoiceSummary && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">Service Charges</div>
                  <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
                    ${invoiceSummary.serviceTotal.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">Fuel Surcharge</div>
                  <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
                    ${invoiceSummary.fuelTotal.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">Avg Fuel Rate</div>
                  <div className="text-sm font-semibold text-[#095c7b] tabular-nums mt-0.5">
                    {invoiceSummary.avgFuelRatePercent !== null
                      ? `${invoiceSummary.avgFuelRatePercent.toFixed(2)}%`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">Total Invoiced</div>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-sm font-semibold text-slate-900 tabular-nums">
                      ${invoiceSummary.grandTotal.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {invoiceSummary.periodComparison?.deltaPercent !== null &&
                      invoiceSummary.periodComparison?.deltaPercent !== undefined && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] font-semibold tabular-nums ${
                            invoiceSummary.periodComparison.deltaPercent >= 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                          title={`Compared to ${invoiceSummary.periodComparison.previousLabel}: $${invoiceSummary.periodComparison.previousTotal.toLocaleString("en-AU", { minimumFractionDigits: 2 })}`}
                        >
                          {invoiceSummary.periodComparison.deltaPercent >= 0 ? (
                            <TrendingUp className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            <TrendingDown className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          {invoiceSummary.periodComparison.deltaPercent > 0 ? "+" : ""}
                          {invoiceSummary.periodComparison.deltaPercent.toFixed(1)}%
                        </span>
                      )}
                  </div>
                </div>
              </div>

              {invoiceSummary.uniqueServices && invoiceSummary.uniqueServices.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500 mr-0.5">
                      Services billed:
                    </span>
                    {invoiceSummary.uniqueServices.map((svc) => (
                      <span
                        key={svc}
                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200/80"
                      >
                        {svc}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {invoiceSummary.locations && invoiceSummary.locations.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const csv = Papa.unparse(
                            invoiceSummary.locations!.map((loc) => ({
                              Location: loc.name,
                              Invoices: loc.invoiceCount,
                              "Services & Rates": loc.servicesSummary || "—",
                              "Service Charges ($)": loc.serviceTotal.toFixed(2),
                              "Fuel Surcharge ($)": loc.fuelTotal.toFixed(2),
                              "Avg Fuel Rate (%)":
                                loc.avgFuelRatePercent !== null
                                  ? `${loc.avgFuelRatePercent.toFixed(2)}%`
                                  : "—",
                              "Total Invoiced ($)": loc.invoiceTotal.toFixed(2),
                              "Period Change (%)":
                                loc.periodChangePercent !== null && loc.periodChangePercent !== undefined
                                  ? `${loc.periodChangePercent}%`
                                  : "—"
                            }))
                          );
                          const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `location_billing_summary_${new Date().toISOString().slice(0, 10)}.csv`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="h-7 px-2.5 text-[11px] bg-white hover:bg-slate-50 text-slate-700 border-slate-200 gap-1 font-medium cursor-pointer"
                      >
                        <Download className="h-3 w-3 text-slate-500" aria-hidden="true" />
                        Summary CSV
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={draftingEmail || !user}
                      onClick={async () => {
                        if (!user) return;
                        setDraftingEmail(true);
                        try {
                          const idToken = await user.getIdToken();
                          const res = await fetch("/api/ask/assistant-action", {
                            method: "POST",
                            headers: {
                              "Content-Type": "application/json",
                              Authorization: `Bearer ${idToken}`
                            },
                            body: JSON.stringify({
                              actionType: "draft_email",
                              invoiceSummary
                            })
                          });
                          const data = await res.json();
                          if (!res.ok || data.error) {
                            toast.error(data.error || "Could not generate email draft");
                          } else {
                            setEmailDraft({ subject: data.subject, body: data.body });
                          }
                        } catch {
                          toast.error("Failed to connect to Gemini assistant");
                        } finally {
                          setDraftingEmail(false);
                        }
                      }}
                      className="h-7 px-2.5 text-[11px] bg-[#095c7b] hover:bg-[#07475f] text-white gap-1 font-medium cursor-pointer"
                    >
                      {draftingEmail ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Mail className="h-3 w-3" aria-hidden="true" />
                      )}
                      Draft Email
                    </Button>
                  </div>
                </div>
              )}

              {invoiceSummary.anomalies && invoiceSummary.anomalies.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                    Rate &amp; Fuel Surcharge Notices
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
                    {invoiceSummary.anomalies.slice(0, 4).map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {emailDraft && (
                <div className="rounded-lg border border-[#095c7b]/25 bg-slate-50/80 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#095c7b]">
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      Gemini Email Draft
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard.writeText(`Subject: ${emailDraft.subject}\n\n${emailDraft.body}`);
                          toast.success("Email draft copied to clipboard");
                        }}
                        className="h-6 px-2 text-[11px] bg-white border-slate-200 gap-1 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </Button>
                      <button
                        type="button"
                        onClick={() => setEmailDraft(null)}
                        aria-label="Dismiss email draft"
                        className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-800">
                    Subject: {emailDraft.subject}
                  </div>
                  <pre className="text-[11px] text-slate-700 whitespace-pre-wrap font-sans leading-relaxed bg-white border border-slate-200 rounded-md p-2.5 max-h-52 overflow-y-auto">
                    {emailDraft.body}
                  </pre>
                </div>
              )}

              {invoiceSummary.locations && invoiceSummary.locations.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="text-left font-semibold px-3 py-2">Location</th>
                          <th className="text-left font-semibold px-2.5 py-2">Services &amp; Rate</th>
                          <th className="text-right font-semibold px-2.5 py-2">Inv</th>
                          <th className="text-right font-semibold px-2.5 py-2">Services ($)</th>
                          <th className="text-right font-semibold px-2.5 py-2">Fuel ($)</th>
                          <th className="text-right font-semibold px-2.5 py-2">Avg Fuel %</th>
                          <th className="text-right font-semibold px-3 py-2">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {invoiceSummary.locations.map((loc) => (
                          <tr key={loc.name} className="hover:bg-slate-50/60 transition-colors">
                            <td className="px-3 py-2 font-medium text-slate-800">
                              <div>{loc.name}</div>
                              {loc.periodChangePercent !== null && loc.periodChangePercent !== undefined && (
                                <span
                                  className={`text-[10px] font-medium tabular-nums ${
                                    loc.periodChangePercent >= 0 ? "text-emerald-700" : "text-rose-700"
                                  }`}
                                >
                                  {loc.periodChangePercent > 0 ? "+" : ""}
                                  {loc.periodChangePercent.toFixed(1)}% vs prior period
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-slate-600 text-[11px] max-w-[200px] truncate" title={loc.servicesSummary || ""}>
                              {loc.servicesSummary || "—"}
                            </td>
                            <td className="px-2.5 py-2 text-right text-slate-600 tabular-nums">
                              {loc.invoiceCount}
                            </td>
                            <td className="px-2.5 py-2 text-right text-slate-700 tabular-nums">
                              ${loc.serviceTotal.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-2.5 py-2 text-right text-slate-700 tabular-nums">
                              ${loc.fuelTotal.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-2.5 py-2 text-right font-medium text-[#095c7b] tabular-nums">
                              {loc.avgFuelRatePercent !== null
                                ? `${loc.avgFuelRatePercent.toFixed(2)}%`
                                : "—"}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                              ${loc.invoiceTotal.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 2. Query Scope Breakdown */}
      {renderBreakdown()}

      {/* 3. Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200/90 rounded-xl p-2">
        {/* Left: View Mode Toggle (for aggregate results) or Quick Search (for list results) */}
        {intent === "aggregate" ? (
          <div className="flex items-center gap-1 bg-white border border-slate-200 p-0.5 rounded-lg shadow-2xs">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setViewMode("chart")}
              className={`h-7 px-2.5 text-xs rounded-md font-medium transition cursor-pointer ${
                viewMode === "chart"
                  ? "bg-[#095c7b] text-white font-semibold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              Chart
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setViewMode("table")}
              className={`h-7 px-2.5 text-xs rounded-md font-medium transition cursor-pointer ${
                viewMode === "table"
                  ? "bg-[#095c7b] text-white font-semibold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <TableIcon className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              Table
            </Button>
          </div>
        ) : intent === "list" && rows.length > 5 ? (
          <div className="relative w-48 sm:w-60">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder={`Filter ${rows.length} rows...`}
              className="h-7 pl-8 text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
            />
          </div>
        ) : (
          <div />
        )}

        {/* Right: Export & CRM Actions */}
        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            className="h-7 px-2.5 text-xs bg-white hover:bg-slate-100 text-slate-700 border-slate-200 gap-1 font-medium shadow-2xs cursor-pointer"
            title="Download full CSV"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            CSV
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopyExcelTsv}
            className="h-7 px-2.5 text-xs bg-white hover:bg-slate-100 text-slate-700 border-slate-200 gap-1 font-medium shadow-2xs cursor-pointer"
            title="Copy as Excel table to clipboard"
          >
            <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            Excel
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopySlackEmail}
            className="h-7 px-2.5 text-xs bg-white hover:bg-slate-100 text-slate-700 border-slate-200 gap-1 font-medium shadow-2xs cursor-pointer"
            title="Copy formatted summary for Slack or Email"
          >
            <Share2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            Summary
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportPdf}
            disabled={pdfExporting}
            className="h-7 px-2.5 text-xs bg-white hover:bg-slate-100 text-slate-700 border-slate-200 gap-1 font-medium shadow-2xs cursor-pointer"
            title="Generate branded executive PDF report"
          >
            <FileText className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
            {pdfExporting ? "PDF..." : "PDF Report"}
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => openTaskDialog()}
            className="h-7 px-2.5 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1 font-medium shadow-2xs cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            New Task
          </Button>

          {onTeachAiClick && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onTeachAiClick(questionText || spec?.humanSummary || humanSummary, spec)}
              className="h-7 px-2 text-xs text-amber-700 hover:text-amber-800 hover:bg-amber-50 gap-1 font-semibold cursor-pointer"
              title="Teach AI / Correct this query interpretation"
            >
              <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
              Teach / Correct AI
            </Button>
          )}
        </div>
      </div>

      {/* 3b. Zero-Result Diagnostic & "Teach AI How to Find This" Banner */}
      {intent !== "tool" && intent !== "action" && ((intent === "count" && value === 0) || (intent !== "count" && rows.length === 0)) && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <div className="p-2 rounded-lg bg-amber-100 text-amber-800 shrink-0 mt-0.5">
                <GraduationCap className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-amber-950">
                  Couldn&apos;t find what you were looking for? Train Ask Prospect+
                </h4>
                <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
                  {searchDiagnostic?.zeroResultReasons?.[0] ||
                    `0 records matched in ${searchDiagnostic?.searchedCollectionLabel || collection}. You can teach the AI which collection, status, or business term to use next time.`}
                </p>
              </div>
            </div>

            {onTeachAiClick && (
              <Button
                type="button"
                size="sm"
                onClick={() => onTeachAiClick(questionText || spec?.humanSummary || humanSummary, spec)}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white text-xs h-8 px-3 gap-1.5 font-semibold shrink-0 cursor-pointer shadow-2xs"
              >
                <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                Teach AI How to Find This
              </Button>
            )}
          </div>

          {searchDiagnostic?.alternativeQueries && searchDiagnostic.alternativeQueries.length > 0 && onFollowUpClick && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-amber-200/70">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 mr-1">
                Try Alternative Search:
              </span>
              {searchDiagnostic.alternativeQueries.map((alt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onFollowUpClick(alt.query)}
                  className="text-xs bg-white hover:bg-[#095c7b]/10 text-slate-800 hover:text-[#095c7b] border border-amber-300/80 px-2.5 py-1 rounded-full font-medium transition flex items-center gap-1 cursor-pointer shadow-2xs"
                >
                  <Play className="h-2.5 w-2.5 text-[#095c7b]" aria-hidden="true" />
                  {alt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. Main Data Rendering (Tool, Action, Count, Chart, or Table) */}
      {intent === "tool" && toolResult ? (
        <AskToolResultCard toolResult={toolResult} />
      ) : intent === "action" && pendingAction ? (
        <AskConfirmationCard pendingAction={pendingAction} />
      ) : intent === "count" ? (
        <Card className="max-w-xs bg-white border-slate-200 shadow-2xs">
          <CardHeader className="pb-1 pt-3 px-4 border-b border-slate-100">
            <CardTitle className="text-[11px] text-slate-500 uppercase tracking-wider font-bold">
              {spec?.aggregateOp && spec.aggregateOp !== "count" && spec.aggregateField
                ? `${spec.aggregateOp.toUpperCase()} (${spec.aggregateField})`
                : "Total Records"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3 px-4 pb-4">
            <div className="text-4xl font-bold text-[#095c7b] font-mono">
              {typeof value === "number"
                ? CURRENCY_FIELDS.has(spec?.aggregateField)
                  ? `$${value.toLocaleString()}`
                  : value.toLocaleString()
                : value}
            </div>
          </CardContent>
        </Card>
      ) : intent === "aggregate" && viewMode === "chart" ? (
        <div id={chartCaptureId}>
          <AskChartView
            data={rows}
            title={
              spec?.groupBy
                ? `Grouped by ${formatColumnHeader(spec.groupBy)}${
                    spec.aggregateOp && spec.aggregateOp !== "count" && spec.aggregateField
                      ? ` — ${spec.aggregateOp.toUpperCase()}(${spec.aggregateField})`
                      : ""
                  }`
                : "Data Breakdown"
            }
            defaultChartType={chartType === "pie" ? "pie" : chartType === "line" ? "line" : "bar"}
            onCategoryClick={(category) => {
              if (onFollowUpClick) {
                onFollowUpClick(`Show ${collection} where ${spec?.groupBy || "status"} is "${category}"`);
              }
            }}
          />
        </div>
      ) : (
        /* Data Table View */
        <div className="border border-slate-200/90 rounded-xl overflow-hidden bg-white shadow-2xs">
          <div className="overflow-x-auto max-h-96">
            <Table>
              <TableHeader className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                <TableRow>
                  {(intent === "aggregate"
                    ? rows.some((r) => typeof r.quoteSent === "number")
                      ? ["group", "quoteSent", "inTrial", "signed", "count"]
                      : ["group", "count"]
                    : columns.slice(0, 7)
                  ).map((col, idx) => (
                    <TableHead
                      key={col}
                      className="text-slate-700 font-bold text-[11px] uppercase tracking-wider py-2.5 whitespace-nowrap"
                    >
                      {intent === "aggregate"
                        ? col === "group"
                          ? formatColumnHeader(spec?.groupBy || "Group")
                          : col === "count" && rows.some((r) => typeof r.quoteSent === "number")
                          ? "Total"
                          : col === "count"
                          ? columns[1] || "Count"
                          : formatColumnHeader(col)
                        : formatColumnHeader(col)}
                    </TableHead>
                  ))}
                  {intent === "list" && (
                    <TableHead className="text-right text-[11px] uppercase tracking-wider font-bold text-slate-700 py-2.5">
                      Inspect
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="text-center py-8 text-xs text-slate-400"
                    >
                      No matching records found for this query.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRows.map((row, rIdx) => {
                    const isAmStageRow =
                      intent === "aggregate" && typeof row.quoteSent === "number";
                    const displayCols =
                      intent === "aggregate"
                        ? isAmStageRow
                          ? ["group", "quoteSent", "inTrial", "signed", "count"]
                          : ["group", "count"]
                        : columns.slice(0, 7);

                    return (
                      <TableRow
                        key={row.id || rIdx}
                        onClick={() => intent === "list" && openRecordPreview(row)}
                        className={`${
                          intent === "list" ? "cursor-pointer" : ""
                        } hover:bg-[#095c7b]/4 transition border-slate-200/60 text-xs`}
                      >
                        {displayCols.map((col) => {
                          const val = row[col];
                          const isStatusCol =
                            col === "customerStatus" ||
                            col === "status" ||
                            col === "invoiceStatus" ||
                            col === "appointmentStatus";

                          return (
                            <TableCell key={col} className="py-2.5 font-medium text-slate-800 max-w-[240px] truncate">
                              {isStatusCol && val ? (
                                <Badge className={`${getStatusColor(val)} border px-2 py-0.5 text-[11px] font-semibold`}>
                                  {val}
                                </Badge>
                              ) : isAmStageRow && col === "quoteSent" ? (
                                <Badge
                                  variant="outline"
                                  className="bg-sky-50 text-sky-800 border-sky-200 font-mono font-semibold text-xs px-2 py-0.5"
                                >
                                  {Number(val || 0).toLocaleString()}
                                </Badge>
                              ) : isAmStageRow && col === "inTrial" ? (
                                <Badge
                                  variant="outline"
                                  className="bg-amber-50 text-amber-800 border-amber-200 font-mono font-semibold text-xs px-2 py-0.5"
                                >
                                  {Number(val || 0).toLocaleString()}
                                </Badge>
                              ) : isAmStageRow && col === "signed" ? (
                                <Badge
                                  variant="outline"
                                  className="bg-emerald-50 text-emerald-800 border-emerald-200 font-mono font-semibold text-xs px-2 py-0.5"
                                >
                                  {Number(val || 0).toLocaleString()}
                                </Badge>
                              ) : typeof val === "boolean" ? (
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-semibold ${
                                    val
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : "bg-slate-50 text-slate-500 border-slate-200"
                                  }`}
                                >
                                  {val ? "Yes" : "No"}
                                </Badge>
                              ) : typeof val === "number" ? (
                                <span className="font-mono font-semibold text-slate-900">
                                  {CURRENCY_FIELDS.has(col) ||
                                  (intent === "aggregate" &&
                                    col === "count" &&
                                    CURRENCY_FIELDS.has(spec?.aggregateField))
                                    ? `$${val.toLocaleString()}`
                                    : val.toLocaleString()}
                                </span>
                              ) : (
                                String(val ?? "-")
                              )}
                            </TableCell>
                          );
                        })}

                        {intent === "list" && (
                          <TableCell
                            className="py-2.5 text-right font-medium"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => openRecordPreview(row)}
                                aria-label="Preview record details"
                                className="h-7 w-7 p-0 text-slate-500 hover:text-[#095c7b] hover:bg-[#095c7b]/10 cursor-pointer"
                                title="Quick Preview"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => openTaskDialog(row)}
                                aria-label="Create task for record"
                                className="h-7 w-7 p-0 text-slate-500 hover:text-[#095c7b] hover:bg-[#095c7b]/10 cursor-pointer"
                                title="Create Task"
                              >
                                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 5. Suggested Follow-Up Chips */}
      {suggestedFollowUps && suggestedFollowUps.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-[#095c7b]" aria-hidden="true" /> Follow-up:
          </span>
          {suggestedFollowUps.map((prompt, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onFollowUpClick && onFollowUpClick(prompt)}
              className="text-xs bg-white hover:bg-[#095c7b]/10 text-slate-700 hover:text-[#095c7b] border border-slate-200 hover:border-[#095c7b]/30 px-2.5 py-1 rounded-full font-medium transition flex items-center gap-1 shadow-2xs cursor-pointer"
            >
              {prompt} &rarr;
            </button>
          ))}
        </div>
      )}

      {/* Dialog Modals */}
      <QuickTaskDialog
        isOpen={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        leadId={taskDefaultData.leadId}
        companyName={taskDefaultData.companyName}
        defaultTitle={taskDefaultData.defaultTitle}
      />

      <RecordPreviewDrawer
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        record={selectedRecord}
        collection={collection}
        onOpenTaskModal={(rec) => openTaskDialog(rec)}
      />
    </div>
  );
}
