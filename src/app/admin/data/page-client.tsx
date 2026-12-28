'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/hooks/use-auth';
import { FullScreenLoader } from '@/components/ui/loader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  ChevronDown,
  CreditCard,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Layers,
  Mail,
  MapPin,
  Megaphone,
  Package,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  Tag,
  Ticket,
  Trash2,
  Upload,
  UserX,
  Users,
  Wrench,
  X,
  Activity,
  ChevronsUpDown,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { cn } from '@/lib/utils';
import {
  canAccessAccountingAndFinance,
  canAccessDataManagementTool,
  canAccessLocationsImport,
  canManageInvoiceTemplatesImport,
  isMarketingSpecialistRole,
} from '@/lib/lead-permissions';

const DataDeletionTable = dynamic(() => import('@/components/admin/data-deletion-table').then(m => m.DataDeletionTable));
const GranularDeletion = dynamic(() => import('@/components/admin/granular-deletion').then(m => m.GranularDeletion));
const ActivitySearchDeletion = dynamic(() => import('@/components/admin/activity-search-deletion').then(m => m.ActivitySearchDeletion));
const CampaignDeletion = dynamic(() => import('@/components/admin/campaign-deletion').then(m => m.CampaignDeletion));
const TicketDeletion = dynamic(() => import('@/components/admin/ticket-deletion').then(m => m.TicketDeletion));
const LpoLeadDeletion = dynamic(() => import('@/components/admin/lpo-lead-deletion').then(m => m.LpoLeadDeletion));
const BulkExportLeads = dynamic(() => import('@/components/admin/bulk-export-leads').then(m => m.BulkExportLeads));
const BulkExportCompanies = dynamic(() => import('@/components/admin/bulk-export-companies').then(m => m.BulkExportCompanies));
const BulkExportInvoices = dynamic(() => import('@/components/admin/bulk-export-invoices').then(m => m.BulkExportInvoices));
const BulkImportProducts = dynamic(() => import('@/components/admin/bulk-import-products').then(m => m.BulkImportProducts));
const BulkImportServices = dynamic(() => import('@/components/admin/bulk-import-services').then(m => m.BulkImportServices));
const BulkImportInvoices = dynamic(() => import('@/components/admin/bulk-import-invoices').then(m => m.BulkImportInvoices));
const BulkImportBills = dynamic(() => import('@/components/admin/bulk-import-bills').then(m => m.BulkImportBills));
const BulkImportPayments = dynamic(() => import('@/components/admin/bulk-import-payments').then(m => m.BulkImportPayments));
const BulkImportCreditMemos = dynamic(() => import('@/components/admin/bulk-import-credit-memos').then(m => m.BulkImportCreditMemos));
const BulkImportBillCredits = dynamic(() => import('@/components/admin/bulk-import-bill-credits').then(m => m.BulkImportBillCredits));
const BulkImportJournals = dynamic(() => import('@/components/admin/bulk-import-journals').then(m => m.BulkImportJournals));
const BulkImportInvoiceTemplates = dynamic(() => import('@/components/admin/bulk-import-invoice-templates').then(m => m.BulkImportInvoiceTemplates));
const BulkImportDebtAssignments = dynamic(() => import('@/components/admin/bulk-import-debt-assignments').then(m => m.BulkImportDebtAssignments));
const BulkImportCompanyFeeRules = dynamic(() => import('@/components/admin/bulk-import-company-fee-rules').then(m => m.BulkImportCompanyFeeRules));
const ImportLocationsClient = dynamic(() => import('@/components/admin/import-locations-client').then(m => m.ImportLocationsClient));
const LeadTagManager = dynamic(() => import('@/components/admin/lead-tag-manager').then(m => m.LeadTagManager));
const LeadStatusUpdater = dynamic(() => import('@/components/admin/lead-status-updater').then(m => m.LeadStatusUpdater));
const BulkBucketUpdater = dynamic(() => import('@/components/admin/bulk-bucket-updater').then(m => m.BulkBucketUpdater));
const BulkAccountManagerUpdater = dynamic(() => import('@/components/admin/bulk-account-manager-updater').then(m => m.BulkAccountManagerUpdater));
const BulkFranchiseeUpdater = dynamic(() => import('@/components/admin/bulk-franchisee-updater').then(m => m.BulkFranchiseeUpdater));
const DialerAssignmentDateUpdater = dynamic(() => import('@/components/admin/dialer-assignment-date-updater').then(m => m.DialerAssignmentDateUpdater));
const DailyReportRecipients = dynamic(() => import('@/components/admin/daily-report-recipients').then(m => m.DailyReportRecipients));
const MailPlusTerritoryAuditor = dynamic(() => import('@/components/admin/mailplus-territory-auditor').then(m => m.MailPlusTerritoryAuditor));

type ToolCategory = 'lead-ops' | 'automation-audit' | 'import-export' | 'danger-zone';

