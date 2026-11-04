
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { DataDeletionTable } from '@/components/admin/data-deletion-table';
import { GranularDeletion } from '@/components/admin/granular-deletion';
import { ActivitySearchDeletion } from '@/components/admin/activity-search-deletion';
import { CampaignDeletion } from '@/components/admin/campaign-deletion';
import { TicketDeletion } from '@/components/admin/ticket-deletion';
import { LpoLeadDeletion } from '@/components/admin/lpo-lead-deletion';
import { BulkExportLeads } from '@/components/admin/bulk-export-leads';
import { BulkExportInvoices } from '@/components/admin/bulk-export-invoices';
import { BulkImportProducts } from '@/components/admin/bulk-import-products';
import { BulkImportServices } from '@/components/admin/bulk-import-services';
import { BulkImportInvoices } from '@/components/admin/bulk-import-invoices';
import { BulkImportInvoiceTemplates } from '@/components/admin/bulk-import-invoice-templates';
import { canManageInvoiceTemplatesImport } from '@/lib/lead-permissions';
import { LeadTagManager } from '@/components/admin/lead-tag-manager';
import { LeadStatusUpdater } from '@/components/admin/lead-status-updater';
import { BulkBucketUpdater } from '@/components/admin/bulk-bucket-updater';
import { BulkAccountManagerUpdater } from '@/components/admin/bulk-account-manager-updater';
import { DialerAssignmentDateUpdater } from '@/components/admin/dialer-assignment-date-updater';
import { DailyReportRecipients } from '@/components/admin/daily-report-recipients';
import { MailPlusTerritoryAuditor } from '@/components/admin/mailplus-territory-auditor';

interface CollapsibleCardProps {
  title: string;
  description: string;
  children: React.ReactNode;
}

function CollapsibleCard({ title, description, children }: CollapsibleCardProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Card>
      <CardHeader 
        className="cursor-pointer select-none hover:bg-muted/50 transition-colors rounded-t-lg"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <div className="p-1 rounded-md hover:bg-muted">
            {isOpen ? (
              <ChevronUp className="h-5 w-5 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-5 w-5 text-muted-foreground" />
            )}
          </div>
        </div>
      </CardHeader>
      {isOpen && (
        <CardContent className="pt-6 border-t">
          {children}
        </CardContent>
      )}
    </Card>
  );
}

