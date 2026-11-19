import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { matchPPlusStaffUser, StaffUserCandidate } from '@/lib/staff-lookup-utils';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get('q') || '').trim();

    if (q.length < 2) {
      return NextResponse.json({ found: false });
    }

    const db = getFirestore(adminApp);
    const usersSnap = await db.collection('users').get();

    const candidates: StaffUserCandidate[] = usersSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        displayName: data.displayName,
        name: data.name,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        disabled: data.disabled,
      };
    });

    const found = matchPPlusStaffUser(candidates, q);
    return NextResponse.json({ found });
  } catch (error) {
    console.error('[Public Staff Lookup API Error]:', error);
    return NextResponse.json({ found: false }, { status: 500 });
  }
}
