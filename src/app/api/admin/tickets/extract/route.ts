import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { verifyAndConsumeServerExport } from '@/lib/export-permissions-server';
import {
  extractTicketsAndNotes,
  convertExtractedTicketsToCsv,
  ExtractTicketsFilter,
} from '@/lib/ticket-extractor';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * Validates request authorization and returns user franchisee context if applicable.
 */
async function authorizeUser(req: NextRequest, explicitUid?: string) {
  // 1. API Key bypass
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const validKey = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (validKey && (apiKeyHeader === validKey || apiKeyQuery === validKey)) {
    return { authorized: true, isApiKey: true, uid: undefined as string | undefined, isFranchisee: false, franchiseeNames: new Set<string>(), franchiseeIds: new Set<string>() };
  }

  // 2. Bearer Token Verification
  let uid = explicitUid;
  const authHeader = req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const idToken = authHeader.substring(7);
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(idToken);
      uid = decoded.uid;
    } catch (err) {
      console.warn('Bearer token invalid in tickets extract:', err);
    }
  }

  if (!uid) {
    return { authorized: false, isFranchisee: false, franchiseeNames: new Set<string>(), franchiseeIds: new Set<string>() };
  }

  if (SUPER_ADMIN_UIDS.includes(uid)) {
    return { authorized: true, isFranchisee: false, franchiseeNames: new Set<string>(), franchiseeIds: new Set<string>() };
  }

  try {
    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return { authorized: false, isFranchisee: false, franchiseeNames: new Set<string>(), franchiseeIds: new Set<string>() };
    }

    const uData = userDoc.data() || {};
    if (uData.isSuperAdmin === true || uData.superAdmin === true) {
      return { authorized: true, isFranchisee: false, franchiseeNames: new Set<string>(), franchiseeIds: new Set<string>() };
    }

    const role = String(uData.role || uData.activeRole || uData.defaultRole || '').trim().toLowerCase();
    const assignedRoles = Array.isArray(uData.assignedRoles)
      ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
      : [];

    const isFranchisee = role === 'franchisee' || assignedRoles.includes('franchisee');

    const franchiseeNames = new Set<string>();
    const franchiseeIds = new Set<string>();

    if (isFranchisee) {
      if (uData.franchisee) franchiseeNames.add(String(uData.franchisee).trim().toLowerCase());
      if (uData.franchiseeName) franchiseeNames.add(String(uData.franchiseeName).trim().toLowerCase());
      if (uData.franchiseeId) franchiseeIds.add(String(uData.franchiseeId).trim().toLowerCase());
      if (uData.franchiseeInternalId) franchiseeIds.add(String(uData.franchiseeInternalId).trim().toLowerCase());
      if (uData.activeFranchiseeId) franchiseeIds.add(String(uData.activeFranchiseeId).trim().toLowerCase());

      if (Array.isArray(uData.linkedFranchiseeIds)) {
        uData.linkedFranchiseeIds.forEach((id: any) => {
          if (id) franchiseeIds.add(String(id).trim().toLowerCase());
        });
      }
      if (Array.isArray(uData.linkedFranchisees)) {
        uData.linkedFranchisees.forEach((item: any) => {
          if (typeof item === 'string' && item.trim()) {
            franchiseeNames.add(item.trim().toLowerCase());
          } else if (typeof item === 'object' && item !== null) {
            if (item.franchiseeName) franchiseeNames.add(String(item.franchiseeName).trim().toLowerCase());
            if (item.name) franchiseeNames.add(String(item.name).trim().toLowerCase());
            if (item.franchiseeId) franchiseeIds.add(String(item.franchiseeId).trim().toLowerCase());
          }
        });
      }
    }

    // Role check - identical to tickets permission matrix
    const allowed = [
      'admin',
      'superadmin',
      'super admin',
      'customer service',
      'customer success',
      'marketing manager',
      'operations',
      'operations manager',
      'franchisee',
      'sales manager',
      'finance',
      'debt management',
    ];

    let hasPermission =
      allowed.includes(role) || assignedRoles.some((r) => allowed.includes(r.toLowerCase().trim()));

    // Fallback check against settings/roleAccessMatrix in Firestore if not matched yet
    if (!hasPermission) {
      try {
        const matrixDoc = await db.collection('settings').doc('roleAccessMatrix').get();
        if (matrixDoc.exists) {
          const matrixRoles: string[] = matrixDoc.data()?.features?.tickets || [];
          hasPermission = matrixRoles.some(
            (mr) => mr.toLowerCase().trim() === role || assignedRoles.some((ar) => ar.toLowerCase().trim() === mr.toLowerCase().trim())
          );
        }
      } catch (err) {
        // silent fallback
      }
    }

    return {
      authorized: hasPermission,
      isApiKey: false,
      uid,
      isFranchisee,
      franchiseeNames,
      franchiseeIds,
    };
  } catch (error) {
    console.error('Error verifying user authorization in tickets extract:', error);
    return { authorized: false, isFranchisee: false, franchiseeNames: new Set<string>(), franchiseeIds: new Set<string>() };
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const explicitUid = searchParams.get('requestorUid') || undefined;
    const authContext = await authorizeUser(req, explicitUid);

    if (!authContext.authorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized. Role permissions required to extract tickets.' },
        { status: 403 }
      );
    }

    const filters: ExtractTicketsFilter = {
      customerAccountNumber: searchParams.get('customerAccountNumber') || undefined,
      customerId: searchParams.get('customerId') || undefined,
      customerQuery: searchParams.get('customerQuery') || searchParams.get('customer') || undefined,
      ticketDateFrom: searchParams.get('ticketDateFrom') || searchParams.get('ticketFrom') || undefined,
      ticketDateTo: searchParams.get('ticketDateTo') || searchParams.get('ticketTo') || undefined,
      scanDateFrom: searchParams.get('scanDateFrom') || searchParams.get('scanFrom') || undefined,
      scanDateTo: searchParams.get('scanDateTo') || searchParams.get('scanTo') || undefined,
      barcodes: searchParams.get('barcodes') || searchParams.get('barcode') || undefined,
      limit: searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 100,
      includeSubcollections: searchParams.get('includeSubcollections') !== 'false',
    };

    const format = searchParams.get('format')?.toLowerCase() || 'json';

    const result = await extractTicketsAndNotes(filters, authContext);

    if (format === 'csv') {
      if (!(authContext as any).isApiKey) {
        const exportCheck = await verifyAndConsumeServerExport({
          domain: 'tickets',
          uid: (authContext as any).uid || explicitUid,
          exportRequestId: searchParams.get('exportRequestId'),
        });
        if (!exportCheck.allowed) {
          return NextResponse.json(
            { success: false, message: exportCheck.error },
            { status: exportCheck.status || 403 }
          );
        }
      }
      const csv = convertExtractedTicketsToCsv(result.tickets);
      const dateTag = new Date().toISOString().split('T')[0];
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="barcode-tickets-notes-${dateTag}.csv"`,
        },
      });
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error in GET /api/admin/tickets/extract:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to extract tickets' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const explicitUid = body.requestorUid;

    const authContext = await authorizeUser(req, explicitUid);

    if (!authContext.authorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized. Role permissions required to extract tickets.' },
        { status: 403 }
      );
    }

    const filters: ExtractTicketsFilter = {
      customerAccountNumber: body.customerAccountNumber,
      customerId: body.customerId,
      customerQuery: body.customerQuery || body.customer,
      ticketDateFrom: body.ticketDateFrom || body.ticketFrom,
      ticketDateTo: body.ticketDateTo || body.ticketTo,
      scanDateFrom: body.scanDateFrom || body.scanFrom,
      scanDateTo: body.scanDateTo || body.scanTo,
      barcodes: body.barcodes || body.barcode,
      limit: body.limit ? parseInt(body.limit, 10) : 100,
      includeSubcollections: body.includeSubcollections !== false,
    };

    const format = body.format?.toLowerCase() || 'json';

    const result = await extractTicketsAndNotes(filters, authContext);

    if (format === 'csv') {
      if (!(authContext as any).isApiKey) {
        const exportCheck = await verifyAndConsumeServerExport({
          domain: 'tickets',
          uid: (authContext as any).uid || explicitUid,
          exportRequestId: body.exportRequestId,
        });
        if (!exportCheck.allowed) {
          return NextResponse.json(
            { success: false, message: exportCheck.error },
            { status: exportCheck.status || 403 }
          );
        }
      }
      const csv = convertExtractedTicketsToCsv(result.tickets);
      const dateTag = new Date().toISOString().split('T')[0];
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="barcode-tickets-notes-${dateTag}.csv"`,
        },
      });
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error in POST /api/admin/tickets/extract:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to extract tickets' },
      { status: 500 }
    );
  }
}
