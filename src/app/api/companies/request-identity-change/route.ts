import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';
import { validateABN } from '@/lib/utils';
import {
  sendCompanyIdentityChangeItEmail,
  type CompanyIdentityChangeAttachment,
} from '@/lib/company-identity-change-email';

const MAX_ATTACHMENTS = 10;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const {
      companyId,
      requestedCompanyName,
      requestedAbn,
      reason,
      attachments,
      requestedByName,
      requestedByEmail,
      requestedByUid,
      requestedByRole,
    } = body || {};

    const cleanCompanyId = String(companyId || '').trim();
    const cleanRequestedName = String(requestedCompanyName || '').trim();
    const cleanRequestedAbn = String(requestedAbn || '')
      .replace(/\s+/g, '')
      .replace(/-/g, '')
      .trim();
    const cleanReason = String(reason || '').trim();

    if (!cleanCompanyId) {
      return NextResponse.json(
        { success: false, message: 'Company ID is required.' },
        { status: 400 }
      );
    }

    if (!cleanRequestedName && !cleanRequestedAbn) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please provide a requested Company Name and/or ABN.',
        },
        { status: 400 }
      );
    }

    if (cleanRequestedAbn && !validateABN(cleanRequestedAbn)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Requested ABN must be a valid 11-digit Australian Business Number.',
        },
        { status: 400 }
      );
    }

    if (!cleanReason) {
      return NextResponse.json(
        { success: false, message: 'Please provide a reason for the requested change.' },
        { status: 400 }
      );
    }

    const sanitizedAttachments: CompanyIdentityChangeAttachment[] = Array.isArray(attachments)
      ? attachments
          .slice(0, MAX_ATTACHMENTS)
          .filter((item) => item && typeof item.name === 'string' && typeof item.url === 'string' && item.url.trim())
          .map((item) => ({
            id: typeof item.id === 'string' ? item.id : undefined,
            name: String(item.name).trim(),
            url: String(item.url).trim(),
            size: typeof item.size === 'number' ? item.size : undefined,
            type: typeof item.type === 'string' ? item.type : undefined,
            uploadedAt: typeof item.uploadedAt === 'string' ? item.uploadedAt : undefined,
            uploadedBy: typeof item.uploadedBy === 'string' ? item.uploadedBy : undefined,
          }))
      : [];

    const [compSnap, leadSnap] = await Promise.all([
      adminDb.collection('companies').doc(cleanCompanyId).get().catch(() => null),
      adminDb.collection('leads').doc(cleanCompanyId).get().catch(() => null),
    ]);

    if (!compSnap?.exists && !leadSnap?.exists) {
      return NextResponse.json(
        { success: false, message: 'Customer record not found.' },
        { status: 404 }
      );
    }

    const docData = {
      ...(leadSnap?.exists ? leadSnap.data() : {}),
      ...(compSnap?.exists ? compSnap.data() : {}),
    } as Record<string, any>;

    const currentCompanyName = String(docData.companyName || cleanCompanyId).trim();
    const currentAbn = docData.abn ? String(docData.abn).trim() : '';
    const entityId = docData.entityId ? String(docData.entityId).trim() : '';
    const internalId = String(
      docData.internalid || docData.internalId || docData.salesRecordInternalId || ''
    ).trim();
    const franchiseeName = String(
      docData.franchisee || docData.franchiseeName || docData.franchisee_id || ''
    ).trim();

    const requesterName = String(
      requestedByName || req.headers.get('x-user-name') || 'ProspectPlus User'
    ).trim();
    const requesterEmail = String(
      requestedByEmail || req.headers.get('x-user-email') || ''
    ).trim();
    const requesterUid = String(requestedByUid || '').trim();
    const requesterRole = String(requestedByRole || '').trim();

    const nowIso = new Date().toISOString();
    const requestRef = adminDb.collection('company_identity_change_requests').doc();

    await requestRef.set({
      id: requestRef.id,
      companyId: cleanCompanyId,
      entityId: entityId || null,
      internalId: internalId || null,
      franchiseeName: franchiseeName || null,
      currentCompanyName,
      requestedCompanyName: cleanRequestedName || null,
      currentAbn: currentAbn || null,
      requestedAbn: cleanRequestedAbn || null,
      reason: cleanReason,
      attachments: sanitizedAttachments,
      attachmentCount: sanitizedAttachments.length,
      status: 'pending',
      requestedByName: requesterName,
      requestedByEmail: requesterEmail || null,
      requestedByUid: requesterUid || null,
      requestedByRole: requesterRole || null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const origin =
      req.headers.get('origin') ||
      req.headers.get('referer') ||
      'https://prospect.mailplus.com.au';
    const baseUrl = origin.startsWith('http')
      ? new URL(origin).origin
      : 'https://prospect.mailplus.com.au';

    const emailResult = await sendCompanyIdentityChangeItEmail({
      requestId: requestRef.id,
      companyId: cleanCompanyId,
      entityId: entityId || undefined,
      internalId: internalId || undefined,
      franchiseeName: franchiseeName || undefined,
      currentCompanyName,
      requestedCompanyName: cleanRequestedName || undefined,
      currentAbn: currentAbn || undefined,
      requestedAbn: cleanRequestedAbn || undefined,
      reason: cleanReason,
      attachments: sanitizedAttachments,
      requestedByName: requesterName,
      requestedByEmail: requesterEmail || undefined,
      requestedByRole: requesterRole || undefined,
      baseUrl,
    });

    if (!emailResult.success) {
      return NextResponse.json(
        {
          success: false,
          message: emailResult.error || 'Failed to email MailPlus IT team.',
        },
        { status: 502 }
      );
    }

    const changeParts: string[] = [];
    if (cleanRequestedName) {
      changeParts.push(`Company Name: "${currentCompanyName}" -> "${cleanRequestedName}"`);
    }
    if (cleanRequestedAbn) {
      changeParts.push(`ABN: "${currentAbn || 'None'}" -> "${cleanRequestedAbn}"`);
    }
    const proofNames = sanitizedAttachments.map((a) => a.name).join(', ');
    const activityNote = [
      `Company Name / ABN change request emailed to mailplusit@mailplus.com.au${requesterEmail ? ` (CC: ${requesterEmail})` : ''} by ${requesterName} [Ref: ${requestRef.id}].`,
      `Requested: ${changeParts.join(' | ')}`,
      `Reason: ${cleanReason}`,
      sanitizedAttachments.length > 0
        ? `Proof attached (${sanitizedAttachments.length}): ${proofNames}`
        : 'Proof attached: None',
    ].join('\n');

    const activityPayload = {
      type: 'Update',
      notes: activityNote,
      author: requesterName,
      date: nowIso,
      createdAt: nowIso,
    };

    const activityWrites: Promise<unknown>[] = [];
    if (compSnap?.exists) {
      activityWrites.push(
        adminDb
          .collection('companies')
          .doc(cleanCompanyId)
          .collection('activity')
          .add(activityPayload)
          .catch((err) => console.warn('[request-identity-change] Failed to log company activity:', err))
      );
    }
    if (leadSnap?.exists) {
      activityWrites.push(
        adminDb
          .collection('leads')
          .doc(cleanCompanyId)
          .collection('activity')
          .add(activityPayload)
          .catch((err) => console.warn('[request-identity-change] Failed to log lead activity:', err))
      );
    }
    await Promise.all(activityWrites);

    return NextResponse.json({
      success: true,
      requestId: requestRef.id,
      message: requesterEmail
        ? `Your Company Name / ABN change request has been emailed to mailplusit@mailplus.com.au and CC'd to ${requesterEmail}.`
        : 'Your Company Name / ABN change request has been emailed to mailplusit@mailplus.com.au.',
    });
  } catch (error: any) {
    console.error('[POST /api/companies/request-identity-change] Error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || 'Failed to submit Company Name / ABN change request.',
      },
      { status: 500 }
    );
  }
}
