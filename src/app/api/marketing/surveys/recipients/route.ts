import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  extractPrimaryRecipientEmail,
  normalizeAccountStatusForSurvey,
  requireSurveyManager,
} from '@/lib/survey-server';
import { SurveyRecipientPreview } from '@/lib/survey-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * GET /api/marketing/surveys/recipients?audience=customers|leads|franchisees&franchisee=...&state=...&marketingList=...&leadStatus=...
 * Returns eligible recipients (deduplicated by email, excluding suppression list) plus filter metadata.
 */
export async function GET(request: NextRequest) {
  const auth = await requireSurveyManager(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(request.url);
    const audience = (searchParams.get('audience') || 'customers') as 'customers' | 'leads' | 'franchisees';
    const franchiseeFilter = (searchParams.get('franchisee') || '').trim();
    const stateFilter = (searchParams.get('state') || '').trim();
    const marketingListFilter = (searchParams.get('marketingList') || '').trim();
    const leadStatusFilter = (searchParams.get('leadStatus') || '').trim();
    const selectedFranchiseesParam = (searchParams.get('selectedFranchisees') || '').trim();
    const selectedFranchisees = selectedFranchiseesParam
      ? selectedFranchiseesParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    const [franSnap, suppressionSnap] = await Promise.all([
      db.collection('franchisees').get(),
      db.collection('marketing_suppression_list').get(),
    ]);

    const suppressedEmails = new Set(suppressionSnap.docs.map((d) => d.id.toLowerCase().trim()));
    const idToNameMap: Record<string, string> = {};
    const nameToIdsMap: Record<string, string[]> = {};
    const franchiseesList: Array<{ id: string; name: string; state?: string }> = [];

    franSnap.docs.forEach((doc) => {
      const f = doc.data() || {};
      const name = String(f.name || '').trim();
      if (!name || /^\d+$/.test(name)) return;
      const internalId = f.internalId ? String(f.internalId).trim() : '';
      const franchiseeId = f.franchiseeId ? String(f.franchiseeId).trim() : '';

      idToNameMap[doc.id] = name;
      if (internalId) idToNameMap[internalId] = name;
      if (franchiseeId) idToNameMap[franchiseeId] = name;

      const ids = nameToIdsMap[name] || [];
      if (!ids.includes(doc.id)) ids.push(doc.id);
      if (internalId && !ids.includes(internalId)) ids.push(internalId);
      if (franchiseeId && !ids.includes(franchiseeId)) ids.push(franchiseeId);
      nameToIdsMap[name] = ids;

      const primaryState = Array.isArray(f.territoryJson) && f.territoryJson[0]?.state
        ? String(f.territoryJson[0].state).toUpperCase()
        : undefined;
      franchiseesList.push({ id: doc.id, name, state: primaryState });
    });

    franchiseesList.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    );

    const recipients: SurveyRecipientPreview[] = [];
    const seenEmails = new Set<string>();
    const marketingListsSet = new Set<string>();

    if (audience === 'franchisees') {
      franSnap.docs.forEach((docSnap) => {
        const docData = docSnap.data() || {};
        const docName = String(docData.name || '').trim();
        if (!docName || /^\d+$/.test(docName)) return;

        if (selectedFranchisees.length > 0) {
          const selLower = selectedFranchisees.map((s) => s.toLowerCase());
          const internalId = docData.internalId ? String(docData.internalId).trim() : '';
          const isMatched =
            selLower.includes(docName.toLowerCase()) ||
            selectedFranchisees.includes(docSnap.id) ||
            (internalId && selectedFranchisees.includes(internalId));
          if (!isMatched) return;
        }

        if (stateFilter && stateFilter !== 'all') {
          const territories = Array.isArray(docData.territoryJson) ? docData.territoryJson : [];
          const hasState = territories.some(
            (t: any) => String(t?.state || '').toUpperCase() === stateFilter.toUpperCase()
          );
          if (!hasState) return;
        }

        const extracted = extractPrimaryRecipientEmail(docData, 'franchisees');
        if (!extracted) return;
        if (suppressedEmails.has(extracted.email) || seenEmails.has(extracted.email)) return;
        seenEmails.add(extracted.email);

        recipients.push({
          entityId: docSnap.id,
          recipientType: 'franchisee',
          name: extracted.name,
          email: extracted.email,
          companyName: extracted.companyName,
          franchiseeName: docName,
        });
      });
    } else {
      const [leadsSnap, companiesSnap] = await Promise.all([
        db.collection('leads').get(),
        audience === 'customers' ? db.collection('companies').get() : Promise.resolve({ docs: [] } as any),
      ]);

      const candidates: Array<{ docSnap: any; isCompanyDoc: boolean }> = [
        ...leadsSnap.docs.map((docSnap: any) => ({ docSnap, isCompanyDoc: false })),
        ...companiesSnap.docs.map((docSnap: any) => ({ docSnap, isCompanyDoc: true })),
      ];

      candidates.forEach(({ docSnap, isCompanyDoc }) => {
        const docData = docSnap.data() || {};
        if (Array.isArray(docData.marketingLists)) {
          docData.marketingLists.forEach((l: any) => {
            if (typeof l === 'string' && l.trim()) marketingListsSet.add(l.trim());
          });
        }

        const normStatus = normalizeAccountStatusForSurvey(docData, isCompanyDoc);
        if (audience === 'customers') {
          if (normStatus !== 'Signed') return;
        } else {
          // leads audience: exclude signed/lost customers unless explicitly filtered
          if (!leadStatusFilter || leadStatusFilter === 'all') {
            if (normStatus === 'Signed' || normStatus === 'Lost Customer') return;
          } else if (normStatus.toLowerCase() !== leadStatusFilter.toLowerCase()) {
            return;
          }
        }

        if (franchiseeFilter && franchiseeFilter !== 'all') {
          const leadFran = String(docData.franchisee || docData.franchiseeName || '').trim();
          const leadFranName = idToNameMap[leadFran] || leadFran;
          const filterFranIds = nameToIdsMap[franchiseeFilter] || [];
          const matches =
            leadFran.toLowerCase() === franchiseeFilter.toLowerCase() ||
            leadFranName.toLowerCase() === franchiseeFilter.toLowerCase() ||
            filterFranIds.includes(leadFran);
          if (!matches) return;
        }

        if (marketingListFilter && marketingListFilter !== 'all') {
          if (!Array.isArray(docData.marketingLists) || !docData.marketingLists.includes(marketingListFilter)) {
            return;
          }
        }

        const extracted = extractPrimaryRecipientEmail(docData, audience);
        if (!extracted) return;
        if (suppressedEmails.has(extracted.email) || seenEmails.has(extracted.email)) return;
        seenEmails.add(extracted.email);

        const rawFran = String(docData.franchisee || docData.franchiseeName || '').trim();
        const resolvedFran = idToNameMap[rawFran] || rawFran || undefined;

        recipients.push({
          entityId: docSnap.id,
          recipientType: audience === 'customers' ? 'customer' : 'lead',
          name: extracted.name,
          email: extracted.email,
          companyName: extracted.companyName,
          franchiseeName: resolvedFran,
          status: normStatus || undefined,
        });
      });
    }

    const marketingLists = Array.from(marketingListsSet).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );

    return NextResponse.json({
      success: true,
      totalCount: recipients.length,
      sample: recipients.slice(0, 25),
      franchisees: franchiseesList,
      marketingLists,
    });
  } catch (error: any) {
    console.error('[GET /api/marketing/surveys/recipients] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to load recipients.' },
      { status: 500 }
    );
  }
}
