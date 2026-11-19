import assert from 'node:assert/strict';
import {
  normalizeInvoiceDate,
  normalizeInvoiceDueDate,
  normalizeInvoicePaidDate,
  resolveInvoiceIsPaid,
  classifyInvoiceStatus,
  computeInvoiceDueDate,
  normalizeInvoiceType,
  formatInvoiceLineItem,
  groupCsvRowsIntoInvoices,
  buildInvoiceDocumentPayload,
  autoDetectColumnMappings,
  createInvoiceHeaderTransformer,
  normalizeItemDetails,
  LEGACY_LINE_ITEM_FIELDS_TO_CLEAR,
  type RawInvoiceRow
} from './invoice-import-helper';

function runTests() {
  let passed = 0;

  // 1. Date normalization (Australian DD/MM/YYYY to YYYY-MM-DD)
  const d1 = normalizeInvoiceDate('30/4/2026');
  assert.equal(d1.isoDate, '2026-04-30');
  assert.equal(d1.rawDate, '30/4/2026');

  const d2 = normalizeInvoiceDate('5/10/2025');
  assert.equal(d2.isoDate, '2025-10-05');

  const d3 = normalizeInvoiceDate('2026-06-27');
  assert.equal(d3.isoDate, '2026-06-27');
  passed++;

  // 2. Type normalization:
  // User Requirement: if it is "Invoice Type", then the invoice type stored in the database
  // needs to be "Service" and anything else in the csv import should be taken as it is
  assert.equal(normalizeInvoiceType('Invoice Type'), 'Service');
  assert.equal(normalizeInvoiceType('invoice type'), 'Service');
  assert.equal(normalizeInvoiceType('- None -'), 'Service');
  assert.equal(normalizeInvoiceType('service invoice'), 'Service');
  assert.equal(normalizeInvoiceType(''), 'Service');
  assert.equal(normalizeInvoiceType('MP Products'), 'MP Products');
  assert.equal(normalizeInvoiceType('MP Shop'), 'MP Shop');
  assert.equal(normalizeInvoiceType('Adhoc Services'), 'Adhoc Services');
  assert.equal(normalizeInvoiceType('Custom Fee'), 'Custom Fee');
  passed++;

  // 3. Line item formatting
  const item1 = formatInvoiceLineItem({
    Item: 'Fuel Surcharge',
    'Item Rate': '67.82',
    Quantity: '1',
    Amount: '67.82'
  });
  assert.equal(item1.service, 'Fuel Surcharge');
  assert.equal(item1.rate, 67.82);
  assert.equal(item1.qty, 1);
  assert.equal(item1.totalAmount, 67.82);
  passed++;

  // 4. Line item formatting from array row
  const arrayRow = [
    '410620', '71157815', 'Test Company', 'North Sydney', 'CUSTOMER-Signed',
    '5358501', '30/4/2026', 'INV1330942', '- None -',
    'Parcel Collection', '2.00', '2', '4.00', 'Paid In Full'
  ];
  const item2 = formatInvoiceLineItem(arrayRow);
  assert.equal(item2.service, 'Parcel Collection');
  assert.equal(item2.rate, 2.0);
  assert.equal(item2.qty, 2);
  assert.equal(item2.totalAmount, 4.0);
  passed++;

  // 5. Grouping multiple CSV rows into consolidated invoices
  const sampleRows = [
    [
      '410620', '71157815', 'Forvis Mazars', 'North Sydney', 'CUSTOMER-Signed',
      '5358501', '30/4/2026', 'INV1330942', '- None -',
      'Fuel Surcharge', '67.82', '1', '67.82', 'Paid In Full'
    ],
    [
      '410620', '71157815', 'Forvis Mazars', 'North Sydney', 'CUSTOMER-Signed',
      '5358501', '30/4/2026', 'INV1330942', '- None -',
      'Parcel Collection', '2.00', '2', '4.00', 'Paid In Full'
    ],
    [
      '410620', '71157815', 'Forvis Mazars', 'North Sydney', 'CUSTOMER-Signed',
      '5358501', '30/4/2026', 'INV1330942', '- None -',
      'Pick up and Delivery from PO', '13.00', '19', '247.00', 'Paid In Full'
    ],
    // Second invoice for same customer
    [
      '410620', '71157815', 'Forvis Mazars', 'North Sydney', 'CUSTOMER-Signed',
      '5340020', '31/3/2026', 'INV1326619', '- None -',
      'Fuel Surcharge', '78.23', '1', '78.23', 'Paid In Full'
    ]
  ];

  const grouped = groupCsvRowsIntoInvoices(sampleRows);
  assert.equal(grouped.length, 2);

  const inv1 = grouped.find((i) => i.documentNumber === 'INV1330942')!;
  assert.ok(inv1);
  assert.equal(inv1.customerInternalId, '410620');
  assert.equal(inv1.documentNumber, 'INV1330942');
  assert.equal(inv1.invoiceInternalId, '5358501');
  assert.equal(inv1.invoiceDate, '2026-04-30');
  assert.equal(inv1.rawDate, '30/4/2026');
  assert.equal(inv1.invoiceType, 'Service');
  assert.equal(inv1.invoiceStatus, 'Paid In Full');
  assert.equal(inv1.companyName, 'Forvis Mazars');
  assert.equal(inv1.franchiseeName, 'North Sydney');
  assert.equal(inv1.items.length, 3);
  // Ex GST: 67.82 + 4.00 + 247.00 = 318.82
  // GST 10%: 31.88
  // Inc GST: 350.70
  assert.equal(inv1.invoiceTotal, 350.70);

  // Check Fuel Surcharge is sorted to the end
  assert.equal(inv1.items[inv1.items.length - 1].service, 'Fuel Surcharge');
  passed++;

  // 6. Firestore document payload structure (inc GST, subtotalExGst, gst)
  const firestoreDoc = buildInvoiceDocumentPayload(inv1);
  assert.equal(firestoreDoc.id, '5358501'); // User requirement: document ID is internal ID
  assert.equal(firestoreDoc.documentId, '5358501');
  assert.equal(firestoreDoc.invoiceInternalID, '5358501');
  assert.equal(firestoreDoc.invoiceDocumentID, 'INV1330942');
  assert.equal(firestoreDoc.companyId, '410620');
  assert.equal(firestoreDoc.subtotalExGst, 318.82);
  assert.equal(firestoreDoc.gstTotal, 31.88);
  assert.equal(firestoreDoc.invoiceTotal, 350.70); // Inc GST!
  assert.equal(firestoreDoc.totalIncGst, 350.70);
  assert.equal(firestoreDoc.syncedWithNetSuite, true);
  assert.ok(firestoreDoc.createdAt);
  assert.ok(firestoreDoc.updatedAt);
  passed++;

  // 7. Replacing line items when an invoice already exists (User requirement)
  const existingInvoiceData = {
    id: 'INV1330942',
    invoiceDocumentID: 'INV1330942',
    invoiceTotal: '999.00',
    createdAt: '2025-01-01T00:00:00.000Z',
    items: [
      { service: 'Old Obsolete Service 1', rate: 100, qty: 1, totalAmount: 100 },
      { service: 'Old Obsolete Service 2', rate: 899, qty: 1, totalAmount: 899 }
    ]
  };

  const updatedDoc = buildInvoiceDocumentPayload(inv1, existingInvoiceData);
  // Ensure old items are completely replaced, not appended!
  assert.equal(updatedDoc.items.length, 3);
  assert.ok(!updatedDoc.items.some((it: any) => it.service.includes('Old Obsolete')));
  assert.equal(updatedDoc.invoiceTotal, 350.70);
  assert.equal(updatedDoc.createdAt, '2025-01-01T00:00:00.000Z'); // Original createdAt preserved
  assert.ok(updatedDoc.updatedAt);
  passed++;

  // 8. Specific validation of INV1307228 (from user report)
  // CSV ex GST items: Account Admin Fee (9.00), Express Banking (174.00), Fuel Surcharge (22.88)
  // Sum ex GST = 205.88, GST 10% = 20.59, Total inc GST = 226.47
  const inv1307228Rows = [
    ['411787', '71157875', 'Icon Cancer Centre', 'South Bank', 'CUSTOMER-Signed', '5271068', '31/12/2025', 'INV1307228', '- None -', 'Account Admin Fee', '9.00', '1', '9.00', 'Paid In Full'],
    ['411787', '71157875', 'Icon Cancer Centre', 'South Bank', 'CUSTOMER-Signed', '5271068', '31/12/2025', 'INV1307228', '- None -', 'Express Banking', '43.50', '4', '174.00', 'Paid In Full'],
    ['411787', '71157875', 'Icon Cancer Centre', 'South Bank', 'CUSTOMER-Signed', '5271068', '31/12/2025', 'INV1307228', '- None -', 'Fuel Surcharge', '22.88', '1', '22.88', 'Paid In Full']
  ];
  const groupedInv1307228 = groupCsvRowsIntoInvoices(inv1307228Rows);
  assert.equal(groupedInv1307228.length, 1);
  const targetInv = groupedInv1307228[0];
  assert.equal(targetInv.documentNumber, 'INV1307228');
  assert.equal(targetInv.invoiceTotal, 226.47); // Exactly matches $226.47 inc GST!
  const docPayload = buildInvoiceDocumentPayload(targetInv);
  assert.equal(docPayload.id, '5271068'); // Document ID is Internal ID
  assert.equal(docPayload.subtotalExGst, 205.88);
  assert.equal(docPayload.gstTotal, 20.59);
  assert.equal(docPayload.invoiceTotal, 226.47);
  // Default fallback due date computed when not in CSV
  assert.equal(docPayload.dueDate, '2026-01-15');
  assert.equal(docPayload.invoiceDueDate, '2026-01-15');
  passed++;

  // 9. Due date normalization and calculation
  assert.equal(normalizeInvoiceDueDate('15/5/2026'), '2026-05-15');
  assert.equal(normalizeInvoiceDueDate('2026-06-30'), '2026-06-30');
  assert.equal(normalizeInvoiceDueDate(''), null);
  assert.equal(normalizeInvoiceDueDate(undefined), null);

  assert.equal(computeInvoiceDueDate('2026-04-30', 'Net 15 Days'), '2026-05-15');
  assert.equal(computeInvoiceDueDate('2026-04-30', 'Net 30 Days'), '2026-05-30');
  assert.equal(computeInvoiceDueDate('2026-04-30', 'Due on Receipt'), '2026-04-30');
  assert.equal(computeInvoiceDueDate('2026-04-30', 'COD'), '2026-04-30');
  passed++;

  // 10. Due date column auto-detection and grouping from CSV row
  const detected = autoDetectColumnMappings([
    'Customer Internal ID', 'Document Number', 'Invoice Internal ID',
    'Last Invoice Date', 'Due Date', 'Item', 'Item Rate', 'Quantity', 'Amount'
  ]);
  assert.equal(detected.dueDateColumn, 'Due Date');

  const rowsWithDueDate = [
    {
      'Customer Internal ID': '410620',
      'Document Number': 'INV999999',
      'Invoice Internal ID': '888888',
      'Last Invoice Date': '01/05/2026',
      'Due Date': '16/05/2026',
      'Item': 'Standard Pickup',
      'Item Rate': '50.00',
      'Quantity': '1',
      'Amount': '50.00'
    }
  ];

  const groupedWithDue = groupCsvRowsIntoInvoices(rowsWithDueDate, detected);
  assert.equal(groupedWithDue.length, 1);
  assert.equal(groupedWithDue[0].rawDueDate, '16/05/2026');
  assert.equal(groupedWithDue[0].dueDate, '2026-05-16');

  const payloadWithDue = buildInvoiceDocumentPayload(groupedWithDue[0]);
  assert.equal(payloadWithDue.dueDate, '2026-05-16');
  assert.equal(payloadWithDue.invoiceDueDate, '2026-05-16');
  assert.equal(payloadWithDue.rawDueDate, '16/05/2026');
  passed++;

  // 11. Paid date normalization and isPaid resolution rules
  assert.equal(normalizeInvoicePaidDate('20/5/2026'), '2026-05-20');
  assert.equal(normalizeInvoicePaidDate('2026-05-20'), '2026-05-20');
  assert.equal(normalizeInvoicePaidDate(''), null);
  assert.equal(normalizeInvoicePaidDate(undefined), null);

  // Status "Paid in Full" -> isPaid: true
  assert.equal(resolveInvoiceIsPaid('Paid in Full'), true);
  assert.equal(resolveInvoiceIsPaid('Paid In Full'), true);
  assert.equal(resolveInvoiceIsPaid('paid in full'), true);
  assert.equal(resolveInvoiceIsPaid('Paid'), true);

  // Status "Voided" -> isPaid: true
  assert.equal(resolveInvoiceIsPaid('Voided'), true);
  assert.equal(resolveInvoiceIsPaid('voided'), true);
  assert.equal(resolveInvoiceIsPaid('Void'), true);

  // Status "Open" without paidDate -> isPaid: false
  assert.equal(resolveInvoiceIsPaid('Open'), false);
  assert.equal(resolveInvoiceIsPaid('Unpaid'), false);
  assert.equal(resolveInvoiceIsPaid('Pending'), false);

  // Status "Open" WITH paidDate -> isPaid: true
  assert.equal(resolveInvoiceIsPaid('Open', '2026-05-20'), true);
  passed++;

  // 12. Column auto-detection for Paid Date
  const detectedWithPaid = autoDetectColumnMappings([
    'Customer Internal ID', 'Document Number', 'Invoice Internal ID',
    'Last Invoice Date', 'Due Date', 'Paid Date', 'Item', 'Item Rate', 'Quantity', 'Amount'
  ]);
  assert.equal(detectedWithPaid.paidDateColumn, 'Paid Date');
  assert.equal(detectedWithPaid.dueDateColumn, 'Due Date');
  passed++;

  // 13. Import with Paid in Full status and explicit Paid Date
  const paidInvoiceRows = [
    {
      'Customer Internal ID': '410620',
      'Document Number': 'INV111111',
      'Invoice Internal ID': '777777',
      'Last Invoice Date': '01/05/2026',
      'Due Date': '16/05/2026',
      'Paid Date': '10/05/2026',
      'Invoice Status': 'Paid in Full',
      'Item': 'Express Courier',
      'Item Rate': '100.00',
      'Quantity': '1',
      'Amount': '100.00'
    }
  ];

  const groupedPaid = groupCsvRowsIntoInvoices(paidInvoiceRows, detectedWithPaid);
  assert.equal(groupedPaid.length, 1);
  assert.equal(groupedPaid[0].rawPaidDate, '10/05/2026');
  assert.equal(groupedPaid[0].paidDate, '2026-05-10');
  assert.equal(groupedPaid[0].isPaid, true);

  const payloadPaid = buildInvoiceDocumentPayload(groupedPaid[0]);
  assert.equal(payloadPaid.isPaid, true);
  assert.equal(payloadPaid.paidDate, '2026-05-10');
  assert.equal(payloadPaid.paidAt, '2026-05-10');
  assert.equal(payloadPaid.rawPaidDate, '10/05/2026');
  passed++;

  // 14. Import with Voided status -> isPaid marked as true
  const voidedInvoiceRows = [
    {
      'Customer Internal ID': '410620',
      'Document Number': 'INV222222',
      'Invoice Internal ID': '888888',
      'Last Invoice Date': '01/05/2026',
      'Due Date': '16/05/2026',
      'Invoice Status': 'Voided',
      'Item': 'Service Admin Fee',
      'Item Rate': '10.00',
      'Quantity': '1',
      'Amount': '10.00'
    }
  ];

  const groupedVoided = groupCsvRowsIntoInvoices(voidedInvoiceRows, detectedWithPaid);
  assert.equal(groupedVoided.length, 1);
  assert.equal(groupedVoided[0].isPaid, true);

  const payloadVoided = buildInvoiceDocumentPayload(groupedVoided[0]);
  assert.equal(payloadVoided.invoiceStatus, 'Voided');
  assert.equal(payloadVoided.isPaid, true);
  passed++;

  // 15. Import with Open status without paid date -> isPaid marked as false
  const openInvoiceRows = [
    {
      'Customer Internal ID': '410620',
      'Document Number': 'INV333333',
      'Invoice Internal ID': '999999',
      'Last Invoice Date': '01/05/2026',
      'Due Date': '16/05/2026',
      'Invoice Status': 'Open',
      'Item': 'Standard Pickup',
      'Item Rate': '30.00',
      'Quantity': '1',
      'Amount': '30.00'
    }
  ];

  const groupedOpen = groupCsvRowsIntoInvoices(openInvoiceRows, detectedWithPaid);
  assert.equal(groupedOpen.length, 1);
  assert.equal(groupedOpen[0].isPaid, false);

  const payloadOpen = buildInvoiceDocumentPayload(groupedOpen[0]);
  assert.equal(payloadOpen.invoiceStatus, 'Open');
  assert.equal(payloadOpen.isPaid, false);
  assert.equal(payloadOpen.paidDate, null);
  passed++;

  // 16. Service line item details formatting from raw object with various column names
  const itemWithDetails1 = formatInvoiceLineItem({
    Item: 'Express Banking',
    'Item Details': 'Branch deposit pickup daily at 2pm',
    'Item Rate': '45.00',
    Quantity: '2',
    Amount: '90.00'
  });
  assert.equal(itemWithDetails1.service, 'Express Banking');
  assert.equal(itemWithDetails1.itemDetails, 'Branch deposit pickup daily at 2pm');

  const itemWithDetails2 = formatInvoiceLineItem({
    service: 'PO Box Collection',
    memo: 'Box 4122 Key #4',
    rate: 15,
    qty: 1,
    amount: 15
  });
  assert.equal(itemWithDetails2.service, 'PO Box Collection');
  assert.equal(itemWithDetails2.itemDetails, 'Box 4122 Key #4');

  const itemWithDetails3 = formatInvoiceLineItem({
    Item: 'Standard Pickup',
    Description: 'Service Line Details from NetSuite',
    'Item Rate': '10.00',
    Quantity: '5',
    Amount: '50.00'
  });
  assert.equal(itemWithDetails3.service, 'Standard Pickup');
  assert.equal(itemWithDetails3.itemDetails, 'Service Line Details from NetSuite');
  passed++;

  // 17. Column auto-detection for Service Line Item Details
  const detectedWithDetails = autoDetectColumnMappings([
    'Customer Internal ID', 'Document Number', 'Invoice Internal ID',
    'Last Invoice Date', 'Due Date', 'Paid Date', 'Item', 'Item Details',
    'Item Rate', 'Quantity', 'Amount'
  ]);
  assert.equal(detectedWithDetails.itemColumn, 'Item');
  assert.equal(detectedWithDetails.itemDetailsColumn, 'Item Details');

  const detectedWithDesc = autoDetectColumnMappings([
    'Customer Internal ID', 'Document Number', 'Invoice Internal ID',
    'Last Invoice Date', 'Item', 'Description', 'Item Rate', 'Quantity', 'Amount'
  ]);
  assert.equal(detectedWithDesc.itemColumn, 'Item');
  assert.equal(detectedWithDesc.itemDetailsColumn, 'Description');

  const detectedWithMemo = autoDetectColumnMappings([
    'customer id', 'invoice number', 'internal id', 'date', 'service', 'memo', 'rate', 'qty', 'amount'
  ]);
  assert.equal(detectedWithMemo.itemColumn, 'service');
  assert.equal(detectedWithMemo.itemDetailsColumn, 'memo');
  passed++;

  // 18. Grouping CSV rows with Service Line Item Details
  const detailedInvoiceRows = [
    {
      'Customer Internal ID': '411787',
      'Document Number': 'INV880011',
      'Invoice Internal ID': '660011',
      'Last Invoice Date': '31/01/2026',
      'Item': 'Account Admin Fee',
      'Item Details': 'Standard monthly processing',
      'Item Rate': '9.00',
      'Quantity': '1',
      'Amount': '9.00',
      'Invoice Status': 'Paid in Full'
    },
    {
      'Customer Internal ID': '411787',
      'Document Number': 'INV880011',
      'Invoice Internal ID': '660011',
      'Last Invoice Date': '31/01/2026',
      'Item': 'Express Banking',
      'Item Details': 'Mon-Thu scheduled banking run',
      'Item Rate': '43.50',
      'Quantity': '4',
      'Amount': '174.00',
      'Invoice Status': 'Paid in Full'
    }
  ];

  const groupedDetailed = groupCsvRowsIntoInvoices(detailedInvoiceRows, detectedWithDetails);
  assert.equal(groupedDetailed.length, 1);
  assert.equal(groupedDetailed[0].items.length, 2);

  const adminItem = groupedDetailed[0].items.find((it) => it.service === 'Account Admin Fee')!;
  assert.ok(adminItem);
  assert.equal(adminItem.itemDetails, 'Standard monthly processing');

  const expressItem = groupedDetailed[0].items.find((it) => it.service === 'Express Banking')!;
  assert.ok(expressItem);
  assert.equal(expressItem.itemDetails, 'Mon-Thu scheduled banking run');
  passed++;

  // 19. Firestore document payload includes line item details
  const detailedDocPayload = buildInvoiceDocumentPayload(groupedDetailed[0]);
  assert.equal(detailedDocPayload.id, '660011');
  assert.equal(detailedDocPayload.items.length, 2);
  const docAdminItem = detailedDocPayload.items.find((it: any) => it.service === 'Account Admin Fee');
  assert.ok(docAdminItem);
  assert.equal(docAdminItem.itemDetails, 'Standard monthly processing');

  const docExpressItem = detailedDocPayload.items.find((it: any) => it.service === 'Express Banking');
  assert.ok(docExpressItem);
  assert.equal(docExpressItem.itemDetails, 'Mon-Thu scheduled banking run');
  passed++;

  // 20. Line items without details omit or handle cleanly without undefined
  const noDetailsRows = [
    {
      'Customer Internal ID': '411787',
      'Document Number': 'INV880022',
      'Invoice Internal ID': '660022',
      'Last Invoice Date': '31/01/2026',
      'Item': 'Standard Pickup',
      'Item Rate': '20.00',
      'Quantity': '1',
      'Amount': '20.00'
    }
  ];
  const groupedNoDetails = groupCsvRowsIntoInvoices(noDetailsRows);
  const noDetailsDocPayload = buildInvoiceDocumentPayload(groupedNoDetails[0]);
  assert.equal(noDetailsDocPayload.items.length, 1);
  assert.equal(noDetailsDocPayload.items[0].itemDetails, undefined); // Not undefined in firestore values
  // Ensure no values in the payload are undefined
  for (const [key, value] of Object.entries(noDetailsDocPayload.items[0])) {
    assert.notEqual(value, undefined, `items[0].${key} should not be undefined`);
  }
  passed++;

  // 21. Header transformer preserves "Amount" column and disambiguates duplicate "Status" columns (Image 2 scenario)
  const image2Headers = [
    'Customer Internal ID', 'ID', 'Company Name', 'Franchisee', 'Status',
    'Invoice Internal ID', 'Last Invoice Date', 'Document Number', 'Invoice Type',
    'Item', 'Item Rate', 'Item Description', 'Quantity', 'Amount', 'Status', 'Due Date/Receive By'
  ];
  const transformer1 = createInvoiceHeaderTransformer(image2Headers);
  const transformed1 = image2Headers.map((h, i) => transformer1(h, i));

  // Verify "Amount" at index 13 was NOT renamed to "Invoice Status"!
  assert.equal(transformed1[13], 'Amount');
  assert.ok(transformed1.includes('Amount'), 'Transformed headers must include "Amount"');

  // Verify first "Status" (index 4) became "Company Status"
  assert.equal(transformed1[4], 'Company Status');

  // Verify second "Status" (index 14) became "Invoice Status"
  assert.equal(transformed1[14], 'Invoice Status');

  // Verify "Item Description" (index 11) is preserved
  assert.equal(transformed1[11], 'Item Description');

  // Verify "Due Date/Receive By" (index 15) is preserved
  assert.equal(transformed1[15], 'Due Date/Receive By');

  // Verify auto-detection on this transformed header list maps all required & optional fields
  const mappingImage2 = autoDetectColumnMappings(transformed1);
  assert.equal(mappingImage2.amountColumn, 'Amount');
  assert.equal(mappingImage2.itemDetailsColumn, 'Item Description');
  assert.equal(mappingImage2.itemColumn, 'Item');
  assert.equal(mappingImage2.itemRateColumn, 'Item Rate');
  assert.equal(mappingImage2.quantityColumn, 'Quantity');
  assert.equal(mappingImage2.invoiceStatusColumn, 'Invoice Status');
  assert.equal(mappingImage2.dueDateColumn, 'Due Date/Receive By');
  passed++;

  // 22. Header transformer on legacy NetSuite 14-column CSV without Item Description
  const legacyNetSuiteHeaders = [
    'Customer Internal ID', 'ID', 'Company Name', 'Franchisee', 'Status',
    'Invoice Internal ID', 'Last Invoice Date', 'Document Number', 'Invoice Type',
    'Item', 'Item Rate', 'Quantity', 'Amount', 'Status'
  ];
  const transformer2 = createInvoiceHeaderTransformer(legacyNetSuiteHeaders);
  const transformed2 = legacyNetSuiteHeaders.map((h, i) => transformer2(h, i));
  assert.equal(transformed2[4], 'Company Status');
  assert.equal(transformed2[12], 'Amount');
  assert.equal(transformed2[13], 'Invoice Status');

  const mappingLegacy = autoDetectColumnMappings(transformed2);
  assert.equal(mappingLegacy.amountColumn, 'Amount');
  assert.equal(mappingLegacy.invoiceStatusColumn, 'Invoice Status');
  passed++;

  // 23. Header transformer on simple CSV with single Status column
  const singleStatusHeaders = [
    'Customer Internal ID', 'Document Number', 'Invoice Date', 'Item', 'Item Rate', 'Quantity', 'Amount', 'Status'
  ];
  const transformer3 = createInvoiceHeaderTransformer(singleStatusHeaders);
  const transformed3 = singleStatusHeaders.map((h, i) => transformer3(h, i));
  assert.equal(transformed3[6], 'Amount');
  assert.equal(transformed3[7], 'Invoice Status');
  const mappingSingle = autoDetectColumnMappings(transformed3);
  assert.equal(mappingSingle.amountColumn, 'Amount');
  assert.equal(mappingSingle.invoiceStatusColumn, 'Invoice Status');
  passed++;

  // 24. "- None -" or variations in Item Description are treated as empty
  assert.equal(normalizeItemDetails('- None -'), '');
  assert.equal(normalizeItemDetails('- None- '), '');
  assert.equal(normalizeItemDetails('- None-'), '');
  assert.equal(normalizeItemDetails('-None-'), '');
  assert.equal(normalizeItemDetails('- none -'), '');
  assert.equal(normalizeItemDetails('none'), '');
  assert.equal(normalizeItemDetails('N/A'), '');
  assert.equal(normalizeItemDetails(''), '');
  assert.equal(normalizeItemDetails(undefined), '');
  assert.equal(normalizeItemDetails('Express Branch Delivery'), 'Express Branch Delivery');
  passed++;

  // 25. Complete user CSV row with "- None -" in Item Description is parsed as empty itemDetails
  const userRowWithNone = {
    'Customer Internal ID': '597',
    'ID': '36486',
    'Company Name': '1300 Rubbish',
    'Franchisee': 'Bondi Junction',
    'Cutomer Status': 'CUSTOMER-Signed',
    'Invoice Internal ID': '5514435',
    'Last Invoice Date': '31/10/2026',
    'Document Number': 'INV1371564',
    'Invoice Type': '- None -',
    'Item': 'Account Admin Fee',
    'Item Rate': '9',
    'Item Description': '- None -',
    'Quantity': '1',
    'Amount': '9',
    'Invoice Status': 'Open',
    'Due Date/Receive By': '15/11/2026'
  };

  const detectedUserHeaders = [
    'Customer Internal ID', 'ID', 'Company Name', 'Franchisee', 'Cutomer Status',
    'Invoice Internal ID', 'Last Invoice Date', 'Document Number', 'Invoice Type',
    'Item', 'Item Rate', 'Item Description', 'Quantity', 'Amount',
    'Invoice Status', 'Due Date/Receive By'
  ];
  const userMapping = autoDetectColumnMappings(detectedUserHeaders);
  const formattedUserLine = formatInvoiceLineItem(userRowWithNone, userMapping);

  // Line item formatted should have empty string for itemDetails when "- None -"
  assert.equal(formattedUserLine.itemDetails, '');
  assert.equal(formattedUserLine.service, 'Account Admin Fee');
  assert.equal(formattedUserLine.rate, 9);
  assert.equal(formattedUserLine.qty, 1);
  assert.equal(formattedUserLine.totalAmount, 9);

  // When building Firestore payload, itemDetails should not be present
  const userGrouped = groupCsvRowsIntoInvoices([userRowWithNone], userMapping);
  assert.equal(userGrouped.length, 1);
  assert.equal(userGrouped[0].dueDate, '2026-11-15');
  assert.equal(userGrouped[0].invoiceDate, '2026-10-31');

  const userPayload = buildInvoiceDocumentPayload(userGrouped[0]);
  assert.equal(userPayload.id, '5514435');
  assert.equal(userPayload.dueDate, '2026-11-15');
  assert.equal(userPayload.items.length, 1);
  assert.equal(userPayload.items[0].itemDetails, undefined); // omitted since it was "- None -"
  passed++;

  // 26. classifyInvoiceStatus testing: Paid, Voided, and Open
  // Paid cases
  assert.equal(classifyInvoiceStatus('Paid In Full'), 'paid');
  assert.equal(classifyInvoiceStatus('Paid'), 'paid');
  assert.equal(classifyInvoiceStatus('paid in full'), 'paid');
  assert.equal(classifyInvoiceStatus('Closed - Paid'), 'paid');
  assert.equal(classifyInvoiceStatus('Fully Paid'), 'paid');
  assert.equal(classifyInvoiceStatus('', '2026-05-10'), 'paid');
  assert.equal(classifyInvoiceStatus('Open', '2026-05-10'), 'paid');
  assert.equal(classifyInvoiceStatus(undefined, undefined, true), 'paid');

  // Voided cases (must take precedence even if paid date or isPaid is set)
  assert.equal(classifyInvoiceStatus('Voided'), 'voided');
  assert.equal(classifyInvoiceStatus('Void'), 'voided');
  assert.equal(classifyInvoiceStatus('voided'), 'voided');
  assert.equal(classifyInvoiceStatus('Cancelled / Voided'), 'voided');
  assert.equal(classifyInvoiceStatus('Voided', '2026-05-10', true), 'voided');

  // Open cases
  assert.equal(classifyInvoiceStatus('Open'), 'open');
  assert.equal(classifyInvoiceStatus('open'), 'open');
  assert.equal(classifyInvoiceStatus('Pending'), 'open');
  assert.equal(classifyInvoiceStatus('Unpaid'), 'open');
  assert.equal(classifyInvoiceStatus('Partially Paid'), 'open');
  assert.equal(classifyInvoiceStatus(''), 'open');
  assert.equal(classifyInvoiceStatus(undefined, null, false), 'open');
  passed++;

  // 27. Preserve explicit 0 quantity and 0 amount (e.g. INV1377183 / 5531066)
  const zeroQtyRows = [
    {
      'Customer Internal ID': '1869409',
      'ID': '71194994',
      'Company Name': 'IM - Brisbane',
      'Franchisee': 'Brisbane CBD',
      'Invoice Internal ID': '5531066',
      'Last Invoice Date': '31/10/2026',
      'Document Number': 'INV1377183',
      'Invoice Type': '- None -',
      'Item': 'Fuel Surcharge',
      'Item Rate': '30.45',
      'Item Description': '- None -',
      'Quantity': '1',
      'Amount': '30.45',
      'Invoice Status': 'Open',
      'Due Date/Receive By': '15/11/2026'
    },
    {
      'Customer Internal ID': '1869409',
      'ID': '71194994',
      'Company Name': 'IM - Brisbane',
      'Franchisee': 'Brisbane CBD',
      'Invoice Internal ID': '5531066',
      'Last Invoice Date': '31/10/2026',
      'Document Number': 'INV1377183',
      'Invoice Type': '- None -',
      'Item': 'Hand to Hand',
      'Item Rate': '10',
      'Item Description': '-',
      'Quantity': '0',
      'Amount': '0',
      'Invoice Status': 'Open',
      'Due Date/Receive By': '15/11/2026'
    },
    {
      'Customer Internal ID': '1869409',
      'ID': '71194994',
      'Company Name': 'IM - Brisbane',
      'Franchisee': 'Brisbane CBD',
      'Invoice Internal ID': '5531066',
      'Last Invoice Date': '31/10/2026',
      'Document Number': 'INV1377183',
      'Invoice Type': '- None -',
      'Item': 'Hand to Hand',
      'Item Rate': '10',
      'Item Description': '-',
      'Quantity': '0',
      'Amount': '0',
      'Invoice Status': 'Open',
      'Due Date/Receive By': '15/11/2026'
    },
    {
      'Customer Internal ID': '1869409',
      'ID': '71194994',
      'Company Name': 'IM - Brisbane',
      'Franchisee': 'Brisbane CBD',
      'Invoice Internal ID': '5531066',
      'Last Invoice Date': '31/10/2026',
      'Document Number': 'INV1377183',
      'Invoice Type': '- None -',
      'Item': 'Outgoing Mail',
      'Item Rate': '10',
      'Item Description': '-',
      'Quantity': '12',
      'Amount': '120',
      'Invoice Status': 'Open',
      'Due Date/Receive By': '15/11/2026'
    },
    {
      'Customer Internal ID': '1869409',
      'ID': '71194994',
      'Company Name': 'IM - Brisbane',
      'Franchisee': 'Brisbane CBD',
      'Invoice Internal ID': '5531066',
      'Last Invoice Date': '31/10/2026',
      'Document Number': 'INV1377183',
      'Invoice Type': '- None -',
      'Item': 'Pick up and Delivery',
      'Item Rate': '6',
      'Item Description': 'GPO Box 164',
      'Quantity': '15',
      'Amount': '90',
      'Invoice Status': 'Open',
      'Due Date/Receive By': '15/11/2026'
    }
  ];
  const zeroQtyGrouped = groupCsvRowsIntoInvoices(zeroQtyRows);
  assert.equal(zeroQtyGrouped.length, 1);

  const existingInvoiceBeforeReimport = {
    id: '5531066',
    items: [
      { service: 'Hand to Hand', rate: 10, qty: 2, quantity: 2, totalAmount: 20, amount: 20 },
      { service: 'Legacy Extra Item', rate: 50, qty: 1, quantity: 1, totalAmount: 50, amount: 50 }
    ],
    lineItems: [{ service: 'Old Line', rate: 10, qty: 1, totalAmount: 10 }],
    invoiceTotal: 88
  };

  const reimportedPayload = buildInvoiceDocumentPayload(
    zeroQtyGrouped[0],
    existingInvoiceBeforeReimport
  );
  assert.equal(reimportedPayload.items.length, 5);
  assert.equal(reimportedPayload.items[0].service, 'Hand to Hand');
  assert.equal(reimportedPayload.items[0].qty, 0);
  assert.equal(reimportedPayload.items[0].quantity, 0);
  assert.equal(reimportedPayload.items[0].totalAmount, 0);
  assert.equal(reimportedPayload.items[1].qty, 0);
  assert.equal(reimportedPayload.items[2].qty, 12);
  assert.equal(reimportedPayload.items[3].qty, 15);
  assert.equal(reimportedPayload.items[4].service, 'Fuel Surcharge');
  assert.equal(reimportedPayload.items[4].qty, 1);
  assert.equal(reimportedPayload.subtotal, 240.45);
  assert.equal(reimportedPayload.gst, 24.05);
  assert.equal(reimportedPayload.invoiceTotal, 264.5);
  assert.equal(reimportedPayload.isPaid, false);
  passed++;

  // 28. LEGACY_LINE_ITEM_FIELDS_TO_CLEAR includes items and all legacy/surcharge fields
  assert.ok(LEGACY_LINE_ITEM_FIELDS_TO_CLEAR.includes('items'));
  assert.ok(LEGACY_LINE_ITEM_FIELDS_TO_CLEAR.includes('lines'));
  assert.ok(LEGACY_LINE_ITEM_FIELDS_TO_CLEAR.includes('lineItems'));
  assert.ok(LEGACY_LINE_ITEM_FIELDS_TO_CLEAR.includes('products'));
  assert.ok(LEGACY_LINE_ITEM_FIELDS_TO_CLEAR.includes('services'));
  assert.ok(LEGACY_LINE_ITEM_FIELDS_TO_CLEAR.includes('includeFuelSurcharge'));
  passed++;

  // 29. Auto-detect "Tax Item" column from CSV headers
  const headersWithTaxItem = [
    'Customer Internal ID',
    'ID',
    'Company Name',
    'Franchisee',
    'Customer Status',
    'Invoice Internal ID',
    'Last Invoice Date',
    'Document Number',
    'Invoice Type',
    'Item',
    'Item Rate',
    'Item Description',
    'Quantity',
    'Tax Item',
    'Amount',
    'Invoice Status',
    'Due Date/Receive By'
  ];
  const mappingWithTaxItem = autoDetectColumnMappings(headersWithTaxItem);
  assert.equal(mappingWithTaxItem.taxItemColumn, 'Tax Item');
  passed++;

  // 30. Tax Item = GSTfr / GSTFr skips GST calculation (0% GST)
  const gstFreeRows: RawInvoiceRow[] = [
    {
      'Customer Internal ID': '715625',
      'ID': '71166881',
      'Company Name': 'Teva Pharma Australia Pty Ltd - Level 1',
      'Franchisee': 'Ryde',
      'Customer Status': 'CUSTOMER-Signed',
      'Invoice Internal ID': '5506802',
      'Last Invoice Date': '16/10/2026',
      'Document Number': 'INV1370539',
      'Invoice Type': '- None -',
      'Item': 'COGS (no GST)',
      'Item Rate': '1345.51',
      'Item Description': 'Express Post Satchel - 7th Oct',
      'Quantity': '1',
      'Tax Item': 'GSTfr',
      'Amount': '1345.51',
      'Invoice Status': 'Open',
      'Due Date/Receive By': '31/10/2026'
    }
  ];
  const gstFreeGrouped = groupCsvRowsIntoInvoices(gstFreeRows, mappingWithTaxItem);
  assert.equal(gstFreeGrouped.length, 1);
  assert.equal(gstFreeGrouped[0].items[0].gstApplicable, 'No');
  assert.equal(gstFreeGrouped[0].subtotalExGst, 1345.51);
  assert.equal(gstFreeGrouped[0].gstTotal, 0);
  assert.equal(gstFreeGrouped[0].invoiceTotal, 1345.51);

  const gstFreePayload = buildInvoiceDocumentPayload(gstFreeGrouped[0]);
  assert.equal(gstFreePayload.items[0].gstApplicable, 'No');
  assert.equal(gstFreePayload.subtotal, 1345.51);
  assert.equal(gstFreePayload.subtotalExGst, 1345.51);
  assert.equal(gstFreePayload.gst, 0);
  assert.equal(gstFreePayload.gstTotal, 0);
  assert.equal(gstFreePayload.invoiceTotal, 1345.51);
  assert.equal(gstFreePayload.totalIncGst, 1345.51);
  passed++;

  // 31. Mixed GST and GSTFr items on the same invoice calculate GST only on GST items
  const mixedTaxRows: RawInvoiceRow[] = [
    {
      'Customer Internal ID': '715625',
      'Invoice Internal ID': '5506999',
      'Last Invoice Date': '16/10/2026',
      'Document Number': 'INV1370999',
      'Item': 'Account Admin Fee',
      'Item Rate': '100.00',
      'Quantity': '1',
      'Tax Item': 'GST',
      'Amount': '100.00',
      'Invoice Status': 'Open'
    },
    {
      'Customer Internal ID': '715625',
      'Invoice Internal ID': '5506999',
      'Last Invoice Date': '16/10/2026',
      'Document Number': 'INV1370999',
      'Item': 'COGS (no GST)',
      'Item Rate': '50.00',
      'Quantity': '1',
      'Tax Item': 'GSTFr',
      'Amount': '50.00',
      'Invoice Status': 'Open'
    }
  ];
  const mixedGrouped = groupCsvRowsIntoInvoices(mixedTaxRows, mappingWithTaxItem);
  assert.equal(mixedGrouped.length, 1);
  assert.equal(mixedGrouped[0].subtotalExGst, 150);
  assert.equal(mixedGrouped[0].gstTotal, 10);
  assert.equal(mixedGrouped[0].invoiceTotal, 160);
  const mixedPayload = buildInvoiceDocumentPayload(mixedGrouped[0]);
  assert.equal(mixedPayload.gst, 10);
  assert.equal(mixedPayload.invoiceTotal, 160);
  passed++;

  console.log(`✓ All ${passed} invoice-import-helper tests passed!`);
}

runTests();

