
"use client"

import {
    useState,
    useEffect,
    createContext,
    useContext,
    ReactNode,
    useCallback,
    useMemo,
    useRef,
} from 'react';
import {
    getAuth,
    onAuthStateChanged,
    User,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut as firebaseSignOut,
    updateProfile,
    Auth,
    sendPasswordResetEmail,
} from 'firebase/auth';
import { app, firestore } from '@/lib/firebase';
import { useRouter, usePathname } from 'next/navigation';
import { doc, setDoc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import type { UserProfile, SavedRoute, UserRole } from '@/lib/types';
import { getUserRoutes } from '@/services/firebase';
import { SUPER_ADMIN_UIDS, isFranchiseeImpersonationAllowedUid } from '@/lib/constants';

const getSydneyDateString = () => {
    const options = { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' } as const;
    const formatter = new Intl.DateTimeFormat('en-CA', options); // YYYY-MM-DD
    return formatter.format(new Date());
};

const TWO_FACTOR_EXPIRY_MS = 24 * 60 * 60 * 1000; // 1 day (24 hours)

export const check2FAVerified = (uid: string): boolean => {
    if (typeof window === 'undefined' || !uid) return false;
    try {
        const stored = localStorage.getItem(`2fa_verified_${uid}`);
        if (!stored) return false;

        // Handle migration from legacy string 'true' or raw timestamp
        const parsedTime = Number(stored);
        if (isNaN(parsedTime)) {
            // Legacy value was string 'true', migrate to current timestamp
            localStorage.setItem(`2fa_verified_${uid}`, Date.now().toString());
            return true;
        }

        const isValid = Date.now() - parsedTime < TWO_FACTOR_EXPIRY_MS;
        if (!isValid) {
            localStorage.removeItem(`2fa_verified_${uid}`);
            sessionStorage.removeItem(`2fa_verified_${uid}`);
            return false;
        }
        return true;
    } catch {
        return false;
    }
};

export const set2FAVerifiedStorage = (uid: string) => {
    if (typeof window === 'undefined' || !uid) return;
    try {
        const timestamp = Date.now().toString();
        localStorage.setItem(`2fa_verified_${uid}`, timestamp);
        sessionStorage.setItem(`2fa_verified_${uid}`, timestamp);
    } catch (e) {
        console.warn('Failed to save 2FA verification to localStorage:', e);
    }
};

export const clear2FAVerifiedStorage = (uid: string) => {
    if (typeof window === 'undefined' || !uid) return;
    try {
        localStorage.removeItem(`2fa_verified_${uid}`);
        sessionStorage.removeItem(`2fa_verified_${uid}`);
    } catch { }
};

const getSessionId = () => {
    if (typeof window === 'undefined') return 'server';
    let sessionId = sessionStorage.getItem('login_session_id');
    if (!sessionId) {
        sessionId = Math.random().toString(36).substring(2, 15);
        sessionStorage.setItem('login_session_id', sessionId);
    }
    return sessionId;
};

const trackDailyLogin = async (uid: string, email: string, displayName: string, userRole?: string) => {
    try {
        const dateStr = getSydneyDateString();
        const sessionId = getSessionId();
        const docId = `${uid}_${dateStr}_${sessionId}`;
        const loginDocRef = doc(firestore, "logins", docId);

        const existingLoginDoc = await getDoc(loginDocRef);
        const userDocRef = doc(firestore, "users", uid);
        const userDoc = await getDoc(userDocRef);

        const userData = userDoc.exists() ? userDoc.data() : {};
        const isFirstLoginToday = userData.lastLoginDateStr !== dateStr;
        const roleToSave = userRole || userData.activeRole || userData.defaultRole || userData.role || (userData.assignedRoles && userData.assignedRoles[0]) || 'User';

        if (!existingLoginDoc.exists()) {
            // New session creation - set initial timestamp & lastActiveTimestamp
            await setDoc(loginDocRef, {
                userId: uid,
                userEmail: email,
                userDisplayName: displayName,
                userRole: roleToSave,
                dateStr,
                sessionId,
                timestamp: serverTimestamp(),
                lastActiveTimestamp: serverTimestamp(),
                isFirstLoginOfDay: isFirstLoginToday,
                clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
                userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
            }, { merge: true });
        } else {
            // Session already exists for this tab - ONLY update lastActiveTimestamp, DO NOT overwrite initial timestamp
            await setDoc(loginDocRef, {
                userRole: roleToSave,
                lastActiveTimestamp: serverTimestamp(),
                clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
                userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
            }, { merge: true });
        }

        // Update lastLogin & lastLoginDateStr on the user profile doc
        const profileUpdate: Record<string, any> = {
            lastLogin: serverTimestamp(),
            lastLoginDateStr: dateStr,
        };
        if (isFirstLoginToday) {
            profileUpdate.firstLoginToday = serverTimestamp();
        }
        await setDoc(userDocRef, profileUpdate, { merge: true });
    } catch (error) {
        console.error("Failed to track daily login:", error);
    }
};



const resolveActiveRole = (
    profile: Partial<UserProfile>,
    savedRole?: UserRole | null
): UserRole | undefined => {
    const assigned = Array.isArray(profile.assignedRoles) && profile.assignedRoles.length > 0
        ? profile.assignedRoles
        : null;

    if (assigned) {
        if (savedRole && assigned.includes(savedRole)) return savedRole;
        if (profile.defaultRole && assigned.includes(profile.defaultRole)) return profile.defaultRole;
        return assigned[0];
    }

    if (savedRole && profile.role === savedRole) return savedRole;
    return profile.defaultRole || profile.role;
};

const isProfileAdminOrSuperAdmin = (profile?: UserProfile | null): boolean => {
    if (!profile) return false;
    if (profile.uid && SUPER_ADMIN_UIDS.includes(profile.uid)) return true;
    const check = (r?: string) => {
        const norm = String(r || '').trim().toLowerCase();
        return norm === 'admin' || norm === 'superadmin' || norm === 'super user';
    };
    if (check(profile.role) || check(profile.activeRole) || check(profile.defaultRole)) return true;
    if (Array.isArray(profile.assignedRoles) && profile.assignedRoles.some(check)) return true;
    return false;
};

const canProfileRestoreImpersonation = (profile?: UserProfile | null): boolean =>
    isProfileAdminOrSuperAdmin(profile) || isFranchiseeImpersonationAllowedUid(profile?.uid);

interface AuthContextType {
    user: User | null;
    userProfile: UserProfile | null;
    realAdminProfile: UserProfile | null;
    isImpersonating: boolean;
    isStartingImpersonation: boolean;
    isRealAdmin: boolean;
    impersonateFranchisee: (targetUid: string) => Promise<void>;
    impersonateUser: (targetUid: string) => Promise<void>;
    stopImpersonating: () => Promise<void>;
    savedRoutes: SavedRoute[];
    setSavedRoutes: React.Dispatch<React.SetStateAction<SavedRoute[]>>;
    loading: boolean;
    isSigningIn: boolean;
    isSigningOut: boolean;
    isSwitchingFranchisee: boolean;
    signIn: (email: string, pass: string) => Promise<any>;
    signOut: () => Promise<void>;
    sendPasswordReset: (email: string) => Promise<void>;
    sendEmailVerificationLink: (email: string, uid?: string) => Promise<{ success: boolean; message?: string }>;
    signUpAndCreateProfile: (userData: any) => Promise<string | void>;
    refreshToken: () => Promise<string | null>;
    switchRole: (newRole: UserRole) => void;
    switchFranchisee: (franchiseeId: string) => Promise<void>;
    completeOnboardingState: (routeKey: string) => Promise<void>;
    updateUserProfile: (updates: Partial<UserProfile>) => Promise<void>;
    isSuperAdmin: boolean;
    is2FAVerified: boolean;
    verify2FACode: (uid: string, code: string, secret?: string, method?: 'sms' | 'totp' | 'email') => Promise<{ success: boolean }>;
    confirm2FAMobileAndSend: (uid: string, mobileNumber: string) => Promise<{ success: boolean; maskedMobile?: string; message?: string }>;
    resend2FACode: (uid: string, method?: 'sms' | 'email') => Promise<{ success: boolean; maskedMobile?: string; maskedEmail?: string; method?: string; secret?: string; qrDataUrl?: string; message?: string }>;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    userProfile: null,
    realAdminProfile: null,
    isImpersonating: false,
    isStartingImpersonation: false,
    isRealAdmin: false,
    impersonateFranchisee: async () => { },
    impersonateUser: async () => { },
    stopImpersonating: async () => { },
    savedRoutes: [],
    setSavedRoutes: () => { },
    loading: true,
    isSigningIn: false,
    isSigningOut: false,
    isSwitchingFranchisee: false,
    signIn: async () => { },
    signOut: async () => { },
    sendPasswordReset: async () => { },
    sendEmailVerificationLink: async () => ({ success: false }),
    signUpAndCreateProfile: async () => { },
    refreshToken: async () => null,
    switchRole: () => { },
    switchFranchisee: async () => { },
    completeOnboardingState: async () => { },
    updateUserProfile: async () => { },
    isSuperAdmin: false,
    is2FAVerified: false,
    verify2FACode: async () => ({ success: false }),
    confirm2FAMobileAndSend: async () => ({ success: false }),
    resend2FACode: async () => ({ success: false }),
});

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<User | null>(null);
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [impersonatedProfile, setImpersonatedProfile] = useState<UserProfile | null>(null);
    const [isStartingImpersonation, setIsStartingImpersonation] = useState(false);
    const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([]);
    const [loading, setLoading] = useState(true);
    const [isSigningIn, setIsSigningIn] = useState(false);
    const [isSigningOut, setIsSigningOut] = useState(false);
    const [isSwitchingFranchisee, setIsSwitchingFranchisee] = useState(false);
    const [is2FAVerified, setIs2FAVerified] = useState(false);
    const [auth, setAuth] = useState<Auth | null>(null);
    const isSigningInRef = useRef(false);
    const router = useRouter();
    const pathname = usePathname();

    useEffect(() => {
        if (app) {
            const authInstance = getAuth(app);
            setAuth(authInstance);

            const unsubscribe = onAuthStateChanged(authInstance, async (user) => {
                // If an explicit signIn() call is actively in progress, let signIn() orchestrate
                // profile loading and 2FA challenge initialization without racing or duplicating requests.
                if (isSigningInRef.current) {
                    setUser(user);
                    setLoading(false);
                    return;
                }

                if (user) {
                    const userDocRef = doc(firestore, "users", user.uid);
                    const userDoc = await getDoc(userDocRef);
                    if (userDoc.exists()) {
                        const profileData = userDoc.data() as Omit<UserProfile, 'uid' | 'displayName'>;

                        if (profileData.disabled) {
                            await firebaseSignOut(authInstance);
                            setUser(null);
                            setUserProfile(null);
                            setIs2FAVerified(false);
                            setSavedRoutes([]);
                            setLoading(false);
                            return;
                        }

                        // Check 2FA requirement via server (checks franchisee2FAEnabled setting and user requires2FA)
                        let serverRequires2FA = Boolean(profileData.requires2FA);
                        try {
                            const idToken = await user.getIdToken();
                            const res = await fetch('/api/auth/2fa/send', {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${idToken}`,
                                },
                                body: JSON.stringify({ action: 'check_status' }),
                            });
                            if (res.ok) {
                                const data = await res.json();
                                if (typeof data.requires2FA === 'boolean') {
                                    serverRequires2FA = data.requires2FA;
                                }
                            }
                        } catch (e) {
                            console.warn('[useAuth] Error verifying 2FA status:', e);
                        }

                        if (!serverRequires2FA) {
                            set2FAVerifiedStorage(user.uid);
                            setIs2FAVerified(true);
                        } else {
                            const isSession2FAVerified = check2FAVerified(user.uid);
                            const isRevoked = profileData.twoFactorVerifiedAt === null;
                            if (isRevoked) {
                                clear2FAVerifiedStorage(user.uid);
                            }
                            if (!isSession2FAVerified || isRevoked) {
                                setIs2FAVerified(false);
                            } else {
                                setIs2FAVerified(true);
                            }
                        }

                        const displayName = `${profileData.firstName || ''} ${profileData.lastName || ''}`.trim();
                        const fullProfile: UserProfile = {
                            uid: user.uid,
                            displayName: displayName || user.email || '',
                            ...profileData,
                            requires2FA: serverRequires2FA,
                        };
                        const savedRole = typeof window !== 'undefined' ? localStorage.getItem(`activeRole_${user.uid}`) as UserRole : null;
                        fullProfile.activeRole = resolveActiveRole(fullProfile, savedRole);

                        if (fullProfile.linkedFranchisees && fullProfile.linkedFranchisees.length > 0) {
                            const savedFranId = typeof window !== 'undefined' ? localStorage.getItem(`activeFranchiseeId_${user.uid}`) : null;
                            const activeFran =
                                (savedFranId ? fullProfile.linkedFranchisees.find(f => f.franchiseeId === savedFranId) : undefined) ||
                                (fullProfile.activeFranchiseeId ? fullProfile.linkedFranchisees.find(f => f.franchiseeId === fullProfile.activeFranchiseeId) : undefined) ||
                                fullProfile.linkedFranchisees.find(f => f.isDefault) ||
                                fullProfile.linkedFranchisees[0];
                            if (activeFran) {
                                fullProfile.activeFranchiseeId = activeFran.franchiseeId;
                                fullProfile.franchiseeId = activeFran.franchiseeId;
                                fullProfile.franchiseeInternalId = activeFran.franchiseeId;
                                fullProfile.franchisee = activeFran.franchiseeName;
                                fullProfile.franchiseeRole = activeFran.relationship;

                                if (!profileData.franchisee && activeFran.franchiseeName) {
                                    updateDoc(doc(firestore, "users", user.uid), { franchisee: activeFran.franchiseeName }).catch(err => console.warn("Auto-persisting franchisee to user doc failed:", err));
                                }
                            }
                        }

                        setUser(user);
                        setUserProfile(fullProfile);

                        // Restore active franchisee impersonation session if the real user is authorized
                        if (typeof window !== 'undefined' && canProfileRestoreImpersonation(fullProfile)) {
                            try {
                                const storedImpersonation =
                                    localStorage.getItem(`impersonated_franchisee_${user.uid}`) ||
                                    sessionStorage.getItem(`impersonated_franchisee_${user.uid}`);
                                if (storedImpersonation) {
                                    const parsedImp = JSON.parse(storedImpersonation) as UserProfile;
                                    if (parsedImp && parsedImp.uid) {
                                        localStorage.setItem(`impersonated_franchisee_${user.uid}`, storedImpersonation);
                                        sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, storedImpersonation);
                                        setImpersonatedProfile(parsedImp);
                                    }
                                } else {
                                    setImpersonatedProfile(null);
                                }
                            } catch (e) {
                                console.warn('[useAuth] Failed to restore impersonated franchisee session:', e);
                                setImpersonatedProfile(null);
                            }
                        } else {
                            setImpersonatedProfile(null);
                        }

                        // Track daily login only when tab is actively visible (prevents background tab refreshes overnight)
                        const runTracking = () => trackDailyLogin(user.uid, user.email || '', displayName || user.email || '', fullProfile.activeRole || fullProfile.defaultRole || fullProfile.role);
                        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                            const handleVisibilityChange = () => {
                                if (document.visibilityState === 'visible') {
                                    runTracking();
                                    document.removeEventListener('visibilitychange', handleVisibilityChange);
                                }
                            };
                            document.addEventListener('visibilitychange', handleVisibilityChange);
                        } else {
                            runTracking();
                        }

                        // Fetch saved routes
                        const routes = await getUserRoutes(user.uid);
                        setSavedRoutes(routes);


                        if (user.displayName !== displayName) {
                            await updateProfile(user, { displayName });
                        }
                    } else {
                        set2FAVerifiedStorage(user.uid);
                        setIs2FAVerified(true);
                        setUser(user);
                        setUserProfile(null);
                        setSavedRoutes([]);
                    }
                } else {
                    setUser(null);
                    setUserProfile(null);
                    setIs2FAVerified(false);
                    setSavedRoutes([]);
                }
                setLoading(false);
            });

            return () => unsubscribe();
        } else {
            setLoading(false);
            console.error("Firebase app not initialized. Auth functionality will not work.");
        }
    }, [router]);

    // Sync 2FA verification status and franchisee impersonation state across tabs in real-time
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const handleStorageChange = (e: StorageEvent) => {
            if (e.key && e.key.startsWith('2fa_verified_') && user) {
                setIs2FAVerified(check2FAVerified(user.uid));
            }
            if (user && e.key === `impersonated_franchisee_${user.uid}`) {
                if (e.newValue && canProfileRestoreImpersonation(userProfile)) {
                    try {
                        const parsedImp = JSON.parse(e.newValue) as UserProfile;
                        if (parsedImp && parsedImp.uid) {
                            sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, e.newValue);
                            setImpersonatedProfile(parsedImp);
                        }
                    } catch {
                        // Ignore malformed JSON
                    }
                } else {
                    sessionStorage.removeItem(`impersonated_franchisee_${user.uid}`);
                    setImpersonatedProfile(null);
                }
            }
        };
        window.addEventListener('storage', handleStorageChange);
        return () => window.removeEventListener('storage', handleStorageChange);
    }, [user, userProfile]);

    useEffect(() => {
        const isSessionVerified = typeof window !== 'undefined' && user ? check2FAVerified(user.uid) : true;
        const needsEmailVerification = user && !user.emailVerified;
        const needs2FA = user && userProfile?.requires2FA && !isSessionVerified && !is2FAVerified;

        if (
            !loading &&
            (!user || needsEmailVerification || needs2FA) &&
            pathname !== '/signup' &&
            pathname !== '/signin' &&
            !pathname.startsWith('/verify-email') &&
            !pathname.startsWith('/reset-password') &&
            !pathname.startsWith('/__/auth/action') &&
            !pathname.startsWith('/auth/action') &&
            !pathname.startsWith('/customer-request') &&
            !pathname.startsWith('/scf') &&
            !pathname.startsWith('/sof') &&
            !pathname.startsWith('/lpo-opportunity') &&
            !pathname.startsWith('/hotel-leads') &&
            !pathname.startsWith('/book') &&
            !pathname.startsWith('/localmile-registration') &&
            !pathname.startsWith('/deed-of-variation') &&
            !pathname.startsWith('/confidentiality-deed') &&
            !pathname.startsWith('/fact-sheet') &&
            !pathname.startsWith('/key-fact-sheet') &&
            !pathname.startsWith('/eoi') &&
            !pathname.startsWith('/franchisee-im') &&
            !pathname.startsWith('/franchisee/update-details') &&
            !pathname.startsWith('/franchisee/leave-register') &&
            !pathname.startsWith('/privacy-policy') &&
            !pathname.startsWith('/terms') &&
            !pathname.startsWith('/accept-terms') &&
            !pathname.startsWith('/surcharge-offer') &&
            !pathname.startsWith('/survey')
        ) {
            router.push('/signin');
        }
    }, [user, userProfile, loading, router, pathname, is2FAVerified]);


    const sendEmailVerificationLink = useCallback(async (email: string, uid?: string) => {
        const res = await fetch('/api/auth/email/send-verification', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, uid }),
        });
        const data = await res.json();
        if (!data.success) {
            throw new Error(data.message || 'Failed to send verification email.');
        }
        return data;
    }, []);

    const signIn = useCallback(async (email: string, pass: string) => {
        if (!auth) return Promise.reject(new Error("Firebase Auth not initialized"));
        isSigningInRef.current = true;
        setIsSigningIn(true);
        setIs2FAVerified(false);
        try {
            const userCredential = await signInWithEmailAndPassword(auth, email, pass);
            const loggedInUser = userCredential.user;
            if (loggedInUser) {
                setUser(loggedInUser);
                // Check if email is verified
                if (!loggedInUser.emailVerified) {
                    // Auto-dispatch verification email in background
                    fetch('/api/auth/email/send-verification', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ uid: loggedInUser.uid, email: loggedInUser.email }),
                    }).catch(err => console.warn('[Auto-dispatch verification email error]:', err));

                    return {
                        requiresEmailVerification: true,
                        uid: loggedInUser.uid,
                        email: loggedInUser.email,
                        userCredential,
                    };
                }

                const userDocRef = doc(firestore, "users", loggedInUser.uid);
                const userDoc = await getDoc(userDocRef);
                if (userDoc.exists()) {
                    const profileData = userDoc.data() as Omit<UserProfile, 'uid' | 'displayName'>;

                    if (profileData.disabled) {
                        await firebaseSignOut(auth);
                        setUser(null);
                        setUserProfile(null);
                        setIs2FAVerified(false);
                        throw { code: 'auth/user-disabled-custom', message: 'Your account has been disabled. Please contact an administrator.' };
                    }

                    const isSessionVerified = check2FAVerified(loggedInUser.uid);
                    const isRevoked = profileData.twoFactorVerifiedAt === null;
                    if (isRevoked) {
                        clear2FAVerifiedStorage(loggedInUser.uid);
                    }
                    const needsChallenge = !isSessionVerified || isRevoked;

                    // Check 2FA requirement via server (checks franchisee2FAEnabled setting and user requires2FA)
                    const idToken = await loggedInUser.getIdToken();
                    const sendRes = await fetch('/api/auth/2fa/send', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${idToken}`,
                        },
                        body: JSON.stringify({
                            action: needsChallenge ? 'init_challenge' : 'check_status',
                        }),
                    });
                    const sendData = await sendRes.json();

                    if (sendData && !sendData.success && needsChallenge) {
                        throw {
                            code: sendData.code || 'auth/2fa-error',
                            message: sendData.message || 'Failed to initialize two-factor authentication.',
                        };
                    }

                    const displayName = `${profileData.firstName || ''} ${profileData.lastName || ''}`.trim();
                    const fullProfile: UserProfile = {
                        uid: loggedInUser.uid,
                        displayName: displayName || loggedInUser.email || '',
                        ...profileData,
                        requires2FA: Boolean(sendData?.requires2FA),
                    };
                    fullProfile.activeRole = resolveActiveRole(fullProfile);
                    if (fullProfile.linkedFranchisees && fullProfile.linkedFranchisees.length > 0) {
                        const savedFranId = typeof window !== 'undefined' ? localStorage.getItem(`activeFranchiseeId_${loggedInUser.uid}`) : null;
                        const activeFran =
                            (savedFranId ? fullProfile.linkedFranchisees.find(f => f.franchiseeId === savedFranId) : undefined) ||
                            (fullProfile.activeFranchiseeId ? fullProfile.linkedFranchisees.find(f => f.franchiseeId === fullProfile.activeFranchiseeId) : undefined) ||
                            fullProfile.linkedFranchisees.find(f => f.isDefault) ||
                            fullProfile.linkedFranchisees[0];
                        if (activeFran) {
                            fullProfile.activeFranchiseeId = activeFran.franchiseeId;
                            fullProfile.franchiseeId = activeFran.franchiseeId;
                            fullProfile.franchiseeInternalId = activeFran.franchiseeId;
                            fullProfile.franchisee = activeFran.franchiseeName;
                            fullProfile.franchiseeRole = activeFran.relationship;
                        }
                    }
                    setUserProfile(fullProfile);

                    if (sendData && sendData.requires2FA) {
                        if (needsChallenge) {
                            setIs2FAVerified(false);
                            return {
                                requires2FA: true,
                                uid: loggedInUser.uid,
                                isFranchisee: Boolean(sendData.isFranchisee),
                                hasSavedMethod: Boolean(sendData.hasSavedMethod),
                                hasMobile: Boolean(sendData.hasMobile),
                                method: sendData.method || (sendData.isFranchisee ? 'select_method' : (profileData.twoFactorMethod || 'totp')),
                                maskedMobile: sendData.maskedMobile,
                                maskedEmail: sendData.maskedEmail,
                                lastDigits: sendData.lastDigits,
                                secret: sendData.secret,
                                qrDataUrl: sendData.qrDataUrl,
                                totpConfirmed: Boolean(sendData.totpConfirmed),
                                userCredential,
                            };
                        }
                    }

                    set2FAVerifiedStorage(loggedInUser.uid);
                    setIs2FAVerified(true);
                    setImpersonatedProfile(null);
                    if (typeof window !== 'undefined') {
                        localStorage.removeItem(`activeRole_${loggedInUser.uid}`);
                        localStorage.removeItem(`impersonated_franchisee_${loggedInUser.uid}`);
                        sessionStorage.removeItem(`impersonated_franchisee_${loggedInUser.uid}`);
                        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
                        localStorage.setItem('last_session_day', today);
                        localStorage.setItem('session_init_time', new Date().toISOString());
                        localStorage.setItem('last_activity_time', Date.now().toString());
                    }

                    // Background tracking & routes
                    trackDailyLogin(loggedInUser.uid, loggedInUser.email || '', displayName || loggedInUser.email || '', fullProfile.activeRole || fullProfile.defaultRole || fullProfile.role).catch(() => { });
                    getUserRoutes(loggedInUser.uid).then(setSavedRoutes).catch(() => { });
                } else {
                    set2FAVerifiedStorage(loggedInUser.uid);
                    setIs2FAVerified(true);
                }
            }
            return userCredential;
        } catch (error) {
            throw error;
        } finally {
            isSigningInRef.current = false;
            setIsSigningIn(false);
        }
    }, [auth]);

    const verify2FACode = useCallback(async (uid: string, code: string, _secret?: string, method?: 'sms' | 'totp' | 'email') => {
        const currentUser = auth?.currentUser;
        if (!currentUser) {
            throw new Error('Authentication session expired. Please sign in again.');
        }
        const idToken = await currentUser.getIdToken();
        const res = await fetch('/api/auth/2fa/verify', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`,
            },
            body: JSON.stringify({ code, method }),
        });
        const data = await res.json();
        if (!data.success) {
            throw new Error(data.message || 'Invalid verification code.');
        }
        if (typeof window !== 'undefined') {
            set2FAVerifiedStorage(uid);
            localStorage.removeItem(`impersonated_franchisee_${uid}`);
            sessionStorage.removeItem(`impersonated_franchisee_${uid}`);
            const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
            localStorage.setItem('last_session_day', today);
            localStorage.setItem('session_init_time', new Date().toISOString());
            localStorage.setItem('last_activity_time', Date.now().toString());
        }
        setImpersonatedProfile(null);
        setIs2FAVerified(true);
        if (auth?.currentUser) {
            const userDocRef = doc(firestore, "users", uid);
            const userDoc = await getDoc(userDocRef);
            if (userDoc.exists()) {
                const profileData = userDoc.data() as Omit<UserProfile, 'uid' | 'displayName'>;
                const displayName = `${profileData.firstName || ''} ${profileData.lastName || ''}`.trim();
                const fullProfile: UserProfile = { uid, displayName: displayName || auth.currentUser.email || '', ...profileData };
                fullProfile.activeRole = resolveActiveRole(fullProfile);
                if (fullProfile.linkedFranchisees && fullProfile.linkedFranchisees.length > 0) {
                    const savedFranId = typeof window !== 'undefined' ? localStorage.getItem(`activeFranchiseeId_${uid}`) : null;
                    const activeFran =
                        (savedFranId ? fullProfile.linkedFranchisees.find(f => f.franchiseeId === savedFranId) : undefined) ||
                        (fullProfile.activeFranchiseeId ? fullProfile.linkedFranchisees.find(f => f.franchiseeId === fullProfile.activeFranchiseeId) : undefined) ||
                        fullProfile.linkedFranchisees.find(f => f.isDefault) ||
                        fullProfile.linkedFranchisees[0];
                    if (activeFran) {
                        fullProfile.activeFranchiseeId = activeFran.franchiseeId;
                        fullProfile.franchiseeId = activeFran.franchiseeId;
                        fullProfile.franchiseeInternalId = activeFran.franchiseeId;
                        fullProfile.franchisee = activeFran.franchiseeName;
                        fullProfile.franchiseeRole = activeFran.relationship;
                    }
                }
                setUserProfile(fullProfile);
                trackDailyLogin(uid, auth.currentUser.email || '', displayName || auth.currentUser.email || '', fullProfile.activeRole || fullProfile.defaultRole || fullProfile.role).catch(() => { });
                getUserRoutes(uid).then(setSavedRoutes).catch(() => { });
            }
        }
        return { success: true };
    }, [auth]);

    const confirm2FAMobileAndSend = useCallback(async (_uid: string, mobileNumber: string) => {
        const currentUser = auth?.currentUser;
        if (!currentUser) {
            throw new Error('Authentication session expired. Please sign in again.');
        }
        const idToken = await currentUser.getIdToken();
        const res = await fetch('/api/auth/2fa/confirm-mobile-and-send', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`,
            },
            body: JSON.stringify({ mobileNumber }),
        });
        const data = await res.json();
        if (!data.success) {
            throw new Error(data.message || 'Failed to verify mobile number.');
        }
        return data;
    }, [auth]);

    const resend2FACode = useCallback(async (_uid: string, method: 'sms' | 'email' = 'sms') => {
        const currentUser = auth?.currentUser;
        if (!currentUser) {
            throw new Error('Authentication session expired. Please sign in again.');
        }
        const idToken = await currentUser.getIdToken();
        const res = await fetch('/api/auth/2fa/send', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`,
            },
            body: JSON.stringify({ method, action: 'force_send' }),
        });
        const data = await res.json();
        if (!data.success) {
            throw new Error(data.message || 'Failed to resend verification code.');
        }
        return data;
    }, [auth]);

    const signOut = useCallback(async () => {
        if (!auth) return Promise.reject(new Error("Firebase Auth not initialized"));
        setIsSigningOut(true);
        if (typeof window !== 'undefined') {
            sessionStorage.removeItem('login_session_id');
            if (userProfile?.uid) {
                localStorage.removeItem(`activeRole_${userProfile.uid}`);
                clear2FAVerifiedStorage(userProfile.uid);
            }
            if (user?.uid) {
                clear2FAVerifiedStorage(user.uid);
                localStorage.removeItem(`impersonated_franchisee_${user.uid}`);
                sessionStorage.removeItem(`impersonated_franchisee_${user.uid}`);
            }
            localStorage.removeItem('session_init_time');
            localStorage.removeItem('last_session_day');
            localStorage.removeItem('last_activity_time');
        }
        await firebaseSignOut(auth);
        setUser(null);
        setUserProfile(null);
        setImpersonatedProfile(null);
        setIs2FAVerified(false);
        setSavedRoutes([]);
        setIsSigningOut(false);
    }, [auth, user, userProfile]);

    const sendPasswordReset = useCallback(async (email: string) => {
        try {
            const res = await fetch('/api/auth/forgot-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            });
            if (res.ok) {
                const data = await res.json();
                if (data.success) return;
            } else if (res.status === 429) {
                const data = await res.json();
                throw new Error(data.message || 'Too many reset attempts. Please wait a few minutes.');
            }
        } catch (apiErr: any) {
            if (apiErr.message?.includes('Too many reset')) {
                throw apiErr;
            }
            console.warn('[useAuth] Backend password reset dispatch failed, falling back to Firebase Auth client:', apiErr);
        }

        if (!auth) throw new Error("Firebase Auth not initialized");
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://prospectplus.com.au';
        const actionCodeSettings = {
            url: `${origin}/reset-password`,
            handleCodeInApp: true,
        };
        await sendPasswordResetEmail(auth, email, actionCodeSettings);
    }, [auth]);

    const signUpAndCreateProfile = useCallback(async (userData: any) => {
        if (!auth) throw new Error("Firebase Auth not initialized");

        const originalUser = auth.currentUser;

        try {
            const userCredential = await createUserWithEmailAndPassword(auth, userData.email, userData.password);
            const newUser = userCredential.user;
            const displayName = `${userData.firstName} ${userData.lastName}`.trim();

            await updateProfile(newUser, { displayName: displayName });

            const franchiseeIdVal = userData.franchiseeId || userData.franchiseeInternalId || null;
            const franchiseeRoleVal = userData.franchiseeRole || 'owner';

            let linkedFrans: Array<{ franchiseeId: string; franchiseeName: string; relationship: 'owner' | 'investor'; isDefault?: boolean }> = userData.linkedFranchisees || [];
            if (linkedFrans.length === 0 && franchiseeIdVal) {
                linkedFrans = [{
                    franchiseeId: franchiseeIdVal,
                    franchiseeName: userData.franchisee || '',
                    relationship: franchiseeRoleVal,
                    isDefault: true,
                }];
            }

            const userProfileData: Record<string, any> = {
                uid: newUser.uid,
                email: userData.email,
                firstName: userData.firstName,
                lastName: userData.lastName,
                assignedRoles: [userData.role],
                defaultRole: userData.role,
                phoneNumber: userData.mobileNumber || userData.phoneNumber || null,
                mobileNumber: userData.mobileNumber || userData.phoneNumber || null,
                requires2FA: Boolean(userData.requires2FA) || false,
                ...(userData.twoFactorMethod ? { twoFactorMethod: userData.twoFactorMethod } : {}),
                aircallPhoneNumber: userData.aircallPhoneNumber || null,
                aircallUserId: userData.aircallUserId || null,
                dialpadPhoneNumber: userData.dialpadPhoneNumber || null,
                dialpadUserId: userData.dialpadUserId || null,
                telcodePhoneNumber: userData.telcodePhoneNumber || null,
                telcodeUserId: userData.telcodeUserId || null,
                eightByEightExtension: userData.eightByEightExtension || null,
                eightByEightPhoneNumber: userData.eightByEightPhoneNumber || null,
                preferredTelephonyProvider: userData.preferredTelephonyProvider || 'default',
                disabled: false,
                linkedSalesRep: userData.linkedSalesRep || null,
                linkedBDR: userData.linkedBDR || null,
                managerId: userData.role === 'Franchisee' ? null : (userData.managerId || null),
                managerName: userData.role === 'Franchisee' ? null : (userData.managerName || null),
                franchisee: userData.franchisee || null,
                franchiseeId: franchiseeIdVal,
                franchiseeInternalId: franchiseeIdVal,
                franchiseeRole: franchiseeRoleVal,
                personalEmail: userData.personalEmail || null,
                abn: userData.abn || null,
                addressDetails: userData.addressDetails || null,
                bankDetails: userData.bankDetails || null,
                linkedFranchisees: linkedFrans,
                activeFranchiseeId: franchiseeIdVal,
                ...(typeof userData.customerInvoicingAccess === 'boolean'
                    ? { customerInvoicingAccess: userData.customerInvoicingAccess }
                    : {}),
            };

            await setDoc(doc(firestore, "users", newUser.uid), userProfileData);

            // Sync with franchisees collection for each linked franchisee
            if (linkedFrans.length > 0 && (userData.role === 'Franchisee' || userData.role?.toLowerCase() === 'franchisee')) {
                for (const fran of linkedFrans) {
                    if (!fran.franchiseeId) continue;
                    try {
                        const franRef = doc(firestore, "franchisees", fran.franchiseeId);
                        const franSnap = await getDoc(franRef);
                        if (franSnap.exists()) {
                            const existingData = franSnap.data() || {};
                            const existingUserIds: string[] = existingData.linkedUserIds || [];
                            const updatedUserIds = Array.from(new Set([...existingUserIds, newUser.uid]));

                            const userDetailObj = {
                                userId: newUser.uid,
                                name: displayName,
                                email: userData.email,
                                personalEmail: userData.personalEmail || '',
                                abn: userData.abn || '',
                                bankDetails: userData.bankDetails || {},
                                addressDetails: userData.addressDetails || {},
                                relationship: fran.relationship,
                            };

                            const existingLinked: any[] = existingData.linkedUsers || [];
                            const filteredLinked = existingLinked.filter((u: any) => u.userId !== newUser.uid);
                            filteredLinked.push(userDetailObj);

                            const existingOwners: any[] = existingData.owners || [];
                            const filteredOwners = existingOwners.filter((u: any) => u.userId !== newUser.uid);
                            if (fran.relationship === 'owner') filteredOwners.push(userDetailObj);

                            const existingInvestors: any[] = existingData.investors || [];
                            const filteredInvestors = existingInvestors.filter((u: any) => u.userId !== newUser.uid);
                            if (fran.relationship === 'investor') filteredInvestors.push(userDetailObj);

                            const updatePayload: Record<string, any> = {
                                linkedUserIds: updatedUserIds,
                                linkedUsers: filteredLinked,
                                owners: filteredOwners,
                                investors: filteredInvestors,
                                updatedAt: new Date().toISOString(),
                            };

                            if (fran.relationship === 'owner') {
                                updatePayload.currentOwnerUserId = newUser.uid;
                                updatePayload.linkedUserEmail = userData.email;
                                updatePayload.mainContact = displayName || existingData.mainContact;
                            }

                            await updateDoc(franRef, updatePayload);
                        }
                    } catch (franLinkErr) {
                        console.warn("Could not automatically update franchisee doc on user creation:", franLinkErr);
                    }
                }
            }

            return newUser.uid;

        } catch (error) {
            console.error("Error creating user and profile:", error);
            throw error;
        } finally {
            if (auth.currentUser && originalUser && auth.currentUser.uid !== originalUser.uid) {
                await firebaseSignOut(auth);
                console.log("Admin session will be restored on next page load.");
            }
        }
    }, [auth]);

    const refreshToken = useCallback(async () => {
        if (!auth?.currentUser) return null;
        return await auth.currentUser.getIdToken(true);
    }, [auth]);

    const impersonateFranchisee = useCallback(async (targetUid: string) => {
        if (!user || !userProfile) {
            throw new Error("You must be signed in as an Admin or Super Admin.");
        }
        setIsStartingImpersonation(true);
        try {
            const token = await user.getIdToken();
            const res = await fetch('/api/admin/impersonate', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify({ action: 'start', targetUid }),
            });
            const data = await res.json();
            if (!res.ok || !data.success || !data.profile) {
                throw new Error(data.message || 'Failed to impersonate franchisee.');
            }
            const targetProfile = data.profile as UserProfile;
            if (typeof window !== 'undefined') {
                const serialized = JSON.stringify(targetProfile);
                localStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
            }
            setImpersonatedProfile(targetProfile);
            router.push('/franchisee-home');
        } finally {
            setIsStartingImpersonation(false);
        }
    }, [user, userProfile, router]);

    const impersonateUser = useCallback(async (targetUid: string) => {
        if (!user || !userProfile) {
            throw new Error("You must be signed in as the original Super Admin.");
        }
        setIsStartingImpersonation(true);
        try {
            const token = await user.getIdToken();
            const res = await fetch('/api/admin/impersonate', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify({ action: 'start', targetUid, mode: 'user' }),
            });
            const data = await res.json();
            if (!res.ok || !data.success || !data.profile) {
                throw new Error(data.message || 'Failed to log in as user.');
            }
            const targetProfile = data.profile as UserProfile;
            if (typeof window !== 'undefined') {
                const serialized = JSON.stringify(targetProfile);
                localStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
            }
            setImpersonatedProfile(targetProfile);
            router.push('/');
        } finally {
            setIsStartingImpersonation(false);
        }
    }, [user, userProfile, router]);

    const stopImpersonating = useCallback(async () => {
        const previousTargetUid = impersonatedProfile?.uid;
        if (typeof window !== 'undefined' && user?.uid) {
            localStorage.removeItem(`impersonated_franchisee_${user.uid}`);
            sessionStorage.removeItem(`impersonated_franchisee_${user.uid}`);
        }
        setImpersonatedProfile(null);
        if (user && previousTargetUid) {
            user.getIdToken().then(token => {
                fetch('/api/admin/impersonate', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`,
                    },
                    body: JSON.stringify({ action: 'stop', targetUid: previousTargetUid }),
                }).catch(() => { });
            }).catch(() => { });
        }
        router.push('/admin/settings');
    }, [user, impersonatedProfile, router]);

    const switchRole = useCallback(async (newRole: UserRole) => {
        if (impersonatedProfile && user?.uid) {
            const updatedImp: UserProfile = { ...impersonatedProfile, activeRole: newRole };
            setImpersonatedProfile(updatedImp);
            if (typeof window !== 'undefined') {
                const serialized = JSON.stringify(updatedImp);
                localStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
            }
            router.push('/');
            return;
        }
        if (userProfile) {
            if (typeof window !== 'undefined') {
                localStorage.setItem(`activeRole_${userProfile.uid}`, newRole);
            }
            setUserProfile({ ...userProfile, activeRole: newRole });
            if (user) {
                const userDocRef = doc(firestore, "users", user.uid);
                await updateDoc(userDocRef, { activeRole: newRole }).catch(err => console.warn("Failed saving active role to Firestore:", err));
            }
            router.push('/');
        }
    }, [user, userProfile, impersonatedProfile, router]);

    const switchFranchisee = useCallback(async (targetFranchiseeId: string) => {
        const activeProfile = impersonatedProfile || userProfile;
        if (!activeProfile) return;
        const target = activeProfile.linkedFranchisees?.find(f => f.franchiseeId === targetFranchiseeId);
        if (target) {
            const currentFranId = activeProfile.activeFranchiseeId || activeProfile.franchiseeId;
            if (currentFranId === target.franchiseeId) return;

            setIsSwitchingFranchisee(true);
            try {
                const updates: Partial<UserProfile> = {
                    activeFranchiseeId: target.franchiseeId,
                    franchiseeId: target.franchiseeId,
                    franchiseeInternalId: target.franchiseeId,
                    franchisee: target.franchiseeName,
                    franchiseeRole: target.relationship,
                };
                if (impersonatedProfile) {
                    const updatedImp = { ...impersonatedProfile, ...updates };
                    setImpersonatedProfile(updatedImp);
                    if (typeof window !== 'undefined' && user?.uid) {
                        const serialized = JSON.stringify(updatedImp);
                        localStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                        sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                    }
                    if (user) {
                        const token = await user.getIdToken();
                        await fetch('/api/admin/impersonate', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${token}`,
                            },
                            body: JSON.stringify({
                                action: 'update_profile',
                                targetUid: impersonatedProfile.uid,
                                updates,
                            }),
                        }).catch(err => console.warn("Failed saving impersonated franchisee switch:", err));
                    }
                } else {
                    if (typeof window !== 'undefined') {
                        localStorage.setItem(`activeFranchiseeId_${activeProfile.uid}`, target.franchiseeId);
                    }
                    setUserProfile(prev => prev ? { ...prev, ...updates } : prev);
                    if (user) {
                        const userDocRef = doc(firestore, "users", user.uid);
                        await updateDoc(userDocRef, updates).catch(err => console.warn("Failed saving active franchisee to Firestore:", err));
                    }
                }
            } finally {
                setTimeout(() => {
                    setIsSwitchingFranchisee(false);
                }, 750);
            }
        }
    }, [user, userProfile, impersonatedProfile]);

    const completeOnboardingState = useCallback(async (routeKey: string) => {
        if (impersonatedProfile && user) {
            const updatedStates = { ...impersonatedProfile.userOnboardingStates, [routeKey]: true };
            const updatedImp = { ...impersonatedProfile, userOnboardingStates: updatedStates };
            setImpersonatedProfile(updatedImp);
            if (typeof window !== 'undefined') {
                const serialized = JSON.stringify(updatedImp);
                localStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
            }
            return;
        }
        if (user && userProfile) {
            const updatedStates = { ...userProfile.userOnboardingStates, [routeKey]: true };
            const userDocRef = doc(firestore, "users", user.uid);
            await setDoc(userDocRef, { userOnboardingStates: updatedStates }, { merge: true });
            setUserProfile({ ...userProfile, userOnboardingStates: updatedStates });
        }
    }, [user, userProfile, impersonatedProfile]);

    const updateUserProfile = useCallback(async (updates: Partial<UserProfile>) => {
        if (impersonatedProfile && user) {
            const updatedImp = { ...impersonatedProfile, ...updates };
            setImpersonatedProfile(updatedImp);
            if (typeof window !== 'undefined') {
                const serialized = JSON.stringify(updatedImp);
                localStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
                sessionStorage.setItem(`impersonated_franchisee_${user.uid}`, serialized);
            }
            const token = await user.getIdToken();
            await fetch('/api/admin/impersonate', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify({
                    action: 'update_profile',
                    targetUid: impersonatedProfile.uid,
                    updates,
                }),
            });
            return;
        }
        if (user && userProfile) {
            const userDocRef = doc(firestore, "users", user.uid);
            await setDoc(userDocRef, updates, { merge: true });
            setUserProfile({ ...userProfile, ...updates });
        }
    }, [user, userProfile, impersonatedProfile]);

    useEffect(() => {
        if (!user || !userProfile) return;

        const handleActivity = () => {
            trackDailyLogin(user.uid, user.email || '', userProfile.displayName || user.email || '', userProfile.activeRole || userProfile.defaultRole || userProfile.role);
        };

        window.addEventListener('focus', handleActivity);
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                handleActivity();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('focus', handleActivity);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [user, userProfile]);

    // Automatically attach x-impersonate-uid header to same-origin /api/ requests while impersonating
    useEffect(() => {
        if (typeof window === 'undefined' || !impersonatedProfile?.uid) return;

        const targetUid = impersonatedProfile.uid;
        const originalFetch = window.fetch.bind(window);

        window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
            try {
                const rawUrl =
                    typeof input === 'string'
                        ? input
                        : input instanceof URL
                            ? input.toString()
                            : input.url;

                const parsed = new URL(rawUrl, window.location.origin);
                const isSameOriginApi =
                    parsed.origin === window.location.origin &&
                    parsed.pathname.startsWith('/api/') &&
                    !parsed.pathname.startsWith('/api/admin/impersonate');

                if (isSameOriginApi) {
                    const headers = new Headers(
                        init?.headers || (input instanceof Request ? input.headers : undefined)
                    );
                    if (!headers.has('x-impersonate-uid')) {
                        headers.set('x-impersonate-uid', targetUid);
                    }
                    return originalFetch(input, { ...init, headers });
                }
            } catch {
                // Fall through to original fetch
            }
            return originalFetch(input, init);
        };

        return () => {
            window.fetch = originalFetch;
        };
    }, [impersonatedProfile?.uid]);

    const effectiveUserProfile = impersonatedProfile || userProfile;
    const isImpersonating = Boolean(impersonatedProfile);
    const isRealAdmin = isProfileAdminOrSuperAdmin(effectiveUserProfile);

    // When impersonating, expose a Proxy over the Firebase User so client-side checks on user.uid / email / displayName
    // reflect the impersonated user while Firebase methods (e.g. getIdToken) continue to work on the underlying User.
    const effectiveUser = useMemo(() => {
        if (!user || !impersonatedProfile) return user;
        return new Proxy(user, {
            get(target, prop, receiver) {
                if (prop === 'uid') return impersonatedProfile.uid;
                if (prop === 'email') return impersonatedProfile.email || target.email;
                if (prop === 'displayName') return impersonatedProfile.displayName || impersonatedProfile.name || target.displayName;
                const value = Reflect.get(target, prop, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    }, [user, impersonatedProfile]);

    const value = {
        user: effectiveUser,
        userProfile: effectiveUserProfile,
        realAdminProfile: userProfile,
        isImpersonating,
        isStartingImpersonation,
        isRealAdmin,
        impersonateFranchisee,
        impersonateUser,
        stopImpersonating,
        savedRoutes,
        setSavedRoutes,
        loading,
        isSigningIn,
        isSigningOut,
        isSwitchingFranchisee,
        signIn,
        signOut,
        sendPasswordReset,
        sendEmailVerificationLink,
        signUpAndCreateProfile,
        refreshToken,
        switchRole,
        switchFranchisee,
        completeOnboardingState,
        updateUserProfile,
        isSuperAdmin: effectiveUserProfile ? SUPER_ADMIN_UIDS.includes(effectiveUserProfile.uid) : false,
        is2FAVerified,
        verify2FACode,
        confirm2FAMobileAndSend,
        resend2FACode,
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    return useContext(AuthContext);
};
