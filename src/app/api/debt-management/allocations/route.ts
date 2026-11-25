import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  invalidateDebtAccountsCache,
  loadOverdueDebtAccounts,
} from '@/lib/debt-management-server';
import { canManageDebtAllocations } from '@/lib/lead-permissions';
import { isDebtManagementUser } from '@/lib/debt-management/debt-overview-metrics';
import {
  CollectorAvailabilityStatus,
  DebtAccount,
  DebtAllocationLogEntry,
  DebtAssignedUser,
  DebtCollectorTargetConfig,
  DebtCoverMetadata,
  DebtDistributionStrategy,
} from '@/lib/debt-management-types';
import {
  computeCollectorWorkloadSummary,
  distributeAccountsByQuota,
  filterAccountsForTransfer,
  TransferPortfolioScope,
} from '@/lib/debt-management/allocation-engine';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const TARGETS_DOC_PATH = 'debt_allocation_settings/team_targets';

async function resolveManagerCaller(req: NextRequest, bodyUid?: string) {
  const callerUid = (
    req.headers.get('x-user-uid') ||
    bodyUid ||
    new URL(req.url).searchParams.get('userUid') ||
    ''
  ).trim();
  const callerRole = (
    req.headers.get('x-user-role') ||
    new URL(req.url).searchParams.get('userRole') ||
    ''
  ).trim();
  const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();
  const callerName = (req.headers.get('x-user-name') || '').trim();

  let uData: any = null;
  if (callerUid) {
    const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
    uData = userDoc && userDoc.exists ? userDoc.data() : null;
  }

  const profile = uData || {
    role: callerRole as any,
    activeRole: callerRole,
    email: callerEmail,
    uid: callerUid,
  };
  const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);
  const authorized = canManageDebtAllocations(profile, isSuperAdmin, callerUid);

  const actorName =
    callerName ||
    (`${uData?.firstName || ''} ${uData?.lastName || ''}`.trim() ||
      uData?.displayName ||
      uData?.email ||
      'Finance Manager');

  return {
    authorized,
    uid: callerUid,
    name: actorName,
    email: callerEmail || uData?.email || '',
  };
}

async function loadTeamMembersRoster(): Promise<DebtAssignedUser[]> {
  const usersSnap = await db
    .collection('users')
    .select(
      'firstName',
      'lastName',
      'displayName',
      'email',
      'role',
      'activeRole',
      'defaultRole',
      'assignedRoles',
      'disabled'
    )
    .get()
    .catch(() => ({ docs: [] } as any));

  const teamMembers: DebtAssignedUser[] = [];
  usersSnap.docs.forEach((d: any) => {
    const u = d.data() || {};
    if (u.disabled === true) return;
    if (!isDebtManagementUser(u)) return;

    const name =
      `${u.firstName || ''} ${u.lastName || ''}`.trim() ||
      u.displayName ||
      u.email ||
      'Team Member';
    const email = u.email || '';
    const lowerEmail = email.toLowerCase();
    if (email && !lowerEmail.includes('test') && !lowerEmail.includes('bot')) {
      teamMembers.push({ uid: d.id, name, email });
    }
  });

  teamMembers.sort((a, b) => a.name.localeCompare(b.name));
  return teamMembers;
}

async function loadSavedTargets(): Promise<DebtCollectorTargetConfig[]> {
  const snap = await db.doc(TARGETS_DOC_PATH).get().catch(() => null);
  if (!snap || !snap.exists) return [];
  const data = snap.data() || {};
  return Array.isArray(data.targets) ? data.targets : [];
}

async function commitMetaUpdatesInBatches(
  updates: Array<{ companyId: string; payload: Record<string, any> }>
) {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    const batch = db.batch();
    for (const item of chunk) {
      const ref = db.collection('debt_metadata').doc(item.companyId);
      batch.set(ref, { companyId: item.companyId, ...item.payload }, { merge: true });
    }
    await batch.commit();
  }
}

async function writeAllocationLog(entry: Omit<DebtAllocationLogEntry, 'id' | 'createdAt'>) {
  const ref = db.collection('debt_allocation_logs').doc();
  const payload: DebtAllocationLogEntry = {
    id: ref.id,
    ...entry,
    createdAt: new Date().toISOString(),
  };
  await ref.set(payload);
  return payload;
}

