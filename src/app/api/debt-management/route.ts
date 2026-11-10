import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  loadOverdueDebtAccounts,
  computeDebtSummary,
  distributeAccountsEvenly,
  recordDebtCallNote,
  applyCustomerPricingAdjustment,
  escalateDebtCancellationRequest,
} from '@/lib/debt-management-server';
import { DebtManagementPostRequest, DebtAssignedUser } from '@/lib/debt-management-types';
import { canManageDebtAllocations } from '@/lib/lead-permissions';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const notesForCompany = (searchParams.get('notesForCompany') || '').trim();

    // If caller wants specific notes for a company:
    if (notesForCompany) {
      const notesSnap = await db
        .collection('companies')
        .doc(notesForCompany)
        .collection('debt_notes')
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get()
        .catch(() => ({ docs: [] } as any));

      const notes = notesSnap.docs.map((d: any) => ({
        id: d.id,
        ...d.data(),
      }));

      return NextResponse.json({ success: true, notes });
    }

    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const assignedTo = (searchParams.get('assignedTo') || 'all').trim();
    const agingBucket = (searchParams.get('agingBucket') || 'all').trim();
    const debtStatus = (searchParams.get('status') || 'all').trim();
    const asOfDate = searchParams.get('asOfDate') || undefined;

    // Caller identity and permissions check
    const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
    const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();

    let isManager = false;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      const uData = userDoc && userDoc.exists ? userDoc.data() : null;
      isManager = canManageDebtAllocations(
        uData || { role: callerRole as any, email: callerEmail },
        false,
        callerUid
      );
    } else if (callerRole) {
      isManager = canManageDebtAllocations({ role: callerRole as any, email: callerEmail }, false);
    }

    // 1. Load all overdue accounts
    let allAccounts = await loadOverdueDebtAccounts(db, asOfDate);

    // Rule: Each user that is not a Finance Manager, Admin, or Superadmin
    // must ONLY see accounts/invoices that are assigned to them.
    // Only Admins, Superadmins, and Finance Managers can see all and unassigned accounts.
    if (callerUid && !isManager) {
      allAccounts = allAccounts.filter((acc) => acc.assignedTo?.uid === callerUid);
    }

    // 2. Compute overall summary based on visible accounts
    const summary = computeDebtSummary(allAccounts, asOfDate);

    // 3. Fetch active staff/team members who can handle debt collections
    const usersSnap = await db.collection('users').get().catch(() => ({ docs: [] } as any));
    const teamMembers: DebtAssignedUser[] = [];
    usersSnap.docs.forEach((d: any) => {
      const u = d.data() || {};
      const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.displayName || u.email || 'Team Member';
      const email = u.email || '';
      if (email && !email.includes('test') && !email.includes('bot')) {
        teamMembers.push({
          uid: d.id,
          name,
          email,
        });
      }
    });

    // Sort team members alphabetically
    teamMembers.sort((a, b) => a.name.localeCompare(b.name));

    // 4. Apply filters for the response list
    let filtered = allAccounts;

    if (search) {
      filtered = filtered.filter(
        (acc) =>
          acc.companyName.toLowerCase().includes(search) ||
          acc.accountNumber.toLowerCase().includes(search) ||
          acc.companyId.toLowerCase().includes(search) ||
          acc.invoices.some((inv) => inv.invoiceDocumentID.toLowerCase().includes(search))
      );
    }

    if (assignedTo !== 'all') {
      if (assignedTo === 'unassigned') {
        filtered = filtered.filter((acc) => !acc.assignedTo);
      } else {
        filtered = filtered.filter((acc) => acc.assignedTo?.uid === assignedTo);
      }
    }

    if (agingBucket !== 'all') {
      filtered = filtered.filter((acc) => acc.agingBucket === agingBucket);
    }

    if (debtStatus !== 'all') {
      filtered = filtered.filter((acc) => acc.debtStatus === debtStatus);
    }

    return NextResponse.json({
      success: true,
      accounts: filtered,
      summary,
      teamMembers,
    });
  } catch (error: any) {
    console.error('[GET /api/debt-management] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load debt collection accounts.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as DebtManagementPostRequest;
    if (!body || !body.action) {
      return NextResponse.json(
        { success: false, message: 'Missing required action parameter.' },
        { status: 400 }
      );
    }

    // Extract caller identity from header or fallback
    const callerName = req.headers.get('x-user-name') || 'Debt Team Specialist';
    const callerEmail = (req.headers.get('x-user-email') || 'finance@mailplus.com.au').trim().toLowerCase();
    const callerUid = (req.headers.get('x-user-uid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || '').trim();
    const author = { uid: callerUid || 'system-finance-user', name: callerName, email: callerEmail };

    let isManager = false;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      const uData = userDoc && userDoc.exists ? userDoc.data() : null;
      isManager = canManageDebtAllocations(
        uData || { role: callerRole as any, email: callerEmail },
        false,
        callerUid
      );
    } else if (callerRole) {
      isManager = canManageDebtAllocations({ role: callerRole as any, email: callerEmail }, false);
    }

    switch (body.action) {
      case 'assign_even_split': {
        if (!isManager) {
          return NextResponse.json(
            {
              success: false,
              message: 'Forbidden. Only Admins, Superadmins, and Finance Managers can allocate or reassign debt accounts.',
            },
            { status: 403 }
          );
        }

        const { teamMembers, companyIds } = body;
        if (!teamMembers || !teamMembers.length) {
          return NextResponse.json(
            { success: false, message: 'Please select at least one team member.' },
            { status: 400 }
          );
        }

        let targetIds = companyIds || [];
        if (!targetIds.length) {
          // If no specific IDs provided, get all currently unassigned overdue accounts
          const allAccounts = await loadOverdueDebtAccounts(db);
          targetIds = allAccounts.filter((a) => !a.assignedTo).map((a) => a.companyId);
        }

        if (!targetIds.length) {
          return NextResponse.json({
            success: true,
            message: 'No unassigned accounts found to distribute.',
            assignedCount: 0,
          });
        }

        const assignments = distributeAccountsEvenly(targetIds, teamMembers);
        const batch = db.batch();
        const nowIso = new Date().toISOString();

        for (const item of assignments) {
          const metaRef = db.collection('debt_metadata').doc(item.companyId);
          batch.set(
            metaRef,
            {
              companyId: item.companyId,
              assignedTo: {
                ...item.assignedTo,
                assignedBy: author.name,
              },
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }

        await batch.commit();

        return NextResponse.json({
          success: true,
          message: `Evenly distributed ${assignments.length} accounts across ${teamMembers.length} team members.`,
          assignedCount: assignments.length,
        });
      }

      case 'assign_single': {
        if (!isManager) {
          return NextResponse.json(
            {
              success: false,
              message: 'Forbidden. Only Admins, Superadmins, and Finance Managers can allocate or reassign debt accounts.',
            },
            { status: 403 }
          );
        }

        const { companyId, assignedTo } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const metaRef = db.collection('debt_metadata').doc(companyId);
        await metaRef.set(
          {
            companyId,
            assignedTo: assignedTo
              ? {
                  ...assignedTo,
                  assignedAt: new Date().toISOString(),
                  assignedBy: author.name,
                }
              : null,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );

        return NextResponse.json({
          success: true,
          message: assignedTo
            ? `Assigned account to ${assignedTo.name}.`
            : 'Unassigned account successfully.',
        });
      }

      case 'log_call_note': {
        const { companyId, note, outcome } = body;
        if (!companyId || !note || !outcome) {
          return NextResponse.json(
            { success: false, message: 'Missing required note or call outcome.' },
            { status: 400 }
          );
        }

        const createdNote = await recordDebtCallNote(db, body, author);
        return NextResponse.json({
          success: true,
          message: 'Call note logged successfully.',
          note: createdNote,
        });
      }

      case 'adjust_pricing': {
        const { companyId } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await applyCustomerPricingAdjustment(db, body, author);
        return NextResponse.json({
          success: true,
          message: 'Pricing concession applied successfully.',
          changes: res.changes,
        });
      }

      case 'send_cancellation_request': {
        const { companyId, cancellationReason } = body;
        if (!companyId || !cancellationReason) {
          return NextResponse.json(
            { success: false, message: 'Missing cancellation reason.' },
            { status: 400 }
          );
        }

        const res = await escalateDebtCancellationRequest(db, body, author);
        return NextResponse.json({
          success: true,
          message: 'Cancellation escalation sent to Sarah Hart in Customer Success.',
          cancellationId: res.cancellationId,
        });
      }

      default:
        return NextResponse.json(
          { success: false, message: `Unsupported action "${(body as any).action}".` },
          { status: 400 }
        );
    }
  } catch (error: any) {
    console.error('[POST /api/debt-management] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Operation failed.' },
      { status: 500 }
    );
  }
}
