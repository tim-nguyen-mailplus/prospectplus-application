import { NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';

export const dynamic = 'force-dynamic';

const TARGET_CAMPAIGN_NAME = 'fuel surcharge templates';

export interface FuelSurchargeCampaignTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  updatedAt?: string;
}

export async function GET() {
  try {
    const campaignsSnap = await adminDb.collection('marketing_campaigns').get();
    const matchingCampaign = campaignsSnap.docs.find((doc) => {
      const name = String(doc.data()?.name || '').trim().toLowerCase();
      return name === TARGET_CAMPAIGN_NAME;
    });

    if (!matchingCampaign) {
      return NextResponse.json({
        success: true,
        campaignId: null,
        campaignName: 'Fuel Surcharge Templates',
        templates: [],
      });
    }

    const campData = matchingCampaign.data() || {};
    const idSet = new Set<string>();
    if (typeof campData.templateId === 'string' && campData.templateId.trim()) {
      idSet.add(campData.templateId.trim());
    }
    if (Array.isArray(campData.emailTemplateIds)) {
      for (const tid of campData.emailTemplateIds) {
        if (typeof tid === 'string' && tid.trim()) {
          idSet.add(tid.trim());
        }
      }
    }

    const templateIds = Array.from(idSet);
    if (templateIds.length === 0) {
      return NextResponse.json({
        success: true,
        campaignId: matchingCampaign.id,
        campaignName: campData.name || 'Fuel Surcharge Templates',
        templates: [],
      });
    }

    const refs = templateIds.map((id) =>
      adminDb.collection('marketing_templates').doc(id)
    );
    const docs = await adminDb.getAll(...refs);

    const templates: FuelSurchargeCampaignTemplate[] = docs
      .filter((d) => d.exists)
      .map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          name: String(data.name || 'Untitled Template'),
          subject: String(data.subject || ''),
          body: String(data.body || data.html || data.htmlContent || ''),
          updatedAt:
            typeof data.updatedAt === 'string'
              ? data.updatedAt
              : data.updatedAt?.toDate?.()?.toISOString?.() || undefined,
        };
      });

    return NextResponse.json({
      success: true,
      campaignId: matchingCampaign.id,
      campaignName: campData.name || 'Fuel Surcharge Templates',
      templates,
    });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/templates] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load Fuel Surcharge Templates',
      },
      { status: 500 }
    );
  }
}
