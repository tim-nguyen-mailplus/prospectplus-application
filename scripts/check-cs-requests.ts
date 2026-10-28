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
    console.log('=== CS_REQUESTS FOR 1902317 ===');
    const csSnap = await firestore.collection('cs_requests').where('leadId', '==', '1902317').get();
    console.log(`Found ${csSnap.docs.length} in cs_requests:`);
    csSnap.forEach(d => {
        console.log(`ID: ${d.id}`, d.data());
    });
}

check().then(() => process.exit(0)).catch(console.error);
