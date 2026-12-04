import { jsPDF } from 'jspdf';
import { addDays } from 'date-fns';
import { getInvoiceLineItems, isFuelSurchargeLineItem, safeFormatDate } from './utils';
import { MAILPLUS_OG_LOGO_DATA_URI } from './mailplus-logo-data';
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
 * Generates a MailPlus Tax Invoice PDF matching the redesigned InvoiceDetailsDialog
 * print layout (og-image.jpg logo, Bill To, 4-col Terms strip, 5-col Qty/Item/Details/Rate/Amount table,
 * Surcharge above Subtotal/GST/Total, and 2-col MailPlus remittance & Direct Deposit footer).
 */
function buildDebtInvoicePdfDoc(
  invoice: InvoicePdfInput,
  company: InvoicePdfCompanyContext
): { name: string; doc: jsPDF } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 15;

  // 1. TOP HEADER: MailPlus og-image.jpg logo (left) + "Tax Invoice" (right)
  try {
    doc.addImage(MAILPLUS_OG_LOGO_DATA_URI, 'JPEG', margin, y, 15, 15);
  } catch {
    // Fallback badge if image decoding fails in a restricted runtime
    doc.setFillColor(9, 92, 123);
    doc.roundedRect(margin, y, 15, 15, 2, 2, 'F');
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42); // #0f172a
  doc.text('MailPlus Australia', margin + 18.5, y + 6.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139); // #64748b
  doc.text('Business logistics, made simple.', margin + 18.5, y + 10.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(9, 92, 123); // #095c7b
  doc.text('Tax Invoice', pageWidth - margin, y + 9.5, { align: 'right' });

  y += 18.5;
  doc.setDrawColor(9, 92, 123);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setLineWidth(0.2);
  y += 7;

  // 2. BILL TO (LEFT) & INVOICE DETAILS (RIGHT)
  const invoiceNumber =
    invoice.invoiceDocumentID || invoice.documentId || invoice.invoiceNum || invoice.id || 'N/A';
  const rawDateStr = invoice.invoiceDate || invoice.date || invoice.periodEndDate;
  const formattedDate = fmtAuDate(rawDateStr);
  const resolvedTerms =
    invoice.customerInvoiceTerms ||
    invoice.invoiceTerms ||
    invoice.terms ||
    company.customerInvoiceTerms ||
    'Net 15 Days';

  let formattedDueDate = fmtAuDate(invoice.dueDate || invoice.invoiceDueDate);
  if ((!formattedDueDate || formattedDueDate === '-') && rawDateStr) {
    const cleaned = String(rawDateStr).trim().replace(/\s*\([^)]*\)$/, '');
    const slashParts = cleaned.split('/');
    let baseDate: Date | null = null;
    if (slashParts.length === 3 && slashParts[0] && slashParts[1] && slashParts[2]) {
      const [day, month, year] = slashParts.map(Number);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        baseDate = new Date(year < 100 ? 2000 + year : year, month - 1, day);
      }
    }
    if (!baseDate || isNaN(baseDate.getTime())) {
      const parsed = new Date(cleaned);
      if (!isNaN(parsed.getTime())) baseDate = parsed;
    }
    if (baseDate && !isNaN(baseDate.getTime())) {
      const lowerTerms = String(resolvedTerms).toLowerCase();
      const termDays =
        lowerTerms.includes('receipt') ||
        lowerTerms.includes('immediate') ||
        lowerTerms.includes('cod')
          ? 0
          : parseInt(String(resolvedTerms).match(/\d+/)?.[0] || '15', 10) || 15;
      formattedDueDate = fmtAuDate(addDays(baseDate, termDays).toISOString());
    }
  }
  const resolvedAbn =
    String(
      invoice.abn ||
        invoice.companyAbn ||
        invoice.billingAddress?.abn ||
        invoice.companyAddress?.abn ||
        invoice.custentity_abn ||
        company.abn ||
        company.address?.abn ||
        ''
    ).trim() || '14151268106';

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
  doc.setFontSize(7.5);
  doc.setTextColor(9, 92, 123);
  doc.text('BILL TO', margin, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Invoice #: ${invoiceNumber}`, pageWidth - margin, y, { align: 'right' });

  let leftY = y + 4.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(company.companyName || 'Valued Customer', margin, leftY);
  leftY += 4.3;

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

  let rightY = y + 5;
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

  // 3. 4-COLUMN TERMS STRIP (#f8fafc)
  const periodFrom = fmtAuDate(invoice.periodStartDate || invoice.startDate || invoice.invoiceDate);
  const periodTo = fmtAuDate(invoice.periodEndDate || invoice.endDate || invoice.invoiceDate);
  const poNumber = invoice.customerPO || invoice.poNumber || invoice.customerPo || '-';

  doc.setFillColor(248, 250, 252); // #f8fafc
  doc.setDrawColor(203, 213, 225); // #cbd5e1
  doc.roundedRect(margin, y, contentWidth, 13.5, 1.5, 1.5, 'FD');

  const colW = contentWidth / 4;
  const stripCols: Array<[string, string]> = [
    ['TERMS', String(resolvedTerms)],
    ['SERVICES FROM', periodFrom],
    ['SERVICE TO', periodTo],
    ['PO #', String(poNumber || '-')],
  ];
  stripCols.forEach(([label, val], i) => {
    const cx = margin + colW * i + colW / 2;
    if (i > 0) {
      doc.setDrawColor(226, 232, 240);
      doc.line(margin + colW * i, y + 2.5, margin + colW * i, y + 11);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(label, cx, y + 4.8, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(val, cx, y + 10.1, { align: 'center' });
  });

  y += 18.5;

  // 4. LINE ITEMS TABLE (Qty | Item | Details | Rate | Amount) — Fuel Surcharge excluded here
  const tableHeaderH = 8.5;
  doc.setFillColor(241, 245, 249); // #f1f5f9
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, tableHeaderH, 'F');
  doc.setDrawColor(9, 92, 123);
  doc.setLineWidth(0.45);
  doc.line(margin, y + tableHeaderH, pageWidth - margin, y + tableHeaderH);
  doc.setLineWidth(0.2);

  const colQtyCenter = margin + 8;
  const colItemX = margin + 18;
  const colDetailsX = margin + 104;
  const colRateRight = margin + 150;
  const colAmountRight = pageWidth - margin - 3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Qty', colQtyCenter, y + 5.7, { align: 'center' });
  doc.text('Item', colItemX, y + 5.7);
  doc.text('Details', colDetailsX, y + 5.7);
  doc.text('Rate', colRateRight, y + 5.7, { align: 'right' });
  doc.text('Amount', colAmountRight, y + 5.7, { align: 'right' });

  const tableStartY = y;
  y += tableHeaderH;

  const allParsedItems = getInvoiceLineItems(invoice);
  const surchargeItems = allParsedItems.filter((it) => isFuelSurchargeLineItem(it));
  const parsedItems = allParsedItems.filter((it) => !isFuelSurchargeLineItem(it));
  const surchargeFromLines = surchargeItems.reduce((sum, it) => sum + Number(it.totalAmount || 0), 0);
  const surchargeAmount =
    surchargeFromLines > 0
      ? Number(surchargeFromLines.toFixed(2))
      : Number(invoice.fuelSurchargeAmount || 0) > 0
      ? Number(Number(invoice.fuelSurchargeAmount).toFixed(2))
      : 0;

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

    if (y + rowH > pageHeight - 45) {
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

  // 5. FINANCIAL TOTALS (RIGHT ALIGNED) — Surcharge just above Subtotal
  const subtotal = Number((totalIncGst / 1.1).toFixed(2));
  const gstAmount = Number((totalIncGst - subtotal).toFixed(2));

  const totalsBoxX = pageWidth - margin - 68;
  doc.setFontSize(8.5);

  if (surchargeAmount > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text('Surcharge', totalsBoxX, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(fmtMoney(surchargeAmount), pageWidth - margin - 2, y, { align: 'right' });
    y += 5.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal', totalsBoxX, y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(fmtMoney(subtotal), pageWidth - margin - 2, y, { align: 'right' });
  y += 5.5;

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('GST', totalsBoxX, y);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(fmtMoney(gstAmount), pageWidth - margin - 2, y, { align: 'right' });
  y += 4;

  doc.setFillColor(240, 247, 249); // Soft MailPlus teal tint
  doc.setDrawColor(9, 92, 123);
  doc.rect(totalsBoxX - 3, y, 71, 8.8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(9, 92, 123);
  doc.text('Total', totalsBoxX, y + 5.8);
  doc.setTextColor(15, 23, 42);
  doc.text(fmtMoney(totalIncGst), pageWidth - margin - 2, y + 5.8, { align: 'right' });

  y += 16;

  // 6. FRANCHISEE & DIRECT DEPOSIT INFORMATION FOOTER (2-COLUMN BALANCED LAYOUT)
  if (y > pageHeight - 48) {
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

  const footerStartY = y;
  let col1Y = footerStartY;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(9, 92, 123);
  doc.text(displayFranchiseeWithPrefix, margin, col1Y);
  col1Y += 4.6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  for (const line of [
    'GPO Box 586, Sydney NSW 2001',
    'Ph: 1300 65 65 95  |  Fax: 1300 65 65 94',
    'Email: remittance@mailplus.com.au',
  ]) {
    doc.text(line, margin, col1Y);
    col1Y += 4;
  }

  const col2X = margin + contentWidth / 2 + 4;
  let col2Y = footerStartY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(9, 92, 123);
  doc.text('Direct Deposit Information', col2X, col2Y);
  col2Y += 4.6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const resolvedMaap = String(
    invoice.maapBankAcctNo ||
      invoice.maap_bank_acct_no ||
      invoice.maapBankAccountNo ||
      invoice.accountNo ||
      company.maapBankAcctNo ||
      ''
  ).trim();
  const bankLines = [
    'Commonwealth Bank of Australia  |  Mail Plus Pty Ltd',
    resolvedMaap ? `BSB: 067-965  |  Account: ${resolvedMaap}` : 'BSB: 067-965',
    'Pay with credit card online at:',
    'https://www.bpoint.com.au/pay/mailplus',
  ];
  bankLines.forEach((line, idx) => {
    doc.text(line, col2X, col2Y);
    if (idx === bankLines.length - 1) {
      doc.setTextColor(9, 92, 123);
      const urlW = doc.getTextWidth(line);
      doc.setDrawColor(9, 92, 123);
      doc.line(col2X, col2Y + 0.8, col2X + urlW, col2Y + 0.8);
      doc.setTextColor(51, 65, 85);
    }
    col2Y += 4;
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
  return {
    name: `Invoice-${safeDocId}.pdf`,
    doc,
  };
}

/**
 * Generates a MailPlus Tax Invoice PDF as a base64 data URI.
 */
export function buildDebtInvoicePdfDataUri(
  invoice: InvoicePdfInput,
  company: InvoicePdfCompanyContext
): { name: string; url: string } {
  const { name, doc } = buildDebtInvoicePdfDoc(invoice, company);
  return {
    name,
    url: doc.output('datauristring'),
  };
}

/**
 * Generates the MailPlus Tax Invoice PDF and triggers the browser print dialog
 * for that exact PDF document.
 */
export function printDebtInvoicePdf(
  invoice: InvoicePdfInput,
  company: InvoicePdfCompanyContext
): void {
  const { doc } = buildDebtInvoicePdfDoc(invoice, company);
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  iframe.src = blobUrl;

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
    URL.revokeObjectURL(blobUrl);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (win) {
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
      } else {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    }
    setTimeout(cleanup, 60_000);
  };

  document.body.appendChild(iframe);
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
