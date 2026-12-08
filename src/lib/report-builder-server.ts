import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import {
  evaluateCriteriaGroup,
  evaluateCriteriaRule,
  executeReportPipeline,
  getFieldValue,
  serializeReportToCsv,
} from '@/lib/report-builder-engine';
import {
  canRoleAccessCollection,
  canUserAccessCollection,
  getCollectionSchema,
  isSuperAdminRoleOrUid,
} from '@/lib/report-builder-registry';
import type {
  AudienceRoleOption,
  AudienceUserOption,
  CriteriaGroup,
  ReportAudience,
  ReportCollectionSchema,
  ReportFieldSchema,
  ReportFieldType,
  ReportRunResult,
  RuntimeFilterValue,
  SavedReportDefinition,
} from '@/lib/report-builder-types';

const db = getFirestore(adminApp);
const BATCH_SIZE = 2000;
const DEFAULT_MAX_SCAN_DOCS = 25000;

/**
 * Fallback role access matrix for the 11 curated Report Builder collections,
 * mirroring DEFAULT_ROLE_ACCESS in `src/hooks/use-permissions.tsx`.
 * Live overrides from `settings/roleAccessMatrix` always take precedence.
 */
const FALLBACK_COLLECTION_ROLE_ACCESS: Record<string, string[]> = {
  companyProfile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Franchisee', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user',
  ],
  customerInvoicing: ['admin', 'superadmin', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager', 'finance', 'debt management', 'finance manager'],
  outboundLeads: ['user', 'Outbound Admin', 'Lead Gen', 'Lead Gen Admin', 'Franchisee', 'Sales Manager', 'Marketing Specialist'],
  historyAppointments: ['Marketing Manager', 'Marketing Specialist', 'user', 'Outbound Admin', 'Lead Gen Admin', 'Dashback', 'Account Managers', 'Account Manager', 'account managers'],
  appointmentReporting: ['admin', 'superadmin', 'super user', 'Sales Manager', 'Outbound Admin', 'Marketing Specialist'],
  franchisees: ['Account Managers', 'Account Manager', 'account managers', 'dialers', 'Dialer', 'Marketing Manager', 'Marketing Specialist', 'Customer Success', 'customer success', 'customer_success', 'Customer Service', 'customer service', 'customer_service', 'Sales Manager', 'Operations', 'operations'],
  customerSuccessPipeline: ['Customer Success', 'Marketing Manager'],
  accountsEnquiriesReporting: ['admin', 'superadmin', 'super user', 'Finance Manager', 'Finanace Manager', 'Customer Success', 'Marketing Manager', 'Sales Manager'],
  visitNotes: ['Lead Gen', 'Lead Gen Admin', 'Field Sales', 'Field Sales Admin', 'Dashback', 'Sales Manager', 'Marketing Specialist'],
  signedCustomers: ['Marketing Manager', 'Marketing Specialist', 'Lead Gen Admin', 'Franchisee', 'Account Managers', 'Account Manager', 'account managers', 'Customer Success', 'Sales Manager', 'Customer Service', 'Operations', 'operations', 'Operations Manager', 'operations manager'],
  tickets: ['superadmin', 'Customer Service', 'Marketing Manager', 'Marketing Specialist', 'Customer Success', 'customer success', 'customer_success'],
};

export interface ServerAccessContext {
  uid: string;
  email: string;
  displayName: string;
  roles: string[];
  activeRole: string;
  isFranchisee: boolean;
  franchiseeName: string | null;
  userOverride: { grant?: string[]; deny?: string[] } | null;
  roleAccessMatrix: Record<string, string[]>;
}

export async function getServerRoleAccessMatrix(): Promise<Record<string, string[]>> {
  const merged: Record<string, string[]> = { ...FALLBACK_COLLECTION_ROLE_ACCESS };
  try {
    const snap = await db.collection('settings').doc('roleAccessMatrix').get();
    if (snap.exists) {
      const data = snap.data() || {};
      const features = (data.features || data) as Record<string, unknown>;
      for (const [key, val] of Object.entries(features)) {
        if (Array.isArray(val)) {
          merged[key] = val.map((r) => String(r));
        }
      }
    }
  } catch (err) {
    console.warn('[Report Builder] Failed reading settings/roleAccessMatrix:', err);
  }
  return merged;
}

