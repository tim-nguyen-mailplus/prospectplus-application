import { NextRequest, NextResponse } from 'next/server';
import {
  searchPriorAccounts,
  transferLocalMileAccount,
} from '@/services/localmile-transfer-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('query') || searchParams.get('q') || searchParams.get('term') || '';
    const targetId = searchParams.get('targetId') || searchParams.get('excludeId') || '';

    if (!query || query.trim().length < 2) {
      return NextResponse.json({ success: true, candidates: [] });
    }

    const candidates = await searchPriorAccounts(query, targetId);
    return NextResponse.json({ success: true, candidates });
  } catch (error: any) {
    console.error('[API /localmile/transfer-account GET Error]:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to search prior accounts.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      targetId,
      sourceId,
      staffName,
      carryOverTrialBalance,
      grantTrials,
      transferAddressBook,
    } = body || {};

    if (!targetId || !sourceId) {
      return NextResponse.json(
        { success: false, message: 'Both targetId and sourceId are required.' },
        { status: 400 }
      );
    }

    const result = await transferLocalMileAccount({
      targetId,
      sourceId,
      staffName: staffName || 'Staff (ProspectPlus)',
      carryOverTrialBalance: carryOverTrialBalance !== undefined ? Boolean(carryOverTrialBalance) : true,
      grantTrials: typeof grantTrials === 'number' ? grantTrials : 0,
      transferAddressBook: transferAddressBook !== undefined ? Boolean(transferAddressBook) : true,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[API /localmile/transfer-account POST Error]:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to transfer LocalMile account.' },
      { status: 500 }
    );
  }
}
