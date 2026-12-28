'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import { PageHeader } from '@/components/ui/page-header';
import Papa from 'papaparse';
import {
  Upload,
  HelpCircle,
  Download,
  CheckCircle2,
  RotateCcw,
  Eye,
  History,
  AlertTriangle,
  ArrowLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';

interface StandardField {
  key: string;
  label: string;
  required: boolean;
  desc: string;
  aliases?: string[];
}

const standardFields: StandardField[] = [
  { key: 'internalId', label: 'Internal ID', required: true, desc: 'Unique identifier for the location' },
  { key: 'name', label: 'Name', required: true, desc: 'Name of the location' },
  { key: 'address1', label: 'Address 1', required: false, desc: 'Primary address' },
  { key: 'address2', label: 'Address 2', required: false, desc: 'Secondary address' },
  { key: 'state', label: 'State', required: true, desc: 'e.g. NSW' },
  { key: 'suburb', label: 'Suburb', required: true, desc: 'e.g. Sydney' },
  { key: 'postCode', label: 'Post Code', required: true, desc: 'e.g. 2000' },
  { key: 'phone', label: 'Phone', required: false, desc: 'Contact phone number' },
  { key: 'siteAccessCode', label: 'Site Access Code', required: false, desc: 'Site access information' },
  {
    key: 'locationType',
    label: 'Non-Customer Type',
    required: true,
    desc: 'Type of location (e.g. AusPost)',
    aliases: ['Non-Customer Location Type', 'Location Type'],
  },
  {
    key: 'latitude',
    label: 'Latitude',
    required: false,
    desc: 'Geographic latitude (e.g. -37.8053)',
    aliases: ['Lat'],
  },
  {
    key: 'longitude',
    label: 'Longitude',
    required: false,
    desc: 'Geographic longitude (e.g. 144.9964)',
    aliases: ['Lng', 'Lon', 'Long'],
  },
];

interface ImportSummary {
  totalRows: number;
  validRows: number;
  failed: number;
  created: number;
  updated: number;
  unchanged: number;
}

interface SampleChange {
  internalId: string;
  changedFields: { field: string; oldValue: string; newValue: string }[];
}

interface SampleError {
  rowNumber: number;
  internalId: string;
  missing: string[];
}

interface ImportLogEntry {
  id: string;
  fileName: string;
  status: 'applied' | 'reverted';
  createdAt: string;
  importedBy?: string;
  revertedAt?: string;
  revertedBy?: string;
  summary?: ImportSummary;
}

interface ImportLocationsClientProps {
  embedded?: boolean;
}

export function ImportLocationsClient({ embedded = false }: ImportLocationsClientProps = {}) {
  const { user } = useAuth();
  const { toast } = useToast();

  // Navigation / Step state
  const [step, setStep] = useState<number>(1);

  // Step 2 (CSV & Mapping) state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<any[]>([]);
  const [columnMappings, setColumnMappings] = useState<Record<string, string>>({});

  // Preview (Dry Run) state
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [previewData, setPreviewData] = useState<{
    summary: ImportSummary;
    sampleChanges: SampleChange[];
    sampleErrors: SampleError[];
  } | null>(null);

  // Step 3 (Import Execution) state
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    summary: ImportSummary;
    sampleChanges: SampleChange[];
    sampleErrors: SampleError[];
  } | null>(null);

  // Import History & Revert state
  const [historyLogs, setHistoryLogs] = useState<ImportLogEntry[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [revertTargetBatch, setRevertTargetBatch] = useState<ImportLogEntry | null>(null);
  const [isReverting, setIsReverting] = useState<boolean>(false);

  const requiredFields = useMemo(() => standardFields.filter((f) => f.required), []);
  const missingRequiredMappings = useMemo(() => {
    return requiredFields.filter((f) => !Object.values(columnMappings).includes(f.key));
  }, [columnMappings, requiredFields]);
  const allRequiredMapped = missingRequiredMappings.length === 0;

  const getAuthHeaders = useCallback(async () => {
    const token = await user?.getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [user]);

  const fetchHistory = useCallback(async () => {
    if (!user) return;
    setIsLoadingHistory(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/partner-locations/import', { headers });
      const data = await res.json();
      if (res.ok && data.success) {
        setHistoryLogs(data.logs || []);
      }
    } catch (err) {
      console.error('Failed to load import history:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [user, getAuthHeaders]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Download Sample CSV
  const handleDownloadSample = () => {
    const headers = standardFields.map((f) => f.label).join(',');
    const sampleRow = [
      '27852',
      'Abbotsford DC',
      '45 Grosvenor St',
      '',
      'VIC',
      'Abbotsford',
      '3067',
      '',
      '',
      'AusPost',
      '-37.8053',
      '144.9964',
    ]
      .map((val) => (val.includes(',') ? `"${val}"` : val))
      .join(',');

    const csvContent = `${headers}\n${sampleRow}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'partner_locations_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // PapaParse CSV Upload Handling
  const handleCsvUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setCsvFile(file);
    setPreviewData(null);
    setImportResult(null);
    setLastBatchId(null);

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        if (results.data.length === 0) {
          toast({
            variant: 'destructive',
            title: 'Empty File',
            description: 'The uploaded CSV file has no records.',
          });
          return;
        }

        const headers = results.meta.fields || [];
        setCsvHeaders(headers);
        setCsvRows(results.data);

        // Auto-mapping logic with alias support (first matching column wins)
        const mappings: Record<string, string> = {};
        const usedKeys = new Set<string>();
        headers.forEach((header) => {
          const normalizedHeader = header.toLowerCase().replace(/[^a-z0-9]/g, '');
          const match = standardFields.find((field) => {
            if (usedKeys.has(field.key)) return false;
            const candidates = [field.label, field.key, ...(field.aliases || [])];
            return candidates.some(
              (c) => c.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedHeader
            );
          });
          if (match) {
            mappings[header] = match.key;
            usedKeys.add(match.key);
          }
        });
        setColumnMappings(mappings);

        toast({
          title: 'CSV Loaded',
          description: `Parsed ${results.data.length} records from ${file.name}.`,
        });
        setStep(2);
      },
      error: (err) => {
        console.error('PapaParse error:', err);
        toast({
          variant: 'destructive',
          title: 'File Error',
          description: 'Failed to read the CSV file.',
        });
      },
    });
  };

  const buildMappedPayload = useCallback(() => {
    return csvRows.map((row) => {
      const mapped: Record<string, string> = {};
      for (const field of standardFields) {
        const header = Object.keys(columnMappings).find((k) => columnMappings[k] === field.key);
        const val = header && row[header] !== undefined && row[header] !== null ? String(row[header]).trim() : '';
        mapped[field.key] = val;
      }
      return mapped;
    });
  }, [csvRows, columnMappings]);

  const handleMappingChange = (header: string, targetKey: string) => {
    setPreviewData(null);
    setColumnMappings((prev) => {
      const next = { ...prev };
      if (targetKey === '__ignore__') {
        delete next[header];
      } else {
        // Ensure one CSV column per target field
        for (const existingHeader of Object.keys(next)) {
          if (next[existingHeader] === targetKey) {
            delete next[existingHeader];
          }
        }
        next[header] = targetKey;
      }
      return next;
    });
  };

  // Dry-run Preview
  const handlePreviewChanges = async () => {
    setIsPreviewing(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/partner-locations/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rows: buildMappedPayload(),
          fileName: csvFile?.name || 'partner_locations.csv',
          dryRun: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to preview changes.');
      }
      setPreviewData({
        summary: data.summary,
        sampleChanges: data.sampleChanges || [],
        sampleErrors: data.sampleErrors || [],
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Preview Failed',
        description: err?.message || 'Could not preview changes.',
      });
    } finally {
      setIsPreviewing(false);
    }
  };

  // Execute Final Bulk Import (only creates new + updates changed)
  const executeImport = async () => {
    setIsImporting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/partner-locations/import', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rows: buildMappedPayload(),
          fileName: csvFile?.name || 'partner_locations.csv',
          dryRun: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Bulk import failed.');
      }

      setLastBatchId(data.batchId || null);
      setImportResult({
        summary: data.summary,
        sampleChanges: data.sampleChanges || [],
        sampleErrors: data.sampleErrors || [],
      });
      setStep(3);
      await fetchHistory();

      toast({
        title: 'Import Complete',
        description: `Created ${data.summary.created}, updated ${data.summary.updated}, skipped ${data.summary.unchanged} unchanged.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Import Failed',
        description: err?.message || 'An error occurred during import.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  // Revert a specific import batch
  const handleConfirmRevert = async () => {
    if (!revertTargetBatch) return;
    setIsReverting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/partner-locations/import/revert', {
        method: 'POST',
        headers,
        body: JSON.stringify({ batchId: revertTargetBatch.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Revert failed.');
      }

      toast({
        title: 'Import Reverted',
        description: `Deleted ${data.deletedCreatedCount} created and restored ${data.restoredUpdatedCount} updated locations.`,
      });
      setRevertTargetBatch(null);
      await fetchHistory();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Revert Failed',
        description: err?.message || 'Could not revert import batch.',
      });
    } finally {
      setIsReverting(false);
    }
  };

  const activeBatchLog = useMemo(() => {
    if (!lastBatchId) return null;
    return historyLogs.find((l) => l.id === lastBatchId) || {
      id: lastBatchId,
      fileName: csvFile?.name || 'partner_locations.csv',
      status: 'applied' as const,
      createdAt: new Date().toISOString(),
      summary: importResult?.summary,
    };
  }, [lastBatchId, historyLogs, csvFile, importResult]);

  return (
    <div className={embedded ? 'flex flex-col gap-6' : 'flex flex-col gap-6 max-w-5xl mx-auto min-h-screen p-4 md:p-6'}>
      {/* Page Header */}
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            Upload a CSV to create new partner locations or update changed ones. Unchanged records are skipped.
          </p>
          <div className="flex items-center gap-1.5 text-xs bg-slate-50 p-1 border border-slate-200 rounded-lg">
            {[1, 2, 3].map((s) => (
              <div
                key={s}
                className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                  step === s
                    ? 'bg-[#095c7b] text-white shadow-sm'
                    : step > s
                      ? 'text-[#095c7b] font-bold'
                      : 'text-slate-400'
                }`}
              >
                Step {s}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <PageHeader
          title="Bulk Import Partner Locations"
          description="Import or update partner locations (e.g., AusPost, Toll, Banks) using a CSV sheet. Only changed records are updated."
          actions={
            <div className="flex items-center gap-2 text-xs md:text-sm bg-white p-1 border border-[#1A3D33]/10 rounded-lg shadow-xs">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                    step === s
                      ? 'bg-[#095c7b] text-white shadow-sm'
                      : step > s
                        ? 'text-[#095c7b] font-bold'
                        : 'text-slate-400'
                  }`}
                >
                  Step {s}
                </div>
              ))}
            </div>
          }
        />
      )}

      {/* STEP 1: GUIDE AND TEMPLATE DOWNLOAD */}
      {step === 1 && (
        <Card className="shadow-md border border-slate-200 bg-white">
          <CardHeader className="bg-slate-50/50">
            <CardTitle className="text-[#095c7b] flex items-center gap-2">
              <HelpCircle className="h-5 w-5" /> Step 1: Format Guide & Template
            </CardTitle>
            <CardDescription>
              The Internal ID is used to match existing records. Existing records are only updated when one or more fields actually change.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 pt-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3 p-4 bg-[#095c7b]/5 border border-[#095c7b]/20 rounded-lg">
                <h4 className="font-bold text-[#095c7b] flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" /> Formatting Rules & Mandatory Columns
                </h4>
                <div className="text-xs text-slate-700 space-y-2">
                  <p>The following columns are mandatory:</p>
                  <ul className="list-disc list-inside pl-2 space-y-1 font-semibold text-[#095c7b]">
                    <li>Internal ID</li>
                    <li>Name</li>
                    <li>State</li>
                    <li>Suburb</li>
                    <li>Post Code</li>
                    <li>Non-Customer Type (or Non-Customer Location Type)</li>
                  </ul>
                  <p className="pt-1">
                    <strong>Optional Columns:</strong> Address 1, Address 2, Phone, Site Access Code, Latitude, Longitude.
                  </p>
                </div>
              </div>

              <div className="space-y-3 p-4 bg-[#eaf143]/10 border border-[#eaf143]/40 rounded-lg flex flex-col justify-between">
                <div>
                  <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Download className="h-4 w-4 text-slate-800" /> Need a starting template?
                  </h4>
                  <p className="text-xs text-slate-600 mt-1">
                    Download our pre-structured template CSV file with all standard fields pre-filled as headers.
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="w-full mt-2 font-semibold border-slate-300"
                  onClick={handleDownloadSample}
                >
                  Download Starter CSV Template
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-slate-700 font-semibold">Ready? Upload your CSV file:</Label>
              <div className="border-2 border-dashed border-slate-300 rounded-lg p-10 flex flex-col items-center justify-center bg-slate-50 hover:bg-slate-100/50 transition-colors cursor-pointer relative">
                <input
                  type="file"
                  accept=".csv"
                  onChange={handleCsvUpload}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <Upload className="h-10 w-10 text-slate-400 mb-3" />
                <span className="font-semibold text-slate-700 text-sm">Drag & drop your CSV here</span>
                <span className="text-xs text-slate-400 mt-1">Supports files up to 10MB</span>
              </div>
            </div>
          </CardContent>
          <CardFooter className="bg-slate-50/50 justify-end py-3">
            <span className="text-xs text-slate-500">Step 1 of 3</span>
          </CardFooter>
        </Card>
      )}

      {/* STEP 2: MAP, PREVIEW DIFF & EXECUTE */}
      {step === 2 && (
        <Card className="shadow-md border border-slate-200 bg-white">
          <CardHeader className="bg-slate-50/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-[#095c7b]">Step 2: Map Fields, Preview Changes & Execute</CardTitle>
                <CardDescription>
                  File: <strong>{csvFile?.name}</strong> ({csvRows.length} rows). Missing mandatory columns:{' '}
                  <span className={missingRequiredMappings.length > 0 ? 'text-red-600 font-semibold' : ''}>
                    {missingRequiredMappings.map((m) => m.label).join(', ') || 'None'}
                  </span>
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setStep(1);
                  setCsvFile(null);
                  setPreviewData(null);
                }}
              >
                <ArrowLeft className="h-4 w-4 mr-1.5" /> Change File
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-6 pt-6">
            {/* Field Mapping Table */}
            <div className="border rounded-lg overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50">
                    <TableHead className="text-xs font-semibold">CSV Column</TableHead>
                    <TableHead className="text-xs font-semibold">Sample Value (Row 1)</TableHead>
                    <TableHead className="text-xs font-semibold">Maps To Field</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {csvHeaders.map((header) => {
                    const currentTarget = columnMappings[header] || '__ignore__';
                    const sampleVal = csvRows[0]?.[header] ?? '';
                    return (
                      <TableRow key={header}>
                        <TableCell className="font-medium text-xs text-slate-800">{header}</TableCell>
                        <TableCell className="text-xs text-slate-500 max-w-[220px] truncate">
                          {String(sampleVal) || <span className="italic text-slate-400">(empty)</span>}
                        </TableCell>
                        <TableCell className="w-[240px]">
                          <Select
                            value={currentTarget}
                            onValueChange={(val) => handleMappingChange(header, val)}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Ignore column" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__ignore__">-- Ignore Column --</SelectItem>
                              {standardFields.map((f) => (
                                <SelectItem key={f.key} value={f.key}>
                                  {f.label} {f.required ? '*' : ''}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                variant="outline"
                className="flex-1 border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                onClick={handlePreviewChanges}
                disabled={!allRequiredMapped || isPreviewing || isImporting}
              >
                <Eye className="h-4 w-4 mr-2" />
                {isPreviewing ? 'Checking Firestore...' : 'Preview Changes (Dry Run)'}
              </Button>
              <Button
                className="flex-1 bg-[#095c7b] hover:bg-[#053647] text-white"
                onClick={executeImport}
                disabled={!allRequiredMapped || isImporting || isPreviewing}
              >
                {isImporting ? 'Importing...' : 'Execute Import'}
              </Button>
            </div>

            {/* Preview Results */}
            {previewData && (
              <div className="space-y-4 p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-white rounded-md border">
                    <p className="text-xs text-slate-500">New (Create)</p>
                    <p className="text-xl font-bold text-emerald-700">{previewData.summary.created}</p>
                  </div>
                  <div className="p-3 bg-white rounded-md border">
                    <p className="text-xs text-slate-500">Changed (Update)</p>
                    <p className="text-xl font-bold text-blue-700">{previewData.summary.updated}</p>
                  </div>
                  <div className="p-3 bg-white rounded-md border">
                    <p className="text-xs text-slate-500">Unchanged (Skip)</p>
                    <p className="text-xl font-bold text-slate-600">{previewData.summary.unchanged}</p>
                  </div>
                  <div className="p-3 bg-white rounded-md border">
                    <p className="text-xs text-slate-500">Invalid (Skip)</p>
                    <p className="text-xl font-bold text-red-600">{previewData.summary.failed}</p>
                  </div>
                </div>

                {previewData.sampleErrors.length > 0 && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" /> Rows Missing Required Fields (showing up to 25):
                    </p>
                    <ul className="list-disc list-inside space-y-0.5">
                      {previewData.sampleErrors.map((err, idx) => (
                        <li key={idx}>
                          Row {err.rowNumber} (Internal ID: {err.internalId || 'missing'}) — missing:{' '}
                          <strong>{err.missing.join(', ')}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {previewData.sampleChanges.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Sample Field Updates (showing {previewData.sampleChanges.length} of{' '}
                      {previewData.summary.updated}):
                    </p>
                    <div className="border rounded-md bg-white overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-slate-50">
                            <TableHead className="text-xs">Internal ID</TableHead>
                            <TableHead className="text-xs">Field</TableHead>
                            <TableHead className="text-xs">Current Value</TableHead>
                            <TableHead className="text-xs">New CSV Value</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {previewData.sampleChanges.flatMap((c) =>
                            c.changedFields.map((cf, i) => (
                              <TableRow key={`${c.internalId}-${cf.field}-${i}`}>
                                <TableCell className="text-xs font-mono">{c.internalId}</TableCell>
                                <TableCell className="text-xs font-semibold">{cf.field}</TableCell>
                                <TableCell className="text-xs text-slate-500">
                                  {cf.oldValue || <span className="italic text-slate-400">(empty)</span>}
                                </TableCell>
                                <TableCell className="text-xs text-blue-700 font-medium">
                                  {cf.newValue || <span className="italic text-slate-400">(empty)</span>}
                                </TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
          <CardFooter className="bg-slate-50/50 justify-end py-3">
            <span className="text-xs text-slate-500">Step 2 of 3</span>
          </CardFooter>
        </Card>
      )}

      {/* STEP 3: RESULTS */}
      {step === 3 && importResult && (
        <Card className="shadow-md border border-slate-200 bg-white">
          <CardHeader className="bg-green-50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-green-800 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" /> Import Complete
              </CardTitle>
              {activeBatchLog && activeBatchLog.status === 'applied' && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setRevertTargetBatch(activeBatchLog)}
                >
                  <RotateCcw className="h-4 w-4 mr-1.5" /> Revert This Import
                </Button>
              )}
              {activeBatchLog && activeBatchLog.status === 'reverted' && (
                <Badge variant="secondary">Reverted</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-6">
            <p className="text-sm text-slate-700">
              Processed <strong>{importResult.summary.totalRows}</strong> total records.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-emerald-50 rounded-md border border-emerald-200">
                <p className="text-xs text-emerald-700">Created (New)</p>
                <p className="text-xl font-bold text-emerald-800">{importResult.summary.created}</p>
              </div>
              <div className="p-3 bg-blue-50 rounded-md border border-blue-200">
                <p className="text-xs text-blue-700">Updated (Changed)</p>
                <p className="text-xl font-bold text-blue-800">{importResult.summary.updated}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-md border border-slate-200">
                <p className="text-xs text-slate-600">Unchanged (Skipped)</p>
                <p className="text-xl font-bold text-slate-700">{importResult.summary.unchanged}</p>
              </div>
              <div className="p-3 bg-red-50 rounded-md border border-red-200">
                <p className="text-xs text-red-700">Failed / Invalid</p>
                <p className="text-xl font-bold text-red-800">{importResult.summary.failed}</p>
              </div>
            </div>

            {importResult.sampleErrors.length > 0 && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 space-y-1">
                <p className="font-semibold">Skipped Invalid Rows:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {importResult.sampleErrors.map((err, idx) => (
                    <li key={idx}>
                      Row {err.rowNumber} (Internal ID: {err.internalId || 'missing'}) — missing:{' '}
                      <strong>{err.missing.join(', ')}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <Button
              variant="outline"
              onClick={() => {
                setStep(1);
                setCsvFile(null);
                setPreviewData(null);
                setImportResult(null);
                setLastBatchId(null);
              }}
            >
              Import Another File
            </Button>
          </CardContent>
        </Card>
      )}

      {/* IMPORT HISTORY & REVERT */}
      <Card className="shadow-md border border-slate-200 bg-white">
        <CardHeader className="bg-slate-50/50">
          <CardTitle className="text-[#095c7b] text-base flex items-center gap-2">
            <History className="h-4 w-4" /> Recent Imports & Revert History
          </CardTitle>
          <CardDescription>
            Each import saves a snapshot of created and modified records so you can revert it cleanly if needed.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {isLoadingHistory ? (
            <p className="text-xs text-slate-500">Loading import history...</p>
          ) : historyLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No recorded imports yet.</p>
          ) : (
            <div className="border rounded-md overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50">
                    <TableHead className="text-xs">Date</TableHead>
                    <TableHead className="text-xs">File</TableHead>
                    <TableHead className="text-xs">Imported By</TableHead>
                    <TableHead className="text-xs">Created / Updated / Skipped</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-xs font-medium text-slate-800">{log.fileName}</TableCell>
                      <TableCell className="text-xs text-slate-600">{log.importedBy || 'Admin'}</TableCell>
                      <TableCell className="text-xs">
                        <span className="text-emerald-700 font-semibold">{log.summary?.created ?? 0}</span>
                        {' / '}
                        <span className="text-blue-700 font-semibold">{log.summary?.updated ?? 0}</span>
                        {' / '}
                        <span className="text-slate-500">{log.summary?.unchanged ?? 0}</span>
                      </TableCell>
                      <TableCell className="text-xs">
                        {log.status === 'reverted' ? (
                          <Badge variant="secondary">Reverted</Badge>
                        ) : (
                          <Badge className="bg-emerald-600 hover:bg-emerald-600">Applied</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {log.status === 'applied' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs text-red-700 border-red-200 hover:bg-red-50"
                            onClick={() => setRevertTargetBatch(log)}
                          >
                            <RotateCcw className="h-3.5 w-3.5 mr-1" /> Revert
                          </Button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {log.revertedAt ? `Reverted ${new Date(log.revertedAt).toLocaleDateString()}` : 'Reverted'}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* REVERT CONFIRMATION DIALOG */}
      <AlertDialog
        open={Boolean(revertTargetBatch)}
        onOpenChange={(open) => {
          if (!open && !isReverting) setRevertTargetBatch(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revert Partner Location Import?</AlertDialogTitle>
            <AlertDialogDescription>
              This will undo all changes from <strong>{revertTargetBatch?.fileName}</strong>:
              <br />• Delete <strong>{revertTargetBatch?.summary?.created ?? 0}</strong> newly created locations
              <br />• Restore <strong>{revertTargetBatch?.summary?.updated ?? 0}</strong> updated locations to their previous values
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isReverting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={(e) => {
                e.preventDefault();
                handleConfirmRevert();
              }}
              disabled={isReverting}
            >
              {isReverting ? 'Reverting...' : 'Yes, Revert Import'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
