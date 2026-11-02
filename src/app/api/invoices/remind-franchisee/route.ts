import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { sendInvoicingReminderEmail } from '@/lib/invoicing-completion-email';

const db = getFirestore(adminApp);

const RemindItemSchema = z.object({
  franchiseeName: z.string().min(1),
  franchiseeId: z.string().optional().nullable(),
  totalSignedCustomers: z.number().int().min(0).optional().default(0),
  invoicedCustomersCount: z.number().int().min(0).optional().default(0),
  uninvoicedCustomersCount: z.number().int().min(0).optional().default(0),
  totalInvoicedAmount: z.number().min(0).optional().default(0),
});

const RemindRequestSchema = z.object({
  billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
  billingMonthLabel: z.string().min(1),
  remindedByUid: z.string().optional().nullable(),
  remindedByName: z.string().optional().nullable(),
  customMessage: z.string().optional().nullable(),
  targets: z.array(RemindItemSchema).min(1),
});

function sanitizeDocKey(val: string): string {
  return String(val || 'all')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const validated = RemindRequestSchema.parse(body);

    const {
      billingMonth,
      billingMonthLabel,
      remindedByUid,
      remindedByName,
      customMessage,
      targets,
    } = validated;

    const reqUrl = new URL(request.url);
    const baseUrl = `${reqUrl.protocol}//${reqUrl.host}`;
    const nowIso = new Date().toISOString();

    // Load franchisees and users to resolve email addresses and user UIDs for in-app notifications
    const [franchiseesSnap, usersSnap] = await Promise.all([
      db.collection('franchisees').get().catch(() => null),
      db.collection('users').get().catch(() => null),
    ]);

    const franchiseeDocs = franchiseesSnap ? franchiseesSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
    const userDocs = usersSnap ? usersSnap.docs.map((d) => ({ uid: d.id, ...d.data() })) : [];

    const results: Array<{
      franchiseeName: string;
      emailsSentTo: string[];
      notifiedUserUids: string[];
      emailSuccess: boolean;
      remindedAt: string;
    }> = [];

    for (const target of targets) {
      const targetNameClean = target.franchiseeName.trim().toLowerCase();
      const targetIdClean = String(target.franchiseeId || '').trim().toLowerCase();

      const recipientEmails = new Set<string>();
      const matchedUserUids = new Set<string>();

      // 1. Check `franchisees` collection
      for (const f of franchiseeDocs as any[]) {
        const fName = String(f.name || f.franchiseeName || '').trim().toLowerCase();
        const fId = String(f.id || f.internalId || f.franchiseeId || '').trim().toLowerCase();
        if (
          (targetNameClean && fName === targetNameClean) ||
          (targetIdClean && fId && fId === targetIdClean)
        ) {
          if (f.email && String(f.email).includes('@')) {
            recipientEmails.add(String(f.email).trim().toLowerCase());
          }
        }
      }

      // 2. Check `users` collection (primary franchisee or linkedFranchisees)
      for (const u of userDocs as any[]) {
        const uFran = String(u.franchisee || '').trim().toLowerCase();
        const uFranId = String(u.franchiseeId || u.franchiseeInternalId || '').trim().toLowerCase();
        const linked: any[] = Array.isArray(u.linkedFranchisees) ? u.linkedFranchisees : [];
        const matchesLinked = linked.some((lf) => {
          const lfName = String(lf?.franchiseeName || lf?.name || '').trim().toLowerCase();
          const lfId = String(lf?.franchiseeId || '').trim().toLowerCase();
          return (
            (targetNameClean && lfName === targetNameClean) ||
            (targetIdClean && lfId && lfId === targetIdClean)
          );
        });

        if (
          (targetNameClean && uFran === targetNameClean) ||
          (targetIdClean && uFranId && uFranId === targetIdClean) ||
          matchesLinked
        ) {
          if (u.uid) matchedUserUids.add(String(u.uid));
          if (u.email && String(u.email).includes('@')) {
            recipientEmails.add(String(u.email).trim().toLowerCase());
          }
        }
      }

      const emailList = Array.from(recipientEmails);
      const primaryEmail = emailList[0] || 'accounts@mailplus.com.au';
      const ccList = emailList.slice(1);

      const uninvoicedCount =
        target.uninvoicedCustomersCount ??
        Math.max(0, (target.totalSignedCustomers || 0) - (target.invoicedCustomersCount || 0));

      // Send HTML email reminder
      const emailRes = await sendInvoicingReminderEmail({
        toEmail: primaryEmail,
        ccEmails: ccList,
        franchiseeName: target.franchiseeName,
        franchiseeId: target.franchiseeId || undefined,
        billingMonth,
        billingMonthLabel,
        totalSignedCustomers: target.totalSignedCustomers,
        invoicedCustomersCount: target.invoicedCustomersCount,
        uninvoicedCustomersCount: uninvoicedCount,
        totalInvoicedAmount: target.totalInvoicedAmount,
        remindedByName: remindedByName || 'MailPlus Accounts',
        customMessage: customMessage || undefined,
        baseUrl,
      });

      // Create in-app Bell Notification for each matched franchisee user
      const uidList = Array.from(matchedUserUids);
      const notifTitle = `Action Required: Complete ${billingMonthLabel} Invoicing`;
      const notifMessage =
        uninvoicedCount === 0 && (target.totalSignedCustomers || 0) > 0
          ? `All ${target.totalSignedCustomers} customers for ${target.franchiseeName} are invoiced for ${billingMonthLabel}, but you haven't clicked "Complete Invoicing" to notify Accounts yet.`
          : `Please complete your ${billingMonthLabel} customer invoicing and account reconciliation for ${target.franchiseeName} (${target.invoicedCustomersCount || 0}/${target.totalSignedCustomers || 0} invoiced).`;

      await Promise.all(
        uidList.map((uid) =>
          db
            .collection('users')
            .doc(uid)
            .collection('notifications')
            .add({
              title: notifTitle,
              message: notifMessage,
              type: 'invoicing_reminder',
              billingMonth,
              franchiseeName: target.franchiseeName,
              createdAt: nowIso,
              isRead: false,
              link: `/admin/customer-invoicing?month=${encodeURIComponent(billingMonth)}&complete=true`,
            })
            .catch((err) => console.warn('Could not write user notification:', err))
        )
      );

      // Persist reminder audit record in `franchisee_invoicing_reminders`
      const reminderDocId = `${sanitizeDocKey(target.franchiseeName)}_${billingMonth}`;
      await db
        .collection('franchisee_invoicing_reminders')
        .doc(reminderDocId)
        .set(
          {
            franchiseeName: target.franchiseeName,
            franchiseeId: target.franchiseeId || null,
            billingMonth,
            billingMonthLabel,
            lastRemindedAt: nowIso,
            lastRemindedByUid: remindedByUid || null,
            lastRemindedByName: remindedByName || 'Admin',
            emailsSentTo: emailList,
            notifiedUserUids: uidList,
            reminderCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

      results.push({
        franchiseeName: target.franchiseeName,
        emailsSentTo: emailList.length > 0 ? emailList : [primaryEmail],
        notifiedUserUids: uidList,
        emailSuccess: Boolean(emailRes?.success),
        remindedAt: nowIso,
      });
    }

    return NextResponse.json({
      success: true,
      remindedCount: results.length,
      results,
    });
  } catch (error: any) {
    console.error('[POST /api/invoices/remind-franchisee] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to send franchisee invoicing reminder.' },
      { status: 500 }
    );
  }
}