export async function getUserEffectiveAccessContext(
  uid: string,
  userProfile: Record<string, any> = {}
): Promise<ServerAccessContext> {
  const roleAccessMatrix = await getServerRoleAccessMatrix();

  const rolesSet = new Set<string>();
  if (userProfile.activeRole) rolesSet.add(String(userProfile.activeRole));
  if (userProfile.defaultRole) rolesSet.add(String(userProfile.defaultRole));
  if (userProfile.role) rolesSet.add(String(userProfile.role));
  if (Array.isArray(userProfile.assignedRoles)) {
    for (const r of userProfile.assignedRoles) {
      if (r) rolesSet.add(String(r));
    }
  }
  const roles = Array.from(rolesSet);
  const activeRole = String(userProfile.activeRole || userProfile.defaultRole || userProfile.role || roles[0] || '');
  const isFranchisee =
    activeRole.trim().toLowerCase() === 'franchisee' &&
    !isSuperAdminRoleOrUid(uid, roles);

  let userOverride: { grant?: string[]; deny?: string[] } | null = null;
  try {
    const overrideSnap = await db.collection('settings').doc('userAccessOverrides').get();
    if (overrideSnap.exists) {
      const overridesMap = overrideSnap.data()?.overrides || overrideSnap.data() || {};
      if (overridesMap[uid]) {
        userOverride = overridesMap[uid];
      }
    }
  } catch (err) {
    console.warn('[Report Builder] Failed reading userAccessOverrides:', err);
  }

  return {
    uid,
    email: String(userProfile.email || ''),
    displayName: String(userProfile.displayName || userProfile.name || userProfile.email || 'User'),
    roles,
    activeRole,
    isFranchisee,
    franchiseeName: userProfile.franchisee ? String(userProfile.franchisee) : null,
    userOverride,
    roleAccessMatrix,
  };
}

export async function getAudienceOptionsForCollection(collectionKey: string): Promise<{
  roles: AudienceRoleOption[];
  users: AudienceUserOption[];
}> {
  const schema = getCollectionSchema(collectionKey);
  if (!schema) {
    throw new Error(`Unknown collection: ${collectionKey}`);
  }

  const roleAccessMatrix = await getServerRoleAccessMatrix();
  const overridesSnap = await db.collection('settings').doc('userAccessOverrides').get();
  const overridesMap = (overridesSnap.exists ? (overridesSnap.data()?.overrides || overridesSnap.data() || {}) : {}) as Record<
    string,
    { grant?: string[]; deny?: string[] }
  >;

  const allRolesSet = new Set<string>([
    'admin',
    'Sales Manager',
    'Account Manager',
    'Marketing Manager',
    'Marketing Specialist',
    'Customer Success',
    'Customer Service',
    'Operations',
    'Finance',
    'Finance Manager',
    'Debt Management',
    'Outbound Admin',
    'Lead Gen',
    'Lead Gen Admin',
    'Field Sales',
    'Field Sales Admin',
    'Franchisee',
    'Data Admin',
  ]);

  const usersSnap = await db.collection('users').get();
  const users: AudienceUserOption[] = [];

  for (const docSnap of usersSnap.docs) {
    const data = docSnap.data() || {};
    if (data.disabled === true) continue;

    const uRoles = Array.from(
      new Set(
        [
          data.activeRole,
          data.defaultRole,
          data.role,
          ...(Array.isArray(data.assignedRoles) ? data.assignedRoles : []),
        ]
          .filter(Boolean)
          .map((r) => String(r))
      )
    );

    uRoles.forEach((r) => allRolesSet.add(r));

    const hasAccess = canUserAccessCollection({
      uid: docSnap.id,
      roles: uRoles,
      userOverride: overridesMap[docSnap.id] || null,
      roleAccessMatrix,
      collectionKey,
    });

    users.push({
      uid: docSnap.id,
      displayName: String(data.displayName || data.name || data.email || docSnap.id),
      email: String(data.email || ''),
      roles: uRoles,
      hasCollectionAccess: hasAccess,
      reason: hasAccess ? undefined : `No access to ${schema.label}`,
    });
  }

  users.sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true, sensitivity: 'base' }));

  const roles: AudienceRoleOption[] = Array.from(allRolesSet)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map((role) => {
      const hasAccess = canRoleAccessCollection(role, collectionKey, roleAccessMatrix);
      return {
        role,
        hasCollectionAccess: hasAccess,
        reason: hasAccess ? undefined : `Role lacks ${schema.label} access`,
      };
    });

  return { roles, users };
}

