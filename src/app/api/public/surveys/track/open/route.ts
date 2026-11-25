import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const TRANSPARENT_PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = (searchParams.get('t') || '').trim();

    if (token) {
      const inviteRef = db.collection('survey_invites').doc(token);
      const inviteDoc = await inviteRef.get();

      if (inviteDoc.exists) {
        const data = inviteDoc.data() || {};
        const now = new Date().toISOString();
        const isFirstEmailOpen = !data.emailOpenedAt;

        const updates: Record<string, any> = {
          emailOpenCount: FieldValue.increment(1),
        };
        if (isFirstEmailOpen) {
          updates.emailOpenedAt = now;
        }
        if (data.status === 'sent') {
          updates.status = 'email_opened';
        }

        await inviteRef.update(updates);

        if (isFirstEmailOpen && data.surveyId) {
          await db
            .collection('surveys')
            .doc(data.surveyId)
            .update({
              'stats.totalEmailOpened': FieldValue.increment(1),
            })
            .catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('[GET /api/public/surveys/track/open] Error:', err);
  }

  return new Response(TRANSPARENT_PIXEL, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}
