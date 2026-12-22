import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { isInvoicePdfManager } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function isSuperAdminProfile(
  profile?: Partial<UserProfile> | null,
  uid?: string
): boolean {
  if (uid && SUPER_ADMIN_UIDS.includes(uid)) return true;
  if (!profile) return false;
  if (
    Boolean((profile as any).superAdmin) ||
    Boolean((profile as any).isSuperAdmin)
  ) {
    return true;
  }
  const activeRole = String(profile.activeRole || '').toLowerCase().trim();
  return ['superadmin', 'super admin', 'super_admin', 'super user'].includes(activeRole);
}

function isAdminOrSuperAdminProfile(
  profile?: Partial<UserProfile> | null,
  uid?: string
): boolean {
  if (uid && SUPER_ADMIN_UIDS.includes(uid)) return true;
  if (!profile) return false;
  if (
    Boolean((profile as any).superAdmin) ||
    Boolean((profile as any).isSuperAdmin)
  ) {
    return true;
  }
  const adminRoles = ['admin', 'superadmin', 'super admin', 'super_admin', 'super user'];
  const activeRole = String(profile.activeRole || '').toLowerCase().trim();
  if (activeRole) return adminRoles.includes(activeRole);
  const primaryRole = String(profile.defaultRole || profile.role || '')
    .toLowerCase()
    .trim();
  if (primaryRole && adminRoles.includes(primaryRole)) return true;
  const assigned = Array.isArray(profile.assignedRoles)
    ? profile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];
  return assigned.some((r) => adminRoles.includes(r));
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestorUid = String(searchParams.get('requestorUid') || '').trim();
    const includeItems = searchParams.get('includeItems') === 'true';

    if (!requestorUid) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Missing requestorUid.' },
        { status: 401 }
      );
    }

    const userSnap = await db.collection('users').doc(requestorUid).get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: User not found.' },
        { status: 403 }
      );
    }

    const userProfile = {
      uid: userSnap.id,
      ...(userSnap.data() || {}),
    } as UserProfile;

    const isSuperAdmin = isSuperAdminProfile(userProfile, requestorUid);
    const isAdmin = isAdminOrSuperAdminProfile(userProfile, requestorUid);
    const isPdfMgr = isInvoicePdfManager(userProfile, isAdmin);

    const directReportsSnap = isAdmin
      ? null
      : await db.collection('users').where('managerId', '==', requestorUid).get();
    const directReportUids = new Set<string>(
      directReportsSnap ? directReportsSnap.docs.map((d) => d.id) : []
    );

    const canApproveExports = isAdmin || isPdfMgr || directReportUids.size > 0;
    const isManagerOrAdmin = isAdmin || isPdfMgr || directReportUids.size > 0;

    if (!isManagerOrAdmin) {
      return NextResponse.json({
        success: true,
        isManagerOrAdmin: false,
        isAdmin: false,
        totalPending: 0,
        counts: {
          invoicePdf: 0,
          exports: 0,
          adminAccess: 0,
          prospectingAreas: 0,
        },
        ...(includeItems
          ? {
              items: {
                invoicePdf: [],
                exports: [],
                adminAccess: [],
                prospectingAreas: [],
              },
            }
          : {}),
      });
    }

    const [
      pdfSnap,
      exportSnap,
      adminApprovalSnap,
      areaSnap,
      approvedPdfSnap,
      approvedExportSnap,
      approvedAdminSnap,
      approvedAreaSnap,
    ] = await Promise.all([
      isPdfMgr || isAdmin
        ? db.collection('invoicePdfRequests').where('status', '==', 'pending').get()
        : Promise.resolve(null),
      canApproveExports
        ? isAdmin
          ? db.collection('exportRequests').where('status', '==', 'pending').get()
          : db
              .collection('exportRequests')
              .where('managerId', '==', requestorUid)
              .where('status', '==', 'pending')
              .get()
        : Promise.resolve(null),
      isAdmin
        ? db.collection('adminApprovalRequests').where('status', '==', 'pending').get()
        : Promise.resolve(null),
      isAdmin
        ? db.collection('prospectingAreas').where('status', '==', 'Pending Approval').get()
        : Promise.resolve(null),
      isSuperAdmin && includeItems
        ? db
            .collection('invoicePdfRequests')
            .where('status', 'in', ['approved_once', 'approved_always'])
            .get()
        : Promise.resolve(null),
      isSuperAdmin && includeItems
        ? db
            .collection('exportRequests')
            .where('status', 'in', ['approved', 'consumed'])
            .get()
        : Promise.resolve(null),
      isSuperAdmin && includeItems
        ? db.collection('adminApprovalRequests').where('status', '==', 'approved').get()
        : Promise.resolve(null),
      isSuperAdmin && includeItems
        ? db.collection('prospectingAreas').where('status', '==', 'Approved').get()
        : Promise.resolve(null),
    ]);

    const invoicePdfItems = (pdfSnap?.docs || [])
      .map((d) => ({ id: d.id, ...(d.data() || {}) }))
      .filter((r: any) => {
        if (isAdmin) return true;
        return (
          String(r.managerId || '') === requestorUid ||
          directReportUids.has(String(r.userId || ''))
        );
      })
      .sort((a: any, b: any) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );

    const exportItems = (exportSnap?.docs || [])
      .map((d) => {
        const { approvalToken: _t, ...safe } = (d.data() || {}) as Record<string, any>;
        return { id: d.id, ...safe };
      })
      .sort((a: any, b: any) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );

    const adminAccessItems = (adminApprovalSnap?.docs || [])
      .map((d) => {
        const { approvalToken: _t, ...safe } = (d.data() || {}) as Record<string, any>;
        return { id: d.id, ...safe };
      })
      .sort((a: any, b: any) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );

    const prospectingAreaItems = (areaSnap?.docs || [])
      .map((d) => ({ id: d.id, ...(d.data() || {}) }))
      .sort((a: any, b: any) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );

    const counts = {
      invoicePdf: invoicePdfItems.length,
      exports: exportItems.length,
      adminAccess: adminAccessItems.length,
      prospectingAreas: prospectingAreaItems.length,
    };

    const totalPending =
      counts.invoicePdf +
      counts.exports +
      counts.adminAccess +
      counts.prospectingAreas;

    const sortByLatest = (a: any, b: any) =>
      String(b.reviewedAt || b.approvedAt || b.updatedAt || b.createdAt || '').localeCompare(
        String(a.reviewedAt || a.approvedAt || a.updatedAt || a.createdAt || '')
      );

    const approvedInvoicePdfItems = (approvedPdfSnap?.docs || [])
      .map((d) => ({ id: d.id, ...(d.data() || {}) }))
      .sort(sortByLatest);

    const approvedExportItems = (approvedExportSnap?.docs || [])
      .map((d) => {
        const { approvalToken: _t, ...safe } = (d.data() || {}) as Record<string, any>;
        return { id: d.id, ...safe };
      })
      .sort(sortByLatest);

    const approvedAdminAccessItems = (approvedAdminSnap?.docs || [])
      .map((d) => {
        const { approvalToken: _t, ...safe } = (d.data() || {}) as Record<string, any>;
        return { id: d.id, ...safe };
      })
      .sort(sortByLatest);

    const approvedProspectingAreaItems = (approvedAreaSnap?.docs || [])
      .map((d) => ({ id: d.id, ...(d.data() || {}) }))
      .sort(sortByLatest);

    const approvedCounts = {
      invoicePdf: approvedInvoicePdfItems.length,
      exports: approvedExportItems.length,
      adminAccess: approvedAdminAccessItems.length,
      prospectingAreas: approvedProspectingAreaItems.length,
    };

    const totalApproved =
      approvedCounts.invoicePdf +
      approvedCounts.exports +
      approvedCounts.adminAccess +
      approvedCounts.prospectingAreas;

    return NextResponse.json({
      success: true,
      isManagerOrAdmin: true,
      isAdmin,
      isSuperAdmin,
      totalPending,
      counts,
      ...(isSuperAdmin && includeItems
        ? {
            totalApproved,
            approvedCounts,
            approvedItems: {
              invoicePdf: approvedInvoicePdfItems,
              exports: approvedExportItems,
              adminAccess: approvedAdminAccessItems,
              prospectingAreas: approvedProspectingAreaItems,
            },
          }
        : {}),
      ...(includeItems
        ? {
            items: {
              invoicePdf: invoicePdfItems,
              exports: exportItems,
              adminAccess: adminAccessItems,
              prospectingAreas: prospectingAreaItems,
            },
          }
        : {}),
    });
  } catch (error: any) {
    console.error('[GET /api/approvals/pending] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load pending approvals.' },
      { status: 500 }
    );
  }
}