export async function validateAudienceCollectionAccess(
  collectionKey: string,
  audience: ReportAudience
): Promise<{
  valid: boolean;
  invalidRoles: string[];
  invalidUsers: Array<{ uid: string; displayName: string; reason: string }>;
}> {
  const { roles, users } = await getAudienceOptionsForCollection(collectionKey);
  const roleMap = new Map(roles.map((r) => [r.role.toLowerCase(), r]));
  const userMap = new Map(users.map((u) => [u.uid, u]));

  const invalidRoles: string[] = [];
  for (const r of audience.roles || []) {
    const match = roleMap.get(r.toLowerCase());
    if (!match || !match.hasCollectionAccess) {
      invalidRoles.push(r);
    }
  }

  const invalidUsers: Array<{ uid: string; displayName: string; reason: string }> = [];
  for (const uid of audience.userIds || []) {
    const u = userMap.get(uid);
    if (!u || !u.hasCollectionAccess) {
      invalidUsers.push({
        uid,
        displayName: u?.displayName || uid,
        reason: u?.reason || 'User does not have access to this collection',
      });
    }
  }

  return {
    valid: invalidRoles.length === 0 && invalidUsers.length === 0,
    invalidRoles,
    invalidUsers,
  };
}

export function canUserViewSavedReport(
  report: SavedReportDefinition,
  ctx: ServerAccessContext
): boolean {
  // 1. User MUST have access to the underlying collection
  if (
    !canUserAccessCollection({
      uid: ctx.uid,
      roles: ctx.roles,
      userOverride: ctx.userOverride,
      roleAccessMatrix: ctx.roleAccessMatrix,
      collectionKey: report.collectionKey,
    })
  ) {
    return false;
  }

  // 2. Owner or SuperAdmin can always view
  if (report.ownerUid === ctx.uid || isSuperAdminRoleOrUid(ctx.uid, ctx.roles)) {
    return true;
  }

  // 3. Audience check
  const visibility = report.audience?.visibility || 'private';
  if (visibility === 'public') return true;
  if (visibility === 'private') return false;

  if ((report.audience?.userIds || []).includes(ctx.uid)) return true;

  const normUserRoles = ctx.roles.map((r) => r.trim().toLowerCase());
  return (report.audience?.roles || []).some((r) =>
    normUserRoles.includes(r.trim().toLowerCase())
  );
}

export async function listAccessibleSavedReports(
  ctx: ServerAccessContext
): Promise<SavedReportDefinition[]> {
  const snap = await db
    .collection('saved_reports')
    .orderBy('updatedAt', 'desc')
    .limit(250)
    .get();

  const results: SavedReportDefinition[] = [];
  for (const docSnap of snap.docs) {
    const data = docSnap.data() as SavedReportDefinition;
    const report: SavedReportDefinition = { ...data, id: docSnap.id };
    if (canUserViewSavedReport(report, ctx)) {
      results.push(report);
    }
  }
  return results;
}

function formatDiscoveredLabel(path: string): string {
  return path
    .split('.')
    .map((segment) =>
      segment
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim()
    )
    .join(' → ');
}

function inferDiscoveredFieldType(key: string, val: unknown): ReportFieldType | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'boolean') return 'boolean';
  if (typeof val === 'number') {
    if (/mrr|amount|total|price|balance|value|cost|fee|subtotal|tax/i.test(key)) {
      return 'currency';
    }
    return 'number';
  }
  if (Array.isArray(val)) return 'array';
  if (val instanceof Date) return 'date';
  if (typeof val === 'object') {
    const anyVal = val as any;
    if (typeof anyVal.toDate === 'function' || typeof anyVal.seconds === 'number') {
      return 'date';
    }
    return null; // Plain object handled by recursion
  }
  if (typeof val === 'string') {
    if (/^\d{4}-\d{2}-\d{2}(T|\s|$)/.test(val) && !Number.isNaN(Date.parse(val))) {
      return 'date';
    }
    return 'string';
  }
  return 'string';
}

