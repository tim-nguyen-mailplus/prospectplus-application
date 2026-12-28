"use client";

import React, { useState } from 'react';
import Papa from 'papaparse';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import { Upload, FileSpreadsheet, CheckCircle2, RefreshCw, ArrowRight, Link as LinkIcon } from 'lucide-react';

interface ParsedLpoRow {
  lpoName: string;
  lpoOwnerName?: string;
  email?: string;
  phone?: string;
  address1?: string;
  address2?: string;
  city?: string;
  state?: string;
  postcode?: string;
  notes?: string;
  status?: string;
  lpoInternalId?: string;
  inactive?: any;
  secondaryInternalId?: string;
  lpoCreatedDate?: string;
  lpoLastModifiedDate?: string;
  linkedNcl?: string;
  linkedPartnerLocationName?: string;
  rawCustomerName?: string;
  linkedCustomerId?: string; // Column I ID
  companyNameFranchise?: string;
  linkedFranchiseeName?: string;
  lpoTier?: string;
  poLevelTier?: string;
  pageURL?: string;
  salesRep?: string;
  validationProvided?: string;
  leadGenerator?: string;
  faceToFace?: string;
  confAndCall?: string;
  acceptedTerms?: string;
  dynamicScf?: string;
  adhocBooking?: string;
  defaultPassword?: string;
  [key: string]: any;
}

