import { NextRequest, NextResponse } from 'next/server';
import {
  createEnquiryType,
  listEnquiryTypes,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const includeInactive =
      req.nextUrl.searchParams.get('includeInactive') === 'true';
    const types = await listEnquiryTypes(includeInactive);
    return NextResponse.json({ success: true, types });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/types] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load enquiry types' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body?.label?.trim()) {
      return NextResponse.json(
        { success: false, error: 'label is required' },
        { status: 400 }
      );
    }
    const type = await createEnquiryType({
      label: body.label,
      description: body.description,
      defaultTrack: body.defaultTrack,
      triggersSarahEscalation: body.triggersSarahEscalation,
      requiresFranchiseeChase: body.requiresFranchiseeChase,
    });
    return NextResponse.json({ success: true, type }, { status: 201 });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/types] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to create enquiry type' },
      { status: 400 }
    );
  }
}
