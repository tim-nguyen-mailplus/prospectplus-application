'use client';

import React, { useState, useRef, useMemo } from 'react';
import Papa from 'papaparse';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import {
  Loader2,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Download,
  Upload,
  FileSpreadsheet,
  ArrowRight,
  RotateCcw,
  Sparkles,
  Ban,
  SlidersHorizontal,
  TableProperties,
  Receipt,
  FileCheck,
  Building,
  DollarSign,
  Calculator,
  Link as LinkIcon,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  RefreshCw,
  XCircle,
  Info
} from 'lucide-react';
import {
  GroupedBillImportPayload,
  groupCsvRowsIntoBills,
  autoDetectBillColumnMappings,
  STANDARD_BILL_FIELDS,
  BillColumnMapping,
  generateSampleBillCSV
} from '@/lib/bill-import-helper';
import {
  FailedBatchRecord,
  parseResponseError,
  parseNetworkError
} from '@/lib/import-error-helper';

interface UnmatchedInvoiceRecord {
  billDocumentNumber: string;
  invoiceDocumentNumber: string;
  franchiseeName: string;
  reason: string;
}

interface ImportSummary {
  totalProcessedRows: number;
  totalBillsCompiled: number;
  totalImported: number;
  totalUpdated: number;
  totalLinked: number;
  unmatchedInvoices: UnmatchedInvoiceRecord[];
  failedBatches: FailedBatchRecord<GroupedBillImportPayload>[];
}

