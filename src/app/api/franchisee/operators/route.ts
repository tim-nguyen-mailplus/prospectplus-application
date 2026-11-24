import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { Operator } from '@/lib/types';
import { sendOperatorAddedEmail } from '@/lib/operator-notification-email';
import { resolveImpersonatedUid } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';
const db = getFirestore(adminApp);

interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  role: string;
  activeRole: string;
  franchiseeId?: string;
  activeFranchiseeId?: string;
  franchiseeName?: string;
  linkedFranchisees?: Array<{ franchiseeId: string; franchiseeName?: string }>;
  isAdmin: boolean;
}

async function authenticateRequest(req: Request): Promise<{ user?: AuthenticatedUser; error?: string; status?: number }> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { error: 'Missing or invalid Authorization header', status: 401 };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { error: 'Empty authentication token', status: 401 };
  }

  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = await resolveImpersonatedUid(req, decoded.uid);
    const userDoc = await db.collection('users').doc(uid).get();
    const userData = userDoc.exists ? userDoc.data() : null;

    const role = String(userData?.role || 'user').trim();
    const activeRole = String(userData?.activeRole || role).trim();
    const activeRoleLower = activeRole.toLowerCase();

    const isAdmin = Boolean(
      activeRoleLower === 'admin' ||
      activeRoleLower === 'super user' ||
      activeRoleLower === 'superadmin' ||
      activeRoleLower === 'operations' ||
      activeRoleLower === 'operations manager' ||
      (userData as any)?.superAdmin ||
      (userData as any)?.isSuperAdmin
    );

    const isFran = Boolean(
      activeRoleLower === 'franchisee' ||
      role.toLowerCase() === 'franchisee' ||
      userData?.franchiseeId ||
      (Array.isArray(userData?.linkedFranchisees) && userData.linkedFranchisees.length > 0)
    );

    if (!isAdmin && !isFran) {
      return { error: 'Forbidden: Insufficient privileges', status: 403 };
    }

    const linked = Array.isArray(userData?.linkedFranchisees) ? userData.linkedFranchisees : [];
    const defaultFranId = String(
      userData?.activeFranchiseeId ||
      userData?.franchiseeId ||
      userData?.franchiseeInternalId ||
      linked[0]?.franchiseeId ||
      ''
    ).trim();

    const matchedLinked = linked.find((f: any) => String(f.franchiseeId) === defaultFranId) || linked[0];
    const defaultFranName = String(
      matchedLinked?.franchiseeName ||
      userData?.franchisee ||
      userData?.franchiseeName ||
      ''
    ).trim();

    return {
      user: {
        uid,
        email: decoded.email || userData?.email || '',
        name: userData?.displayName || userData?.name || decoded.name || 'Franchisee User',
        role,
        activeRole,
        franchiseeId: defaultFranId,
        activeFranchiseeId: defaultFranId,
        franchiseeName: defaultFranName,
        linkedFranchisees: linked,
        isAdmin,
      },
    };
  } catch (err: any) {
    console.error('[API /api/franchisee/operators] Auth error:', err);
    return { error: 'Invalid or expired authentication session', status: 401 };
  }
}

async function resolveFranchiseeName(franchiseeId: string, fallbackName?: string): Promise<string> {
  if (!franchiseeId) return fallbackName || 'MailPlus Territory';
  try {
    const fDoc = await db.collection('franchisees').doc(franchiseeId).get();
    if (fDoc.exists && fDoc.data()?.name) {
      return fDoc.data()!.name;
    }
    const qSnap = await db.collection('franchisees').where('internalId', '==', franchiseeId).limit(1).get();
    if (!qSnap.empty && qSnap.docs[0].data()?.name) {
      return qSnap.docs[0].data().name;
    }
  } catch {
    // Non-fatal, use fallback
  }
  return fallbackName || franchiseeId;
}