function collectDiscoveredPaths(
  obj: Record<string, any>,
  prefix: string,
  depth: number,
  discovered: Map<string, ReportFieldType>
) {
  if (!obj || typeof obj !== 'object' || depth > 2) return;
  for (const [k, v] of Object.entries(obj)) {
    if (!k || k.startsWith('_')) continue;
    const fullPath = prefix ? `${prefix}.${k}` : k;
    const inferred = inferDiscoveredFieldType(k, v);
    if (inferred) {
      if (!discovered.has(fullPath)) {
        discovered.set(fullPath, inferred);
      }
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      // Recurse into nested plain objects (e.g., address.suburb, billing.status)
      collectDiscoveredPaths(v, fullPath, depth + 1, discovered);
    }
  }
}

/**
 * Samples up to 25 recent documents from the target collection and merges
 * all discovered top-level and nested dot-path fields into the curated schema.
 */
export async function discoverCollectionSchemaForUser(params: {
  collectionKey: string;
  ctx: ServerAccessContext;
}): Promise<ReportCollectionSchema> {
  const { collectionKey, ctx } = params;
  const schema = getCollectionSchema(collectionKey);
  if (!schema) {
    throw new Error(`Unsupported collection: ${collectionKey}`);
  }

  if (
    !canUserAccessCollection({
      uid: ctx.uid,
      roles: ctx.roles,
      userOverride: ctx.userOverride,
      roleAccessMatrix: ctx.roleAccessMatrix,
      collectionKey,
    })
  ) {
    throw new Error(`Forbidden: You do not have access to ${schema.label}`);
  }

  let query: FirebaseFirestore.Query = schema.isCollectionGroup
    ? db.collectionGroup(schema.firestoreCollection)
    : db.collection(schema.firestoreCollection);

  if (ctx.isFranchisee && schema.franchiseeField && ctx.franchiseeName) {
    query = query.where(schema.franchiseeField, '==', ctx.franchiseeName);
  }

  const snap = await query.limit(50).get();
  const discovered = new Map<string, ReportFieldType>();
  for (const docSnap of snap.docs) {
    collectDiscoveredPaths(docSnap.data() || {}, '', 0, discovered);
  }

  const existingKeys = new Set(schema.fields.map((f) => f.key));
  const existingPaths = new Set(schema.fields.map((f) => f.path || f.key));

  const extraFields: ReportFieldSchema[] = [];
  for (const [path, type] of discovered.entries()) {
    if (existingKeys.has(path) || existingPaths.has(path)) continue;
    extraFields.push({
      key: path,
      label: formatDiscoveredLabel(path),
      type,
      path,
      queryable: true,
    });
  }

  extraFields.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    ...schema,
    fields: [...schema.fields, ...extraFields],
  };
}

function collectGroupFieldKeys(group: CriteriaGroup, out: Set<string>) {
  for (const item of group?.items || []) {
    if (item.kind === 'group') {
      collectGroupFieldKeys(item, out);
    } else if (item.field) {
      out.add(item.field);
    }
  }
}

function collectReferencedFieldPaths(
  definition: SavedReportDefinition,
  schema: ReportCollectionSchema,
  runtimeFilters: RuntimeFilterValue[],
  franchiseeField?: string
): string[] {
  const keys = new Set<string>();
  if (franchiseeField) keys.add(franchiseeField);
  collectGroupFieldKeys(definition.criteria, keys);

  for (const col of definition.columns || []) {
    if (col.isFormula && col.formulaExpression) {
      const matches = col.formulaExpression.matchAll(/\{([a-zA-Z0-9_.]+)\}/g);
      for (const m of matches) {
        if (m[1]) keys.add(m[1]);
      }
    } else if (col.field) {
      keys.add(col.field);
    }
  }

  for (const hl of definition.highlighting || []) {
    if (hl.field) keys.add(hl.field);
  }
  for (const af of definition.availableFilters || []) {
    if (af.field) keys.add(af.field);
  }
  for (const rf of runtimeFilters || []) {
    if (rf.field) keys.add(rf.field);
  }

  // If no columns were explicitly chosen yet, include the first 5 default schema fields
  if ((definition.columns || []).length === 0) {
    for (const f of schema.fields.slice(0, 5)) {
      keys.add(f.key);
    }
  }

  const paths = new Set<string>();
  for (const key of keys) {
    const def = schema.fields.find((f) => f.key === key);
    paths.add(def?.path || key);
    for (const fb of def?.fallbackPaths || []) {
      paths.add(fb);
    }
  }
  return Array.from(paths).filter(Boolean);
}

