import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendNewLeadToNetSuite } from '@/services/netsuite';
import { requireUser } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  try {
    const authResult = await requireUser(req);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload provided for child lead creation.' },
        { status: 400 }
      );
    }

    const payload = { ...body };
    if (!payload.companyName || typeof payload.companyName !== 'string' || !payload.companyName.trim()) {
      return NextResponse.json(
        { success: false, message: 'Company name is required to create a child lead.' },
        { status: 400 }
      );
    }

    // Backfill parent details from leads or companies collection if missing
    const parentId = payload.parentLeadId || payload.parentId || payload.parentCustomer;
    if (parentId) {
      try {
        let parentData: Record<string, any> | undefined;
        const leadDoc = await db.collection('leads').doc(String(parentId)).get();
        if (leadDoc.exists) {
          parentData = leadDoc.data();
        } else {
          const companyDoc = await db.collection('companies').doc(String(parentId)).get();
          if (companyDoc.exists) {
            parentData = companyDoc.data();
          }
        }

        if (parentData) {
          if (!payload.websiteUrl && parentData.websiteUrl) payload.websiteUrl = parentData.websiteUrl;
          if (!payload.abn && parentData.abn) payload.abn = parentData.abn;
          if (!payload.industryCategory && parentData.industryCategory) payload.industryCategory = parentData.industryCategory;
          if (!payload.dialerAssigned && parentData.dialerAssigned) payload.dialerAssigned = parentData.dialerAssigned;
          if (!payload.customerPhone && parentData.customerPhone) payload.customerPhone = parentData.customerPhone;
          if (!payload.customerServiceEmail && parentData.customerServiceEmail) payload.customerServiceEmail = parentData.customerServiceEmail;
        }
      } catch (lookupErr) {
        console.warn('[API /api/leads/create-child] Failed to lookup parent record:', lookupErr);
      }
    }

    const nsResult = await sendNewLeadToNetSuite(payload);

    if (!nsResult || !nsResult.success || !nsResult.leadId) {
      console.error('[API /api/leads/create-child] NetSuite creation failed:', {
        companyName: payload.companyName,
        parentId,
        franchiseeInternalId: payload.franchiseeInternalId,
        nsResult,
      });
      return NextResponse.json(
        {
          success: false,
          message: nsResult?.message || 'Failed to create child lead in NetSuite.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      leadId: String(nsResult.leadId),
      salesRecordInternalId: nsResult.salesRecordInternalId ? String(nsResult.salesRecordInternalId) : undefined,
      message: nsResult.message || 'Child lead created in NetSuite.',
    });
  } catch (error: any) {
    console.error('[API /api/leads/create-child] Unexpected error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || 'Unexpected server error creating child lead.',
      },
      { status: 500 }
    );
  }
}
