import assert from 'node:assert/strict';
import { hasValidLinkedFranchiseeBill, FranchiseeBill } from './accounting-types';

async function runValidatorTests() {
  let passed = 0;

  // 1. CSV bill with source: 'csv_bulk_import' and no lines (summary bill) -> Valid
  const csvBillNoLines: Partial<FranchiseeBill> = {
    id: 'BILL-CSV-001',
    source: 'csv_bulk_import',
    franchiseeId: '1645493',
    franchiseeName: 'Waterloo',
    billingMonth: '2026-10',
    billSubtotalExGst: 150.0,
    billGstTotal: 15.0,
    billTotalIncGst: 165.0,
    lines: [],
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillNoLines), true);
  passed++;

  // 2. CSV bill with importedFromCsv: true and lines: undefined -> Valid
  const csvBillImportedFlag: any = {
    id: 'BILL-CSV-002',
    importedFromCsv: true,
    franchiseeId: '1818654',
    franchiseeName: 'Alexandria',
    billingMonth: '2026-10',
    billSubtotalExGst: 220.5,
    billTotalIncGst: 242.55,
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillImportedFlag), true);
  passed++;

  // 3. CSV bill with source: 'csv_import' -> Valid
  const csvBillAltSource: Partial<FranchiseeBill> = {
    id: 'BILL-CSV-003',
    source: 'csv_import',
    franchiseeId: '794958',
    franchiseeName: 'Byron Bay',
    billSubtotalExGst: 85.0,
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillAltSource), true);
  passed++;

  // 4. CSV bill with real line items -> Valid
  const csvBillWithLines: Partial<FranchiseeBill> = {
    id: 'BILL-CSV-004',
    source: 'csv_bulk_import',
    franchiseeId: '1645493',
    billSubtotalExGst: 100.0,
    lines: [
      {
        lineNumber: 1,
        itemCode: 'FRANCHISEE-COMMISSION',
        itemName: 'Commission Services',
        qty: 1,
        billLineTotalExGst: 100.0,
      } as any,
    ],
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillWithLines), true);
  passed++;

  // 5. CSV bill with fake placeholder line (MP-SERVICE) -> Invalid
  const csvBillFakeLine: Partial<FranchiseeBill> = {
    id: 'BILL-CSV-005',
    source: 'csv_bulk_import',
    franchiseeId: '1645493',
    billSubtotalExGst: 100.0,
    lines: [
      {
        lineNumber: 1,
        itemCode: 'MP-SERVICE',
        itemName: 'Placeholder Item',
        qty: 1,
        billLineTotalExGst: 100.0,
      } as any,
    ],
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillFakeLine), false);
  passed++;

  // 6. CSV bill with $0 commission subtotal and total -> Invalid
  const csvBillZeroSubtotal: Partial<FranchiseeBill> = {
    id: 'BILL-CSV-006',
    source: 'csv_bulk_import',
    franchiseeId: '1645493',
    billSubtotalExGst: 0,
    billTotalIncGst: 0,
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillZeroSubtotal), false);
  passed++;

  // 7. CSV bill with unassigned franchisee -> Invalid
  const csvBillUnassigned: Partial<FranchiseeBill> = {
    id: 'BILL-CSV-007',
    source: 'csv_bulk_import',
    franchiseeId: 'UNASSIGNED',
    billSubtotalExGst: 100.0,
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillUnassigned), false);
  passed++;

  // 8. Legacy auto-cascade bill (source: 'legacy_cascade') -> Invalid
  const legacyCascadeBill: Partial<FranchiseeBill> = {
    id: 'BILL-LEGACY-001',
    source: 'legacy_cascade',
    franchiseeId: '1645493',
    billSubtotalExGst: 100.0,
    lines: [
      {
        lineNumber: 1,
        itemCode: 'DELIVERY',
        itemName: 'Delivery',
        qty: 1,
        billLineTotalExGst: 100.0,
      } as any,
    ],
  };
  assert.equal(hasValidLinkedFranchiseeBill(legacyCascadeBill), false);
  passed++;

  // 9. Historical unmigrated bill (source undefined) -> Invalid
  const historicalBillNoSource: Partial<FranchiseeBill> = {
    id: 'BILL-INV12345',
    franchiseeId: '1645493',
    billSubtotalExGst: 100.0,
  };
  assert.equal(hasValidLinkedFranchiseeBill(historicalBillNoSource), false);
  passed++;

  // 10. App-created bill with real lines -> Valid
  const appBillValid: Partial<FranchiseeBill> = {
    id: 'BILL-5502129',
    source: 'prospectplus_app',
    franchiseeId: '1645493',
    franchiseeName: 'Waterloo',
    billSubtotalExGst: 77.0,
    lines: [
      {
        lineNumber: 1,
        itemCode: 'MAIL-LODGEMENT',
        itemName: 'Outgoing Mail Lodgement',
        qty: 22,
        billLineTotalExGst: 77.0,
      } as any,
    ],
  };
  assert.equal(hasValidLinkedFranchiseeBill(appBillValid), true);
  passed++;

  // 11. App-created bill with empty lines -> Invalid (requires itemized lines)
  const appBillEmptyLines: Partial<FranchiseeBill> = {
    id: 'BILL-5524831',
    source: 'prospectplus_app',
    franchiseeId: '1818654',
    billSubtotalExGst: 91.63,
    lines: [],
  };
  assert.equal(hasValidLinkedFranchiseeBill(appBillEmptyLines), false);
  passed++;

  // 12. CSV bill with empty franchiseeId but valid franchiseeName (e.g. NetSuite Bondi Junction import) -> Valid
  const csvBillFranchiseeNameOnly: Partial<FranchiseeBill> = {
    id: 'BILL-1371564',
    source: 'csv_bulk_import',
    franchiseeId: '',
    franchiseeName: 'Bondi Junction',
    billingMonth: '2026-10',
    billSubtotalExGst: 89.24,
    billGstTotal: 8.92,
    billTotalIncGst: 98.16,
    lines: [],
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillFranchiseeNameOnly), true);
  passed++;

  // 13. CSV bill with franchiseeName UNASSIGNED -> Invalid
  const csvBillUnassignedName: Partial<FranchiseeBill> = {
    id: 'BILL-1371565',
    source: 'csv_bulk_import',
    franchiseeId: '',
    franchiseeName: 'UNASSIGNED',
    billingMonth: '2026-10',
    billSubtotalExGst: 89.24,
    billGstTotal: 8.92,
    billTotalIncGst: 98.16,
    lines: [],
  };
  assert.equal(hasValidLinkedFranchiseeBill(csvBillUnassignedName), false);
  passed++;

  console.log(`✓ All ${passed} CSV and App Franchisee Bill Validator tests passed successfully!`);
}

runValidatorTests().catch((err) => {
  console.error('Validator test failed:', err);
  process.exit(1);
});
