import {
  Activity,
  Archive,
  ArrowUpRight,
  BarChart2,
  BarChart3,
  Barcode,
  BookOpen,
  Bookmark,
  Box,
  Briefcase,
  Building,
  Calendar,
  CalendarCheck,
  CalendarOff,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Database,
  DollarSign,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  Home,
  Inbox,
  KeyRound,
  Laptop,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  ListFilter,
  ListTodo,
  Mail,
  Map,
  MapPin,
  Network,
  Package,
  Percent,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PlusCircle,
  Receipt,
  Route,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Tag,
  Ticket,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  UserX,
  type LucideIcon,
} from 'lucide-react';

export interface MenuItemOverride {
  label?: string;
  href?: string;
  group?: string;
  hidden?: boolean;
  order?: number;
  visibleToRoles?: string[];
  hiddenForRoles?: string[];
  visibleToUsers?: string[];
  hiddenForUsers?: string[];
}

export interface CustomMenuItem {
  id: string;
  label: string;
  href: string;
  group: string;
  iconName: string;
  roles: string[]; // empty = all authenticated users
  hiddenForRoles?: string[];
  visibleToUsers?: string[];
  hiddenForUsers?: string[];
  hidden?: boolean;
  order?: number;
}

export interface UserAccessOverride {
  grant?: string[];
  deny?: string[];
}

export interface NavigationConfig {
  overrides: Record<string, MenuItemOverride>;
  customItems: CustomMenuItem[];
}

export const EMPTY_NAVIGATION_CONFIG: NavigationConfig = {
  overrides: {},
  customItems: [],
};

export const NAV_GROUP_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'dashboards', label: 'Dashboards' },
  { id: 'finance-accounting', label: 'Finance & Accounting' },
  { id: 'debt-management', label: 'Debt Management' },
  { id: 'search-ai', label: 'Search & AI' },
  { id: 'sales-crm', label: 'Sales & CRM' },
  { id: 'customer-success-group', label: 'Customer Success' },
  { id: 'field-logistics', label: 'Field & Logistics' },
  { id: 'marketing-group', label: 'Marketing' },
  { id: 'partners-group', label: 'Partners' },
  { id: 'products-usage', label: 'Products & Usage' },
  { id: 'service-desk', label: 'Service Desk' },
  { id: 'ops-history', label: 'Operations & History' },
  { id: 'analytics-reports', label: 'Analytics & Reports' },
  { id: 'network-group', label: 'Network' },
  { id: 'my-franchise-group', label: 'My Franchise' },
];

export const NAV_ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  Bookmark,
  Sparkles,
  DollarSign,
  BookOpen,
  Receipt,
  TrendingUp,
  TrendingDown,
  BarChart3,
  BarChart2,
  Package,
  Percent,
  Box,
  FileText,
  PhoneCall,
  Search,
  PlusCircle,
  Briefcase,
  Inbox,
  PhoneIncoming,
  UserCheck,
  ClipboardCheck,
  Network,
  Layers,
  ListTodo,
  Archive,
  Star,
  UserX,
  CalendarCheck,
  Save,
  LayoutGrid,
  Clock,
  CheckCircle2,
  Map,
  Tag,
  Mail,
  Settings,
  ListFilter,
  ShieldAlert,
  Building,
  ArrowUpRight,
  Phone,
  Ticket,
  Barcode,
  Laptop,
  Calendar,
  HelpCircle,
  CheckSquare,
  Users,
  PhoneMissed,
  Activity,
  MapPin,
  CalendarOff,
  ShieldCheck,
  Store,
  Home,
  KeyRound,
  Globe,
  Link2,
  ExternalLink,
  Route,
  Database,
};

export const NAV_ICON_OPTIONS = Object.keys(NAV_ICON_MAP).sort((a, b) => a.localeCompare(b));

export interface FeatureDefinition {
  id: string;
  label: string;
  category: string;
  route: string;
  parentFeatureId?: string;
}

