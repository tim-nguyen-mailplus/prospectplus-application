import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultiSheetWorkbookData,
  evaluateCriteriaGroup,
  evaluateFormulaColumn,
  executeReportPipeline,
  serializeReportToCsv,
  serializeReportToExplodedCsv,
} from './report-builder-engine';
import {
  canRoleAccessCollection,
  canUserAccessCollection,
  getAccessibleCollectionsForUser,
  getCollectionSchema,
} from './report-builder-registry';
import type { SavedReportDefinition } from './report-builder-types';

const TEST_MATRIX: Record<string, string[]> = {
  companyProfile: ['admin', 'Sales Manager', 'Franchisee'],
  customerInvoicing: ['admin', 'Finance', 'Finance Manager'],
  outboundLeads: ['admin', 'Sales Manager', 'Outbound Admin', 'Franchisee'],
};

describe('Report Builder Access & Registry', () => {
  it('filters collections to only those the user role can access', () => {
    const salesCols = getAccessibleCollectionsForUser({
      uid: 'u1',
      roles: ['Sales Manager'],
      roleAccessMatrix: TEST_MATRIX,
    });
    const keys = salesCols.map((c) => c.key);
    assert.ok(keys.includes('companies'));
    assert.ok(keys.includes('leads'));
    assert.ok(!keys.includes('invoices'));
  });

  it('respects userOverrides grant and deny over roleAccessMatrix', () => {
    assert.equal(
      canUserAccessCollection({
        uid: 'u2',
        roles: ['Sales Manager'],
        userOverride: { grant: ['customerInvoicing'], deny: ['outboundLeads'] },
        roleAccessMatrix: TEST_MATRIX,
        collectionKey: 'invoices',
      }),
      true
    );

    assert.equal(
      canUserAccessCollection({
        uid: 'u2',
        roles: ['Sales Manager'],
        userOverride: { grant: ['customerInvoicing'], deny: ['outboundLeads'] },
        roleAccessMatrix: TEST_MATRIX,
        collectionKey: 'leads',
      }),
      false
    );
  });

  it('validates role collection access for audience sharing', () => {
    assert.equal(canRoleAccessCollection('Finance', 'invoices', TEST_MATRIX), true);
    assert.equal(canRoleAccessCollection('Franchisee', 'invoices', TEST_MATRIX), false);
  });
});

