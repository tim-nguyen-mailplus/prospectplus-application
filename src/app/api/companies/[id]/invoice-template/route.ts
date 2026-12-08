import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import type { CustomerInvoiceTemplate } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * GET /api/companies/[id]/invoice-template
 * Retrieves the customer's invoice template if one exists.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const companyId = String(id || '').trim();

    if (!companyId) {
      return NextResponse.json({ success: false, error: 'Missing company ID' }, { status: 400 });
    }

    // Check companies subcollection
    const templateDoc = await db
      .collection('companies')
      .doc(companyId)
      .collection('invoice_templates')
      .doc('default')
      .get();

    if (templateDoc.exists) {
      return NextResponse.json({ success: true, template: templateDoc.data() });
    }

    // Fallback to leads subcollection
    const leadTemplateDoc = await db
      .collection('leads')
      .doc(companyId)
      .collection('invoice_templates')
      .doc('default')
      .get();

    if (leadTemplateDoc.exists) {
      return NextResponse.json({ success: true, template: leadTemplateDoc.data() });
    }

    return NextResponse.json({ success: true, template: null });
  } catch (error: any) {
    console.error('[API /api/companies/[id]/invoice-template] GET error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch invoice template' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/companies/[id]/invoice-template
 * Saves or updates the single invoice template for this customer.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const companyId = String(id || '').trim();

    if (!companyId) {
      return NextResponse.json({ success: false, error: 'Missing company ID' }, { status: 400 });
    }

    const body = await req.json();
    if (!body || !Array.isArray(body.lines)) {
      return NextResponse.json(
        { success: false, error: 'Invalid template payload. lines array is required.' },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();

    // Check existing template to preserve createdAt
    const existingSnap = await db
      .collection('companies')
      .doc(companyId)
      .collection('invoice_templates')
      .doc('default')
      .get();

    const createdAt = existingSnap.exists ? existingSnap.data()?.createdAt || nowIso : nowIso;

    const rawInvoiceType = String(body.invoiceType || '').trim();
    const lowerInvoiceType = rawInvoiceType.toLowerCase();
    const resolvedInvoiceType =
      !rawInvoiceType ||
      rawInvoiceType === '- None -' ||
      lowerInvoiceType === 'service invoice' ||
      lowerInvoiceType === 'serivce invoice' ||
      lowerInvoiceType === 'serivce' ||
      lowerInvoiceType === 'standard service'
        ? 'Service'
        : rawInvoiceType;

    const templateData: CustomerInvoiceTemplate = {
      id: 'default',
      companyId,
      customerId: body.customerId || companyId,
      companyName: body.companyName || '',
      invoiceType: resolvedInvoiceType,
      location: body.location || '',
      department: body.department || '',
      includeAdminFee: Boolean(body.includeAdminFee),
      adminFeeQty: Number(body.adminFeeQty || 1),
      adminFeeRate: Number(body.adminFeeRate || 9.00),
      includeFuelSurcharge: body.includeFuelSurcharge !== undefined ? Boolean(body.includeFuelSurcharge) : true,
      lines: body.lines || [],
      billingAddressOverride: body.billingAddressOverride || undefined,
      createdAt,
      updatedAt: nowIso,
      updatedBy: {
        uid: body.requestorUid || body.userContext?.uid || '',
        name: body.requestorName || body.userContext?.name || 'Administrator',
        email: body.requestorEmail || body.userContext?.email || '',
        role: body.requestorRole || body.userContext?.role || 'Admin',
      }
    };

    // Save to companies subcollection
    const compRef = db.collection('companies').doc(companyId);
    await compRef.collection('invoice_templates').doc('default').set(templateData, { merge: false });

    // Update parent doc flag
    await compRef.set(
      {
        hasInvoiceTemplate: true,
        invoiceTemplateUpdatedAt: nowIso
      },
      { merge: true }
    );

    // Also mirror to leads if doc exists
    try {
      const leadRef = db.collection('leads').doc(companyId);
      const leadSnap = await leadRef.get();
      if (leadSnap.exists) {
        await leadRef.collection('invoice_templates').doc('default').set(templateData, { merge: false });
        await leadRef.set(
          {
            hasInvoiceTemplate: true,
            invoiceTemplateUpdatedAt: nowIso
          },
          { merge: true }
        );
      }
    } catch {
      // Ignore mirror failures
    }

    return NextResponse.json({ success: true, template: templateData });
  } catch (error: any) {
    console.error('[API /api/companies/[id]/invoice-template] POST error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to save invoice template' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/companies/[id]/invoice-template
 * Deletes the customer's template.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const companyId = String(id || '').trim();

    if (!companyId) {
      return NextResponse.json({ success: false, error: 'Missing company ID' }, { status: 400 });
    }

    // Delete from companies subcollection
    const compRef = db.collection('companies').doc(companyId);
    await compRef.collection('invoice_templates').doc('default').delete();
    await compRef.set(
      {
        hasInvoiceTemplate: false,
        invoiceTemplateUpdatedAt: null
      },
      { merge: true }
    );

    // Delete from leads subcollection
    try {
      const leadRef = db.collection('leads').doc(companyId);
      await leadRef.collection('invoice_templates').doc('default').delete();
      await leadRef.set(
        {
          hasInvoiceTemplate: false,
          invoiceTemplateUpdatedAt: null
        },
        { merge: true }
      );
    } catch {}

    return NextResponse.json({ success: true, message: 'Invoice template deleted successfully' });
  } catch (error: any) {
    console.error('[API /api/companies/[id]/invoice-template] DELETE error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to delete invoice template' },
      { status: 500 }
    );
  }
}
