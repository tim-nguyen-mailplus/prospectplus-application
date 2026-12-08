import type {
  CriteriaOperator,
  ReportCollectionSchema,
  ReportFieldType,
} from './report-builder-types';
import { SUPER_ADMIN_UIDS } from './constants';

/**
 * Curated Firestore collections & collectionGroup subcollections exposed in the
 * NetSuite-style Report Builder. Each entry maps to a featureId in `use-permissions.tsx`
 * (`roleAccessMatrix` + per-user overrides) so users can only report on data they
 * already have access to.
 */
export const REPORT_COLLECTION_REGISTRY: ReportCollectionSchema[] = [
  {
    key: 'companies',
    label: 'Companies (Signed Customers)',
    description: 'Signed customer accounts, MRR, fuel surcharge rates, franchisee assignments, and status.',
    firestoreCollection: 'companies',
    isCollectionGroup: false,
    pathDisplay: 'companies',
    featureId: 'companyProfile',
    franchiseeField: 'franchisee',
    defaultSortField: 'companyName',
    defaultSortDirection: 'asc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'abn', label: 'ABN', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'status', label: 'Account Status', type: 'string', queryable: true, enumValues: ['Active', 'Signed', 'Cancelled', 'Suspended', 'Pending'] },
      { key: 'accountType', label: 'Account Type', type: 'string', queryable: true },
      { key: 'state', label: 'State', type: 'string', path: 'state', fallbackPaths: ['address.state'], queryable: true, enumValues: ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'] },
      { key: 'suburb', label: 'Suburb', type: 'string', path: 'suburb', fallbackPaths: ['address.suburb'], queryable: true },
      { key: 'postcode', label: 'Postcode', type: 'string', path: 'postcode', fallbackPaths: ['address.postcode'], queryable: true },
      { key: 'mrr', label: 'MRR ($)', type: 'currency', fallbackPaths: ['monthlyRate', 'totalMonthlyRate'], queryable: true },
      { key: 'fuelSurchargeRate', label: 'Fuel Surcharge Rate (%)', type: 'number', fallbackPaths: ['fuelSurchargePercent'], queryable: true },
      { key: 'accountManagerAssigned', label: 'Account Manager', type: 'string', fallbackPaths: ['accountManagerName', 'accountManager'], queryable: true },
      { key: 'netsuiteId', label: 'NetSuite ID', type: 'string', fallbackPaths: ['internalid', 'internalId', 'netsuiteCustomerId', 'entityId'], queryable: true },
      { key: 'signedDate', label: 'Signed Date', type: 'date', fallbackPaths: ['customerSignedDate'], queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', fallbackPaths: ['createdDate', 'dateCreated'], queryable: true },
    ],
  },
  {
    key: 'invoices',
    label: 'Customer Invoices',
    description: 'Monthly customer invoices across all companies (subcollection group).',
    firestoreCollection: 'invoices',
    isCollectionGroup: true,
    pathDisplay: 'companies/{companyId}/invoices',
    featureId: 'customerInvoicing',
    franchiseeField: 'franchisee',
    defaultSortField: 'issueDate',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'invoiceNumber', label: 'Invoice Number', type: 'string', queryable: true },
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'status', label: 'Invoice Status', type: 'string', queryable: true, enumValues: ['Draft', 'Issued', 'Paid', 'Overdue', 'Void', 'Credit Applied'] },
      { key: 'billingMonth', label: 'Billing Month', type: 'string', queryable: true },
      { key: 'state', label: 'State', type: 'string', queryable: true },
      { key: 'subTotal', label: 'SubTotal (Ex GST)', type: 'currency', queryable: true },
      { key: 'taxTotal', label: 'GST Amount', type: 'currency', queryable: true },
      { key: 'totalAmount', label: 'Total (Inc GST)', type: 'currency', queryable: true },
      { key: 'amountPaid', label: 'Amount Paid', type: 'currency', queryable: true },
      { key: 'balanceDue', label: 'Balance Due', type: 'currency', queryable: true },
      { key: 'fuelSurchargeAmount', label: 'Fuel Surcharge ($)', type: 'currency', queryable: true },
      { key: 'issueDate', label: 'Issue Date', type: 'date', queryable: true },
      { key: 'dueDate', label: 'Due Date', type: 'date', queryable: true },
      { key: 'paidDate', label: 'Paid Date', type: 'date', queryable: true },
    ],
  },
  {
    key: 'leads',
    label: 'Leads & Prospects',
    description: 'Outbound and inbound sales leads, pipeline status, and assigned reps.',
    firestoreCollection: 'leads',
    isCollectionGroup: false,
    pathDisplay: 'leads',
    featureId: 'outboundLeads',
    franchiseeField: 'franchisee',
    defaultSortField: 'createdAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'contactName', label: 'Contact Name', type: 'string', queryable: true },
      { key: 'email', label: 'Email', type: 'string', queryable: true },
      { key: 'phone', label: 'Phone', type: 'string', queryable: true },
      { key: 'status', label: 'Lead Status', type: 'string', queryable: true },
      { key: 'leadSource', label: 'Lead Source', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'assignedToName', label: 'Assigned Rep', type: 'string', queryable: true },
      { key: 'state', label: 'State', type: 'string', queryable: true },
      { key: 'suburb', label: 'Suburb', type: 'string', queryable: true },
      { key: 'postcode', label: 'Postcode', type: 'string', queryable: true },
      { key: 'estimatedMonthlyValue', label: 'Est. Monthly Value ($)', type: 'currency', queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
      { key: 'lastContactedAt', label: 'Last Contacted', type: 'date', queryable: true },
    ],
  },
  {
    key: 'lead_notes',
    label: 'Lead Notes',
    description: 'Activity notes captured on lead records (subcollection group).',
    firestoreCollection: 'notes',
    isCollectionGroup: true,
    pathDisplay: 'leads/{leadId}/notes',
    featureId: 'historyAppointments',
    defaultSortField: 'createdAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'authorName', label: 'Author', type: 'string', queryable: true },
      { key: 'category', label: 'Category', type: 'string', queryable: true },
      { key: 'content', label: 'Note Content', type: 'string', queryable: false },
      { key: 'leadId', label: 'Lead ID', type: 'string', queryable: true },
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
    ],
  },
  {
    key: 'appointments',
    label: 'Lead Appointments',
    description: 'Booked sales appointments and outcomes (subcollection group).',
    firestoreCollection: 'appointments',
    isCollectionGroup: true,
    pathDisplay: 'leads/{leadId}/appointments',
    featureId: 'appointmentReporting',
    franchiseeField: 'franchisee',
    defaultSortField: 'appointmentDate',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'status', label: 'Appointment Status', type: 'string', queryable: true },
      { key: 'outcome', label: 'Outcome', type: 'string', queryable: true },
      { key: 'assignedRepName', label: 'Assigned Rep', type: 'string', queryable: true },
      { key: 'bookedByName', label: 'Booked By', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'appointmentDate', label: 'Appointment Date', type: 'date', queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
    ],
  },
  {
    key: 'franchisees',
    label: 'Franchisees Directory',
    description: 'Franchise territories, commission rates, and activated services.',
    firestoreCollection: 'franchisees',
    isCollectionGroup: false,
    pathDisplay: 'franchisees',
    featureId: 'franchisees',
    defaultSortField: 'name',
    defaultSortDirection: 'asc',
    fields: [
      { key: 'internalId', label: 'Franchisee ID', type: 'string', queryable: true },
      { key: 'name', label: 'Franchisee Name', type: 'string', queryable: true },
      { key: 'mainContact', label: 'Main Contact', type: 'string', queryable: true },
      { key: 'email', label: 'Email', type: 'string', queryable: true },
      { key: 'mobile', label: 'Mobile', type: 'string', queryable: true },
      { key: 'state', label: 'State', type: 'string', queryable: true },
      { key: 'commissionRate', label: 'Commission Rate (%)', type: 'number', queryable: true },
      { key: 'isCompanyOwned', label: 'Company Owned', type: 'boolean', queryable: true },
      { key: 'mpExpressActivated', label: 'MP Express Activated', type: 'boolean', queryable: true },
      { key: 'mpStarTrackActivated', label: 'StarTrack Activated', type: 'boolean', queryable: true },
      { key: 'salesRepAssigned', label: 'Sales Rep Assigned', type: 'string', queryable: true },
    ],
  },
  {
    key: 'cs_requests',
    label: 'Customer Success Requests',
    description: 'Cancellations, service changes, and fuel surcharge retention requests.',
    firestoreCollection: 'cs_requests',
    isCollectionGroup: false,
    pathDisplay: 'cs_requests',
    featureId: 'customerSuccessPipeline',
    franchiseeField: 'franchisee',
    defaultSortField: 'requestedAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'requestType', label: 'Request Type', type: 'string', queryable: true, enumValues: ['cancellation', 'service_change', 'fuel_surcharge'] },
      { key: 'status', label: 'Status', type: 'string', queryable: true, enumValues: ['Pending', 'Saved', 'Cancelled', 'Service Change Processed', 'Dismissed'] },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'requestedBy', label: 'Requested By', type: 'string', queryable: true },
      { key: 'source', label: 'Source', type: 'string', queryable: true },
      { key: 'currentMrr', label: 'Current MRR ($)', type: 'currency', queryable: true },
      { key: 'newMrr', label: 'New MRR ($)', type: 'currency', queryable: true },
      { key: 'reason', label: 'Reason', type: 'string', queryable: true },
      { key: 'requestedAt', label: 'Requested Date', type: 'date', queryable: true },
    ],
  },
  {
    key: 'accounts_enquiries',
    label: 'Accounts Enquiries',
    description: 'Finance & CS parallel-track billing enquiries and resolution metrics.',
    firestoreCollection: 'accounts_enquiries',
    isCollectionGroup: false,
    pathDisplay: 'accounts_enquiries',
    featureId: 'accountsEnquiriesReporting',
    franchiseeField: 'franchisee',
    defaultSortField: 'createdAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'enquiryType', label: 'Enquiry Type', type: 'string', queryable: true },
      { key: 'status', label: 'Status', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'straightToSarah', label: 'Straight To CS', type: 'boolean', queryable: true },
      { key: 'aveInvValueExFuelGst', label: 'Avg Invoice Value ($)', type: 'currency', queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
      { key: 'closedAt', label: 'Closed At', type: 'date', queryable: true },
    ],
  },
  {
    key: 'visitnotes',
    label: 'Field Visit Notes',
    description: 'Door-to-door field sales visit logs and outcomes.',
    firestoreCollection: 'visitnotes',
    isCollectionGroup: false,
    pathDisplay: 'visitnotes',
    featureId: 'visitNotes',
    franchiseeField: 'franchisee',
    defaultSortField: 'createdAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'capturedByName', label: 'Captured By', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'outcome', label: 'Outcome', type: 'string', queryable: true },
      { key: 'suburb', label: 'Suburb', type: 'string', queryable: true },
      { key: 'notes', label: 'Notes', type: 'string', queryable: false },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
    ],
  },
  {
    key: 'upsells',
    label: 'Customer Upsells',
    description: 'Additional services sold to existing signed customers.',
    firestoreCollection: 'upsells',
    isCollectionGroup: false,
    pathDisplay: 'upsells',
    featureId: 'signedCustomers',
    franchiseeField: 'franchisee',
    defaultSortField: 'createdAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'companyName', label: 'Company Name', type: 'string', queryable: true },
      { key: 'franchisee', label: 'Franchisee', type: 'string', queryable: true },
      { key: 'serviceName', label: 'Service Name', type: 'string', queryable: true },
      { key: 'value', label: 'Value ($)', type: 'currency', queryable: true },
      { key: 'createdByName', label: 'Created By', type: 'string', queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
    ],
  },
  {
    key: 'tickets',
    label: 'Support Tickets',
    description: 'Internal and customer support tickets, priorities, and resolution status.',
    firestoreCollection: 'tickets',
    isCollectionGroup: false,
    pathDisplay: 'tickets',
    featureId: 'tickets',
    defaultSortField: 'createdAt',
    defaultSortDirection: 'desc',
    fields: [
      { key: 'subject', label: 'Subject', type: 'string', queryable: true },
      { key: 'category', label: 'Category', type: 'string', queryable: true },
      { key: 'status', label: 'Status', type: 'string', queryable: true },
      { key: 'priority', label: 'Priority', type: 'string', queryable: true },
      { key: 'assignedToName', label: 'Assigned To', type: 'string', queryable: true },
      { key: 'createdByName', label: 'Created By', type: 'string', queryable: true },
      { key: 'createdAt', label: 'Created At', type: 'date', queryable: true },
    ],
  },
];