export default function AdminDataPage() {
  const { user, userProfile, loading: authLoading, isSuperAdmin } = useAuth();
  const router = useRouter();

  const canImportInvoiceTemplates = canManageInvoiceTemplatesImport(
    userProfile,
    isSuperAdmin,
    user?.uid
  );

  const hasAdminAccess = isSuperAdmin || 
    canImportInvoiceTemplates ||
    userProfile?.role === 'admin' || 
    userProfile?.role === 'Data Admin' ||
    userProfile?.role === 'Outbound Admin' ||
    (Array.isArray(userProfile?.assignedRoles) && (
      userProfile.assignedRoles.includes('admin') || 
      userProfile.assignedRoles.includes('Data Admin') ||
      userProfile.assignedRoles.includes('Outbound Admin')
    ));

  useEffect(() => {
    if (!authLoading && !hasAdminAccess) {
      router.replace('/leads');
    }
  }, [userProfile, authLoading, router, hasAdminAccess]);

  if (authLoading || !hasAdminAccess) {
    return <FullScreenLoader />;
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Data Management</h1>
        <p className="text-muted-foreground">Manage, export, and permanently delete records from the system.</p>
      </header>

      <CollapsibleCard
        title="Lead Classification & Tag Management"
        description="Add, edit, or customize account tags (BAU, J2, Corporate / Multisite, and custom tags), and filter/bulk update tags on leads across the CRM."
      >
        <LeadTagManager />
      </CollapsibleCard>

      <CollapsibleCard
        title="Daily Report Email Management"
        description="Configure email recipient lists, automatic dispatch times, and trigger manual reports."
      >
        <DailyReportRecipients />
      </CollapsibleCard>

      <CollapsibleCard
        title="Lead Status Updater"
        description="Filter leads by source, bucket, status, assignees, and date entered to update their status individually or in bulk."
      >
        <LeadStatusUpdater />
      </CollapsibleCard>

      <CollapsibleCard
        title="MailPlus Pty Ltd Leads & Territory Coverage Auditor"
        description="Audit bulk leads linked to MailPlus Pty Ltd (corporate holding pen) to check if leads can be serviced by multiple franchisees, check newly resolved single matches ready for reassignment, or identify leads completely out of territory with exact distance in kilometers."
      >
        <MailPlusTerritoryAuditor />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Bucket Updater"
        description="Filter leads by status, current bucket, account manager, dialer, franchisee, and date created to update their bucket individually or in bulk."
      >
        <BulkBucketUpdater />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Account Manager Reassigner"
        description="Filter leads by bucket, dialer assigned, customer status, franchisee, and date entered to randomly and equally reassign account managers across multiple selected staff."
      >
        <BulkAccountManagerUpdater />
      </CollapsibleCard>

      <CollapsibleCard
        title="Dialer Assignment Date Updater"
        description="Filter leads by bucket, franchisee, and dialer to bulk update their Dialer Assignment Date."
      >
        <DialerAssignmentDateUpdater />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Export Leads"
        description="Export leads to CSV based on multiple filters such as status, assigned dialer, campaign, and visit note outcome."
      >
        <BulkExportLeads />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Export Invoices"
        description="Export all customer invoices to CSV along with Customer Firebase ID, Entity ID, NetSuite Internal ID, and company details."
      >
        <BulkExportInvoices />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Import Invoices"
        description="Upload a CSV file to bulk import or update the customer invoices database."
      >
        <BulkImportInvoices />
      </CollapsibleCard>

      {canImportInvoiceTemplates && (
        <CollapsibleCard
          title="Bulk Import Customer Invoicing Templates (CSV)"
          description="Upload a CSV file to create or update default customer invoicing templates (Service lines, Extras, Frequencies, Rates, Admin Fee & Fuel Surcharge flags). Restricted to Admins, SuperAdmins, and Finance Managers."
        >
          <BulkImportInvoiceTemplates />
        </CollapsibleCard>
      )}
      
      <CollapsibleCard
        title="Bulk Import Products"
        description="Upload a CSV file to bulk import or update the products database (Internal ID, Name, Delivery Speeds, Price Plans, Carrier, Product Weight, Product Type, Sales/Purchase Prices, Partner Commission Rate)."
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3 bg-blue-50/60 rounded-lg border border-blue-100 text-xs">
            <span className="text-slate-700">Looking to view or edit products, price plans, or franchisee partner commission rates?</span>
            <Button size="sm" variant="outline" className="text-xs h-7 bg-white text-[#095c7b] border-[#095c7b]/30" onClick={() => router.push('/admin/services?tab=products')}>
              Open Products & Price Plans Catalog &rarr;
            </Button>
          </div>
          <BulkImportProducts />
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Import Services & Line Items"
        description="Upload a CSV file to bulk import or update the services database. Required columns: Internal ID, Name, NetSuite Item."
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3 bg-blue-50/60 rounded-lg border border-blue-100 text-xs">
            <span className="text-slate-700">Looking to edit existing services, default rates, or franchisee commission structures?</span>
            <Button size="sm" variant="outline" className="text-xs h-7 bg-white text-[#095c7b] border-[#095c7b]/30" onClick={() => router.push('/admin/services')}>
              Open Service Line Items Catalog &rarr;
            </Button>
          </div>
          <BulkImportServices />
        </div>
      </CollapsibleCard>
      
      <CollapsibleCard
        title="Bulk Delete by Campaign"
        description="Enter a campaign name to find and permanently delete all associated leads. This action is irreversible."
      >
        <CampaignDeletion />
      </CollapsibleCard>

      <CollapsibleCard
        title="Search and Delete Activities"
        description="Search for specific activities across all leads (e.g., by note content) and delete them in bulk."
      >
        <ActivitySearchDeletion />
      </CollapsibleCard>
      
      <CollapsibleCard
        title="Granular Record Deletion"
        description="Search for a lead to view and delete its individual sub-collection items like notes, activities, or contacts."
      >
        <GranularDeletion />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Delete Leads"
        description="Search for and delete entire lead records. This action is irreversible and will delete all associated sub-collections."
      >
        <DataDeletionTable collectionName="leads" />
      </CollapsibleCard>

      <CollapsibleCard
        title="Bulk Delete Signed Customers"
        description="Search for and delete entire signed customer (company) records. This action is irreversible."
      >
        <DataDeletionTable collectionName="companies" />
      </CollapsibleCard>

      <CollapsibleCard
        title="Delete Tickets"
        description="Search for support tickets by ticket number or document ID to permanently delete them and all associated communications, actions, staff notes, and escalations."
      >
        <TicketDeletion />
      </CollapsibleCard>

      <CollapsibleCard
        title="Delete LPO Leads"
        description="Search for LPO leads by LPO Name and/or Lead ID to permanently delete them and all associated activity records."
      >
        <LpoLeadDeletion />
      </CollapsibleCard>
    </div>
  );
}