export async function runSavedReportOnServer(params: {
  definition: SavedReportDefinition;
  ctx: ServerAccessContext;
  runtimeFilters?: RuntimeFilterValue[];
  maxScanDocs?: number;
}): Promise<ReportRunResult> {
  const {
    definition,
    ctx,
    runtimeFilters = [],
    maxScanDocs = DEFAULT_MAX_SCAN_DOCS,
  } = params;
  const schema = getCollectionSchema(definition.collectionKey);
  if (!schema) {
    throw new Error(`Unsupported collection: ${definition.collectionKey}`);
  }

  if (
    !canUserAccessCollection({
      uid: ctx.uid,
      roles: ctx.roles,
      userOverride: ctx.userOverride,
      roleAccessMatrix: ctx.roleAccessMatrix,
      collectionKey: definition.collectionKey,
    })
  ) {
    throw new Error(`Forbidden: You do not have access to ${schema.label}`);
  }

  let query: FirebaseFirestore.Query = schema.isCollectionGroup
    ? db.collectionGroup(schema.firestoreCollection)
    : db.collection(schema.firestoreCollection);

  // 1. Automatic Franchisee data scoping
  let hasWhereClause = false;
  if (ctx.isFranchisee && schema.franchiseeField && ctx.franchiseeName) {
    query = query.where(schema.franchiseeField, '==', ctx.franchiseeName);
    hasWhereClause = true;
  }

  // 2. Safe single-field Criteria pushdown (only when not already scoped by Franchisee,
  //    avoiding composite index errors and Timestamp-vs-ISO date format mismatches)
  if (!hasWhereClause && definition.criteria?.logic === 'AND') {
    const pushableRule = definition.criteria.items.find((item) => {
      if (item.kind !== 'rule') return false;
      if (item.operator !== 'equals' && item.operator !== 'in') return false;
      if (item.value === undefined || item.value === '') return false;
      const fieldDef = schema.fields.find((f) => f.key === item.field);
      if (!fieldDef?.queryable || fieldDef.type === 'date') return false;
      return true;
    });

    if (pushableRule && pushableRule.kind === 'rule') {
      const fieldDef = schema.fields.find((f) => f.key === pushableRule.field)!;
      const firestorePath = fieldDef.path || fieldDef.key;
      if (pushableRule.operator === 'equals') {
        const val =
          fieldDef.type === 'number' || fieldDef.type === 'currency'
            ? Number(pushableRule.value)
            : fieldDef.type === 'boolean'
              ? pushableRule.value === true || String(pushableRule.value).toLowerCase() === 'true'
              : String(pushableRule.value);
        if (fieldDef.type !== 'string') {
          // Only push down exact non-case-folded types (number/boolean); strings are case-insensitive in engine
          query = query.where(firestorePath, '==', val);
        }
      } else if (pushableRule.operator === 'in' && fieldDef.type !== 'string') {
        const list = Array.isArray(pushableRule.value)
          ? pushableRule.value.slice(0, 30)
          : String(pushableRule.value)
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean)
              .slice(0, 30);
        if (list.length > 0) {
          query = query.where(firestorePath, 'in', list);
        }
      }
    }
  }

  // 3. Field projection (.select) to minimize payload size during batch scans
  const selectedPaths = collectReferencedFieldPaths(
    definition,
    schema,
    runtimeFilters,
    ctx.isFranchisee ? schema.franchiseeField : undefined
  );
  if (selectedPaths.length > 0) {
    query = query.select(...selectedPaths);
  }

  // 4. Cursor-paginated batch scan with streaming per-batch filtering
  const matchedDocs: Array<Record<string, any> & { id: string }> = [];
  const filterOptionSets = new Map<string, Set<string>>();
  for (const af of definition.availableFilters || []) {
    if (af.field) filterOptionSets.set(af.field, new Set<string>());
  }

  let totalScanned = 0;
  let truncated = false;
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const now = new Date();

  while (totalScanned < maxScanDocs) {
    const remaining = maxScanDocs - totalScanned;
    const batchLimit = Math.min(BATCH_SIZE, remaining);
    let batchQuery = query.limit(batchLimit);
    if (lastDoc) {
      batchQuery = batchQuery.startAfter(lastDoc);
    }

    const snap = await batchQuery.get();
    if (snap.empty) break;

    totalScanned += snap.docs.length;
    for (const d of snap.docs) {
      const docObj = { id: d.id, ...d.data() };
      if (!evaluateCriteriaGroup(docObj, definition.criteria, schema, now)) {
        continue;
      }

      // Collect distinct values BEFORE runtimeFilters so dropdowns keep all valid options
      for (const [fieldKey, set] of filterOptionSets.entries()) {
        if (set.size >= 500) continue;
        const val = getFieldValue(docObj, fieldKey, schema);
        if (val !== null && val !== undefined && val !== '' && !Array.isArray(val)) {
          set.add(String(val));
        }
      }

      let runtimeMatch = true;
      for (const rf of runtimeFilters) {
        if (
          rf.operator !== 'is_empty' &&
          rf.operator !== 'is_not_empty' &&
          (rf.value === undefined ||
            rf.value === '' ||
            (Array.isArray(rf.value) && rf.value.length === 0))
        ) {
          continue;
        }
        if (!evaluateCriteriaRule(docObj, rf, schema, now)) {
          runtimeMatch = false;
          break;
        }
      }
      if (runtimeMatch) {
        matchedDocs.push(docObj);
      }
    }

    lastDoc = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < batchLimit) {
      break; // Reached end of collection
    }
    if (totalScanned >= maxScanDocs) {
      truncated = true;
      break;
    }
  }

  const filterOptions: Record<string, string[]> = {};
  for (const [fieldKey, set] of filterOptionSets.entries()) {
    filterOptions[fieldKey] = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  const result = executeReportPipeline({
    docs: matchedDocs,
    definition,
    schema,
    runtimeFilters,
    truncated,
    now,
  });

  return {
    ...result,
    rawDocsScanned: totalScanned,
    filterOptions,
  };
}

