import { NextRequest, NextResponse } from 'next/server';
import { unlinkAndDeleteCrmRecords } from '@/services/lpo-lead-sync-server';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { lpoLeadId, mode = 'delete_and_unlink', author } = body || {};

    if (!lpoLeadId || typeof lpoLeadId !== 'string') {
      return NextResponse.json({ success: false, error: 'lpoLeadId is required' }, { status: 400 });
    }

    if (mode !== 'delete_and_unlink' && mode !== 'verify_unlinked') {
      return NextResponse.json({ success: false, error: 'Invalid mode' }, { status: 400 });
    }

    const result = await unlinkAndDeleteCrmRecords(
      lpoLeadId.trim(),
      mode,
      author || 'System User'
    );

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error,
          remainingRecords: (result as any).remainingRecords || [],
        },
        { status: result.status || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      deletedCount: result.deletedCount,
    });
  } catch (error: any) {
    console.error('[API /api/lpo-leads/unlink-and-reset POST Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to unlink and reset LPO lead' },
      { status: 500 }
    );
  }
}
