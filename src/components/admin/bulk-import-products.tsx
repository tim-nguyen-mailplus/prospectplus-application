'use client';

import { useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import Papa from 'papaparse';
import { app } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { authFetch } from '@/lib/auth-fetch';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import { Loader2, Sparkles, Download } from 'lucide-react';

interface BulkImportProductsProps {
  onSuccess?: () => void;
}

export function BulkImportProducts({ onSuccess }: BulkImportProductsProps = {}) {
  const [isImporting, setIsImporting] = useState(false);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const { toast } = useToast();
  const { user } = useAuth();

  const downloadSampleCSV = () => {
    const headers = [
      'Internal ID',
      'Name',
      'Delivery Speeds',
      'Price Plans',
      'Carrier',
      'Product Weight',
      'Product Type',
      'Display Name',
      'Sales Price (inc GST)',
      'Sales Price (exc GST)',
      'Purchase Price (exc GST)',
      'Partner Commission Rate'
    ];
    const sampleRows = [
      ['10190', 'MailPlus Express - 1kg Business (MP)', 'Express', 'Express Business', 'MP', '1kg', 'Satchel', 'MailPlus Express - 1kg Business (MP)', '24.31', '22.10', '.00', '12.57'],
      ['10090', 'MailPlus Express - 1kg Business', 'Express', 'Express Business', 'TOLL', '1kg', 'Satchel', 'MailPlus Express - 1kg Business', '24.31', '22.10', '11.90', '1.13'],
      ['10806', 'MailPlus Premium - Small Business 1kg', 'Premium', 'Premium Business', 'StarTrack', '1kg', 'Satchel', 'MailPlus Premium - Small Business 1kg', '14.89', '13.54', '8.90', '1.13'],
    ];

    const csvContent = [
      headers.join(','),
      ...sampleRows.map(row => row.map(val => `"${val.replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'sample_products_price_plans.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImportBundledCsv = async () => {
    setIsImporting(true);
    toast({ title: 'Importing Default Catalog...', description: 'Syncing MPProductNonInventoryItemNewPricingPricePlansResults771.csv to Firestore...' });
    try {
      const apiRes = await authFetch('/api/admin/products/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useBundledCsv: true, fileName: 'MPProductNonInventoryItemNewPricingPricePlansResults771.csv' }),
      });
      const data = await apiRes.json();
      if (apiRes.ok && data.success) {
        if (data.batchId) {
          setLastBatchId(data.batchId);
          setHistoryRefresh((k) => k + 1);
        }
        toast({ title: 'Success', description: data.message || 'Successfully synced default product catalog.' });
        onSuccess?.();
      } else {
        throw new Error(data.message || 'Failed to sync default catalog.');
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Sync Error', description: err.message || 'Could not import bundled CSV.' });
    } finally {
      setIsImporting(false);
    }
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const target = event.target;
    const file = target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    toast({ title: 'Importing...', description: 'Parsing CSV and importing products...' });

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          const products = (results.data as any[]).map((row: any) => ({
            id: row['Internal ID'] || row['id'],
            name: row['Name'] || row['Display Name'] || row['name'],
            displayName: row['Display Name'] || row['Name'] || row['displayName'],
            deliverySpeed: row['Delivery Speeds'] || row['Delivery Speed'] || row['deliverySpeed'],
            pricePlan: row['Price Plans'] || row['Price Plan'] || row['pricePlan'],
            carrier: row['Carrier'] || row['carrier'],
            productWeight: row['Product Weight'] || row['productWeight'],
            productType: row['Product Type'] || row['productType'],
            salesPriceIncGst: row['Sales Price (inc GST)'] ?? row['Sales Price inc GST'] ?? row['salesPriceIncGst'],
            salesPriceExcGst: row['Sales Price (exc GST)'] ?? row['Sales Price exc GST'] ?? row['salesPriceExcGst'],
            purchasePriceExcGst: row['Purchase Price (exc GST)'] ?? row['Purchase Price exc GST'] ?? row['purchasePriceExcGst'],
            partnerCommissionRate: row['Partner Commission Rate'] ?? row['partnerCommissionRate'],
          }));

          let data: any = null;
          try {
            const apiRes = await authFetch('/api/admin/products/bulk-import', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ products, fileName: file.name }),
            });
            if (apiRes.ok) {
              data = await apiRes.json();
            }
          } catch (fetchErr) {
            console.warn('API route call failed, falling back to callable function:', fetchErr);
          }

          if (!data) {
            const functions = getFunctions(app, 'australia-southeast1');
            const importProducts = httpsCallable(functions, 'bulkImportProducts');
            const response = await importProducts({ products });
            data = response.data as any;
          }

          if (data && data.success) {
            if (data.batchId) {
              setLastBatchId(data.batchId);
              setHistoryRefresh((k) => k + 1);
            }
            toast({ title: 'Success', description: data.message || 'Successfully imported products.' });
            onSuccess?.();
          } else {
            toast({ variant: 'destructive', title: 'Error', description: data?.message || 'Import completed with errors.' });
          }

          if (data?.errors && data.errors.length > 0) {
            console.error("Import Errors:", data.errors);
            toast({ variant: 'destructive', title: 'Warning', description: `Check console for ${data.errors.length} row errors.` });
          }
        } catch (error: any) {
          console.error('Import failed:', error);
          toast({ variant: 'destructive', title: 'Error', description: error?.message || 'Failed to import CSV.' });
        } finally {
          setIsImporting(false);
          target.value = '';
        }
      },
      error: (error) => {
        console.error("PapaParse error:", error);
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to read the CSV file.' });
        setIsImporting(false);
        target.value = '';
      }
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="file"
          accept=".csv"
          onChange={handleFileUpload}
          disabled={isImporting}
          className="max-w-xs cursor-pointer text-xs h-9 bg-white"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={downloadSampleCSV}
          type="button"
          className="h-9 text-xs gap-1.5"
        >
          <Download className="h-3.5 w-3.5" />
          Download Sample CSV
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleImportBundledCsv}
          disabled={isImporting}
          type="button"
          className="h-9 text-xs gap-1.5 bg-[#095c7b]/10 text-[#095c7b] hover:bg-[#095c7b]/20 border border-[#095c7b]/20"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Sync Default NetSuite Price Plans CSV (48 Items)
        </Button>
        {isImporting && (
          <span className="text-xs font-medium text-[#095c7b] flex items-center gap-1.5">
            <Loader2 className="h-4 w-4 animate-spin" /> Importing...
          </span>
        )}
      </div>
      <p className="text-xs text-slate-500">
        Supports NetSuite Price Plans CSV columns: <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Internal ID</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Name</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Delivery Speeds</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Price Plans</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Carrier</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Product Weight</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Product Type</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Sales Price (inc GST)</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Sales Price (exc GST)</code>, <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Purchase Price (exc GST)</code>, and <code className="text-[11px] bg-slate-100 px-1 py-0.5 rounded">Partner Commission Rate</code> (Franchisee Commission).
      </p>
      <ImportHistoryCard
        importType="products"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="products"
        onReverted={() => onSuccess?.()}
        compact
      />
    </div>
  );
}
