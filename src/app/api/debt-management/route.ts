import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  loadOverdueDebtAccounts,
  invalidateDebtAccountsCache,
  computeDebtSummary,
  distributeAccountsEvenly,
  recordDebtCallNote,
  applyCustomerPricingAdjustment,
  updateCustomerInvoicePortalSettings,
  escalateDebtCancellationRequest,
  toggleInvoicePaymentWatch,
  notifyInvoicePaymentWatchers,
  fetchOpenTicketsForCompany,
  resolveCompanyPhoneNumber,
  confirmContactsVerified,
  flagContactNeedsUpdate,
  upsertDebtContact,
} from '@/lib/debt-management-server';
import { sendOverdueInvoicesEmail } from '@/lib/debt-management-email';
import { DebtManagementPostRequest, DebtAssignedUser } from '@/lib/debt-management-types';
import { canManageDebtAllocations, canAccessDebtManagement, canFranchiseeAccessLead, isFranchiseeRole } from '@/lib/lead-permissions';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const notesForCompany = (searchParams.get('notesForCompany') || '').trim();

    // Caller identity and permissions check
    const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
    const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();

    let uData: any = null;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      uData = userDoc && userDoc.exists ? userDoc.data() : null;
    }
    const resolvedProfile = uData || { role: callerRole as any, activeRole: callerRole, email: callerEmail, uid: callerUid };
    const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);

    // If caller wants specific notes for a company:
    if (notesForCompany) {
      // Permission check: Admins, Superadmins, Finance, and Finance Managers can view all notes.
      // Franchisees can view notes ONLY if the company belongs to their linked franchise territory.
      const isDebtStaff = canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid);

      if (!isDebtStaff) {
        const isFran = isFranchiseeRole(resolvedProfile);
        if (isFran) {
          const compDoc = await db.collection('companies').doc(notesForCompany).get().catch(() => null);
          if (!compDoc || !compDoc.exists) {
            return NextResponse.json({ success: false, error: 'Company not found' }, { status: 404 });
          }
          const compData = compDoc.data();
          const canAccess = canFranchiseeAccessLead(compData as any, resolvedProfile);
          if (!canAccess) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: You do not have access to debt collection notes for this company.' },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Unauthorized access to debt collection notes.' },
            { status: 403 }
          );
        }
      }

      const [notesSnap, metaSnap] = await Promise.all([
        db
          .collection('companies')
          .doc(notesForCompany)
          .collection('debt_notes')
          .orderBy('createdAt', 'desc')
          .limit(100)
          .get()
          .catch(() => ({ docs: [] } as any)),
        db
          .collection('debt_metadata')
          .doc(notesForCompany)
          .get()
          .catch(() => null),
      ]);

      const notes = notesSnap.docs.map((d: any) => ({
        id: d.id,
        ...d.data(),
      }));
      const metaData = metaSnap && metaSnap.exists ? metaSnap.data() || {} : {};

      return NextResponse.json({
        success: true,
        notes,
        lastContactedAt: metaData.lastContactedAt || null,
        lastContactOutcome: metaData.lastContactOutcome || null,
        lastContactedBy: metaData.lastContactedBy || null,
        lastContactMethod: metaData.lastContactMethod || null,
      });
    }

    // If caller wants open tickets for a company:
    const ticketsForCompany = (searchParams.get('ticketsForCompany') || '').trim();
    if (ticketsForCompany) {
      const isDebtStaff = canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid);
      if (!isDebtStaff) {
        const isFran = isFranchiseeRole(resolvedProfile);
        if (isFran) {
          const compDoc = await db.collection('companies').doc(ticketsForCompany).get().catch(() => null);
          if (!compDoc || !compDoc.exists) {
            return NextResponse.json({ success: false, error: 'Company not found' }, { status: 404 });
          }
          const compData = compDoc.data();
          const canAccess = canFranchiseeAccessLead(compData as any, resolvedProfile);
          if (!canAccess) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: You do not have access to tickets for this company.' },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Unauthorized access to customer tickets.' },
            { status: 403 }
          );
        }
      }

      const accNum = (searchParams.get('accountNumber') || '').trim();
      const compName = (searchParams.get('companyName') || '').trim();
      const tickets = await fetchOpenTicketsForCompany(db, ticketsForCompany, accNum, compName);
      return NextResponse.json({ success: true, tickets });
    }

    // If caller wants live company details (latest phone, contacts, info):
    const companyDetails = (searchParams.get('companyDetails') || '').trim();
    if (companyDetails) {
      const isDebtStaff = canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid);
      let compDoc = await db.collection('companies').doc(companyDetails).get().catch(() => null);
      if (!compDoc || !compDoc.exists) {
        compDoc = await db.collection('leads').doc(companyDetails).get().catch(() => null);
      }

      // If still not found by doc id, search secondary fields
      if (!compDoc || !compDoc.exists) {
        const byEntity = await db
          .collection('companies')
          .where('customerEntityId', '==', companyDetails)
          .limit(1)
          .get()
          .catch(() => null);
        if (byEntity && !byEntity.empty) {
          compDoc = byEntity.docs[0] as any;
        }
      }

      if (!compDoc || !compDoc.exists) {
        return NextResponse.json({ success: false, error: 'Company not found' }, { status: 404 });
      }

      const compData = compDoc.data() || {};
      if (!isDebtStaff) {
        const isFran = isFranchiseeRole(resolvedProfile);
        if (isFran) {
          const canAccess = canFranchiseeAccessLead(compData as any, resolvedProfile);
          if (!canAccess) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: You do not have access to this company.' },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Unauthorized access.' },
            { status: 403 }
          );
        }
      }

      const phone = resolveCompanyPhoneNumber(compData);
      const contacts = Array.isArray(compData.contacts) ? compData.contacts : [];
      const metaSnap = await db.collection('debt_metadata').doc(compDoc.id).get().catch(() => null);
      const metaData = metaSnap && metaSnap.exists ? metaSnap.data() || {} : {};

      return NextResponse.json({
        success: true,
        company: {
          id: compDoc.id,
          phone,
          customerPhone: compData.customerPhone || phone,
          contacts,
          companyName: compData.companyName || compData.name || '',
          accountNumber: compData.accountNumber || compData.customerEntityId || compData.netsuiteId || compDoc.id,
          email: compData.email || compData.billingEmail || compData.accountsEmail || '',
          requiresPortalInvoiceSubmission: Boolean(compData.requiresPortalInvoiceSubmission),
          invoicePortalUrl: compData.invoicePortalUrl || '',
          contactsLastVerifiedAt: metaData.contactsLastVerifiedAt || null,
          contactsLastVerifiedBy: metaData.contactsLastVerifiedBy || null,
          contactVerificationStatus: metaData.contactVerificationStatus || (metaData.contactsLastVerifiedAt ? 'verified' : 'unverified'),
          contactNeedsUpdateReason: metaData.contactNeedsUpdateReason || null,
        },
      });
    }

    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const assignedTo = (searchParams.get('assignedTo') || 'all').trim();
    const agingBucket = (searchParams.get('agingBucket') || 'all').trim();
    const debtStatus = (searchParams.get('status') || 'all').trim();
    const asOfDate = searchParams.get('asOfDate') || undefined;
    const forceRefresh = searchParams.get('refresh') === '1';

    let isManager = false;
    if (callerUid) {
      isManager = canManageDebtAllocations(
        resolvedProfile,
        isSuperAdmin,
        callerUid
      );
    } else if (callerRole) {
      isManager = canManageDebtAllocations({ role: callerRole as any, email: callerEmail }, false);
    }

    // 1. Load all overdue accounts & active staff/team members in parallel
    const [loadedAccounts, usersSnap] = await Promise.all([
      loadOverdueDebtAccounts(db, asOfDate, { forceRefresh }),
      db.collection('users').select('firstName', 'lastName', 'displayName', 'email').get().catch(() => ({ docs: [] } as any)),
    ]);

    let allAccounts = loadedAccounts;

    // 2. Compute overall summary based on visible accounts
    const summary = computeDebtSummary(allAccounts, asOfDate);

    // 3. Format active staff/team members who can handle debt collections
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

    // Mark isTaggedByCurrentUser on each invoice
    if (callerUid) {
      filtered = filtered.map((acc) => ({
        ...acc,
        invoices: acc.invoices.map((inv) => ({
          ...inv,
          isTaggedByCurrentUser: Boolean(
            inv.paymentWatchers?.some((w) => w.uid === callerUid)
          ),
        })),
      }));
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
    let canAccessDebt = false;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      const uData = userDoc && userDoc.exists ? userDoc.data() : null;
      const profile = uData || { role: callerRole as any, email: callerEmail };
      isManager = canManageDebtAllocations(profile, false, callerUid);
      canAccessDebt = canAccessDebtManagement(profile, false, callerUid);
    } else if (callerRole) {
      const profile = { role: callerRole as any, email: callerEmail };
      isManager = canManageDebtAllocations(profile, false);
      canAccessDebt = canAccessDebtManagement(profile, false);
    }

    invalidateDebtAccountsCache();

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

      case 'add_to_my_list': {
        if ((callerUid || callerRole) && !canAccessDebt) {
          return NextResponse.json(
            {
              success: false,
              message: 'Forbidden. You are not authorized to manage debt accounts.',
            },
            { status: 403 }
          );
        }

        const { companyId } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }
        if (!callerUid) {
          return NextResponse.json(
            { success: false, message: 'Sign in required to add an account to your list.' },
            { status: 401 }
          );
        }

        const nowIso = new Date().toISOString();
        const selfAssignee: DebtAssignedUser = {
          uid: callerUid,
          name: author.name,
          email: author.email || callerEmail,
          assignedAt: nowIso,
          assignedBy: author.name,
        };

        const metaRef = db.collection('debt_metadata').doc(companyId);
        await metaRef.set(
          {
            companyId,
            assignedTo: selfAssignee,
            updatedAt: nowIso,
          },
          { merge: true }
        );

        return NextResponse.json({
          success: true,
          message: 'Added account to your list.',
          assignedTo: selfAssignee,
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

      case 'update_invoice_portal': {
        const { companyId, requiresPortalInvoiceSubmission, invoicePortalUrl } = body as any;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await updateCustomerInvoicePortalSettings(
          db,
          {
            companyId,
            requiresPortalInvoiceSubmission: Boolean(requiresPortalInvoiceSubmission),
            invoicePortalUrl: typeof invoicePortalUrl === 'string' ? invoicePortalUrl : '',
          },
          author
        );
        return NextResponse.json({
          success: true,
          message: 'Invoice portal settings updated on company & lead records.',
          requiresPortalInvoiceSubmission: res.requiresPortalInvoiceSubmission,
          invoicePortalUrl: res.invoicePortalUrl,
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

      case 'toggle_invoice_payment_watch': {
        const { companyId, invoiceId, invoiceDocumentID, watch } = body;
        if (!invoiceId) {
          return NextResponse.json(
            { success: false, message: 'Missing invoiceId.' },
            { status: 400 }
          );
        }

        const res = await toggleInvoicePaymentWatch(db, {
          companyId,
          invoiceId,
          invoiceDocumentID,
          watcher: author,
          explicitWatch: watch,
        });

        return NextResponse.json({
          success: true,
          isWatching: res.isWatching,
          watchers: res.watchers,
          message: res.isWatching
            ? `Tagged! You will be notified via email & in-app as soon as this invoice is paid.`
            : 'Payment alert untagged.',
        });
      }

      case 'send_invoices_email': {
        const {
          companyId,
          companyName,
          accountNumber,
          contactName,
          recipientEmails,
          ccEmails,
          subject,
          customMessage,
          invoices = [],
          statementItems,
          attachments,
          totalOverdueBalance,
        } = body as any;

        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        if (!recipientEmails || !Array.isArray(recipientEmails) || recipientEmails.length === 0) {
          return NextResponse.json(
            { success: false, message: 'Please provide at least one recipient email address.' },
            { status: 400 }
          );
        }

        const hasStatementItems = Array.isArray(statementItems) && statementItems.length > 0;
        const hasInvoices = Array.isArray(invoices) && invoices.length > 0;

        if (!hasStatementItems && !hasInvoices) {
          return NextResponse.json(
            { success: false, message: 'Please include at least one statement item or invoice.' },
            { status: 400 }
          );
        }

        // Lookup MAAP account number from company doc if not provided
        let maapBankAcctNo = (body as any).maapBankAcctNo;
        if (!maapBankAcctNo) {
          const compDoc = await db.collection('companies').doc(companyId).get().catch(() => null);
          if (compDoc && compDoc.exists) {
            const cData = compDoc.data();
            maapBankAcctNo = cData?.maapBankAcctNo || cData?.maap_bank_acct_no || cData?.accountNumber;
          }
        }

        const calculatedTotal =
          totalOverdueBalance ??
          (hasStatementItems
            ? statementItems.reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0)
            : invoices.reduce((sum: number, inv: any) => sum + (Number(inv.invoiceTotal) || 0), 0));

        const itemRefsList = hasStatementItems
          ? statementItems.map((item: any) => item.reference || item.id).join(', ')
          : invoices.map((inv: any) => inv.invoiceDocumentID || inv.id).join(', ');
        const itemCount = hasStatementItems ? statementItems.length : invoices.length;

        const effectiveSubject =
          subject ||
          `Overdue Invoices Statement - ${companyName || 'MailPlus Customer'} (${itemCount} item(s))`;

        const validAttachments: Array<{ name: string; url: string }> = Array.isArray(attachments)
          ? attachments.filter((a: any) => a && typeof a.name === 'string' && typeof a.url === 'string')
          : [];

        // Dispatch Email
        const dispatchRes = await sendOverdueInvoicesEmail({
          companyName: companyName || 'Valued Customer',
          accountNumber: accountNumber || '',
          contactName: contactName || '',
          recipientEmails,
          ccEmails,
          subject: effectiveSubject,
          customMessage,
          invoices,
          statementItems: hasStatementItems ? statementItems : undefined,
          attachments: validAttachments.length > 0 ? validAttachments : undefined,
          totalOverdueBalance: calculatedTotal,
          collectorName: author.name || 'MailPlus Credit Management',
          collectorEmail: author.email || 'accounts@mailplus.com.au',
          maapBankAcctNo,
        });

        // Record a DebtCallNote in the audit trail
        const attachmentNote =
          validAttachments.length > 0
            ? ` | Attachments (${validAttachments.length}): ${validAttachments.map((a) => a.name).join(', ')}`
            : '';
        const noteText = `Emailed statement with ${itemCount} item(s) [${itemRefsList}] totaling $${calculatedTotal.toFixed(
          2
        )} to ${recipientEmails.join(', ')}${ccEmails?.length ? ` (CC: ${ccEmails.join(', ')})` : ''}${attachmentNote}.${customMessage ? `\n\nNotes: "${customMessage}"` : ''
          }`;

        await recordDebtCallNote(
          db,
          {
            action: 'log_call_note',
            companyId,
            note: noteText,
            outcome: 'Sent Email / SMS',
          },
          author,
          { updateLastContacted: true, contactMethod: 'email' }
        );

        return NextResponse.json({
          success: true,
          message: `Statement email with ${itemCount} item(s) sent successfully to ${recipientEmails.join(
            ', '
          )}.`,
          simulated: dispatchRes.simulated,
        });
      }

      case 'mark_invoice_paid': {
        const {
          companyId,
          invoiceId,
          invoiceDocumentID,
          paymentReference,
          paymentDate,
          paymentAmount,
          paymentNotes,
        } = body;
        if (!companyId || !invoiceId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId or invoiceId.' },
            { status: 400 }
          );
        }

        const cleanId = String(invoiceDocumentID || invoiceId).trim().replace(/^#/, '');
        const nowIso = new Date().toISOString();
        const effectivePaidAt = paymentDate || nowIso;
        const effectivePaymentRef = paymentReference || `PAY-${cleanId}-${Date.now().toString().slice(-4)}`;

        const patch = {
          status: 'Paid',
          invoiceStatus: 'Paid',
          paidAt: effectivePaidAt,
          paymentReference: effectivePaymentRef,
          paymentNotes: paymentNotes || null,
          updatedAt: nowIso,
        };

        const compInvRef = db.collection('companies').doc(companyId).collection('invoices').doc(invoiceId);
        await compInvRef.set(patch, { merge: true });

        // Synchronize linked franchisee bill if exists
        try {
          const billRef = db.collection('franchisee_bills').doc(`BILL-${cleanId}`);
          const billSnap = await billRef.get();
          if (billSnap.exists) {
            await billRef.update({
              status: 'Paid',
              customerInvoiceStatus: 'Paid',
              paidAt: effectivePaidAt,
              paymentReference: effectivePaymentRef,
              updatedAt: nowIso,
            });
          }
        } catch { }

        // Notify tagged collectors via email & in-app!
        const notifyRes = await notifyInvoicePaymentWatchers(db, {
          invoiceId,
          invoiceDocumentID: cleanId,
          companyId,
          amountPaid: paymentAmount,
          paymentDate: effectivePaidAt,
          paymentReference: effectivePaymentRef,
          recordedBy: author.name,
        });

        return NextResponse.json({
          success: true,
          message: `Invoice #${cleanId} marked as Paid. Notified ${notifyRes.notifiedCount} tagged collector(s).`,
          notifiedCount: notifyRes.notifiedCount,
        });
      }

      case 'set_rta_customer_status': {
        const { companyId, rtaAction, nsId, reason } = body;
        if (!companyId || (rtaAction !== 'deactivate' && rtaAction !== 'activate')) {
          return NextResponse.json(
            { success: false, message: 'Missing or invalid companyId / rtaAction.' },
            { status: 400 }
          );
        }

        const {
          deactivateMailPlusCustomerOnServer,
          activateMailPlusCustomerOnServer,
        } = await import('@/services/mailplus-customer-deactivation-server');

        const apiResult =
          rtaAction === 'deactivate'
            ? await deactivateMailPlusCustomerOnServer({
                leadId: companyId,
                nsId,
                triggeredBy: author.name,
              })
            : await activateMailPlusCustomerOnServer({
                leadId: companyId,
                nsId,
                triggeredBy: author.name,
              });

        if (!apiResult.success) {
          return NextResponse.json(
            { success: false, message: apiResult.message || 'RTA (ShipMate) API call failed.' },
            { status: 502 }
          );
        }

        const actionVerb = rtaAction === 'deactivate' ? 'deactivated' : 'reactivated';
        const auditNote = `RTA (ShipMate) customer account ${actionVerb} (ns_id: ${apiResult.nsId || companyId}) via Debt Management by ${author.name}.${reason ? ` Reason: ${reason}` : ''}`;

        await recordDebtCallNote(
          db,
          {
            action: 'log_call_note',
            companyId,
            note: auditNote,
            outcome: 'General Note',
          },
          author,
          { updateLastContacted: false }
        );

        invalidateDebtAccountsCache();

        return NextResponse.json({
          success: true,
          nsId: apiResult.nsId,
          mailplusCustomerDeactivated: rtaAction === 'deactivate',
          message: apiResult.message,
        });
      }

      case 'confirm_contacts_verified': {
        const { companyId, note } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await confirmContactsVerified(db, companyId, author, note);
        return NextResponse.json({
          success: true,
          message: 'Customer contact details confirmed as up-to-date.',
          contactsLastVerifiedAt: res.contactsLastVerifiedAt,
        });
      }

      case 'flag_contact_needs_update': {
        const { companyId, contactId, contactName, reason } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await flagContactNeedsUpdate(
          db,
          {
            companyId,
            contactId,
            contactName,
            reason: reason || 'Contact no longer at company / wrong number',
          },
          author
        );
        return NextResponse.json({
          success: true,
          message: 'Contact flagged for update.',
          contactFlaggedAt: res.contactFlaggedAt,
          contacts: res.contacts,
        });
      }

      case 'upsert_debt_contact': {
        const { companyId, contact } = body;
        if (!companyId || !contact || (!contact.firstName && !contact.name)) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId or contact name.' },
            { status: 400 }
          );
        }

        const res = await upsertDebtContact(db, { action: 'upsert_debt_contact', companyId, contact }, author);
        return NextResponse.json({
          success: true,
          message: `Contact ${res.contact.name} saved and marked verified.`,
          contact: res.contact,
          contacts: res.contacts,
          contactsLastVerifiedAt: res.contactsLastVerifiedAt,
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
