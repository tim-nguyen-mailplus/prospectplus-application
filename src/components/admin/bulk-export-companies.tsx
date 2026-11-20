'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader } from '@/components/ui/loader';
import { Badge } from '@/components/ui/badge';
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox';
import { getAllFranchisees, getCompaniesFromFirebase } from '@/services/firebase';
import { buildFranchiseeFilterOptions, buildFranchiseeLookup } from '@/lib/franchisee-resolver';
import {
  buildCompaniesCsv,
  resolveCompanyExportStatus,
  triggerCompaniesCsvDownload,
} from '@/lib/company-export';
import type { Franchisee, Lead } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { Download, RefreshCw } from 'lucide-react';

export function BulkExportCompanies() {
  const [companies, setCompanies] = useState<Lead[]>([]);
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedFranchisees, setSelectedFranchisees] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [accountManagerFilter, setAccountManagerFilter] = useState('');

  const { toast } = useToast();

  const loadCompanies = async () => {
    setLoadingData(true);
    try {
      const [fetchedCompanies, fetchedFranchisees] = await Promise.all([
        getCompaniesFromFirebase({ skipCoordinateCheck: true }),
        getAllFranchisees().catch(() => [] as Franchisee[]),
      ]);
      setCompanies(fetchedCompanies);
      setFranchisees(fetchedFranchisees || []);
    } catch (error) {
      console.error('Failed to load companies for export:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Could not load companies. Ensure you have the right permissions.',
      });
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    loadCompanies();
  }, []);

  const franchiseeLookup = useMemo(
    () => buildFranchiseeLookup(franchisees, companies),
    [franchisees, companies]
  );

  const franchiseeOptions: Option[] = useMemo(
    () => buildFranchiseeFilterOptions(franchisees, companies),
    [franchisees, companies]
  );

  const statusOptions: Option[] = useMemo(() => {
    const counts = new Map<string, number>();
    companies.forEach((company) => {
      const status = resolveCompanyExportStatus(company);
      counts.set(status, (counts.get(status) || 0) + 1);
    });

    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      .map(([status, count]) => ({
        value: status,
        label: `${status} (${count})`,
      }));
  }, [companies]);

  const filteredCompanies = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const amQuery = accountManagerFilter.trim().toLowerCase();

    return companies.filter((company) => {
      if (selectedStatuses.length > 0) {
        const status = resolveCompanyExportStatus(company);
        if (!selectedStatuses.includes(status)) return false;
      }

      if (selectedFranchisees.length > 0 && !franchiseeLookup.matchesFilter(company, selectedFranchisees)) {
        return false;
      }

      if (amQuery) {
        const am = (company.accountManagerAssigned || '').toLowerCase();
        if (!am.includes(amQuery)) return false;
      }

      if (query) {
        const anyCompany = company as unknown as Record<string, unknown>;
        const matches =
          (company.companyName || '').toLowerCase().includes(query) ||
          String(company.id || '').toLowerCase().includes(query) ||
          String(company.prospectPlusId || '').toLowerCase().includes(query) ||
          String(anyCompany.customerEntityId || '').toLowerCase().includes(query) ||
          String(company.entityId || '').toLowerCase().includes(query) ||
          String(company.internalid || '').toLowerCase().includes(query) ||
          String(company.abn || '').toLowerCase().includes(query);
        if (!matches) return false;
      }

      return true;
    });
  }, [companies, selectedStatuses, selectedFranchisees, franchiseeLookup, searchTerm, accountManagerFilter]);

  const handleExport = () => {
    if (filteredCompanies.length === 0) {
      toast({
        title: 'No companies found',
        description: 'No companies matched your filter criteria.',
      });
      return;
    }

    setExporting(true);
    try {
      const csv = buildCompaniesCsv(filteredCompanies, { franchiseeLookup });
      const dateStr = new Date().toISOString().split('T')[0];
      triggerCompaniesCsvDownload(csv, `bulk_export_companies_${dateStr}.csv`);
      toast({
        title: 'Export Successful',
        description: `${filteredCompanies.length} companies exported to CSV.`,
      });
    } catch (error) {
      console.error('Failed to export companies CSV:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Could not generate companies CSV.',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Total companies in database:</span>
          <Badge variant="secondary">{loadingData ? '...' : companies.length}</Badge>
          <span className="text-muted-foreground">Matching export:</span>
          <Badge variant="default">{loadingData ? '...' : filteredCompanies.length}</Badge>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={loadCompanies}
          disabled={loadingData}
          className="h-7 px-2 text-xs"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="space-y-2">
          <Label>Customer Status</Label>
          <MultiSelectCombobox
            options={statusOptions}
            selected={selectedStatuses}
            onSelectedChange={setSelectedStatuses}
            placeholder="All Statuses (Signed & Others)"
            searchPlaceholder="Search statuses..."
            emptyMessage="No statuses found."
          />
        </div>

        <div className="space-y-2">
          <Label>Franchisee</Label>
          <MultiSelectCombobox
            options={franchiseeOptions}
            selected={selectedFranchisees}
            onSelectedChange={setSelectedFranchisees}
            placeholder="All Franchisees"
            searchPlaceholder="Search franchisees..."
            emptyMessage="No franchisees found."
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="company-search-filter">Search Company / ID / ABN</Label>
          <Input
            id="company-search-filter"
            placeholder="Name, Prospect+ ID, Entity ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="company-am-filter">Account Manager</Label>
          <Input
            id="company-am-filter"
            placeholder="E.g. Jane Smith"
            value={accountManagerFilter}
            onChange={(e) => setAccountManagerFilter(e.target.value)}
          />
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <Button onClick={handleExport} disabled={loadingData || exporting || filteredCompanies.length === 0}>
          {loadingData || exporting ? (
            <Loader />
          ) : (
            <>
              <Download className="mr-2 h-4 w-4" />
              Export {filteredCompanies.length} Companies to CSV
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
