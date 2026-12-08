import { NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';

export const dynamic = 'force-dynamic';

export interface CsOutreachTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  campaignName: string;
  updatedAt?: string;
}

/**
 * Lists marketing email templates available for Customer Success outreach,
 * prioritizing Fuel Surcharge / Retention / Customer Success campaigns first.
 */
export async function GET() {
  try {
    const [campaignsSnap, templatesSnap] = await Promise.all([
      adminDb.collection('marketing_campaigns').get(),
      adminDb.collection('marketing_templates').get(),
    ]);

    const templateToCampaign = new Map<string, string>();
    for (const doc of campaignsSnap.docs) {
      const data = doc.data() || {};
      const campaignName = String(data.name || 'General').trim();
      if (typeof data.templateId === 'string' && data.templateId.trim()) {
        templateToCampaign.set(data.templateId.trim(), campaignName);
      }
      if (Array.isArray(data.emailTemplateIds)) {
        for (const tid of data.emailTemplateIds) {
          if (typeof tid === 'string' && tid.trim() && !templateToCampaign.has(tid.trim())) {
            templateToCampaign.set(tid.trim(), campaignName);
          }
        }
      }
    }

    const templates: CsOutreachTemplate[] = templatesSnap.docs
      .map((d) => {
        const data = d.data() || {};
        const body = String(data.body || data.html || data.htmlContent || '');
        const subject = String(data.subject || '');
        const name = String(data.name || 'Untitled Template');
        const campaignName =
          templateToCampaign.get(d.id) ||
          (typeof data.category === 'string' && data.category.trim() ? data.category.trim() : 'General Templates');

        return {
          id: d.id,
          name,
          subject,
          body,
          campaignName,
          updatedAt:
            typeof data.updatedAt === 'string'
              ? data.updatedAt
              : data.updatedAt?.toDate?.()?.toISOString?.() || undefined,
        };
      })
      .filter((t) => t.name && (t.body || t.subject))
      .sort((a, b) => {
        const priority = (c: string) => {
          const lower = c.toLowerCase();
          if (lower.includes('fuel surcharge')) return 0;
          if (lower.includes('customer success') || lower.includes('retention') || lower.includes('cancel')) return 1;
          return 2;
        };
        const pDiff = priority(a.campaignName) - priority(b.campaignName);
        if (pDiff !== 0) return pDiff;
        const campDiff = a.campaignName.localeCompare(b.campaignName);
        if (campDiff !== 0) return campDiff;
        return a.name.localeCompare(b.name);
      });

    return NextResponse.json({
      success: true,
      templates,
    });
  } catch (err: any) {
    console.error('[GET /api/cs-requests/templates] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load email templates' },
      { status: 500 }
    );
  }
}