export function BulkImportBills() {
  const { userProfile } = useAuth();
  const { toast } = useToast();

  // Workflow step: 1 = File selection, 2 = Column mapping & preview, 3 = Uploading, 4 = Complete
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // File state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [rawSampleRows, setRawSampleRows] = useState<any[]>([]);

  // Column mapping state
  const [columnMappings, setColumnMappings] = useState<Record<string, string>>({});

  // Upload progress state
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [uploadProgress, setUploadProgress] = useState<{
    currentBatch: number;
    totalBatches: number;
    percent: number;
    rowsParsed: number;
    billsCount: number;
    failedBatchesCount: number;
  }>({
    currentBatch: 0,
    totalBatches: 0,
    percent: 0,
    rowsParsed: 0,
    billsCount: 0,
    failedBatchesCount: 0
  });

  // Retry state for failed batches
  const [isRetryingFailed, setIsRetryingFailed] = useState(false);
  const [retryProgress, setRetryProgress] = useState<{
    currentBatch: number;
    totalBatches: number;
    percent: number;
  }>({
    currentBatch: 0,
    totalBatches: 0,
    percent: 0
  });
  const [expandedFailedBatches, setExpandedFailedBatches] = useState<Record<number, boolean>>({});

  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const abortControllerRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Required database fields check
  const requiredFields = useMemo(
    () => STANDARD_BILL_FIELDS.filter((f) => f.required),
    []
  );

  const missingRequiredMappings = useMemo(() => {
    return requiredFields.filter((f) => !columnMappings[f.key]);
  }, [columnMappings, requiredFields]);

  const allRequiredMapped = missingRequiredMappings.length === 0;

  // Preview bills compiled from sample rows using current mapping
  const previewBills = useMemo(() => {
    if (rawSampleRows.length === 0 || !allRequiredMapped) return [];
    try {
      const grouped = groupCsvRowsIntoBills(rawSampleRows, columnMappings as BillColumnMapping);
      return grouped.slice(0, 3);
    } catch {
      return [];
    }
  }, [rawSampleRows, columnMappings, allRequiredMapped]);

  const downloadSampleCSV = () => {
    const csvContent = generateSampleBillCSV();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'sample_franchisee_bills.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadUnmatchedCSV = () => {
    if (!summary || summary.unmatchedInvoices.length === 0) return;

    const headers = [
      'Bill Document Number',
      'Invoice Document Number',
      'Franchisee Name',
      'Reason'
    ];
    const rows = summary.unmatchedInvoices.map((item) => [
      `"${(item.billDocumentNumber || '').replace(/"/g, '""')}"`,
      `"${(item.invoiceDocumentNumber || '').replace(/"/g, '""')}"`,
      `"${(item.franchiseeName || '').replace(/"/g, '""')}"`,
      `"${(item.reason || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'unmatched_bills_report.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadFailedBatchesCSV = () => {
    if (!summary || !summary.failedBatches || summary.failedBatches.length === 0) return;

    const headers = [
      'Batch Number',
      'HTTP Status',
      'Error Message',
      'Error Cause / Diagnosis',
      'Bill Document Number',
      'Linked Invoice Document Number',
      'Customer ID',
      'Franchisee Name',
      'Bill Subtotal Ex GST',
      'GST Total',
      'Total Inc GST'
    ];

    const rows: string[][] = [];
    for (const fb of summary.failedBatches) {
      for (const bill of fb.items) {
        rows.push([
          `"Batch ${fb.batchNumber} of ${fb.totalBatches}"`,
          `"${fb.statusCode || 'N/A'}"`,
          `"${(fb.errorMessage || '').replace(/"/g, '""')}"`,
          `"${(fb.errorCause || '').replace(/"/g, '""')}"`,
          `"${(bill.billDocumentNumber || '').replace(/"/g, '""')}"`,
          `"${(bill.invoiceDocumentNumber || '').replace(/"/g, '""')}"`,
          `"${(bill.customerInternalId || '').replace(/"/g, '""')}"`,
          `"${(bill.franchiseeName || '').replace(/"/g, '""')}"`,
          `"${bill.subtotalExGst || 0}"`,
          `"${bill.gstTotal || 0}"`,
          `"${bill.totalIncGst || 0}"`
        ]);
      }
    }

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'failed_import_bills_with_diagnostics.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRetryFailedBatches = async () => {
    if (!summary || !summary.failedBatches || summary.failedBatches.length === 0 || isRetryingFailed) return;

    setIsRetryingFailed(true);
    const failedToRetry = [...summary.failedBatches];
    setRetryProgress({ currentBatch: 0, totalBatches: failedToRetry.length, percent: 0 });

    let newlyImported = 0;
    let newlyUpdated = 0;
    let newlyLinked = 0;
    const newUnmatched: UnmatchedInvoiceRecord[] = [];
    const stillFailed: FailedBatchRecord<GroupedBillImportPayload>[] = [];

    for (let i = 0; i < failedToRetry.length; i++) {
      const fb = failedToRetry[i];
      let success = false;
      let batchResult: any = null;
      let lastError: { message: string; cause: string; statusCode?: number } | null = null;

      const MAX_ATTEMPTS = 2;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          const response = await authFetch('/api/admin/bills/bulk-import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bills: fb.items,
              fileName: selectedFile?.name || 'bills_import.csv',
            })
          });

          if (response.ok) {
            batchResult = await response.json();
            if (batchResult?.batchId) {
              setLastBatchId(batchResult.batchId);
              setHistoryRefresh((k) => k + 1);
            }
            success = true;
            break;
          } else {
            lastError = await parseResponseError(response, fb.batchNumber, fb.totalBatches, 'bills');
            if (response.status >= 400 && response.status < 500 && response.status !== 429) {
              break;
            }
            if (attempt < MAX_ATTEMPTS) {
              await new Promise((res) => setTimeout(res, 1500));
            }
          }
        } catch (err: any) {
          lastError = parseNetworkError(err, fb.batchNumber, fb.totalBatches);
          if (attempt < MAX_ATTEMPTS) {
            await new Promise((res) => setTimeout(res, 1500));
          }
        }
      }

      if (success && batchResult) {
        newlyImported += batchResult.totalImported || 0;
        newlyUpdated += batchResult.totalUpdated || 0;
        newlyLinked += batchResult.totalLinked || 0;
        if (Array.isArray(batchResult.unmatchedInvoices)) {
          newUnmatched.push(...batchResult.unmatchedInvoices);
        }
      } else {
        stillFailed.push({
          ...fb,
          statusCode: lastError?.statusCode,
          errorMessage: lastError?.message || fb.errorMessage,
          errorCause: lastError?.cause || fb.errorCause
        });
      }

      const currentNum = i + 1;
      setRetryProgress({
        currentBatch: currentNum,
        totalBatches: failedToRetry.length,
        percent: Math.round((currentNum / failedToRetry.length) * 100)
      });
    }

    setSummary((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        totalImported: prev.totalImported + newlyImported,
        totalUpdated: prev.totalUpdated + newlyUpdated,
        totalLinked: prev.totalLinked + newlyLinked,
        unmatchedInvoices: [...prev.unmatchedInvoices, ...newUnmatched],
        failedBatches: stillFailed
      };
    });

    setIsRetryingFailed(false);

    const recoveredCount = failedToRetry.length - stillFailed.length;
    if (stillFailed.length === 0) {
      toast({
        title: 'All Failed Batches Successfully Imported',
        description: `Successfully re-processed and saved all ${recoveredCount} failed batch(es).`
      });
    } else if (recoveredCount > 0) {
      toast({
        title: 'Partial Retry Success',
        description: `Imported ${recoveredCount} batch(es). ${stillFailed.length} batch(es) still encountered errors.`
      });
    } else {
      toast({
        variant: 'destructive',
        title: 'Retry Failed',
        description: `Unable to import the ${stillFailed.length} failed batch(es). Review diagnostic causes below.`
      });
    }
  };

  const handleCancel = () => {
    abortControllerRef.current = true;
    setIsProcessing(false);
    toast({
      title: 'Import Cancelled',
      description: 'The import process was stopped. Completed batches remain saved in database.'
    });
  };

  // Step 1: Handle Initial File Selection & Parse Headers
  const handleFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const target = event.target;
    const file = target.files?.[0];
    if (!file) return;

    setSelectedFile(file);

    Papa.parse(file, {
      header: true,
      preview: 100,
      skipEmptyLines: true,
      complete: (results) => {
        let detectedHeaders = (results.meta.fields || []).map((h) => h.trim());
        if (detectedHeaders.length === 0 && Array.isArray(results.data) && results.data.length > 0) {
          detectedHeaders = Object.keys(results.data[0] || {}).map((h) => h.trim());
        }
        setCsvHeaders(detectedHeaders);
        setRawSampleRows((results.data as any[]) || []);

        // Auto-detect mappings based on standard aliases
        const initialMapping = autoDetectBillColumnMappings(detectedHeaders);
        setColumnMappings(initialMapping);

        setStep(2);
        toast({
          title: 'CSV File Analyzed',
          description: `Detected ${detectedHeaders.length} columns. Review the field mapping below.`
        });
      },
      error: (err) => {
        console.error('Failed to parse CSV preview:', err);
        toast({
          variant: 'destructive',
          title: 'File Read Error',
          description: err.message || 'Failed to read headers from the CSV file.'
        });
      }
    });
  };

  const handleMappingChange = (fieldKey: string, selectedHeader: string) => {
    setColumnMappings((prev) => {
      const next = { ...prev };
      if (!selectedHeader || selectedHeader === '__none__' || selectedHeader === '__auto__') {
        delete next[fieldKey];
      } else {
        next[fieldKey] = selectedHeader;
      }
      return next;
    });
  };

  // Step 3: Run Full Chunked Import
  const executeImport = () => {
    if (!selectedFile) return;
    if (!allRequiredMapped) {
      toast({
        variant: 'destructive',
        title: 'Missing Required Columns',
        description: `Please map: ${missingRequiredMappings.map((m) => m.label).join(', ')}`
      });
      return;
    }

    setIsProcessing(true);
    setStep(3);
    setSummary(null);
    abortControllerRef.current = false;

    toast({
      title: 'Starting Bills Import',
      description: 'Parsing CSV, grouping bills, and linking with customer invoices...'
    });

    const parsedRawRows: any[] = [];
    let rowCount = 0;

    Papa.parse(selectedFile, {
      header: true,
      skipEmptyLines: true,
      chunk: (results) => {
        if (abortControllerRef.current) return;
        rowCount += results.data.length;
        parsedRawRows.push(...(results.data as any[]));
        setUploadProgress((prev) => ({
          ...prev,
          rowsParsed: rowCount
        }));
      },
      error: (error) => {
        console.error('CSV Parsing error:', error);
        toast({
          variant: 'destructive',
          title: 'CSV Read Error',
          description: error.message || 'Failed to read the selected CSV file.'
        });
        setIsProcessing(false);
        setStep(2);
      },
      complete: async () => {
        if (abortControllerRef.current) {
          setIsProcessing(false);
          setStep(2);
          return;
        }

        try {
          // 1. Group CSV rows into consolidated bills using user's column mapping
          const groupedBills = groupCsvRowsIntoBills(
            parsedRawRows,
            columnMappings as BillColumnMapping
          );

          if (groupedBills.length === 0) {
            toast({
              variant: 'destructive',
              title: 'No Valid Bills Found',
              description: 'The CSV file does not contain valid bill rows.'
            });
            setIsProcessing(false);
            setStep(2);
            return;
          }

          // 2. Chunk grouped bills into batches of 150 bills
          const BATCH_SIZE = 150;
          const batches: GroupedBillImportPayload[][] = [];
          for (let i = 0; i < groupedBills.length; i += BATCH_SIZE) {
            batches.push(groupedBills.slice(i, i + BATCH_SIZE));
          }

          setUploadProgress({
            currentBatch: 0,
            totalBatches: batches.length,
            percent: 0,
            rowsParsed: rowCount,
            billsCount: groupedBills.length,
            failedBatchesCount: 0
          });

          let totalImported = 0;
          let totalUpdated = 0;
          let totalLinked = 0;
          const allUnmatched: UnmatchedInvoiceRecord[] = [];
          const failedBatchesList: FailedBatchRecord<GroupedBillImportPayload>[] = [];

          // 3. Sequentially upload batches with automatic retry & fault-tolerant continuation
          for (let b = 0; b < batches.length; b++) {
            if (abortControllerRef.current) break;

            const currentBatchBills = batches[b];
            const currentBatchNum = b + 1;
            let batchSuccess = false;
            let batchResult: any = null;
            let lastError: { message: string; cause: string; statusCode?: number } | null = null;

            const MAX_ATTEMPTS = 2;
            for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
              if (abortControllerRef.current) break;

              try {
                const response = await authFetch('/api/admin/bills/bulk-import', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    bills: currentBatchBills,
                    fileName: selectedFile?.name || 'bills_import.csv',
                  })
                });

                if (response.ok) {
                  batchResult = await response.json();
                  if (batchResult?.batchId) {
                    setLastBatchId(batchResult.batchId);
                    setHistoryRefresh((k) => k + 1);
                  }
                  batchSuccess = true;
                  break;
                } else {
                  lastError = await parseResponseError(response, currentBatchNum, batches.length, 'bills');
                  // Do not retry 4xx client errors (except 429 rate limit)
                  if (response.status >= 400 && response.status < 500 && response.status !== 429) {
                    break;
                  }
                  if (attempt < MAX_ATTEMPTS && !abortControllerRef.current) {
                    await new Promise((res) => setTimeout(res, 1500));
                  }
                }
              } catch (err: any) {
                if (abortControllerRef.current) break;
                lastError = parseNetworkError(err, currentBatchNum, batches.length);
                if (attempt < MAX_ATTEMPTS && !abortControllerRef.current) {
                  await new Promise((res) => setTimeout(res, 1500));
                }
              }
            }

            if (batchSuccess && batchResult) {
              totalImported += batchResult.totalImported || 0;
              totalUpdated += batchResult.totalUpdated || 0;
              totalLinked += batchResult.totalLinked || 0;
              if (Array.isArray(batchResult.unmatchedInvoices)) {
                allUnmatched.push(...batchResult.unmatchedInvoices);
              }
            } else if (!abortControllerRef.current) {
              // Record failure cause and details, continue with next batch
              failedBatchesList.push({
                batchNumber: currentBatchNum,
                totalBatches: batches.length,
                itemCount: currentBatchBills.length,
                items: currentBatchBills,
                statusCode: lastError?.statusCode,
                errorMessage: lastError?.message || `Failed to import batch ${currentBatchNum} of ${batches.length}`,
                errorCause: lastError?.cause || 'An unexpected error prevented this batch from importing.',
                timestamp: new Date().toISOString()
              });
            }

            const progressPercent = Math.round((currentBatchNum / batches.length) * 100);

            setUploadProgress((prev) => ({
              ...prev,
              currentBatch: currentBatchNum,
              percent: progressPercent,
              failedBatchesCount: failedBatchesList.length
            }));
          }

          setSummary({
            totalProcessedRows: rowCount,
            totalBillsCompiled: groupedBills.length,
            totalImported,
            totalUpdated,
            totalLinked,
            unmatchedInvoices: allUnmatched,
            failedBatches: failedBatchesList
          });

          setStep(4);
          setIsProcessing(false);

          if (failedBatchesList.length === 0) {
            toast({
              title: 'Bills Import Complete',
              description: `Successfully imported ${totalImported} bills and linked ${totalLinked} invoices.`
            });
          } else if (totalImported > 0 || totalUpdated > 0) {
            toast({
              variant: 'destructive',
              title: 'Import Completed with Issues',
              description: `Imported ${totalImported + totalUpdated} bills, but ${failedBatchesList.length} batch(es) failed. Review cause and details below.`
            });
          } else {
            toast({
              variant: 'destructive',
              title: 'Import Encountered Errors',
              description: `All ${failedBatchesList.length} batch(es) failed to import. Review diagnostic causes below.`
            });
          }
        } catch (err: any) {
          console.error('Import processing failed:', err);
          toast({
            variant: 'destructive',
            title: 'Import Processing Error',
            description: err.message || 'An unexpected error occurred during CSV import.'
          });
          setIsProcessing(false);
          setStep(2);
        }
      }
    });
  };

  const resetAll = () => {
    setStep(1);
    setSelectedFile(null);
    setCsvHeaders([]);
    setRawSampleRows([]);
    setColumnMappings({});
    setSummary(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER WIZARD BAR */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-[#095c7b]" />
            <h3 className="font-bold text-slate-900 text-base">Bulk Import Franchisee Bills (CSV)</h3>
            <Badge className="bg-[#095c7b] text-white text-[10px] font-bold">Vendor Bills &amp; Invoice Linker</Badge>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Import NetSuite or standard CSV franchisee bills and automatically link them with customer invoices in the database.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={downloadSampleCSV}
            className="h-8 text-xs font-semibold gap-1.5 bg-white border-slate-300 text-slate-700 hover:text-[#095c7b]"
          >
            <Download className="h-3.5 w-3.5 text-[#095c7b]" />
            Download Sample CSV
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
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-bold">
        <div className={`p-2.5 rounded-lg border ${step >= 1 ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
          1. Select File
        </div>
        <div className={`p-2.5 rounded-lg border ${step >= 2 ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
          2. Map &amp; Preview
        </div>
        <div className={`p-2.5 rounded-lg border ${step >= 3 ? 'bg-white border-[#095c7b] text-[#095c7b] shadow-xs' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
          3. Processing
        </div>
        <div className={`p-2.5 rounded-lg border ${step >= 4 ? 'bg-white border-emerald-600 text-emerald-700 shadow-xs' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
          4. Summary Report
        </div>
      </div>

      {/* STEP 1: FILE SELECTION */}
      {step === 1 && (
        <div className="bg-white p-8 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#095c7b] transition-all text-center space-y-4 shadow-xs">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
            <Upload className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h4 className="text-base font-bold text-slate-900">Upload Franchisee Bills CSV</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Select a CSV file containing vendor bill document numbers, linked invoice numbers, franchisee names, and commission amounts.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <input
              type="file"
              ref={fileInputRef}
              accept=".csv"
              onChange={handleFileSelected}
              className="hidden"
              id="bills-csv-file-input"
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs gap-2 h-10 px-5 shadow-xs cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Choose CSV File
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={downloadSampleCSV}
              className="bg-white border-slate-300 text-slate-700 text-xs font-semibold gap-1.5 h-10 px-4"
            >
              <Download className="h-4 w-4 text-[#095c7b]" />
              Download Sample CSV
            </Button>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-center gap-6 text-[11px] text-slate-500">
            <span>✓ Multi-line and summary bills supported</span>
            <span>✓ Auto-links to Customer Invoices</span>
            <span>✓ Real-time GST calculation</span>
          </div>
        </div>
      )}

      {/* STEP 2: COLUMN MAPPING & LIVE PREVIEW */}
      {step === 2 && (
        <div className="space-y-6">
          {/* Mapping Controls */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#095c7b]" />
                <h4 className="text-sm font-bold text-slate-900">Map CSV Columns to Bill Fields</h4>
              </div>
              <Badge
                variant={allRequiredMapped ? 'default' : 'destructive'}
                className={allRequiredMapped ? 'bg-emerald-600 text-white text-[10px]' : 'text-[10px]'}
              >
                {allRequiredMapped ? 'All Mandatory Columns Mapped' : `${missingRequiredMappings.length} Mandatory Unmapped`}
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {STANDARD_BILL_FIELDS.map((field) => {
                const isMapped = Boolean(columnMappings[field.key]);
                const isRequired = field.required;
                const isCalculated = Boolean(field.isCalculated);

                let cardStyle = 'border-slate-200 bg-slate-50/50';
                if (isRequired && !isMapped) {
                  cardStyle = 'border-rose-200 bg-rose-50/30';
                } else if (isMapped) {
                  cardStyle = 'border-emerald-200 bg-emerald-50/20';
                } else if (isCalculated) {
                  cardStyle = 'border-teal-200 bg-teal-50/30';
                }

                return (
                  <div
                    key={field.key}
                    className={`p-3 rounded-xl border ${cardStyle} space-y-1.5`}
                  >
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1">
                        {field.label}
                        {isRequired && <span className="text-rose-600">*</span>}
                      </label>
                      {isMapped ? (
                        <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded border border-emerald-200/50">
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                          <span>Mapped</span>
                        </div>
                      ) : isCalculated ? (
                        <div className="flex items-center gap-1 text-[10px] font-bold text-teal-800 bg-teal-100/80 px-1.5 py-0.5 rounded border border-teal-300/70 shadow-2xs">
                          <Calculator className="h-3 w-3 text-teal-700" />
                          <span>Auto-calculated</span>
                        </div>
                      ) : isRequired ? (
                        <div className="flex items-center gap-1 text-[10px] font-semibold text-rose-700 bg-rose-100/70 px-1.5 py-0.5 rounded border border-rose-200/50">
                          <AlertTriangle className="h-3 w-3 text-rose-500" />
                          <span>Required</span>
                        </div>
                      ) : null}
                    </div>

                    <Select
                      value={columnMappings[field.key] || (isCalculated ? '__auto__' : '__none__')}
                      onValueChange={(val) => handleMappingChange(field.key, val)}
                    >
                      <SelectTrigger className={`h-8 text-xs bg-white ${isCalculated && !isMapped ? 'border-teal-300 font-semibold text-teal-800' : ''}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {isCalculated ? (
                          <SelectItem value="__auto__" className="text-xs font-bold text-teal-700">
                            ⚡ {field.calculatedDefaultLabel || 'Auto-calculated'}
                          </SelectItem>
                        ) : (
                          <SelectItem value="__none__" className="text-slate-400">
                            -- Not Mapped --
                          </SelectItem>
                        )}
                        {isCalculated && (
                          <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                            Or override with CSV column:
                          </div>
                        )}
                        {csvHeaders.map((hdr) => (
                          <SelectItem key={hdr} value={hdr} className="text-xs">
                            {hdr}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <p className={`text-[10px] ${isCalculated && !isMapped ? 'text-teal-700 font-medium' : 'text-slate-500'} truncate`} title={field.description}>
                      {isCalculated && !isMapped ? `⚡ ${field.description}` : field.description}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetAll}
                className="text-xs font-semibold"
              >
                Back to File Selection
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={!allRequiredMapped}
                onClick={executeImport}
                className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold gap-1.5 h-9 px-5 shadow-xs cursor-pointer"
              >
                Start Import &amp; Link Invoices
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Live 3-Record Preview */}
          {previewBills.length > 0 && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TableProperties className="h-4 w-4 text-[#095c7b]" />
                  <h4 className="text-sm font-bold text-slate-900">Live 3-Record Compilation Preview</h4>
                </div>
                <Badge variant="outline" className="text-[10px] text-slate-600 bg-slate-50">
                  Sample Preview
                </Badge>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="text-xs font-bold">Bill Document #</TableHead>
                      <TableHead className="text-xs font-bold">Linked Invoice #</TableHead>
                      <TableHead className="text-xs font-bold">Franchisee Name</TableHead>
                      <TableHead className="text-xs font-bold">Bill Date</TableHead>
                      <TableHead className="text-xs font-bold text-right">Subtotal (Ex GST)</TableHead>
                      <TableHead className="text-xs font-bold text-right">GST Amount</TableHead>
                      <TableHead className="text-xs font-bold text-right">Total (Inc GST)</TableHead>
                      <TableHead className="text-xs font-bold text-center">Lines</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewBills.map((b, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="font-mono text-xs font-bold text-slate-900">
                          {b.billDocumentNumber}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-bold text-[#095c7b]">
                          {b.invoiceDocumentNumber || '—'}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-slate-700">
                          {b.franchiseeName || '—'}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {b.billDate || '—'}
                        </TableCell>
                        <TableCell className="text-xs text-right font-semibold text-slate-900">
                          ${b.subtotalExGst.toFixed(2)}
                        </TableCell>
                        <TableCell className="text-xs text-right font-medium text-slate-600">
                          ${b.gstTotal.toFixed(2)}
                        </TableCell>
                        <TableCell className="text-xs text-right font-bold text-emerald-700">
                          ${b.totalIncGst.toFixed(2)}
                        </TableCell>
                        <TableCell className="text-xs text-center font-bold text-slate-600">
                          {b.lineItems.length}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Detailed Line Items Breakdown for First Preview Bill */}
              {previewBills[0]?.lineItems && previewBills[0].lineItems.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Line Items Parsed from Memo (Bill #{previewBills[0].billDocumentNumber}):
                    </span>
                    <Badge variant="outline" className="text-[10px] text-[#095c7b] bg-sky-50 border-sky-200">
                      Memo Parser Active
                    </Badge>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead className="text-[11px] font-bold">#</TableHead>
                          <TableHead className="text-[11px] font-bold">Service Item (from Memo)</TableHead>
                          <TableHead className="text-[11px] font-bold text-center">Qty</TableHead>
                          <TableHead className="text-[11px] font-bold text-right">Customer Rate (100%)</TableHead>
                          <TableHead className="text-[11px] font-bold text-right">Customer Total</TableHead>
                          <TableHead className="text-[11px] font-bold text-right">Franchisee Rate</TableHead>
                          <TableHead className="text-[11px] font-bold text-right">Amount (Gross) Ex GST</TableHead>
                          <TableHead className="text-[11px] font-bold text-right">Head Office Margin</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {previewBills[0].lineItems.map((li, lidx) => (
                          <TableRow key={lidx}>
                            <TableCell className="text-[11px] font-mono text-slate-500">{lidx + 1}</TableCell>
                            <TableCell className="text-xs font-bold text-slate-900">{li.itemName}</TableCell>
                            <TableCell className="text-xs text-center font-semibold text-slate-700">{li.qty}</TableCell>
                            <TableCell className="text-xs text-right font-medium text-slate-600">
                              ${li.customerUnitRate.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-xs text-right font-medium text-slate-600">
                              ${li.customerLineTotalExGst.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-xs text-right font-semibold text-[#095c7b]">
                              ${li.rate.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-xs text-right font-bold text-emerald-700">
                              ${li.amount.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-xs text-right font-medium text-amber-700">
                              ${(li.franchisorRetainedExGst || 0).toFixed(2)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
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
            <h4 className="text-base font-bold text-slate-900">Importing Franchisee Bills...</h4>
            <p className="text-xs text-slate-500">
              Streaming batch {uploadProgress.currentBatch} of {uploadProgress.totalBatches} to database
            </p>
          </div>

          {/* Progress Bar */}
          <div className="space-y-2">
            <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
              <div
                className="bg-[#095c7b] h-full rounded-full transition-all duration-300"
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
            <div className="flex justify-between text-xs font-bold text-slate-600">
              <span>{uploadProgress.percent}% Completed</span>
              <span>{uploadProgress.billsCount} Bills Grouped</span>
            </div>
          </div>

          {uploadProgress.failedBatchesCount > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium text-left flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Continuing through batch failures:</span> {uploadProgress.failedBatchesCount} batch(es) encountered errors and were logged. The import process is continuing with remaining batches, and full diagnostic details with retry options will be available at completion.
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pt-2 text-left">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Rows Parsed</span>
              <p className="text-lg font-black text-slate-900">{uploadProgress.rowsParsed}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Batches</span>
              <p className="text-lg font-black text-slate-900">{uploadProgress.totalBatches}</p>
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
      {step === 4 && summary && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-slate-900">Franchisee Bills Import Complete</h4>
                <p className="text-xs text-slate-500">
                  Processed {summary.totalProcessedRows} CSV rows into {summary.totalBillsCompiled} vendor bills.
                </p>
              </div>
            </div>

            {/* KPI Cards */}
            <div className={`grid grid-cols-1 sm:grid-cols-2 ${summary.failedBatches && summary.failedBatches.length > 0 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-3 pt-2`}>
              <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">New Bills</span>
                <p className="text-2xl font-black text-emerald-900">{summary.totalImported}</p>
                <span className="text-[11px] text-emerald-700">Created in database</span>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800">Existing Updated</span>
                <p className="text-2xl font-black text-amber-900">{summary.totalUpdated}</p>
                <span className="text-[11px] text-amber-700">Amounts &amp; lines updated</span>
              </div>

              <div className="p-4 rounded-xl bg-sky-50/50 border border-sky-200 space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-sky-800">Invoices Linked</span>
                <p className="text-2xl font-black text-sky-900">{summary.totalLinked}</p>
                <span className="text-[11px] text-sky-700">Patched with bill details</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">CSV Rows Parsed</span>
                <p className="text-2xl font-black text-slate-900">{summary.totalProcessedRows}</p>
                <span className="text-[11px] text-slate-500">Total lines in CSV</span>
              </div>

              <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-200 space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-800">Unmatched Invoices</span>
                <p className="text-2xl font-black text-rose-900">{summary.unmatchedInvoices.length}</p>
                <span className="text-[11px] text-rose-700">Invoices not found in CRM</span>
              </div>

              {summary.failedBatches && summary.failedBatches.length > 0 && (
                <div className="p-4 rounded-xl bg-rose-100/70 border-2 border-rose-300 space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-rose-900 flex items-center gap-1">
                    <XCircle className="h-3.5 w-3.5 text-rose-700" />
                    Failed Batches
                  </span>
                  <p className="text-2xl font-black text-rose-900">{summary.failedBatches.length}</p>
                  <span className="text-[11px] text-rose-800 font-semibold">
                    {summary.failedBatches.reduce((acc, f) => acc + f.itemCount, 0)} bills affected
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <Button
                type="button"
                onClick={resetAll}
                className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs gap-2 h-9 shadow-xs"
              >
                <RotateCcw className="h-4 w-4" />
                Import Another Bills File
              </Button>

              <div className="flex items-center gap-2">
                {summary.failedBatches && summary.failedBatches.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={downloadFailedBatchesCSV}
                    className="bg-white border-rose-300 text-rose-800 hover:bg-rose-50 text-xs font-semibold gap-1.5 h-9"
                  >
                    <Download className="h-4 w-4 text-rose-600" />
                    Export Failed Bills CSV ({summary.failedBatches.reduce((acc, f) => acc + f.itemCount, 0)})
                  </Button>
                )}

                {summary.unmatchedInvoices.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={downloadUnmatchedCSV}
                    className="bg-white border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold gap-1.5 h-9"
                  >
                    <Download className="h-4 w-4" />
                    Download Unmatched Invoices Report ({summary.unmatchedInvoices.length})
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* FAILED BATCHES & ROOT CAUSE DIAGNOSIS SECTION */}
          {summary.failedBatches && summary.failedBatches.length > 0 && (
            <div className="bg-white p-5 rounded-2xl border-2 border-rose-200 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rose-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-rose-100 text-rose-700">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      Failed Batches &amp; Error Diagnosis
                      <Badge variant="destructive" className="text-[10px] font-bold">
                        {summary.failedBatches.length} {summary.failedBatches.length === 1 ? 'Batch' : 'Batches'} Failed
                      </Badge>
                    </h4>
                    <p className="text-xs text-slate-500">
                      The import continued with subsequent batches. Review the diagnostic cause for each failure below, or retry them directly.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleRetryFailedBatches}
                    disabled={isRetryingFailed}
                    className="h-8 text-xs font-bold gap-1.5 bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100 hover:text-rose-900 shadow-xs cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isRetryingFailed ? 'animate-spin' : ''}`} />
                    {isRetryingFailed
                      ? `Retrying (${retryProgress.currentBatch}/${retryProgress.totalBatches})...`
                      : `Retry Failed Batches (${summary.failedBatches.length})`}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={downloadFailedBatchesCSV}
                    className="h-8 text-xs font-semibold gap-1.5 bg-white border-slate-300 text-slate-700 hover:bg-slate-50 shadow-xs"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-600" />
                    Download Failed Bills CSV
                  </Button>
                </div>
              </div>

              {/* Retry Progress Indicator */}
              {isRetryingFailed && (
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-sky-900">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-700" />
                      Retrying Failed Batches ({retryProgress.currentBatch} of {retryProgress.totalBatches})...
                    </span>
                    <span>{retryProgress.percent}%</span>
                  </div>
                  <div className="w-full bg-sky-200 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-sky-600 h-full rounded-full transition-all duration-300"
                      style={{ width: `${retryProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Batches Accordion / Cards */}
              <div className="space-y-3">
                {summary.failedBatches.map((fb, idx) => {
                  const isExpanded = expandedFailedBatches[idx] !== false;
                  const sampleBills = fb.items.slice(0, 5);

                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-rose-200 bg-rose-50/20 overflow-hidden text-left"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedFailedBatches((prev) => ({
                            ...prev,
                            [idx]: !isExpanded
                          }))
                        }
                        className="w-full p-3.5 bg-rose-50/60 hover:bg-rose-100/50 flex items-center justify-between transition-colors text-left"
                      >
                        <div className="flex items-center gap-3">
                          <Badge className="bg-rose-600 text-white font-mono text-[10px] font-bold">
                            Batch {fb.batchNumber} of {fb.totalBatches}
                          </Badge>
                          <span className="text-xs font-bold text-slate-900">
                            {fb.itemCount} Bills in Batch
                          </span>
                          {fb.statusCode && (
                            <Badge variant="outline" className="text-[10px] font-mono border-rose-300 text-rose-800 bg-rose-100/50">
                              HTTP {fb.statusCode}
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
                          <span>{isExpanded ? 'Hide Details' : 'View Cause & Bills'}</span>
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="p-4 space-y-3 border-t border-rose-100 bg-white">
                          {/* Diagnostic Cause (Why) */}
                          <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 space-y-1">
                            <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 flex items-center gap-1">
                              <AlertCircle className="h-3.5 w-3.5 text-amber-700" />
                              Diagnostic Cause &amp; Why It Occurred:
                            </span>
                            <p className="text-xs text-amber-950 font-medium leading-relaxed">
                              {fb.errorCause}
                            </p>
                          </div>

                          {/* Raw Server Message */}
                          <div className="text-xs space-y-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              Server Error Message:
                            </span>
                            <p className="font-mono text-[11px] bg-slate-50 p-2 rounded border border-slate-200 text-slate-800 break-all">
                              {fb.errorMessage}
                            </p>
                          </div>

                          {/* Sample Bills Affected */}
                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                Sample Bills in this Batch ({fb.items.length} total):
                              </span>
                              <span className="text-[10px] text-slate-500">Showing first {sampleBills.length}</span>
                            </div>

                            <div className="overflow-x-auto rounded-lg border border-slate-200">
                              <Table>
                                <TableHeader className="bg-slate-50">
                                  <TableRow>
                                    <TableHead className="text-[10px] font-bold">Bill Document #</TableHead>
                                    <TableHead className="text-[10px] font-bold">Linked Invoice #</TableHead>
                                    <TableHead className="text-[10px] font-bold">Customer ID</TableHead>
                                    <TableHead className="text-[10px] font-bold">Franchisee</TableHead>
                                    <TableHead className="text-[10px] font-bold text-right">Amount Ex GST</TableHead>
                                    <TableHead className="text-[10px] font-bold text-right">Total Inc GST</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {sampleBills.map((bItem, bIdx) => (
                                    <TableRow key={bIdx}>
                                      <TableCell className="font-mono text-xs font-bold text-slate-900">
                                        {bItem.billDocumentNumber || '—'}
                                      </TableCell>
                                      <TableCell className="font-mono text-xs font-semibold text-[#095c7b]">
                                        {bItem.invoiceDocumentNumber || '—'}
                                      </TableCell>
                                      <TableCell className="text-xs font-mono text-slate-600">
                                        {bItem.customerInternalId || '—'}
                                      </TableCell>
                                      <TableCell className="text-xs text-slate-700 font-medium">
                                        {bItem.franchiseeName || '—'}
                                      </TableCell>
                                      <TableCell className="text-xs text-right font-medium text-slate-700">
                                        ${Number(bItem.subtotalExGst || 0).toFixed(2)}
                                      </TableCell>
                                      <TableCell className="text-xs text-right font-bold text-slate-900">
                                        ${Number(bItem.totalIncGst || 0).toFixed(2)}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Unmatched Invoices Reconciliation Table */}
          {summary.unmatchedInvoices.length > 0 && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                  <h4 className="text-sm font-bold text-slate-900">Unmatched Invoices Reconciliation</h4>
                </div>
                <Badge variant="outline" className="text-[10px] text-rose-700 bg-rose-50 border-rose-200">
                  {summary.unmatchedInvoices.length} Unmatched
                </Badge>
              </div>

              <p className="text-xs text-slate-500">
                These bills were parsed from the CSV, but the corresponding customer invoice document could not be located in Firestore.
              </p>

              <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-72 overflow-y-auto">
                <Table>
                  <TableHeader className="bg-slate-50 sticky top-0">
                    <TableRow>
                      <TableHead className="text-xs font-bold">Bill Document #</TableHead>
                      <TableHead className="text-xs font-bold">Invoice Document #</TableHead>
                      <TableHead className="text-xs font-bold">Franchisee</TableHead>
                      <TableHead className="text-xs font-bold">Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.unmatchedInvoices.slice(0, 50).map((un, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="font-mono text-xs font-bold text-slate-900">
                          {un.billDocumentNumber}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-bold text-rose-700">
                          {un.invoiceDocumentNumber}
                        </TableCell>
                        <TableCell className="text-xs text-slate-700 font-medium">
                          {un.franchiseeName || '—'}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {un.reason}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {summary.unmatchedInvoices.length > 50 && (
                <p className="text-[11px] text-slate-400 text-center">
                  Showing first 50 unmatched records. Click &quot;Download Unmatched Invoices Report&quot; above to view all.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <ImportHistoryCard
        importType="bills"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="bills"
        compact
      />
    </div>
  );
}

