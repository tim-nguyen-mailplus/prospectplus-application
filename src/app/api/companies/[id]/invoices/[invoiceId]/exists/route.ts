import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string }> }
) {
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const providedKey = apiKeyHeader || apiKeyQuery;

  const API_KEY = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (API_KEY && providedKey !== API_KEY) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized. Please provide a valid X-API-KEY or api_key parameter.' },
      { status: 401 }
    );
  }

  try {
    const resolvedParams = await params;
    const rawCompanyId = resolvedParams.id;
    const invoiceId = resolvedParams.invoiceId;

    if (!rawCompanyId || !invoiceId) {
      return NextResponse.json(
        { success: false, message: 'Missing required parameters: companyId or invoiceId' },
        { status: 400 }
      );
    }

    // Strict lookup by companies document ID only
    const companyDocId = String(rawCompanyId).trim();
    const companyDoc = await db.collection('companies').doc(companyDocId).get();

    if (!companyDoc.exists) {
      return NextResponse.json({
        success: true,
        exists: false,
        message: 'Company not found'
      });
    }

    const invoicesRef = db.collection('companies').doc(companyDocId).collection('invoices');

    // 1. Direct doc ID check
    const docDirect = await invoicesRef.doc(invoiceId).get();
    if (docDirect.exists) {
      return NextResponse.json({
        success: true,
        exists: true,
        invoice: { id: docDirect.id, ...docDirect.data() }
      });
    }

    return NextResponse.json({
      success: true,
      exists: false,
      message: `Invoice ${invoiceId} not found for company`
    });
  } catch (error: any) {
    console.error('Invoice Exists API Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
