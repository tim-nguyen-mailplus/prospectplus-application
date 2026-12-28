'use client';

import { useState } from 'react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { auth } from '@/lib/firebase';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';

interface ParsedFeeRuleRow {
  rowNumber: number;
  companyId: string;
  accountAdminFeeNotApplicable: string;
  fsSurchargeRate: string;
  serviceFuelSurcharge: string;
  fixedFuelSurcharge: string;
}

interface ImportRowError {
  rowNumber: number;
  companyId: string;
  reason: string;
}

interface ImportSummary {
  totalRows: number;
  updatedCompaniesCount: number;
  updatedLeadsCount: number;
  skippedCount: number;
  errors: ImportRowError[];
  message: string;
}

function getFieldIgnoreCase(row: Record<string, any>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const candidate of candidates) {
    const exact = row[candidate];
    if (exact !== undefined && exact !== null && String(exact).trim() !== '') {
      return String(exact).trim();
    }
    const targetLower = candidate.toLowerCase();
    const found = entries.find(([key]) => key.trim().toLowerCase() === targetLower);
    if (found && found[1] !== undefined && found[1] !== null && String(found[1]).trim() !== '') {
      return String(found[1]).trim();
    }
  }
  return '';
}

function mapRawRows(rawRows: Record<string, any>[]): ParsedFeeRuleRow[] {
  return rawRows
    .map((row, idx) => ({
      rowNumber: idx + 2,
      companyId: getFieldIgnoreCase(row, [
        'Company Doc ID',
        'Company ID',
        'companyId',
        'docId',
        'Doc ID',
        'Firebase ID',
        'id',
        'ID',
      ]),
      accountAdminFeeNotApplicable: getFieldIgnoreCase(row, [
        'Account Admin Fee Not Applicable',
        'accountAdminFeeNotApplicable',
        'Admin Fee Not Applicable',
        'adminFeeNotApplicable',
        'Admin Fee Waived',
      ]),
      fsSurchargeRate: getFieldIgnoreCase(row, [
        'FS Surcharge Rate',
        'fsSurchargeRate',
        'Fuel Surcharge Rate',
        'fuelSurchargeRate',
        'serviceFuelSurchargeValue',
        'Surcharge Rate',
        'FS Rate',
      ]),
      serviceFuelSurcharge: getFieldIgnoreCase(row, [
        'Service Fuel Surcharge',
        'serviceFuelSurcharge',
      ]),
      fixedFuelSurcharge: getFieldIgnoreCase(row, [
        'Fixed Fuel Surcharge',
        'fixedFuelSurcharge',
        'Fixed FS',
        'fixedFS',
        'Is Fixed FS',
        'Fixed Rate',
      ]),
    }))
    .filter(
      (r) =>
        r.companyId ||
        r.accountAdminFeeNotApplicable ||
        r.fsSurchargeRate ||
        r.serviceFuelSurcharge ||
        r.fixedFuelSurcharge
    );
}

