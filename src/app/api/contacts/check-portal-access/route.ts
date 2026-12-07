import { NextRequest, NextResponse } from 'next/server';
import { getLocalMileAdminAuth, getLocalMilePlusDb } from '@/lib/localmile-db';

const MPNS_API_KEY = process.env.MPNS_API_KEY || 'XAZkNK8dVs463EtP7WXWhcUQ0z8Xce47XklzpcBj';

async function checkEmailInLocalMile(cleanEmail: string): Promise<boolean> {
  const normalizedEmail = cleanEmail.toLowerCase();

  const [firestoreResult, authResult] = await Promise.allSettled([
    (async () => {
      const db = getLocalMilePlusDb();
      const lowerSnap = await db
        .collection('users')
        .where('email', '==', normalizedEmail)
        .limit(1)
        .get();
      if (!lowerSnap.empty) return true;

      if (cleanEmail !== normalizedEmail) {
        const exactSnap = await db
          .collection('users')
          .where('email', '==', cleanEmail)
          .limit(1)
          .get();
        if (!exactSnap.empty) return true;
      }
      return false;
    })(),
    (async () => {
      try {
        const auth = getLocalMileAdminAuth();
        await auth.getUserByEmail(normalizedEmail);
        return true;
      } catch (err: any) {
        if (err?.code === 'auth/user-not-found') {
          return false;
        }
        throw err;
      }
    })(),
  ]);

  const inFirestore = firestoreResult.status === 'fulfilled' && firestoreResult.value === true;
  const inAuth = authResult.status === 'fulfilled' && authResult.value === true;

  if (firestoreResult.status === 'rejected') {
    console.warn('[check-portal-access] LocalMile Firestore lookup failed:', firestoreResult.reason);
  }
  if (authResult.status === 'rejected') {
    console.warn('[check-portal-access] LocalMile Auth lookup failed:', authResult.reason);
  }

  return inFirestore || inAuth;
}

async function checkEmailInShipMate(cleanEmail: string): Promise<boolean> {
  try {
    const mainURL = 'https://mpns.protechly.com/outbound_emails?email=' + encodeURIComponent(cleanEmail);
    const res = await fetch(mainURL, {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': MPNS_API_KEY,
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      console.warn(`[check-portal-access] ShipMate MPNS lookup returned ${res.status}`);
      return false;
    }

    const emailSubjects = await res.json();
    if (!Array.isArray(emailSubjects)) return false;

    return emailSubjects.some((item) => {
      const subject = typeof item?.subject === 'string' ? item.subject : '';
      return (
        subject === 'Create Your ShipMate Password Now' ||
        subject === 'Your MailPlus shipping portal is now ready for you to set up.' ||
        subject.includes('Welcome to your MailPlus Shipping Portal.')
      );
    });
  } catch (err) {
    console.warn('[check-portal-access] ShipMate lookup failed:', err);
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawEmail = typeof body?.email === 'string' ? body.email.trim() : '';

    if (!rawEmail) {
      return NextResponse.json({
        success: true,
        email: '',
        inLocalMile: false,
        inShipMate: false,
        hasAnyAccess: false,
        platforms: [],
        platformLabel: '',
      });
    }

    const [inLocalMile, inShipMate] = await Promise.all([
      checkEmailInLocalMile(rawEmail),
      checkEmailInShipMate(rawEmail),
    ]);

    const platforms: string[] = [];
    if (inLocalMile) platforms.push('LocalMile');
    if (inShipMate) platforms.push('ShipMate');

    return NextResponse.json({
      success: true,
      email: rawEmail,
      inLocalMile,
      inShipMate,
      hasAnyAccess: inLocalMile || inShipMate,
      platforms,
      platformLabel: platforms.join(' & '),
    });
  } catch (error: any) {
    console.error('[check-portal-access API] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