export function getCollectionSchema(collectionKey: string): ReportCollectionSchema | undefined {
  return REPORT_COLLECTION_REGISTRY.find((c) => c.key === collectionKey);
}

function normalizeRole(role?: string | null): string {
  return String(role || '').trim().toLowerCase();
}

export function isSuperAdminRoleOrUid(uid?: string | null, roles: string[] = []): boolean {
  if (uid && SUPER_ADMIN_UIDS.includes(uid)) return true;
  return roles.some((r) => {
    const norm = normalizeRole(r);
    return norm === 'admin' || norm === 'superadmin' || norm === 'super user';
  });
}

/**
 * Evaluates whether a single role has access to a featureId in roleAccessMatrix.
 */
export function canRoleAccessFeature(
  role: string,
  featureId: string,
  roleAccessMatrix: Record<string, string[]>
): boolean {
  const norm = normalizeRole(role);
  if (!norm) return false;
  if (norm === 'admin' || norm === 'superadmin' || norm === 'super user') return true;
  const allowed = roleAccessMatrix[featureId];
  if (!Array.isArray(allowed)) return false;
  return allowed.some((r) => normalizeRole(r) === norm);
}

/**
 * Evaluates whether a single role has access to a given collectionKey.
 */
export function canRoleAccessCollection(
  role: string,
  collectionKey: string,
  roleAccessMatrix: Record<string, string[]>
): boolean {
  const schema = getCollectionSchema(collectionKey);
  if (!schema) return false;
  return canRoleAccessFeature(role, schema.featureId, roleAccessMatrix);
}

