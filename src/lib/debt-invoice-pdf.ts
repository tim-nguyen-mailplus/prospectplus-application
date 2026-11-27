import { jsPDF } from 'jspdf';
import { getInvoiceLineItems, safeFormatDate } from './utils';
import { DebtInvoice, DebtStatementItem } from './debt-management-types';
import {
  computeStatementLedger,
  formatStatementCurrency,
  formatStatementNumber,
} from './debt-management-email-templates';

export interface InvoicePdfInput {
  id: string;
  invoiceDocumentID?: string;
  documentId?: string;
  invoiceNum?: string;
  invoiceDate?: string;
  date?: string;
  dueDate?: string;
  invoiceDueDate?: string;
  periodStartDate?: string;
  startDate?: string;
  periodEndDate?: string;
  endDate?: string;
  invoiceTerms?: string;
  customerInvoiceTerms?: string;
  terms?: string;
  daysOverdue?: number;
  invoiceTotal: number;
  subtotalExGst?: number;
  gstTotal?: number;
  status?: string;
  invoiceType?: string;
  customerPO?: string;
  poNumber?: string;
  customerPo?: string;
  abn?: string;
  companyAbn?: string;
  franchiseeName?: string;
  franchisee?: string;
  territoryName?: string;
  billingAddress?: any;
  companyAddress?: any;
  lines?: any[];
  [key: string]: any;
}

export interface InvoicePdfCompanyContext {
  companyName: string;
  accountNumber?: string;
  abn?: string;
  address?: any;
  maapBankAcctNo?: string;
  franchiseeName?: string;
  customerInvoiceTerms?: string;
}

function fmtMoney(val: number): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function fmtAuDate(val?: string): string {
  if (!val) return '-';
  const formatted = safeFormatDate(val, 'dd/MM/yyyy');
  return formatted && formatted !== '-' ? formatted : String(val);
}

/**
 * Resolves a company's billing address object from nested `address` / `billingAddress` /
 * `customerAddress` or top-level Firestore fields (`street`, `city`, `state`, `zip`, etc.),
 * matching `getCompanyFromFirebase`.
 */
export function resolveCompanyAddressForPdf(cData: any): any {
  if (!cData || typeof cData !== 'object') return '';
  const hasFields = (a: any) =>
    Boolean(
      a &&
        typeof a === 'object' &&
        (a.street ||
          a.street1 ||
          a.street2 ||
          a.address1 ||
          a.city ||
          a.suburb ||
          a.state ||
          a.postcode ||
          a.postalCode ||
          a.zip ||
          a.poBox ||
          a.box)
    );

  if (hasFields(cData.address)) return cData.address;
  if (hasFields(cData.billingAddress)) return cData.billingAddress;
  if (hasFields(cData.customerAddress)) return cData.customerAddress;

  if (
    cData.street ||
    cData.street1 ||
    cData.address1 ||
    cData.city ||
    cData.suburb ||
    cData.state ||
    cData.zip ||
    cData.postcode ||
    cData.postalCode ||
    cData.poBox ||
    cData.box
  ) {
    return {
      address1: cData.address1 || '',
      street: cData.street || cData.street1 || '',
      street2: cData.street2 || '',
      city: cData.city || cData.suburb || '',
      state: cData.state || '',
      zip: cData.zip || cData.postcode || cData.postalCode || '',
      poBox: cData.poBox || cData.box || '',
    };
  }

  if (typeof cData.address === 'string' && cData.address.trim()) return cData.address.trim();
  if (typeof cData.billingAddress === 'string' && cData.billingAddress.trim()) return cData.billingAddress.trim();
  if (typeof cData.customerAddress === 'string' && cData.customerAddress.trim()) return cData.customerAddress.trim();
  return '';
}

/**
 * Generates a MailPlus Tax Invoice PDF matching the exact InvoiceDetailsDialog
 * print layout (logo badge, Bill To, 4-col Terms strip, 5-col Qty/Item/Details/Rate/Amount table,
 * Subtotal/GST/Total, MailPlus franchisee address & Commonwealth Bank / BPOINT footer).
 */
