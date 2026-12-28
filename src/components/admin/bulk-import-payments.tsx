'use client';

import React, { useState, useRef, useMemo } from 'react';
import Papa from 'papaparse';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { getAuth } from 'firebase/auth';
import { app } from '@/lib/firebase';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import {
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  RotateCcw,
  Loader2,
  CreditCard,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Zap,
  Check,
} from 'lucide-react';
import {
  STANDARD_PAYMENT_FIELDS,
  PaymentStandardField,
  autoDetectPaymentColumnMappings,
  normalizePaymentCsvRows,
  generateSamplePaymentCsv,
  PaymentImportRow,
  SkippedPaymentRow,
} from '@/lib/payment-import-utils';

type Step = 1 | 2 | 3 | 4;

interface DryRunSummary {
  totalRows: number;
  matchedRows: number;
  unmatchedRows: number;
  uniqueInvoices: number;
  willMarkPaidCount: number;
  willMarkPartialCount: number;
  totalAmountMatched: number;
  durationSec?: number;
}

interface DryRunPreviewRow {
  invoiceDocId: string;
  documentNumber: string;
  companyName: string;
  franchiseeName: string;
  matchedBy: string;
  paymentCount: number;
  incomingAmount: number;
  invoiceTotal: number;
  amountPaidTotal: number;
  amountRemaining: number;
  newStatus: string;
  paidAt: string;
}

interface UnmatchedRow {
  rowIndex: number;
  paymentInternalId: string;
  paymentNumber: string;
  invoiceInternalId: string;
  invoiceDocumentNumber: string;
  companyName: string;
  amountPaid: number;
  reason: string;
}

interface ImportCommitSummary {
  totalRows: number;
  matchedRows: number;
  unmatchedRows: number;
  uniqueInvoices: number;
  markedPaidCount: number;
  markedPartialCount: number;
  totalAmountMatched: number;
  billsSyncedCount: number;
  billsSkippedCompanyOwnedCount: number;
}

interface UploadProgress {
  currentBatch: number;
  totalBatches: number;
  percent: number;
  rowsParsed: number;
  matchedCount: number;
  failedBatchesCount: number;
}

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
  }).format(val || 0);

const DRY_RUN_BATCH_SIZE = 500;
const DRY_RUN_CONCURRENCY = 4;
const COMMIT_BATCH_SIZE = 250;

