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
    const actSnap = await firestore.collection('companies').doc('1902317').collection('activity').get();
    const acts = actSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
    acts.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
    console.log(`Total activities for company 1902317: ${acts.length}`);
    acts.forEach(a => {
        console.log(`[${a.date}] (${a.type}) by ${a.author || a.email || 'N/A'}: ${a.notes?.replace(/\n/g, ' ')}`);
    });
}

check().then(() => process.exit(0)).catch(console.error);
