import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { buildInitiatedCallActivity } from '@/lib/telephony';
import {
  ensureTelcodeAddressBookEntry,
  initiateTelcodeOutboundCall,
  type TelcodeAddressBookContactType,
} from '@/services/telephony/telcode-provider';
import { getTelephonySettingsServer } from '@/services/telephony-server';

const ADDRESS_BOOK_CONTACT_TYPES = new Set<TelcodeAddressBookContactType>([
  'contact',
  'operator',
  'franchisee',
]);

const LOGGABLE_COLLECTIONS = new Set(['companies', 'leads', 'franchisees', 'operators']);

const TELCODE_DISABLED = true;

export async function POST(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const toNumber = String(body.toNumber || body.number || '').trim();
    const extension = String(body.extension || body.fromUserId || '').trim();
    const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
    const contactType = typeof body.contactType === 'string' ? body.contactType.trim().toLowerCase() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const entityCollection = typeof body.entityCollection === 'string' ? body.entityCollection.trim() : '';
    const entityId = typeof body.entityId === 'string' ? body.entityId.trim() : '';

    if (!toNumber) {
      return NextResponse.json({ success: false, message: 'Missing destination number (toNumber / number)' }, { status: 400 });
    }
    if (!extension) {
      return NextResponse.json({ success: false, message: 'Missing rep Telcode extension (extension / fromUserId)' }, { status: 400 });
    }

    const settings = await getTelephonySettingsServer();
    if (settings.telcode?.enabled === false && settings.activeProvider !== 'telcode') {
      return NextResponse.json({ success: false, message: 'Telcode is disabled in telephony settings.' }, { status: 400 });
    }

    let addressBookResult: { telcodeId?: number | string; created?: boolean } | undefined;
    if (contactName && ADDRESS_BOOK_CONTACT_TYPES.has(contactType as TelcodeAddressBookContactType)) {
      try {
        const ensured = await ensureTelcodeAddressBookEntry({
          phoneNumber: toNumber,
          contactName,
          contactType: contactType as TelcodeAddressBookContactType,
          description: description || undefined,
          entityCollection: entityCollection || undefined,
          entityId: entityId || undefined,
        });
        if (ensured.success) {
          addressBookResult = {
            telcodeId: ensured.telcodeId,
            created: ensured.created,
          };
        } else if (ensured.error) {
          console.warn('[Telcode Outbound Call API] Address book sync skipped/failed:', ensured.error);
        }
      } catch (abErr) {
        console.warn('[Telcode Outbound Call API] Address book sync error (continuing call):', abErr);
      }
    }

    const result = await initiateTelcodeOutboundCall({
      toNumber,
      extension,
      idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
    });

    if (
      result.success &&
      body.logInitiated === true &&
      entityCollection &&
      entityId &&
      LOGGABLE_COLLECTIONS.has(entityCollection)
    ) {
      try {
        const db = getFirestore(adminApp);
        const activityPayload = buildInitiatedCallActivity(
          toNumber,
          {
            displayName: (user as any).name || user.email || 'Staff',
            email: user.email || undefined,
            preferredTelephonyProvider: 'telcode',
          },
          {
            author: (user as any).name || user.email || 'Staff',
            email: user.email || undefined,
            sourceLabel: 'Mobile QR (Pulse)',
            contextLabel: contactName || undefined,
            callTargetType: contactType || undefined,
          }
        );
        await db.collection(entityCollection).doc(entityId).collection('activity').add({
          ...activityPayload,
          ...(result.callId ? { callId: result.callId } : {}),
        });
      } catch (logErr) {
        console.warn('[Telcode Outbound Call API] Failed to log initiated activity:', logErr);
      }
    }

    return NextResponse.json(
      {
        ...result,
        ...(addressBookResult ? { addressBookId: addressBookResult.telcodeId, addressBookCreated: addressBookResult.created } : {}),
      },
      { status: result.success ? 200 : 400 }
    );
  } catch (error: any) {
    console.error('[Telcode Outbound Call API] Error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