export function BulkImportPayments() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef(false);

  const [step, setStep] = useState<Step>(1);
  const [fileName, setFileName] = useState<string>('');
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [mappings, setMappings] = useState<
    Record<string, PaymentStandardField | 'ignore'>
  >({});
  const [showMappings, setShowMappings] = useState(false);

  const [normalizedPayments, setNormalizedPayments] = useState<
    PaymentImportRow[]
  >([]);
  const [skippedRows, setSkippedRows] = useState<SkippedPaymentRow[]>([]);

  const [isDryRunning, setIsDryRunning] = useState(false);
  const [dryRunProgress, setDryRunProgress] = useState({
    completedBatches: 0,
    totalBatches: 0,
    percent: 0,
    rowsChecked: 0,
  });
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [dryRunSummary, setDryRunSummary] = useState<DryRunSummary | null>(
    null
  );
  const [dryRunPreview, setDryRunPreview] = useState<DryRunPreviewRow[]>([]);
  const [unmatchedRows, setUnmatchedRows] = useState<UnmatchedRow[]>([]);

  const [uploadProgress, setUploadProgress] = useState<UploadProgress>({
    currentBatch: 0,
    totalBatches: 0,
    percent: 0,
    rowsParsed: 0,
    matchedCount: 0,
    failedBatchesCount: 0,
  });

  const [commitSummary, setCommitSummary] =
    useState<ImportCommitSummary | null>(null);

  const mappedFieldCount = useMemo(
    () => Object.values(mappings).filter((v) => v !== 'ignore').length,
    [mappings]
  );

  const missingRequiredFields = useMemo(() => {
    const active = new Set(Object.values(mappings));
    return STANDARD_PAYMENT_FIELDS.filter((f) => f.required && !active.has(f.key));
  }, [mappings]);

  const handleDownloadTemplate = () => {
    const csv = generateSamplePaymentCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-customer-payments.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileSelect = (file: File) => {
    if (!file) return;
    setFileName(file.name);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const headers = results.meta.fields || [];
        const data = (results.data as Record<string, any>[]) || [];
        if (headers.length === 0 || data.length === 0) {
          toast({
            title: 'Empty or invalid CSV',
            description: 'The selected CSV file contains no headers or rows.',
            variant: 'destructive',
          });
          return;
        }
        const detected = autoDetectPaymentColumnMappings(headers);
        const { payments, skippedRows: skipped } = normalizePaymentCsvRows(
          data,
          detected
        );
        const active = new Set(Object.values(detected));
        const hasMissingReq = STANDARD_PAYMENT_FIELDS.some(
          (f) => f.required && !active.has(f.key)
        );
        setCsvHeaders(headers);
        setRawRows(data);
        setMappings(detected);
        setShowMappings(hasMissingReq);
        setNormalizedPayments(payments);
        setSkippedRows(skipped);
        setDryRunSummary(null);
        setDryRunPreview([]);
        setUnmatchedRows([]);
        setStep(2);
      },
      error: (err) => {
        toast({
          title: 'CSV Parse Error',
          description: err.message || 'Could not parse the uploaded CSV file.',
          variant: 'destructive',
        });
      },
    });
  };

  const handleMappingChange = (
    header: string,
    value: PaymentStandardField | 'ignore'
  ) => {
    const next = { ...mappings, [header]: value };
    setMappings(next);
    const { payments, skippedRows: skipped } = normalizePaymentCsvRows(
      rawRows,
      next
    );
    setNormalizedPayments(payments);
    setSkippedRows(skipped);
    setDryRunSummary(null);
    setDryRunPreview([]);
    setUnmatchedRows([]);
  };

  const postPaymentImportBatch = async (
    token: string,
    batchRows: PaymentImportRow[],
    dryRun: boolean
  ) => {
    const res = await fetch('/api/admin/payments/bulk-import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        rows: batchRows,
        dryRun,
        fileName: fileName || 'payments_import.csv',
      }),
    });

    const rawText = await res.text();
    let json: any = null;
    try {
      json = rawText ? JSON.parse(rawText) : null;
    } catch {
      if (res.status === 404) {
        throw new Error(
          'API route /api/admin/payments/bulk-import returned 404. Please redeploy or restart the server.'
        );
      }
      throw new Error(
        `Server returned HTTP ${res.status} (${res.statusText || 'non-JSON response'}). Check server logs for details.`
      );
    }

    if (!res.ok) {
      throw new Error(json?.error || `Request failed with HTTP ${res.status}`);
    }
    return json;
  };

  const runDryRunPreview = async () => {
    if (normalizedPayments.length === 0) {
      toast({
        title: 'No valid rows',
        description:
          'Ensure required columns (Invoice Internal ID / Document Number, Payment Date, Amount Paid) are mapped.',
        variant: 'destructive',
      });
      return;
    }

    const currentUser = getAuth(app).currentUser;
    if (!currentUser) {
      toast({
        title: 'Authentication required',
        description: 'Please sign in again before running preview.',
        variant: 'destructive',
      });
      return;
    }

    const startedAt = performance.now();
    const batches: PaymentImportRow[][] = [];
    for (let i = 0; i < normalizedPayments.length; i += DRY_RUN_BATCH_SIZE) {
      batches.push(normalizedPayments.slice(i, i + DRY_RUN_BATCH_SIZE));
    }

    setIsDryRunning(true);
    setDryRunProgress({
      completedBatches: 0,
      totalBatches: batches.length,
      percent: 0,
      rowsChecked: 0,
    });

    try {
      const token = await currentUser.getIdToken();
      const results: any[] = new Array(batches.length);
      let completedBatches = 0;
      let rowsChecked = 0;

      // Parallel worker pool for ultra-fast read-only dry run matching
      let nextIdx = 0;
      const worker = async () => {
        while (nextIdx < batches.length) {
          const idx = nextIdx++;
          const slice = batches[idx];
          const json = await postPaymentImportBatch(token, slice, true);
          results[idx] = json;
          completedBatches += 1;
          rowsChecked += slice.length;
          setDryRunProgress({
            completedBatches,
            totalBatches: batches.length,
            percent: Math.round((completedBatches / batches.length) * 100),
            rowsChecked,
          });
        }
      };

      const workers = Array.from(
        { length: Math.min(DRY_RUN_CONCURRENCY, batches.length) },
        () => worker()
      );
      await Promise.all(workers);

      const aggSummary: DryRunSummary = {
        totalRows: 0,
        matchedRows: 0,
        unmatchedRows: 0,
        uniqueInvoices: 0,
        willMarkPaidCount: 0,
        willMarkPartialCount: 0,
        totalAmountMatched: 0,
        durationSec: Number(((performance.now() - startedAt) / 1000).toFixed(1)),
      };
      const allPreview: DryRunPreviewRow[] = [];
      const allUnmatched: UnmatchedRow[] = [];

      for (const json of results) {
        const s = json?.summary || {};
        aggSummary.totalRows += Number(s.totalRows || 0);
        aggSummary.matchedRows += Number(s.matchedRows || 0);
        aggSummary.unmatchedRows += Number(s.unmatchedRows || 0);
        aggSummary.uniqueInvoices += Number(s.uniqueInvoices || 0);
        aggSummary.willMarkPaidCount += Number(s.willMarkPaidCount || 0);
        aggSummary.willMarkPartialCount += Number(s.willMarkPartialCount || 0);
        aggSummary.totalAmountMatched = Number(
          (aggSummary.totalAmountMatched + Number(s.totalAmountMatched || 0)).toFixed(2)
        );
        if (Array.isArray(json?.preview) && allPreview.length < 100) {
          allPreview.push(...json.preview.slice(0, 100 - allPreview.length));
        }
        if (Array.isArray(json?.unmatched)) {
          allUnmatched.push(...json.unmatched);
        }
      }

      setDryRunSummary(aggSummary);
      setDryRunPreview(allPreview);
      setUnmatchedRows(allUnmatched);
      toast({
        title: 'Dry Run Complete',
        description: `Matched ${aggSummary.matchedRows} of ${aggSummary.totalRows} rows in ${aggSummary.durationSec}s.`,
      });
    } catch (err: any) {
      toast({
        title: 'Preview Failed',
        description: err.message || 'Could not preview payment matching.',
        variant: 'destructive',
      });
    } finally {
      setIsDryRunning(false);
    }
  };

  const handleCommitImport = async () => {
    if (normalizedPayments.length === 0) return;

    const currentUser = getAuth(app).currentUser;
    if (!currentUser) {
      toast({
        title: 'Authentication required',
        description: 'Please sign in again before importing.',
        variant: 'destructive',
      });
      return;
    }

    const totalBatches = Math.ceil(normalizedPayments.length / COMMIT_BATCH_SIZE);
    abortRef.current = false;
    setIsProcessing(true);
    setStep(3);
    setUploadProgress({
      currentBatch: 0,
      totalBatches,
      percent: 0,
      rowsParsed: normalizedPayments.length,
      matchedCount: 0,
      failedBatchesCount: 0,
    });

    const aggSummary: ImportCommitSummary = {
      totalRows: 0,
      matchedRows: 0,
      unmatchedRows: 0,
      uniqueInvoices: 0,
      markedPaidCount: 0,
      markedPartialCount: 0,
      totalAmountMatched: 0,
      billsSyncedCount: 0,
      billsSkippedCompanyOwnedCount: 0,
    };
    const allUnmatched: UnmatchedRow[] = [];
    let failedBatches = 0;

    try {
      const token = await currentUser.getIdToken();
      for (let idx = 0; idx < totalBatches; idx++) {
        if (abortRef.current) break;

        const slice = normalizedPayments.slice(
          idx * COMMIT_BATCH_SIZE,
          (idx + 1) * COMMIT_BATCH_SIZE
        );

        try {
      const json = await postPaymentImportBatch(token, slice, false);
      if (json?.batchId) {
        setLastBatchId(json.batchId);
        setHistoryRefresh((k) => k + 1);
      }
          const s = json.summary || {};
          aggSummary.totalRows += Number(s.totalRows || 0);
          aggSummary.matchedRows += Number(s.matchedRows || 0);
          aggSummary.unmatchedRows += Number(s.unmatchedRows || 0);
          aggSummary.uniqueInvoices += Number(s.uniqueInvoices || 0);
          aggSummary.markedPaidCount += Number(s.markedPaidCount || 0);
          aggSummary.markedPartialCount += Number(s.markedPartialCount || 0);
          aggSummary.totalAmountMatched = Number(
            (aggSummary.totalAmountMatched + Number(s.totalAmountMatched || 0)).toFixed(2)
          );
          aggSummary.billsSyncedCount += Number(s.billsSyncedCount || 0);
          aggSummary.billsSkippedCompanyOwnedCount += Number(
            s.billsSkippedCompanyOwnedCount || 0
          );
          if (Array.isArray(json.unmatched)) {
            allUnmatched.push(...json.unmatched);
          }
        } catch (batchErr: any) {
          failedBatches += 1;
          toast({
            title: `Batch ${idx + 1} Failed`,
            description: batchErr?.message || 'Batch import failed.',
            variant: 'destructive',
          });
        }

        const completed = idx + 1;
        setUploadProgress({
          currentBatch: completed,
          totalBatches,
          percent: Math.round((completed / totalBatches) * 100),
          rowsParsed: normalizedPayments.length,
          matchedCount: aggSummary.matchedRows,
          failedBatchesCount: failedBatches,
        });
      }

      setCommitSummary(aggSummary);
      setUnmatchedRows(allUnmatched);
      setStep(4);
      toast({
        title: abortRef.current
          ? 'Payment Import Cancelled'
          : 'Customer Payments Imported',
        description: `Linked ${aggSummary.matchedRows} payments across ${aggSummary.uniqueInvoices} invoices.`,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancel = () => {
    abortRef.current = true;
  };

  const handleDownloadUnmatchedCsv = () => {
    if (unmatchedRows.length === 0) return;
    const csv = Papa.unparse(unmatchedRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'unmatched-customer-payments.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetAll = () => {
    setStep(1);
    setFileName('');
    setCsvHeaders([]);
    setRawRows([]);
    setMappings({});
    setShowMappings(false);
    setNormalizedPayments([]);
    setSkippedRows([]);
    setDryRunSummary(null);
    setDryRunPreview([]);
    setUnmatchedRows([]);
    setCommitSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const stepsMeta = [
    { num: 1, label: '1. Select File' },
    { num: 2, label: '2. Map & Preview' },
    { num: 3, label: '3. Processing' },
    { num: 4, label: '4. Summary Report' },
  ] as const;

  return (
    <div className="space-y-5">
      {/* HEADER */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b] shrink-0">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Bulk Import Customer Payments (CSV)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Import NetSuite customer payments into{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-[11px]">
                customer_payments
              </code>{' '}
              and link them automatically to customer invoices.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadTemplate}
            className="h-8 text-xs font-semibold gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            Sample CSV
          </Button>
          {step > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetAll}
              disabled={isProcessing}
              className="h-8 text-xs font-semibold gap-1.5 text-slate-600 hover:text-rose-600"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* STEP INDICATOR */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-bold">
        {stepsMeta.map((s) => {
          const isCompleted = step > s.num || (step === 4 && s.num === 4);
          const isActive = step === s.num;
          return (
            <div
              key={s.num}
              className={`px-3 py-2.5 rounded-xl border flex items-center justify-center gap-2 transition-colors ${
                isCompleted
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 shadow-xs'
                  : isActive
                  ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs ring-1 ring-[#095c7b]/20'
                  : 'bg-white/60 text-slate-400 border-slate-200'
              }`}
            >
              {isCompleted && (
                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              )}
              <span>{s.label}</span>
            </div>
          );
        })}
      </div>

      {/* STEP 1: FILE SELECTION */}
      {step === 1 && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) handleFileSelect(file);
          }}
          className="bg-white p-10 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#095c7b] transition-all text-center space-y-4 shadow-xs"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
            <Upload className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h4 className="text-sm font-bold text-slate-900">
              Drop your NetSuite Customer Payments CSV here, or browse
            </h4>
            <p className="text-xs text-slate-500 max-w-xl mx-auto leading-relaxed">
              Supports: <span className="font-medium text-slate-700">Internal ID</span>,{' '}
              <span className="font-medium text-slate-700">Payment Internal ID</span>,{' '}
              <span className="font-medium text-slate-700">Payment Number</span>,{' '}
              <span className="font-medium text-slate-700">Payment Date</span>,{' '}
              <span className="font-medium text-slate-700">Payment Method</span>,{' '}
              <span className="font-medium text-slate-700">Amount Paid</span>,{' '}
              <span className="font-medium text-slate-700">Customer Internal ID</span>,{' '}
              <span className="font-medium text-slate-700">Company Name</span>,{' '}
              <span className="font-medium text-slate-700">Franchisee</span>,{' '}
              <span className="font-medium text-slate-700">Invoice Internal ID</span>,{' '}
              <span className="font-medium text-slate-700">Document Number</span>
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileSelect(file);
            }}
          />
          <div className="pt-1">
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
            >
              <FileSpreadsheet className="h-4 w-4 mr-2" />
              Select CSV File
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: COLUMN MAPPING & LIVE PREVIEW */}
      {step === 2 && (
        <div className="space-y-5">
          {/* Action & Status Bar */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge
                  variant="outline"
                  className="bg-slate-50 font-mono text-[11px]"
                >
                  {fileName}
                </Badge>
                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 tabular-nums">
                  {normalizedPayments.length.toLocaleString()} Valid Rows
                </Badge>
                {skippedRows.length > 0 && (
                  <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 tabular-nums">
                    {skippedRows.length.toLocaleString()} Skipped (Validation)
                  </Badge>
                )}
                {missingRequiredFields.length === 0 ? (
                  <Badge
                    variant="outline"
                    className="bg-emerald-50/70 text-emerald-700 border-emerald-200"
                  >
                    <Check className="h-3 w-3 mr-1" />
                    {mappedFieldCount} Columns Auto-Mapped
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="bg-rose-50 text-rose-700 border-rose-200"
                  >
                    Missing: {missingRequiredFields.map((f) => f.label).join(', ')}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowMappings((v) => !v)}
                  className="h-9 text-xs font-semibold gap-1.5"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {showMappings ? 'Hide Mapping' : 'Edit Mapping'}
                  {showMappings ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={runDryRunPreview}
                  disabled={
                    isDryRunning ||
                    normalizedPayments.length === 0 ||
                    missingRequiredFields.length > 0
                  }
                  className="h-9 text-xs font-semibold border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                >
                  {isDryRunning ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Zap className="h-4 w-4 mr-2" />
                  )}
                  {isDryRunning ? 'Matching...' : 'Dry Run Match Preview'}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="h-9 text-xs font-semibold bg-[#095c7b] hover:bg-[#074861] text-white"
                  onClick={handleCommitImport}
                  disabled={
                    isDryRunning ||
                    normalizedPayments.length === 0 ||
                    !dryRunSummary ||
                    dryRunSummary.matchedRows === 0
                  }
                >
                  Import {(dryRunSummary?.matchedRows ?? 0).toLocaleString()} Matched
                  <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                </Button>
              </div>
            </div>

            {/* Parallel Dry Run Progress */}
            {isDryRunning && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />
                    Matching payments against Firestore invoices (parallel batches)...
                  </span>
                  <span className="font-mono tabular-nums text-[#095c7b]">
                    {dryRunProgress.completedBatches}/{dryRunProgress.totalBatches}{' '}
                    batches · {dryRunProgress.percent}%
                  </span>
                </div>
                <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#095c7b] h-full rounded-full transition-all duration-200"
                    style={{ width: `${dryRunProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Collapsible Column Mapping Grid */}
            {showMappings && (
              <div className="pt-3 border-t border-slate-100">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                  CSV Column Mappings
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {csvHeaders.map((header) => (
                    <div
                      key={header}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50/70"
                    >
                      <span
                        className="text-xs font-medium text-slate-700 truncate"
                        title={header}
                      >
                        {header}
                      </span>
                      <Select
                        value={mappings[header] || 'ignore'}
                        onValueChange={(val) =>
                          handleMappingChange(
                            header,
                            val as PaymentStandardField | 'ignore'
                          )
                        }
                      >
                        <SelectTrigger className="w-44 h-8 text-xs bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ignore">Ignore column</SelectItem>
                          {STANDARD_PAYMENT_FIELDS.map((f) => (
                            <SelectItem key={f.key} value={f.key}>
                              {f.label}
                              {f.required ? ' *' : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Dry Run Results Card */}
          {dryRunSummary && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Dry Run Match Summary
                </h4>
                {dryRunSummary.durationSec !== undefined && (
                  <Badge
                    variant="outline"
                    className="text-[11px] font-mono text-slate-600 bg-slate-50"
                  >
                    Matched in {dryRunSummary.durationSec}s
                  </Badge>
                )}
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
                  <div className="text-xs font-medium text-emerald-800">
                    Matched Rows
                  </div>
                  <div className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                    {dryRunSummary.matchedRows.toLocaleString()} /{' '}
                    {dryRunSummary.totalRows.toLocaleString()}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
                  <div className="text-xs font-medium text-slate-600">
                    Total Amount Matched
                  </div>
                  <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {fmtCurrency(dryRunSummary.totalAmountMatched)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
                  <div className="text-xs font-medium text-slate-600">
                    Invoices Paid / Partial
                  </div>
                  <div className="text-xl font-bold text-[#095c7b] font-mono tabular-nums mt-0.5">
                    {dryRunSummary.willMarkPaidCount.toLocaleString()} /{' '}
                    {dryRunSummary.willMarkPartialCount.toLocaleString()}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/50">
                  <div className="text-xs font-medium text-amber-800">
                    Unmatched Rows
                  </div>
                  <div className="text-xl font-bold text-amber-700 font-mono tabular-nums mt-0.5">
                    {dryRunSummary.unmatchedRows.toLocaleString()}
                  </div>
                </div>
              </div>

              <Tabs defaultValue="matched" className="w-full">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <TabsList>
                    <TabsTrigger value="matched" className="text-xs">
                      Matched Preview ({dryRunPreview.length}
                      {dryRunSummary.uniqueInvoices > dryRunPreview.length ? '+' : ''})
                    </TabsTrigger>
                    <TabsTrigger value="unmatched" className="text-xs">
                      Unmatched ({unmatchedRows.length})
                    </TabsTrigger>
                    {skippedRows.length > 0 && (
                      <TabsTrigger value="skipped" className="text-xs">
                        Skipped Validation ({skippedRows.length})
                      </TabsTrigger>
                    )}
                  </TabsList>

                  {unmatchedRows.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadUnmatchedCsv}
                      className="h-8 text-xs"
                    >
                      <Download className="h-3.5 w-3.5 mr-1.5" />
                      Download Unmatched CSV
                    </Button>
                  )}
                </div>

                <TabsContent value="matched">
                  {dryRunPreview.length > 0 ? (
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50">
                          <TableRow>
                            <TableHead>Invoice</TableHead>
                            <TableHead>Company</TableHead>
                            <TableHead>Franchisee</TableHead>
                            <TableHead className="text-right">Incoming</TableHead>
                            <TableHead className="text-right">
                              Total Paid / Inv
                            </TableHead>
                            <TableHead>New Status</TableHead>
                            <TableHead>Paid Date</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {dryRunPreview.slice(0, 50).map((row) => (
                            <TableRow key={row.invoiceDocId}>
                              <TableCell className="font-mono text-xs font-medium">
                                {row.documentNumber}
                              </TableCell>
                              <TableCell className="text-xs">
                                {row.companyName || '—'}
                              </TableCell>
                              <TableCell className="text-xs">
                                {row.franchiseeName || '—'}
                              </TableCell>
                              <TableCell className="text-right text-xs font-mono tabular-nums font-medium">
                                {fmtCurrency(row.incomingAmount)}
                              </TableCell>
                              <TableCell className="text-right text-xs font-mono tabular-nums">
                                {fmtCurrency(row.amountPaidTotal)} /{' '}
                                {fmtCurrency(row.invoiceTotal)}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant="outline"
                                  className={
                                    row.newStatus === 'Paid'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }
                                >
                                  {row.newStatus}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs font-mono text-slate-600">
                                {row.paidAt}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      No matched invoices to preview.
                    </p>
                  )}
                </TabsContent>

                <TabsContent value="unmatched">
                  {unmatchedRows.length > 0 ? (
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50">
                          <TableRow>
                            <TableHead>CSV Row</TableHead>
                            <TableHead>Payment #</TableHead>
                            <TableHead>Invoice Internal ID</TableHead>
                            <TableHead>Doc Number</TableHead>
                            <TableHead>Company</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                            <TableHead>Reason</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {unmatchedRows.slice(0, 50).map((row) => (
                            <TableRow key={`${row.rowIndex}-${row.invoiceInternalId}`}>
                              <TableCell className="font-mono text-xs">
                                #{row.rowIndex}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {row.paymentNumber || '—'}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {row.invoiceInternalId || '—'}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {row.invoiceDocumentNumber || '—'}
                              </TableCell>
                              <TableCell className="text-xs">
                                {row.companyName || '—'}
                              </TableCell>
                              <TableCell className="text-right font-mono tabular-nums text-xs">
                                {fmtCurrency(row.amountPaid)}
                              </TableCell>
                              <TableCell className="text-xs text-amber-800">
                                {row.reason}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <p className="text-xs text-emerald-700 py-4 text-center font-medium">
                      All payment rows matched an existing invoice.
                    </p>
                  )}
                </TabsContent>

                {skippedRows.length > 0 && (
                  <TabsContent value="skipped">
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50">
                          <TableRow>
                            <TableHead>CSV Row</TableHead>
                            <TableHead>Payment #</TableHead>
                            <TableHead>Doc Number</TableHead>
                            <TableHead>Validation Reason</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {skippedRows.slice(0, 50).map((r) => (
                            <TableRow key={r.rowIndex}>
                              <TableCell className="font-mono text-xs">
                                #{r.rowIndex}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {r.paymentNumber || '—'}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {r.invoiceDocumentNumber || '—'}
                              </TableCell>
                              <TableCell className="text-xs text-amber-800">
                                {r.reason}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </TabsContent>
                )}
              </Tabs>
            </div>
          )}
        </div>
      )}

      {/* STEP 3: PROCESSING / UPLOAD PROGRESS */}
      {step === 3 && (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-xs space-y-6 text-center max-w-xl mx-auto">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#095c7b]" />
          </div>

          <div className="space-y-1">
            <h4 className="text-base font-bold text-slate-900">
              Importing Customer Payments...
            </h4>
            <p className="text-xs text-slate-500">
              Streaming batch {uploadProgress.currentBatch} of{' '}
              {uploadProgress.totalBatches} to database
            </p>
          </div>

          <div className="space-y-2">
            <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
              <div
                className="bg-[#095c7b] h-full rounded-full transition-all duration-300"
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
            <div className="flex justify-between text-xs font-bold text-slate-600 tabular-nums">
              <span>{uploadProgress.percent}% Completed</span>
              <span>{uploadProgress.matchedCount} Payments Linked</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 text-left">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Rows Parsed
              </span>
              <p className="text-lg font-black text-slate-900 font-mono tabular-nums">
                {uploadProgress.rowsParsed.toLocaleString()}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Total Batches
              </span>
              <p className="text-lg font-black text-slate-900 font-mono tabular-nums">
                {uploadProgress.totalBatches}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCancel}
            className="text-xs text-rose-600 hover:bg-rose-50 border-rose-200 font-bold"
          >
            Cancel Remaining Batches
          </Button>
        </div>
      )}

      {/* STEP 4: SUMMARY REPORT */}
      {step === 4 && commitSummary && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
            <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-bold text-emerald-900">
                Customer Payment Import Complete
              </h4>
              <p className="text-xs text-emerald-800 mt-1">
                Linked {commitSummary.matchedRows.toLocaleString()} payment(s)
                totaling {fmtCurrency(commitSummary.totalAmountMatched)} across{' '}
                {commitSummary.uniqueInvoices.toLocaleString()} invoice(s).
                Marked {commitSummary.markedPaidCount.toLocaleString()} invoice(s)
                Paid and {commitSummary.markedPartialCount.toLocaleString()}{' '}
                Partially Paid. Synced{' '}
                {commitSummary.billsSyncedCount.toLocaleString()} franchisee
                bill(s) (skipped{' '}
                {commitSummary.billsSkippedCompanyOwnedCount.toLocaleString()}{' '}
                company-owned).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Payments Linked</div>
              <div className="text-lg font-bold text-emerald-700 font-mono tabular-nums">
                {commitSummary.matchedRows.toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Total Linked Amount</div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {fmtCurrency(commitSummary.totalAmountMatched)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Bills Synced</div>
              <div className="text-lg font-bold text-[#095c7b] font-mono tabular-nums">
                {commitSummary.billsSyncedCount.toLocaleString()}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Unmatched Rows</div>
              <div className="text-lg font-bold text-amber-700 font-mono tabular-nums">
                {commitSummary.unmatchedRows.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {unmatchedRows.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadUnmatchedCsv}
              >
                <Download className="h-4 w-4 mr-2" />
                Export {unmatchedRows.length} Unmatched Rows
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="bg-[#095c7b] hover:bg-[#074861] text-white"
              onClick={resetAll}
            >
              Import Another CSV
            </Button>
          </div>
        </div>
      )}

      <ImportHistoryCard
        importType="payments"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="payments"
        compact
      />
    </div>
  );
}
