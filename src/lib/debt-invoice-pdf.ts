import { jsPDF } from 'jspdf';
import { getInvoiceLineItems } from './utils';

export interface InvoicePdfInput {
  id: string;
  invoiceDocumentID: string;
  invoiceDate?: string;
  dueDate?: string;
  daysOverdue?: number;
  invoiceTotal: number;
  subtotalExGst?: number;
  gstTotal?: number;
  status?: string;
  customerPO?: string;
  lines?: any[];
}

export interface InvoicePdfCompanyContext {
  companyName: string;
  accountNumber?: string;
  abn?: string;
  address?: string;
  maapBankAcctNo?: string;
}

function fmtMoney(val: number): string {
  return `$${Number(val || 0).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Generates a MailPlus Tax Invoice PDF as a base64 data URI suitable for
 * email attachment via `sendPhysicalEmail`.
 */
export function buildDebtInvoicePdfDataUri(
  invoice: InvoicePdfInput,
  company: InvoicePdfCompanyContext
): { name: string; url: string } {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Header Banner (MailPlus Navy #095c7b)
  doc.setFillColor(9, 92, 123);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('MAILPLUS AUSTRALIA', margin, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Mail Plus Pty Ltd  |  ABN 45 609 801 194  |  GPO Box 586, Sydney NSW 2001', margin, 21);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TAX INVOICE', pageWidth - margin, 16, { align: 'right' });

  y = 38;

  // Bill To (Left) & Invoice Meta (Right)
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('BILL TO', margin, y);
  doc.text('INVOICE DETAILS', pageWidth - margin - 62, y);

  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(company.companyName || 'Valued Customer', margin, y);

  let leftY = y + 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (company.accountNumber) {
    doc.text(`Account: ${company.accountNumber}`, margin, leftY);
    leftY += 4.5;
  }
  if (company.abn) {
    doc.text(`ABN: ${company.abn}`, margin, leftY);
    leftY += 4.5;
  }
  if (company.address) {
    const addrLines = doc.splitTextToSize(company.address, 95);
    doc.text(addrLines, margin, leftY);
    leftY += addrLines.length * 4.2;
  }

  // Right Meta Box
  const metaX = pageWidth - margin - 62;
  let rightY = y;
  const metaRows: Array<[string, string]> = [
    ['Invoice #:', invoice.invoiceDocumentID || invoice.id],
    ['Invoice Date:', invoice.invoiceDate || '-'],
    ['Due Date:', invoice.dueDate || '-'],
    ['Status:', invoice.daysOverdue && invoice.daysOverdue > 0 ? `Overdue (${invoice.daysOverdue}d)` : invoice.status || 'Open'],
  ];
  if (invoice.customerPO) {
    metaRows.push(['Customer PO#:', invoice.customerPO]);
  }
  for (const [k, v] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(k, metaX, rightY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(String(v), pageWidth - margin, rightY, { align: 'right' });
    rightY += 5;
  }

  y = Math.max(leftY, rightY) + 8;

  // Line Items Table Header
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 8, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  doc.line(margin, y + 8, pageWidth - margin, y + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Description', margin + 2, y + 5.5);
  doc.text('Qty', margin + 108, y + 5.5, { align: 'right' });
  doc.text('Rate (ex GST)', margin + 138, y + 5.5, { align: 'right' });
  doc.text('Amount', pageWidth - margin - 2, y + 5.5, { align: 'right' });
  y += 12;

  const rawLines: any[] = getInvoiceLineItems(invoice);
  const effectiveLines: any[] =
    rawLines.length > 0
      ? rawLines
      : [
          {
            description: `MailPlus Services — Invoice ${invoice.invoiceDocumentID || invoice.id}`,
            quantity: 1,
            rate: invoice.subtotalExGst ?? invoice.invoiceTotal / 1.1,
            amount: invoice.subtotalExGst ?? invoice.invoiceTotal / 1.1,
          },
        ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  for (const line of effectiveLines.slice(0, 30)) {
    const desc = String(
      line.description || line.itemName || line.item || line.name || 'Service Charge'
    );
    const qty = Number(line.quantity ?? line.qty ?? 1) || 1;
    const lineAmt = Number(line.amount ?? line.amountExGst ?? line.total ?? line.rate ?? 0);
    const rate = Number(line.rate ?? line.unitPrice ?? (qty > 0 ? lineAmt / qty : lineAmt));

    const wrapped = doc.splitTextToSize(desc, 94);
    if (y + wrapped.length * 4.5 > 245) {
      doc.addPage();
      y = 20;
    }

    doc.setTextColor(15, 23, 42);
    doc.text(wrapped, margin + 2, y);
    doc.text(String(qty), margin + 108, y, { align: 'right' });
    doc.text(fmtMoney(rate), margin + 138, y, { align: 'right' });
    doc.text(fmtMoney(lineAmt), pageWidth - margin - 2, y, { align: 'right' });

    y += Math.max(6, wrapped.length * 4.5) + 1.5;
    doc.setDrawColor(241, 245, 249);
    doc.line(margin, y - 1, pageWidth - margin, y - 1);
  }

  y += 4;
  const totalIncGst = Number(invoice.invoiceTotal || 0);
  const gst =
    invoice.gstTotal !== undefined && invoice.gstTotal !== null
      ? Number(invoice.gstTotal)
      : Number((totalIncGst - totalIncGst / 1.1).toFixed(2));
  const subtotal =
    invoice.subtotalExGst !== undefined && invoice.subtotalExGst !== null
      ? Number(invoice.subtotalExGst)
      : Number((totalIncGst - gst).toFixed(2));

  // Totals Block (Right Aligned)
  const totalsX = pageWidth - margin - 68;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('Subtotal (ex GST):', totalsX, y);
  doc.setTextColor(15, 23, 42);
  doc.text(fmtMoney(subtotal), pageWidth - margin - 2, y, { align: 'right' });
  y += 5.5;

  doc.setTextColor(71, 85, 105);
  doc.text('GST (10%):', totalsX, y);
  doc.setTextColor(15, 23, 42);
  doc.text(fmtMoney(gst), pageWidth - margin - 2, y, { align: 'right' });
  y += 6.5;

  doc.setFillColor(9, 92, 123);
  doc.rect(totalsX - 4, y - 4.5, 74, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('TOTAL DUE (AUD):', totalsX, y + 1.5);
  doc.text(fmtMoney(totalIncGst), pageWidth - margin - 2, y + 1.5, { align: 'right' });

  y += 16;

  // EFT Remittance Footer Box
  if (y > 245) {
    doc.addPage();
    y = 20;
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 28, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(9, 92, 123);
  doc.text('DIRECT DEPOSIT / EFT REMITTANCE DETAILS', margin + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Bank: National Australia Bank (NAB)   |   Account Name: MailPlus Australia Pty Ltd', margin + 4, y + 12);
  doc.text(
    `BSB: 082-057   |   Account No: ${company.maapBankAcctNo || '18-472-9014'}   |   Ref: ${
      company.accountNumber || company.companyName
    }`,
    margin + 4,
    y + 17.5
  );
  doc.text('Please email remittance advice to remittance@mailplus.com.au', margin + 4, y + 23);

  const safeDocId = String(invoice.invoiceDocumentID || invoice.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  const dataUri = doc.output('datauristring');

  return {
    name: `Invoice-${safeDocId}.pdf`,
    url: dataUri,
  };
}
