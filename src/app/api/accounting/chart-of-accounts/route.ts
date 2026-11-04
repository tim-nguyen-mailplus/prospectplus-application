import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getMergedChartOfAccounts } from '@/lib/accounting-server';
import { GLAccountType, NormalBalanceSide } from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET() {
  try {
    const accounts = await getMergedChartOfAccounts(db);
    return NextResponse.json({ success: true, accounts });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Chart of Accounts' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const code = String(body.code || '').trim();
    const name = String(body.name || '').trim();
    const type: GLAccountType = body.type || 'Revenue';
    const normalBalance: NormalBalanceSide =
      body.normalBalance || (type === 'Asset' || type === 'Expense' ? 'Debit' : 'Credit');
    const category = String(body.category || type).trim();
    const description = String(body.description || '').trim();

    if (!code || !name) {
      return NextResponse.json(
        { success: false, error: 'Account Code and Account Name are required.' },
        { status: 400 }
      );
    }

    const accountDoc = {
      code,
      name,
      type,
      normalBalance,
      category,
      description,
      isActive: body.isActive !== false,
      updatedAt: new Date().toISOString(),
    };

    await db.collection('chart_of_accounts').doc(code).set(accountDoc, { merge: true });

    const accounts = await getMergedChartOfAccounts(db);
    return NextResponse.json({
      success: true,
      account: accountDoc,
      accounts,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save account code' },
      { status: 500 }
    );
  }
}

