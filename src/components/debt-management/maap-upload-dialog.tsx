'use client';

import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Loader2,
  X,
} from 'lucide-react';
import {
  DebtAccount,
  DebtMaapPaymentRecord,
  DebtMaapUploadMetadata,
  formatCurrency,
} from '@/lib/debt-management-types';
import {
  buildMaapLookupIndex,
  matchAccountToMaapPayments,
  parseMaapExcelRows,
} from '@/lib/debt-management/maap-matching';
import { useToast } from '@/hooks/use-toast';

interface MaapUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: DebtAccount[];
  activeMetadata: DebtMaapUploadMetadata | null;
  userHeaders: Record<string, string>;
  onSuccess: () => Promise<void> | void;
}

export function MaapUploadDialog({
  open,
  onOpenChange,
  accounts,
  activeMetadata,
  userHeaders,
  onSuccess,
}: MaapUploadDialogProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [parsedRecords, setParsedRecords] = useState<DebtMaapPaymentRecord[]>([]);
  const [skippedRows, setSkippedRows] = useState<number>(0);
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [clearing, setClearing] = useState<boolean>(false);

  const resetSelection = () => {
    setFileName('');
    setParsedRecords([]);
    setSkippedRows(0);
    setTotalAmount(0);
    setParseError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = async (file: File | undefined | null) => {
    if (!file) return;
    setParseError(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('The uploaded workbook has no sheets.');
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, {
        defval: null,
      });

      const parsed = parseMaapExcelRows(rawRows);
      if (parsed.records.length === 0) {
        throw new Error(
          'No valid MAAP payment rows found. Check that columns "MAAP Client Account", "MAAP Proposed Customer", and "Amount" exist.'
        );
      }

      setFileName(file.name);
      setParsedRecords(parsed.records);
      setSkippedRows(parsed.skippedRows);
      setTotalAmount(parsed.totalAmount);
    } catch (err: any) {
      resetSelection();
      setParseError(err?.message || 'Failed to parse the selected Excel file.');
    }
  };

  const previewMatchedAccountsCount = useMemo(() => {
    if (parsedRecords.length === 0 || accounts.length === 0) return 0;
    const index = buildMaapLookupIndex(parsedRecords);
    let count = 0;
    for (const acc of accounts) {
      if (matchAccountToMaapPayments(acc, index)) {
        count += 1;
      }
    }
    return count;
  }, [parsedRecords, accounts]);

  const handleUpload = async () => {
    if (parsedRecords.length === 0) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/debt-management/maap-payments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...userHeaders,
        },
        body: JSON.stringify({
          fileName,
          records: parsedRecords,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to upload MAAP payment records.');
      }

      toast({
        title: 'MAAP Payments Uploaded',
        description: `Loaded ${parsedRecords.length} payments (${previewMatchedAccountsCount} overdue customer${previewMatchedAccountsCount === 1 ? '' : 's'} matched).`,
      });
      resetSelection();
      onOpenChange(false);
      await onSuccess();
    } catch (err: any) {
      toast({
        title: 'Upload Failed',
        description: err?.message || 'Could not save MAAP payments.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      const res = await fetch('/api/debt-management/maap-payments', {
        method: 'DELETE',
        headers: userHeaders,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to clear MAAP payment records.');
      }

      toast({
        title: 'MAAP Payments Cleared',
        description: 'Removed active MAAP payment highlights from Debt Management.',
      });
      resetSelection();
      onOpenChange(false);
      await onSuccess();
    } catch (err: any) {
      toast({
        title: 'Clear Failed',
        description: err?.message || 'Could not clear MAAP payments.',
        variant: 'destructive',
      });
    } finally {
      setClearing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) resetSelection();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <FileSpreadsheet className="w-5 h-5 text-amber-600" />
            Upload MAAP Received Payments
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Upload the NetSuite MAAP Received Payments Excel export (.xlsx, .xls, or .csv).
            Overdue customers matching by <strong>MAAP Client Account</strong> or{' '}
            <strong>MAAP Proposed Customer</strong> will be highlighted so collectors know a payment was received.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {activeMetadata && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-amber-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-600" />
                  Active MAAP File: {activeMetadata.fileName}
                </div>
                <div className="text-amber-800/90 text-[11px]">
                  {activeMetadata.recordCount} payments ({formatCurrency(activeMetadata.totalAmount)})
                  {activeMetadata.uploadedByName ? ` • Uploaded by ${activeMetadata.uploadedByName}` : ''}
                  {activeMetadata.uploadedAt
                    ? ` on ${new Date(activeMetadata.uploadedAt).toLocaleString('en-AU')}`
                    : ''}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClear}
                disabled={clearing || submitting}
                className="h-7 text-xs border-rose-200 text-rose-700 hover:bg-rose-50 gap-1"
              >
                {clearing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                Clear MAAP Data
              </Button>
            </div>
          )}

          {/* File Picker */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-[#095c7b] rounded-xl p-6 text-center cursor-pointer transition-colors bg-slate-50/60 hover:bg-slate-50"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
            <Upload className="w-7 h-7 text-[#095c7b] mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              {fileName ? fileName : 'Click to select MAAP Excel file (.xlsx / .xls / .csv)'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Uploading a new file replaces the previous MAAP payment list for the entire team.
            </p>
          </div>

          {parseError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {parsedRecords.length > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[11px] text-slate-500 font-medium">Parsed Payments</div>
                  <div className="text-base font-extrabold text-slate-900">
                    {parsedRecords.length}
                    {skippedRows > 0 && (
                      <span className="text-[11px] font-normal text-slate-500 ml-1">
                        ({skippedRows} skipped)
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[11px] text-slate-500 font-medium">Total MAAP Amount</div>
                  <div className="text-base font-extrabold text-slate-900">
                    {formatCurrency(totalAmount)}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                  <div className="text-[11px] text-amber-800 font-medium">Matched Overdue Accounts</div>
                  <div className="text-base font-extrabold text-amber-900">
                    {previewMatchedAccountsCount}
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="bg-slate-50 px-3 py-1.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Preview (First 5 Rows)
                  </span>
                  <button
                    type="button"
                    onClick={resetSelection}
                    className="text-[11px] text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3 h-3" /> Reset
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50/70 text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="py-1.5 px-2.5 text-left">Doc #</th>
                        <th className="py-1.5 px-2.5 text-left">Date</th>
                        <th className="py-1.5 px-2.5 text-left">MAAP Client Acct</th>
                        <th className="py-1.5 px-2.5 text-left">MAAP Proposed Customer</th>
                        <th className="py-1.5 px-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRecords.slice(0, 5).map((r) => (
                        <tr key={r.id}>
                          <td className="py-1.5 px-2.5 font-mono text-slate-700">
                            {r.documentNumber || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-600">{r.date || '-'}</td>
                          <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-800">
                            {r.maapClientAccount || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-700 truncate max-w-[220px]">
                            {r.proposedCustomerRaw || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-bold text-slate-900">
                            {formatCurrency(r.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              resetSelection();
              onOpenChange(false);
            }}
            disabled={submitting || clearing}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleUpload}
            disabled={parsedRecords.length === 0 || submitting || clearing}
            className="bg-[#095c7b] hover:bg-[#074760] text-white gap-1.5"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Uploading...
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                Upload &amp; Match ({parsedRecords.length})
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
