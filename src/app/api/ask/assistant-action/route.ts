import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { resolveImpersonatedUid } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const EmailDraftOutputSchema = z.object({
  subject: z.string(),
  body: z.string()
});

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.split('Bearer ')[1];
    const decodedToken = await getAuth(adminApp).verifyIdToken(idToken);
    const uid = await resolveImpersonatedUid(req, decodedToken.uid);

    const userSnap = await db.collection('users').doc(uid).get();
    if (!userSnap.exists) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 403 });
    }

    const userProfile = userSnap.data() || {};
    const isSuperAdmin =
      SUPER_ADMIN_UIDS.includes(uid) ||
      userProfile.activeRole === 'Super Admin' ||
      userProfile.defaultRole === 'Super Admin' ||
      (Array.isArray(userProfile.assignedRoles) && userProfile.assignedRoles.includes('Super Admin'));

    if (!canAccessAskProspectPlus(userProfile, isSuperAdmin)) {
      return NextResponse.json({ error: 'Access Denied' }, { status: 403 });
    }

    const body = await req.json();
    const { actionType, invoiceSummary, customInstruction } = body || {};

    if (actionType !== 'draft_email' || !invoiceSummary) {
      return NextResponse.json({ error: 'Invalid assistant action payload' }, { status: 400 });
    }

    const senderName = String(userProfile.displayName || userProfile.firstName || 'MailPlus Team');
    const summaryJson = JSON.stringify(invoiceSummary, null, 2);

    const response = await ai.generate({
      model: 'googleai/gemini-2.5-flash',
      output: { schema: EmailDraftOutputSchema },
      prompt: `You are a helpful MailPlus Australia account and billing assistant drafting a clear, professional, humanized email for ${senderName}.

Using ONLY the verified billing figures below (do not invent any numbers), write a concise email summarizing the billing, service rates, fuel surcharge (FS) totals, average fuel surcharge rate (%), and any rate anomalies or period-over-period changes.

Billing Summary Data:
${summaryJson}

${customInstruction ? `Additional Instruction: ${customInstruction}` : ''}

Requirements:
- Clear, specific subject line.
- Polite, well-structured plain-text body with bullet points for each location if multiple locations are present.
- Format all dollar amounts with $ and 2 decimal places, and percentages with 2 decimal places.
- Sign off as ${senderName}, MailPlus Australia.`
    });

    const draft = response.output;
    if (!draft?.subject || !draft?.body) {
      return NextResponse.json({ error: 'Failed to generate email draft' }, { status: 500 });
    }

    return NextResponse.json({
      subject: draft.subject,
      body: draft.body
    });
  } catch (err: any) {
    console.error('Error in /api/ask/assistant-action:', err);
    return NextResponse.json({ error: err?.message || 'Internal Server Error' }, { status: 500 });
  }
}
