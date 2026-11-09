import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { UserAiTrainingConfig, VocabularyTrainingRule, CorrectionTrainingRule } from '@/lib/ask/query-spec';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const GLOBAL_TRAINING_ROLES = new Set([
  'admin',
  'superadmin',
  'super user',
  'sales manager',
  'marketing manager',
  'operations',
  'operations manager',
  'outbound admin',
  'lead gen admin',
  'field sales admin',
  'finance manager',
]);

async function authenticateAndAuthorize(request: NextRequest): Promise<{
  uid: string;
  userProfile: any;
  canManageGlobal: boolean;
} | null> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.substring(7);
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const uid = decoded.uid;
    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) return null;
    const userProfile = { uid, ...userDoc.data() };
    const isSuperAdmin =
      SUPER_ADMIN_UIDS.includes(uid) || Boolean((userProfile as any).isSuperAdmin);

    if (!canAccessAskProspectPlus(userProfile as any, isSuperAdmin)) {
      return null;
    }

    const activeRole = String(
      (userProfile as any).activeRole || (userProfile as any).role || ''
    )
      .toLowerCase()
      .trim();
    const canManageGlobal = isSuperAdmin || GLOBAL_TRAINING_ROLES.has(activeRole);

    return { uid, userProfile, canManageGlobal };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateAndAuthorize(request);
    if (!auth) {
      return NextResponse.json({ error: 'Forbidden or Unauthorized' }, { status: 403 });
    }

    const { uid, canManageGlobal } = auth;
    const [personalSnap, globalSnap] = await Promise.all([
      db.collection('users').doc(uid).collection('ai_training').doc('preferences').get(),
      db.collection('settings').doc('ask_global_training').get(),
    ]);

    const globalData = globalSnap.exists ? globalSnap.data() || {} : {};
    const globalVocabulary: VocabularyTrainingRule[] = Array.isArray(globalData.customVocabulary)
      ? globalData.customVocabulary
      : [];
    const globalCorrections: CorrectionTrainingRule[] = Array.isArray(globalData.corrections)
      ? globalData.corrections
      : [];

    if (!personalSnap.exists) {
      const defaultConfig: UserAiTrainingConfig = {
        userId: uid,
        customInstructions: '',
        defaultChartType: 'bar',
        bookmarkedQueries: [
          {
            id: '1',
            label: 'AM Stage Breakdown',
            queryText: 'Show leads per account manager based on quote sent, in trial, and signed this month',
            icon: 'BarChart3'
          },
          { id: '2', label: 'My Hot Leads', queryText: 'Show my hot leads', icon: 'Flame' },
          { id: '3', label: 'Leads by Status', queryText: 'Count leads by customerStatus', icon: 'BarChart3' },
          { id: '4', label: 'Invoices Last Month', queryText: 'Show invoices from last month', icon: 'Receipt' },
          { id: '5', label: 'LPO+ Pipeline', queryText: 'Count lpo_leads by status', icon: 'Building2' },
          { id: '6', label: 'CS Service Changes', queryText: 'Show pending cs_requests', icon: 'ShieldAlert' },
        ],
        customVocabulary: [],
        corrections: [],
        globalVocabulary,
        globalCorrections,
        canManageGlobalTraining: canManageGlobal,
      };
      return NextResponse.json(defaultConfig);
    }

    return NextResponse.json({
      userId: uid,
      ...personalSnap.data(),
      globalVocabulary,
      globalCorrections,
      canManageGlobalTraining: canManageGlobal,
    });
  } catch (err: any) {
    console.error('Error in GET /api/ask/training:', err);
    return NextResponse.json({ error: err?.message || 'Failed to fetch AI training settings' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateAndAuthorize(request);
    if (!auth) {
      return NextResponse.json({ error: 'Forbidden or Unauthorized' }, { status: 403 });
    }

    const { uid, userProfile } = auth;
    const userDisplayName =
      userProfile.displayName || userProfile.name || userProfile.email || 'Prospect+ User';

    const body = await request.json();
    const {
      customInstructions,
      defaultChartType,
      bookmarkedQueries,
      customVocabulary,
      corrections,
      shareToGlobal,
      newRuleSubmission,
    } = body;

    const dataToSave: Partial<UserAiTrainingConfig> = {
      userId: uid,
      ...(customInstructions !== undefined && { customInstructions: String(customInstructions).trim() }),
      ...(defaultChartType !== undefined && { defaultChartType }),
      ...(Array.isArray(bookmarkedQueries) && { bookmarkedQueries }),
      ...(Array.isArray(customVocabulary) && { customVocabulary }),
      ...(Array.isArray(corrections) && { corrections }),
    };

    await db
      .collection('users')
      .doc(uid)
      .collection('ai_training')
      .doc('preferences')
      .set(dataToSave, { merge: true });

    // If the user taught a new rule from a "can't find" prompt or toggled Share with Team,
    // record it in the shared global knowledge base & audit log so Ask Prospect+ learns across the team.
    if (shareToGlobal || newRuleSubmission) {
      const now = new Date().toISOString();
      if (newRuleSubmission) {
        await db.collection('ask_training_submissions').add({
          ...newRuleSubmission,
          createdByUid: uid,
          createdByName: userDisplayName,
          createdByRole: userProfile.activeRole || userProfile.role || 'user',
          sharedGlobally: Boolean(shareToGlobal),
          createdAt: now,
        });
      }

      if (shareToGlobal) {
        const globalRef = db.collection('settings').doc('ask_global_training');
        const globalSnap = await globalRef.get();
        const existingGlobal = globalSnap.exists ? globalSnap.data() || {} : {};

        let updatedGlobalVocab: VocabularyTrainingRule[] = Array.isArray(existingGlobal.customVocabulary)
          ? [...existingGlobal.customVocabulary]
          : [];
        let updatedGlobalCorrections: CorrectionTrainingRule[] = Array.isArray(existingGlobal.corrections)
          ? [...existingGlobal.corrections]
          : [];

        if (newRuleSubmission?.type === 'vocabulary' && newRuleSubmission.phrase && newRuleSubmission.meaning) {
          const phraseLower = String(newRuleSubmission.phrase).toLowerCase().trim();
          updatedGlobalVocab = [
            {
              phrase: String(newRuleSubmission.phrase).trim(),
              meaning: String(newRuleSubmission.meaning).trim(),
              targetCollection: newRuleSubmission.targetCollection,
              scope: 'global' as const,
              createdByName: userDisplayName,
              createdAt: now,
            },
            ...updatedGlobalVocab.filter((v) => v.phrase.toLowerCase().trim() !== phraseLower),
          ].slice(0, 100);
        } else if (newRuleSubmission?.type === 'correction' && newRuleSubmission.question && newRuleSubmission.correction) {
          const qLower = String(newRuleSubmission.question).toLowerCase().trim();
          updatedGlobalCorrections = [
            {
              id: Math.random().toString(36).slice(2, 10),
              question: String(newRuleSubmission.question).trim(),
              correction: String(newRuleSubmission.correction).trim(),
              targetCollection: newRuleSubmission.targetCollection,
              scope: 'global' as const,
              createdByName: userDisplayName,
              createdAt: now,
            },
            ...updatedGlobalCorrections.filter((c) => c.question.toLowerCase().trim() !== qLower),
          ].slice(0, 100);
        }

        await globalRef.set(
          {
            customVocabulary: updatedGlobalVocab,
            corrections: updatedGlobalCorrections,
            updatedAt: now,
            updatedBy: userDisplayName,
          },
          { merge: true }
        );
      }
    }

    return NextResponse.json({ success: true, config: dataToSave });
  } catch (err: any) {
    console.error('Error in POST /api/ask/training:', err);
    return NextResponse.json({ error: err?.message || 'Failed to save AI training settings' }, { status: 500 });
  }
}