/**
 * Evaluates whether a user (with uid, roles, and optional userOverrides) can access
 * a given collectionKey based on its mapped featureId.
 */
export function canUserAccessCollection(params: {
  uid?: string | null;
  roles: string[];
  userOverride?: { grant?: string[]; deny?: string[] } | null;
  roleAccessMatrix: Record<string, string[]>;
  collectionKey: string;
}): boolean {
  const schema = getCollectionSchema(params.collectionKey);
  if (!schema) return false;

  if (isSuperAdminRoleOrUid(params.uid, params.roles)) {
    return true;
  }

  const deny = params.userOverride?.deny || [];
  if (deny.includes(schema.featureId)) {
    return false;
  }

  const grant = params.userOverride?.grant || [];
  if (grant.includes(schema.featureId)) {
    return true;
  }

  return params.roles.some((r) =>
    canRoleAccessFeature(r, schema.featureId, params.roleAccessMatrix)
  );
}

export function getAccessibleCollectionsForUser(params: {
  uid?: string | null;
  roles: string[];
  userOverride?: { grant?: string[]; deny?: string[] } | null;
  roleAccessMatrix: Record<string, string[]>;
}): ReportCollectionSchema[] {
  return REPORT_COLLECTION_REGISTRY.filter((col) =>
    canUserAccessCollection({ ...params, collectionKey: col.key })
  );
}

