
import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, Firestore, getFirestore } from "firebase/firestore";
import { getStorage, FirebaseStorage } from "firebase/storage";
import { getAnalytics, isSupported, Analytics } from "firebase/analytics";

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
    projectId: "mailplus-outbound-leads-crm",
    appId: "1:683616418101:web:a4cdcb614f438df146747c",
    storageBucket: "mailplus-outbound-leads-crm.firebasestorage.app",
    apiKey: "AIzaSyBjmbHw0qCZeyZLnTC3k7mpd4-wYscNXBc",
    authDomain: "mailplus-outbound-leads-crm.firebaseapp.com",
    messagingSenderId: "683616418101",
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || "G-ECGD82STP1",
};

import { getAuth, Auth } from "firebase/auth";

let app: FirebaseApp;
let firestore: Firestore;
let storage: FirebaseStorage;
let auth: Auth;

// Initialize Firebase
if (!getApps().length) {
    app = initializeApp(firebaseConfig);
} else {
    app = getApp();
}

auth = getAuth(app);

// In Next.js / Hot Module Replacement environments, modules can be re-evaluated,
// causing multiple Firestore instances to initialize and fail to obtain the IndexedDb lease.
// We cache the Firestore instance on globalThis to prevent this.
const globalWithFirebase = globalThis as typeof globalThis & {
    _firestoreInstance?: Firestore;
};

if (globalWithFirebase._firestoreInstance) {
    firestore = globalWithFirebase._firestoreInstance;
} else {
    if (typeof window !== 'undefined') {
        // Disable persistent local cache in development to avoid "Failed to obtain primary lease" errors on hot reload/multiple tabs.
        // Enable experimentalAutoDetectLongPolling so environments/browsers where WebChannel streaming fails (404 / Listen transport error) automatically fall back to HTTP long-polling.
        firestore = initializeFirestore(app, {
            ignoreUndefinedProperties: true,
            experimentalAutoDetectLongPolling: true,
        });
    } else {
        firestore = getFirestore(app);
    }
    globalWithFirebase._firestoreInstance = firestore;
}
storage = getStorage(app);

const globalWithAnalytics = globalThis as typeof globalThis & {
    _analyticsPromise?: Promise<Analytics | null>;
};

export function getFirebaseAnalytics(): Promise<Analytics | null> {
    if (typeof window === 'undefined') {
        return Promise.resolve(null);
    }
    if (!globalWithAnalytics._analyticsPromise) {
        globalWithAnalytics._analyticsPromise = isSupported()
            .then((supported) => (supported ? getAnalytics(app) : null))
            .catch(() => null);
    }
    return globalWithAnalytics._analyticsPromise;
}

export { app, firestore, storage, auth };
