import * as admin from 'firebase-admin';
import { adminApp } from '../src/lib/firebase-admin';
import { reprocessNetSuite1900 } from '../src/services/netsuite-services-proxy';
import {
  AM_SALES_REP_ID_MAP,
  formatCommDateForNetSuite1900,
  resolveNetSuiteServiceItem,
} from '../src/lib/netsuite-1900-helper';

const db = admin.firestore(adminApp);

const TARGET_COMPANIES = ['2067521', '2056206'];
const DUPLICATE_LEADS_ONLY = ['2042259', '2052453'];

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  console.log(`\n=== Fix LocalMile Pending Signed Companies (${isDryRun ? 'DRY RUN' : 'LIVE'}) ===\n`);

  // Load service catalog for resolving NetSuite 1900 service IDs
  const catalogSnap = await db.collection('services').get();
  const catalogServices = catalogSnap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));

  for (const id of TARGET_COMPANIES) {
    const compRef = db.collection('companies').doc(id);
    const leadRef = db.collection('leads').doc(id);
    const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

    if (!compSnap.exists) {
      console.warn(`[${id}] companies/${id} not found — skipping.`);
      continue;
    }

    const compData = compSnap.data() || {};
    const leadData = leadSnap.exists ? leadSnap.data() || {} : {};
    const nowIso = new Date().toISOString();

    const amName = String(
      compData.accountManagerAssigned ||
        compData.salesRepAssigned ||
        leadData.accountManagerAssigned ||
        leadData.salesRepAssigned ||
        ''
    ).trim();
    const amId = AM_SALES_REP_ID_MAP[amName] || '';
    const contactId = String(compData.bookingContactId || leadData.bookingContactId || '').trim();
    const salesRecordId = String(compData.salesRecordInternalId || leadData.salesRecordInternalId || '').trim();

    const rawServices = Array.isArray(compData.services) && compData.services.length > 0
      ? compData.services
      : Array.isArray(leadData.services)
        ? leadData.services
        : [];

    const resolvedServices = rawServices
      .filter((s: any) => String(s?.name || '').toLowerCase() !== 'localmile trial')
      .map((s: any) => resolveNetSuiteServiceItem(s, catalogServices))
      .filter((s: any) => s.id && s.name);

    const commDate = formatCommDateForNetSuite1900(
      rawServices[0]?.startDate || compData.signedUpAt || nowIso
    );

    const firestoreUpdates: Record<string, any> = {
      status: 'Signed',
      customerStatus: 'Signed',
      netsuiteLeadStatus: 'CUSTOMER - Signed',
      updatedAt: nowIso,
    };
    if (!compData.signedUpAt) {
      firestoreUpdates.signedUpAt = leadData.signedUpAt || nowIso;
    }

    const nsPayload = {
      operation: 'signCustomer' as const,
      customerId: id,
      contactId,
      salesRecordId,
      salesRepId: amId,
      accountManagerId: amId,
      accountManagerName: amName,
      commDate,
      createShipMateAccount: false,
      services: resolvedServices,
    };

    const script2514Url = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2514&deploy=1&compid=1048144&ns-at=AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg&salesRep=${encodeURIComponent(amName)}&outcome=${encodeURIComponent('Sign Up')}&leadId=${encodeURIComponent(id)}`;

    console.log(`[${id}] ${compData.companyName}`);
    console.log(`  Firestore updates:`, firestoreUpdates);
    console.log(`  NetSuite 1900 payload:`, JSON.stringify(nsPayload));
    console.log(`  NetSuite 2514 URL: ${script2514Url}`);

    if (!isDryRun) {
      await compRef.update(firestoreUpdates);
      await compRef.collection('activity').add({
        type: 'StatusChange',
        date: nowIso,
        notes: 'Status corrected from LocalMile Pending to Signed and resynced with NetSuite (Script 1900 + Sign Up).',
        author: 'System Remediation',
      });

      if (leadSnap.exists) {
        await leadRef.update(firestoreUpdates);
        await leadRef.collection('activity').add({
          type: 'StatusChange',
          date: nowIso,
          notes: 'Status corrected from LocalMile Pending to Signed and resynced with NetSuite (Script 1900 + Sign Up).',
          author: 'System Remediation',
        });
      }

      const ns1900Res = await reprocessNetSuite1900(nsPayload);
      console.log(`  NetSuite 1900 result:`, {
        success: ns1900Res.success,
        statusCode: ns1900Res.statusCode,
        message: ns1900Res.message,
      });

      const ns2514Res = await fetch(script2514Url, { method: 'GET' });
      const ns2514Text = await ns2514Res.text();
      console.log(`  NetSuite 2514 result: HTTP ${ns2514Res.status} - ${ns2514Text.slice(0, 200)}`);
    }
  }

  for (const id of DUPLICATE_LEADS_ONLY) {
    const leadRef = db.collection('leads').doc(id);
    const leadSnap = await leadRef.get();
    if (!leadSnap.exists) continue;
    const d = leadSnap.data() || {};
    console.log(`\n[Duplicate Lead ${id}] ${d.companyName} (current customerStatus: ${d.customerStatus})`);
    if (!isDryRun) {
      const nowIso = new Date().toISOString();
      await leadRef.update({
        customerStatus: 'Signed',
        netsuiteLeadStatus: 'Customer - Signed',
        updatedAt: nowIso,
      });
      await leadRef.collection('activity').add({
        type: 'StatusChange',
        date: nowIso,
        notes: 'Aligned duplicate lead customerStatus from LocalMile Pending to Signed to match companies record.',
        author: 'System Remediation',
      });
      console.log(`  Updated leads/${id} customerStatus -> Signed`);
    }
  }

  console.log('\nDone.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
