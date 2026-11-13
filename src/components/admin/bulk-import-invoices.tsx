'use client';

import React, { useState, useRef, useMemo } from 'react';
import Papa from 'papaparse';
import { useAuth } from '@/hooks/use-auth';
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
  ChevronRight
} from 'lucide-react';
import {
  GroupedInvoiceImportPayload,
  groupCsvRowsIntoInvoices,
  autoDetectColumnMappings,
  STANDARD_INVOICE_FIELDS,
  InvoiceColumnMapping,
  createInvoiceHeaderTransformer
} from '@/lib/invoice-import-helper';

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
  skippedCompanies: SkippedRecord[];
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
  const [uploadProgress, setUploadProgress] = useState<{
    currentBatch: number;
    totalBatches: number;
    percent: number;
    rowsParsed: number;
    invoicesCount: number;
  }>({
    currentBatch: 0,
    totalBatches: 0,
    percent: 0,
    rowsParsed: 0,
    invoicesCount: 0
  });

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
            invoicesCount: groupedInvoices.length
          });

          let totalImported = 0;
          let totalUpdated = 0;
          const allSkipped: SkippedRecord[] = [];

          // 3. Sequentially upload batches
          for (let b = 0; b < batches.length; b++) {
            if (abortControllerRef.current) break;

            const currentBatchInvoices = batches[b];
            const response = await fetch('/api/admin/invoices/bulk-import', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                invoices: currentBatchInvoices,
                requestorUid: userProfile?.uid
              })
            });

            if (!response.ok) {
              const errData = await response.json().catch(() => ({}));
              throw new Error(errData.message || `Failed to import batch ${b + 1} of ${batches.length}`);
            }

            const batchResult = await response.json();
            totalImported += batchResult.totalImported || 0;
            totalUpdated += batchResult.totalUpdated || 0;
            if (Array.isArray(batchResult.skippedCompanies)) {
              allSkipped.push(...batchResult.skippedCompanies);
            }

            const currentBatchNum = b + 1;
            const progressPercent = Math.round((currentBatchNum / batches.length) * 100);

            setUploadProgress((prev) => ({
              ...prev,
              currentBatch: currentBatchNum,
              percent: progressPercent
            }));
          }

          setSummary({
            totalProcessedRows: rowCount,
            totalInvoicesCompiled: groupedInvoices.length,
            totalImported,
            totalUpdated,
            skippedCompanies: allSkipped
          });

          setStep(4);
          toast({
            title: 'Import Completed',
            description: `Successfully processed ${groupedInvoices.length.toLocaleString()} invoices (${totalImported.toLocaleString()} created, ${totalUpdated.toLocaleString()} updated).`
          });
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

  const resetToStepOne = () => {
    setStep(1);
    setSelectedFile(null);
    setCsvHeaders([]);
    setRawSampleRows([]);
    setColumnMappings({});
    setSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Step 1: Upload File */}
      {step === 1 && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
                <Upload className="h-4 w-4 text-[#095c7b]" />
                Import Customer Invoices & Line Items (CSV)
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Upload a NetSuite or standard billing CSV file. In the next step, you can match your CSV columns
                to the database fields.
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={downloadSampleCSV}
              type="button"
              className="text-xs border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <Download className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
              Download Sample CSV
            </Button>
          </div>

          <div className="border-2 border-dashed border-slate-200 hover:border-[#095c7b]/50 rounded-xl p-8 text-center bg-slate-50/40 transition-colors">
            <div className="max-w-md mx-auto space-y-3">
              <div className="w-12 h-12 rounded-full bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center mx-auto">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-800">Select an Invoices CSV file to import</p>
                <p className="text-xs text-slate-500 mt-0.5">Supports NetSuite exports and custom billing spreadsheets</p>
              </div>
              <Input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                onChange={handleFileSelected}
                className="max-w-xs mx-auto cursor-pointer file:text-foreground text-xs h-9 bg-white"
              />
            </div>
          </div>

          <div className="text-[11px] text-slate-500 flex items-start gap-2 pt-2 border-t border-slate-100">
            <HelpCircle className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
            <span>
              <strong>Target Format:</strong> Invoices link directly to{' '}
              <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-700 font-mono text-[10px]">
                companies/{'{Customer Internal ID}'}/invoices/{'{Invoice Internal ID}'}
              </code>
              . Amounts are entered exc GST in the CSV and automatically stored inc GST in the database.
            </span>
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

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={resetToStepOne}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={executeImport}
              disabled={!allRequiredMapped}
              className="text-xs bg-[#095c7b] hover:bg-[#074760] text-white gap-1.5"
            >
              Confirm Mapping & Start Bulk Import
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Uploading & Committing */}
      {step === 3 && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-[#095c7b]" />
              <h3 className="font-semibold text-base text-slate-900">
                Importing Invoices to Database...
              </h3>
            </div>

            <Button
              variant="destructive"
              size="sm"
              onClick={handleCancel}
              type="button"
              className="text-xs gap-1.5"
            >
              <Ban className="h-3.5 w-3.5" />
              Cancel Import
            </Button>
          </div>

          <p className="text-xs text-slate-500">
            Uploading Batch {uploadProgress.currentBatch} of {uploadProgress.totalBatches} ({uploadProgress.percent}%)
          </p>

          <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-[#095c7b] h-2.5 rounded-full transition-all duration-300"
              style={{ width: `${Math.max(5, uploadProgress.percent)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between text-xs text-slate-600 gap-2 pt-2 border-t border-slate-100">
            <span>
              <strong>{uploadProgress.rowsParsed.toLocaleString()}</strong> rows parsed
            </span>
            {uploadProgress.invoicesCount > 0 && (
              <span>
                <strong>{uploadProgress.invoicesCount.toLocaleString()}</strong> unique invoices compiled
              </span>
            )}
            <span>Processing in batches of 250 invoices</span>
          </div>
        </div>
      )}

      {/* Step 4: Summary Box */}
      {step === 4 && summary && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <div>
                <h3 className="font-semibold text-base text-slate-900">Import Results Summary</h3>
                <p className="text-xs text-slate-500">
                  Import completed across {summary.totalInvoicesCompiled.toLocaleString()} invoices
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {summary.skippedCompanies.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={downloadSkippedRecordsCSV}
                  className="text-xs border-amber-200 text-amber-800 hover:bg-amber-50 gap-1.5"
                >
                  <Download className="h-3.5 w-3.5 text-amber-600" />
                  Export Skipped Records ({summary.skippedCompanies.length})
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={resetToStepOne}
                className="text-xs border-slate-200"
              >
                Import Another File
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-100">
              <div className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Processed Rows</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{summary.totalProcessedRows.toLocaleString()}</div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-100">
              <div className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Total Invoices</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{summary.totalInvoicesCompiled.toLocaleString()}</div>
            </div>

            <div className="p-3.5 bg-emerald-50 rounded-lg border border-emerald-100">
              <div className="text-[11px] text-emerald-800 uppercase tracking-wider font-semibold">New Invoices</div>
              <div className="text-2xl font-bold text-emerald-700 mt-1">{summary.totalImported.toLocaleString()}</div>
            </div>

            <div className="p-3.5 bg-blue-50 rounded-lg border border-blue-100">
              <div className="text-[11px] text-blue-800 uppercase tracking-wider font-semibold">Updated Invoices</div>
              <div className="text-2xl font-bold text-blue-700 mt-1">{summary.totalUpdated.toLocaleString()}</div>
            </div>

            <div className="p-3.5 bg-amber-50 rounded-lg border border-amber-100">
              <div className="text-[11px] text-amber-800 uppercase tracking-wider font-semibold">Skipped Records</div>
              <div className="text-2xl font-bold text-amber-700 mt-1">{summary.skippedCompanies.length.toLocaleString()}</div>
            </div>
          </div>

          {/* Skipped Records Breakdown */}
          {summary.skippedCompanies.length > 0 && (
            <div className="space-y-3 pt-2">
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
      )}
    </div>
  );
}
