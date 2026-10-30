import { NextRequest, NextResponse } from 'next/server';
import { resyncLpoToFirebase, LpoPlusResyncPayload } from '@/services/lpo-plus-service';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

async function recordProspectPlusActivity(
  targetId: string,
  count: number,
  lpoDetails?: Record<string, any>
) {
  try {
    const prospectDb = getFirestore(adminApp);
    const nowIso = new Date().toISOString();
    const updatedFields = {
      lastLpoPlusResyncAt: nowIso,
      lastLpoTerritorySyncAt: nowIso,
      lpoTerritorySuburbsCount: count,
    };

    const rateSummary = [
      lpoDetails?.lpoServiceAMPORate !== undefined ? `AMPO: $${lpoDetails.lpoServiceAMPORate}` : null,
      lpoDetails?.lpoServicePMPORate !== undefined ? `PMPO: $${lpoDetails.lpoServicePMPORate}` : null,
      lpoDetails?.lpoServiceAMPOPMPORate !== undefined ? `Pkg: $${lpoDetails.lpoServiceAMPOPMPORate}` : null,
      lpoDetails?.lpoServiceAdditionalLPOBagRate !== undefined
        ? `Add. Bag: $${lpoDetails.lpoServiceAdditionalLPOBagRate}`
        : null,
    ]
      .filter(Boolean)
      .join(', ');

    const activityNote = `Resynced Parent LPO details (${lpoDetails?.name || targetId}) to LPO.Plus (lpoconnect) DB: address, coordinates, ${count} territory suburb(s)${rateSummary ? `, and rates (${rateSummary})` : ''}.`;

    const compRef = prospectDb.collection('companies').doc(String(targetId));
    const compSnap = await compRef.get();
    if (compSnap.exists) {
      await compRef.set(updatedFields, { merge: true });
      await compRef.collection('activity').add({
        type: 'Update',
        notes: activityNote,
        author: 'System User',
        date: nowIso,
        syncedWithNetSuite: false,
      });
    }

    const leadRef = prospectDb.collection('leads').doc(String(targetId));
    const leadSnap = await leadRef.get();
    if (leadSnap.exists) {
      await leadRef.set(updatedFields, { merge: true });
      await leadRef.collection('activity').add({
        type: 'Update',
        notes: activityNote,
        author: 'System User',
        date: nowIso,
        syncedWithNetSuite: false,
      });
    }

    const lpoLeadRef = prospectDb.collection('lpo_leads').doc(String(targetId));
    const lpoLeadSnap = await lpoLeadRef.get();
    if (lpoLeadSnap.exists) {
      await lpoLeadRef.set(updatedFields, { merge: true });
    }
  } catch (err) {
    console.warn('[API /api/lpo-plus/resync Activity Log Warning]:', err);
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const customerInternalId =
      searchParams.get('customerInternalId') ||
      searchParams.get('netsuiteId') ||
      searchParams.get('lpoId') ||
      '';

    if (!customerInternalId) {
      return NextResponse.json(
        {
          success: false,
          message: 'Missing required parameter: customerInternalId',
          result: 'Missing required parameter: customerInternalId',
        },
        { status: 400 }
      );
    }

    const result = await resyncLpoToFirebase({ customerInternalId });

    if (result.success) {
      await recordProspectPlusActivity(
        result.lpoId || customerInternalId,
        result.count || 0,
        result.lpoDetails
      );
      return NextResponse.json({
        success: true,
        lpoId: result.lpoId,
        count: result.count,
        lpoDetails: result.lpoDetails,
        message: result.message,
        result: result.result,
      });
    } else {
      const status = result.result === 'Lead Does Not Exist in Firebase' ? 404 : 500;
      return NextResponse.json(
        {
          success: false,
          error: result.message,
          message: result.message,
          result: result.result,
        },
        { status }
      );
    }
  } catch (error: any) {
    console.error('[API /api/lpo-plus/resync GET Error]:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Internal server error during LPO resync',
        message: error.message || 'Internal server error during LPO resync',
        result: 'Failed to resync LPO to Firebase',
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body: LpoPlusResyncPayload = await request.json();
    const targetId = body?.customerInternalId || body?.netsuiteId || body?.lpoId;

    if (!targetId) {
      return NextResponse.json(
        {
          success: false,
          error: 'Missing required payload parameter: customerInternalId or netsuiteId',
          result: 'Missing required payload parameter: customerInternalId or netsuiteId',
        },
        { status: 400 }
      );
    }

    const result = await resyncLpoToFirebase(body);

    if (result.success) {
      await recordProspectPlusActivity(
        result.lpoId || String(targetId),
        result.count || 0,
        result.lpoDetails
      );
      return NextResponse.json({
        success: true,
        lpoId: result.lpoId,
        count: result.count,
        lpoDetails: result.lpoDetails,
        message: result.message,
        result: result.result,
      });
    } else {
      const status = result.result === 'Lead Does Not Exist in Firebase' ? 404 : 500;
      return NextResponse.json(
        {
          success: false,
          error: result.message,
          message: result.message,
          result: result.result,
        },
        { status }
      );
    }
  } catch (error: any) {
    console.error('[API /api/lpo-plus/resync POST Error]:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Internal server error during LPO resync',
        message: error.message || 'Internal server error during LPO resync',
        result: 'Failed to resync LPO to Firebase',
      },
      { status: 500 }
    );
  }
}

