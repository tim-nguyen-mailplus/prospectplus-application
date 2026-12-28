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
  Receipt,
  Check,
} from 'lucide-react';
import {
  STANDARD_BILL_CREDIT_FIELDS,
  BillCreditStandardField,
  autoDetectBillCreditColumnMappings,
  normalizeAndGroupBillCreditRows,
  generateSampleBillCreditCsv,
  BillCreditImportGroup,
  SkippedBillCreditRow,
} from '@/lib/bill-credit-import-utils';

type Step = 1 | 2 | 3 | 4;

const fmtCurrency = (val: number) =>
  new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(
    val || 0
  );

const DRY_RUN_BATCH_SIZE = 300;
const COMMIT_BATCH_SIZE = 150;

export function BulkImportBillCredits() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>(1);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [mapping, setMapping] = useState<Record<BillCreditStandardField, string>>({
    internalId: '',
    billCreditInternalId: '',
    billCreditNumber: '',
    invoiceInternalId: '',
    invoiceDocumentNumber: '',
    linkedCreditMemoInternalId: '',
    linkedCreditMemoNumber: '',
    linkedFranchiseeInternalId: '',
    memo: '',
    amount: '',
    taxItem: '',
    creditDate: '',
  });

  const [loading, setLoading] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [dryRunSummary, setDryRunSummary] = useState<any>(null);
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [unmatchedRows, setUnmatchedRows] = useState<any[]>([]);
  const [commitSummary, setCommitSummary] = useState<any>(null);

  const { groups, skipped } = useMemo(() => {
    if (rawRows.length === 0) return { groups: [], skipped: [] as SkippedBillCreditRow[] };
    return normalizeAndGroupBillCreditRows(rawRows, mapping);
  }, [rawRows, mapping]);

  const handleFileUpload = (file: File) => {
    setFileName(file.name);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const parsedHeaders = results.meta.fields || [];
        const rows = (results.data || []) as Record<string, any>[];
        if (parsedHeaders.length === 0 || rows.length === 0) {
          toast({
            title: 'Empty CSV',
            description: 'The selected CSV file has no headers or rows.',
            variant: 'destructive',
          });
          return;
        }
        setHeaders(parsedHeaders);
        setRawRows(rows);
        setMapping(autoDetectBillCreditColumnMappings(parsedHeaders));
        setStep(2);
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
    const csv = generateSampleBillCreditCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-bill-credits-netsuite.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadUnmatched = () => {
    if (unmatchedRows.length === 0) return;
    const csv = Papa.unparse(unmatchedRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'unmatched-bill-credits.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const getIdToken = async () => {
    const user = getAuth(app).currentUser;
    if (!user) throw new Error('Not signed in');
    return user.getIdToken();
  };

  const runDryRun = async () => {
    if (groups.length === 0) {
      toast({
        title: 'No valid Bill Credits',
        description: 'Check column mappings and ensure rows have Bill Credit & Invoice IDs.',
        variant: 'destructive',
      });
      return;
    }
    setLoading(true);
    try {
      const token = await getIdToken();
      const allPreviews: any[] = [];
      const allUnmatched: any[] = [];
      let totalBCs = 0;
      let matchedCount = 0;
      let unmatchedCount = 0;
      let fullCreditsCount = 0;
      let partialCreditsCount = 0;
      let clawbackAlertsCount = 0;
      let totalClawbackIncGst = 0;
      let totalCreditedIncGst = 0;

      for (let i = 0; i < groups.length; i += DRY_RUN_BATCH_SIZE) {
        const slice: BillCreditImportGroup[] = groups.slice(i, i + DRY_RUN_BATCH_SIZE);
        const res = await fetch('/api/admin/bill-credits/bulk-import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ groups: slice, dryRun: true }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Dry run failed');
        totalBCs += data.summary.totalBillCredits;
        matchedCount += data.summary.matchedCount;
        unmatchedCount += data.summary.unmatchedCount;
        fullCreditsCount += data.summary.fullCreditsCount;
        partialCreditsCount += data.summary.partialCreditsCount;
        clawbackAlertsCount += data.summary.clawbackAlertsCount;
        totalClawbackIncGst += data.summary.totalClawbackIncGst;
        totalCreditedIncGst += data.summary.totalCreditedIncGst;
        allPreviews.push(...(data.previewRows || []));
        allUnmatched.push(...(data.unmatchedRows || []));
      }

      setDryRunSummary({
        totalBillCredits: totalBCs,
        matchedCount,
        unmatchedCount,
        fullCreditsCount,
        partialCreditsCount,
        clawbackAlertsCount,
        totalClawbackIncGst: Number(totalClawbackIncGst.toFixed(2)),
        totalCreditedIncGst: Number(totalCreditedIncGst.toFixed(2)),
      });
      setPreviewRows(allPreviews);
      setUnmatchedRows(allUnmatched);
      setStep(3);
    } catch (err: any) {
      toast({
        title: 'Dry Run Error',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const runCommit = async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      let importedCount = 0;
      let unmatchedCount = 0;
      let billsMarkedCreditedCount = 0;
      let billsPartialCreditCount = 0;
      let clawbackAlertsCount = 0;
      let glPostedCount = 0;
      let totalCreditedIncGst = 0;

      for (let i = 0; i < groups.length; i += COMMIT_BATCH_SIZE) {
        const slice = groups.slice(i, i + COMMIT_BATCH_SIZE);
        const res = await fetch('/api/admin/bill-credits/bulk-import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            groups: slice,
            dryRun: false,
            fileName: fileName || 'bill_credits_import.csv',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Commit failed');
        if (data.batchId) {
          setLastBatchId(data.batchId);
          setHistoryRefresh((k) => k + 1);
        }
        importedCount += data.summary.importedCount;
        unmatchedCount += data.summary.unmatchedCount;
        billsMarkedCreditedCount += data.summary.billsMarkedCreditedCount;
        billsPartialCreditCount += data.summary.billsPartialCreditCount;
        clawbackAlertsCount += data.summary.clawbackAlertsCount;
        glPostedCount += data.summary.glPostedCount;
        totalCreditedIncGst += data.summary.totalCreditedIncGst;
      }

      setCommitSummary({
        totalBillCredits: groups.length,
        importedCount,
        unmatchedCount,
        billsMarkedCreditedCount,
        billsPartialCreditCount,
        clawbackAlertsCount,
        glPostedCount,
        totalCreditedIncGst: Number(totalCreditedIncGst.toFixed(2)),
      });
      setStep(4);
      toast({
        title: 'Bill Credits Imported',
        description: `Imported ${importedCount} bill credit(s) and posted ${glPostedCount} GL entries.`,
      });
    } catch (err: any) {
      toast({
        title: 'Import Error',
        description: err.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const resetAll = () => {
    setStep(1);
    setFileName('');
    setHeaders([]);
    setRawRows([]);
    setDryRunSummary(null);
    setPreviewRows([]);
    setUnmatchedRows([]);
    setCommitSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* 4-Step Stepper */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
        {[
          { num: 1, label: 'Upload CSV' },
          { num: 2, label: 'Map & Parse Memo' },
          { num: 3, label: 'Dry Run Preview' },
          { num: 4, label: 'Commit & Results' },
        ].map((s, idx) => {
          const active = step === s.num;
          const done = step > s.num;
          return (
            <React.Fragment key={s.num}>
              <div className="flex items-center gap-2">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                    done
                      ? 'bg-emerald-600 text-white'
                      : active
                      ? 'bg-[#095c7b] text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : s.num}
                </div>
                <span
                  className={`text-xs font-semibold ${
                    active ? 'text-[#095c7b]' : 'text-slate-600'
                  }`}
                >
                  {s.label}
                </span>
              </div>
              {idx < 3 && <ArrowRight className="w-3.5 h-3.5 text-slate-400" />}
            </React.Fragment>
          );
        })}
      </div>

      {/* Step 1: Upload */}
      {step === 1 && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileUpload(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-[#095c7b] rounded-xl p-10 text-center cursor-pointer transition-colors bg-slate-50/60"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
            />
            <Receipt className="w-10 h-10 text-[#095c7b] mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-800">
              Drop NetSuite Bill Credit CSV here or click to browse
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Automatically parses <code>Memo</code> lines (e.g.{' '}
              <code>-4 x Pick up and Delivery from PO @ $21.50</code>) and{' '}
              <code>Tax</code> rows, and links to Credit Memos &amp; Franchisee Bills
            </p>
          </div>

          <div className="flex items-center justify-between">
            <Button variant="outline" size="sm" onClick={handleDownloadSample}>
              <Download className="w-4 h-4 mr-1.5" />
              Download Sample Bill Credit CSV
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Map Columns */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                File: {fileName} ({rawRows.length} CSV rows → {groups.length} grouped Bill Credits)
              </p>
              {skipped.length > 0 && (() => {
                const zeroCount = skipped.filter((r) => r.reason === 'Zero Amount row').length;
                const otherCount = skipped.length - zeroCount;
                const parts: string[] = [];
                if (zeroCount > 0) parts.push(`${zeroCount} zero-amount ($0.00) row(s)`);
                if (otherCount > 0) parts.push(`${otherCount} row(s) with missing IDs`);
                return (
                  <p className="text-xs text-amber-700">
                    {skipped.length} row(s) skipped ({parts.join(', ')}).
                  </p>
                );
              })()}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={resetAll}>
                <RotateCcw className="w-4 h-4 mr-1.5" />
                Reset
              </Button>
              <Button
                size="sm"
                className="bg-[#095c7b] hover:bg-[#07475f] text-white"
                onClick={runDryRun}
                disabled={loading || groups.length === 0}
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 mr-1.5" />
                )}
                Run Dry Run Validation
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {STANDARD_BILL_CREDIT_FIELDS.map((f) => (
              <div
                key={f.key}
                className="p-2.5 border border-slate-200 rounded-lg bg-white space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    {f.label}
                  </span>
                  {f.required && (
                    <Badge variant="outline" className="text-[10px] text-rose-600 border-rose-200">
                      Required
                    </Badge>
                  )}
                </div>
                <Select
                  value={mapping[f.key] || '__none__'}
                  onValueChange={(val) =>
                    setMapping((prev) => ({
                      ...prev,
                      [f.key]: val === '__none__' ? '' : val,
                    }))
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select CSV column" />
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

          {groups.length > 0 && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 border-b">
                Parsed Bill Credit Lines Preview (First 5)
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>BC #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Linked CM #</TableHead>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Franchisee ID</TableHead>
                    <TableHead>Parsed Items</TableHead>
                    <TableHead className="text-right">Ex-GST</TableHead>
                    <TableHead className="text-right">GST (Tax)</TableHead>
                    <TableHead className="text-right">Inc-GST</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.slice(0, 5).map((g) => (
                    <TableRow key={g.deterministicId}>
                      <TableCell className="font-mono text-xs">{g.billCreditNumber}</TableCell>
                      <TableCell className="text-xs">{g.creditDate || '—'}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {g.linkedCreditMemoNumber || g.linkedCreditMemoInternalId || '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{g.invoiceDocumentNumber}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {g.linkedFranchiseeInternalId || '—'}
                      </TableCell>
                      <TableCell className="text-xs">
                        {g.lines.map((l) => `${l.quantity}× ${l.itemName}`).join(', ')}
                      </TableCell>
                      <TableCell className="text-right text-xs">{fmtCurrency(g.amountExGst)}</TableCell>
                      <TableCell className="text-right text-xs">{fmtCurrency(g.gstAmount)}</TableCell>
                      <TableCell className="text-right text-xs font-semibold">
                        {fmtCurrency(g.amountIncGst)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}

      {/* Step 3: Dry Run Preview */}
      {step === 3 && dryRunSummary && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div className="p-3 rounded-lg border bg-white">
              <div className="text-[11px] text-slate-500">Total BCs</div>
              <div className="text-lg font-bold">{dryRunSummary.totalBillCredits}</div>
            </div>
            <div className="p-3 rounded-lg border bg-emerald-50 border-emerald-200">
              <div className="text-[11px] text-emerald-700">Matched Bills</div>
              <div className="text-lg font-bold text-emerald-800">{dryRunSummary.matchedCount}</div>
            </div>
            <div className="p-3 rounded-lg border bg-amber-50 border-amber-200">
              <div className="text-[11px] text-amber-700">Full / Partial</div>
              <div className="text-lg font-bold text-amber-800">
                {dryRunSummary.fullCreditsCount} / {dryRunSummary.partialCreditsCount}
              </div>
            </div>
            <div className="p-3 rounded-lg border bg-rose-50 border-rose-200">
              <div className="text-[11px] text-rose-700">Clawback Alerts</div>
              <div className="text-lg font-bold text-rose-800">
                {dryRunSummary.clawbackAlertsCount}
              </div>
            </div>
            <div className="p-3 rounded-lg border bg-slate-50">
              <div className="text-[11px] text-slate-600">Unmatched</div>
              <div className="text-lg font-bold">{dryRunSummary.unmatchedCount}</div>
            </div>
            <div className="p-3 rounded-lg border bg-white">
              <div className="text-[11px] text-slate-500">Total Credited</div>
              <div className="text-lg font-bold text-[#095c7b]">
                {fmtCurrency(dryRunSummary.totalCreditedIncGst)}
              </div>
            </div>
          </div>

          {dryRunSummary.clawbackAlertsCount > 0 && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                <strong>Post-Transfer Clawback Alert:</strong> {dryRunSummary.clawbackAlertsCount}{' '}
                bill(s) totaling {fmtCurrency(dryRunSummary.totalClawbackIncGst)} were already
                transferred on a Thursday payout and will be flagged as <strong>Pending Offset</strong>.
              </span>
            </div>
          )}

          <Tabs defaultValue="matched">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TabsList>
                <TabsTrigger value="matched">
                  Matched Preview ({previewRows.length})
                </TabsTrigger>
                <TabsTrigger value="unmatched">
                  Unmatched ({unmatchedRows.length})
                </TabsTrigger>
              </TabsList>

              <div className="flex items-center gap-2">
                {unmatchedRows.length > 0 && (
                  <Button variant="outline" size="sm" onClick={handleDownloadUnmatched}>
                    <Download className="w-4 h-4 mr-1.5" />
                    Export Unmatched CSV
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setStep(2)}>
                  Back to Mapping
                </Button>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={runCommit}
                  disabled={loading || dryRunSummary.matchedCount === 0}
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 mr-1.5" />
                  )}
                  Commit {dryRunSummary.matchedCount} Bill Credit(s)
                </Button>
              </div>
            </div>

            <TabsContent value="matched" className="border rounded-lg overflow-hidden mt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>BC #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Linked CM #</TableHead>
                    <TableHead>Bill #</TableHead>
                    <TableHead>Franchisee</TableHead>
                    <TableHead className="text-right">BC Inc-GST</TableHead>
                    <TableHead className="text-right">Gross Bill</TableHead>
                    <TableHead className="text-right">Net Payable</TableHead>
                    <TableHead>Clawback</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewRows.slice(0, 100).map((r) => (
                    <TableRow key={r.billCreditId}>
                      <TableCell className="font-mono text-xs">{r.billCreditNumber}</TableCell>
                      <TableCell className="text-xs">{r.creditDate || '—'}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {r.linkedCreditMemoNumber || '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{r.billId}</TableCell>
                      <TableCell className="text-xs">
                        <div>{r.franchiseeName}</div>
                        {(r.linkedFranchiseeInternalId || r.franchiseeId) && (
                          <div className="font-mono text-[11px] text-slate-500">
                            ID: {r.linkedFranchiseeInternalId || r.franchiseeId}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold text-amber-700">
                        -{fmtCurrency(r.amountIncGst)}
                      </TableCell>
                      <TableCell className="text-right text-xs">{fmtCurrency(r.billTotalIncGst)}</TableCell>
                      <TableCell className="text-right text-xs font-semibold">
                        {fmtCurrency(r.netPayableIncGst)}
                      </TableCell>
                      <TableCell>
                        {r.clawbackIncGst > 0 ? (
                          <Badge className="text-[10px] bg-rose-600 text-white">
                            Offset {fmtCurrency(r.clawbackIncGst)}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">
                            {r.creditType}
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TabsContent>

            <TabsContent value="unmatched" className="border rounded-lg overflow-hidden mt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>BC #</TableHead>
                    <TableHead>Invoice Internal ID</TableHead>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Linked CM #</TableHead>
                    <TableHead>Franchisee ID</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unmatchedRows.map((u, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="font-mono text-xs">{u.billCreditNumber}</TableCell>
                      <TableCell className="font-mono text-xs">{u.invoiceInternalId}</TableCell>
                      <TableCell className="font-mono text-xs">{u.invoiceDocumentNumber}</TableCell>
                      <TableCell className="font-mono text-xs">{u.linkedCreditMemoNumber}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {u.linkedFranchiseeInternalId || '—'}
                      </TableCell>
                      <TableCell className="text-right text-xs">{fmtCurrency(u.amountIncGst)}</TableCell>
                      <TableCell className="text-xs text-rose-600">{u.reason}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TabsContent>
          </Tabs>
        </div>
      )}

      {/* Step 4: Results */}
      {step === 4 && commitSummary && (
        <div className="p-6 border border-emerald-200 bg-emerald-50/60 rounded-xl space-y-4">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="w-6 h-6" />
            <h3 className="text-base font-bold">Bill Credit Import Complete</h3>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 bg-white rounded-lg border">
              <div className="text-xs text-slate-500">BC Docs Created</div>
              <div className="text-xl font-bold">{commitSummary.importedCount}</div>
            </div>
            <div className="p-3 bg-white rounded-lg border">
              <div className="text-xs text-slate-500">Bills Marked Credited</div>
              <div className="text-xl font-bold">{commitSummary.billsMarkedCreditedCount}</div>
            </div>
            <div className="p-3 bg-white rounded-lg border">
              <div className="text-xs text-slate-500">Clawback Alerts</div>
              <div className="text-xl font-bold text-rose-600">{commitSummary.clawbackAlertsCount}</div>
            </div>
            <div className="p-3 bg-white rounded-lg border">
              <div className="text-xs text-slate-500">GL Entries Posted</div>
              <div className="text-xl font-bold">{commitSummary.glPostedCount}</div>
            </div>
            <div className="p-3 bg-white rounded-lg border">
              <div className="text-xs text-slate-500">Total Credited</div>
              <div className="text-xl font-bold text-[#095c7b]">
                {fmtCurrency(commitSummary.totalCreditedIncGst)}
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={resetAll}>
            <RotateCcw className="w-4 h-4 mr-1.5" />
            Import Another Bill Credit CSV
          </Button>
        </div>
      )}

      <ImportHistoryCard
        importType="bill_credits"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="bill credits"
        compact
      />
    </div>
  );
}
