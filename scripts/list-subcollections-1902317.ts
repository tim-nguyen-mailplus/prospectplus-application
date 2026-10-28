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
    const collections = await firestore.collection('companies').doc('1902317').listCollections();
    console.log('Subcollections of companies/1902317:');
    for (const col of collections) {
        const snap = await col.get();
        console.log(`- ${col.id} (${snap.size} docs)`);
    }
}

check().then(() => process.exit(0)).catch(console.error);