export function buildDebtInvoicePdfDataUri(
  invoice: InvoicePdfInput,
  company: InvoicePdfCompanyContext
): { name: string; url: string } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // 1. TOP HEADER: Dark charcoal "mailplus" badge (left) + "Tax Invoice" (right)
  doc.setFillColor(74, 79, 84); // #4a4f54
  doc.roundedRect(margin, y, 30, 10, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(252, 211, 77); // #fcd34d
  doc.text('mail', margin + 4, y + 6.8);
  const mailW = doc.getTextWidth('mail');
  doc.setTextColor(255, 255, 255);
  doc.text('plus', margin + 4.5 + mailW, y + 6.8);

  doc.setFont('times', 'normal');
  doc.setFontSize(21);
  doc.setTextColor(30, 41, 59); // #1e293b
  doc.text('Tax Invoice', pageWidth - margin, y + 7.5, { align: 'right' });

  y += 19;

  // 2. BILL TO (LEFT) & INVOICE DETAILS (RIGHT)
  const invoiceNumber =
    invoice.invoiceDocumentID || invoice.documentId || invoice.invoiceNum || invoice.id || 'N/A';
  const formattedDate = fmtAuDate(invoice.invoiceDate || invoice.date || invoice.periodEndDate);
  const formattedDueDate = fmtAuDate(invoice.dueDate || invoice.invoiceDueDate);
  const resolvedAbn = invoice.abn || invoice.companyAbn || company.abn || '';

  // Address resolution matching InvoiceDetailsDialog
  const hasAddrFields = (a: any): boolean =>
    Boolean(
      a &&
        typeof a === 'object' &&
        (a.street ||
          a.street1 ||
          a.street2 ||
          a.address1 ||
          a.city ||
          a.suburb ||
          a.state ||
          a.postcode ||
          a.postalCode ||
          a.zip ||
          a.poBox ||
          a.box)
    );

  const invoiceAddr = hasAddrFields(invoice.billingAddress)
    ? invoice.billingAddress
    : hasAddrFields(invoice.companyAddress)
    ? invoice.companyAddress
    : null;
  const compAddr = hasAddrFields(company.address) ? company.address : null;
  const srcAddr = invoiceAddr || compAddr;
  const poBoxLine = srcAddr?.poBox || srcAddr?.box || '';
  const streetLine =
    srcAddr?.street1 ||
    srcAddr?.street ||
    srcAddr?.address1 ||
    (!srcAddr && typeof company.address === 'string' ? company.address : '');
  const street2Line = srcAddr?.street2 || srcAddr?.address2 || '';
  const rawCity = srcAddr?.city || srcAddr?.suburb || '';
  const rawState = srcAddr?.state || '';
  const rawPostcode = srcAddr?.postcode || srcAddr?.postalCode || srcAddr?.zip || '';
  const cityStatePostcode = [rawCity, rawState, rawPostcode].filter(Boolean).join(' ');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO', margin, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Invoice #: ${invoiceNumber}`, pageWidth - margin, y, { align: 'right' });

  let leftY = y + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(company.companyName || 'Valued Customer', margin, leftY);
  leftY += 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (poBoxLine) {
    doc.text(String(poBoxLine), margin, leftY);
    leftY += 4;
  }
  if (streetLine) {
    const lines = doc.splitTextToSize(String(streetLine), 95);
    doc.text(lines, margin, leftY);
    leftY += lines.length * 4;
  }
  if (street2Line) {
    doc.text(String(street2Line), margin, leftY);
    leftY += 4;
  }
  if (cityStatePostcode) {
    doc.text(cityStatePostcode, margin, leftY);
    leftY += 4;
  }

  let rightY = y + 4.8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Date: ${formattedDate}`, pageWidth - margin, rightY, { align: 'right' });
  rightY += 4.3;
  doc.text(`Due Date: ${formattedDueDate}`, pageWidth - margin, rightY, { align: 'right' });
  rightY += 4.3;
  if (resolvedAbn) {
    doc.text(`ABN: ${resolvedAbn}`, pageWidth - margin, rightY, { align: 'right' });
    rightY += 4.3;
  }

  y = Math.max(leftY, rightY) + 6;

  // 3. 4-COLUMN GRAY TERMS STRIP (#e9ecef)
  const resolvedTerms =
    invoice.customerInvoiceTerms ||
    invoice.invoiceTerms ||
    invoice.terms ||
    company.customerInvoiceTerms ||
    'Net 15 Days';
  const periodFrom = fmtAuDate(invoice.periodStartDate || invoice.startDate || invoice.invoiceDate);
  const periodTo = fmtAuDate(invoice.periodEndDate || invoice.endDate || invoice.invoiceDate);
  const poNumber = invoice.customerPO || invoice.poNumber || invoice.customerPo || '-';

  doc.setFillColor(233, 236, 239); // #e9ecef
  doc.setDrawColor(203, 213, 225); // #cbd5e1
  doc.roundedRect(margin, y, contentWidth, 13, 1.5, 1.5, 'FD');

  const colW = contentWidth / 4;
  const stripCols: Array<[string, string]> = [
    ['Terms', String(resolvedTerms)],
    ['Services From', periodFrom],
    ['Service To', periodTo],
    ['PO #', String(poNumber || '-')],
  ];
  stripCols.forEach(([label, val], i) => {
    const cx = margin + colW * i + colW / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, cx, y + 4.8, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(val, cx, y + 9.8, { align: 'center' });
  });

  y += 18;

  // 4. LINE ITEMS TABLE (Qty | Item | Details | Rate | Amount)
  const tableHeaderH = 8.5;
  doc.setFillColor(233, 236, 239); // #e9ecef
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, tableHeaderH, 'FD');

  const colQtyCenter = margin + 8;
  const colItemX = margin + 18;
  const colDetailsX = margin + 104;
  const colRateRight = margin + 150;
  const colAmountRight = pageWidth - margin - 3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Qty', colQtyCenter, y + 5.7, { align: 'center' });
  doc.text('Item', colItemX, y + 5.7);
  doc.text('Details', colDetailsX, y + 5.7);
  doc.text('Rate', colRateRight, y + 5.7, { align: 'right' });
  doc.text('Amount', colAmountRight, y + 5.7, { align: 'right' });

  const tableStartY = y;
  y += tableHeaderH;

  const parsedItems = getInvoiceLineItems(invoice);
  const totalIncGst = Number(invoice.invoiceTotal || 0);

  const rows =
    parsedItems.length > 0
      ? parsedItems
      : [
          {
            qty: 1,
            service: invoice.invoiceType || 'Standard Service',
            itemDetails: '',
            rate: totalIncGst,
            totalAmount: totalIncGst,
          },
        ];

  doc.setFontSize(8.5);
  for (let i = 0; i < rows.length; i++) {
    const item = rows[i];
    const itemWrapped = doc.splitTextToSize(String(item.service || ''), 82);
    const detailsWrapped = item.itemDetails
      ? doc.splitTextToSize(String(item.itemDetails), 28)
      : [];
    const maxLines = Math.max(1, itemWrapped.length, detailsWrapped.length);
    const rowH = Math.max(8, maxLines * 4 + 3.5);

    if (y + rowH > pageHeight - 40) {
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, tableStartY, contentWidth, y - tableStartY);
      doc.addPage();
      y = 18;
    }

    const textY = y + 5.2;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text(String(item.qty ?? 1), colQtyCenter, textY, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(itemWrapped, colItemX, textY);

    if (detailsWrapped.length > 0) {
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(detailsWrapped, colDetailsX, textY);
      doc.setFontSize(8.5);
    }

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(fmtMoney(Number(item.rate || 0)), colRateRight, textY, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(fmtMoney(Number(item.totalAmount || 0)), colAmountRight, textY, { align: 'right' });

    y += rowH;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);
  }

  // Outer border around table
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, tableStartY, contentWidth, y - tableStartY);

  y += 7;

  // 5. FINANCIAL TOTALS (RIGHT ALIGNED)
  const subtotal = Number((totalIncGst / 1.1).toFixed(2));
  const gstAmount = Number((totalIncGst - subtotal).toFixed(2));

  const totalsBoxX = pageWidth - margin - 68;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal', totalsBoxX, y);
  doc.setFont('helvetica', 'normal');
  doc.text(fmtMoney(subtotal), pageWidth - margin - 2, y, { align: 'right' });
  y += 5.5;

  doc.setFont('helvetica', 'bold');
  doc.text('GST', totalsBoxX, y);
  doc.setFont('helvetica', 'normal');
  doc.text(fmtMoney(gstAmount), pageWidth - margin - 2, y, { align: 'right' });
  y += 4;

  doc.setFillColor(233, 236, 239); // #e9ecef
  doc.setDrawColor(203, 213, 225);
  doc.rect(totalsBoxX - 3, y, 71, 8.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Total', totalsBoxX, y + 5.7);
  doc.text(fmtMoney(totalIncGst), pageWidth - margin - 2, y + 5.7, { align: 'right' });

  y += 16;

  // 6. FRANCHISEE & DIRECT DEPOSIT INFORMATION FOOTER
  if (y > pageHeight - 62) {
    doc.addPage();
    y = 20;
  }

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  const rawFranchisee = String(
    invoice.franchiseeName ||
      invoice.franchisee ||
      invoice.territoryName ||
      company.franchiseeName ||
      ''
  ).trim();
  const cleanFranchisee = rawFranchisee.replace(/^mail\s*plus\s*/i, '').trim();
  const displayFranchiseeWithPrefix = cleanFranchisee ? `MailPlus ${cleanFranchisee}` : 'MailPlus';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(displayFranchiseeWithPrefix, margin, y);
  const franW = doc.getTextWidth(displayFranchiseeWithPrefix);
  doc.line(margin, y + 0.8, margin + franW, y + 0.8);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  for (const line of [
    'GPO Box 586',
    'Sydney NSW 2001',
    'Ph: 1300 65 65 95',
    'Fax: 1300 65 65 94',
    'Email:',
    'remittance@mailplus.com.au',
  ]) {
    doc.text(line, margin, y);
    y += 3.9;
  }

  y += 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Direct Deposit Information', margin, y);
  const ddW = doc.getTextWidth('Direct Deposit Information');
  doc.line(margin, y + 0.8, margin + ddW, y + 0.8);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  const resolvedMaap = String(
    invoice.maapBankAcctNo ||
      invoice.maap_bank_acct_no ||
      invoice.maapBankAccountNo ||
      invoice.accountNo ||
      company.maapBankAcctNo ||
      ''
  ).trim();
  const bankLines = [
    'Commonwealth Bank of Australia',
    'Mail Plus Pty Ltd',
    '067-965',
    ...(resolvedMaap ? [resolvedMaap] : []),
    'Pay with credit card online at',
    'https://www.bpoint.com.au/pay/mailplus',
  ];
  bankLines.forEach((line, idx) => {
    doc.text(line, margin, y);
    if (idx === bankLines.length - 1) {
      const urlW = doc.getTextWidth(line);
      doc.line(margin, y + 0.8, margin + urlW, y + 0.8);
    }
    y += 3.9;
  });

  // Page footer "1 of 1"
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${p} of ${totalPages}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
  }

  const safeDocId = String(invoiceNumber).replace(/[^a-zA-Z0-9_-]/g, '_');
  const dataUri = doc.output('datauristring');

  return {
    name: `Invoice-${safeDocId}.pdf`,
    url: dataUri,
  };
}

export interface StatementPdfInput {
  companyName: string;
  accountNumber?: string;
  abn?: string;
  invoices: DebtInvoice[];
  statementItems?: DebtStatementItem[];
}

/**
 * Generates a NetSuite-style MailPlus Account Statement PDF as a base64 data URI
 * suitable for email attachment and in-dialog PDF preview.
 */
export function buildDebtStatementPdfDataUri(input: StatementPdfInput): { name: string; url: string } {
  const { companyName, accountNumber, abn, invoices, statementItems } = input;

  const effectiveItems: DebtStatementItem[] =
    statementItems && statementItems.length > 0
      ? statementItems
      : invoices.map((inv) => ({
          id: inv.id,
          type: 'invoice' as const,
          reference: inv.invoiceDocumentID,
          date: inv.invoiceDate || 'N/A',
          dueDate: inv.dueDate || 'Past Due',
          daysOverdue: inv.daysOverdue,
          taxTotal: inv.gstTotal,
          invoiceTotal: inv.invoiceTotal,
          amount: Number(inv.invoiceTotal || 0),
        }));

  const { rows, aging } = computeStatementLedger(effectiveItems, companyName, accountNumber);
  const statementDate = new Date().toLocaleDateString('en-AU');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Top Header: Mail Plus Pty Ltd (Left) & Statement Meta (Right)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(17, 24, 39);
  doc.text('Mail Plus Pty Ltd', margin, y);

  doc.setFontSize(16);
  doc.text('Statement', pageWidth - margin, y, { align: 'right' });

  let leftY = y + 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(55, 65, 81);
  for (const line of [
    'GPO Box 586',
    'Sydney NSW 2001',
    'Ph: 1300 65 65 95',
    'Fax: 1300 65 65 94',
    'Email: remittance@mailplus.com.au',
    'ABN 45 609 801 194',
  ]) {
    doc.text(line, margin, leftY);
    leftY += 4;
  }

  let rightY = y + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text('Date:', pageWidth - margin - 38, rightY);
  doc.setFont('helvetica', 'normal');
  doc.text(statementDate, pageWidth - margin, rightY, { align: 'right' });
  rightY += 5;

  doc.setFont('helvetica', 'bold');
  doc.text('Amount Due:', pageWidth - margin - 38, rightY);
  doc.text(formatStatementCurrency(aging.amountDue), pageWidth - margin, rightY, { align: 'right' });

  y = Math.max(leftY, rightY) + 6;

  // Bill To
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text('Bill To', margin + 4, y);
  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(companyName || 'Valued Customer', margin + 4, y);
  y += 4;
  if (accountNumber) {
    doc.text(`Account: ${accountNumber}`, margin + 4, y);
    y += 4;
  }
  if (abn) {
    doc.text(`ABN: ${abn}`, margin + 4, y);
    y += 4;
  }

  y += 4;

  // Ledger Table Header
  const drawLedgerHeader = (topY: number) => {
    doc.setFillColor(156, 163, 175); // #9ca3af
    doc.rect(margin, topY, contentWidth, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('Date', margin + 2, topY + 5);
    doc.text('Description', margin + 22, topY + 5);
    doc.text('Tax', margin + 102, topY + 5, { align: 'right' });
    doc.text('Inv Total', margin + 122, topY + 5, { align: 'right' });
    doc.text('Charge', margin + 141, topY + 5, { align: 'right' });
    doc.text('Payment', margin + 160, topY + 5, { align: 'right' });
    doc.text('Balance', pageWidth - margin - 2, topY + 5, { align: 'right' });
  };

  drawLedgerHeader(y);
  let tableTopY = y;
  y += 7.5;

  doc.setFontSize(7.5);
  for (const row of rows) {
    const descLines = doc.splitTextToSize(row.formattedDescription || '', 62);
    const rowH = Math.max(6.5, descLines.length * 3.8 + 2.5);

    if (y + rowH > pageHeight - 40) {
      doc.setDrawColor(156, 163, 175);
      doc.rect(margin, tableTopY, contentWidth, y - tableTopY);
      doc.addPage();
      y = 16;
      drawLedgerHeader(y);
      tableTopY = y;
      y += 7.5;
    }

    const textY = y + 4.3;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(17, 24, 39);
    doc.text(String(row.item.date || ''), margin + 2, textY);
    doc.text(descLines, margin + 22, textY);
    if (row.item.taxTotal != null) {
      doc.text(formatStatementNumber(row.item.taxTotal), margin + 102, textY, { align: 'right' });
    }
    if (row.item.invoiceTotal != null && row.item.type === 'invoice') {
      doc.text(formatStatementNumber(row.item.invoiceTotal), margin + 122, textY, { align: 'right' });
    }
    if (row.charge !== null) {
      doc.text(formatStatementNumber(row.charge), margin + 141, textY, { align: 'right' });
    }
    if (row.payment !== null) {
      doc.setTextColor(21, 128, 61);
      doc.text(formatStatementNumber(row.payment), margin + 160, textY, { align: 'right' });
      doc.setTextColor(17, 24, 39);
    }
    doc.setFont('helvetica', 'bold');
    doc.text(formatStatementNumber(row.runningBalance), pageWidth - margin - 2, textY, { align: 'right' });

    y += rowH;
    doc.setDrawColor(229, 231, 235);
    doc.line(margin, y, pageWidth - margin, y);
  }

  doc.setDrawColor(156, 163, 175);
  doc.rect(margin, tableTopY, contentWidth, y - tableTopY);

  y += 8;
  if (y > pageHeight - 36) {
    doc.addPage();
    y = 20;
  }

  // Aging Summary Table
  doc.setFillColor(156, 163, 175);
  doc.rect(margin, y, contentWidth, 7.5, 'F');
  const aColW = contentWidth / 6;
  const agingCols: Array<[string, string]> = [
    ['Current', formatStatementNumber(aging.current)],
    ['1-30 Days', formatStatementNumber(aging.days1to30)],
    ['31-60 Days', formatStatementNumber(aging.days31to60)],
    ['61-90 Days', formatStatementNumber(aging.days61to90)],
    ['Over 90 Days', formatStatementNumber(aging.over90)],
    ['Amount Due', formatStatementCurrency(aging.amountDue)],
  ];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  agingCols.forEach(([label], idx) => {
    doc.text(label, margin + aColW * idx + aColW - 3, y + 5, { align: 'right' });
  });

  y += 7.5;
  doc.setDrawColor(156, 163, 175);
  doc.rect(margin, y, contentWidth, 8);
  doc.setTextColor(17, 24, 39);
  agingCols.forEach(([, val], idx) => {
    doc.setFont('helvetica', idx === 5 ? 'bold' : 'normal');
    doc.text(val, margin + aColW * idx + aColW - 3, y + 5.5, { align: 'right' });
  });

  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(75, 85, 99);
  doc.text('End of Statement', margin, y);

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${p} of ${totalPages}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
  }

  const safeCompany = String(companyName || 'Customer')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);

  return {
    name: `Statement-${safeCompany}.pdf`,
    url: doc.output('datauristring'),
  };
}
