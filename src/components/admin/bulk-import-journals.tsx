'use client';

import React, { useState, useRef, useMemo } from 'react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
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
  BookOpen,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  STANDARD_JOURNAL_FIELDS,
  JournalStandardField,
  autoDetectJournalColumnMappings,
  matrixToJournalRows,
  normalizeAndGroupJournalRows,
  type SkippedJournalRow,
} from '@/lib/journal-import-utils';

type Step = 1 | 2 | 3 | 4;

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(val || 0);

const COMMIT_BATCH_SIZE = 200;

export function BulkImportJournals() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>(1);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [mapping, setMapping] = useState<Record<JournalStandardField, string>>({
    internalId: '',
    lineInternalId: '',
    documentNumber: '',
    entryDate: '',
    status: '',
    headerMemo: '',
    journalMapping: '',
    account: '',
    lineMemo: '',
    debit: '',
    credit: '',
  });

  const [loading, setLoading] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [commitSummary, setCommitSummary] = useState<{
    importedCount: number;
    totalLines: number;
    totalDebit: number;
    totalCredit: number;
    months: string[];
  } | null>(null);

  const { groups, skipped } = useMemo(() => {
    if (rawRows.length === 0) return { groups: [], skipped: [] as SkippedJournalRow[] };
    return normalizeAndGroupJournalRows(rawRows, mapping);
  }, [rawRows, mapping]);

  const totals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    let totalLines = 0;
    for (const g of groups) {
      totalDebit += g.totalDebit;
      totalCredit += g.totalCredit;
      totalLines += g.lines.length;
    }
    return {
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
      netImpact: Math.round((totalCredit - totalDebit) * 100) / 100,
      totalLines,
    };
  }, [groups]);

  const applyParsedMatrix = (matrix: unknown[][]) => {
    const { headers: parsedHeaders, rows } = matrixToJournalRows(matrix);
    if (parsedHeaders.length === 0 || rows.length === 0) {
      toast({
        title: 'Empty File',
        description: 'The selected file has no headers or data rows.',
        variant: 'destructive',
      });
      return;
    }
    setHeaders(parsedHeaders);
    setRawRows(rows);
    setMapping(autoDetectJournalColumnMappings(parsedHeaders));
    setStep(2);
  };

  const handleFileUpload = (file: File) => {
    setFileName(file.name);
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const data = new Uint8Array(evt.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const matrix = XLSX.utils.sheet_to_json(firstSheet, {
            header: 1,
            raw: true,
            defval: '',
          }) as unknown[][];
          applyParsedMatrix(matrix);
        } catch (err: any) {
          toast({
            title: 'Excel Parse Error',
            description: err?.message || 'Could not read Excel workbook.',
            variant: 'destructive',
          });
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    // Use header: false so duplicate NetSuite columns ("Internal ID", "Memo") are preserved
    Papa.parse(file, {
      header: false,
      skipEmptyLines: true,
      complete: (results) => {
        applyParsedMatrix((results.data || []) as unknown[][]);
      },
      error: (err) => {
        toast({
          title: 'CSV Parse Error',
          description: err.message,
          variant: 'destructive',
        });
      },
    });
  };

  const handleDownloadSample = () => {
    const sampleRows = [
      [
        'Internal ID',
        'Internal ID',
        'Document Number',
        'Date',
        'Status',
        'Memo',
        'Journal Mapping',
        'Account',
        'Memo',
        'Amount (Debit)',
        'Amount (Credit)',
      ],
      [
        '5504536',
        '5504536',
        'JNL30370',
        '1/10/2026',
        'Approved for Posting',
        'Star Track accrual Sep26',
        '',
        '41122 Operating Revenue - StarTrack',
        'Star Track accrual Sep26',
        '41384.68',
        '',
      ],
    ];
    const csv = Papa.unparse(sampleRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-journals-netsuite.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCommitImport = async () => {
    if (groups.length === 0) return;
    setLoading(true);
    try {
      const auth = getAuth(app);
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('You must be signed in to import journals.');

      let importedCount = 0;
      let totalLines = 0;
      let totalDebit = 0;
      let totalCredit = 0;
      const allMonths = new Set<string>();

      for (let i = 0; i < groups.length; i += COMMIT_BATCH_SIZE) {
        const chunk = groups.slice(i, i + COMMIT_BATCH_SIZE);
        const res = await fetch('/api/admin/journals/bulk-import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ groups: chunk, fileName: fileName || 'journals_import.csv' }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || 'Failed to import journals');
        }
        if (json.batchId) {
          setLastBatchId(json.batchId);
          setHistoryRefresh((k) => k + 1);
        }
        importedCount += Number(json.importedCount || 0);
        totalLines += Number(json.totalLines || 0);
        totalDebit += Number(json.totalDebit || 0);
        totalCredit += Number(json.totalCredit || 0);
        if (Array.isArray(json.months)) {
          json.months.forEach((m: string) => allMonths.add(m));
        }
      }

      setCommitSummary({
        importedCount,
        totalLines,
        totalDebit: Math.round(totalDebit * 100) / 100,
        totalCredit: Math.round(totalCredit * 100) / 100,
        months: Array.from(allMonths).sort(),
      });
      setStep(4);
      toast({
        title: 'Journals Imported',
        description: `Successfully imported ${importedCount} journal entries (${totalLines} lines).`,
      });
    } catch (err: any) {
      toast({
        title: 'Import Failed',
        description: err?.message || 'An error occurred during import.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setFileName('');
    setHeaders([]);
    setRawRows([]);
    setExpandedIds(new Set());
    setCommitSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const missingRequiredFields = STANDARD_JOURNAL_FIELDS.filter(
    (f) => f.required && !mapping[f.key]
  );

  return (
    <div className="space-y-6">
      {/* Stepper Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
        <div className="flex items-center gap-2 text-xs font-medium">
          {[
            { num: 1, label: 'Upload CSV / Excel' },
            { num: 2, label: 'Map Columns' },
            { num: 3, label: 'Preview & Validate' },
            { num: 4, label: 'Complete' },
          ].map((s, idx) => (
            <React.Fragment key={s.num}>
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg ${
                  step === s.num
                    ? 'bg-[#095c7b] text-white'
                    : step > s.num
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'text-slate-500'
                }`}
              >
                <span className="font-bold">{s.num}.</span>
                <span>{s.label}</span>
              </div>
              {idx < 3 && <ArrowRight className="w-3.5 h-3.5 text-slate-400" />}
            </React.Fragment>
          ))}
        </div>
        {step > 1 && (
          <Button variant="outline" size="sm" onClick={handleReset} disabled={loading}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Start Over
          </Button>
        )}
      </div>

      {/* Franchisee Visibility Notice */}
      <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Finance &amp; Admin Only:</span> Imported journals are
          stored in <code className="font-mono bg-amber-100 px-1 rounded">manual_journal_entries</code>{' '}
          with <code className="font-mono bg-amber-100 px-1 rounded">hiddenFromFranchisees: true</code>.
          They appear in Financial Management Reporting &rarr; <strong>P&amp;L Ledger</strong> for
          Admin/Finance users and are never exposed to franchisee accounts.
        </div>
      </div>

      {/* Step 1: Upload */}
      {step === 1 && (
        <div className="border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center bg-slate-50/50 space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
            <BookOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900">
              Upload NetSuite Journal Export (CSV or Excel)
            </h3>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              Supports multi-line NetSuite journal exports with duplicate{' '}
              <code className="font-mono">Internal ID</code> and{' '}
              <code className="font-mono">Memo</code> columns, <code className="font-mono">Document Number</code>,{' '}
              <code className="font-mono">Date</code> (DD/MM/YYYY), <code className="font-mono">Account</code>,{' '}
              <code className="font-mono">Amount (Debit)</code>, and{' '}
              <code className="font-mono">Amount (Credit)</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
            <Button
              onClick={() => fileInputRef.current?.click()}
              className="bg-[#095c7b] hover:bg-[#074861] text-white"
            >
              <Upload className="w-4 h-4 mr-2" />
              Select CSV / Excel File
            </Button>
            <Button variant="outline" onClick={handleDownloadSample}>
              <Download className="w-4 h-4 mr-2" />
              Download Sample CSV
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Column Mapping */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <FileSpreadsheet className="w-4 h-4 text-[#095c7b]" />
              <span>{fileName}</span>
              <Badge variant="secondary">{rawRows.length.toLocaleString()} rows</Badge>
            </div>
            <Button
              onClick={() => setStep(3)}
              disabled={missingRequiredFields.length > 0}
              className="bg-[#095c7b] hover:bg-[#074861] text-white"
            >
              Preview Grouped Journals
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {STANDARD_JOURNAL_FIELDS.map((field) => (
              <div
                key={field.key}
                className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    {field.label}
                    {field.required && <span className="text-rose-600 ml-1">*</span>}
                  </label>
                  {mapping[field.key] && (
                    <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                      Mapped
                    </Badge>
                  )}
                </div>
                <Select
                  value={mapping[field.key] || '__none__'}
                  onValueChange={(val) =>
                    setMapping((prev) => ({
                      ...prev,
                      [field.key]: val === '__none__' ? '' : val,
                    }))
                  }
                >
                  <SelectTrigger className="h-8 text-xs bg-white">
                    <SelectValue placeholder="Select column..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">— Not Mapped —</SelectItem>
                    {headers.map((h) => (
                      <SelectItem key={h} value={h}>
                        {h}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step 3: Preview & Validate */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Journals</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums">{groups.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Lines</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums">{totals.totalLines}</p>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Total Debit</p>
              <p className="text-lg font-bold text-rose-700 tabular-nums">
                {fmtCurrency(totals.totalDebit)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Total Credit</p>
              <p className="text-lg font-bold text-emerald-700 tabular-nums">
                {fmtCurrency(totals.totalCredit)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Skipped Rows</p>
              <p className="text-lg font-bold text-amber-700 tabular-nums">{skipped.length}</p>
            </div>
          </div>

          {skipped.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                {skipped.length} row(s) skipped due to validation errors:
              </div>
              <ul className="list-disc pl-5 space-y-0.5 max-h-28 overflow-y-auto">
                {skipped.slice(0, 20).map((s, idx) => (
                  <li key={idx}>
                    Row {s.rowIndex} ({s.documentNumber || s.internalId || 'No ID'}): {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50">
                  <TableHead className="w-8"></TableHead>
                  <TableHead>Document #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Header Memo</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead className="text-right">Net P&amp;L Impact</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.slice(0, 100).map((g) => {
                  const isOpen = expandedIds.has(g.deterministicId);
                  return (
                    <React.Fragment key={g.deterministicId}>
                      <TableRow
                        className="cursor-pointer hover:bg-slate-50/80"
                        onClick={() => toggleExpand(g.deterministicId)}
                      >
                        <TableCell>
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 text-slate-500" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-500" />
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-[#095c7b]">
                          {g.documentNumber}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">{g.entryDate}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px]">
                            {g.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs max-w-xs truncate">{g.headerMemo}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {g.lines.length}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums text-rose-700">
                          {g.totalDebit > 0 ? fmtCurrency(g.totalDebit) : '—'}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums text-emerald-700">
                          {g.totalCredit > 0 ? fmtCurrency(g.totalCredit) : '—'}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {fmtCurrency(g.netImpact)}
                        </TableCell>
                      </TableRow>
                      {isOpen && (
                        <TableRow className="bg-slate-50/70">
                          <TableCell colSpan={9} className="p-3">
                            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                              <Table>
                                <TableHeader>
                                  <TableRow className="bg-slate-50 text-[11px]">
                                    <TableHead>#</TableHead>
                                    <TableHead>Account</TableHead>
                                    <TableHead>Class</TableHead>
                                    <TableHead>Line Memo</TableHead>
                                    <TableHead className="text-right">Debit</TableHead>
                                    <TableHead className="text-right">Credit</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {g.lines.map((line) => (
                                    <TableRow key={line.lineNumber} className="text-xs">
                                      <TableCell className="tabular-nums">{line.lineNumber}</TableCell>
                                      <TableCell className="font-medium">{line.account}</TableCell>
                                      <TableCell>
                                        <Badge variant="secondary" className="text-[10px]">
                                          {line.accountClass}
                                        </Badge>
                                      </TableCell>
                                      <TableCell className="text-slate-600">{line.memo}</TableCell>
                                      <TableCell className="text-right tabular-nums text-rose-700">
                                        {line.debit > 0 ? fmtCurrency(line.debit) : '—'}
                                      </TableCell>
                                      <TableCell className="text-right tabular-nums text-emerald-700">
                                        {line.credit > 0 ? fmtCurrency(line.credit) : '—'}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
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

          <div className="flex items-center justify-between pt-2">
            <Button variant="outline" onClick={() => setStep(2)} disabled={loading}>
              Back to Mapping
            </Button>
            <Button
              onClick={handleCommitImport}
              disabled={loading || groups.length === 0}
              className="bg-[#095c7b] hover:bg-[#074861] text-white"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Importing Journals...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 mr-2" />
                  Import {groups.length} Journal Entr{groups.length === 1 ? 'y' : 'ies'}
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Complete */}
      {step === 4 && commitSummary && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900">Journal Import Complete</h3>
            <p className="text-sm text-slate-600">
              Imported <strong>{commitSummary.importedCount}</strong> journal entries (
              <strong>{commitSummary.totalLines}</strong> lines) for months:{' '}
              <span className="font-mono text-xs">{commitSummary.months.join(', ')}</span>.
            </p>
            <p className="text-xs text-slate-500">
              Total Debit: {fmtCurrency(commitSummary.totalDebit)} | Total Credit:{' '}
              {fmtCurrency(commitSummary.totalCredit)}
            </p>
          </div>
          <div className="flex justify-center gap-3">
            <Button variant="outline" onClick={handleReset}>
              Import Another File
            </Button>
            <Button asChild className="bg-[#095c7b] hover:bg-[#074861] text-white">
              <a href="/financial-reporting">View in Financial Reporting (P&amp;L)</a>
            </Button>
          </div>
        </div>
      )}

      <ImportHistoryCard
        importType="journals"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="journal entries"
        compact
      />
    </div>
  );
}
