'use client';

import { useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import Papa from 'papaparse';
import { app } from '@/lib/firebase';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';

export function BulkImportServices() {
  const [isImporting, setIsImporting] = useState(false);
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

    setIsImporting(true);
    toast({ title: 'Importing...', description: 'Parsing CSV and importing services...' });

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          const services = results.data.map((row: any) => ({
            id: row['Internal ID'] || row['id'],
            code: row['Name'] || row['code'],
            netsuiteItemName: row['NetSuite Item'] || row['NetSuite Item Name'] || row['netsuiteItemName'],
            category: row['Service Category'] || row['category'],
            netsuiteItemId: row['NetSuite Item ID'] || row['netsuiteItemId'] || row['NetSuite Item Id'],
            partnerCommissionAccount: row['Partner Commission Account'] || row['partnerCommissionAccount'] || '',
            partnerCommissionModel: row['Partner Commission Model'] || row['partnerCommissionModel'] || '',
            partnerCommissionRate: row['Partner Commission Rate'] || row['partnerCommissionRate'] || '',
            basePrice: row['Base Price'] || row['basePrice'] || row['Base Rate'] || row['baseRate'] || '',
            gstApplicable: row['GST Applicable'] || row['gstApplicable'] || '',
            description: row['Description'] || row['description'] || row['Details'] || row['details'] || '',
            details: row['Description'] || row['description'] || row['Details'] || row['details'] || '',
          }));

          // Basic validation
          const invalidRows = services.filter((s: any) => !s.id || !s.code || !s.netsuiteItemName);
          if (invalidRows.length > 0) {
              toast({ variant: 'destructive', title: 'Validation Error', description: `Found ${invalidRows.length} rows missing required columns (Internal ID, Name, or NetSuite Item).`});
              setIsImporting(false);
              target.value = '';
              return;
          }

          let data: any = null;
          try {
            const apiRes = await fetch('/api/admin/services/bulk-import', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ services, requestorUid: user?.uid }),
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
            const response = await importServices({ services });
            data = response.data as any;
          }

          if (data && data.success) {
            toast({ title: 'Success', description: data.message || 'Successfully imported services.' });
          } else {
            toast({ variant: 'destructive', title: 'Error', description: data?.message || 'Import completed with errors.' });
          }
          
          if (data.errors && data.errors.length > 0) {
              console.error("Import Errors:", data.errors);
              toast({ variant: 'destructive', title: 'Warning', description: `Check console for ${data.errors.length} row errors.` });
          }
        } catch (error: any) {
          console.error('Import failed:', error);
          toast({ variant: 'destructive', title: 'Error', description: error?.message || 'Failed to import CSV.' });
        } finally {
          setIsImporting(false);
          // reset the input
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
        Note: Existing services will be updated. Any active services NOT in the uploaded CSV will be soft-deleted (set to inactive).
      </p>
    </div>
  );
}
