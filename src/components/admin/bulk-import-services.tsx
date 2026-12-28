'use client';

import { useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import Papa from 'papaparse';
import { app } from '@/lib/firebase';
import { authFetch } from '@/lib/auth-fetch';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { Loader2, AlertTriangle, RefreshCw, PlusCircle, Trash2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { ImportHistoryCard } from '@/components/admin/import-history-card';

export type ServiceImportMode = 'upsert_match' | 'create_only' | 'replace_all';

export function BulkImportServices() {
  const [isImporting, setIsImporting] = useState(false);
  const [pendingServices, setPendingServices] = useState<any[] | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [importMode, setImportMode] = useState<ServiceImportMode>('upsert_match');
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const { toast } = useToast();
  const { user } = useAuth();

  const downloadSampleCSV = () => {
    const headers = [
      'Internal ID',
      'Name',
      'Service Category',
      'NetSuite Item ID',
      'NetSuite Item',
      'Partner Commission Account',
      'Partner Commission Model',
      'Partner Commission Rate',
      'Base Price',
      'GST Applicable',
      'Description'
    ];
    const sampleRows = [
      ['2001', 'AMPO', 'Services', '24', 'Pick up and Delivery from PO', 'Franchise Commissions', 'Percentage of Sales - Franchisee Defined', '', '9.00', 'Yes', 'AM Mail Pickup from Post Office']
    ];

    const csvContent = [
      headers.join(','),
      ...sampleRows.map(row => row.map(val => `"${val.replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'sample_services.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const target = event.target;
    const file = target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        try {
          const services = results.data.map((row: any) => {
            const rawId = (row['Internal ID'] || row['id'] || '').toString().trim();
            const rawCode = (row['Name'] || row['code'] || '').toString().trim();
            const rawNetSuiteName = (row['NetSuite Item'] || row['NetSuite Item Name'] || row['netsuiteItemName'] || '').toString().trim();
            const code = rawCode || rawNetSuiteName;
            const netsuiteItemName = rawNetSuiteName || rawCode;
            const rawTaxCode = (row['Tax Code'] || row['Tax code'] || row['taxCode'] || row['tax_code'] || '').toString().trim();
            const rawGstApplicable = (row['GST Applicable'] || row['gstApplicable'] || '').toString().trim();

            let gstApplicable = rawGstApplicable;
            const taxLower = rawTaxCode.toLowerCase();
            if (rawTaxCode) {
              if (taxLower === 'gtfr' || taxLower === 'gstfr') {
                gstApplicable = 'No';
              } else if (!rawGstApplicable) {
                gstApplicable = 'Yes';
              }
            } else if (rawGstApplicable.toLowerCase() === 'gtfr' || rawGstApplicable.toLowerCase() === 'gstfr') {
              gstApplicable = 'No';
            }

            return {
              id: rawId || undefined,
              isLegacy: !rawId,
              code,
              netsuiteItemName,
              category: row['Service Category'] || row['category'],
              netsuiteItemId: row['NetSuite Item ID'] || row['netsuiteItemId'] || row['NetSuite Item Id'],
              partnerCommissionAccount: row['Partner Commission Account'] || row['partnerCommissionAccount'] || '',
              partnerCommissionModel: row['Partner Commission Model'] || row['partnerCommissionModel'] || '',
              partnerCommissionRate: row['Partner Commission Rate'] || row['partnerCommissionRate'] || '',
              basePrice: row['Base Price'] || row['basePrice'] || row['Base Rate'] || row['baseRate'] || '',
              taxCode: rawTaxCode || undefined,
              gstApplicable,
              description: row['Description'] || row['description'] || row['Details'] || row['details'] || '',
              details: row['Description'] || row['description'] || row['Details'] || row['details'] || '',
            };
          });

          // Basic validation: Name or NetSuite Item is required; Internal ID is optional (creates a legacy service)
          const invalidRows = services.filter((s: any) => !s.code && !s.netsuiteItemName);
          if (invalidRows.length > 0) {
            toast({
              variant: 'destructive',
              title: 'Validation Error',
              description: `Found ${invalidRows.length} rows missing required columns (Name or NetSuite Item).`,
            });
            target.value = '';
            return;
          }

          if (services.length === 0) {
            toast({
              variant: 'destructive',
              title: 'Empty CSV',
              description: 'No valid service rows were found in the uploaded CSV.',
            });
            target.value = '';
            return;
          }

          setPendingFileName(file.name);
          setPendingServices(services);
          setImportMode('upsert_match');
          target.value = '';
        } catch (error: any) {
          console.error('CSV parse processing failed:', error);
          toast({ variant: 'destructive', title: 'Error', description: error?.message || 'Failed to process CSV.' });
          target.value = '';
        }
      },
      error: (error) => {
        console.error('PapaParse error:', error);
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to read the CSV file.' });
        target.value = '';
      },
    });
  };

  const executeImport = async () => {
    if (!pendingServices || pendingServices.length === 0) return;

    setIsImporting(true);
    toast({ title: 'Importing...', description: `Importing ${pendingServices.length} services...` });

    try {
      let data: any = null;
      try {
        const apiRes = await authFetch('/api/admin/services/bulk-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            services: pendingServices,
            importMode,
            fileName: pendingFileName || 'services_import.csv',
          }),
        });
        if (apiRes.ok) {
          data = await apiRes.json();
        }
      } catch (fetchErr) {
        console.warn('API route call failed, falling back to callable function:', fetchErr);
      }

      if (!data) {
        const functions = getFunctions(app, 'australia-southeast1');
        const importServices = httpsCallable(functions, 'bulkImportServices');
        const response = await importServices({ services: pendingServices, importMode });
        data = response.data as any;
      }

      if (data && data.success) {
        if (data.batchId) {
          setLastBatchId(data.batchId);
          setHistoryRefresh((k) => k + 1);
        }
        toast({ title: 'Success', description: data.message || 'Successfully imported services.' });
        setPendingServices(null);
      } else {
        toast({ variant: 'destructive', title: 'Error', description: data?.message || 'Import completed with errors.' });
      }

      if (data?.errors && data.errors.length > 0) {
        console.error('Import Errors:', data.errors);
        toast({
          variant: 'destructive',
          title: 'Warning',
          description: `Check console for ${data.errors.length} row errors.`,
        });
      }
    } catch (error: any) {
      console.error('Import failed:', error);
      toast({ variant: 'destructive', title: 'Error', description: error?.message || 'Failed to import CSV.' });
    } finally {
      setIsImporting(false);
    }
  };

  const legacyCount = pendingServices ? pendingServices.filter((s) => s.isLegacy).length : 0;
  const standardCount = pendingServices ? pendingServices.length - legacyCount : 0;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-4">
        <Input
          type="file"
          accept=".csv"
          onChange={handleFileUpload}
          disabled={isImporting}
          className="max-w-xs cursor-pointer"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={downloadSampleCSV}
          type="button"
        >
          Download Sample CSV
        </Button>
        {isImporting && (
          <span className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Importing...
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Note: After selecting a CSV, you can choose whether to update matching services, create new items only, or replace all existing services. Rows without an Internal ID are imported as legacy services (auto-generated document ID, hidden from quote &amp; invoice creation dropdowns).
      </p>

      <ImportHistoryCard
        importType="services"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="services"
        compact
      />

      <Dialog
        open={Boolean(pendingServices)}
        onOpenChange={(open) => {
          if (!open && !isImporting) setPendingServices(null);
        }}
      >
        <DialogContent className="max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle>Choose Service Import Mode</DialogTitle>
            <DialogDescription>
              Ready to import <strong>{pendingServices?.length || 0}</strong> rows from{' '}
              <span className="font-mono text-xs">{pendingFileName}</span>
              {pendingServices && (
                <span className="block mt-1 text-xs text-slate-500">
                  {standardCount} with Internal ID • {legacyCount} without Internal ID (legacy)
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          <RadioGroup
            value={importMode}
            onValueChange={(val) => setImportMode(val as ServiceImportMode)}
            className="space-y-3 py-2"
          >
            <Label
              htmlFor="mode-upsert-match"
              className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                importMode === 'upsert_match'
                  ? 'border-[#095c7b] bg-sky-50/50'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <RadioGroupItem value="upsert_match" id="mode-upsert-match" className="mt-0.5" />
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <RefreshCw className="h-4 w-4 text-[#095c7b]" />
                  Update matching &amp; create new (Recommended)
                </div>
                <p className="text-xs text-slate-600 font-normal">
                  Matches existing services by <strong>Internal ID</strong> or <strong>NetSuite Item Name</strong> and updates them. Creates new records for unmatched rows. Existing services not in the CSV are kept untouched.
                </p>
              </div>
            </Label>

            <Label
              htmlFor="mode-create-only"
              className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                importMode === 'create_only'
                  ? 'border-[#095c7b] bg-sky-50/50'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <RadioGroupItem value="create_only" id="mode-create-only" className="mt-0.5" />
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <PlusCircle className="h-4 w-4 text-emerald-600" />
                  Create new service line items only
                </div>
                <p className="text-xs text-slate-600 font-normal">
                  Creates new service documents for every imported row without deleting or updating any existing services.
                </p>
              </div>
            </Label>

            <Label
              htmlFor="mode-replace-all"
              className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                importMode === 'replace_all'
                  ? 'border-red-500 bg-red-50/50'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <RadioGroupItem value="replace_all" id="mode-replace-all" className="mt-0.5" />
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-red-700">
                  <Trash2 className="h-4 w-4 text-red-600" />
                  Delete all existing services &amp; import
                </div>
                <p className="text-xs text-slate-600 font-normal">
                  Permanently deletes the current set of services first, then imports only the rows in this CSV.
                </p>
                {importMode === 'replace_all' && (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-red-700 pt-1">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Warning: All existing service documents will be deleted before importing.
                  </div>
                )}
              </div>
            </Label>
          </RadioGroup>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPendingServices(null)}
              disabled={isImporting}
            >
              Cancel
            </Button>
            <Button
              onClick={executeImport}
              disabled={isImporting}
              variant={importMode === 'replace_all' ? 'destructive' : 'default'}
              className={importMode !== 'replace_all' ? 'bg-[#095c7b] hover:bg-[#074861] text-white' : ''}
            >
              {isImporting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {importMode === 'replace_all' ? 'Delete All & Import' : 'Start Import'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