export const APP_FEATURES: FeatureDefinition[] = [
  // Dashboards
  { id: 'executiveDashboard', label: 'Executive Dashboard', category: 'Dashboards', route: '/admin/dashboard' },
  { id: 'aiMailbox', label: 'AI Mailbox', category: 'Dashboards', route: '/admin/mailbox' },
  { id: 'approvalsCenter', label: 'Approvals Center', category: 'Dashboards', route: '/approvals' },

  // Finance & Accounting
  { id: 'accountingAndFinance', label: 'Chart of Accounts & GL', category: 'Finance & Accounting', route: '/admin/chart-of-accounts' },
  { id: 'invoicingServices', label: 'Invoicing Services', category: 'Finance & Accounting', route: '/admin/services', parentFeatureId: 'invoicingCatalog' },
  { id: 'invoicingProducts', label: 'Invoicing Products', category: 'Finance & Accounting', route: '/admin/products', parentFeatureId: 'invoicingCatalog' },
  { id: 'surchargesFees', label: 'Surcharges & Fees', category: 'Finance & Accounting', route: '/admin/surcharges-fees', parentFeatureId: 'invoicingCatalog' },
  { id: 'nonCustomerItems', label: 'Non-Customer Items', category: 'Finance & Accounting', route: '/admin/non-customer-items', parentFeatureId: 'invoicingCatalog' },
  { id: 'customerInvoicing', label: 'Customer Invoicing', category: 'Finance & Accounting', route: '/admin/customer-invoicing' },
  { id: 'invoicingCompletion', label: 'Invoicing Completion', category: 'Finance & Accounting', route: '/admin/invoicing-completion', parentFeatureId: 'customerInvoicing' },
  { id: 'invoiceRateChanges', label: 'Invoice Rate Changes', category: 'Finance & Accounting', route: '/admin/invoice-rate-changes' },
  { id: 'invoicesAndCredits', label: 'Invoices & Credits', category: 'Finance & Accounting', route: '/admin/invoices', parentFeatureId: 'customerInvoicing' },
  { id: 'missingFuelSurcharge', label: 'Missing Fuel Surcharge', category: 'Finance & Accounting', route: '/admin/missing-fuel-surcharge' },
  { id: 'invoicePdfRequests', label: 'Invoice PDF Approvals', category: 'Finance & Accounting', route: '/admin/invoice-pdf-requests' },
  { id: 'franchiseeCommission', label: 'Franchisee Commission', category: 'Finance & Accounting', route: '/admin/franchisee-commission' },
  { id: 'financialReporting', label: 'Financial Management Report', category: 'Finance & Accounting', route: '/financial-reporting' },
  { id: 'debtManagementOverview', label: 'Debt Overview', category: 'Finance & Accounting', route: '/admin/debt-management/overview', parentFeatureId: 'debtManagement' },
  { id: 'debtManagement', label: 'Debt Management & Collections', category: 'Finance & Accounting', route: '/admin/debt-management' },
  { id: 'accountsEnquiries', label: 'Accounts Enquiries', category: 'Finance & Accounting', route: '/admin/accounts-enquiries', parentFeatureId: 'debtManagement' },
  { id: 'debtReporting', label: 'Debt Collections Report', category: 'Finance & Accounting', route: '/admin/debt-reporting' },

  // Search & AI
  { id: 'askProspectPlus', label: 'Ask Prospect+', category: 'Search & AI', route: '/ask' },

  // Sales & CRM
  { id: 'newLead', label: 'New Lead', category: 'Sales & CRM', route: '/leads/new' },
  { id: 'outboundLeads', label: 'Outbound Leads', category: 'Sales & CRM', route: '/leads' },
  { id: 'leadProfile', label: 'Lead Profile', category: 'Sales & CRM', route: '/leads/[id]' },
  { id: 'inboundLeads', label: 'Inbound Leads', category: 'Sales & CRM', route: '/inbound-leads' },
  { id: 'importLeads', label: 'Import Leads (Superadmin)', category: 'Sales & CRM', route: '/admin/marketing/import-leads' },
  { id: 'franchiseeVerification', label: 'Franchisee Lead Review', category: 'Sales & CRM', route: '/franchisee-lead-verification' },
  { id: 'inReviewLeads', label: 'In Review Leads', category: 'Sales & CRM', route: '/admin/in-review-leads' },
  { id: 'unassignedLeads', label: 'Unassigned Leads', category: 'Sales & CRM', route: '/admin/unassigned-leads' },
  { id: 'archivedLeads', label: 'Archived Leads', category: 'Sales & CRM', route: '/leads/archive' },
  { id: 'accountManagerOverview', label: 'AM Overview', category: 'Sales & CRM', route: '/account-manager/overview', parentFeatureId: 'accountManagerPipeline' },
  { id: 'accountManagerPipeline', label: 'AM Pipeline', category: 'Sales & CRM', route: '/account-manager/pipeline' },
  { id: 'accountManagerEscalations', label: 'AM Escalations', category: 'Sales & CRM', route: '/account-manager/escalations', parentFeatureId: 'accountManagerPipeline' },
  { id: 'signedCustomers', label: 'Signed Customers', category: 'Sales & CRM', route: '/signed-customers' },
  { id: 'salesCommissionSignups', label: 'Sales Commission Signups', category: 'Sales & CRM', route: '/sales-commission' },
  { id: 'companyProfile', label: 'Company Profile', category: 'Sales & CRM', route: '/companies/[id]' },
  { id: 'lostCustomers', label: 'Lost Customers', category: 'Sales & CRM', route: '/lost-customers', parentFeatureId: 'signedCustomers' },

  // Customer Success
  { id: 'customerSuccessOverview', label: 'CS Overview', category: 'Customer Success', route: '/customer-success/overview', parentFeatureId: 'customerSuccessPipeline' },
  { id: 'customerSuccessOnboarding', label: 'Onboarding Requests', category: 'Customer Success', route: '/customer-success/onboarding' },
  { id: 'customerSuccessPipeline', label: 'CS Pipeline', category: 'Customer Success', route: '/customer-success/pipeline' },
  { id: 'customerSuccessRequests', label: 'CS Requests', category: 'Customer Success', route: '/customer-success/requests', parentFeatureId: 'customerSuccessPipeline' },
  { id: 'customerSuccessReporting', label: 'CS Reporting', category: 'Customer Success', route: '/customer-success/reporting', parentFeatureId: 'customerSuccessPipeline' },
  { id: 'cancellationReporting', label: 'Cancellation Reporting', category: 'Customer Success', route: '/customer-success/cancellation-reporting' },

  // Field & Logistics
  { id: 'fieldSalesD2D', label: 'Door-to-Door', category: 'Field & Logistics', route: '/field-sales' },
  { id: 'savedRoutes', label: 'Saved Routes', category: 'Field & Logistics', route: '/saved-routes', parentFeatureId: 'fieldSalesD2D' },
  { id: 'prospectingAreas', label: 'Prospecting Areas', category: 'Field & Logistics', route: '/prospecting-areas', parentFeatureId: 'fieldSalesD2D' },
  { id: 'completedRoutes', label: 'Completed Routes', category: 'Field & Logistics', route: '/completed-routes', parentFeatureId: 'fieldSalesD2D' },
  { id: 'captureVisit', label: 'Capture Visit', category: 'Field & Logistics', route: '/capture-visit' },
  { id: 'visitNotes', label: 'Visit Notes', category: 'Field & Logistics', route: '/visit-notes' },
  { id: 'routesCoverage', label: 'Route Planner Map', category: 'Field & Logistics', route: '/leads/map' },
  { id: 'teamSchedules', label: 'Team Schedules', category: 'Field & Logistics', route: '/field-sales/schedules' },

  // Marketing
  { id: 'marketingLeadCampaigns', label: 'Lead Campaigns', category: 'Marketing', route: '/admin/marketing/lead-campaigns', parentFeatureId: 'marketingGroup' },
  { id: 'marketingCampaigns', label: 'Campaigns & Queues', category: 'Marketing', route: '/admin/marketing/campaigns', parentFeatureId: 'marketingGroup' },
  { id: 'marketingSurveys', label: 'Surveys & Feedback', category: 'Marketing', route: '/admin/marketing/surveys', parentFeatureId: 'marketingGroup' },
  { id: 'marketingNurtureJourneys', label: 'Nurture Journeys', category: 'Marketing', route: '/admin/marketing/nurture-journeys', parentFeatureId: 'marketingGroup' },
  { id: 'marketingNurtureReport', label: 'Nurture Reporting', category: 'Marketing', route: '/admin/marketing/nurture-report', parentFeatureId: 'marketingGroup' },
  { id: 'marketingGroup', label: 'Templates & Library', category: 'Marketing', route: '/admin/marketing' },
  { id: 'marketingAnalytics', label: 'Real-Time Analytics', category: 'Marketing', route: '/admin/marketing/analytics', parentFeatureId: 'marketingGroup' },
  { id: 'marketingLists', label: 'Marketing Lists', category: 'Marketing', route: '/admin/marketing/lists', parentFeatureId: 'marketingGroup' },
  { id: 'marketingSuppressions', label: 'Opt-Outs & Suppressions', category: 'Marketing', route: '/admin/marketing/suppressions', parentFeatureId: 'marketingGroup' },
  { id: 'brandBot', label: 'Brand Bot', category: 'Marketing', route: '/admin/brand-bot', parentFeatureId: 'marketingGroup' },

  // Partners & Usage
  { id: 'lpoLeads', label: 'Participating LPOs', category: 'Partners', route: '/lpo-leads' },
  { id: 'lpoOpportunities', label: 'Shared Opportunities', category: 'Partners', route: '/lpo-opportunities', parentFeatureId: 'lpoLeads' },
  { id: 'lpoReporting', label: 'LPO.Plus Reporting', category: 'Partners', route: '/lpo-reporting', parentFeatureId: 'lpoLeads' },
  { id: 'scans', label: 'Scan Events', category: 'Products & Usage', route: '/scans' },
  { id: 'scanReporting', label: 'Scan Reporting', category: 'Products & Usage', route: '/scans/report', parentFeatureId: 'scans' },
  { id: 'parcelStatistics', label: 'Parcel Statistics', category: 'Products & Usage', route: '/scans/parcel-insights', parentFeatureId: 'scans' },
  { id: 'partnerLodgements', label: 'Partner Location Lodgements', category: 'Products & Usage', route: '/scans/partner-lodgements', parentFeatureId: 'scans' },
  { id: 'topBarcodesUsers', label: 'Top Users', category: 'Products & Usage', route: '/scans/top-users' },
  { id: 'topBarcodesContactReport', label: 'Top Users Contact Report', category: 'Products & Usage', route: '/scans/top-users/contact-report', parentFeatureId: 'topBarcodesUsers' },

  // Service Desk
  { id: 'serviceDeskOverview', label: 'Service Desk Overview', category: 'Service Desk', route: '/admin/tickets/overview', parentFeatureId: 'tickets' },
  { id: 'tickets', label: 'All Tickets', category: 'Service Desk', route: '/admin/tickets' },
  { id: 'ticketsCreate', label: 'Create Ticket', category: 'Service Desk', route: '/admin/tickets/create', parentFeatureId: 'tickets' },
  { id: 'ticketsExtract', label: 'Barcode & Notes Extractor', category: 'Service Desk', route: '/admin/tickets/extract', parentFeatureId: 'tickets' },
  { id: 'ticketsOperations', label: 'Operations Tickets', category: 'Service Desk', route: '/admin/tickets/operations', parentFeatureId: 'tickets' },
  { id: 'ticketsIt', label: 'IT Tickets', category: 'Service Desk', route: '/admin/tickets/it', parentFeatureId: 'tickets' },
  { id: 'ticketsArchived', label: 'Archived Tickets', category: 'Service Desk', route: '/admin/tickets/archived', parentFeatureId: 'tickets' },
  { id: 'ticketsReporting', label: 'Ticket Reporting', category: 'Service Desk', route: '/admin/tickets/reporting', parentFeatureId: 'tickets' },

  // Operations & History
  { id: 'runSchedules', label: 'Customer Run Schedules', category: 'Operations & History', route: '/operations/run-schedules' },
  { id: 'historyAppointments', label: 'All Appointments', category: 'Operations & History', route: '/appointments' },
  { id: 'historyCallsTranscripts', label: 'All Calls', category: 'Operations & History', route: '/calls' },
  // { id: 'telcodeCalls', label: 'Telcode Calls', category: 'Operations & History', route: '/reports/telcode-calls', parentFeatureId: 'historyCallsTranscripts' }, // Telcode disabled
  { id: 'unassignedCalls', label: 'Unassigned Calls', category: 'Operations & History', route: '/unassigned-calls', parentFeatureId: 'historyCallsTranscripts' },
  { id: 'transcripts', label: 'All Transcripts', category: 'Operations & History', route: '/transcripts', parentFeatureId: 'historyCallsTranscripts' },
  { id: 'checkIns', label: 'Check-ins', category: 'Operations & History', route: '/check-ins' },

  // Analytics & Reports
  { id: 'salesSnapshot', label: 'Sales Snapshot', category: 'Analytics & Reports', route: '/sales-snapshot', parentFeatureId: 'reporting' },
  { id: 'reporting', label: 'Outbound Reporting', category: 'Analytics & Reports', route: '/reports' },
  { id: 'outboundDialerPerformance', label: 'Outbound Dialer Performance', category: 'Analytics & Reports', route: '/outbound-dialer-performance', parentFeatureId: 'reporting' },
  { id: 'appointmentReporting', label: 'Appointment Reporting', category: 'Analytics & Reports', route: '/appointment-reporting' },
  { id: 'inboundReporting', label: 'Inbound Reporting', category: 'Analytics & Reports', route: '/inbound-reporting' },
  { id: 'missedCallsReport', label: 'Missed Calls Report', category: 'Analytics & Reports', route: '/reports/missed-calls' },
  { id: 'posthogReporting', label: 'PostHog Analytics', category: 'Analytics & Reports', route: '/posthog-analytics' },
  { id: 'multisiteReporting', label: 'MultiSite Reporting', category: 'Analytics & Reports', route: '/multisite-reporting' },
  { id: 'amReporting', label: 'AM Reporting', category: 'Analytics & Reports', route: '/account-manager/reports' },
  { id: 'revenueAnalysis', label: 'Revenue Analysis', category: 'Analytics & Reports', route: '/revenue-analysis' },
  { id: 'accountsEnquiriesReporting', label: 'Accounts Enquiries Report', category: 'Analytics & Reports', route: '/admin/accounts-enquiries/reporting' },
  { id: 'fieldActivityReport', label: 'Field Activity Report', category: 'Analytics & Reports', route: '/field-activity-report' },
  { id: 'deploymentHistory', label: 'Deployment History', category: 'Analytics & Reports', route: '/admin/deployments' },

  // Network
  { id: 'franchisees', label: 'Franchisees Directory', category: 'Network', route: '/admin/franchisees/directory' },
  { id: 'territoryPresales', label: 'Territory Presales', category: 'Network', route: '/admin/franchisees/presales', parentFeatureId: 'franchisees' },
  { id: 'operatorsDirectory', label: 'Operators Directory', category: 'Network', route: '/admin/franchisees/operators', parentFeatureId: 'franchisees' },
  { id: 'suburbMapping', label: 'Suburb & Lodgement Mapping', category: 'Network', route: '/admin/franchisees/suburb-mapping', parentFeatureId: 'franchisees' },
  { id: 'franchiseeLeaveRegister', label: 'Franchisee Leave Register', category: 'Network', route: '/franchisee/leave-register' },
  { id: 'franchiseeLeaveCoverage', label: 'Leave & Coverage Tracker', category: 'Network', route: '/franchisee/leave-coverage', parentFeatureId: 'franchiseeLeaveRegister' },
  { id: 'territoryMap', label: 'Franchisee Territory Map', category: 'Network', route: '/admin/franchisees/territory-map' },
];

