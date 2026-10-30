import { NextRequest, NextResponse } from 'next/server';
import { getLpoConnectDb } from '@/lib/lpo-connect-db';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const resolvedParams = await params;
        const id = String(resolvedParams.id || '').trim();
        
        if (!id) {
            return NextResponse.json({ success: false, error: 'Missing LPO ID' }, { status: 400 });
        }

        // 1. Check directly in mp-lpo-connect (lpoconnect) Firestore database 'lpo' collection
        try {
            const lpoConnectDb = getLpoConnectDb();
            const lpoSnap = await lpoConnectDb.collection('lpo').doc(id).get();

            if (lpoSnap.exists) {
                const lpoData = lpoSnap.data() || {};
                const isDisabled = Boolean(lpoData.disabled || lpoData.status === 'Lost' || lpoData.status === 'Disabled');

                // Also check linked user in 'users' collection
                let userEmail: string | null = null;
                let hasLoggedIn = false;
                try {
                    const usersSnap = await lpoConnectDb.collection('users').where('lpo_id', '==', id).limit(5).get();
                    if (!usersSnap.empty) {
                        const primaryUser = usersSnap.docs[0].data() || {};
                        userEmail = primaryUser.email || null;
                        hasLoggedIn = usersSnap.docs.some((u) => {
                            const ud = u.data() || {};
                            return Boolean(ud.hasCompletedTour || (Array.isArray(ud.fcmTokens) && ud.fcmTokens.length > 0) || ud.lastLogin);
                        });
                    }
                } catch (uErr) {}

                return NextResponse.json({
                    success: true,
                    existsInLpoCollection: true,
                    isActive: !isDisabled,
                    hasLoggedIn,
                    userEmail,
                    name: lpoData.name || null,
                    lpoData,
                });
            }
        } catch (dbErr) {
            console.warn('[API /api/lpo/[id]] Direct lpoconnect DB check warning, falling back to Cloud Function:', dbErr);
        }

        // 2. Fallback to Cloud Function checkLpoStatus
        const url = `https://us-central1-mp-lpo-connect.cloudfunctions.net/checkLpoStatus?id=${encodeURIComponent(id)}`;
        const response = await fetch(url);
        
        if (response.status === 404) {
            return NextResponse.json({ success: true, existsInLpoCollection: false, name: null, isActive: false });
        }
        
        if (!response.ok) {
            throw new Error(`Failed to fetch LPO details: ${response.status} ${response.statusText}`);
        }
        
        const data = await response.json();
        return NextResponse.json({
            ...data,
            existsInLpoCollection: Boolean(data.isActive || data.name),
        });
    } catch (error: any) {
        console.error("LPO fetch error:", error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}