function isScheduleDueNow(report: SavedReportDefinition, now: Date): boolean {
  const sched = report.schedule;
  if (!sched?.enabled) return false;

  // Convert now to Australia/Sydney time components
  const sydneyStr = now.toLocaleString('en-AU', {
    timeZone: 'Australia/Sydney',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  });

  // Check if already sent within the last 12 hours
  if (sched.lastSentAt) {
    const lastMs = Date.parse(sched.lastSentAt);
    if (!Number.isNaN(lastMs) && now.getTime() - lastMs < 12 * 60 * 60 * 1000) {
      return false;
    }
  }

  // Check scheduled hour match (within the same hour in AEST/AEDT)
  const [schedHourStr] = (sched.timeAest || '08:00').split(':');
  const schedHour = Number(schedHourStr);
  const hourMatch = sydneyStr.match(/,\s*(\d{2}):(\d{2})/);
  const currentHour = hourMatch ? Number(hourMatch[1]) : now.getHours();
  if (!Number.isNaN(schedHour) && currentHour !== schedHour) {
    return false;
  }

  if (sched.frequency === 'daily') return true;

  if (sched.frequency === 'weekly') {
    const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const targetDay = weekdayNames[sched.dayOfWeek ?? 1] || 'Mon';
    return sydneyStr.startsWith(targetDay);
  }

  if (sched.frequency === 'monthly') {
    const dayMatch = sydneyStr.match(/(\d{2})\/\d{2}\/\d{4}/);
    const currentDayOfMonth = dayMatch ? Number(dayMatch[1]) : now.getDate();
    return currentDayOfMonth === (sched.dayOfMonth ?? 1);
  }

  return false;
}

