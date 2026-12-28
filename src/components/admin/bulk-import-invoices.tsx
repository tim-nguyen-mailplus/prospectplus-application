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
  ChevronDown,
  ChevronUp,
  ChevronRight,
  FileText,
  Receipt,
  Clock,
  Layers,
  AlertCircle,
  RefreshCw,
  XCircle,
  Info
} from 'lucide-react';
import {
  GroupedInvoiceImportPayload,
  groupCsvRowsIntoInvoices,
  autoDetectColumnMappings,
  STANDARD_INVOICE_FIELDS,
  InvoiceColumnMapping,
  createInvoiceHeaderTransformer
} from '@/lib/invoice-import-helper';
import {
  FailedBatchRecord,
  parseResponseError,
  parseNetworkError
} from '@/lib/import-error-helper';

interface SkippedRecord {
  customerInternalId: string;
  documentNumber?: string;
  reason: string;
}

interface ImportSummary {
  totalProcessedRows: number;
  totalInvoicesCompiled: number;
  totalImported: number;
  totalUpdated: number;
  totalPaid: number;
  totalVoided: number;
  totalOpen: number;
  skippedCompanies: SkippedRecord[];
  failedBatches: FailedBatchRecord<GroupedInvoiceImportPayload>[];
}

export function BulkImportInvoices() {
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
    invoicesCount: number;
    failedBatchesCount: number;
  }>({
    currentBatch: 0,
    totalBatches: 0,
    percent: 0,
    rowsParsed: 0,
    invoicesCount: 0,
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
  const [expandedInvoiceIdxs, setExpandedInvoiceIdxs] = useState<Record<number, boolean>>({ 0: true });
  const abortControllerRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Required database fields check
  const requiredFields = useMemo(
    () => STANDARD_INVOICE_FIELDS.filter((f) => f.required),
    []
  );

  const missingRequiredMappings = useMemo(() => {
    return requiredFields.filter((f) => !columnMappings[f.key]);
  }, [columnMappings, requiredFields]);

  const allRequiredMapped = missingRequiredMappings.length === 0;

  // Preview invoices compiled from the sample rows using current mapping
  const previewInvoices = useMemo(() => {
    if (rawSampleRows.length === 0 || !allRequiredMapped) return [];
    try {
      const grouped = groupCsvRowsIntoInvoices(rawSampleRows, columnMappings as InvoiceColumnMapping);
      return grouped.slice(0, 3);
    } catch {
      return [];
    }
  }, [rawSampleRows, columnMappings, allRequiredMapped]);

  const downloadSampleCSV = () => {
    const headers = [
      'Customer Internal ID',
      'ID',
      'Company Name',
      'Franchisee',
      'Company Status',
      'Invoice Internal ID',
      'Last Invoice Date',
      'Due Date',
      'Paid Date',
      'Document Number',
      'Invoice Type',
      'Item',
      'Item Details',
      'Item Rate',
      'Quantity',
      'Tax Item',
      'Amount',
      'Invoice Status'
    ];

    const sampleRows = [
      [
        '411787',
        '71157875',
        'Icon Cancer Centre Greenslopes',
        'South Bank',
        'CUSTOMER-Signed',
        '5271068',
        '31/12/2025',
        '15/01/2026',
        '10/01/2026',
        'INV1307228',
        '- None -',
        'Account Admin Fee',
        'Standard monthly processing',
        '9.00',
        '1',
        'GST',
        '9.00',
        'Paid In Full'
      ],
      [
        '411787',
        '71157875',
        'Icon Cancer Centre Greenslopes',
        'South Bank',
        'CUSTOMER-Signed',
        '5271068',
        '31/12/2025',
        '15/01/2026',
        '10/01/2026',
        'INV1307228',
        '- None -',
        'Express Banking',
        'Mon-Thu scheduled banking collection',
        '43.50',
        '4',
        'GST',
        '174.00',
        'Paid In Full'
      ],
      [
        '411787',
        '71157875',
        'Icon Cancer Centre Greenslopes',
        'South Bank',
        'CUSTOMER-Signed',
        '5271068',
        '31/12/2025',
        '15/01/2026',
        '10/01/2026',
        'INV1307228',
        '- None -',
        'Fuel Surcharge',
        '11.11% on monthly services',
        '22.88',
        '1',
        'GST',
        '22.88',
        'Paid In Full'
      ]
    ];

    const csvContent = [
      headers.join(','),
      ...sampleRows.map((row) => row.map((val) => `"${val.replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'sample_invoices_with_line_items.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadSkippedRecordsCSV = () => {
    if (!summary || summary.skippedCompanies.length === 0) return;

    const headers = ['Customer Internal ID', 'Document Number', 'Reason for Skipping'];
    const rows = summary.skippedCompanies.map((item) => [
      `"${(item.customerInternalId || '').replace(/"/g, '""')}"`,
      `"${(item.documentNumber || '').replace(/"/g, '""')}"`,
      `"${(item.reason || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'skipped_invoices_report.csv');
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
      'Customer Internal ID',
      'Invoice Document Number',
      'Transaction Date',
      'Due Date',
      'Subtotal Ex GST',
      'GST Total',
      'Total Inc GST',
      'Status'
    ];

    const rows: string[][] = [];
    for (const fb of summary.failedBatches) {
      for (const inv of fb.items) {
        rows.push([
          `"Batch ${fb.batchNumber} of ${fb.totalBatches}"`,
          `"${fb.statusCode || 'N/A'}"`,
          `"${(fb.errorMessage || '').replace(/"/g, '""')}"`,
          `"${(fb.errorCause || '').replace(/"/g, '""')}"`,
          `"${(inv.customerInternalId || '').replace(/"/g, '""')}"`,
          `"${(inv.documentNumber || '').replace(/"/g, '""')}"`,
          `"${(inv.invoiceDate || inv.rawDate || '').replace(/"/g, '""')}"`,
          `"${(inv.dueDate || '').replace(/"/g, '""')}"`,
          `"${inv.subtotalExGst || 0}"`,
          `"${inv.gstTotal || 0}"`,
          `"${inv.invoiceTotal || 0}"`,
          `"${(inv.invoiceStatus || '').replace(/"/g, '""')}"`
        ]);
      }
    }

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'failed_import_invoices_with_diagnostics.csv');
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
    let newlyPaid = 0;
    let newlyVoided = 0;
    let newlyOpen = 0;
    const newSkipped: SkippedRecord[] = [];
    const stillFailed: FailedBatchRecord<GroupedInvoiceImportPayload>[] = [];

    for (let i = 0; i < failedToRetry.length; i++) {
      const fb = failedToRetry[i];
      let success = false;
      let batchResult: any = null;
      let lastError: { message: string; cause: string; statusCode?: number } | null = null;

      const MAX_ATTEMPTS = 2;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          const response = await authFetch('/api/admin/invoices/bulk-import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              invoices: fb.items,
              fileName: selectedFile?.name || 'invoices_import.csv',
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
            lastError = await parseResponseError(response, fb.batchNumber, fb.totalBatches, 'invoices');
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
        newlyPaid += batchResult.totalPaid || 0;
        newlyVoided += batchResult.totalVoided || 0;
        newlyOpen += batchResult.totalOpen || 0;
        if (Array.isArray(batchResult.skippedCompanies)) {
          newSkipped.push(...batchResult.skippedCompanies);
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
        totalPaid: prev.totalPaid + newlyPaid,
        totalVoided: prev.totalVoided + newlyVoided,
        totalOpen: prev.totalOpen + newlyOpen,
        skippedCompanies: [...prev.skippedCompanies, ...newSkipped],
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

    // Read first row without header: true to accurately capture all raw column headers
    Papa.parse(file, {
      preview: 1,
      header: false,
      skipEmptyLines: true,
      complete: (firstRowResult) => {
        const rawHeaders = ((firstRowResult.data[0] || []) as string[]).map((h) => String(h || '').trim());
        const headerTransformer = createInvoiceHeaderTransformer(rawHeaders);

        // Read first 100 rows to extract headers and preview data
        Papa.parse(file, {
          header: true,
          preview: 100,
          skipEmptyLines: true,
          transformHeader: headerTransformer,
          complete: (results) => {
            let detectedHeaders = (results.meta.fields || []).map((h) => h.trim());
            // Fallback: extract keys from the first row if meta.fields is empty
            if (detectedHeaders.length === 0 && Array.isArray(results.data) && results.data.length > 0) {
              detectedHeaders = Object.keys(results.data[0] || {}).map((h) => h.trim());
            }
            setCsvHeaders(detectedHeaders);
            setRawSampleRows((results.data as any[]) || []);

            // Auto-detect mappings based on standard aliases
            const initialMapping = autoDetectColumnMappings(detectedHeaders);
            setColumnMappings(initialMapping);

            setStep(2);
            toast({
              title: 'CSV File Analyzed',
              description: `Detected ${detectedHeaders.length} columns. Review the mapping below.`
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
      },
      error: (err) => {
        console.error('Failed to read CSV header row:', err);
        toast({
          variant: 'destructive',
          title: 'File Read Error',
          description: err.message || 'Failed to read CSV headers.'
        });
      }
    });
  };

  const handleMappingChange = (fieldKey: string, selectedHeader: string) => {
    setColumnMappings((prev) => {
      const next = { ...prev };
      if (!selectedHeader || selectedHeader === '__none__') {
        delete next[fieldKey];
      } else {
        next[fieldKey] = selectedHeader;
      }
      return next;
    });
  };

  // Step 3: Run Full Chunked Import using the User's Chosen Mapping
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
      title: 'Starting Import',
      description: 'Parsing entire CSV and streaming batches to database...'
    });

    const parsedRawRows: any[] = [];
    let rowCount = 0;
    const headerTransformer = createInvoiceHeaderTransformer(csvHeaders);

    Papa.parse(selectedFile, {
      header: true,
      skipEmptyLines: true,
      transformHeader: headerTransformer,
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
          // 1. Group CSV rows into consolidated invoices using user's column mapping
          const groupedInvoices = groupCsvRowsIntoInvoices(
            parsedRawRows,
            columnMappings as InvoiceColumnMapping
          );

          if (groupedInvoices.length === 0) {
            toast({
              variant: 'destructive',
              title: 'No Valid Invoices Found',
              description: 'The CSV file does not contain valid Customer ID or Invoice ID rows.'
            });
            setIsProcessing(false);
            setStep(2);
            return;
          }

          // 2. Chunk grouped invoices into batches of 250 invoices
          const BATCH_SIZE = 250;
          const batches: GroupedInvoiceImportPayload[][] = [];
          for (let i = 0; i < groupedInvoices.length; i += BATCH_SIZE) {
            batches.push(groupedInvoices.slice(i, i + BATCH_SIZE));
          }

          setUploadProgress({
            currentBatch: 0,
            totalBatches: batches.length,
            percent: 0,
            rowsParsed: rowCount,
            invoicesCount: groupedInvoices.length,
            failedBatchesCount: 0
          });

          let totalImported = 0;
          let totalUpdated = 0;
          let totalPaid = 0;
          let totalVoided = 0;
          let totalOpen = 0;
          const allSkipped: SkippedRecord[] = [];
          const failedBatchesList: FailedBatchRecord<GroupedInvoiceImportPayload>[] = [];

          // 3. Sequentially upload batches with retry & fault-tolerant continuation
          for (let b = 0; b < batches.length; b++) {
            if (abortControllerRef.current) break;

            const currentBatchInvoices = batches[b];
            const currentBatchNum = b + 1;
            let batchSuccess = false;
            let batchResult: any = null;
            let lastError: { message: string; cause: string; statusCode?: number } | null = null;

            const MAX_ATTEMPTS = 2;
            for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
              if (abortControllerRef.current) break;

              try {
                const response = await authFetch('/api/admin/invoices/bulk-import', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    invoices: currentBatchInvoices,
                    fileName: selectedFile?.name || 'invoices_import.csv',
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
                  lastError = await parseResponseError(response, currentBatchNum, batches.length, 'invoices');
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
              totalPaid += batchResult.totalPaid || 0;
              totalVoided += batchResult.totalVoided || 0;
              totalOpen += batchResult.totalOpen || 0;
              if (Array.isArray(batchResult.skippedCompanies)) {
                allSkipped.push(...batchResult.skippedCompanies);
              }
            } else if (!abortControllerRef.current) {
              failedBatchesList.push({
                batchNumber: currentBatchNum,
                totalBatches: batches.length,
                itemCount: currentBatchInvoices.length,
                items: currentBatchInvoices,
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
            totalInvoicesCompiled: groupedInvoices.length,
            totalImported,
            totalUpdated,
            totalPaid,
            totalVoided,
            totalOpen,
            skippedCompanies: allSkipped,
            failedBatches: failedBatchesList
          });

          setStep(4);
          if (failedBatchesList.length === 0) {
            toast({
              title: 'Import Completed',
              description: `Successfully processed ${groupedInvoices.length.toLocaleString()} invoices (${totalImported.toLocaleString()} created, ${totalUpdated.toLocaleString()} updated).`
            });
          } else if (totalImported > 0 || totalUpdated > 0) {
            toast({
              variant: 'destructive',
              title: 'Import Completed with Issues',
              description: `Processed ${totalImported + totalUpdated} invoices, but ${failedBatchesList.length} batch(es) encountered errors. See cause details below.`
            });
          } else {
            toast({
              variant: 'destructive',
              title: 'Import Encountered Errors',
              description: `All ${failedBatchesList.length} batch(es) encountered errors. Review diagnostic causes below.`
            });
          }
        } catch (error: any) {
          console.error('Import upload error:', error);
          toast({
            variant: 'destructive',
            title: 'Import Error',
            description: error?.message || 'An error occurred during invoice upload.'
          });
          setStep(2);
        } finally {
          setIsProcessing(false);
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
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

  const resetToStepOne = resetAll;

  return (
    <div className="space-y-6">
      {/* HEADER WIZARD BAR */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#095c7b]" />
            <h3 className="font-bold text-slate-900 text-base">Bulk Import Customer Invoices (CSV)</h3>
            <Badge className="bg-[#095c7b] text-white text-[10px] font-bold">Customer Invoices &amp; Line Items</Badge>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Import NetSuite or standard CSV customer invoices and compile line items into customer subcollections.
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
            <h4 className="text-base font-bold text-slate-900">Upload Customer Invoices CSV</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Select a CSV file containing Customer Internal IDs, invoice document numbers, dates, payment status, and itemized service lines.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <input
              type="file"
              ref={fileInputRef}
              accept=".csv"
              onChange={handleFileSelected}
              className="hidden"
              id="invoices-csv-file-input"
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
            <span>✓ Multi-line invoices compiled into single documents</span>
            <span>✓ Real-time GST &amp; Subtotal calculations</span>
            <span>✓ Automatically updates companies/{'{Customer ID}'}/invoices/{'{Invoice ID}'}</span>
          </div>
        </div>
      )}

      {/* Step 2: Column Mapping & Live Preview */}
      {step === 2 && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="h-4.5 w-4.5 text-[#095c7b]" />
                  Match CSV Columns to Database Fields
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  File: <strong className="text-slate-700">{selectedFile?.name}</strong> •{' '}
                  {csvHeaders.length} columns detected from header
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={resetToStepOne}
                  className="text-xs border-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
                  Choose Different File
                </Button>

                <Button
                  size="sm"
                  onClick={executeImport}
                  disabled={!allRequiredMapped}
                  className="text-xs bg-[#095c7b] hover:bg-[#074760] text-white gap-1.5"
                >
                  Start Bulk Import
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Validation Banner */}
            {!allRequiredMapped ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <strong>Missing Required Fields:</strong> Please select matching CSV columns for:{' '}
                  {missingRequiredMappings.map((m) => m.label).join(', ')}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>All required columns matched! Review the mapping below and verify the live preview.</span>
              </div>
            )}

            {/* Column Mapping Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {STANDARD_INVOICE_FIELDS.map((field) => {
                const currentVal = columnMappings[field.key] || '__none__';
                const isMapped = currentVal !== '__none__';

                return (
                  <div
                    key={field.key}
                    className={`p-3.5 rounded-lg border transition-colors ${isMapped
                      ? 'border-slate-200 bg-white'
                      : field.required
                        ? 'border-amber-300 bg-amber-50/20'
                        : 'border-slate-200 bg-slate-50/30'
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                        {field.label}
                        {field.required ? (
                          <Badge variant="outline" className="text-[10px] bg-rose-50 text-rose-700 border-rose-200">
                            Required
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-600 border-slate-200">
                            Optional
                          </Badge>
                        )}
                      </label>
                    </div>

                    <p className="text-[11px] text-slate-500 mb-2 leading-relaxed">
                      {field.description}
                    </p>

                    <Select
                      value={currentVal}
                      onValueChange={(val) => handleMappingChange(field.key, val)}
                    >
                      <SelectTrigger className="h-8 text-xs bg-white border-slate-200">
                        <SelectValue placeholder="-- Select CSV Column --" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64 text-xs">
                        <SelectItem value="__none__" className="text-slate-400 italic">
                          (Do not import / Leave unmapped)
                        </SelectItem>
                        {csvHeaders.map((header) => (
                          <SelectItem key={header} value={header}>
                            {header}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Data Preview Section */}
          {previewInvoices.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TableProperties className="h-4.5 w-4.5 text-[#095c7b]" />
                  <h4 className="font-semibold text-sm text-slate-900">
                    Live Data Preview (First {previewInvoices.length} Invoices from CSV)
                  </h4>
                </div>
                <span className="text-xs text-slate-500">Amounts shown in Inc GST</span>
              </div>

              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <Table className="text-xs">
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="font-semibold text-slate-700">Firestore Doc ID (Internal ID)</TableHead>
                      <TableHead className="font-semibold text-slate-700">Parent Company ID</TableHead>
                      <TableHead className="font-semibold text-slate-700">Doc Number</TableHead>
                      <TableHead className="font-semibold text-slate-700">Type</TableHead>
                      <TableHead className="font-semibold text-slate-700">Date</TableHead>
                      <TableHead className="font-semibold text-slate-700">Due Date</TableHead>
                      <TableHead className="font-semibold text-slate-700">Paid Date</TableHead>
                      <TableHead className="font-semibold text-slate-700">Is Paid</TableHead>
                      <TableHead className="font-semibold text-slate-700">Status</TableHead>
                      <TableHead className="font-semibold text-slate-700">Items Count</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-right">Subtotal (Ex GST)</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-right">Invoice Total (Inc GST)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewInvoices.map((inv, idx) => {
                      const isExpanded = Boolean(expandedInvoiceIdxs[idx]);
                      return (
                        <React.Fragment key={idx}>
                          <TableRow className={isExpanded ? 'bg-slate-50/50' : ''}>
                            <TableCell className="font-mono font-bold text-[#095c7b] bg-[#095c7b]/5">
                              {inv.docId || inv.invoiceInternalId}
                            </TableCell>
                            <TableCell className="font-mono">{inv.customerInternalId}</TableCell>
                            <TableCell className="font-semibold">{inv.documentNumber}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-700 border-slate-200">
                                {inv.invoiceType || 'Service'}
                              </Badge>
                            </TableCell>
                            <TableCell>{inv.invoiceDate || inv.rawDate}</TableCell>
                            <TableCell className="text-slate-600">{inv.dueDate || inv.rawDueDate || '-'}</TableCell>
                            <TableCell className="text-slate-600">{inv.paidDate || inv.rawPaidDate || '-'}</TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={`text-[10px] ${inv.isPaid
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                              >
                                {inv.isPaid ? 'true' : 'false'}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                                {inv.invoiceStatus || 'Paid In Full'}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <button
                                type="button"
                                onClick={() => setExpandedInvoiceIdxs((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-[11px] transition-colors"
                                title="Toggle line items details preview"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                                )}
                                <span>{inv.items.length} line items</span>
                              </button>
                            </TableCell>
                            <TableCell className="text-right font-mono">${inv.subtotalExGst?.toFixed(2)}</TableCell>
                            <TableCell className="text-right font-mono font-bold text-slate-900">
                              ${Number(inv.invoiceTotal).toFixed(2)}
                            </TableCell>
                          </TableRow>
                          {isExpanded && (
                            <TableRow className="bg-slate-50/70 hover:bg-slate-50/70">
                              <TableCell colSpan={12} className="p-3">
                                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2 shadow-2xs">
                                  <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                                    <span className="flex items-center gap-1.5">
                                      <span>Service Line Items ({inv.items.length})</span>
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-normal">Line rates & amounts ex GST</span>
                                  </div>
                                  <div className="rounded border border-slate-100 overflow-hidden">
                                    <Table className="text-xs">
                                      <TableHeader className="bg-slate-50">
                                        <TableRow>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium w-8">#</TableHead>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium">Item / Service</TableHead>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium">Service Line Item Details</TableHead>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium text-center w-16">Qty</TableHead>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium text-center w-20">Tax</TableHead>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium text-right w-24">Rate (Ex GST)</TableHead>
                                          <TableHead className="py-1 px-2 text-slate-600 font-medium text-right w-28">Amount (Ex GST)</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {inv.items.map((it, itemIdx) => (
                                          <TableRow key={itemIdx} className="hover:bg-slate-50/80">
                                            <TableCell className="py-1 px-2 text-slate-400 font-mono text-[11px]">{itemIdx + 1}</TableCell>
                                            <TableCell className="py-1 px-2 font-medium text-slate-800">{it.service}</TableCell>
                                            <TableCell className="py-1 px-2 text-slate-600">
                                              {it.itemDetails ? (
                                                <span className="text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded text-[11px] font-normal">
                                                  {it.itemDetails}
                                                </span>
                                              ) : (
                                                <span className="text-slate-400 italic text-[11px]">(None)</span>
                                              )}
                                            </TableCell>
                                            <TableCell className="py-1 px-2 text-center text-slate-700 font-mono">{it.qty}</TableCell>
                                            <TableCell className="py-1 px-2 text-center">
                                              <Badge
                                                variant="outline"
                                                className={`text-[10px] ${it.gstApplicable === 'No'
                                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                                                  }`}
                                              >
                                                {it.gstApplicable === 'No' ? 'GSTFr' : 'GST'}
                                              </Badge>
                                            </TableCell>
                                            <TableCell className="py-1 px-2 text-right font-mono text-slate-700">${Number(it.rate).toFixed(2)}</TableCell>
                                            <TableCell className="py-1 px-2 text-right font-mono font-semibold text-slate-900">${Number(it.totalAmount).toFixed(2)}</TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetToStepOne}
              className="text-xs font-semibold"
            >
              Back to File Selection
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={executeImport}
              disabled={!allRequiredMapped}
              className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold gap-1.5 h-9 px-5 shadow-xs cursor-pointer"
            >
              Confirm Mapping &amp; Start Bulk Import
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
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
            <h4 className="text-base font-bold text-slate-900">Importing Customer Invoices...</h4>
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
              <span>{uploadProgress.invoicesCount.toLocaleString()} Invoices Grouped</span>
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
              <p className="text-lg font-black text-slate-900">{uploadProgress.rowsParsed.toLocaleString()}</p>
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
      {step === 4 && summary && (() => {
        const totalValid = (summary.totalImported + summary.totalUpdated) || summary.totalInvoicesCompiled || 1;
        const paidPct = Math.round((summary.totalPaid / totalValid) * 100);
        const voidedPct = Math.round((summary.totalVoided / totalValid) * 100);
        const openPct = Math.max(0, 100 - paidPct - voidedPct);

        return (
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-slate-900">Customer Invoices Import Complete</h4>
                    <p className="text-xs text-slate-500">
                      Processed {summary.totalProcessedRows.toLocaleString()} CSV rows into {summary.totalInvoicesCompiled.toLocaleString()} customer invoices.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {summary.failedBatches && summary.failedBatches.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={downloadFailedBatchesCSV}
                      className="text-xs border-rose-300 text-rose-800 hover:bg-rose-50 gap-1.5 font-semibold"
                    >
                      <Download className="h-3.5 w-3.5 text-rose-600" />
                      Export Failed CSV ({summary.failedBatches.reduce((acc, f) => acc + f.itemCount, 0)})
                    </Button>
                  )}

                  {summary.skippedCompanies.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={downloadSkippedRecordsCSV}
                      className="text-xs border-amber-200 text-amber-800 hover:bg-amber-50 gap-1.5 font-semibold"
                    >
                      <Download className="h-3.5 w-3.5 text-amber-600" />
                      Export Skipped ({summary.skippedCompanies.length})
                    </Button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={resetToStepOne}
                    className="text-xs border-slate-300 font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1" />
                    Import Another File
                  </Button>
                </div>
              </div>

              {/* SECTION: FINANCIAL & PAYMENT STATUS BREAKDOWN (USER REQUIREMENT) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Receipt className="h-3.5 w-3.5 text-[#095c7b]" />
                    Invoice Payment &amp; Lifecycle Status
                  </h5>
                  <span className="text-[11px] text-slate-500">
                    Categorized during import
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Paid Invoices Card */}
                  <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Paid Invoices
                      </span>
                      <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold">
                        {paidPct}%
                      </Badge>
                    </div>
                    <p className="text-2xl font-black text-emerald-900">{summary.totalPaid.toLocaleString()}</p>
                    <span className="text-[11px] text-emerald-700">Marked as Paid in Full</span>
                  </div>

                  {/* Voided Invoices Card */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                        <Ban className="h-3.5 w-3.5 text-slate-500" />
                        Voided Invoices
                      </span>
                      <Badge variant="outline" className="bg-white text-slate-700 border-slate-300 text-[10px] font-bold">
                        {voidedPct}%
                      </Badge>
                    </div>
                    <p className="text-2xl font-black text-slate-900">{summary.totalVoided.toLocaleString()}</p>
                    <span className="text-[11px] text-slate-500">Marked as Voided / Inactive</span>
                  </div>

                  {/* Still Open Invoices Card */}
                  <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-amber-600" />
                        Still Open Invoices
                      </span>
                      <Badge className="bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                        {openPct}%
                      </Badge>
                    </div>
                    <p className="text-2xl font-black text-amber-900">{summary.totalOpen.toLocaleString()}</p>
                    <span className="text-[11px] text-amber-700">Awaiting customer payment / Open</span>
                  </div>
                </div>

                {/* Segmented Status Distribution Bar */}
                <div className="space-y-1.5 pt-1">
                  <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden flex">
                    <div
                      className="bg-emerald-600 h-full transition-all duration-300"
                      style={{ width: `${paidPct}%` }}
                      title={`Paid: ${summary.totalPaid.toLocaleString()} (${paidPct}%)`}
                    />
                    <div
                      className="bg-slate-400 h-full transition-all duration-300"
                      style={{ width: `${voidedPct}%` }}
                      title={`Voided: ${summary.totalVoided.toLocaleString()} (${voidedPct}%)`}
                    />
                    <div
                      className="bg-amber-500 h-full transition-all duration-300"
                      style={{ width: `${openPct}%` }}
                      title={`Still Open: ${summary.totalOpen.toLocaleString()} (${openPct}%)`}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
                      Paid ({summary.totalPaid.toLocaleString()})
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
                      Voided ({summary.totalVoided.toLocaleString()})
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                      Still Open ({summary.totalOpen.toLocaleString()})
                    </span>
                  </div>
                </div>
              </div>

              {/* SECTION: DATABASE & COMPILATION METRICS */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-[#095c7b]" />
                  Database Records &amp; Compilation Metrics
                </h5>

                <div className={`grid grid-cols-2 ${summary.failedBatches && summary.failedBatches.length > 0 ? 'md:grid-cols-6' : 'md:grid-cols-5'} gap-3`}>
                  <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-200 space-y-0.5">
                    <div className="text-[10px] text-emerald-800 uppercase tracking-wider font-bold">New Invoices</div>
                    <div className="text-2xl font-black text-emerald-900">{summary.totalImported.toLocaleString()}</div>
                    <span className="text-[10px] text-emerald-700">Created in database</span>
                  </div>

                  <div className="p-3.5 bg-sky-50/50 rounded-xl border border-sky-200 space-y-0.5">
                    <div className="text-[10px] text-sky-800 uppercase tracking-wider font-bold">Updated Invoices</div>
                    <div className="text-2xl font-black text-sky-900">{summary.totalUpdated.toLocaleString()}</div>
                    <span className="text-[10px] text-sky-700">Existing updated</span>
                  </div>

                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-0.5">
                    <div className="text-[10px] text-slate-600 uppercase tracking-wider font-bold">Total Invoices</div>
                    <div className="text-2xl font-black text-slate-900">{summary.totalInvoicesCompiled.toLocaleString()}</div>
                    <span className="text-[10px] text-slate-500">Grouped &amp; processed</span>
                  </div>

                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-0.5">
                    <div className="text-[10px] text-slate-600 uppercase tracking-wider font-bold">Processed Rows</div>
                    <div className="text-2xl font-black text-slate-900">{summary.totalProcessedRows.toLocaleString()}</div>
                    <span className="text-[10px] text-slate-500">Total lines in CSV</span>
                  </div>

                  <div className="p-3.5 bg-amber-50/50 rounded-xl border border-amber-200 space-y-0.5">
                    <div className="text-[10px] text-amber-800 uppercase tracking-wider font-bold">Skipped Records</div>
                    <div className="text-2xl font-black text-amber-900">{summary.skippedCompanies.length.toLocaleString()}</div>
                    <span className="text-[10px] text-amber-700">Missing company</span>
                  </div>

                  {summary.failedBatches && summary.failedBatches.length > 0 && (
                    <div className="p-3.5 bg-rose-100/70 rounded-xl border-2 border-rose-300 space-y-0.5">
                      <div className="text-[10px] text-rose-900 uppercase tracking-wider font-bold flex items-center gap-1">
                        <XCircle className="h-3 w-3 text-rose-700" />
                        Failed Batches
                      </div>
                      <div className="text-2xl font-black text-rose-900">{summary.failedBatches.length}</div>
                      <span className="text-[10px] text-rose-800 font-semibold">
                        {summary.failedBatches.reduce((acc, f) => acc + f.itemCount, 0)} unimported
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* FAILED BATCHES & ROOT CAUSE DIAGNOSIS SECTION */}
              {summary.failedBatches && summary.failedBatches.length > 0 && (
                <div className="space-y-4 pt-4 border-t-2 border-rose-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-rose-50/60 p-4 rounded-xl border border-rose-200">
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
                        Download Failed Invoices CSV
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

                  {/* Batches List */}
                  <div className="space-y-3">
                    {summary.failedBatches.map((fb, idx) => {
                      const isExpanded = expandedFailedBatches[idx] !== false;
                      const sampleInvoices = fb.items.slice(0, 5);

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
                                {fb.itemCount} Invoices in Batch
                              </span>
                              {fb.statusCode && (
                                <Badge variant="outline" className="text-[10px] font-mono border-rose-300 text-rose-800 bg-rose-100/50">
                                  HTTP {fb.statusCode}
                                </Badge>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
                              <span>{isExpanded ? 'Hide Details' : 'View Cause & Invoices'}</span>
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

                              {/* Sample Invoices Affected */}
                              <div className="space-y-1.5 pt-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                    Sample Invoices in this Batch ({fb.items.length} total):
                                  </span>
                                  <span className="text-[10px] text-slate-500">Showing first {sampleInvoices.length}</span>
                                </div>

                                <div className="overflow-x-auto rounded-lg border border-slate-200">
                                  <Table>
                                    <TableHeader className="bg-slate-50">
                                      <TableRow>
                                        <TableHead className="text-[10px] font-bold">Customer ID</TableHead>
                                        <TableHead className="text-[10px] font-bold">Document Number</TableHead>
                                        <TableHead className="text-[10px] font-bold">Date</TableHead>
                                        <TableHead className="text-[10px] font-bold text-right">Subtotal</TableHead>
                                        <TableHead className="text-[10px] font-bold text-right">Total Inc GST</TableHead>
                                        <TableHead className="text-[10px] font-bold text-center">Status</TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {sampleInvoices.map((invItem, iIdx) => (
                                        <TableRow key={iIdx}>
                                          <TableCell className="font-mono text-xs font-bold text-slate-900">
                                            {invItem.customerInternalId || '—'}
                                          </TableCell>
                                          <TableCell className="font-mono text-xs font-semibold text-[#095c7b]">
                                            {invItem.documentNumber || '—'}
                                          </TableCell>
                                          <TableCell className="text-xs text-slate-600">
                                            {invItem.invoiceDate || invItem.rawDate || '—'}
                                          </TableCell>
                                          <TableCell className="text-xs text-right font-medium text-slate-700">
                                            ${Number(invItem.subtotalExGst || 0).toFixed(2)}
                                          </TableCell>
                                          <TableCell className="text-xs text-right font-bold text-slate-900">
                                            ${Number(invItem.invoiceTotal || 0).toFixed(2)}
                                          </TableCell>
                                          <TableCell className="text-xs text-center font-medium">
                                            <Badge variant="outline" className="text-[10px]">
                                              {invItem.invoiceStatus || 'Open'}
                                            </Badge>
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

              {/* Skipped Records Breakdown */}
              {summary.skippedCompanies.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      Skipped Records due to Missing Company ({summary.skippedCompanies.length.toLocaleString()})
                    </span>
                    <span className="text-slate-500 font-normal">
                      Showing first {Math.min(100, summary.skippedCompanies.length)} records
                    </span>
                  </div>

                  <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/50 divide-y divide-slate-100 text-xs">
                    {summary.skippedCompanies.slice(0, 100).map((skipped, idx) => (
                      <div key={idx} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-slate-600 font-medium">Customer Internal ID:</span>
                          <code className="bg-white px-2 py-0.5 rounded border border-slate-200 font-mono text-slate-800 text-[11px]">
                            {skipped.customerInternalId}
                          </code>
                          {skipped.documentNumber && (
                            <span className="text-slate-500 ml-2">
                              Doc: <strong className="text-slate-700 font-semibold">{skipped.documentNumber}</strong>
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-amber-700 bg-amber-100/60 px-2 py-0.5 rounded self-start sm:self-auto">
                          {skipped.reason}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <ImportHistoryCard
        importType="invoices"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="invoices"
        compact
      />
    </div>
  );
}
