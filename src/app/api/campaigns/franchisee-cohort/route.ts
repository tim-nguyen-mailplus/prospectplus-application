import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * GET /api/campaigns/franchisee-cohort?campaignId=<id>
 * Analyzes `campaign_deliveries` for a prior campaign and returns matched franchisee
 * cohorts (`allSent`, `opened`, `unopened`, `clicked`) so campaign builders can bulk-select
 * or bulk-exclude franchisees based on prior campaign engagement.
 */
export async function GET(request: NextRequest) {
  try {
    const authResult = await requireUser(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { searchParams } = new URL(request.url);
    const campaignId = (searchParams.get('campaignId') || '').trim();

    if (!campaignId) {
      return NextResponse.json(
        { success: false, message: 'Missing campaignId parameter.' },
        { status: 400 }
      );
    }

    const [campaignDoc, deliveriesSnap, franchiseesSnap] = await Promise.all([
      db.collection('marketing_campaigns').doc(campaignId).get(),
      db.collection('campaign_deliveries').where('campaignId', '==', campaignId).get(),
      db.collection('franchisees').get(),
    ]);

    if (!campaignDoc.exists) {
      return NextResponse.json(
        { success: false, message: `Campaign not found: ${campaignId}` },
        { status: 404 }
      );
    }

    // Build lookup maps from franchisees collection (docId, internalId, franchiseeId, email -> canonical name)
    const idToName = new Map<string, string>();
    const emailToNames = new Map<string, string[]>();

    franchiseesSnap.docs.forEach((doc) => {
      const f = doc.data() || {};
      const name = String(f.name || '').trim();
      if (!name || /^\d+$/.test(name)) return;

      idToName.set(doc.id.toLowerCase(), name);
      if (f.internalId) idToName.set(String(f.internalId).trim().toLowerCase(), name);
      if (f.franchiseeId) idToName.set(String(f.franchiseeId).trim().toLowerCase(), name);

      const email = String(f.email || '').trim().toLowerCase();
      if (email) {
        const list = emailToNames.get(email) || [];
        if (!list.includes(name)) list.push(name);
        emailToNames.set(email, list);
      }
    });

    const allSentSet = new Set<string>();
    const openedSet = new Set<string>();
    const clickedSet = new Set<string>();

    deliveriesSnap.docs.forEach((dDoc) => {
      const d = dDoc.data() || {};
      const matchedNames: string[] = [];

      const leadId = String(d.leadId || '').trim().toLowerCase();
      if (leadId && idToName.has(leadId)) {
        matchedNames.push(idToName.get(leadId)!);
      }

      const rawFran = String(d.franchisee || '').trim();
      if (rawFran && rawFran !== 'N/A') {
        const byName = idToName.get(rawFran.toLowerCase()) || rawFran;
        if (!matchedNames.includes(byName)) matchedNames.push(byName);
      }

      if (matchedNames.length === 0) {
        const email = String(d.leadEmail || '').trim().toLowerCase();
        if (email && emailToNames.has(email)) {
          emailToNames.get(email)!.forEach((n) => {
            if (!matchedNames.includes(n)) matchedNames.push(n);
          });
        }
      }

      if (matchedNames.length === 0) return;

      const hasClicked =
        (Array.isArray(d.clickedAt) && d.clickedAt.length > 0) ||
        d.status === 'clicked';
      const hasOpened =
        hasClicked ||
        (Array.isArray(d.openedAt) && d.openedAt.length > 0) ||
        d.status === 'opened';

      matchedNames.forEach((name) => {
        allSentSet.add(name);
        if (hasOpened) openedSet.add(name);
        if (hasClicked) clickedSet.add(name);
      });
    });

    const unopenedSet = new Set<string>();
    allSentSet.forEach((name) => {
      if (!openedSet.has(name)) {
        unopenedSet.add(name);
      }
    });

    const sortAlpha = (arr: string[]) =>
      arr.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));

    const allSent = sortAlpha(Array.from(allSentSet));
    const opened = sortAlpha(Array.from(openedSet));
    const unopened = sortAlpha(Array.from(unopenedSet));
    const clicked = sortAlpha(Array.from(clickedSet));

    return NextResponse.json({
      success: true,
      campaignId,
      campaignName: String(campaignDoc.data()?.name || 'Campaign'),
      totalDeliveries: deliveriesSnap.size,
      cohorts: {
        allSent,
        opened,
        unopened,
        clicked,
      },
      counts: {
        allSent: allSent.length,
        opened: opened.length,
        unopened: unopened.length,
        clicked: clicked.length,
      },
    });
  } catch (error: any) {
    console.error('[API /campaigns/franchisee-cohort] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to compute campaign cohort.' },
      { status: 500 }
    );
  }
}