export const FEATURE_PARENT_MAP: Record<string, string> = APP_FEATURES.reduce((acc, f) => {
  if (f.parentFeatureId) acc[f.id] = f.parentFeatureId;
  return acc;
}, {} as Record<string, string>);

export function getParentFeatureId(featureId: string): string | undefined {
  return FEATURE_PARENT_MAP[featureId];
}

export interface DefaultMenuCatalogItem {
  id: string;
  defaultLabel: string;
  defaultHref: string;
  defaultGroup: string;
  iconName: string;
  featureId?: string;
}

export const DEFAULT_MENU_CATALOG: DefaultMenuCatalogItem[] = [
  // Dashboards
  { id: '/admin/dashboard', defaultLabel: 'Executive Dashboard', defaultHref: '/admin/dashboard', defaultGroup: 'dashboards', iconName: 'LayoutDashboard', featureId: 'executiveDashboard' },
  { id: '/admin/mailbox', defaultLabel: 'AI Mailbox', defaultHref: '/admin/mailbox', defaultGroup: 'dashboards', iconName: 'Sparkles', featureId: 'aiMailbox' },
  { id: '/approvals', defaultLabel: 'Approvals Center', defaultHref: '/approvals', defaultGroup: 'dashboards', iconName: 'ShieldCheck', featureId: 'approvalsCenter' },

  // Finance & Accounting
  { id: '/admin/chart-of-accounts', defaultLabel: 'Chart of Accounts & GL', defaultHref: '/admin/chart-of-accounts', defaultGroup: 'finance-accounting', iconName: 'BookOpen', featureId: 'accountingAndFinance' },
  { id: '/admin/franchisee-commission', defaultLabel: 'Franchisee Commission', defaultHref: '/admin/franchisee-commission', defaultGroup: 'finance-accounting', iconName: 'Receipt', featureId: 'franchiseeCommission' },
  { id: '/financial-reporting', defaultLabel: 'Financial Management Report', defaultHref: '/financial-reporting', defaultGroup: 'finance-accounting', iconName: 'TrendingUp', featureId: 'financialReporting' },
  { id: '/admin/debt-reporting', defaultLabel: 'Debt Collections Report', defaultHref: '/admin/debt-reporting', defaultGroup: 'finance-accounting', iconName: 'BarChart3', featureId: 'debtReporting' },
  { id: '/admin/services', defaultLabel: 'Invoicing Services', defaultHref: '/admin/services', defaultGroup: 'finance-accounting', iconName: 'Package', featureId: 'invoicingServices' },
  { id: '/admin/products', defaultLabel: 'Invoicing Products', defaultHref: '/admin/products', defaultGroup: 'finance-accounting', iconName: 'Box', featureId: 'invoicingProducts' },
  { id: '/admin/surcharges-fees', defaultLabel: 'Surcharges & Fees', defaultHref: '/admin/surcharges-fees', defaultGroup: 'finance-accounting', iconName: 'Percent', featureId: 'surchargesFees' },
  { id: '/admin/non-customer-items', defaultLabel: 'Non-Customer Items', defaultHref: '/admin/non-customer-items', defaultGroup: 'finance-accounting', iconName: 'ShieldAlert', featureId: 'nonCustomerItems' },
  { id: '/admin/customer-invoicing', defaultLabel: 'Customer Invoicing', defaultHref: '/admin/customer-invoicing', defaultGroup: 'finance-accounting', iconName: 'FileText', featureId: 'customerInvoicing' },
  { id: '/admin/invoicing-completion', defaultLabel: 'Invoicing Completion', defaultHref: '/admin/invoicing-completion', defaultGroup: 'finance-accounting', iconName: 'CheckCircle2', featureId: 'invoicingCompletion' },
  { id: '/admin/invoice-rate-changes', defaultLabel: 'Invoice Rate Changes', defaultHref: '/admin/invoice-rate-changes', defaultGroup: 'finance-accounting', iconName: 'History', featureId: 'invoiceRateChanges' },
  { id: '/admin/invoice-templates', defaultLabel: 'Invoice Templates', defaultHref: '/admin/invoice-templates', defaultGroup: 'finance-accounting', iconName: 'Bookmark' },
  { id: '/admin/invoices', defaultLabel: 'Invoices & Credits', defaultHref: '/admin/invoices', defaultGroup: 'finance-accounting', iconName: 'Receipt', featureId: 'invoicesAndCredits' },
  { id: '/admin/missing-fuel-surcharge', defaultLabel: 'Missing Fuel Surcharge', defaultHref: '/admin/missing-fuel-surcharge', defaultGroup: 'finance-accounting', iconName: 'Percent', featureId: 'missingFuelSurcharge' },
  { id: '/admin/invoice-pdf-requests', defaultLabel: 'Invoice PDF Approvals', defaultHref: '/admin/invoice-pdf-requests', defaultGroup: 'finance-accounting', iconName: 'ShieldCheck', featureId: 'invoicePdfRequests' },

  // Debt Management
  { id: '/admin/debt-management/overview', defaultLabel: 'Debt Overview', defaultHref: '/admin/debt-management/overview', defaultGroup: 'debt-management', iconName: 'LayoutDashboard', featureId: 'debtManagementOverview' },
  { id: '/admin/debt-management', defaultLabel: 'Debt Management & Collections', defaultHref: '/admin/debt-management', defaultGroup: 'debt-management', iconName: 'PhoneCall', featureId: 'debtManagement' },

  // Search & AI
  { id: '/account-lookup', defaultLabel: 'Universal Lookup', defaultHref: '/account-lookup', defaultGroup: 'search-ai', iconName: 'Search' },
  { id: '/ask', defaultLabel: 'Ask Prospect+', defaultHref: '/ask', defaultGroup: 'search-ai', iconName: 'Sparkles', featureId: 'askProspectPlus' },

  // Sales & CRM
  { id: '/leads/new', defaultLabel: 'New Lead', defaultHref: '/leads/new', defaultGroup: 'sales-crm', iconName: 'PlusCircle', featureId: 'newLead' },
  { id: '/leads', defaultLabel: 'Outbound Leads', defaultHref: '/leads', defaultGroup: 'sales-crm', iconName: 'Briefcase', featureId: 'outboundLeads' },
  { id: '/inbound-leads', defaultLabel: 'Inbound Leads', defaultHref: '/inbound-leads', defaultGroup: 'sales-crm', iconName: 'Inbox', featureId: 'inboundLeads' },
  { id: '/my-inbound-calls', defaultLabel: 'My Inbound Calls', defaultHref: '/my-inbound-calls', defaultGroup: 'sales-crm', iconName: 'PhoneIncoming' },
  { id: '/admin/marketing/import-leads', defaultLabel: 'Import Leads', defaultHref: '/admin/marketing/import-leads', defaultGroup: 'sales-crm', iconName: 'PlusCircle', featureId: 'importLeads' },
  { id: '/franchisee-lead-verification', defaultLabel: 'Franchisee Lead Review', defaultHref: '/franchisee-lead-verification', defaultGroup: 'sales-crm', iconName: 'UserCheck', featureId: 'franchiseeVerification' },
  { id: '/admin/in-review-leads', defaultLabel: 'In Review Leads', defaultHref: '/admin/in-review-leads', defaultGroup: 'sales-crm', iconName: 'ClipboardCheck', featureId: 'inReviewLeads' },
  { id: '/admin/mass-link-customers', defaultLabel: 'Mass Link Customers', defaultHref: '/admin/mass-link-customers', defaultGroup: 'sales-crm', iconName: 'Network' },
  { id: '/admin/all-leads', defaultLabel: 'Master Leads Directory', defaultHref: '/admin/all-leads', defaultGroup: 'sales-crm', iconName: 'Layers' },
  { id: '/admin/unassigned-leads', defaultLabel: 'Unassigned Leads', defaultHref: '/admin/unassigned-leads', defaultGroup: 'sales-crm', iconName: 'ListTodo', featureId: 'unassignedLeads' },
  { id: '/leads/archive', defaultLabel: 'Archived Leads', defaultHref: '/leads/archive', defaultGroup: 'sales-crm', iconName: 'Archive', featureId: 'archivedLeads' },
  { id: '/account-manager/overview', defaultLabel: 'AM Overview', defaultHref: '/account-manager/overview', defaultGroup: 'sales-crm', iconName: 'LayoutDashboard', featureId: 'accountManagerOverview' },
  { id: '/account-manager/pipeline', defaultLabel: 'AM Pipeline', defaultHref: '/account-manager/pipeline', defaultGroup: 'sales-crm', iconName: 'ListTodo', featureId: 'accountManagerPipeline' },
  { id: '/account-manager/escalations', defaultLabel: 'AM Escalations', defaultHref: '/account-manager/escalations', defaultGroup: 'sales-crm', iconName: 'UserCheck', featureId: 'accountManagerEscalations' },
  { id: '/multisites', defaultLabel: 'MultiSites', defaultHref: '/multisites', defaultGroup: 'sales-crm', iconName: 'Network', featureId: 'multisiteReporting' },
  { id: '/signed-customers', defaultLabel: 'Signed Customers', defaultHref: '/signed-customers', defaultGroup: 'sales-crm', iconName: 'Star', featureId: 'signedCustomers' },
  { id: '/sales-commission', defaultLabel: 'Sales Commission Signups', defaultHref: '/sales-commission', defaultGroup: 'sales-crm', iconName: 'DollarSign', featureId: 'salesCommissionSignups' },
  { id: '/lost-customers', defaultLabel: 'Lost Customers', defaultHref: '/lost-customers', defaultGroup: 'sales-crm', iconName: 'UserX', featureId: 'lostCustomers' },

  // Customer Success
  { id: '/customer-success/overview', defaultLabel: 'CS Overview', defaultHref: '/customer-success/overview', defaultGroup: 'customer-success-group', iconName: 'LayoutDashboard', featureId: 'customerSuccessOverview' },
  { id: '/customer-success/onboarding', defaultLabel: 'Onboarding Requests', defaultHref: '/customer-success/onboarding', defaultGroup: 'customer-success-group', iconName: 'CalendarCheck', featureId: 'customerSuccessOnboarding' },
  { id: '/customer-success/pipeline', defaultLabel: 'CS Pipeline', defaultHref: '/customer-success/pipeline', defaultGroup: 'customer-success-group', iconName: 'ListTodo', featureId: 'customerSuccessPipeline' },
  { id: '/customer-success/requests', defaultLabel: 'CS Requests', defaultHref: '/customer-success/requests', defaultGroup: 'customer-success-group', iconName: 'ListTodo', featureId: 'customerSuccessRequests' },
  { id: '/customer-success/churn-risk', defaultLabel: 'Churn-Risk Early Warning', defaultHref: '/customer-success/churn-risk', defaultGroup: 'customer-success-group', iconName: 'ShieldAlert' },
  { id: '/customer-success/reporting', defaultLabel: 'CS Reporting', defaultHref: '/customer-success/reporting', defaultGroup: 'analytics-reports', iconName: 'BarChart3', featureId: 'customerSuccessReporting' },
  { id: '/customer-success/cancellation-reporting', defaultLabel: 'Cancellation Reporting', defaultHref: '/customer-success/cancellation-reporting', defaultGroup: 'analytics-reports', iconName: 'TrendingDown', featureId: 'cancellationReporting' },

  // Field & Logistics
  { id: '/field-sales', defaultLabel: 'Door-to-Door', defaultHref: '/field-sales', defaultGroup: 'field-logistics', iconName: 'Briefcase', featureId: 'fieldSalesD2D' },
  { id: '/capture-visit', defaultLabel: 'Capture Visit', defaultHref: '/capture-visit', defaultGroup: 'field-logistics', iconName: 'PlusCircle', featureId: 'captureVisit' },
  { id: '/visit-notes', defaultLabel: 'Visit Notes', defaultHref: '/visit-notes', defaultGroup: 'field-logistics', iconName: 'FileText', featureId: 'visitNotes' },
  { id: '/saved-routes', defaultLabel: 'Saved Routes', defaultHref: '/saved-routes', defaultGroup: 'field-logistics', iconName: 'Save', featureId: 'savedRoutes' },
  { id: '/prospecting-areas', defaultLabel: 'Prospecting Areas', defaultHref: '/prospecting-areas', defaultGroup: 'field-logistics', iconName: 'LayoutGrid', featureId: 'prospectingAreas' },
  { id: '/field-sales/schedules', defaultLabel: 'Team Schedules', defaultHref: '/field-sales/schedules', defaultGroup: 'field-logistics', iconName: 'Clock', featureId: 'teamSchedules' },
  { id: '/completed-routes', defaultLabel: 'Completed Routes', defaultHref: '/completed-routes', defaultGroup: 'field-logistics', iconName: 'CheckCircle2', featureId: 'completedRoutes' },
  { id: '/leads/map', defaultLabel: 'Route Planner Map', defaultHref: '/leads/map', defaultGroup: 'field-logistics', iconName: 'Map', featureId: 'routesCoverage' },

  // Marketing
  { id: '/admin/marketing/lead-campaigns', defaultLabel: 'Lead Campaigns', defaultHref: '/admin/marketing/lead-campaigns', defaultGroup: 'marketing-group', iconName: 'Tag', featureId: 'marketingLeadCampaigns' },
  { id: '/admin/marketing/campaigns', defaultLabel: 'Campaigns & Queues', defaultHref: '/admin/marketing/campaigns', defaultGroup: 'marketing-group', iconName: 'Mail', featureId: 'marketingCampaigns' },
  { id: '/admin/marketing/surveys', defaultLabel: 'Surveys & Feedback', defaultHref: '/admin/marketing/surveys', defaultGroup: 'marketing-group', iconName: 'ClipboardCheck', featureId: 'marketingSurveys' },
  { id: '/admin/marketing/nurture-journeys', defaultLabel: 'Nurture Journeys', defaultHref: '/admin/marketing/nurture-journeys', defaultGroup: 'marketing-group', iconName: 'Settings', featureId: 'marketingNurtureJourneys' },
  { id: '/admin/marketing/nurture-report', defaultLabel: 'Nurture Reporting', defaultHref: '/admin/marketing/nurture-report', defaultGroup: 'marketing-group', iconName: 'BarChart2', featureId: 'marketingNurtureReport' },
  { id: '/admin/marketing', defaultLabel: 'Templates & Library', defaultHref: '/admin/marketing', defaultGroup: 'marketing-group', iconName: 'FileText', featureId: 'marketingGroup' },
  { id: '/admin/marketing/analytics', defaultLabel: 'Real-Time Analytics', defaultHref: '/admin/marketing/analytics', defaultGroup: 'marketing-group', iconName: 'BarChart3', featureId: 'marketingAnalytics' },
  { id: '/admin/marketing/lists', defaultLabel: 'Marketing Lists', defaultHref: '/admin/marketing/lists', defaultGroup: 'marketing-group', iconName: 'ListFilter', featureId: 'marketingLists' },
  { id: '/admin/marketing/suppressions', defaultLabel: 'Opt-Outs & Suppressions', defaultHref: '/admin/marketing/suppressions', defaultGroup: 'marketing-group', iconName: 'ShieldAlert', featureId: 'marketingSuppressions' },
  { id: '/admin/brand-bot', defaultLabel: 'Brand Bot', defaultHref: '/admin/brand-bot', defaultGroup: 'marketing-group', iconName: 'Settings', featureId: 'brandBot' },

  // Partners
  { id: '/lpo-leads', defaultLabel: 'Participating LPOs', defaultHref: '/lpo-leads', defaultGroup: 'partners-group', iconName: 'Building', featureId: 'lpoLeads' },
  { id: '/lpo-opportunities', defaultLabel: 'Shared Opportunities', defaultHref: '/lpo-opportunities', defaultGroup: 'partners-group', iconName: 'ArrowUpRight', featureId: 'lpoOpportunities' },
  { id: '/lpo-reporting', defaultLabel: 'LPO.Plus Reporting', defaultHref: '/lpo-reporting', defaultGroup: 'partners-group', iconName: 'BarChart3', featureId: 'lpoReporting' },

  // Products & Usage
  { id: '/scans', defaultLabel: 'Scan Events', defaultHref: '/scans', defaultGroup: 'products-usage', iconName: 'Package', featureId: 'scans' },
  { id: '/scans/parcel-insights', defaultLabel: 'Parcel Statistics', defaultHref: '/scans/parcel-insights', defaultGroup: 'products-usage', iconName: 'BarChart3', featureId: 'parcelStatistics' },
  { id: '/scans/partner-lodgements', defaultLabel: 'Partner Location Lodgements', defaultHref: '/scans/partner-lodgements', defaultGroup: 'products-usage', iconName: 'MapPin', featureId: 'partnerLodgements' },
  { id: '/scans/top-users', defaultLabel: 'Top Users', defaultHref: '/scans/top-users', defaultGroup: 'products-usage', iconName: 'Star', featureId: 'topBarcodesUsers' },
  { id: '/scans/top-users/contact-report', defaultLabel: 'Top Users Contact Report', defaultHref: '/scans/top-users/contact-report', defaultGroup: 'products-usage', iconName: 'Phone', featureId: 'topBarcodesContactReport' },

  // Service Desk
  { id: '/admin/tickets/overview', defaultLabel: 'Service Desk Overview', defaultHref: '/admin/tickets/overview', defaultGroup: 'service-desk', iconName: 'LayoutDashboard', featureId: 'serviceDeskOverview' },
  { id: '/admin/tickets', defaultLabel: 'All Tickets', defaultHref: '/admin/tickets', defaultGroup: 'service-desk', iconName: 'Ticket', featureId: 'tickets' },
  { id: '/admin/tickets/create', defaultLabel: 'Create Ticket', defaultHref: '/admin/tickets/create', defaultGroup: 'service-desk', iconName: 'PlusCircle', featureId: 'ticketsCreate' },
  { id: '/admin/tickets/extract', defaultLabel: 'Barcode & Notes Extractor', defaultHref: '/admin/tickets/extract', defaultGroup: 'service-desk', iconName: 'Barcode', featureId: 'ticketsExtract' },
  { id: '/admin/tickets/operations', defaultLabel: 'Operations Tickets', defaultHref: '/admin/tickets/operations', defaultGroup: 'service-desk', iconName: 'Settings', featureId: 'ticketsOperations' },
  { id: '/admin/tickets/it', defaultLabel: 'IT Tickets', defaultHref: '/admin/tickets/it', defaultGroup: 'service-desk', iconName: 'Laptop', featureId: 'ticketsIt' },
  { id: '/admin/tickets/archived', defaultLabel: 'Archived Tickets', defaultHref: '/admin/tickets/archived', defaultGroup: 'service-desk', iconName: 'Archive', featureId: 'ticketsArchived' },

  // Operations & History
  { id: '/operations/run-schedules', defaultLabel: 'Customer Run Schedules', defaultHref: '/operations/run-schedules', defaultGroup: 'ops-history', iconName: 'Clock', featureId: 'runSchedules' },
  { id: '/operations/training-appointments', defaultLabel: 'Franchisee Training', defaultHref: '/operations/training-appointments', defaultGroup: 'ops-history', iconName: 'CalendarCheck' },
  { id: '/appointments', defaultLabel: 'All Appointments', defaultHref: '/appointments', defaultGroup: 'ops-history', iconName: 'Calendar', featureId: 'historyAppointments' },
  { id: '/calls', defaultLabel: 'All Calls', defaultHref: '/calls', defaultGroup: 'ops-history', iconName: 'Phone', featureId: 'historyCallsTranscripts' },
  // { id: '/reports/telcode-calls', defaultLabel: 'Telcode Calls', defaultHref: '/reports/telcode-calls', defaultGroup: 'ops-history', iconName: 'PhoneCall', featureId: 'telcodeCalls' }, // Telcode disabled
  { id: '/unassigned-calls', defaultLabel: 'Unassigned Calls', defaultHref: '/unassigned-calls', defaultGroup: 'ops-history', iconName: 'HelpCircle', featureId: 'unassignedCalls' },
  { id: '/transcripts', defaultLabel: 'All Transcripts', defaultHref: '/transcripts', defaultGroup: 'ops-history', iconName: 'FileText', featureId: 'transcripts' },
  { id: '/check-ins', defaultLabel: 'Check-ins', defaultHref: '/check-ins', defaultGroup: 'ops-history', iconName: 'CheckSquare', featureId: 'checkIns' },

  // Analytics & Reports
  { id: '/report-builder', defaultLabel: 'Report Builder', defaultHref: '/report-builder', defaultGroup: 'analytics-reports', iconName: 'ListFilter', featureId: 'reportBuilder' },
  { id: '/sales-snapshot', defaultLabel: 'Sales Snapshot', defaultHref: '/sales-snapshot', defaultGroup: 'analytics-reports', iconName: 'Layers', featureId: 'salesSnapshot' },
  { id: '/reports', defaultLabel: 'Outbound Reporting', defaultHref: '/reports', defaultGroup: 'analytics-reports', iconName: 'BarChart2', featureId: 'reporting' },
  { id: '/outbound-dialer-performance', defaultLabel: 'Outbound Dialer Performance', defaultHref: '/outbound-dialer-performance', defaultGroup: 'analytics-reports', iconName: 'Users', featureId: 'outboundDialerPerformance' },
  { id: '/appointment-reporting', defaultLabel: 'Appointment Reporting', defaultHref: '/appointment-reporting', defaultGroup: 'analytics-reports', iconName: 'CalendarCheck', featureId: 'appointmentReporting' },
  { id: '/inbound-reporting', defaultLabel: 'Inbound Reporting', defaultHref: '/inbound-reporting', defaultGroup: 'analytics-reports', iconName: 'Inbox', featureId: 'inboundReporting' },
  { id: '/posthog-analytics', defaultLabel: 'PostHog Analytics', defaultHref: '/posthog-analytics', defaultGroup: 'analytics-reports', iconName: 'BarChart2', featureId: 'posthogReporting' },
  { id: '/multisite-reporting', defaultLabel: 'MultiSite Reporting', defaultHref: '/multisite-reporting', defaultGroup: 'analytics-reports', iconName: 'Network', featureId: 'multisiteReporting' },
  { id: '/localmile-trial-reporting', defaultLabel: 'LocalMile Trial Report', defaultHref: '/localmile-trial-reporting', defaultGroup: 'analytics-reports', iconName: 'Activity', featureId: 'reporting' },
  { id: '/shipmate-trial-reporting', defaultLabel: 'ShipMate Trial Report', defaultHref: '/shipmate-trial-reporting', defaultGroup: 'analytics-reports', iconName: 'Activity', featureId: 'reporting' },
  { id: '/account-manager/reports', defaultLabel: 'AM Reporting', defaultHref: '/account-manager/reports', defaultGroup: 'analytics-reports', iconName: 'BarChart3', featureId: 'amReporting' },
  { id: '/revenue-analysis', defaultLabel: 'Revenue Analysis', defaultHref: '/revenue-analysis', defaultGroup: 'analytics-reports', iconName: 'DollarSign', featureId: 'revenueAnalysis' },
  { id: '/admin/tickets/reporting', defaultLabel: 'Ticket Reporting', defaultHref: '/admin/tickets/reporting', defaultGroup: 'analytics-reports', iconName: 'BarChart2', featureId: 'ticketsReporting' },
  { id: '/scans/report', defaultLabel: 'Scan Reporting', defaultHref: '/scans/report', defaultGroup: 'analytics-reports', iconName: 'BarChart2', featureId: 'scanReporting' },
  { id: '/field-activity-report', defaultLabel: 'Field Activity Report', defaultHref: '/field-activity-report', defaultGroup: 'analytics-reports', iconName: 'BarChart3', featureId: 'fieldActivityReport' },
  { id: '/admin/deployments', defaultLabel: 'Deployment History', defaultHref: '/admin/deployments', defaultGroup: 'analytics-reports', iconName: 'MapPin', featureId: 'deploymentHistory' },

  // Network
  { id: '/admin/partner-locations', defaultLabel: 'Partner Locations', defaultHref: '/admin/partner-locations', defaultGroup: 'network-group', iconName: 'MapPin' },
  { id: '/admin/franchisees/directory', defaultLabel: 'Franchisees Directory', defaultHref: '/admin/franchisees/directory', defaultGroup: 'network-group', iconName: 'Building', featureId: 'franchisees' },
  { id: '/admin/franchisees/presales', defaultLabel: 'Territory Presales', defaultHref: '/admin/franchisees/presales', defaultGroup: 'network-group', iconName: 'Tag', featureId: 'territoryPresales' },
  { id: '/operations/franchise-prospects', defaultLabel: 'Franchise Prospects', defaultHref: '/operations/franchise-prospects', defaultGroup: 'network-group', iconName: 'UserCheck' },
  { id: '/admin/franchisees/operators', defaultLabel: 'Operators Directory', defaultHref: '/admin/franchisees/operators', defaultGroup: 'network-group', iconName: 'Users', featureId: 'operatorsDirectory' },
  { id: '/franchisee/leave-register', defaultLabel: 'Franchisee Leave Register', defaultHref: '/franchisee/leave-register', defaultGroup: 'network-group', iconName: 'CalendarOff', featureId: 'franchiseeLeaveRegister' },
  { id: '/franchisee/leave-coverage', defaultLabel: 'Leave & Coverage Tracker', defaultHref: '/franchisee/leave-coverage', defaultGroup: 'network-group', iconName: 'ShieldCheck', featureId: 'franchiseeLeaveCoverage' },
  { id: '/admin/franchisees/territory-map', defaultLabel: 'Franchisee Territory Map', defaultHref: '/admin/franchisees/territory-map', defaultGroup: 'network-group', iconName: 'Map', featureId: 'territoryMap' },
  { id: '/admin/franchisees/suburb-mapping', defaultLabel: 'Suburb & Lodgement Mapping', defaultHref: '/admin/franchisees/suburb-mapping', defaultGroup: 'network-group', iconName: 'MapPin', featureId: 'suburbMapping' },
  { id: '/franchisee/zone-pricing', defaultLabel: 'LocalMile Zone Pricing', defaultHref: '/franchisee/zone-pricing', defaultGroup: 'network-group', iconName: 'DollarSign', featureId: 'suburbMapping' },

  // Additional Built-in Routes
  { id: '/admin/accounts-enquiries', defaultLabel: 'Accounts Enquiries', defaultHref: '/admin/accounts-enquiries', defaultGroup: 'debt-management', iconName: 'Mail', featureId: 'accountsEnquiries' },
  { id: '/admin/accounts-enquiries/reporting', defaultLabel: 'Accounts Enquiries Report', defaultHref: '/admin/accounts-enquiries/reporting', defaultGroup: 'analytics-reports', iconName: 'BarChart3', featureId: 'accountsEnquiriesReporting' },
  { id: '/admin/franchisee-invoicing', defaultLabel: 'Franchisee Invoicing', defaultHref: '/admin/franchisee-invoicing', defaultGroup: 'analytics-reports', iconName: 'DollarSign' },
  { id: '/franchisee-leads', defaultLabel: 'All Leads (Franchisee)', defaultHref: '/franchisee-leads', defaultGroup: 'sales-crm', iconName: 'Briefcase' },

  // My Franchise (Franchisee)
  { id: '/franchisee-home', defaultLabel: 'Franchisee Home', defaultHref: '/franchisee-home', defaultGroup: 'my-franchise-group', iconName: 'Home' },
  { id: '/my-franchise', defaultLabel: 'My Franchise Profile', defaultHref: '/my-franchise', defaultGroup: 'my-franchise-group', iconName: 'Store' },
  { id: '/franchisee/operators', defaultLabel: 'Operators Directory', defaultHref: '/franchisee/operators', defaultGroup: 'my-franchise-group', iconName: 'Users' },
  { id: '/franchisee/update-details', defaultLabel: 'Contact & 2FA', defaultHref: '/franchisee/update-details', defaultGroup: 'my-franchise-group', iconName: 'KeyRound' },
];

