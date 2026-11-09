'use client';

import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  Loader2,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Download,
  Upload,
  FileSpreadsheet,
  XCircle,
  Clock,
  Ban
} from 'lucide-react';
import {
  GroupedInvoiceImportPayload,
  groupCsvRowsIntoInvoices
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
  const { userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStage, setCurrentStage] = useState<'idle' | 'parsing' | 'uploading' | 'complete'>('idle');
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
  const abortControllerRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const downloadSampleCSV = () => {
    // Exact schema matching NetSuite export (ProspectPlusSyncUpdateInvoicesResults809.csv)
    const headers = [
      'Customer Internal ID',
      'ID',
      'Company Name',
      'Franchisee',
      'Status',
      'Invoice Internal ID',
      'Last Invoice Date',
      'Document Number',
      'Invoice Type',
      'Item',
      'Item Rate',
      'Quantity',
      'Amount',
      'Status'
    ];

    const sampleRows = [
      [
        '410620',
        '71157815',
        'Acme Logistics Pty Ltd - North Sydney',
        'North Sydney',
        'CUSTOMER-Signed',
        '5358501',
        '30/4/2026',
        'INV1330942',
        '- None -',
        'Fuel Surcharge',
        '67.82',
        '1',
        '67.82',
        'Paid In Full'
      ],
      [
        '410620',
        '71157815',
        'Acme Logistics Pty Ltd - North Sydney',
        'North Sydney',
        'CUSTOMER-Signed',
        '5358501',
        '30/4/2026',
        'INV1330942',
        '- None -',
        'Parcel Collection',
        '2.00',
        '2',
        '4.00',
        'Paid In Full'
      ],
      [
        '410620',
        '71157815',
        'Acme Logistics Pty Ltd - North Sydney',
        'North Sydney',
        'CUSTOMER-Signed',
        '5358501',
        '30/4/2026',
        'INV1330942',
        '- None -',
        'Pick up and Delivery from PO',
        '13.00',
        '19',
        '247.00',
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
      description: 'The import process was stopped. Processed batches remain saved in database.'
    });
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const target = event.target;
    const file = target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    setCurrentStage('parsing');
    setSummary(null);
    abortControllerRef.current = false;

    toast({
      title: 'Reading CSV File',
      description: 'Parsing rows and aggregating line items...'
    });

    const parsedRawRows: any[] = [];
    let rowCount = 0;

    // Use Papa.parse with streaming chunk handling for low memory consumption
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header: string, index: number) => {
        // Handle duplicate 'Status' headers in NetSuite export:
        // Index 4 is Company Status, Index 13 is Invoice Status
        if (index === 4) return 'Company Status';
        if (index === 13) return 'Invoice Status';
        return header.trim();
      },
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
        setCurrentStage('idle');
      },
      complete: async () => {
        if (abortControllerRef.current) {
          setIsProcessing(false);
          setCurrentStage('idle');
          return;
        }

        try {
          // 1. Group CSV rows into consolidated invoices with line items
          setCurrentStage('uploading');
          const groupedInvoices = groupCsvRowsIntoInvoices(parsedRawRows);

          if (groupedInvoices.length === 0) {
            toast({
              variant: 'destructive',
              title: 'No Valid Invoices Found',
              description: 'The CSV file does not contain valid Customer Internal ID or Document Number rows.'
            });
            setIsProcessing(false);
            setCurrentStage('idle');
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
            if (abortControllerRef.current) {
              break;
            }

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

          setCurrentStage('complete');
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
        } finally {
          setIsProcessing(false);
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
        }
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Upload Controls Box */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
              <Upload className="h-4 w-4 text-[#095c7b]" />
              Import Customer Invoices & Line Items (CSV)
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Upload a NetSuite or standard billing CSV. Invoices will link directly to{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-mono text-[11px]">
                companies/{'{Customer Internal ID}'}/invoices/{'{Document Number}'}
              </code>
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={downloadSampleCSV}
              type="button"
              className="text-xs border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
              Download Sample CSV
            </Button>

            {isProcessing && (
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
            )}
          </div>
        </div>

        <div className="flex items-center gap-4 pt-2">
          <Input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={handleFileUpload}
            disabled={isProcessing}
            className="max-w-md cursor-pointer file:text-foreground text-xs h-9 bg-slate-50/50"
          />
        </div>

        {/* Live Multi-Stage Progress Banner */}
        {isProcessing && (
          <div className="rounded-lg border border-[#095c7b]/20 bg-[#095c7b]/5 p-4 space-y-3 animate-in fade-in duration-200">
            <div className="flex items-center justify-between text-xs font-semibold text-[#095c7b]">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
                {currentStage === 'parsing' && `Parsing CSV rows (${uploadProgress.rowsParsed.toLocaleString()} rows read)...`}
                {currentStage === 'uploading' &&
                  `Uploading Batch ${uploadProgress.currentBatch} of ${uploadProgress.totalBatches} (${uploadProgress.percent}%)...`}
              </span>
              <span>{uploadProgress.percent}%</span>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-[#095c7b] h-2 rounded-full transition-all duration-300"
                style={{ width: `${Math.max(5, uploadProgress.percent)}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600 gap-2">
              <span>
                <strong>{uploadProgress.rowsParsed.toLocaleString()}</strong> rows parsed
              </span>
              {uploadProgress.invoicesCount > 0 && (
                <span>
                  <strong>{uploadProgress.invoicesCount.toLocaleString()}</strong> unique invoices compiled
                </span>
              )}
              <span>Processing in chunks of 250 invoices</span>
            </div>
          </div>
        )}

        <div className="text-[11px] text-slate-500 flex items-start gap-2 pt-1 border-t border-slate-100">
          <HelpCircle className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
          <span>
            <strong>Required Columns:</strong> <code>Customer Internal ID</code> (parent company ID in database),{' '}
            <code>Document Number</code> (invoice subcollection document ID), <code>Invoice Internal ID</code>,{' '}
            <code>Last Invoice Date</code> (e.g. <code>30/4/2026</code>), <code>Item</code>, <code>Item Rate</code>,{' '}
            <code>Quantity</code>, <code>Amount</code>, and <code>Status</code> (Paid In Full / Open).{' '}
            <strong className="text-slate-700">Note:</strong> If an invoice already exists in the system, its existing line items will be deleted and replaced with whatever is newly imported, and the invoice total will be recalculated.
          </span>
        </div>
      </div>

      {/* Summary Box */}
      {summary && (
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

            {summary.skippedCompanies.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={downloadSkippedRecordsCSV}
                className="text-xs border-amber-200 text-amber-800 hover:bg-amber-50 gap-1.5 self-start sm:self-auto"
              >
                <Download className="h-3.5 w-3.5 text-amber-600" />
                Export Skipped Records ({summary.skippedCompanies.length})
              </Button>
            )}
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