export async function GET(req: Request) {
  try {
    const { user, error, status } = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ success: false, message: error }, { status: status || 401 });
    }

    const { searchParams } = new URL(req.url);
    const requestedFranId = (searchParams.get('franchiseeId') || '').trim();

    // Determine target franchisee ID(s)
    const allowedIds = new Set<string>();
    if (user.franchiseeId) allowedIds.add(String(user.franchiseeId));
    (user.linkedFranchisees || []).forEach((f) => {
      if (f.franchiseeId) allowedIds.add(String(f.franchiseeId));
    });

    let targetFranId = user.franchiseeId || '';
    if (requestedFranId) {
      if (!user.isAdmin && !allowedIds.has(requestedFranId)) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: You do not have access to this franchisee territory.' },
          { status: 403 }
        );
      }
      targetFranId = requestedFranId;
    }

    if (!targetFranId && !user.isAdmin) {
      return NextResponse.json(
        { success: false, message: 'No franchisee territory linked to this account.' },
        { status: 400 }
      );
    }

    // Query operators for the territory
    const candidateIds = new Set<string>();
    if (targetFranId) {
      candidateIds.add(targetFranId);
    } else if (user.isAdmin) {
      // If admin doesn't provide a franchiseeId, they can pass 'ALL' or fetch for all linked
      allowedIds.forEach((id) => candidateIds.add(id));
    }

    const operatorsMap = new Map<string, Operator>();

    for (const cid of candidateIds) {
      if (!cid) continue;
      const [mainSnap, linkedSnap] = await Promise.all([
        db.collection('operators').where('mainFranchiseeId', '==', cid).get(),
        db.collection('operators').where('linkedFranchiseeIds', 'array-contains', cid).get(),
      ]);

      mainSnap.docs.forEach((docSnap) => {
        operatorsMap.set(docSnap.id, {
          internalId: docSnap.id,
          ...(docSnap.data() as any),
        } as Operator);
      });

      linkedSnap.docs.forEach((docSnap) => {
        operatorsMap.set(docSnap.id, {
          internalId: docSnap.id,
          ...(docSnap.data() as any),
        } as Operator);
      });
    }

    const operatorsList = Array.from(operatorsMap.values()).sort((a, b) => {
      const nameA = `${a.givenNames || ''} ${a.surname || ''}`.trim();
      const nameB = `${b.givenNames || ''} ${b.surname || ''}`.trim();
      return nameA.localeCompare(nameB);
    });

    const franchiseeName = await resolveFranchiseeName(targetFranId, user.franchiseeName);

    return NextResponse.json({
      success: true,
      operators: operatorsList,
      franchisee: {
        id: targetFranId,
        name: franchiseeName,
      },
    });
  } catch (error: any) {
    console.error('[API /api/franchisee/operators GET] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to fetch operators' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const { user, error, status } = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ success: false, message: error }, { status: status || 401 });
    }

    const body = await req.json();
    const givenNames = String(body.givenNames || '').trim();
    const surname = String(body.surname || '').trim();
    const title = String(body.title || '').trim();
    const contactPhone = String(body.contactPhone || '').trim();
    const contactEmail = String(body.contactEmail || '').trim().toLowerCase();
    const employment = String(body.employment || 'Full Time').trim();
    const mainFranchiseeId = String(body.mainFranchiseeId || user.franchiseeId || '').trim();
    const linkedFranchiseeIds = Array.isArray(body.linkedFranchiseeIds)
      ? body.linkedFranchiseeIds.map((id: any) => String(id).trim()).filter(Boolean)
      : [];

    if (!givenNames) {
      return NextResponse.json({ success: false, message: 'First name / Given names is required.' }, { status: 400 });
    }
    if (!surname) {
      return NextResponse.json({ success: false, message: 'Surname / Last name is required.' }, { status: 400 });
    }
    if (!contactPhone) {
      return NextResponse.json({ success: false, message: 'Contact mobile/phone is required.' }, { status: 400 });
    }
    if (!contactEmail) {
      return NextResponse.json({ success: false, message: 'Contact email is required.' }, { status: 400 });
    }
    if (!mainFranchiseeId) {
      return NextResponse.json({ success: false, message: 'Franchisee territory ID is required.' }, { status: 400 });
    }

    // Permission check: ensure user owns/manages this territory
    const allowedIds = new Set<string>();
    if (user.franchiseeId) allowedIds.add(String(user.franchiseeId));
    (user.linkedFranchisees || []).forEach((f) => {
      if (f.franchiseeId) allowedIds.add(String(f.franchiseeId));
    });

    if (!user.isAdmin && !allowedIds.has(mainFranchiseeId)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: You are not authorized to add operators to this territory.' },
        { status: 403 }
      );
    }

    // Generate unique internal ID: OP-XXXXXX
    let internalId = '';
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 10) {
      attempts++;
      const randomNum = Math.floor(100000 + Math.random() * 900000);
      const testId = `OP-${randomNum}`;
      const existing = await db.collection('operators').doc(testId).get();
      if (!existing.exists) {
        internalId = testId;
        isUnique = true;
      }
    }

    if (!internalId) {
      internalId = `OP-${Date.now().toString().slice(-6)}`;
    }

    const franchiseeName = await resolveFranchiseeName(mainFranchiseeId, user.franchiseeName);

    const newOperatorData: Operator & Record<string, any> = {
      internalId,
      mainFranchiseeId,
      linkedFranchiseeIds,
      title: title || '',
      givenNames,
      surname,
      contactPhone,
      contactEmail,
      operatorStatus: 'Active',
      employment: employment || 'Full Time',
      createdAt: new Date().toISOString(),
      createdByUid: user.uid,
      createdByName: user.name,
      createdByEmail: user.email,
    };

    // Save to Firestore
    await db.collection('operators').doc(internalId).set(newOperatorData);

    // Send automated notification email to dispatcher@mailplus.com.au
    try {
      await sendOperatorAddedEmail({
        operator: newOperatorData,
        franchiseeName,
        franchiseeId: mainFranchiseeId,
        franchiseeEmail: user.email,
        submittedByName: user.name,
        submittedByEmail: user.email,
      });
    } catch (emailErr) {
      console.error('[API /api/franchisee/operators POST] Email notification dispatch failed:', emailErr);
      // Non-fatal for the creation response, but logged
    }

    return NextResponse.json({
      success: true,
      message: `Operator ${givenNames} ${surname} (${internalId}) created successfully and Dispatch has been notified.`,
      operator: newOperatorData,
    }, { status: 201 });
  } catch (error: any) {
    console.error('[API /api/franchisee/operators POST] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to create operator' },
      { status: 500 }
    );
  }
}