export function getOperatorsForFieldType(type: ReportFieldType): Array<{
  value: CriteriaOperator;
  label: string;
  requiresValue: boolean;
  requiresSecondValue?: boolean;
}> {
  switch (type) {
    case 'number':
    case 'currency':
      return [
        { value: 'equals', label: 'Equals (=)', requiresValue: true },
        { value: 'not_equals', label: 'Not Equals (≠)', requiresValue: true },
        { value: 'gt', label: 'Greater Than (>)', requiresValue: true },
        { value: 'gte', label: 'Greater or Equal (≥)', requiresValue: true },
        { value: 'lt', label: 'Less Than (<)', requiresValue: true },
        { value: 'lte', label: 'Less or Equal (≤)', requiresValue: true },
        { value: 'between', label: 'Between', requiresValue: true, requiresSecondValue: true },
        { value: 'is_empty', label: 'Is Empty', requiresValue: false },
        { value: 'is_not_empty', label: 'Is Not Empty', requiresValue: false },
      ];
    case 'date':
      return [
        { value: 'date_preset', label: 'Date Preset', requiresValue: true },
        { value: 'equals', label: 'On Date', requiresValue: true },
        { value: 'gt', label: 'After', requiresValue: true },
        { value: 'gte', label: 'On or After', requiresValue: true },
        { value: 'lt', label: 'Before', requiresValue: true },
        { value: 'lte', label: 'On or Before', requiresValue: true },
        { value: 'between', label: 'Between Dates', requiresValue: true, requiresSecondValue: true },
        { value: 'is_empty', label: 'Is Empty', requiresValue: false },
        { value: 'is_not_empty', label: 'Is Not Empty', requiresValue: false },
      ];
    case 'boolean':
      return [
        { value: 'equals', label: 'Is', requiresValue: true },
        { value: 'is_empty', label: 'Is Empty', requiresValue: false },
        { value: 'is_not_empty', label: 'Is Not Empty', requiresValue: false },
      ];
    case 'array':
      return [
        { value: 'contains', label: 'Includes', requiresValue: true },
        { value: 'not_contains', label: 'Does Not Include', requiresValue: true },
        { value: 'is_empty', label: 'Is Empty', requiresValue: false },
        { value: 'is_not_empty', label: 'Is Not Empty', requiresValue: false },
      ];
    case 'string':
    default:
      return [
        { value: 'equals', label: 'Equals', requiresValue: true },
        { value: 'not_equals', label: 'Not Equals', requiresValue: true },
        { value: 'contains', label: 'Contains', requiresValue: true },
        { value: 'not_contains', label: 'Does Not Contain', requiresValue: true },
        { value: 'starts_with', label: 'Starts With', requiresValue: true },
        { value: 'in', label: 'Is Any Of (comma-sep)', requiresValue: true },
        { value: 'is_empty', label: 'Is Empty', requiresValue: false },
        { value: 'is_not_empty', label: 'Is Not Empty', requiresValue: false },
      ];
  }
}
