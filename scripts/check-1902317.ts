import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env.local') });

if (!getApps().length) {
    initializeApp({
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'mailplus-outbound-leads-crm'
    });
}

const firestore = getFirestore();

async function check() {
    console.log('=== CHECKING 1902317 ===');
    const compDoc = await firestore.collection('companies').doc('1902317').get();
    console.log('Company exists:', compDoc.exists);
    if (compDoc.exists) {
        const d = compDoc.data()!;
        console.log('Company data:', {
            companyName: d.companyName,
            status: d.status,
            customerStatus: d.customerStatus,
            cancellationdate: d.cancellationdate,
            cancellationDate: d.cancellationDate,
            cancellationRequested: d.cancellationRequested,
            cancellationReason: d.cancellationReason,
            cancellationTheme: d.cancellationTheme,
            cancellationCategory: d.cancellationCategory,
            cancellationWhyId: d.cancellationWhyId,
            cancellationThemeId: d.cancellationThemeId,
            cancellationReasonId: d.cancellationReasonId,
            updatedAt: d.updatedAt,
        });
    }

    const leadDoc = await firestore.collection('leads').doc('1902317').get();
    console.log('\nLead doc 1902317 exists:', leadDoc.exists);
    if (leadDoc.exists) {
        const d = leadDoc.data()!;
        console.log('Lead data:', {
            companyName: d.companyName,
            status: d.status,
            customerStatus: d.customerStatus,
            bucket: d.bucket,
            cancellationdate: d.cancellationdate,
            cancellationDate: d.cancellationDate,
            cancellationRequested: d.cancellationRequested,
            cancellationReason: d.cancellationReason,
            cancellationTheme: d.cancellationTheme,
        });
    }

    // Search leads by netsuiteId or prospectPlusId or companyName
    const leadsByNs = await firestore.collection('leads').where('netsuiteId', '==', '1902317').get();
    console.log(`\nLeads where netsuiteId == '1902317': ${leadsByNs.docs.length}`);
    leadsByNs.forEach(l => {
        console.log(`Lead ID: ${l.id}, Name: ${l.data().companyName}, status: ${l.data().status}, customerStatus: ${l.data().customerStatus}`);
    });

    // Check cancellations collection
    console.log('\n=== CANCELLATIONS COLLECTION ===');
    const cancelsByLead = await firestore.collection('cancellations').where('leadId', '==', '1902317').get();
    console.log(`cancellations where leadId == '1902317': ${cancelsByLead.docs.length}`);
    cancelsByLead.forEach(d => {
        console.log(`Cancellation ID: ${d.id}`, d.data());
    });

    const cancelsByNs = await firestore.collection('cancellations').where('netsuiteId', '==', '1902317').get();
    console.log(`cancellations where netsuiteId == '1902317': ${cancelsByNs.docs.length}`);
    cancelsByNs.forEach(d => {
        if (!cancelsByLead.docs.some(ld => ld.id === d.id)) {
            console.log(`Cancellation ID: ${d.id}`, d.data());
        }
    });

    // Check activity
    console.log('\n=== COMPANY 1902317 ACTIVITY ===');
    const compAct = await firestore.collection('companies').doc('1902317').collection('activity').limit(10).get();
    compAct.forEach(d => {
        console.log(`Act ${d.id}:`, d.data());
    });

    console.log('\n=== LEAD 1902317 ACTIVITY ===');
    if (leadDoc.exists) {
        const leadAct = await firestore.collection('leads').doc('1902317').collection('activity').limit(10).get();
        leadAct.forEach(d => {
            console.log(`Act ${d.id}:`, d.data());
        });
    }
}

check().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
});
