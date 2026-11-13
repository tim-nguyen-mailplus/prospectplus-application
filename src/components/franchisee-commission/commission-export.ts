import { FranchiseeBill } from '@/lib/accounting-types';
import { FranchiseeLeagueRow } from './commission-utils';

function escapeCsvCell(cell: string | number | null | undefined): string {
  if (cell === null || cell === undefined) return '""';
  const str = String(cell).replace(/"/g, '""');
  return `"${str}"`;
}

function downloadCsvBlob(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exports itemized customer invoices & linked franchisee bills as CSV
 */
export function exportItemizedBillsCsv(
  bills: FranchiseeBill[],
  monthLabel: string,
  franchiseeName?: string,
  isFranchiseeView = false
) {
  const headers = [
    'Franchisee Name',
    'Franchisee ID',
    'Customer ID',
    'Customer Name',
    'Customer Invoice #',
    'Franchisee Bill #',
    'Billing Month',
    'Invoice Date',
    'Customer Invoiced (Ex GST)',
    'Commission Rate %',
    'Franchisee Commission (Ex GST)',
    'Commission GST (10%)',
    'Franchisee Commission (Inc GST)',
    ...(isFranchiseeView ? [] : ['MailPlus Retained (Ex GST)']),
    'Commission Status',
    'Settlement Date',
  ];

  const rows: string[] = [headers.join(',')];

  for (const b of bills) {
    if (b.status === 'Voided') continue;

    const row = [
      escapeCsvCell(b.franchiseeName || 'Unassigned'),
      escapeCsvCell(b.franchiseeId || ''),
      escapeCsvCell(b.customerId || ''),
      escapeCsvCell(b.customerName || 'Direct Customer'),
      escapeCsvCell(b.linkedInvoiceId || ''),
      escapeCsvCell(b.billNumber || b.billDocumentNumber || b.id),
      escapeCsvCell(b.billingMonth || ''),
      escapeCsvCell(b.invoiceDate || ''),
      Number(b.customerInvoiceSubtotalExGst || 0).toFixed(2),
      Number(b.commissionRatePercent || 0).toFixed(1),
      Number(b.billSubtotalExGst || 0).toFixed(2),
      Number(b.billGstTotal || 0).toFixed(2),
      Number(b.billTotalIncGst || 0).toFixed(2),
      ...(isFranchiseeView ? [] : [Number(b.franchisorRetainedExGst || 0).toFixed(2)]),
      escapeCsvCell(b.status || 'Open'),
      escapeCsvCell(b.paidAt || b.paymentDate || ''),
    ];

    rows.push(row.join(','));
  }

  const cleanLabel = (monthLabel || 'All-Months').replace(/\s+/g, '-');
  const cleanFran = (franchiseeName || 'Network').replace(/[^a-zA-Z0-9-_]/g, '-');
  const filename = `Franchisee-Commission-Statement-${cleanFran}-${cleanLabel}.csv`;

  downloadCsvBlob(rows.join('\n'), filename);
}

/**
 * Exports the Network Franchisee League Summary table as CSV
 */
export function exportFranchiseeLeagueCsv(rowsData: FranchiseeLeagueRow[], monthLabel: string) {
  const headers = [
    'Franchisee Name',
    'Franchisee ID',
    'Commission Split %',
    'Paid Bills Count',
    'Total Bills Count',
    'Customer Sales (Ex GST)',
    'Total Commission (Ex GST)',
    'Total Commission (Inc GST)',
    'Paid to Franchisee (Inc GST)',
    'Awaiting Customer Payment (Inc GST)',
    'MailPlus Retained Margin (Ex GST)',
    'Retained Margin %',
    'MoM Commission Delta ($)',
    'MoM Growth %',
  ];

  const rows: string[] = [headers.join(',')];

  for (const r of rowsData) {
    const row = [
      escapeCsvCell(r.franchiseeName),
      escapeCsvCell(r.franchiseeId),
      `${r.defaultCommissionRatePercent}%`,
      r.paidBillsCount,
      r.billsCount,
      r.customerInvoicedExGst.toFixed(2),
      r.totalCommissionExGst.toFixed(2),
      r.totalCommissionIncGst.toFixed(2),
      r.paidCommissionIncGst.toFixed(2),
      r.awaitingCommissionIncGst.toFixed(2),
      r.franchisorRetainedExGst.toFixed(2),
      `${r.retainedMarginPercent}%`,
      r.momCommissionDelta.delta.toFixed(2),
      r.momCommissionDelta.formattedPercent,
    ];
    rows.push(row.join(','));
  }

  const cleanLabel = (monthLabel || 'All-Months').replace(/\s+/g, '-');
  const filename = `MailPlus-Franchisee-Network-Commission-Summary-${cleanLabel}.csv`;

  downloadCsvBlob(rows.join('\n'), filename);
}