function buildScheduledReportHtml(
  report: SavedReportDefinition,
  result: ReportRunResult
): string {
  const previewRows = result.rows.slice(0, 50);
  const headerCells = result.columns
    .map(
      (c) =>
        `<th align="left" style="padding: 8px 10px; background-color: #095c7b; color: #ffffff; font-size: 12px; font-family: 'Inter', system-ui, sans-serif; border: 1px solid #e2e8f0;">${c.label}</th>`
    )
    .join('');

  const bodyRows = previewRows
    .map(
      (r, idx) =>
        `<tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f8fafb'};">${result.columns
          .map(
            (c) =>
              `<td style="padding: 7px 10px; font-size: 12px; color: #1e293b; border: 1px solid #e2e8f0; font-family: 'Inter', system-ui, sans-serif;">${
                r.cells[c.id] ?? ''
              }</td>`
          )
          .join('')}</tr>`
    )
    .join('');

  return `
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
  <tr>
    <td align="center">
      <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0;">
        <tr>
          <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
            <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
          </td>
        </tr>
        <tr>
          <td style="padding: 24px 24px 16px; font-family: 'Inter', system-ui, sans-serif; color: #1e293b;">
            <h2 style="margin: 0 0 8px; font-size: 18px; color: #095c7b;">${report.title}</h2>
            <p style="margin: 0 0 12px; font-size: 13px; color: #475569;">
              ${report.schedule.introNote || 'Here is your scheduled ProspectPlus report summary.'}
            </p>
            <p style="margin: 0 0 16px; font-size: 12px; color: #64748b;">
              Matched records: <strong>${result.totalMatched}</strong>${
                result.rows.length > 50 ? ' (showing top 50 rows below; full dataset attached as CSV)' : ''
              }
            </p>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse;">
              <thead><tr>${headerCells}</tr></thead>
              <tbody>${bodyRows}</tbody>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
            <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
            </p>
            <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              Powered by MailPlus Australia
            </p>
            <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              &copy; 2026 MailPlus. All rights reserved.
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

export async function dispatchScheduledReportsCron(now: Date = new Date()): Promise<{
  checked: number;
  sent: number;
  errors: string[];
}> {
  const snap = await db
    .collection('saved_reports')
    .where('schedule.enabled', '==', true)
    .get();

  let sent = 0;
  const errors: string[] = [];

  for (const docSnap of snap.docs) {
    const report = { ...(docSnap.data() as SavedReportDefinition), id: docSnap.id };
    if (!isScheduleDueNow(report, now)) continue;

    try {
      const { users } = await getAudienceOptionsForCollection(report.collectionKey);
      const eligibleEmailSet = new Set(
        users.filter((u) => u.hasCollectionAccess && u.email).map((u) => u.email.toLowerCase())
      );

      const targetEmails = (report.schedule.recipientEmails || []).filter((e) =>
        eligibleEmailSet.has(e.toLowerCase())
      );
      if (targetEmails.length === 0) continue;

      const ownerDoc = await db.collection('users').doc(report.ownerUid).get();
      const ownerCtx = await getUserEffectiveAccessContext(
        report.ownerUid,
        ownerDoc.exists ? ownerDoc.data() || {} : {}
      );

      const result = await runSavedReportOnServer({
        definition: report,
        ctx: ownerCtx,
        maxScanDocs: 50000,
      });
      const csvContent = serializeReportToCsv(result.columns, result.rows);
      const filename = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;

      const html =
        report.schedule.format === 'csv_only'
          ? `<p>Please find attached your scheduled report: <strong>${report.title}</strong> (${result.totalMatched} matched records).</p>`
          : buildScheduledReportHtml(report, result);

      await sendPhysicalEmail({
        to: targetEmails.join(', '),
        subject: report.schedule.subject || `[Scheduled Report] ${report.title}`,
        html,
        attachments: [
          {
            name: filename,
            url: `data:text/csv;base64,${Buffer.from(csvContent, 'utf-8').toString('base64')}`,
          },
        ],
        skipTracking: true,
      });

      await db.collection('saved_reports').doc(docSnap.id).update({
        'schedule.lastSentAt': now.toISOString(),
        lastRunAt: now.toISOString(),
        lastRunCount: result.totalMatched,
      });
      sent++;
    } catch (err: any) {
      errors.push(`${docSnap.id}: ${err?.message || 'Failed'}`);
    }
  }

  return { checked: snap.size, sent, errors };
}