export function normalizeRoleName(role?: string | null): string {
  return String(role || '').toLowerCase().replace(/_/g, ' ').trim();
}

const ROUTE_FEATURE_PREFIXES: Array<{ prefix: string; featureId: string; exact?: boolean }> = [
  { prefix: '/admin/dashboard', featureId: 'executiveDashboard' },
  { prefix: '/admin/mailbox', featureId: 'aiMailbox' },
  { prefix: '/approvals', featureId: 'approvalsCenter' },
  { prefix: '/admin/chart-of-accounts', featureId: 'accountingAndFinance' },
  { prefix: '/admin/financial-dashboard', featureId: 'accountingAndFinance' },
  { prefix: '/admin/accounting', featureId: 'accountingAndFinance' },
  { prefix: '/admin/services', featureId: 'invoicingServices' },
  { prefix: '/admin/products', featureId: 'invoicingProducts' },
  { prefix: '/admin/surcharges-fees', featureId: 'surchargesFees' },
  { prefix: '/admin/non-customer-items', featureId: 'nonCustomerItems' },
  { prefix: '/admin/customer-invoicing', featureId: 'customerInvoicing' },
  { prefix: '/admin/invoicing-completion', featureId: 'invoicingCompletion' },
  { prefix: '/admin/invoice-rate-changes', featureId: 'invoiceRateChanges' },
  { prefix: '/admin/invoices', featureId: 'invoicesAndCredits' },
  { prefix: '/admin/missing-fuel-surcharge', featureId: 'missingFuelSurcharge' },
  { prefix: '/admin/invoice-pdf-requests', featureId: 'invoicePdfRequests' },
  { prefix: '/admin/franchisee-commission', featureId: 'franchiseeCommission' },
  { prefix: '/financial-reporting', featureId: 'financialReporting' },
  { prefix: '/admin/debt-management/overview', featureId: 'debtManagementOverview' },
  { prefix: '/admin/debt-management', featureId: 'debtManagement' },
  { prefix: '/admin/accounts-enquiries/reporting', featureId: 'accountsEnquiriesReporting' },
  { prefix: '/admin/accounts-enquiries', featureId: 'accountsEnquiries' },
  { prefix: '/admin/debt-reporting', featureId: 'debtReporting' },
  { prefix: '/ask', featureId: 'askProspectPlus' },
  { prefix: '/leads/new', featureId: 'newLead' },
  { prefix: '/leads/archive', featureId: 'archivedLeads' },
  { prefix: '/leads/map', featureId: 'routesCoverage' },
  { prefix: '/leads', featureId: 'outboundLeads', exact: true },
  { prefix: '/leads/', featureId: 'leadProfile' },
  { prefix: '/companies/', featureId: 'companyProfile' },
  { prefix: '/inbound-leads', featureId: 'inboundLeads' },
  { prefix: '/admin/marketing/import-leads', featureId: 'importLeads' },
  { prefix: '/franchisee-lead-verification', featureId: 'franchiseeVerification' },
  { prefix: '/admin/in-review-leads', featureId: 'inReviewLeads' },
  { prefix: '/admin/unassigned-leads', featureId: 'unassignedLeads' },
  { prefix: '/account-manager/overview', featureId: 'accountManagerOverview' },
  { prefix: '/account-manager/pipeline', featureId: 'accountManagerPipeline' },
  { prefix: '/account-manager/escalations', featureId: 'accountManagerEscalations' },
  { prefix: '/account-manager/reports', featureId: 'amReporting' },
  { prefix: '/signed-customers', featureId: 'signedCustomers' },
  { prefix: '/lost-customers', featureId: 'lostCustomers' },
  { prefix: '/customer-success/overview', featureId: 'customerSuccessOverview' },
  { prefix: '/customer-success/onboarding', featureId: 'customerSuccessOnboarding' },
  { prefix: '/customer-success/requests', featureId: 'customerSuccessRequests' },
  { prefix: '/customer-success/reporting', featureId: 'customerSuccessReporting' },
  { prefix: '/customer-success/cancellation-reporting', featureId: 'cancellationReporting' },
  { prefix: '/customer-success', featureId: 'customerSuccessPipeline' },
  { prefix: '/field-sales/schedules', featureId: 'teamSchedules' },
  { prefix: '/field-sales', featureId: 'fieldSalesD2D' },
  { prefix: '/saved-routes', featureId: 'savedRoutes' },
  { prefix: '/prospecting-areas', featureId: 'prospectingAreas' },
  { prefix: '/completed-routes', featureId: 'completedRoutes' },
  { prefix: '/capture-visit', featureId: 'captureVisit' },
  { prefix: '/visit-notes', featureId: 'visitNotes' },
  { prefix: '/admin/marketing/lead-campaigns', featureId: 'marketingLeadCampaigns' },
  { prefix: '/admin/marketing/campaigns', featureId: 'marketingCampaigns' },
  { prefix: '/admin/marketing/surveys', featureId: 'marketingSurveys' },
  { prefix: '/admin/marketing/nurture-journeys', featureId: 'marketingNurtureJourneys' },
  { prefix: '/admin/marketing/nurture-report', featureId: 'marketingNurtureReport' },
  { prefix: '/admin/marketing/analytics', featureId: 'marketingAnalytics' },
  { prefix: '/admin/marketing/lists', featureId: 'marketingLists' },
  { prefix: '/admin/marketing/suppressions', featureId: 'marketingSuppressions' },
  { prefix: '/admin/marketing', featureId: 'marketingGroup' },
  { prefix: '/admin/brand-bot', featureId: 'brandBot' },
  { prefix: '/lpo-leads', featureId: 'lpoLeads' },
  { prefix: '/lpo-opportunities', featureId: 'lpoOpportunities' },
  { prefix: '/lpo-reporting', featureId: 'lpoReporting' },
  { prefix: '/scans/top-users/contact-report', featureId: 'topBarcodesContactReport' },
  { prefix: '/scans/top-users', featureId: 'topBarcodesUsers' },
  { prefix: '/scans/partner-lodgements', featureId: 'partnerLodgements' },
  { prefix: '/scans/report', featureId: 'scanReporting' },
  { prefix: '/scans', featureId: 'scans' },
  { prefix: '/admin/tickets/overview', featureId: 'serviceDeskOverview' },
  { prefix: '/admin/tickets/create', featureId: 'ticketsCreate' },
  { prefix: '/admin/tickets/extract', featureId: 'ticketsExtract' },
  { prefix: '/admin/tickets/operations', featureId: 'ticketsOperations' },
  { prefix: '/admin/tickets/it', featureId: 'ticketsIt' },
  { prefix: '/admin/tickets/archived', featureId: 'ticketsArchived' },
  { prefix: '/admin/tickets/reporting', featureId: 'ticketsReporting' },
  { prefix: '/admin/tickets', featureId: 'tickets' },
  { prefix: '/operations/run-schedules', featureId: 'runSchedules' },
  { prefix: '/appointments', featureId: 'historyAppointments' },
  { prefix: '/calls', featureId: 'historyCallsTranscripts' },
  { prefix: '/reports/telcode-calls', featureId: 'telcodeCalls' },
  { prefix: '/unassigned-calls', featureId: 'unassignedCalls' },
  { prefix: '/transcripts', featureId: 'transcripts' },
  { prefix: '/check-ins', featureId: 'checkIns' },
  { prefix: '/sales-snapshot', featureId: 'salesSnapshot' },
  { prefix: '/reports/missed-calls', featureId: 'missedCallsReport' },
  { prefix: '/reports', featureId: 'reporting' },
  { prefix: '/outbound-dialer-performance', featureId: 'outboundDialerPerformance' },
  { prefix: '/appointment-reporting', featureId: 'appointmentReporting' },
  { prefix: '/inbound-reporting', featureId: 'inboundReporting' },
  { prefix: '/posthog-analytics', featureId: 'posthogReporting' },
  { prefix: '/multisite-reporting', featureId: 'multisiteReporting' },
  { prefix: '/multisites', featureId: 'multisiteReporting' },
  { prefix: '/revenue-analysis', featureId: 'revenueAnalysis' },
  { prefix: '/field-activity-report', featureId: 'fieldActivityReport' },
  { prefix: '/admin/deployments', featureId: 'deploymentHistory' },
  { prefix: '/admin/franchisees/territory-map', featureId: 'territoryMap' },
  { prefix: '/admin/franchisees/presales', featureId: 'territoryPresales' },
  { prefix: '/admin/franchisees/operators', featureId: 'operatorsDirectory' },
  { prefix: '/admin/franchisees/suburb-mapping', featureId: 'suburbMapping' },
  { prefix: '/admin/franchisees', featureId: 'franchisees' },
  { prefix: '/franchisee/leave-register', featureId: 'franchiseeLeaveRegister' },
  { prefix: '/franchisee/leave-coverage', featureId: 'franchiseeLeaveCoverage' },
];