interface DataToolConfig {
  id: string;
  title: string;
  description: string;
  category: ToolCategory;
  badge: string;
  keywords: string[];
  icon: React.ComponentType<{ className?: string }>;
  isDestructive?: boolean;
  render: () => React.ReactNode;
}

const CATEGORY_META: Record<
  ToolCategory,
  {
    label: string;
    shortLabel: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    accentText: string;
    accentBg: string;
    accentBorder: string;
    badgeClass: string;
  }
> = {
  'lead-ops': {
    label: 'Lead & CRM Bulk Operations',
    shortLabel: 'Lead & Bulk Ops',
    description: 'Classify tags, update pipeline statuses, reassign buckets or account managers, and manage dialer queue dates in bulk.',
    icon: FolderKanban,
    accentText: 'text-[#095c7b]',
    accentBg: 'bg-[#095c7b]/10',
    accentBorder: 'border-[#095c7b]/20',
    badgeClass: 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20',
  },
  'automation-audit': {
    label: 'Automation & Territory Auditing',
    shortLabel: 'Automation & Audit',
    description: 'Manage scheduled daily email reports and audit MailPlus Pty Ltd corporate holding leads against franchisee territory boundaries.',
    icon: Sparkles,
    accentText: 'text-amber-700',
    accentBg: 'bg-amber-500/10',
    accentBorder: 'border-amber-500/25',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  'import-export': {
    label: 'CSV Import & Export Center',
    shortLabel: 'Import & Export',
    description: 'Export filtered CRM leads or invoices to CSV, and bulk sync NetSuite products, service line items, invoices, and billing templates.',
    icon: FileSpreadsheet,
    accentText: 'text-emerald-700',
    accentBg: 'bg-emerald-500/10',
    accentBorder: 'border-emerald-500/25',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  'danger-zone': {
    label: 'Danger Zone — Permanent Data Deletion',
    shortLabel: 'Danger Zone',
    description: 'Irreversible tools for purging campaigns, sub-collection activities, leads, signed companies, support tickets, and LPO records.',
    icon: ShieldAlert,
    accentText: 'text-rose-700',
    accentBg: 'bg-rose-500/10',
    accentBorder: 'border-rose-500/25',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

interface ToolAccordionCardProps {
  tool: DataToolConfig;
  isOpen: boolean;
  onToggle: () => void;
}

function ToolAccordionCard({ tool, isOpen, onToggle }: ToolAccordionCardProps) {
  const Icon = tool.icon;
  const meta = CATEGORY_META[tool.category];
  const contentId = `tool-panel-${tool.id}`;
  const triggerId = `tool-trigger-${tool.id}`;

  return (
    <Card
      id={`tool-card-${tool.id}`}
      className={cn(
        'bg-white transition-all duration-150 overflow-hidden shadow-sm',
        tool.isDestructive
          ? isOpen
            ? 'border-rose-300 ring-1 ring-rose-200/70'
            : 'border-rose-200/80 hover:border-rose-300'
          : isOpen
            ? 'border-[#095c7b]/40 ring-1 ring-[#095c7b]/15'
            : 'border-slate-200/90 hover:border-slate-300'
      )}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={onToggle}
        className={cn(
          'w-full text-left px-5 py-4 flex items-start sm:items-center justify-between gap-4 cursor-pointer select-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset',
          tool.isDestructive
            ? isOpen
              ? 'bg-rose-50/50 hover:bg-rose-50/70'
              : 'hover:bg-rose-50/30'
            : isOpen
              ? 'bg-slate-50/80 hover:bg-slate-100/70'
              : 'hover:bg-slate-50/60'
        )}
      >
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          <div
            aria-hidden="true"
            className={cn(
              'p-2.5 rounded-xl border shrink-0 transition-colors mt-0.5 sm:mt-0',
              meta.accentBg,
              meta.accentBorder,
              meta.accentText
            )}
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 tracking-tight leading-snug">
                {tool.title}
              </h3>
              <Badge
                variant="outline"
                className={cn(
                  'text-[11px] font-medium px-2 py-0 h-5 rounded-md border whitespace-nowrap',
                  meta.badgeClass
                )}
              >
                {tool.badge}
              </Badge>
              {tool.isDestructive && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0 h-5 rounded-md bg-rose-600 text-white border-rose-600 whitespace-nowrap"
                >
                  Irreversible
                </Badge>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-2">
              {tool.description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-center">
          <span
            className={cn(
              'hidden md:inline-flex text-xs font-medium px-2.5 py-1 rounded-md border transition-colors',
              isOpen
                ? tool.isDestructive
                  ? 'bg-rose-100/80 text-rose-800 border-rose-200'
                  : 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20'
                : 'bg-white text-slate-600 border-slate-200'
            )}
          >
            {isOpen ? 'Hide Workspace' : 'Open Tool'}
          </span>
          <div
            aria-hidden="true"
            className={cn(
              'p-1.5 rounded-lg border transition-all duration-200',
              isOpen
                ? tool.isDestructive
                  ? 'bg-rose-100 text-rose-700 border-rose-200 rotate-180'
                  : 'bg-[#095c7b] text-white border-[#095c7b] rotate-180'
                : 'bg-white text-slate-500 border-slate-200'
            )}
          >
            <ChevronDown className="h-4 w-4" />
          </div>
        </div>
      </button>

      {isOpen && (
        <CardContent
          id={contentId}
          role="region"
          aria-labelledby={triggerId}
          className={cn(
            'pt-6 pb-6 px-5 sm:px-6 border-t bg-white',
            tool.isDestructive ? 'border-rose-200/80' : 'border-slate-200/80'
          )}
        >
          {tool.render()}
        </CardContent>
      )}
    </Card>
  );
}

export default function AdminDataPage() {
  const { user, userProfile, loading: authLoading, isSuperAdmin } = useAuth();
  const router = useRouter();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | ToolCategory>('all');
  const [openToolIds, setOpenToolIds] = useState<Record<string, boolean>>({});

  const canImportInvoiceTemplates = canManageInvoiceTemplatesImport(
    userProfile,
    isSuperAdmin,
    user?.uid
  );
  const canAccessFinanceDataTools = canAccessAccountingAndFinance(
    userProfile,
    isSuperAdmin,
    user?.uid
  );

  const hasAdminAccess =
    isSuperAdmin ||
    canImportInvoiceTemplates ||
    isMarketingSpecialistRole(userProfile) ||
    userProfile?.role === 'admin' ||
    userProfile?.role === 'Data Admin' ||
    userProfile?.role === 'Outbound Admin' ||
    (Array.isArray(userProfile?.assignedRoles) &&
      (userProfile.assignedRoles.includes('admin') ||
        userProfile.assignedRoles.includes('Data Admin') ||
        userProfile.assignedRoles.includes('Outbound Admin')));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const cat = params.get('category') as ToolCategory | null;
    const toolId = params.get('tool');
    if (cat && ['lead-ops', 'automation-audit', 'import-export', 'danger-zone'].includes(cat)) {
      setActiveCategory(cat);
    }
    if (toolId) {
      setOpenToolIds((prev) => ({ ...prev, [toolId]: true }));
    }
  }, []);

  useEffect(() => {
    if (!authLoading && !hasAdminAccess) {
      router.replace('/leads');
    }
  }, [userProfile, authLoading, router, hasAdminAccess]);

  const tools: DataToolConfig[] = useMemo(() => {
    const list: DataToolConfig[] = [
      // 1. Lead & CRM Bulk Operations
      {
        id: 'lead-tag-manager',
        title: 'Lead Classification & Tag Management',
        description:
          'Add, edit, or customize account tags (BAU, J2, Corporate / Multisite, and custom tags), and filter/bulk update tags on leads across the CRM.',
        category: 'lead-ops',
        badge: 'Tags & Classification',
        keywords: ['tag', 'classification', 'bau', 'j2', 'multisite', 'corporate', 'labels'],
        icon: Tag,
        render: () => <LeadTagManager />,
      },
      {
        id: 'lead-status-updater',
        title: 'Lead Status Updater',
        description:
          'Filter leads by source, bucket, status, assignees, and date entered to update their pipeline status individually or in bulk.',
        category: 'lead-ops',
        badge: 'Bulk Status',
        keywords: ['status', 'lead', 'pipeline', 'qualified', 'won', 'lost', 'bulk update'],
        icon: RefreshCw,
        render: () => <LeadStatusUpdater />,
      },
      {
        id: 'bulk-bucket-updater',
        title: 'Bulk Bucket Updater',
        description:
          'Filter leads by status, current bucket, account manager, dialer, franchisee, and date created to move leads across buckets in bulk.',
        category: 'lead-ops',
        badge: 'Bucket Routing',
        keywords: ['bucket', 'outbound', 'field sales', 'inbound', 'routing', 'move'],
        icon: Layers,
        render: () => <BulkBucketUpdater />,
      },
      {
        id: 'bulk-account-manager-updater',
        title: 'Bulk Account Manager Reassigner',
        description:
          'Filter leads by bucket, dialer assigned, customer status, franchisee, and date entered to randomly and equally reassign account managers across selected staff.',
        category: 'lead-ops',
        badge: 'Round-Robin Reassign',
        keywords: ['account manager', 'am', 'reassign', 'round robin', 'staff', 'owner'],
        icon: Users,
        render: () => <BulkAccountManagerUpdater />,
      },
      {
        id: 'bulk-franchisee-updater',
        title: 'Bulk Franchisee Updater (Leads & Companies)',
        description:
          'Filter and bulk-select both Leads and Companies by type, current franchisee, status, bucket, state, or date created to reassign their franchisee in bulk.',
        category: 'lead-ops',
        badge: 'Franchisee Reassign',
        keywords: ['franchisee', 'reassign', 'bulk', 'leads', 'companies', 'territory', 'change franchisee'],
        icon: Building2,
        render: () => <BulkFranchiseeUpdater />,
      },
      {
        id: 'dialer-assignment-date-updater',
        title: 'Dialer Assignment Date Updater',
        description:
          'Filter leads by bucket, franchisee, and assigned dialer to bulk update their Dialer Assignment Date.',
        category: 'lead-ops',
        badge: 'Dialer Queue',
        keywords: ['dialer', 'assignment date', 'outbound', 'queue', 'sdr'],
        icon: CalendarClock,
        render: () => <DialerAssignmentDateUpdater />,
      },

      // 2. Automation & Territory Auditing
      {
        id: 'daily-report-recipients',
        title: 'Daily Report Email Management',
        description:
          'Configure automated email recipient lists, Sydney dispatch schedules, and trigger manual test dispatches for daily operational & AI audit reports.',
        category: 'automation-audit',
        badge: 'Scheduled Dispatches',
        keywords: ['email', 'daily report', 'recipients', 'schedule', 'barcodes', 'call audit', 'sla'],
        icon: Mail,
        render: () => <DailyReportRecipients />,
      },
      {
        id: 'mailplus-territory-auditor',
        title: 'MailPlus Pty Ltd Leads & Territory Coverage Auditor',
        description:
          'Audit bulk leads linked to MailPlus Pty Ltd (corporate holding pen) to check multi-franchisee coverage, single-match reassignments, or out-of-territory distances in km.',
        category: 'automation-audit',
        badge: 'Territory Geo-Audit',
        keywords: ['territory', 'mailplus pty ltd', 'holding pen', 'franchisee', 'coverage', 'distance', 'km', 'suburb'],
        icon: MapPin,
        render: () => <MailPlusTerritoryAuditor />,
      },

      // 3. CSV Import & Export Center
      {
        id: 'bulk-export-companies',
        title: 'Bulk Export Companies (CSV)',
        description:
          'Export the complete list of companies across all statuses (Signed, Lost Customer, and any other status) with optional status, franchisee, and account manager filters.',
        category: 'import-export',
        badge: 'CSV Export',
        keywords: ['export', 'companies', 'customers', 'signed', 'lost', 'all statuses', 'csv', 'download'],
        icon: Building2,
        render: () => <BulkExportCompanies />,
      },
      {
        id: 'bulk-export-leads',
        title: 'Bulk Export Leads (CSV)',
        description:
          'Export leads to CSV based on status, lead bucket, assigned dialer, sales rep, account manager, campaign, and visit note outcome.',
        category: 'import-export',
        badge: 'CSV Export',
        keywords: ['export', 'leads', 'csv', 'download', 'visit notes', 'contacts'],
        icon: Download,
        render: () => <BulkExportLeads />,
      },
      {
        id: 'bulk-import-debt-assignments',
        title: 'Bulk Import Debt Management Assignments (CSV / Excel)',
        description:
          'Upload a CSV or Excel file using "Debt Coll - Customer ID" and "Author Email" to assign the debt management user on company and lead records.',
        category: 'import-export',
        badge: 'Debt Assignment Sync',
        keywords: ['import', 'debt', 'debt management', 'debtManagementAssigned', 'author email', 'customer id', 'csv', 'excel'],
        icon: Upload,
        render: () => <BulkImportDebtAssignments />,
      },
    ];

    if (canAccessLocationsImport(userProfile, isSuperAdmin, user?.uid)) {
      list.push({
        id: 'bulk-import-partner-locations',
        title: 'Bulk Import Partner Locations (CSV)',
        description:
          'Upload a CSV to create new partner locations (AusPost, Toll, Banks, etc.) or update changed ones, with dry-run preview and one-click import revert.',
        category: 'import-export',
        badge: 'CSV Import',
        keywords: ['import', 'partner', 'locations', 'lpo', 'auspost', 'toll', 'csv', 'revert'],
        icon: MapPin,
        render: () => <ImportLocationsClient embedded />,
      });
    }

    if (canAccessFinanceDataTools) {
      list.push(
        {
          id: 'bulk-import-company-fee-rules',
          title: 'Bulk Update Company Admin Fee & Fixed FS Surcharge Rate (CSV)',
          description:
            'Upload a CSV or Excel file of Company Doc IDs to bulk update Account Admin Fee Not Applicable (Yes/No), Fixed Fuel Surcharge (Yes/No), and FS Surcharge Rate (fixed %, Exempt, or Default).',
          category: 'import-export',
          badge: 'Fee & Surcharge Sync',
          keywords: [
            'import',
            'company',
            'doc id',
            'admin fee',
            'accountAdminFeeNotApplicable',
            'fuel surcharge',
            'fixed fuel surcharge',
            'fixed fs',
            'fs surcharge',
            'rate',
            'csv',
            'excel',
          ],
          icon: SlidersHorizontal,
          render: () => <BulkImportCompanyFeeRules />,
        },
        {
          id: 'bulk-export-invoices',
          title: 'Bulk Export Invoices (CSV)',
          description:
            'Export customer invoices to CSV with date & minimum total filters, mapped to Customer Firebase ID, Entity ID, NetSuite Internal ID, and company details.',
          category: 'import-export',
          badge: 'CSV Export',
          keywords: ['export', 'invoices', 'csv', 'download', 'billing', 'netsuite'],
          icon: FileSpreadsheet,
          render: () => <BulkExportInvoices />,
        },
        {
          id: 'bulk-import-invoices',
          title: 'Bulk Import Invoices (CSV)',
          description:
            'Upload a NetSuite or standard CSV file to bulk import or update records in the customer invoices database.',
          category: 'import-export',
          badge: 'CSV Import',
          keywords: ['import', 'upload', 'invoices', 'csv', 'billing'],
          icon: Upload,
          render: () => <BulkImportInvoices />,
        },
        {
          id: 'bulk-import-bills',
          title: 'Bulk Import Franchisee Bills (CSV)',
          description:
            'Upload a NetSuite or standard CSV file to bulk import franchisee commission bills and automatically link them with customer invoices.',
          category: 'import-export',
          badge: 'CSV Import',
          keywords: ['import', 'bills', 'franchisee bills', 'vendor bills', 'csv', 'invoice linking', 'commissions'],
          icon: Receipt,
          render: () => <BulkImportBills />,
        },
        {
          id: 'bulk-import-payments',
          title: 'Bulk Import Customer Payments (CSV)',
          description:
            'Upload NetSuite customer payments CSV to store records in customer_payments and automatically link them to customer invoices.',
          category: 'import-export',
          badge: 'CSV Import',
          keywords: ['import', 'payments', 'customer payments', 'csv', 'invoice linking', 'netsuite', 'paid'],
          icon: CreditCard,
          render: () => <BulkImportPayments />,
        },
        {
          id: 'bulk-import-credit-memos',
          title: 'Bulk Import Credit Memos (CSV)',
          description:
            'Upload NetSuite Credit Memo CSVs to create customer_credit_memos documents, reduce invoice AR balances (full/partial), and post GL entries.',
          category: 'import-export',
          badge: 'CSV Import',
          keywords: ['import', 'credit memo', 'credit memos', 'ar', 'csv', 'netsuite', 'refund', 'credit'],
          icon: FileText,
          render: () => <BulkImportCreditMemos />,
        },
        {
          id: 'bulk-import-bill-credits',
          title: 'Bulk Import Bill Credits (CSV)',
          description:
            'Upload NetSuite Bill Credit CSVs to create franchisee_bill_credits documents, link to Credit Memos, reduce franchisee bill payables, and detect post-transfer clawbacks.',
          category: 'import-export',
          badge: 'CSV Import',
          keywords: ['import', 'bill credit', 'bill credits', 'ap', 'franchisee', 'clawback', 'csv', 'netsuite'],
          icon: Receipt,
          render: () => <BulkImportBillCredits />,
        },
        {
          id: 'bulk-import-journals',
          title: 'Bulk Import Journals (CSV)',
          description:
            'Upload NetSuite Journal CSV/Excel exports to store manual/accrual journal entries in manual_journal_entries and display them in the P&L Ledger (hidden from franchisees).',
          category: 'import-export',
          badge: 'Finance Restricted',
          keywords: ['import', 'journal', 'journals', 'gl', 'accrual', 'netsuite', 'pnl', 'csv'],
          icon: FileText,
          render: () => <BulkImportJournals />,
        }
      );
    }

    if (canImportInvoiceTemplates) {
      list.push({
        id: 'bulk-import-invoice-templates',
        title: 'Bulk Import Customer Invoicing Templates (CSV)',
        description:
          'Upload a CSV file to create or update default customer invoicing templates (Service lines, Extras, Frequencies, Rates, Admin Fee & Fuel Surcharge flags). Restricted to Admins, SuperAdmins, and Finance Managers.',
        category: 'import-export',
        badge: 'Finance Restricted',
        keywords: ['import', 'invoice templates', 'csv', 'recurring', 'service lines', 'fuel surcharge', 'admin fee'],
        icon: FileText,
        render: () => <BulkImportInvoiceTemplates />,
      });
    }

    if (canAccessFinanceDataTools) {
      list.push(
        {
          id: 'bulk-import-products',
          title: 'Bulk Import Products & Price Plans (CSV)',
          description:
            'Upload a CSV file to bulk import or update the products database (Internal ID, Name, Delivery Speeds, Price Plans, Carrier, Weight, Type, Sales/Purchase Prices, Partner Commission Rate).',
          category: 'import-export',
          badge: 'Catalog Sync',
          keywords: ['import', 'products', 'price plans', 'carrier', 'satchel', 'commission', 'catalog'],
          icon: Package,
          render: () => (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[#095c7b]/5 rounded-xl border border-[#095c7b]/20 text-xs">
                <span className="text-slate-700 font-medium">
                  Looking to view or edit products, price plans, or franchisee partner commission rates directly?
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-8 bg-white text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b] hover:text-white shrink-0 gap-1.5"
                  onClick={() => router.push('/admin/services?tab=products')}
                >
                  Open Products & Price Plans Catalog
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </div>
              <BulkImportProducts />
            </div>
          ),
        },
        {
          id: 'bulk-import-services',
          title: 'Bulk Import Services & Line Items (CSV)',
          description:
            'Upload a CSV file to bulk import or update the services database. Required columns: Internal ID, Name, NetSuite Item.',
          category: 'import-export',
          badge: 'Catalog Sync',
          keywords: ['import', 'services', 'line items', 'ampo', 'netsuite item', 'commission'],
          icon: Wrench,
          render: () => (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[#095c7b]/5 rounded-xl border border-[#095c7b]/20 text-xs">
                <span className="text-slate-700 font-medium">
                  Looking to edit existing services, default rates, or franchisee commission structures directly?
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-8 bg-white text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b] hover:text-white shrink-0 gap-1.5"
                  onClick={() => router.push('/admin/services')}
                >
                  Open Service Line Items Catalog
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </div>
              <BulkImportServices />
            </div>
          ),
        }
      );
    }

    list.push(

      // 4. Danger Zone — Permanent Data Deletion
      {
        id: 'delete-by-campaign',
        title: 'Bulk Delete by Campaign',
        description:
          'Enter a campaign name to find and permanently delete all associated leads. This action is irreversible.',
        category: 'danger-zone',
        badge: 'Campaign Purge',
        keywords: ['delete', 'campaign', 'leads', 'purge', 'remove'],
        icon: Megaphone,
        isDestructive: true,
        render: () => <CampaignDeletion />,
      },
      {
        id: 'delete-activities',
        title: 'Search and Delete Activities',
        description:
          'Search for specific activities across all leads (e.g., by note content) and delete matching activity records in bulk.',
        category: 'danger-zone',
        badge: 'Sub-collection Purge',
        keywords: ['delete', 'activities', 'notes', 'calls', 'history'],
        icon: Activity,
        isDestructive: true,
        render: () => <ActivitySearchDeletion />,
      },
      {
        id: 'granular-deletion',
        title: 'Granular Record Deletion',
        description:
          'Search for a specific lead to inspect and delete individual sub-collection items such as notes, activities, or contacts.',
        category: 'danger-zone',
        badge: 'Sub-collection Inspector',
        keywords: ['delete', 'granular', 'subcollection', 'contacts', 'notes', 'single lead'],
        icon: SlidersHorizontal,
        isDestructive: true,
        render: () => <GranularDeletion />,
      },
      {
        id: 'bulk-delete-leads',
        title: 'Bulk Delete Leads',
        description:
          'Search for and permanently delete entire lead records and all associated sub-collections.',
        category: 'danger-zone',
        badge: 'Collection: leads',
        keywords: ['delete', 'leads', 'bulk', 'prospects', 'collection'],
        icon: UserX,
        isDestructive: true,
        render: () => <DataDeletionTable collectionName="leads" />,
      },
      {
        id: 'bulk-delete-companies',
        title: 'Bulk Delete Signed Customers',
        description:
          'Search for and permanently delete entire signed customer (company) records from the CRM.',
        category: 'danger-zone',
        badge: 'Collection: companies',
        keywords: ['delete', 'signed customers', 'companies', 'accounts'],
        icon: Building2,
        isDestructive: true,
        render: () => <DataDeletionTable collectionName="companies" />,
      },
      {
        id: 'delete-tickets',
        title: 'Delete Support Tickets',
        description:
          'Search for support tickets by ticket number or document ID to permanently delete them along with all communications, actions, staff notes, and escalations.',
        category: 'danger-zone',
        badge: 'Collection: tickets',
        keywords: ['delete', 'tickets', 'service desk', 'support', 'escalations'],
        icon: Ticket,
        isDestructive: true,
        render: () => <TicketDeletion />,
      },
      {
        id: 'delete-lpo-leads',
        title: 'Delete LPO Leads',
        description:
          'Search for LPO leads by LPO Name and/or Lead ID to permanently delete them and all associated activity records.',
        category: 'danger-zone',
        badge: 'Collection: lpo_leads',
        keywords: ['delete', 'lpo', 'post office', 'partner leads'],
        icon: Store,
        isDestructive: true,
        render: () => <LpoLeadDeletion />,
      }
    );

    return list.filter((tool) =>
      canAccessDataManagementTool(tool.id, userProfile, isSuperAdmin, user?.uid)
    );
  }, [canImportInvoiceTemplates, canAccessFinanceDataTools, router, userProfile, isSuperAdmin, user?.uid]);

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tools.filter((tool) => {
      if (activeCategory !== 'all' && tool.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        tool.title.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.badge.toLowerCase().includes(q) ||
        tool.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [tools, activeCategory, searchQuery]);

  const countsByCategory = useMemo(() => {
    const counts: Record<'all' | ToolCategory, number> = {
      all: tools.length,
      'lead-ops': 0,
      'automation-audit': 0,
      'import-export': 0,
      'danger-zone': 0,
    };
    tools.forEach((t) => {
      counts[t.category] += 1;
    });
    return counts;
  }, [tools]);

  const toggleTool = (id: string) => {
    setOpenToolIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const jumpToTool = (tool: DataToolConfig) => {
    setOpenToolIds((prev) => ({ ...prev, [tool.id]: true }));
    setTimeout(() => {
      const el = document.getElementById(`tool-card-${tool.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const anyVisibleOpen = useMemo(
    () => filteredTools.some((t) => openToolIds[t.id]),
    [filteredTools, openToolIds]
  );

  const handleToggleAllVisible = () => {
    if (anyVisibleOpen) {
      setOpenToolIds((prev) => {
        const next = { ...prev };
        filteredTools.forEach((t) => {
          next[t.id] = false;
        });
        return next;
      });
    } else {
      // Only auto-expand non-destructive tools unless user is specifically viewing danger-zone
      setOpenToolIds((prev) => {
        const next = { ...prev };
        filteredTools.forEach((t) => {
          if (activeCategory === 'danger-zone' || !t.isDestructive) {
            next[t.id] = true;
          }
        });
        return next;
      });
    }
  };

  if (authLoading || !hasAdminAccess) {
    return <FullScreenLoader />;
  }

  const orderedCategories: ToolCategory[] = [
    'lead-ops',
    'automation-audit',
    'import-export',
    'danger-zone',
  ];

  const roleBadgeLabel = isSuperAdmin
    ? 'Super Admin Access'
    : userProfile?.role || 'Data Admin Access';

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-12">
      <div className="mx-auto max-w-7xl flex flex-col gap-6">
        <PageHeader
          eyebrow={
            <Badge className="bg-white text-[#095c7b] hover:bg-white border border-[#1A3D33]/10 font-semibold gap-1 shadow-xs">
              <ShieldCheck className="h-3.5 w-3.5" />
              {roleBadgeLabel}
            </Badge>
          }
          title="Data Management & Operations"
          description="Bulk-update CRM records, audit territories, run scheduled reports, and sync NetSuite data."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 text-xs bg-white text-slate-700 border-slate-200 hover:bg-slate-50 gap-1.5"
                onClick={() => router.push('/admin/services?tab=products')}
              >
                <Package className="h-3.5 w-3.5 text-[#095c7b]" />
                Products Catalog
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 text-xs bg-white text-slate-700 border-slate-200 hover:bg-slate-50 gap-1.5"
                onClick={() => router.push('/admin/services')}
              >
                <Wrench className="h-3.5 w-3.5 text-[#095c7b]" />
                Services Catalog
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
              </Button>
            </>
          }
        />

        {/* Category Metric Summary Strip */}
        <Card className="bg-white border-slate-200/90 shadow-sm overflow-hidden">
          <CardContent className="p-5 sm:p-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {orderedCategories.map((catKey) => {
                const meta = CATEGORY_META[catKey];
                const CatIcon = meta.icon;
                const isSelected = activeCategory === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() =>
                      setActiveCategory((prev) => (prev === catKey ? 'all' : catKey))
                    }
                    className={cn(
                      'group text-left p-3.5 rounded-xl border transition-all duration-150 cursor-pointer flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                      isSelected
                        ? catKey === 'danger-zone'
                          ? 'bg-rose-50/80 border-rose-300 ring-1 ring-rose-200'
                          : 'bg-[#095c7b]/5 border-[#095c7b] ring-1 ring-[#095c7b]/20'
                        : 'bg-white hover:bg-slate-50/80 border-slate-200/90'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500 truncate">
                        {meta.shortLabel}
                      </p>
                      <div className="flex items-baseline gap-1.5 mt-0.5">
                        <span className="text-xl font-bold text-slate-900">
                          {countsByCategory[catKey]}
                        </span>
                        <span className="text-xs text-slate-500">tools</span>
                      </div>
                    </div>
                    <div
                      aria-hidden="true"
                      className={cn(
                        'p-2.5 rounded-xl border shrink-0 transition-transform group-hover:scale-105',
                        meta.accentBg,
                        meta.accentBorder,
                        meta.accentText
                      )}
                    >
                      <CatIcon className="h-4 w-4" />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Search & Category Filter Bar */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <Tabs
                value={activeCategory}
                onValueChange={(val) => setActiveCategory(val as 'all' | ToolCategory)}
                className="w-full md:w-auto overflow-x-auto"
              >
                <TabsList className="bg-slate-100/90 p-1 h-auto flex flex-wrap sm:flex-nowrap justify-start">
                  <TabsTrigger
                    value="all"
                    className="text-xs px-3 py-1.5 data-[state=active]:bg-[#095c7b] data-[state=active]:text-white"
                  >
                    All Tools ({countsByCategory.all})
                  </TabsTrigger>
                  <TabsTrigger
                    value="lead-ops"
                    className="text-xs px-3 py-1.5 data-[state=active]:bg-[#095c7b] data-[state=active]:text-white"
                  >
                    Lead & Bulk Ops ({countsByCategory['lead-ops']})
                  </TabsTrigger>
                  <TabsTrigger
                    value="automation-audit"
                    className="text-xs px-3 py-1.5 data-[state=active]:bg-[#095c7b] data-[state=active]:text-white"
                  >
                    Automation & Audit ({countsByCategory['automation-audit']})
                  </TabsTrigger>
                  <TabsTrigger
                    value="import-export"
                    className="text-xs px-3 py-1.5 data-[state=active]:bg-[#095c7b] data-[state=active]:text-white"
                  >
                    Import / Export ({countsByCategory['import-export']})
                  </TabsTrigger>
                  <TabsTrigger
                    value="danger-zone"
                    className="text-xs px-3 py-1.5 data-[state=active]:bg-rose-600 data-[state=active]:text-white text-rose-700"
                  >
                    <Trash2 className="h-3 w-3 mr-1.5" aria-hidden="true" />
                    Danger Zone ({countsByCategory['danger-zone']})
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="flex items-center gap-2 w-full md:w-auto">
                <div className="relative flex-1 md:w-72">
                  <Search
                    aria-hidden="true"
                    className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <Input
                    type="search"
                    aria-label="Filter data management tools"
                    placeholder="Search tools, CSV, tags, delete..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 pr-8 h-9 text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search query"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleToggleAllVisible}
                  className="h-9 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0 gap-1.5"
                >
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  {anyVisibleOpen ? 'Collapse All' : 'Expand Safe'}
                </Button>
              </div>
            </div>

            {/* Quick-Jump Directory Pills */}
            {filteredTools.length > 0 && (
              <div className="pt-2 border-t border-slate-100 flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                  Quick Jump:
                </span>
                {filteredTools.map((tool) => {
                  const isOpen = !!openToolIds[tool.id];
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => jumpToTool(tool)}
                      className={cn(
                        'text-xs px-2.5 py-1 rounded-full border transition-colors cursor-pointer flex items-center gap-1.5',
                        tool.isDestructive
                          ? isOpen
                            ? 'bg-rose-600 text-white border-rose-600 font-medium'
                            : 'bg-rose-50/70 text-rose-700 border-rose-200 hover:bg-rose-100/80'
                          : isOpen
                            ? 'bg-[#095c7b] text-white border-[#095c7b] font-medium'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-[#095c7b]/40 hover:text-[#095c7b]'
                      )}
                    >
                      <span>{tool.title.replace(' (CSV)', '')}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Empty Search State */}
        {filteredTools.length === 0 ? (
          <Card className="bg-white border-slate-200/90 shadow-sm">
            <CardContent className="py-12 px-6 text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                <Search className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900">
                  No matching data management tools found
                </h2>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  No tools matched &ldquo;{searchQuery}&rdquo; in the selected category. Try clearing your search filter or switching to All Tools.
                </p>
              </div>
              <div className="pt-2 flex items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('all');
                  }}
                  className="bg-white"
                >
                  Reset Filters
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          /* Grouped Tool Sections */
          orderedCategories.map((catKey) => {
            const sectionTools = filteredTools.filter((t) => t.category === catKey);
            if (sectionTools.length === 0) return null;

            const meta = CATEGORY_META[catKey];
            const SectionIcon = meta.icon;
            const isDanger = catKey === 'danger-zone';

            return (
              <section
                key={catKey}
                aria-labelledby={`section-heading-${catKey}`}
                className="space-y-3"
              >
                {/* Category Header Card */}
                <div
                  className={cn(
                    'bg-white rounded-xl border px-5 py-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                    isDanger ? 'border-rose-300/90' : 'border-slate-200/90'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div
                      aria-hidden="true"
                      className={cn(
                        'p-2 rounded-lg border shrink-0',
                        meta.accentBg,
                        meta.accentBorder,
                        meta.accentText
                      )}
                    >
                      <SectionIcon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2
                          id={`section-heading-${catKey}`}
                          className={cn(
                            'text-sm sm:text-base font-bold tracking-tight',
                            isDanger ? 'text-rose-800' : 'text-slate-900'
                          )}
                        >
                          {meta.label}
                        </h2>
                        <Badge
                          variant="outline"
                          className={cn('text-[11px] h-5 px-2', meta.badgeClass)}
                        >
                          {sectionTools.length} {sectionTools.length === 1 ? 'tool' : 'tools'}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{meta.description}</p>
                    </div>
                  </div>

                  {isDanger && (
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium shrink-0">
                      <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" aria-hidden="true" />
                      <span>Permanent actions — verify records before deleting</span>
                    </div>
                  )}
                </div>

                {/* Section Tool Cards */}
                <div className="flex flex-col gap-3">
                  {sectionTools.map((tool) => (
                    <ToolAccordionCard
                      key={tool.id}
                      tool={tool}
                      isOpen={!!openToolIds[tool.id]}
                      onToggle={() => toggleTool(tool.id)}
                    />
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
