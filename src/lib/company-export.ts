import type { Address, Invoice, Lead } from '@/lib/types';
import { escapeCsvCell, triggerFileDownload } from '@/lib/transcript-export';

export interface FranchiseeNameResolver {
  resolveName: (franchiseeValue?: string, lead?: Partial<Lead>) => string;
}

/**
 * Resolves the effective display status for a company record, preserving
 * both signed/active statuses and any other status (e.g. Lost Customer,
 * Lost, Inactive, Pending, etc.).
 */
export function resolveCompanyExportStatus(company: Partial<Lead>): string {
  const customerStatus = typeof company.customerStatus === 'string' ? company.customerStatus.trim() : '';
  const leadStatus = typeof company.status === 'string' ? company.status.trim() : '';

  if (customerStatus) return customerStatus;
  if (leadStatus) return leadStatus;
  return 'Unknown';
}

/**
 * Resolves any pending request flags (such as Cancellation Requested or
 * Service Change Requested) on a company record.
 */
export function resolveCompanyPendingRequest(company: Partial<Lead>): string {
  const flags: string[] = [];
  if (company.cancellationRequested) flags.push('Cancellation Requested');
  if (company.serviceChangeRequested) flags.push('Service Change Requested');
  return flags.join('; ');
}

function formatCompanyAddress(address?: Address): string {
  if (!address) return '';
  return [address.address1, address.street, address.city, address.state, address.zip, address.country]
    .filter(Boolean)
    .join(', ');
}

function formatCompanyServices(services?: unknown[]): string {
  if (!Array.isArray(services) || services.length === 0) return '';
  return services
    .map((s) => {
      if (typeof s === 'string') return s;
      if (s && typeof s === 'object') {
        const obj = s as Record<string, unknown>;
        return String(obj.name || obj.service || obj.code || '').trim();
      }
      return '';
    })
    .filter(Boolean)
    .join('; ');
}

function formatOptionalDate(val: unknown): string {
  if (!val) return '';
  const parsed = new Date(String(val));
  if (Number.isNaN(parsed.getTime())) return String(val);
  return parsed.toISOString().split('T')[0];
}

export interface BuildCompaniesCsvOptions {
  franchiseeLookup?: FranchiseeNameResolver;
  invoicesMap?: Record<string, Invoice | null>;
}

/**
 * Builds a CSV string for a list of companies across all statuses.
 */
export function buildCompaniesCsv(companies: Lead[], options: BuildCompaniesCsvOptions = {}): string {
  const { franchiseeLookup, invoicesMap } = options;
  const includeInvoices = Boolean(invoicesMap);

  const headers = [
    'Company ID',
    'ProspectPlus ID',
    'Entity ID',
    'NetSuite Internal ID',
    'Company Name',
    'Status',
    'Pending Request',
    'Franchisee',
    'Franchisee ID',
    'Address Line 1',
    'Street Address',
    'Suburb / City',
    'State',
    'Postcode',
    'Country',
    'Full Address',
    'Company Phone',
    'Company Email',
    'Customer Service Email',
    'Website URL',
    'ABN',
    'Industry',
    'Account Manager',
    'Sales Rep',
    'Customer Success',
    'Services',
    'Date Entered',
    'Last Prospected',
    'Cancellation Date',
    'Cancellation Reason',
  ];

  if (includeInvoices) {
    headers.push('Last Invoice Date', 'Last Invoice Total', 'Last Invoice Status');
  }

  const rows = companies.map((company) => {
    const anyCompany = company as unknown as Record<string, unknown>;
    const addr = company.address;
    const franchiseeName = franchiseeLookup
      ? franchiseeLookup.resolveName(company.franchisee, company)
      : company.franchisee || '';

    const cells: unknown[] = [
      company.id,
      company.prospectPlusId || anyCompany.customerEntityId || company.entityId || '',
      company.entityId || anyCompany.customerEntityId || '',
      company.internalid || company.internalId || company.salesRecordInternalId || '',
      company.companyName || '',
      resolveCompanyExportStatus(company),
      resolveCompanyPendingRequest(company),
      franchiseeName || '',
      company.franchisee_id || '',
      addr?.address1 || '',
      addr?.street || '',
      addr?.city || company.city || '',
      addr?.state || company.state || '',
      addr?.zip || '',
      addr?.country || '',
      formatCompanyAddress(addr),
      company.customerPhone || '',
      company.customerEmail || '',
      company.customerServiceEmail || '',
      company.websiteUrl || '',
      company.abn || '',
      company.industryCategory || '',
      company.accountManagerAssigned || '',
      company.salesRepAssigned || '',
      company.customerSuccessAssigned || '',
      formatCompanyServices(company.services as unknown[]),
      formatOptionalDate(company.dateLeadEntered),
      formatOptionalDate(company.lastProspected),
      formatOptionalDate(company.cancellationdate || company.cancellationDate || company.serviceCancelledOnDate),
      company.cancellationReason || '',
    ];

    if (includeInvoices && invoicesMap) {
      const inv = invoicesMap[company.id];
      cells.push(
        inv?.invoiceDate ? formatOptionalDate(inv.invoiceDate) : '',
        inv?.invoiceTotal != null ? `$${Number(inv.invoiceTotal).toFixed(2)}` : '',
        inv?.invoiceStatus || inv?.status || ''
      );
    }

    return cells.map(escapeCsvCell).join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function triggerCompaniesCsvDownload(csvContent: string, filename: string): void {
  triggerFileDownload(csvContent, filename, 'text/csv;charset=utf-8;');
}
