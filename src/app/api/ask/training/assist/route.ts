import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { askTrainingAssistFlow } from '@/ai/flows/ask-training-assist-flow';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { ALLOWED_COLLECTIONS } from '@/lib/ask/query-spec';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.substring(7);
    let decoded;
    try {
      decoded = await getAuth(adminApp).verifyIdToken(idToken);
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const uid = decoded.uid;
    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 403 });
    }

    const userProfile = { uid, ...userDoc.data() };
    const isSuperAdmin = SUPER_ADMIN_UIDS.includes(uid) || Boolean((userProfile as any).isSuperAdmin);

    if (!canAccessAskProspectPlus(userProfile as any, isSuperAdmin)) {
      return NextResponse.json(
        { error: 'Forbidden: Ask Prospect+ is not available for Franchisee accounts.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { originalQuestion, userExplanation, preferredRuleType, failedCollection } = body;

    if (!userExplanation || typeof userExplanation !== 'string' || !userExplanation.trim()) {
      return NextResponse.json(
        { error: 'Please describe how the AI should find this data.' },
        { status: 400 }
      );
    }

    try {
      const result = await askTrainingAssistFlow({
        originalQuestion: originalQuestion ? String(originalQuestion).trim() : undefined,
        userExplanation: userExplanation.trim(),
        preferredRuleType:
          preferredRuleType === 'vocabulary' ||
          preferredRuleType === 'correction' ||
          preferredRuleType === 'instruction'
            ? preferredRuleType
            : undefined,
        failedCollection: failedCollection ? String(failedCollection) : undefined,
      });

      return NextResponse.json({ result });
    } catch (flowErr: any) {
      console.warn('askTrainingAssistFlow fallback triggered:', flowErr?.message);
      // Deterministic fallback if LLM call fails
      const lower = userExplanation.toLowerCase();
      let guessedCollection: (typeof ALLOWED_COLLECTIONS)[number] = 'leads';
      for (const col of ALLOWED_COLLECTIONS) {
        if (lower.includes(col.toLowerCase())) {
          guessedCollection = col;
          break;
        }
      }
      if (guessedCollection === 'leads' && (lower.includes('signed') || lower.includes('customer') || lower.includes('companies'))) {
        guessedCollection = 'companies';
      } else if (guessedCollection === 'leads' && lower.includes('lpo')) {
        guessedCollection = 'lpo_leads';
      } else if (guessedCollection === 'leads' && lower.includes('invoice')) {
        guessedCollection = 'invoices';
      } else if (guessedCollection === 'leads' && lower.includes('ticket')) {
        guessedCollection = 'tickets';
      }

      return NextResponse.json({
        result: {
          ruleType: preferredRuleType || (originalQuestion ? 'correction' : 'vocabulary'),
          phrase: originalQuestion || 'Custom Term',
          questionPattern: originalQuestion || userExplanation.trim(),
          schemaRuleText: `Query collection '${guessedCollection}': ${userExplanation.trim()}`,
          targetCollection: guessedCollection,
          mappedFiltersSummary: [`collection: ${guessedCollection}`, userExplanation.trim()],
          humanExplanation: `Ask Prospect+ will apply this rule against the '${guessedCollection}' collection whenever you ask similar questions.`,
          suggestedTestQuery: originalQuestion || `Show ${guessedCollection}`,
        },
      });
    }
  } catch (err: any) {
    console.error('Error in POST /api/ask/training/assist:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to translate training rule' },
      { status: 500 }
    );
  }
}