export function getFeatureIdForPath(path: string): string | null {
  if (!path) return null;
  for (const entry of ROUTE_FEATURE_PREFIXES) {
    if (entry.exact ? path === entry.prefix : (path === entry.prefix || path.startsWith(entry.prefix + '/'))) {
      return entry.featureId;
    }
  }
  return null;
}

export type MenuVisibilityResolution = 'show' | 'hide' | 'default';

export function resolveMenuItemVisibility(
  rule: {
    hidden?: boolean;
    roles?: string[];
    visibleToRoles?: string[];
    hiddenForRoles?: string[];
    visibleToUsers?: string[];
    hiddenForUsers?: string[];
  } | undefined,
  userUid?: string | null,
  activeRole?: string | null,
  isAdminOrSuper?: boolean
): MenuVisibilityResolution {
  if (!rule) return 'default';
  if (rule.hidden) return 'hide';

  if (userUid) {
    if (Array.isArray(rule.hiddenForUsers) && rule.hiddenForUsers.includes(userUid)) {
      return 'hide';
    }
    if (Array.isArray(rule.visibleToUsers) && rule.visibleToUsers.includes(userUid)) {
      return 'show';
    }
  }

  const roleNorm = normalizeRoleName(activeRole);
  if (roleNorm) {
    if (Array.isArray(rule.hiddenForRoles) && rule.hiddenForRoles.some((r) => normalizeRoleName(r) === roleNorm)) {
      return 'hide';
    }
    const allowedRoles = rule.visibleToRoles ?? rule.roles;
    if (Array.isArray(allowedRoles) && allowedRoles.length > 0 && !isAdminOrSuper) {
      return allowedRoles.some((r) => normalizeRoleName(r) === roleNorm) ? 'show' : 'hide';
    }
    if (Array.isArray(rule.visibleToRoles) && rule.visibleToRoles.some((r) => normalizeRoleName(r) === roleNorm)) {
      return 'show';
    }
  }

  return 'default';
}