export async function GET(req: NextRequest) {
  try {
    const caller = await resolveManagerCaller(req);
    if (!caller.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Forbidden: Only Admins, SuperAdmins, and Finance Managers can view and manage debt allocations.',
        },
        { status: 403 }
      );
    }

    const forceRefresh = new URL(req.url).searchParams.get('refresh') === '1';

    const [accounts, teamMembers, targets, logsSnap] = await Promise.all([
      loadOverdueDebtAccounts(db, undefined, { forceRefresh }),
      loadTeamMembersRoster(),
      loadSavedTargets(),
      db
        .collection('debt_allocation_logs')
        .orderBy('createdAt', 'desc')
        .limit(30)
        .get()
        .catch(() => ({ docs: [] } as any)),
    ]);

    const workload = computeCollectorWorkloadSummary(accounts, teamMembers, targets);
    const logs: DebtAllocationLogEntry[] = logsSnap.docs.map((d: any) => ({
      id: d.id,
      ...d.data(),
    }));

    return NextResponse.json({
      success: true,
      ...workload,
      accounts,
      teamMembers,
      targets,
      logs,
    });
  } catch (error: any) {
    console.error('[GET /api/debt-management/allocations] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load debt allocations.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const caller = await resolveManagerCaller(req, body?.userUid);
    if (!caller.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Forbidden: Only Admins, SuperAdmins, and Finance Managers can modify debt allocations.',
        },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    invalidateDebtAccountsCache();

    switch (body.action) {
      case 'save_targets': {
        const incoming: DebtCollectorTargetConfig[] = Array.isArray(body.targets)
          ? body.targets
          : [];

        const normalized: DebtCollectorTargetConfig[] = incoming.map((t) => ({
          uid: String(t.uid),
          name: String(t.name || ''),
          email: String(t.email || ''),
          status: (['active', 'on_leave', 'offboarded'].includes(t.status)
            ? t.status
            : 'active') as CollectorAvailabilityStatus,
          targetSharePct:
            t.status === 'active' ? Math.max(0, Number(t.targetSharePct || 0)) : 0,
          maxAccounts:
            t.maxAccounts !== undefined && t.maxAccounts !== null && Number(t.maxAccounts) > 0
              ? Number(t.maxAccounts)
              : null,
          maxBalance:
            t.maxBalance !== undefined && t.maxBalance !== null && Number(t.maxBalance) > 0
              ? Number(t.maxBalance)
              : null,
          updatedAt: nowIso,
          updatedBy: caller.name,
        }));

        await db.doc(TARGETS_DOC_PATH).set(
          {
            targets: normalized,
            updatedAt: nowIso,
            updatedBy: caller.name,
          },
          { merge: true }
        );

        await writeAllocationLog({
          action: 'save_targets',
          reason: body.reason || 'Updated collector quotas & availability',
          actorUid: caller.uid,
          actorName: caller.name,
          customersCount: 0,
          invoicesCount: 0,
          totalBalance: 0,
        });

        return NextResponse.json({
          success: true,
          message: 'Saved collector targets and availability.',
          targets: normalized,
        });
      }

      case 'bulk_move': {
        const companyIds: string[] = Array.isArray(body.companyIds) ? body.companyIds : [];
        const targetUser: DebtAssignedUser | null = body.targetUser || null;
        const reason: string = String(body.reason || 'Manual bulk reassignment').trim();

        if (!companyIds.length) {
          return NextResponse.json(
            { success: false, message: 'No customer accounts selected.' },
            { status: 400 }
          );
        }

        const allAccounts = await loadOverdueDebtAccounts(db);
        const idSet = new Set(companyIds);
        const matched = allAccounts.filter((a) => idSet.has(a.companyId));

        const assignedPayload: DebtAssignedUser | null = targetUser
          ? {
              uid: targetUser.uid,
              name: targetUser.name,
              email: targetUser.email,
              assignedAt: nowIso,
              assignedBy: caller.name,
            }
          : null;

        await commitMetaUpdatesInBatches(
          companyIds.map((companyId) => ({
            companyId,
            payload: {
              assignedTo: assignedPayload,
              coveredFor: null,
              updatedAt: nowIso,
            },
          }))
        );

        const invoicesCount = matched.reduce((s, a) => s + (a.overdueInvoicesCount || 0), 0);
        const totalBalance = Number(
          matched.reduce((s, a) => s + (a.totalOverdueBalance || 0), 0).toFixed(2)
        );

        await writeAllocationLog({
          action: 'bulk_move',
          reason,
          actorUid: caller.uid,
          actorName: caller.name,
          toUid: targetUser?.uid || null,
          toName: targetUser?.name || 'Unassigned',
          customersCount: companyIds.length,
          invoicesCount,
          totalBalance,
        });

        return NextResponse.json({
          success: true,
          message: targetUser
            ? `Moved ${companyIds.length} customer(s) (${invoicesCount} invoices) to ${targetUser.name}.`
            : `Unassigned ${companyIds.length} customer(s) (${invoicesCount} invoices).`,
          movedCount: companyIds.length,
          invoicesCount,
        });
      }

      case 'bulk_distribute': {
        const companyIds: string[] = Array.isArray(body.companyIds) ? body.companyIds : [];
        const strategy: DebtDistributionStrategy =
          body.strategy === 'even_count' ||
          body.strategy === 'weighted_invoices' ||
          body.strategy === 'weighted_balance'
            ? body.strategy
            : 'weighted_balance';
        const selectedCollectorUids: string[] = Array.isArray(body.collectorUids)
          ? body.collectorUids
          : [];

        const [allAccounts, teamMembers, savedTargets] = await Promise.all([
          loadOverdueDebtAccounts(db),
          loadTeamMembersRoster(),
          loadSavedTargets(),
        ]);

        const targetMap = new Map(savedTargets.map((t) => [t.uid, t]));
        const pool = teamMembers
          .map((m) => {
            const t = targetMap.get(m.uid);
            return {
              uid: m.uid,
              name: m.name,
              email: m.email,
              status: (t?.status || 'active') as CollectorAvailabilityStatus,
              targetSharePct: t?.targetSharePct ?? 0,
              maxAccounts: t?.maxAccounts ?? null,
              maxBalance: t?.maxBalance ?? null,
            };
          })
          .filter((c) =>
            selectedCollectorUids.length > 0
              ? selectedCollectorUids.includes(c.uid) && c.status === 'active'
              : c.status === 'active'
          );

        if (!pool.length) {
          return NextResponse.json(
            {
              success: false,
              message: 'No active collectors selected or available for distribution.',
            },
            { status: 400 }
          );
        }

        const accountsToAssign: DebtAccount[] =
          companyIds.length > 0
            ? allAccounts.filter((a) => companyIds.includes(a.companyId))
            : allAccounts.filter((a) => !a.assignedTo);

        if (!accountsToAssign.length) {
          return NextResponse.json({
            success: true,
            message: 'No eligible accounts found to distribute.',
            assignedCount: 0,
          });
        }

        const assignments = distributeAccountsByQuota(
          accountsToAssign,
          allAccounts,
          pool,
          strategy,
          caller.name
        );

        await commitMetaUpdatesInBatches(
          assignments.map((item) => ({
            companyId: item.companyId,
            payload: {
              assignedTo: item.assignedTo,
              coveredFor: null,
              updatedAt: nowIso,
            },
          }))
        );

        const invoicesCount = accountsToAssign.reduce(
          (s, a) => s + (a.overdueInvoicesCount || 0),
          0
        );
        const totalBalance = Number(
          accountsToAssign.reduce((s, a) => s + (a.totalOverdueBalance || 0), 0).toFixed(2)
        );

        await writeAllocationLog({
          action: 'bulk_distribute',
          reason: `Smart distribution (${strategy}) across ${pool.length} collector(s)`,
          actorUid: caller.uid,
          actorName: caller.name,
          customersCount: assignments.length,
          invoicesCount,
          totalBalance,
        });

        return NextResponse.json({
          success: true,
          message: `Distributed ${assignments.length} customer(s) (${invoicesCount} invoices) across ${pool.length} active collector(s).`,
          assignedCount: assignments.length,
          invoicesCount,
        });
      }

      case 'transfer_portfolio': {
        const fromUid = String(body.fromUid || '').trim();
        const fromName = String(body.fromName || 'Collector').trim();
        const scope: TransferPortfolioScope = body.scope || 'all';
        const customCompanyIds: string[] = Array.isArray(body.companyIds) ? body.companyIds : [];
        const destinationType: 'single' | 'split_by_quota' | 'unassigned' =
          body.destinationType || 'split_by_quota';
        const toUser: DebtAssignedUser | null = body.toUser || null;
        const splitCollectorUids: string[] = Array.isArray(body.splitCollectorUids)
          ? body.splitCollectorUids
          : [];
        const strategy: DebtDistributionStrategy = body.strategy || 'weighted_balance';
        const markAsStatus: CollectorAvailabilityStatus | null = body.markAsStatus || null;
        const tagAsCover = Boolean(body.tagAsCover);
        const reason = String(
          body.reason ||
            (markAsStatus === 'offboarded'
              ? 'Staff Offboarding'
              : markAsStatus === 'on_leave'
                ? 'Annual Leave Cover'
                : 'Portfolio Transfer')
        ).trim();

        if (!fromUid) {
          return NextResponse.json(
            { success: false, message: 'Missing source collector UID.' },
            { status: 400 }
          );
        }

        const [allAccounts, teamMembers, savedTargets] = await Promise.all([
          loadOverdueDebtAccounts(db),
          loadTeamMembersRoster(),
          loadSavedTargets(),
        ]);

        const accountsToMove = filterAccountsForTransfer(
          allAccounts,
          fromUid,
          scope,
          customCompanyIds
        );

        // Update collector availability status if requested (e.g. on_leave or offboarded)
        if (markAsStatus) {
          const targetMap = new Map(savedTargets.map((t) => [t.uid, t]));
          const existingMember = teamMembers.find((m) => m.uid === fromUid);
          const mergedTargets: DebtCollectorTargetConfig[] = [];

          for (const m of teamMembers) {
            const prev = targetMap.get(m.uid);
            mergedTargets.push({
              uid: m.uid,
              name: m.name,
              email: m.email,
              status: m.uid === fromUid ? markAsStatus : prev?.status || 'active',
              targetSharePct: m.uid === fromUid ? 0 : prev?.targetSharePct ?? 0,
              maxAccounts: prev?.maxAccounts ?? null,
              maxBalance: prev?.maxBalance ?? null,
              updatedAt: nowIso,
              updatedBy: caller.name,
            });
            targetMap.delete(m.uid);
          }
          // Preserve any non-roster targets (e.g. already offboarded)
          for (const leftover of targetMap.values()) {
            mergedTargets.push(
              leftover.uid === fromUid
                ? { ...leftover, status: markAsStatus, targetSharePct: 0, updatedAt: nowIso }
                : leftover
            );
          }
          if (!mergedTargets.some((t) => t.uid === fromUid) && existingMember) {
            mergedTargets.push({
              uid: fromUid,
              name: existingMember.name,
              email: existingMember.email,
              status: markAsStatus,
              targetSharePct: 0,
              updatedAt: nowIso,
              updatedBy: caller.name,
            });
          }

          await db.doc(TARGETS_DOC_PATH).set(
            { targets: mergedTargets, updatedAt: nowIso, updatedBy: caller.name },
            { merge: true }
          );
        }

        if (!accountsToMove.length) {
          return NextResponse.json({
            success: true,
            message: markAsStatus
              ? `Updated ${fromName} status to ${markAsStatus.replace('_', ' ')}. No matching accounts needed transfer.`
              : `No matching accounts found for ${fromName}.`,
            movedCount: 0,
            invoicesCount: 0,
          });
        }

        const coverMeta: DebtCoverMetadata | null =
          tagAsCover && destinationType !== 'unassigned'
            ? {
                coveredForUid: fromUid,
                coveredForName: fromName,
                reason,
                coveredAt: nowIso,
                coveredBy: caller.name,
              }
            : null;

        let updates: Array<{ companyId: string; payload: Record<string, any> }> = [];
        let toNameSummary = 'Unassigned';
        let toUidSummary: string | null = null;

        if (destinationType === 'unassigned') {
          updates = accountsToMove.map((acc) => ({
            companyId: acc.companyId,
            payload: { assignedTo: null, coveredFor: null, updatedAt: nowIso },
          }));
        } else if (destinationType === 'single') {
          if (!toUser?.uid) {
            return NextResponse.json(
              { success: false, message: 'Please select a destination collector.' },
              { status: 400 }
            );
          }
          toNameSummary = toUser.name;
          toUidSummary = toUser.uid;
          updates = accountsToMove.map((acc) => ({
            companyId: acc.companyId,
            payload: {
              assignedTo: {
                uid: toUser.uid,
                name: toUser.name,
                email: toUser.email,
                assignedAt: nowIso,
                assignedBy: caller.name,
              },
              coveredFor: coverMeta,
              updatedAt: nowIso,
            },
          }));
        } else {
          // split_by_quota across active collectors (excluding fromUid)
          const latestTargets = markAsStatus ? await loadSavedTargets() : savedTargets;
          const tMap = new Map(latestTargets.map((t) => [t.uid, t]));
          const pool = teamMembers
            .filter((m) => m.uid !== fromUid)
            .map((m) => {
              const t = tMap.get(m.uid);
              return {
                uid: m.uid,
                name: m.name,
                email: m.email,
                status: (t?.status || 'active') as CollectorAvailabilityStatus,
                targetSharePct: t?.targetSharePct ?? 0,
                maxAccounts: t?.maxAccounts ?? null,
                maxBalance: t?.maxBalance ?? null,
              };
            })
            .filter((c) =>
              splitCollectorUids.length > 0
                ? splitCollectorUids.includes(c.uid) && c.status === 'active'
                : c.status === 'active'
            );

          if (!pool.length) {
            return NextResponse.json(
              {
                success: false,
                message: 'No other active collectors available to receive the transferred portfolio.',
              },
              { status: 400 }
            );
          }

          toNameSummary = `${pool.length} Active Collector(s)`;
          const assignments = distributeAccountsByQuota(
            accountsToMove,
            allAccounts,
            pool,
            strategy,
            caller.name
          );

          updates = assignments.map((item) => ({
            companyId: item.companyId,
            payload: {
              assignedTo: item.assignedTo,
              coveredFor: coverMeta,
              updatedAt: nowIso,
            },
          }));
        }

        await commitMetaUpdatesInBatches(updates);

        const invoicesCount = accountsToMove.reduce(
          (s, a) => s + (a.overdueInvoicesCount || 0),
          0
        );
        const totalBalance = Number(
          accountsToMove.reduce((s, a) => s + (a.totalOverdueBalance || 0), 0).toFixed(2)
        );

        await writeAllocationLog({
          action: 'transfer_portfolio',
          reason,
          actorUid: caller.uid,
          actorName: caller.name,
          fromUid,
          fromName,
          toUid: toUidSummary,
          toName: toNameSummary,
          customersCount: accountsToMove.length,
          invoicesCount,
          totalBalance,
        });

        return NextResponse.json({
          success: true,
          message: `Transferred ${accountsToMove.length} customer(s) (${invoicesCount} invoices) from ${fromName} to ${toNameSummary}.`,
          movedCount: accountsToMove.length,
          invoicesCount,
        });
      }

      case 'restore_cover': {
        const targetUid = String(body.targetUid || '').trim();
        if (!targetUid) {
          return NextResponse.json(
            { success: false, message: 'Missing collector UID to restore.' },
            { status: 400 }
          );
        }

        const [allAccounts, teamMembers, savedTargets] = await Promise.all([
          loadOverdueDebtAccounts(db),
          loadTeamMembersRoster(),
          loadSavedTargets(),
        ]);

        const collector = teamMembers.find((m) => m.uid === targetUid);
        const coveredAccounts = allAccounts.filter(
          (a) => a.coveredFor?.coveredForUid === targetUid
        );

        const targetName =
          collector?.name || coveredAccounts[0]?.coveredFor?.coveredForName || 'Collector';
        const targetEmail = collector?.email || '';

        if (coveredAccounts.length > 0) {
          await commitMetaUpdatesInBatches(
            coveredAccounts.map((acc) => ({
              companyId: acc.companyId,
              payload: {
                assignedTo: {
                  uid: targetUid,
                  name: targetName,
                  email: targetEmail,
                  assignedAt: nowIso,
                  assignedBy: caller.name,
                },
                coveredFor: null,
                updatedAt: nowIso,
              },
            }))
          );
        }

        // Set collector status back to active if they were on_leave
        if (savedTargets.length > 0) {
          const updatedTargets = savedTargets.map((t) =>
            t.uid === targetUid && t.status === 'on_leave'
              ? { ...t, status: 'active' as CollectorAvailabilityStatus, updatedAt: nowIso }
              : t
          );
          await db.doc(TARGETS_DOC_PATH).set(
            { targets: updatedTargets, updatedAt: nowIso, updatedBy: caller.name },
            { merge: true }
          );
        }

        const invoicesCount = coveredAccounts.reduce(
          (s, a) => s + (a.overdueInvoicesCount || 0),
          0
        );
        const totalBalance = Number(
          coveredAccounts.reduce((s, a) => s + (a.totalOverdueBalance || 0), 0).toFixed(2)
        );

        await writeAllocationLog({
          action: 'restore_cover',
          reason: 'Returned from leave — cover restored',
          actorUid: caller.uid,
          actorName: caller.name,
          toUid: targetUid,
          toName: targetName,
          customersCount: coveredAccounts.length,
          invoicesCount,
          totalBalance,
        });

        return NextResponse.json({
          success: true,
          message: `Restored ${coveredAccounts.length} customer(s) (${invoicesCount} invoices) back to ${targetName}.`,
          restoredCount: coveredAccounts.length,
          invoicesCount,
        });
      }

      default:
        return NextResponse.json(
          { success: false, message: `Unsupported allocation action: ${body.action}` },
          { status: 400 }
        );
    }
  } catch (error: any) {
    console.error('[POST /api/debt-management/allocations] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update debt allocations.' },
      { status: 500 }
    );
  }
}
