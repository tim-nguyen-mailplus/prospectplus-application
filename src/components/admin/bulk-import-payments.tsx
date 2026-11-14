'use client';

import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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

type Step = 'upload' | 'map-preview' | 'importing' | 'complete';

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

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
  }).format(val || 0);

export function BulkImportPayments() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<Step>('upload');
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
  const [dryRunSummary, setDryRunSummary] = useState<DryRunSummary | null>(
    null
  );
  const [dryRunPreview, setDryRunPreview] = useState<DryRunPreviewRow[]>([]);
  const [unmatchedRows, setUnmatchedRows] = useState<UnmatchedRow[]>([]);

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
        setStep('map-preview');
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

  const runInBatches = async (dryRun: boolean) => {
    const BATCH_SIZE = 250;
    const results: any[] = [];
    for (let i = 0; i < normalizedPayments.length; i += BATCH_SIZE) {
      const slice = normalizedPayments.slice(i, i + BATCH_SIZE);
      results.push(await postPaymentImportBatch(slice, dryRun));
    }
    return results;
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
      const batchResults = await runInBatches(true);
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

      for (const json of batchResults) {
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
    setStep('importing');
    try {
      const batchResults = await runInBatches(false);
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

      for (const json of batchResults) {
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
      }

      setCommitSummary(aggSummary);
      setUnmatchedRows(allUnmatched);
      setStep('complete');
      toast({
        title: 'Customer Payments Imported',
        description: `Linked ${aggSummary.matchedRows} payments across ${aggSummary.uniqueInvoices} invoices.`,
      });
    } catch (err: any) {
      setStep('map-preview');
      toast({
        title: 'Import Failed',
        description: err.message || 'Failed to import customer payments.',
        variant: 'destructive',
      });
    }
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

  const handleReset = () => {
    setStep('upload');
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
      <Card className="bg-white border-slate-200 shadow-sm">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b]">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-lg font-bold text-slate-900">
                Bulk Import Customer Payments (CSV)
              </CardTitle>
              <CardDescription className="text-slate-600 mt-0.5">
                Import NetSuite customer payments into{' '}
                <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                  customer_payments
                </code>{' '}
                and link them automatically to customer invoices.
              </CardDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadTemplate}
            className="shrink-0"
          >
            <Download className="h-4 w-4 mr-2" />
            Sample CSV
          </Button>
        </CardHeader>

        <CardContent className="pt-6">
          {step === 'upload' && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileSelect(file);
              }}
              className="border-2 border-dashed border-slate-300 hover:border-[#095c7b] rounded-xl p-10 text-center transition-colors bg-slate-50/50"
            >
              <FileSpreadsheet className="h-10 w-10 text-[#095c7b] mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-800">
                Drop your NetSuite Customer Payments CSV here, or click to browse
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-xl mx-auto">
                Expected columns: Internal ID, Payment Internal ID, Payment Number,
                Payment Date, Payment Method, Amount Paid, Customer Internal ID,
                Company Name, Franchisee, Invoice Internal ID, Document Number
              </p>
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
              <Button
                className="mt-5 bg-[#095c7b] hover:bg-[#074861] text-white"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4 mr-2" />
                Select CSV File
              </Button>
            </div>
          )}

          {step === 'map-preview' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="bg-white">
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
                  <Button variant="ghost" size="sm" onClick={handleReset}>
                    <RotateCcw className="h-4 w-4 mr-1.5" />
                    Reset
                  </Button>
                  <Button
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
                    size="sm"
                    className="bg-[#095c7b] hover:bg-[#074861] text-white"
                    onClick={handleCommitImport}
                    disabled={
                      normalizedPayments.length === 0 || !dryRunSummary
                    }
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
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white"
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
                        <SelectTrigger className="w-44 h-8 text-xs">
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
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-lg border border-slate-200 bg-emerald-50/50">
                      <div className="text-xs text-slate-500">Matched Rows</div>
                      <div className="text-lg font-bold text-emerald-700">
                        {dryRunSummary.matchedRows} / {dryRunSummary.totalRows}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-white">
                      <div className="text-xs text-slate-500">
                        Total Amount Matched
                      </div>
                      <div className="text-lg font-bold text-slate-900">
                        {fmtCurrency(dryRunSummary.totalAmountMatched)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-white">
                      <div className="text-xs text-slate-500">
                        Invoices Marked Paid / Partial
                      </div>
                      <div className="text-lg font-bold text-[#095c7b]">
                        {dryRunSummary.willMarkPaidCount} /{' '}
                        {dryRunSummary.willMarkPartialCount}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-amber-50/40">
                      <div className="text-xs text-slate-500">Unmatched Rows</div>
                      <div className="text-lg font-bold text-amber-700">
                        {dryRunSummary.unmatchedRows}
                      </div>
                    </div>
                  </div>

                  {dryRunPreview.length > 0 && (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader className="bg-slate-50">
                          <TableRow>
                            <TableHead>Invoice</TableHead>
                            <TableHead>Company</TableHead>
                            <TableHead>Franchisee</TableHead>
                            <TableHead className="text-right">
                              Incoming
                            </TableHead>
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
                <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>
                      {unmatchedRows.length} payment row(s) could not be matched to
                      an existing invoice and will be skipped.
                    </span>
                  </div>
                  <Button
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
          )}

          {step === 'importing' && (
            <div className="py-12 text-center space-y-3">
              <Loader2 className="h-10 w-10 animate-spin text-[#095c7b] mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Importing customer payments & syncing invoices...
              </p>
              <p className="text-xs text-slate-500">
                Linking payments to invoices and updating eligible franchisee
                commission bills.
              </p>
            </div>
          )}

          {step === 'complete' && commitSummary && (
            <div className="space-y-5">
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

              <div className="flex flex-wrap items-center justify-end gap-2">
                {unmatchedRows.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadUnmatchedCsv}
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Export {unmatchedRows.length} Unmatched Rows
                  </Button>
                )}
                <Button
                  size="sm"
                  className="bg-[#095c7b] hover:bg-[#074861] text-white"
                  onClick={handleReset}
                >
                  Import Another CSV
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