export function ImportLposClient() {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<ParsedLpoRow[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const { user } = useAuth();
  const [importResult, setImportResult] = useState<any | null>(null);

  // Helper functions for date and status normalization
  const parseDateOnly = (rawDate?: string): string => {
    if (!rawDate) return '';
    const datePart = rawDate.trim().split(' ')[0];
    const parts = datePart.split('/');
    if (parts.length === 3) {
      const day = parts[0].padStart(2, '0');
      const month = parts[1].padStart(2, '0');
      const year = parts[2];
      return `${day}/${month}/${year}`;
    }
    return datePart;
  };

  const mapLpoStatus = (rawStatus?: string): string => {
    if (!rawStatus) return 'New';
    const trimmed = rawStatus.trim();
    const lower = trimmed.toLowerCase();
    if (lower === 'lost') return 'Lost';
    if (lower === 'new') return 'New';
    if (lower.includes('service agreement sent')) return 'SCF Sent';
    if (lower.includes('lpo.plus sign in email sent') || lower.includes('sign in email sent')) return 'LPO.Plus Logged In';
    return trimmed;
  };

  // Auto Header & Column Letter/Index Mapper
  const mapRowToLpo = (row: Record<string, any>, rowArray?: any[]): ParsedLpoRow => {
    const keys = Object.keys(row);

    const getVal = (possibleHeaders: string[], colIdx?: number) => {
      for (const h of possibleHeaders) {
        const foundKey = keys.find((k) => k.trim().toLowerCase() === h.toLowerCase());
        if (foundKey && row[foundKey] !== undefined && row[foundKey] !== null && String(row[foundKey]).trim() !== '') {
          return String(row[foundKey]).trim();
        }
      }
      if (colIdx !== undefined && rowArray && rowArray[colIdx] !== undefined && rowArray[colIdx] !== null) {
        return String(rowArray[colIdx]).trim();
      }
      if (colIdx !== undefined && keys[colIdx] && row[keys[colIdx]] !== undefined && row[keys[colIdx]] !== null) {
        return String(row[keys[colIdx]]).trim();
      }
      return '';
    };

    // User Column Letters & Specification:
    // Col D (Index 3): Date Created (DD/MM/YYYY HH:MM -> DD/MM/YYYY date only)
    // Col G (Index 6): Linked NCL / Partner Location Name
    // Col I (Index 8): ID (Customer Entity ID)
    // Col K (Index 10): Linked Franchisees
    // Col M (Index 12): Status* ("Lost" -> "Lost", "New" -> "New", "Service Agreement Sent " -> "SCF Sent")
    // Col N (Index 13): LPO Level / Unit
    // Col O (Index 14): LPO Street No & Name
    // Col P (Index 15): LPO Suburb
    // Col Q (Index 16): LPO State
    // Col R (Index 17): LPO Postcode
    // Col S (Index 18): Notes
    // Col T (Index 19): Contact Name
    // Col U (Index 20): Contact Number (Phone)
    // Col V (Index 21): Email Address
    // Col W (Index 22): Webpage URL - Source
    const linkedPartnerLocationName = getVal(['Linked NCL', 'Linked Partner Location', 'Col G'], 6);
    const linkedCustomerId = getVal(['ID', 'Customer ID', 'customerEntityId', 'Col I'], 8);
    const linkedFranchiseeName = getVal(['Linked Franchisees', 'Company Name / Franchise', 'Col K'], 10);

    const levelUnit = getVal(['LPO Level / Unit', 'Col N'], 13);
    const streetName = getVal(['LPO Street No & Name', 'Street No & Name', 'Col O'], 14);
    const address1 = [levelUnit, streetName].filter(Boolean).join(' ');

    const city = getVal(['LPO Suburb', 'Suburb', 'City', 'Col P'], 15);
    const state = getVal(['LPO State', 'State', 'Col Q'], 16);
    const postcode = getVal(['LPO Postcode', 'Postcode', 'Col R'], 17);

    const rawStatus = getVal(['Status*', 'Status', 'status', 'Col M'], 12);
    const status = mapLpoStatus(rawStatus);

    const lpoOwnerName = getVal(['Contact Name', 'Col T'], 19);
    const phone = getVal(['Contact Number', 'Contact Phone', 'Col U'], 20);
    const email = getVal(['Email Address', 'Contact Email', 'Col V'], 21);
    const source = getVal(['Webpage URL - Source', 'Source', 'Col W'], 22);

    const rawDateCreated = getVal(['Date Created', 'createdDate', 'Col D'], 3);
    const lpoCreatedDate = parseDateOnly(rawDateCreated);

    return {
      lpoInternalId: getVal(['Internal ID', 'lpoInternalId'], 0),
      inactive: getVal(['Inactive', 'inactive'], 1),
      secondaryInternalId: getVal(['Internal ID_1', 'secondaryInternalId'], 2),
      lpoCreatedDate,
      lpoLastModifiedDate: getVal(['Last Modified', 'lastModified'], 4),
      lpoName: getVal(['LPO Name', 'lpoName', 'Name'], 5) || 'Unnamed LPO',
      linkedNcl: linkedPartnerLocationName,
      linkedPartnerLocationName,
      rawCustomerName: getVal(['Customer', 'customerName'], 7),
      linkedCustomerId,
      companyNameFranchise: linkedFranchiseeName,
      linkedFranchiseeName,
      lpoTier: getVal(['LPO Tier'], 11),
      status,
      poLevelTier: getVal(['LPO Level / Unit'], 13),
      address1,
      address2: levelUnit,
      city,
      state,
      postcode,
      notes: getVal(['Notes', 'notes'], 18),
      lpoOwnerName,
      phone,
      email,
      source,
      pageURL: getVal(['Webpage URL - Source', 'Page URL - S/O'], 22),
      salesRep: getVal(['LPO - Sales Rep', 'Sales Rep'], 23),
      validationProvided: getVal(['LPO - Validation Process', 'Validation Provided'], 24),
      leadGenerator: getVal(['LPO Lead Generation', 'Lead Generator'], 25),
      faceToFace: getVal(['Face-to-face - Corinne', 'Face-to-face'], 26),
      confAndCall: getVal(['Conf & Call'], 27),
      acceptedTerms: getVal(['T&C Accepted', 'Accepted T&C'], 27),
      dynamicScf: getVal(['Dynamic SCF URL', 'Dynamic SCF'], 28),
      adhocBooking: getVal(['LPO - ADHOC Booking URL', 'Adhoc Booking'], 29),
      defaultPassword: getVal(['LPO Default Password', 'Default Password'], 30),
    };
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);
    setIsParsing(true);
    setImportResult(null);

    Papa.parse(selectedFile, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        setIsParsing(false);
        if (!results.data || results.data.length === 0) {
          toast({
            variant: 'destructive',
            title: 'Empty File',
            description: 'No valid data rows found in uploaded CSV file.',
          });
          return;
        }

        const rawHeaders = results.meta.fields || [];
        setHeaders(rawHeaders);

        const mapped = (results.data as Record<string, any>[]).map((row) => mapRowToLpo(row));
        setParsedRows(mapped);

        toast({
          title: 'CSV File Loaded',
          description: `Successfully parsed ${mapped.length} Participating LPO records.`,
        });
      },
      error: (err) => {
        setIsParsing(false);
        console.error('CSV Parsing Error:', err);
        toast({
          variant: 'destructive',
          title: 'File Error',
          description: 'Failed to parse CSV file. Ensure it is valid formatting.',
        });
      },
    });
  };

  const handleExecuteImport = async () => {
    if (parsedRows.length === 0) return;

    setIsImporting(true);
    try {
      const token = await user?.getIdToken();
      const response = await fetch('/api/lpo-leads/bulk-import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ rows: parsedRows, fileName: file?.name || 'lpo_leads_import.csv' }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Bulk import failed.');
      }

      if (data.batchId) {
        setLastBatchId(data.batchId);
        setHistoryRefresh((k) => k + 1);
      }
      setImportResult(data);
      toast({
        title: 'Import Completed',
        description: data.message,
      });
    } catch (err: any) {
      console.error('Import execution error:', err);
      toast({
        variant: 'destructive',
        title: 'Import Failed',
        description: err.message || 'An error occurred during import execution.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Import Participating LPOs"
        description={
          <>
            Upload CSV file of Participating LPOs to import into <code className="bg-white/80 px-1 py-0.5 rounded text-[#1A3D33]">lpo_leads</code> and link with existing Customers via Column &quot;I&quot; (<code className="bg-white/80 px-1 py-0.5 rounded text-[#1A3D33]">customerEntityId</code>).
          </>
        }
      />

      {/* Step 1: Upload Card */}
      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <Upload className="h-5 w-5 text-[#095c7b]" />
            1. Select CSV File
          </CardTitle>
          <CardDescription>
            Column G: Partner Location | Col K: Franchisee Name | Col N: Addr 1 | Col O: Addr 2 | Col T: Contact Name | Col U: Email | Col V: Phone | Col I: Customer ID
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center hover:border-[#095c7b] transition-colors bg-slate-50/50">
            <input
              type="file"
              accept=".csv"
              onChange={handleFileUpload}
              className="hidden"
              id="lpo-csv-input"
            />
            <label htmlFor="lpo-csv-input" className="cursor-pointer flex flex-col items-center gap-2">
              <Upload className="h-10 w-10 text-slate-400" />
              <span className="text-sm font-semibold text-slate-700">
                {file ? file.name : 'Click to select or drop CSV file'}
              </span>
              <span className="text-xs text-slate-500">Supports standard Participating LPO CSV formats</span>
            </label>
          </div>

          {isParsing && (
            <div className="flex items-center gap-2 text-sm text-[#095c7b] font-medium">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Parsing CSV file contents...
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 2: Dry Run / Match Preview Table */}
      {parsedRows.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <CardTitle className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-[#095c7b]" />
                2. Preview Parsed LPOs ({parsedRows.length} records)
              </CardTitle>
              <CardDescription>
                Review mapped fields below before executing Firestore batch import.
              </CardDescription>
            </div>

            <Button
              onClick={handleExecuteImport}
              disabled={isImporting}
              className="bg-[#095c7b] hover:bg-[#053647] text-white font-semibold"
            >
              {isImporting ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Importing to Firestore...
                </>
              ) : (
                <>
                  <ArrowRight className="h-4 w-4 mr-2" />
                  Execute Bulk Import
                </>
              )}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-96">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="font-bold">#</TableHead>
                    <TableHead className="font-bold">LPO Internal ID</TableHead>
                    <TableHead className="font-bold">LPO Name</TableHead>
                    <TableHead className="font-bold">Contact (Col T/U/V)</TableHead>
                    <TableHead className="font-bold">Col I Customer ID</TableHead>
                    <TableHead className="font-bold">Address (Col N / O)</TableHead>
                    <TableHead className="font-bold">Col G Partner</TableHead>
                    <TableHead className="font-bold">Col K Franchisee</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsedRows.slice(0, 50).map((row, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="text-xs text-slate-500 font-mono">{idx + 1}</TableCell>
                      <TableCell className="text-xs font-semibold text-slate-700">{row.lpoInternalId || '—'}</TableCell>
                      <TableCell className="text-sm font-bold text-slate-900">{row.lpoName}</TableCell>
                      <TableCell className="text-xs text-slate-700">
                        <div className="font-semibold">{row.lpoOwnerName || '—'}</div>
                        <div className="text-slate-500">{row.email}</div>
                        <div className="text-slate-400">{row.phone}</div>
                      </TableCell>
                      <TableCell className="text-xs font-mono font-bold text-[#095c7b]">
                        {row.linkedCustomerId ? (
                          <Badge variant="outline" className="border-[#095c7b]/30 text-[#095c7b] bg-teal-50/50">
                            {row.linkedCustomerId}
                          </Badge>
                        ) : (
                          <span className="text-slate-400 font-normal italic">None</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        <div>{row.address1}</div>
                        <div className="text-slate-400">{row.address2}</div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">{row.linkedPartnerLocationName || '—'}</TableCell>
                      <TableCell className="text-xs text-slate-700">{row.linkedFranchiseeName || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {parsedRows.length > 50 && (
              <p className="text-xs text-slate-500 text-center italic">
                Showing first 50 of {parsedRows.length} parsed records.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Step 3: Import Results Card */}
      {importResult && (
        <Card className="border-emerald-200 bg-emerald-50/10 shadow-sm border-2">
          <CardHeader className="bg-emerald-50/30 border-b border-emerald-100 flex flex-row items-center justify-between py-4">
            <div>
              <CardTitle className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                Import Complete
              </CardTitle>
              <CardDescription className="text-emerald-700 text-xs">
                {importResult.message}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div className="p-4 bg-white rounded-lg border border-slate-200 text-center">
                <p className="text-xs font-semibold text-slate-500">Total Processed</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{importResult.summary?.total}</p>
              </div>
              <div className="p-4 bg-white rounded-lg border border-slate-200 text-center">
                <p className="text-xs font-semibold text-slate-500">New Created</p>
                <p className="text-2xl font-bold text-emerald-600 mt-1">{importResult.summary?.created}</p>
              </div>
              <div className="p-4 bg-white rounded-lg border border-slate-200 text-center">
                <p className="text-xs font-semibold text-slate-500">Updated</p>
                <p className="text-2xl font-bold text-blue-600 mt-1">{importResult.summary?.updated}</p>
              </div>
              <div className="p-4 bg-white rounded-lg border border-emerald-200 bg-emerald-50/20 text-center">
                <p className="text-xs font-semibold text-emerald-700">Customers Linked</p>
                <p className="text-2xl font-bold text-emerald-700 mt-1">{importResult.summary?.linked}</p>
              </div>
              <div className="p-4 bg-white rounded-lg border border-slate-200 text-center">
                <p className="text-xs font-semibold text-slate-500">Unlinked (No Match)</p>
                <p className="text-2xl font-bold text-slate-600 mt-1">{importResult.summary?.unlinked}</p>
              </div>
            </div>

            {/* Results detail list */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Processed LPOs Summary (Sample)
              </h4>
              <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-60 bg-white">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>LPO Name</TableHead>
                      <TableHead>Col I Customer ID</TableHead>
                      <TableHead>Link Status</TableHead>
                      <TableHead>Matched Customer</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importResult.results?.slice(0, 30).map((r: any, idx: number) => (
                      <TableRow key={idx}>
                        <TableCell className="text-xs font-semibold text-slate-800">{r.lpoName}</TableCell>
                        <TableCell className="text-xs font-mono text-[#095c7b]">{r.linkedCustomerId || '—'}</TableCell>
                        <TableCell>
                          {r.linkStatus === 'Linked' ? (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                              <LinkIcon className="h-3 w-3 mr-1" /> Linked
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-slate-500 border-slate-300">
                              Unlinked
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {r.linkedLeadCompanyName ? (
                            <span className="font-medium text-slate-800">{r.linkedLeadCompanyName} ({r.linkedLeadId})</span>
                          ) : (
                            <span className="text-slate-400 italic">customerEntityId not found</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <ImportHistoryCard
        importType="lpo_leads"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="LPO leads"
      />
    </div>
  );
}