export function BulkImportCompanyFeeRules() {
  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ParsedFeeRuleRow[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const { toast } = useToast();
  const { user } = useAuth();

  const downloadSampleCSV = () => {
    const headers = [
      'Company Doc ID',
      'Account Admin Fee Not Applicable',
      'FS Surcharge Rate',
      'Fixed Fuel Surcharge',
    ];
    const sampleRows = [
      ['exampleCompanyDocId1', 'Yes', '22.8', 'Yes'],
      ['exampleCompanyDocId2', 'No', 'Default', 'No'],
      ['exampleCompanyDocId3', 'Yes', '0', 'No'],
    ];

    const csvContent = [
      headers.join(','),
      ...sampleRows.map((row) => row.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sample_company_fee_surcharge_update.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const target = event.target;
    const file = target.files?.[0];
    if (!file) return;

    setSummary(null);
    setParsedRows([]);
    setFileName(file.name);
    setIsParsing(true);

    try {
      const lowerName = file.name.toLowerCase();
      let rawRows: Record<string, any>[] = [];

      if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          throw new Error('The uploaded workbook has no sheets.');
        }
        rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(workbook.Sheets[firstSheet], {
          defval: '',
        });
      } else {
        rawRows = await new Promise<Record<string, any>[]>((resolve, reject) => {
          Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            transformHeader: (h) => h.trim(),
            complete: (results) => resolve((results.data as Record<string, any>[]) || []),
            error: (err) => reject(err),
          });
        });
      }

      if (rawRows.length === 0) {
        throw new Error('The uploaded file contains no rows.');
      }

      const mapped = mapRawRows(rawRows);
      if (mapped.length === 0) {
        throw new Error(
          'No valid rows found. Ensure the file has a "Company Doc ID" column and at least one fee or surcharge column.'
        );
      }

      setParsedRows(mapped);
      toast({
        title: 'File Parsed',
        description: `Ready to update ${mapped.length} company row(s) from ${file.name}.`,
      });
    } catch (err: any) {
      setFileName('');
      toast({
        variant: 'destructive',
        title: 'Parse Error',
        description: err?.message || 'Could not parse the selected file.',
      });
    } finally {
      setIsParsing(false);
      target.value = '';
    }
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) return;

    setIsImporting(true);
    setSummary(null);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers['Authorization'] = `Bearer ${idToken}`;
      }

      const res = await fetch('/api/admin/companies/bulk-import-fee-rules', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rows: parsedRows,
          fileName: fileName || 'company_fee_rules_import.csv',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Import failed.');
      }

      if (data.batchId) {
        setLastBatchId(data.batchId);
        setHistoryRefresh((k) => k + 1);
      }

      setSummary({
        totalRows: data.totalRows ?? parsedRows.length,
        updatedCompaniesCount: data.updatedCompaniesCount ?? 0,
        updatedLeadsCount: data.updatedLeadsCount ?? 0,
        skippedCount: data.skippedCount ?? 0,
        errors: Array.isArray(data.errors) ? data.errors : [],
        message: data.message || 'Import completed.',
      });

      toast({
        title: 'Company Fee Rules Updated',
        description: data.message,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Import Error',
        description: err?.message || 'Failed to update company fee and surcharge rules.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-slate-800">
            Expected Columns (CSV or Excel .xlsx / .xls)
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={downloadSampleCSV}
            className="h-7 text-xs bg-white border-slate-200 gap-1.5"
          >
            <Download className="h-3.5 w-3.5 text-[#095c7b]" />
            Download Sample CSV
          </Button>
        </div>
        <ul className="list-disc list-inside space-y-1">
          <li>
            <strong>Company Doc ID</strong> (required): Firestore document ID in{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">companies</code> (also
            accepts <code className="px-1 py-0.5 rounded bg-white border text-[11px]">companyId</code> or{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">docId</code>).
          </li>
          <li>
            <strong>Account Admin Fee Not Applicable</strong> (optional):{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">Yes</code> or{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">No</code>. Leave blank to keep the existing value.
          </li>
          <li>
            <strong>FS Surcharge Rate</strong> (optional): Percentage (e.g.{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">22.8</code> or{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">22.8%</code>),{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">0</code> /{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">Exempt</code> to exempt, or{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">Default</code> to use the MailPlus monthly rate. Leave blank to keep unchanged.
          </li>
          <li>
            <strong>Fixed Fuel Surcharge</strong> (optional):{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">Yes</code> to lock the FS rate so it is never updated from the monthly website rate, or{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">No</code> to follow the monthly website rate. Providing a numeric{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">FS Surcharge Rate</code> (&gt; 0) automatically marks Fixed Fuel Surcharge as{' '}
            <code className="px-1 py-0.5 rounded bg-white border text-[11px]">Yes</code>.
          </li>
        </ul>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <Input
          type="file"
          accept=".csv,.xlsx,.xls"
          onChange={handleFileChange}
          disabled={isParsing || isImporting}
          className="cursor-pointer bg-white"
        />
        <Button
          type="button"
          onClick={handleImport}
          disabled={parsedRows.length === 0 || isParsing || isImporting}
          className="bg-[#095c7b] hover:bg-[#074a63] text-white shrink-0 gap-1.5"
        >
          {isImporting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Updating...
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" />
              Update Companies ({parsedRows.length})
            </>
          )}
        </Button>
      </div>

      {isParsing && (
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#095c7b]" />
          Parsing {fileName}...
        </div>
      )}

      {parsedRows.length > 0 && !summary && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#095c7b]" />
              Preview ({fileName})
            </span>
            <Badge variant="outline" className="text-[11px]">
              {parsedRows.length} rows ready
            </Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50/60 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="py-2 px-3 text-left font-medium">Row</th>
                  <th className="py-2 px-3 text-left font-medium">Company Doc ID</th>
                  <th className="py-2 px-3 text-left font-medium">Account Admin Fee Not Applicable</th>
                  <th className="py-2 px-3 text-left font-medium">FS Surcharge Rate</th>
                  <th className="py-2 px-3 text-left font-medium">Fixed Fuel Surcharge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedRows.slice(0, 5).map((row) => (
                  <tr key={`${row.rowNumber}-${row.companyId}`}>
                    <td className="py-2 px-3 text-slate-500">{row.rowNumber}</td>
                    <td className="py-2 px-3 font-mono text-slate-800">{row.companyId || '-'}</td>
                    <td className="py-2 px-3 text-slate-700">
                      {row.accountAdminFeeNotApplicable || (
                        <span className="text-slate-400 italic">unchanged</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-700">
                      {row.fsSurchargeRate || (
                        <span className="text-slate-400 italic">unchanged</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-700">
                      {row.fixedFuelSurcharge || (
                        <span className="text-slate-400 italic">auto</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsedRows.length > 5 && (
            <div className="px-4 py-2 text-[11px] text-slate-500 bg-slate-50/50 border-t border-slate-100">
              Showing first 5 of {parsedRows.length} rows.
            </div>
          )}
        </div>
      )}

      {summary && (
        <div className="space-y-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-emerald-900">{summary.message}</p>
              <p className="text-emerald-800">
                Total rows: {summary.totalRows} · Updated companies: {summary.updatedCompaniesCount}{' '}
                · Updated leads: {summary.updatedLeadsCount} · Skipped: {summary.skippedCount}
              </p>
            </div>
          </div>

          {summary.errors.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-amber-200 flex items-center gap-2 text-xs font-semibold text-amber-900">
                <AlertCircle className="h-4 w-4 text-amber-600" />
                Skipped Rows ({summary.skippedCount})
              </div>
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-amber-50 text-amber-800 border-b border-amber-200/70">
                    <tr>
                      <th className="py-2 px-3 text-left font-medium">Row</th>
                      <th className="py-2 px-3 text-left font-medium">Company Doc ID</th>
                      <th className="py-2 px-3 text-left font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-200/50">
                    {summary.errors.map((err, idx) => (
                      <tr key={`${err.rowNumber}-${idx}`}>
                        <td className="py-1.5 px-3 text-amber-900">{err.rowNumber}</td>
                        <td className="py-1.5 px-3 font-mono text-amber-900">
                          {err.companyId || '-'}
                        </td>
                        <td className="py-1.5 px-3 text-amber-800">{err.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <ImportHistoryCard
        importType="company_fee_rules"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="company fee rules"
        compact
      />
    </div>
  );
}