export interface ButtonFeatureDefinition {
  id: string;
  label: string;
  category: string;
  page: 'Lead Profile' | 'Company Profile' | 'Lead & Company Profile';
  description: string;
}

export const APP_BUTTONS: ButtonFeatureDefinition[] = [
  // Header & Top Bar
  {
    id: 'btnLeadMerge',
    label: 'Merge Lead',
    category: 'Header & Top Bar',
    page: 'Lead Profile',
    description: 'Merge duplicate lead records into another lead or company',
  },
  {
    id: 'btnLeadEditProfile',
    label: 'Edit Profile',
    category: 'Header & Top Bar',
    page: 'Lead & Company Profile',
    description: 'Open the Edit Lead / Company Profile dialog',
  },
  {
    id: 'btnCompleteReSign',
    label: 'Complete Re-sign (Mark as Signed)',
    category: 'Header & Top Bar',
    page: 'Company Profile',
    description: 'Mark a Quote Accepted company re-sign back to Signed',
  },

  // Sales & Deals
  {
    id: 'btnLeadSaleDeals',
    label: 'Sale Deals Menu',
    category: 'Sales & Deals',
    page: 'Lead Profile',
    description: 'Access the Sale Deals dropdown (Quote, Signup, Free Trials, Stop Trial)',
  },
  {
    id: 'btnLeadQuoteAndSignup',
    label: 'Quote & Signup',
    category: 'Sales & Deals',
    page: 'Lead Profile',
    description: 'Send Quote or initiate Signup inside Sale Deals',
  },
  {
    id: 'btnSendMultisiteEmail',
    label: 'Send Email (MultiSite)',
    category: 'Sales & Deals',
    page: 'Lead & Company Profile',
    description: 'Send MultiSite email from the header or Quick Actions',
  },
  {
    id: 'btnResellSendQuote',
    label: 'Resell / Send New Quote',
    category: 'Sales & Deals',
    page: 'Company Profile',
    description: 'Send a new Resell quote to a signed customer',
  },
  {
    id: 'btnNotifyAmUpsell',
    label: 'Notify AM for Upsell / Resell',
    category: 'Sales & Deals',
    page: 'Company Profile',
    description: 'Notify the assigned Account Manager of an upsell or resell opportunity',
  },

  // Quick Actions — Billing & Requests
  {
    id: 'btnCreateCustomerInvoice',
    label: 'Create Customer Invoice',
    category: 'Quick Actions — Billing & Requests',
    page: 'Company Profile',
    description: 'Create a customer invoice from the Company Profile or Invoices tab',
  },
  {
    id: 'btnOrganiseOnboarding',
    label: 'Organise Onboarding Request',
    category: 'Quick Actions — Billing & Requests',
    page: 'Company Profile',
    description: 'Submit an onboarding request for a signed customer',
  },
  {
    id: 'btnLogAccountsEnquiry',
    label: 'Log Accounts Enquiry',
    category: 'Quick Actions — Billing & Requests',
    page: 'Company Profile',
    description: 'Log an accounts/billing enquiry from the Company Profile',
  },
  {
    id: 'btnRequestServiceChange',
    label: 'Request Service Change',
    category: 'Quick Actions — Billing & Requests',
    page: 'Company Profile',
    description: 'Open or manage a customer service change request',
  },
  {
    id: 'btnRequestCancellation',
    label: 'Request Cancellation',
    category: 'Quick Actions — Billing & Requests',
    page: 'Company Profile',
    description: 'Submit a customer cancellation request',
  },
  {
    id: 'btnCancelCustomerDirectly',
    label: 'Cancel Customer Directly',
    category: 'Quick Actions — Billing & Requests',
    page: 'Company Profile',
    description: 'Immediately cancel a signed customer without approval workflow',
  },

  // Quick Actions — Activity & Notes
  {
    id: 'btnLogOutcomeCall',
    label: 'Log Outcome / Call',
    category: 'Quick Actions — Activity & Notes',
    page: 'Lead Profile',
    description: 'Log a call or outbound lead outcome',
  },
  {
    id: 'btnLogNote',
    label: 'Log a Note',
    category: 'Quick Actions — Activity & Notes',
    page: 'Lead & Company Profile',
    description: 'Add a note to the lead or company timeline',
  },
  {
    id: 'btnScheduleAppointment',
    label: 'Schedule Appointment',
    category: 'Quick Actions — Activity & Notes',
    page: 'Lead Profile',
    description: 'Schedule an Account Manager appointment for the lead',
  },

  // LocalMile & ShipMate
  {
    id: 'btnGrantLocalMile',
    label: 'Grant LocalMile Access',
    category: 'LocalMile & ShipMate',
    page: 'Lead & Company Profile',
    description: 'Grant LocalMile portal access or start a LocalMile trial',
  },
  {
    id: 'btnReactivateLocalMile',
    label: 'Reactivate in LocalMile',
    category: 'LocalMile & ShipMate',
    page: 'Lead & Company Profile',
    description: 'Reactivate a cancelled LocalMile customer account',
  },
  {
    id: 'btnStopFreeTrial',
    label: 'Stop Free Trial (LocalMile / ShipMate)',
    category: 'LocalMile & ShipMate',
    page: 'Lead & Company Profile',
    description: 'Stop an active LocalMile or ShipMate free trial',
  },
  {
    id: 'btnDeactivateLocalMile',
    label: 'Deactivate LocalMile',
    category: 'LocalMile & ShipMate',
    page: 'Lead & Company Profile',
    description: 'Deactivate LocalMile access for a customer',
  },
  {
    id: 'btnTransferLocalMile',
    label: 'Transfer from Prior Account (LocalMile)',
    category: 'LocalMile & ShipMate',
    page: 'Lead & Company Profile',
    description: 'Transfer LocalMile account data from a prior account',
  },
  {
    id: 'btnGrantShipMate',
    label: 'Grant ShipMate Access / Trial',
    category: 'LocalMile & ShipMate',
    page: 'Lead & Company Profile',
    description: 'Start a ShipMate trial or grant ShipMate contact access',
  },

  // Bucket & Ownership
  {
    id: 'btnChangeBucket',
    label: 'Change Bucket',
    category: 'Bucket & Ownership',
    page: 'Lead & Company Profile',
    description: 'Move a lead or company between pipeline buckets',
  },
  {
    id: 'btnReassignLead',
    label: 'Reassign Account Manager',
    category: 'Bucket & Ownership',
    page: 'Lead & Company Profile',
    description: 'Assign or reassign the Account Manager on a lead or company',
  },
  {
    id: 'btnRequestLeadAssignment',
    label: 'Request Lead Assignment',
    category: 'Bucket & Ownership',
    page: 'Lead Profile',
    description: 'Request Sales Management to assign a lead to the user',
  },
  {
    id: 'btnAddToMarketingList',
    label: 'Add to Marketing List',
    category: 'Bucket & Ownership',
    page: 'Lead & Company Profile',
    description: 'Add the lead or company to a marketing list',
  },

  // Profile, Address & Franchisee
  {
    id: 'btnEditSignedAddress',
    label: 'Edit Signed Customer Address',
    category: 'Profile, Address & Franchisee',
    page: 'Company Profile',
    description: 'Edit physical, postal, or billing addresses on a signed customer',
  },
  {
    id: 'btnChangeFranchisee',
    label: 'Change Franchisee',
    category: 'Profile, Address & Franchisee',
    page: 'Lead & Company Profile',
    description: 'Change the assigned franchisee (strictly admin-only for signed customers)',
  },
  {
    id: 'btnManageInvoicingRules',
    label: 'Manage Company Invoicing Rules',
    category: 'Profile, Address & Franchisee',
    page: 'Company Profile',
    description: 'Edit fuel surcharge and company-level invoicing rules',
  },
  {
    id: 'btnManageRtaStatus',
    label: 'Manage RTA Customer Status',
    category: 'Profile, Address & Franchisee',
    page: 'Company Profile',
    description: 'Directly activate or deactivate RTA customer status',
  },
  {
    id: 'btnEmailAleyna',
    label: 'Email Aleyna (Edit Site / Delete Lead)',
    category: 'Profile, Address & Franchisee',
    page: 'Lead & Company Profile',
    description: 'Franchisee action buttons to email Aleyna for site edits or lead deletion',
  },

  // Admin, LPO & NetSuite
  {
    id: 'btnPushToLpoPlus',
    label: 'Push to LPO.Plus',
    category: 'Admin, LPO & NetSuite',
    page: 'Lead Profile',
    description: 'Push or toggle lead as an LPO.Plus opportunity',
  },
  {
    id: 'btnSyncLpoNetSuite',
    label: 'Sync NetSuite (LPO Hierarchy)',
    category: 'Admin, LPO & NetSuite',
    page: 'Lead Profile',
    description: 'Sync LPO parent/child lead hierarchy to NetSuite',
  },
  {
    id: 'btnReprocessNetSuite1900',
    label: 'Reprocess Quote / Signup (API 1900)',
    category: 'Admin, LPO & NetSuite',
    page: 'Lead & Company Profile',
    description: 'Reprocess NetSuite API 1900 quote or signup payload',
  },
  {
    id: 'btnReprocessNetSuiteCancellation',
    label: 'Reprocess Cancellation (API 2514)',
    category: 'Admin, LPO & NetSuite',
    page: 'Lead & Company Profile',
    description: 'Reprocess NetSuite API 2514 cancellation / Customer - Lost payload',
  },
  {
    id: 'btnResendSignupConfirmation',
    label: 'Resend Signup Confirmation',
    category: 'Admin, LPO & NetSuite',
    page: 'Company Profile',
    description: 'Resend the signup confirmation email for a signed customer',
  },

  // Communications
  {
    id: 'btnCallAircall',
    label: 'Initiate Call (8x8 Work / Dialpad)',
    category: 'Communications',
    page: 'Lead & Company Profile',
    description: 'Click-to-call button next to phone numbers',
  },
  {
    id: 'btnSendSms',
    label: 'Send SMS',
    category: 'Communications',
    page: 'Lead & Company Profile',
    description: 'Send SMS button next to phone numbers',
  },
];
