import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';
import { sendRtaStatusRequestEmail } from '@/lib/rta-request-email';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const {
      companyId,
      companyName,
      nsId,
      requestedAction = 'deactivate',
      reason,
      requestedByName,
      requestedByEmail,
      requestedByUid,
    } = body || {};

    const cleanCompanyId = String(companyId || '').trim();
    const cleanReason = String(reason || '').trim();
    const cleanAction = requestedAction === 'activate' ? 'activate' : 'deactivate';

    if (!cleanCompanyId) {
      return NextResponse.json(
        { success: false, message: 'companyId is required.' },
        { status: 400 }
      );
    }

    if (!cleanReason) {
      return NextResponse.json(
        { success: false, message: 'Please provide a reason for the RTA status request.' },
        { status: 400 }
      );
    }

    const [compSnap, leadSnap] = await Promise.all([
      adminDb.collection('companies').doc(cleanCompanyId).get().catch(() => null),
      adminDb.collection('leads').doc(cleanCompanyId).get().catch(() => null),
    ]);

    const docData = {
      ...(leadSnap?.exists ? leadSnap.data() : {}),
      ...(compSnap?.exists ? compSnap.data() : {}),
    } as Record<string, any>;

    const resolvedCompanyName =
      String(companyName || docData.companyName || cleanCompanyId).trim();
    const resolvedNsId = String(
      nsId ||
        docData.netsuiteId ||
        docData.internalid ||
        docData.internalId ||
        docData.ns_id ||
        cleanCompanyId
    ).trim();
    const resolvedAccountNumber = docData.accountNumber
      ? String(docData.accountNumber).trim()
      : undefined;

    const requesterName =
      String(
        requestedByName || req.headers.get('x-user-name') || 'ProspectPlus Staff'
      ).trim();
    const requesterEmail = String(
      requestedByEmail || req.headers.get('x-user-email') || ''
    ).trim() || undefined;

    const origin =
      req.headers.get('origin') ||
      req.headers.get('referer') ||
      'https://prospectplus.com.au';
    const baseUrl = origin.startsWith('http')
      ? new URL(origin).origin
      : 'https://prospectplus.com.au';

    await sendRtaStatusRequestEmail({
      companyId: cleanCompanyId,
      companyName: resolvedCompanyName,
      nsId: resolvedNsId,
      accountNumber: resolvedAccountNumber,
      requestedAction: cleanAction,
      reason: cleanReason,
      requestedByName: requesterName,
      requestedByEmail: requesterEmail,
      baseUrl,
    });

    // Log an audit note on the company/lead document
    const nowIso = new Date().toISOString();
    const notePayload = {
      content: `RTA (ShipMate) ${cleanAction === 'deactivate' ? 'Deactivation' : 'Reactivation'} Request sent to mailplusit@mailplus.com.au by ${requesterName}.\nReason: ${cleanReason}`,
      author: requesterName,
      authorUid: requestedByUid || req.headers.get('x-user-uid') || '',
      date: nowIso,
      createdAt: nowIso,
      type: 'RTA Status Request',
    };

    const auditWrites: Promise<any>[] = [];
    if (compSnap?.exists) {
      auditWrites.push(
        adminDb
          .collection('companies')
          .doc(cleanCompanyId)
          .collection('notes')
          .add(notePayload)
          .catch(() => {})
      );
    }
    if (leadSnap?.exists) {
      auditWrites.push(
        adminDb
          .collection('leads')
          .doc(cleanCompanyId)
          .collection('notes')
          .add(notePayload)
          .catch(() => {})
      );
    }
    if (auditWrites.length > 0) {
      await Promise.all(auditWrites);
    }

    return NextResponse.json({
      success: true,
      message: `RTA ${cleanAction === 'deactivate' ? 'deactivation' : 'reactivation'} request emailed to mailplusit@mailplus.com.au.`,
    });
  } catch (error: any) {
    console.error('[POST /api/companies/request-rta-status] Error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || 'Failed to send RTA status request email.',
      },
      { status: 500 }
    );
  }
}
