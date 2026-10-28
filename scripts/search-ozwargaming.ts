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
    console.log('Searching for OzWargaming / 71204328 / 1902317 across all collections...');
    
    // Check leads by various fields
    const leadsByName = await firestore.collection('leads').where('companyName', '==', 'OzWargaming').get();
    console.log(`Leads by companyName: ${leadsByName.docs.length}`);
    leadsByName.forEach(d => console.log('Lead doc:', d.id, d.data().customerStatus, d.data().status));

    const leadsByEntity = await firestore.collection('leads').where('customerEntityId', '==', '71204328').get();
    console.log(`Leads by customerEntityId: ${leadsByEntity.docs.length}`);
    leadsByEntity.forEach(d => console.log('Lead doc:', d.id, d.data().customerStatus, d.data().status));

    const leadsByEntity2 = await firestore.collection('leads').where('entityId', '==', '71204328').get();
    console.log(`Leads by entityId: ${leadsByEntity2.docs.length}`);
    leadsByEntity2.forEach(d => console.log('Lead doc:', d.id, d.data().customerStatus, d.data().status));

    // Check companies
    const compByName = await firestore.collection('companies').where('companyName', '==', 'OzWargaming').get();
    console.log(`Companies by companyName: ${compByName.docs.length}`);
    compByName.forEach(d => console.log('Company doc:', d.id, d.data().customerStatus, d.data().status));

    const compByEntity = await firestore.collection('companies').where('customerEntityId', '==', '71204328').get();
    console.log(`Companies by customerEntityId: ${compByEntity.docs.length}`);
    compByEntity.forEach(d => console.log('Company doc:', d.id, d.data().customerStatus, d.data().status));
}

check().then(() => process.exit(0)).catch(console.error);
