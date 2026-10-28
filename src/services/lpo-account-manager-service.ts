import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

export async function assignKerryONeillToLpoBucket() {
  const db = getFirestore(adminApp);
  const TARGET_AM = "Kerry O'Neill";
  const TARGET_BUCKET = 'lpo_network';
  let updatedLeadsCount = 0;
  let updatedCompaniesCount = 0;

  // 0. Fetch lpo_leads collection to map linked parent and child IDs
  const lpoLeadsSnap = await db.collection('lpo_leads').get();
  const lpoLinkedIds = new Set<string>();
  const lpoParentIds = new Set<string>();

  lpoLeadsSnap.forEach(docSnap => {
    const data = docSnap.data();
    if (data.createdParentLeadId) {
      const pid = String(data.createdParentLeadId).trim();
      if (pid) {
        lpoLinkedIds.add(pid);
        lpoParentIds.add(pid);
      }
    }
    if (data.linkedLeadId) {
      const lid = String(data.linkedLeadId).trim();
      if (lid) {
        lpoLinkedIds.add(lid);
        lpoParentIds.add(lid);
      }
    }
    if (data.linkedCustomerId) {
      const cid = String(data.linkedCustomerId).trim();
      if (cid) {
        lpoLinkedIds.add(cid);
      }
    }
    if (Array.isArray(data.createdChildLeadIds)) {
      data.createdChildLeadIds.forEach((cid: any) => {
        const idStr = String(cid).trim();
        if (idStr) lpoLinkedIds.add(idStr);
      });
    }
  });

  const isLpoAccount = (data: any, id: string) => {
    const name = String(data.companyName || data.name || data.lpoName || '');
    if (/\b(LPO|Post Office)\b/i.test(name)) return true;
    if (data.isLpoLead || data.isLpo || data.lpoLeadId || data.linkedLpoLeadId || data.parentLpoId || data.lpoLeadName) return true;
    if (lpoLinkedIds.has(id)) return true;
    if (data.source === 'LPO Lead Conversion') return true;
    if (data.leadSource === 'LPO Expressions of Interest') return true;
    if (data.campaign === 'LPO Network Onboarding' || data.customerSource === 'LPO Network Onboarding') return true;
    if (data.bucket === 'lpo_network' || data.bucket === 'LPO Network') return true;
    if (data.parentLeadId && lpoParentIds.has(String(data.parentLeadId).trim())) return true;
    if (data.parentCompanyId && lpoParentIds.has(String(data.parentCompanyId).trim())) return true;
    return false;
  };

  // 1. Process 'leads' collection
  const leadDocMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  const allLeadsSnap = await db.collection('leads').get();
  allLeadsSnap.docs.forEach(doc => {
    if (isLpoAccount(doc.data(), doc.id)) {
      leadDocMap.set(doc.id, doc);
    }
  });

  const leadDocs = Array.from(leadDocMap.values());
  for (let i = 0; i < leadDocs.length; i += 400) {
    const batch = db.batch();
    const chunk = leadDocs.slice(i, i + 400);
    chunk.forEach(docSnap => {
      const data = docSnap.data();
      const needsAm = data.accountManagerAssigned !== TARGET_AM;
      const needsBucket = data.bucket !== TARGET_BUCKET;
      if (needsAm || needsBucket) {
        batch.update(docSnap.ref, {
          accountManagerAssigned: TARGET_AM,
          bucket: TARGET_BUCKET,
          updatedAt: new Date().toISOString()
        });
        updatedLeadsCount++;
      }
    });
    await batch.commit();
  }

  // 2. Process 'companies' collection
  const companyDocMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  const allCompaniesSnap = await db.collection('companies').get();
  allCompaniesSnap.docs.forEach(doc => {
    if (isLpoAccount(doc.data(), doc.id)) {
      companyDocMap.set(doc.id, doc);
    }
  });

  const companyDocs = Array.from(companyDocMap.values());
  for (let i = 0; i < companyDocs.length; i += 400) {
    const batch = db.batch();
    const chunk = companyDocs.slice(i, i + 400);
    chunk.forEach(docSnap => {
      const data = docSnap.data();
      const needsAm = data.accountManagerAssigned !== TARGET_AM;
      const needsBucket = data.bucket !== TARGET_BUCKET;
      if (needsAm || needsBucket) {
        batch.update(docSnap.ref, {
          accountManagerAssigned: TARGET_AM,
          bucket: TARGET_BUCKET,
          updatedAt: new Date().toISOString()
        });
        updatedCompaniesCount++;
      }
    });
    await batch.commit();
  }

  return {
    success: true,
    message: `Successfully assigned Kerry O'Neill as Account Manager and bucket as LPO Network to all LPO accounts.`,
    updatedLeadsCount,
    updatedCompaniesCount,
    totalMatchedLeads: leadDocs.length,
    totalMatchedCompanies: companyDocs.length
  };
}
