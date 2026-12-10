import { NextRequest, NextResponse } from 'next/server';
import {
  discoverLinkedCrmRecords,
  syncLpoLeadToLinkedRecords,
} from '@/services/lpo-lead-sync-server';
import { resyncLpoToFirebase } from '@/services/lpo-plus-service';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const lpoLeadId = searchParams.get('lpoLeadId')?.trim();
    if (!lpoLeadId) {
      return NextResponse.json({ success: false, error: 'lpoLeadId is required' }, { status: 400 });
    }

    const discovery = await discoverLinkedCrmRecords(lpoLeadId);
    if (!discovery) {
      return NextResponse.json({ success: false, error: 'LPO Lead not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      lpoLeadId: discovery.lpoLeadId,
      parents: discovery.parents,
      children: discovery.children,
      hasAnyLinkedRecord: discovery.hasAnyLinkedRecord,
    });
  } catch (error: any) {
    console.error('[API /api/lpo-leads/sync-linked GET Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to discover linked records' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { lpoLeadId, updates, author, resyncLpoPlus } = body || {};

    if (!lpoLeadId || typeof lpoLeadId !== 'string') {
      return NextResponse.json({ success: false, error: 'lpoLeadId is required' }, { status: 400 });
    }
    if (!updates || typeof updates !== 'object') {
      return NextResponse.json({ success: false, error: 'updates object is required' }, { status: 400 });
    }

    const result = await syncLpoLeadToLinkedRecords(
      lpoLeadId.trim(),
      updates,
      author || 'System User'
    );

    if (resyncLpoPlus) {
      const targetId =
        result.lpoLead?.createdParentLeadId ||
        result.lpoLead?.linkedLeadId ||
        result.lpoLead?.netsuiteId ||
        lpoLeadId;
      await resyncLpoToFirebase({
        customerInternalId: String(targetId),
        lpoId: lpoLeadId,
        ampoRate: updates.ampoRate,
        pmpoRate: updates.pmpoRate,
        packageRate: updates.packageRate,
        additionalBagRate: updates.additionalBagRate,
      }).catch((err) => {
        console.warn('[sync-linked] Non-blocking LPO.Plus resync warning:', err);
      });
    }

    return NextResponse.json({
      success: true,
      updatedParentsCount: result.updatedParents.length,
      updatedChildrenCount: result.updatedChildren.length,
      updatedParents: result.updatedParents,
      updatedChildren: result.updatedChildren,
    });
  } catch (error: any) {
    console.error('[API /api/lpo-leads/sync-linked POST Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to sync LPO lead updates' },
      { status: 500 }
    );
  }
}
