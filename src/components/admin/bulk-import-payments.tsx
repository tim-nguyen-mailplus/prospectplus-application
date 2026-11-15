'use client';

import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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

const BATCH_SIZE = 250;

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

  const [normalizedPayments, setNormalizedPayments] = useState<
    PaymentImportRow[]
  >([]);
  const [skippedRows, setSkippedRows] = useState<SkippedPaymentRow[]>([]);

  const [isDryRunning, setIsDryRunning] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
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
        setCsvHeaders(headers);
        setRawRows(data);
        setMappings(detected);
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
    batchRows: PaymentImportRow[],
    dryRun: boolean
  ) => {
    const currentUser = getAuth(app).currentUser;
    if (!currentUser) {
      throw new Error('Please sign in again before running payment import.');
    }
    const token = await currentUser.getIdToken();
    const res = await fetch('/api/admin/payments/bulk-import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        rows: batchRows,
        dryRun,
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

    setIsDryRunning(true);
    try {
      const aggSummary: DryRunSummary = {
        totalRows: 0,
        matchedRows: 0,
        unmatchedRows: 0,
        uniqueInvoices: 0,
        willMarkPaidCount: 0,
        willMarkPartialCount: 0,
        totalAmountMatched: 0,
      };
      const allPreview: DryRunPreviewRow[] = [];
      const allUnmatched: UnmatchedRow[] = [];

      for (let i = 0; i < normalizedPayments.length; i += BATCH_SIZE) {
        const slice = normalizedPayments.slice(i, i + BATCH_SIZE);
        const json = await postPaymentImportBatch(slice, true);
        const s = json.summary || {};
        aggSummary.totalRows += Number(s.totalRows || 0);
        aggSummary.matchedRows += Number(s.matchedRows || 0);
        aggSummary.unmatchedRows += Number(s.unmatchedRows || 0);
        aggSummary.uniqueInvoices += Number(s.uniqueInvoices || 0);
        aggSummary.willMarkPaidCount += Number(s.willMarkPaidCount || 0);
        aggSummary.willMarkPartialCount += Number(s.willMarkPartialCount || 0);
        aggSummary.totalAmountMatched = Number(
          (aggSummary.totalAmountMatched + Number(s.totalAmountMatched || 0)).toFixed(2)
        );
        if (Array.isArray(json.preview) && allPreview.length < 100) {
          allPreview.push(...json.preview.slice(0, 100 - allPreview.length));
        }
        if (Array.isArray(json.unmatched)) {
          allUnmatched.push(...json.unmatched);
        }
      }

      setDryRunSummary(aggSummary);
      setDryRunPreview(allPreview);
      setUnmatchedRows(allUnmatched);
      toast({
        title: 'Dry Run Complete',
        description: `Matched ${aggSummary.matchedRows} of ${aggSummary.totalRows} payment rows across ${aggSummary.uniqueInvoices} invoices.`,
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

    const totalBatches = Math.ceil(normalizedPayments.length / BATCH_SIZE);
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
      for (let idx = 0; idx < totalBatches; idx++) {
        if (abortRef.current) break;

        const slice = normalizedPayments.slice(
          idx * BATCH_SIZE,
          (idx + 1) * BATCH_SIZE
        );

        try {
          const json = await postPaymentImportBatch(slice, false);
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
    setNormalizedPayments([]);
    setSkippedRows([]);
    setDryRunSummary(null);
    setDryRunPreview([]);
    setUnmatchedRows([]);
    setCommitSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Bulk Import Customer Payments (CSV)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Import NetSuite customer payments into{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">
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

      {/* STEP INDICATOR (Matches Invoices & Bills Importers) */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-bold">
        <div
          className={`p-2.5 rounded-lg border ${
            step >= 1
              ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs'
              : 'bg-slate-100 text-slate-400 border-slate-200'
          }`}
        >
          1. Select File
        </div>
        <div
          className={`p-2.5 rounded-lg border ${
            step >= 2
              ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs'
              : 'bg-slate-100 text-slate-400 border-slate-200'
          }`}
        >
          2. Map &amp; Preview
        </div>
        <div
          className={`p-2.5 rounded-lg border ${
            step >= 3
              ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs'
              : 'bg-slate-100 text-slate-400 border-slate-200'
          }`}
        >
          3. Processing
        </div>
        <div
          className={`p-2.5 rounded-lg border ${
            step >= 4
              ? 'bg-white border-emerald-600 text-emerald-700 shadow-xs'
              : 'bg-slate-100 text-slate-400 border-slate-200'
          }`}
        >
          4. Summary Report
        </div>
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
          className="bg-white p-8 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#095c7b] transition-all text-center space-y-4 shadow-xs"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
            <Upload className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-slate-900">
              Drop your NetSuite Customer Payments CSV here, or browse
            </h4>
            <p className="text-xs text-slate-500 max-w-xl mx-auto">
              Expected columns: Internal ID, Payment Internal ID, Payment Number,
              Payment Date, Payment Method, Amount Paid, Customer Internal ID,
              Company Name, Franchisee, Invoice Internal ID, Document Number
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
          <div className="pt-2">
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
        <div className="space-y-6">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="bg-slate-50">
                  {fileName}
                </Badge>
                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                  {normalizedPayments.length} Valid Rows
                </Badge>
                {skippedRows.length > 0 && (
                  <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                    {skippedRows.length} Skipped (Validation)
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={runDryRunPreview}
                  disabled={isDryRunning || normalizedPayments.length === 0}
                >
                  {isDryRunning ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <ArrowRight className="h-4 w-4 mr-2" />
                  )}
                  Dry Run Match Preview
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#095c7b] hover:bg-[#074861] text-white"
                  onClick={handleCommitImport}
                  disabled={normalizedPayments.length === 0 || !dryRunSummary}
                >
                  Import {dryRunSummary?.matchedRows ?? 0} Matched Payments
                </Button>
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-slate-800 mb-2">
                Column Mappings
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {csvHeaders.map((header) => (
                  <div
                    key={header}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/50"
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

            {dryRunSummary && (
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl border border-slate-200 bg-emerald-50/50">
                    <div className="text-xs text-slate-500">Matched Rows</div>
                    <div className="text-lg font-bold text-emerald-700">
                      {dryRunSummary.matchedRows} / {dryRunSummary.totalRows}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <div className="text-xs text-slate-500">
                      Total Amount Matched
                    </div>
                    <div className="text-lg font-bold text-slate-900">
                      {fmtCurrency(dryRunSummary.totalAmountMatched)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <div className="text-xs text-slate-500">
                      Invoices Marked Paid / Partial
                    </div>
                    <div className="text-lg font-bold text-[#095c7b]">
                      {dryRunSummary.willMarkPaidCount} /{' '}
                      {dryRunSummary.willMarkPartialCount}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-amber-50/40">
                    <div className="text-xs text-slate-500">Unmatched Rows</div>
                    <div className="text-lg font-bold text-amber-700">
                      {dryRunSummary.unmatchedRows}
                    </div>
                  </div>
                </div>

                {dryRunPreview.length > 0 && (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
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
                        {dryRunPreview.slice(0, 25).map((row) => (
                          <TableRow key={row.invoiceDocId}>
                            <TableCell className="font-mono text-xs">
                              {row.documentNumber}
                            </TableCell>
                            <TableCell className="text-xs">
                              {row.companyName || '—'}
                            </TableCell>
                            <TableCell className="text-xs">
                              {row.franchiseeName || '—'}
                            </TableCell>
                            <TableCell className="text-right text-xs font-medium">
                              {fmtCurrency(row.incomingAmount)}
                            </TableCell>
                            <TableCell className="text-right text-xs">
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
                            <TableCell className="text-xs text-slate-600">
                              {row.paidAt}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            )}

            {unmatchedRows.length > 0 && (
              <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    {unmatchedRows.length} payment row(s) could not be matched to
                    an existing invoice and will be skipped.
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadUnmatchedCsv}
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Download Unmatched CSV
                </Button>
              </div>
            )}
          </div>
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
            <div className="flex justify-between text-xs font-bold text-slate-600">
              <span>{uploadProgress.percent}% Completed</span>
              <span>{uploadProgress.matchedCount} Payments Linked</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 text-left">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Rows Parsed
              </span>
              <p className="text-lg font-black text-slate-900">
                {uploadProgress.rowsParsed}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Total Batches
              </span>
              <p className="text-lg font-black text-slate-900">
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
                Linked {commitSummary.matchedRows} payment(s) totaling{' '}
                {fmtCurrency(commitSummary.totalAmountMatched)} across{' '}
                {commitSummary.uniqueInvoices} invoice(s). Marked{' '}
                {commitSummary.markedPaidCount} invoice(s) Paid and{' '}
                {commitSummary.markedPartialCount} Partially Paid. Synced{' '}
                {commitSummary.billsSyncedCount} franchisee bill(s) (skipped{' '}
                {commitSummary.billsSkippedCompanyOwnedCount} company-owned).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Payments Linked</div>
              <div className="text-lg font-bold text-emerald-700">
                {commitSummary.matchedRows}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Total Linked Amount</div>
              <div className="text-lg font-bold text-slate-900">
                {fmtCurrency(commitSummary.totalAmountMatched)}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Bills Synced</div>
              <div className="text-lg font-bold text-[#095c7b]">
                {commitSummary.billsSyncedCount}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50">
              <div className="text-xs text-slate-500">Unmatched Rows</div>
              <div className="text-lg font-bold text-amber-700">
                {commitSummary.unmatchedRows}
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
    </div>
  );
}