describe('Report Builder Engine', () => {
  const companiesSchema = getCollectionSchema('companies')!;

  const sampleDocs = [
    { id: '1', companyName: 'Acme Logistics', state: 'NSW', franchisee: 'Sydney CBD', mrr: 1200, fuelSurchargeRate: 12, status: 'Active' },
    { id: '2', companyName: 'Beta Freight', state: 'VIC', franchisee: 'Melbourne West', mrr: 800, fuelSurchargeRate: 8, status: 'Active' },
    { id: '3', companyName: 'Gamma Couriers', state: 'NSW', franchisee: 'Sydney CBD', mrr: 400, fuelSurchargeRate: 15, status: 'Cancelled' },
  ];

  it('evaluates nested AND / OR criteria groups', () => {
    const group = {
      id: 'root',
      kind: 'group' as const,
      logic: 'AND' as const,
      items: [
        { id: 'r1', kind: 'rule' as const, field: 'status', operator: 'equals' as const, value: 'Active' },
        {
          id: 'g2',
          kind: 'group' as const,
          logic: 'OR' as const,
          items: [
            { id: 'r2', kind: 'rule' as const, field: 'state', operator: 'equals' as const, value: 'NSW' },
            { id: 'r3', kind: 'rule' as const, field: 'mrr', operator: 'gte' as const, value: 800 },
          ],
        },
      ],
    };

    const matched = sampleDocs.filter((d) => evaluateCriteriaGroup(d, group, companiesSchema));
    assert.deepEqual(
      matched.map((m) => m.id),
      ['1', '2']
    );
  });

  it('evaluates safe arithmetic and CASE WHEN formulas', () => {
    const annual = evaluateFormulaColumn(sampleDocs[0], '{mrr} * 12', companiesSchema);
    assert.equal(annual, 14400);

    const tier = evaluateFormulaColumn(
      sampleDocs[0],
      "CASE WHEN {mrr} >= 1000 THEN 'Enterprise' ELSE 'Standard' END",
      companiesSchema
    );
    assert.equal(tier, 'Enterprise');
  });

  it('supports Group By + Sum + Count + Highlighting + CSV export', () => {
    const def: SavedReportDefinition = {
      title: 'MRR by State',
      collectionKey: 'companies',
      criteria: {
        id: 'root',
        kind: 'group',
        logic: 'AND',
        items: [],
      },
      columns: [
        { id: 'c_state', field: 'state', summaryType: 'group', sortDirection: 'asc', sortPriority: 1 },
        { id: 'c_count', field: 'companyName', customLabel: 'Accounts', summaryType: 'count' },
        { id: 'c_mrr', field: 'mrr', customLabel: 'Total MRR', summaryType: 'sum' },
      ],
      highlighting: [
        {
          id: 'h1',
          label: 'High MRR State',
          field: 'state',
          operator: 'equals',
          value: 'NSW',
          color: 'emerald',
          bold: true,
        },
      ],
      availableFilters: [],
      audience: { visibility: 'private', roles: [], userIds: [] },
      schedule: {
        enabled: false,
        frequency: 'weekly',
        dayOfWeek: 1,
        timeAest: '08:00',
        recipientUserIds: [],
        recipientEmails: [],
        format: 'html_and_csv',
      },
      ownerUid: 'u1',
      ownerName: 'Test User',
      ownerEmail: 'test@mailplus.com.au',
    };

    const result = executeReportPipeline({ docs: sampleDocs, definition: def, schema: companiesSchema });
    assert.equal(result.isGrouped, true);
    assert.equal(result.rows.length, 2);
    assert.equal(result.rows[0].cells.c_state, 'NSW');
    assert.equal(result.rows[0].cells.c_count, 2);
    assert.equal(result.rows[0].cells.c_mrr, 1600);
    assert.equal(result.rows[0].highlight?.color, 'emerald');

    const csv = serializeReportToCsv(result.columns, result.rows);
    assert.ok(csv.includes('State,Accounts,Total MRR'));
    assert.ok(csv.includes('NSW,2,1600'));
  });

  it('exports array-of-objects as exploded CSV rows and multi-sheet workbook data', () => {
    const cols = [
      { id: 'c_comp', key: 'companyName', label: 'Company Name', type: 'string' as const, summaryType: 'none' as const },
      { id: 'c_svc', key: 'services', label: 'Services', type: 'array' as const, summaryType: 'none' as const },
    ];
    const rows = [
      {
        rowId: '1',
        cells: {
          c_comp: 'Acme Logistics',
          c_svc: [
            { name: 'MP Express', rate: 18.5, frequency: ['Mon', 'Wed'] },
            { name: 'StarTrack', rate: 45, frequency: 'Adhoc' },
          ],
        },
      },
    ];

    const exploded = serializeReportToExplodedCsv(cols, rows);
    assert.ok(exploded.includes('Company Name,Services → Name,Services → Rate,Services → Frequency'));
    assert.ok(exploded.includes('Acme Logistics,MP Express,18.5,"Mon, Wed"'));
    assert.ok(exploded.includes('Acme Logistics,StarTrack,45,Adhoc'));

    const wb = buildMultiSheetWorkbookData(cols, rows);
    assert.equal(wb.summarySheet.name, 'Summary');
    assert.equal(wb.summarySheet.rows.length, 2);
    assert.equal(wb.detailSheets.length, 1);
    assert.equal(wb.detailSheets[0].name, 'Services');
    assert.equal(wb.detailSheets[0].rows.length, 3); // header + 2 services
  });
});
