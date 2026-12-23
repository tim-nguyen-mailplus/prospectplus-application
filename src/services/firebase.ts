'use client';

/**
 * @fileOverview A service for interacting with the Firebase Realtime Database.
 */
import { app, firestore } from '@/lib/firebase';
import { getAuth } from 'firebase/auth';
import { getSydneyISOString, getInvoiceLineItems } from '@/lib/utils';
import type { Lead, LeadStatus, Address, TaggedAddress, Contact, Activity, EmailRecord, Note, Transcript, TranscriptAnalysis, UserProfile, Task, DiscoveryData, Appointment, AppointmentStatus, Review, ReviewCategory, Invoice, SavedRoute, StorableRoute, ServiceSelection, CheckinQuestion, VisitNote, Upsell, DailyDeployment, FieldSalesSchedule, MapLead, CompanyInsight, LeadTerritoryAudit } from '@/lib/types';
import { collection, addDoc, doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, query, where, limit, collectionGroup, orderBy, writeBatch, startAfter, documentId, Query, FieldPath, increment, deleteField, arrayUnion, arrayRemove, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { invokeAiFlow } from '@/lib/ai-client';
import { sendNewLeadToNetSuite, sendCompanyCustomerUpdateToNetSuite, sendContactToNetSuite } from './netsuite';
import { rekeyLeadToNetSuite } from './rekey-lead';
import { calculateCheckinScore } from '@/lib/checkin-scoring';
import { generateRandomAlphanumeric } from '@/lib/prospect-plus-id';
import { deactivateLocalMileAccessForLead } from './localmile-deactivation';
import { deactivateMailPlusCustomerForLead, changeMailPlusCustomerCompanyNameForLead } from './mailplus-customer-deactivation';
import { isLostStatusForSignUpSync } from '@/lib/netsuite-1900-helper';
import { syncCompanySignedToNetSuite1900 } from './netsuite-services-proxy';
import { REVERSE_OUTCOME_TO_STATUS_MAP } from '@/lib/status-outcome-mapping';
import { mergeAdditionalAddresses } from '@/lib/address-utils';
import {
    MULTISITE_ACCOUNT_MANAGER_UID,
    MULTISITE_ACCOUNT_MANAGER_EMAIL,
    MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME,
    isMultisiteCampaign,
    isMultiSiteBucket,
} from '@/lib/constants';

let cachedMultisiteAm: { uid: string; displayName: string; email: string } | null = null;

/**
 * Resolves the MultiSite Account Manager user (Michael.OHalloran@mailplus.com.au),
 * caching the result for subsequent calls.
 */
async function resolveMultisiteAccountManager(): Promise<{ uid: string; displayName: string; email: string }> {
    if (cachedMultisiteAm) return cachedMultisiteAm;

    try {
        const usersRef = collection(firestore, 'users');
        const emailSnap = await getDocs(
            query(
                usersRef,
                where('email', 'in', [MULTISITE_ACCOUNT_MANAGER_EMAIL, MULTISITE_ACCOUNT_MANAGER_EMAIL.toLowerCase()]),
                limit(1)
            )
        );
        if (!emailSnap.empty) {
            const docSnap = emailSnap.docs[0];
            const data = docSnap.data();
            const displayName = data.displayName || `${data.firstName || ''} ${data.lastName || ''}`.trim() || MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME;
            cachedMultisiteAm = {
                uid: data.uid || docSnap.id,
                displayName,
                email: data.email || MULTISITE_ACCOUNT_MANAGER_EMAIL,
            };
            return cachedMultisiteAm;
        }

        const uidSnap = await getDoc(doc(firestore, 'users', MULTISITE_ACCOUNT_MANAGER_UID));
        if (uidSnap.exists()) {
            const data = uidSnap.data();
            const displayName = data.displayName || `${data.firstName || ''} ${data.lastName || ''}`.trim() || MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME;
            cachedMultisiteAm = {
                uid: data.uid || uidSnap.id,
                displayName,
                email: data.email || MULTISITE_ACCOUNT_MANAGER_EMAIL,
            };
            return cachedMultisiteAm;
        }
    } catch (e) {
        console.warn('Could not resolve MultiSite Account Manager user doc:', e);
    }

    return {
        uid: MULTISITE_ACCOUNT_MANAGER_UID,
        displayName: MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME,
        email: MULTISITE_ACCOUNT_MANAGER_EMAIL,
    };
}
import { calculateMonthlyValue } from '@/lib/mrr';
import { registerFranchiseesInCache } from '@/lib/franchisee-resolver';

/**
 * Sanitizes data retrieved from Firestore to ensure it can be passed from 
 * Server Components/Actions to Client Components. Converts Timestamps and Dates to ISO strings.
 */
function sanitizeData(data: any): any {
    if (data === null || data === undefined || typeof data !== 'object') return data;

    if ('seconds' in data && 'nanoseconds' in data) {
        try {
            const date = new Date(data.seconds * 1000 + data.nanoseconds / 1000000);
            return date.toISOString();
        } catch (e) {
            return data;
        }
    }

    if (data instanceof Date) {
        return data.toISOString();
    }

    if (Array.isArray(data)) {
        return data.map(sanitizeData);
    }

    if (typeof data === 'object') {
        const sanitized: any = {};
        for (const [key, value] of Object.entries(data)) {
            sanitized[key] = sanitizeData(value);
        }
        return sanitized;
    }

    return data;
}

/**
 * Removes undefined values from an object recursively to prevent Firestore errors.
 */
export function prepareForFirestore(obj: any): any {
    if (obj === undefined) return null;
    if (obj === null || typeof obj !== 'object') return obj;

    if (Array.isArray(obj)) {
        return obj.map(prepareForFirestore);
    }

    const cleaned: any = {};
    for (const [key, value] of Object.entries(obj)) {
        if (value !== undefined) {
            const cleanedValue = prepareForFirestore(value);
            if (cleanedValue !== undefined) {
                cleaned[key] = cleanedValue;
            }
        }
    }
    return cleaned;
}

async function generateProspectPlusIdClient(): Promise<string> {
    let unique = false;
    let candidate = '';
    let attempts = 0;
    while (!unique && attempts < 20) {
        attempts++;
        candidate = `MP${generateRandomAlphanumeric(6)}`;
        const qLeads = query(collection(firestore, 'leads'), where('prospectPlusId', '==', candidate));
        const snapLeads = await getDocs(qLeads);
        if (!snapLeads.empty) continue;

        const qCompanies = query(collection(firestore, 'companies'), where('prospectPlusId', '==', candidate));
        const snapCompanies = await getDocs(qCompanies);
        if (!snapCompanies.empty) continue;

        unique = true;
    }
    return candidate;
}


export async function getLeadOrCompanyCollection(id: string, leadObject?: any): Promise<'companies' | 'leads'> {
    if (!id) return 'leads';
    if (leadObject) {
        if (leadObject.isCompany || leadObject.status === 'Won' || leadObject.leadType === 'Company' || leadObject.collectionName === 'companies') {
            return 'companies';
        }
    }
    try {
        const compSnap = await getDoc(doc(firestore, 'companies', id));
        if (compSnap.exists()) return 'companies';
    } catch (e) {
        console.warn(`Error checking collection for ${id}:`, e);
    }
    return 'leads';
}

async function logActivity(
    leadId: string,
    activity: Partial<Omit<Activity, 'id' | 'date'>> & { date?: string },
    collectionName?: 'leads' | 'companies' | 'lpo_leads' | string
): Promise<string> {
    try {
        const colName = collectionName || await getLeadOrCompanyCollection(leadId);
        const activityRef = collection(firestore, colName, leadId, 'activity');

        const auth = getAuth(app);
        const currentUser = auth.currentUser;
        const author = activity.author || currentUser?.displayName || currentUser?.email || 'System';
        const email = activity.email || currentUser?.email || undefined;
        const activityDate = activity.type === 'Call'
            ? (activity.date ? new Date(activity.date).toISOString() : new Date().toISOString())
            : (activity.date || getSydneyISOString());

        const activityLog: Partial<Activity> = {
            ...activity,
            date: activityDate,
            author,
            ...(email ? { email } : {}),
            syncedWithNetSuite: false,
        };

        const docRef = await addDoc(activityRef, prepareForFirestore(activityLog));

        // Also update lastActivityDate and updatedAt on the parent document
        if (colName === 'leads' || colName === 'companies') {
            const updatePayload: Record<string, any> = {
                lastActivityDate: activityDate,
                updatedAt: activityDate,
            };
            if (activity.type === 'Call' || activity.type === 'Email' || activity.type === 'CS Call') {
                updatePayload.lastContactedDate = activityDate;
            }
            updateDoc(doc(firestore, colName, leadId), updatePayload).catch(err => {
                console.warn(`Could not update lastActivityDate on ${colName}/${leadId}:`, err);
            });
        }

        return docRef.id;
    } catch (error) {
        console.error(`Failed to log activity for ${leadId}:`, error);
        throw new Error(`Failed to log activity in Firebase`);
    }
}

async function logFranchiseeActivity(
    franchiseeId: string,
    activity: Partial<Omit<Activity, 'id' | 'date'>> & { date?: string }
): Promise<string> {
    return logActivity(
        franchiseeId,
        {
            callTargetType: 'franchisee',
            franchiseeId,
            ...activity,
        },
        'franchisees'
    );
}

async function getFranchiseeCallActivities(franchiseeId: string): Promise<Array<Activity & { parentCollection: string; parentId: string; relatedRecordName?: string }>> {
    try {
        const directRef = collection(firestore, 'franchisees', franchiseeId, 'activity');
        const [directSnap, groupSnap] = await Promise.all([
            getDocs(query(directRef, where('type', '==', 'Call'))),
            getDocs(query(collectionGroup(firestore, 'activity'), where('franchiseeId', '==', franchiseeId))).catch(() => ({ docs: [] as any[] })),
        ]);

        const seenPaths = new Set<string>();
        const mergedDocs: any[] = [];
        for (const d of [...directSnap.docs, ...groupSnap.docs]) {
            if (!seenPaths.has(d.ref.path)) {
                seenPaths.add(d.ref.path);
                const data = d.data() as Activity;
                if (data.type === 'Call') {
                    mergedDocs.push(d);
                }
            }
        }

        const parentNameCache: Record<string, string> = {};
        const companyOrLeadRefs: Array<{ col: string; id: string }> = [];
        mergedDocs.forEach((d) => {
            const pCol = d.ref.parent.parent?.parent?.id || '';
            const pId = d.ref.parent.parent?.id || '';
            if ((pCol === 'companies' || pCol === 'leads') && pId) {
                companyOrLeadRefs.push({ col: pCol, id: pId });
            }
        });

        const uniqueCompanyIds = [...new Set(companyOrLeadRefs.filter(r => r.col === 'companies').map(r => r.id))];
        const uniqueLeadIds = [...new Set(companyOrLeadRefs.filter(r => r.col === 'leads').map(r => r.id))];

        for (let i = 0; i < uniqueCompanyIds.length; i += 30) {
            const chunk = uniqueCompanyIds.slice(i, i + 30);
            const snap = await getDocs(query(collection(firestore, 'companies'), where(documentId(), 'in', chunk)));
            snap.forEach(docSnap => {
                parentNameCache[`companies/${docSnap.id}`] = docSnap.data()?.companyName || 'Company';
            });
        }
        for (let i = 0; i < uniqueLeadIds.length; i += 30) {
            const chunk = uniqueLeadIds.slice(i, i + 30);
            const snap = await getDocs(query(collection(firestore, 'leads'), where(documentId(), 'in', chunk)));
            snap.forEach(docSnap => {
                parentNameCache[`leads/${docSnap.id}`] = docSnap.data()?.companyName || 'Lead';
            });
        }

        return mergedDocs
            .map((d) => {
                const data = sanitizeData(d.data()) as Activity;
                const pCol = d.ref.parent.parent?.parent?.id || 'franchisees';
                const pId = d.ref.parent.parent?.id || franchiseeId;
                return {
                    ...data,
                    id: d.id,
                    parentCollection: pCol,
                    parentId: pId,
                    relatedRecordName: data.relatedCompanyName || parentNameCache[`${pCol}/${pId}`],
                };
            })
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (error) {
        console.error(`Error fetching franchisee call activities for ${franchiseeId}:`, error);
        return [];
    }
}

async function findActivityByCallId(leadId: string, callId: string): Promise<{ id: string; data: Activity } | null> {
    try {
        const activityRef = collection(firestore, 'leads', leadId, 'activity');
        const q = query(activityRef, where('callId', '==', callId), limit(1));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            return null;
        }

        const doc = querySnapshot.docs[0];
        return {
            id: doc.id,
            data: sanitizeData(doc.data()) as Activity
        };

    } catch (error) {
        console.error(`Error finding activity by callId ${callId} for lead ${leadId}:`, error);
        return null;
    }
}

async function updateActivity(leadId: string, activityId: string, activityUpdate: Partial<Activity>): Promise<void> {
    try {
        const activityDocRef = doc(firestore, 'leads', leadId, 'activity', activityId);
        await updateDoc(activityDocRef, prepareForFirestore(activityUpdate));
    } catch (error) {
        console.error(`Failed to update activity ${activityId} for lead ${leadId}:`, error);
        throw new Error('Failed to update activity in Firebase');
    }
}

function normalizeCustomerStatusValue(status: any, isCompany = false): string | undefined {
    if (typeof status === 'string') {
        const trimmed = status.trim();
        if (
            trimmed === 'Cancellation Requested' ||
            trimmed === 'Service Change Requested' ||
            trimmed === 'Cancellation Pending'
        ) {
            return 'Signed';
        }
        return trimmed;
    }
    return isCompany ? 'Signed' : status;
}

function resolveCancellationRequestedFlag(data: any): boolean {
    if (!data) return false;
    const rawStatus = typeof (data.customerStatus || data.status) === 'string' ? (data.customerStatus || data.status).trim() : '';
    return Boolean(
        data.cancellationRequested ||
        rawStatus === 'Cancellation Requested' ||
        rawStatus === 'Cancellation Pending'
    );
}

function resolveServiceChangeRequestedFlag(data: any): boolean {
    if (!data) return false;
    const rawStatus = typeof (data.customerStatus || data.status) === 'string' ? (data.customerStatus || data.status).trim() : '';
    return Boolean(
        data.serviceChangeRequested ||
        rawStatus === 'Service Change Requested'
    );
}

function safeGetStatus(status: any): LeadStatus {
    const validStatuses: LeadStatus[] = ['New', 'Hot Lead', 'Priority Lead', 'Priority Field Lead', 'Contacted', 'Qualified', 'Appointment Booked', 'Unqualified', 'Lost', 'Lost Customer', 'Won', 'LPO Review', 'LPO Opportunity', 'In Progress', 'Connected', 'High Touch', 'Pre Qualified', 'Trialing ShipMate', 'Reschedule', 'LocalMile Pending', 'LocalMile Opportunity', 'Trialing LocalMile', 'Free Trial', 'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'In Qualification', 'Quote Sent', 'Quote Accepted', 'Out of Territory', 'Future Follow-up', 'No Answer', 'Address Check', 'Address Confirmed', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];
    if (typeof status === 'string') {
        const trimmedStatus = status.trim();
        if (trimmedStatus === 'SUSPECT-Unqualified' || trimmedStatus === 'SUSPECT - Unqualified') return 'New';
        let cleanStatus = trimmedStatus.replace(/^SUSPECT\s*-\s*/i, '');
        if (
            cleanStatus === 'Signed' ||
            cleanStatus === 'Cancellation Requested' ||
            cleanStatus === 'Service Change Requested' ||
            cleanStatus === 'Cancellation Pending'
        ) {
            return 'Won';
        }
        const found = validStatuses.find(s => s.toLowerCase() === cleanStatus.toLowerCase());
        if (found) return found;
    }
    return 'New';
}

function computeIsAiEnriched(data: any): boolean {
    if (!data) return false;
    if (data.isAiEnriched === true || data.discoveryData?.isAiEnriched === true) {
        return true;
    }
    return Boolean(
        data.enrichedAt ||
        data.discoveryData?.lastEnriched ||
        data.discoveryData?.enrichedAt ||
        data.agentReachDossier ||
        (data.prospectSummary && String(data.prospectSummary).trim().length > 0) ||
        (data.discoveryData?.prospectSummary && String(data.discoveryData.prospectSummary).trim().length > 0) ||
        (data.shipperEvidence && String(data.shipperEvidence).trim().length > 0) ||
        (data.discoveryData?.shipperEvidence && String(data.discoveryData.shipperEvidence).trim().length > 0) ||
        (data.lodgementEvidence && String(data.lodgementEvidence).trim().length > 0) ||
        (data.discoveryData?.lodgementEvidence && String(data.discoveryData.lodgementEvidence).trim().length > 0) ||
        (data.suggestedOpener && String(data.suggestedOpener).trim().length > 0) ||
        (data.discoveryData?.suggestedOpener && String(data.discoveryData.suggestedOpener).trim().length > 0) ||
        (data.suggestedProduct && String(data.suggestedProduct).trim().length > 0) ||
        (data.discoveryData?.suggestedProduct && String(data.discoveryData.suggestedProduct).trim().length > 0) ||
        (data.suggestedPersonalisation && String(data.suggestedPersonalisation).trim().length > 0) ||
        (data.discoveryData?.suggestedPersonalisation && String(data.discoveryData.suggestedPersonalisation).trim().length > 0)
    );
}


async function getUserAircallId(displayName: string): Promise<string | null> {
    try {
        const users = await getAllUsers();
        const user = users.find(u => u.displayName === displayName);
        return user?.aircallUserId || null;
    } catch (error) {
        console.error(`Failed to get AirCall User ID for user ${displayName}:`, error);
        return null;
    }
}

async function getUserPhoneNumber(displayName: string): Promise<string | null> {
    try {
        const users = await getAllUsers();
        const user = users.find(u => u.displayName === displayName);
        return user?.phoneNumber || null;
    } catch (error) {
        console.error(`Failed to get phone number for user ${displayName}:`, error);
        return null;
    }
}

function resolveLeadCampaign(data: any): string | undefined {
    const rawCampaign = data?.campaign || data?.customerCampaign;
    const rawSource = data?.customerSource || data?.source || data?.leadSource || '';
    const isWebsite = typeof rawSource === 'string' && rawSource.trim().toLowerCase().includes('website');
    if (isWebsite && (!rawCampaign || String(rawCampaign).trim().toLowerCase() === 'outbound')) {
        return 'Inbound';
    }
    return rawCampaign;
}

async function getLeadFromFirebase(leadId: string, includeSubCollections = true): Promise<Lead | null> {
    if (!leadId) return null;
    try {
        const leadRef = doc(firestore, 'leads', leadId);
        const docSnapshot = await getDoc(leadRef);

        if (!docSnapshot.exists()) return null;

        const data = sanitizeData(docSnapshot.data() || {});
        const companyName = data.companyName || 'Unknown Company';

        let address: Address | undefined;
        if (data.address && typeof data.address === 'object') {
            address = data.address;
        } else if (data.street || data.city || data.state || data.zip || data.country) {
            address = {
                address1: data.address1 || '',
                street: data.street || '',
                city: data.city || '',
                state: data.state || '',
                zip: data.zip || '',
                country: data.country || ''
            };
        }

        const transformedLead: Lead = {
            id: docSnapshot.id,
            internalid: data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.salesRecordInternalId || '')),
            internalId: data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.salesRecordInternalId || '')),
            entityId: data['customerEntityId'] || data['entityId'] || '',
            salesRecordInternalId: data.salesRecordInternalId,
            companyName: companyName,
            status: safeGetStatus(data.customerStatus),
            customerStatus: normalizeCustomerStatusValue(data.customerStatus, false),
            statusReason: data.statusReason,
            profile: `A lead for ${companyName}. Industry: ${data.industryCategory || 'N/A'}.`,
            address: address,
            postalAddress: data.postalAddress,
            billingAddressType: data.billingAddressType,
            billingAddress: data.billingAddress,
            sofLink: data.sofLink,
            sofDetails: data.sofDetails,
            latitude: data.latitude,
            longitude: data.longitude,
            franchisee: data.franchisee,
            franchisee_id: data.franchisee_id || data.franchiseeInternalId || data.franchiseeId,
            potentialFranchisees: data.potentialFranchisees,
            websiteUrl: data.websiteUrl === 'null' ? undefined : data.websiteUrl,
            industryCategory: data.industryCategory,
            industrySubCategory: data.industrySubCategory,
            salesRepAssigned: data.salesRepAssigned,
            salesRepAssignedCalendlyLink: data.salesRepAssignedCalendlyLink,
            dialerAssigned: data.dialerAssigned,
            assignedToDialerAt: data.assignedToDialerAt,
            accountManagerAssigned: data.accountManagerAssigned,
            customerSuccessAssigned: data.customerSuccessAssigned,
            debtManagementAssigned: data.debtManagementAssigned,
            fieldRepAssigned: data.fieldRepAssigned,
            campaign: resolveLeadCampaign(data),
            customerEmail: data.customerEmail,
            customerServiceEmail: data.customerServiceEmail,
            customerPhone: data.customerPhone,
            abn: data.abn,
            aiScore: data.aiScore,
            aiReason: data.aiReason,
            discoveryData: data.discoveryData,
            companyDescription: data.companyDescription,
            // Enrichment Fields (BR - BZ)
            lodgementEvidence: data.lodgementEvidence || data.discoveryData?.lodgementEvidence,
            prospectSummary: data.prospectSummary || data.discoveryData?.prospectSummary,
            shipperEvidence: data.shipperEvidence || data.discoveryData?.shipperEvidence,
            shopifyDetected: data.shopifyDetected || data.discoveryData?.shopifyDetected,
            ecommercePlatform: data.ecommercePlatform || data.discoveryData?.ecommercePlatform || data.shopifyDetected || data.discoveryData?.shopifyDetected,
            xeroDetected: data.xeroDetected || data.discoveryData?.xeroDetected,
            apRelationship: data.apRelationship || data.discoveryData?.apRelationship,
            suggestedProduct: data.suggestedProduct || data.discoveryData?.suggestedProduct,
            suggestedOpener: data.suggestedOpener || data.discoveryData?.suggestedOpener,
            suggestedPersonalisation: data.suggestedPersonalisation || data.discoveryData?.suggestedPersonalisation,
            similarSignedCustomers: data.similarSignedCustomers || data.discoveryData?.similarSignedCustomers || [],
            hasParcelShipping: data.hasParcelShipping ?? data.discoveryData?.hasParcelShipping,
            hasMultipleBranches: data.hasMultipleBranches ?? data.discoveryData?.hasMultipleBranches,
            totalBranchCount: data.totalBranchCount || data.discoveryData?.totalBranchCount,
            branchLocations: data.branchLocations || data.discoveryData?.branchLocations || [],
            hasPoBox: data.hasPoBox ?? data.discoveryData?.hasPoBox,
            postalAddresses: data.postalAddresses || data.discoveryData?.postalAddresses || [],
            hasSeparateEcommerceEntity: data.hasSeparateEcommerceEntity ?? data.discoveryData?.hasSeparateEcommerceEntity,
            linkedEcommerceEntities: data.linkedEcommerceEntities || data.discoveryData?.linkedEcommerceEntities || [],
            mainEntityRole: data.mainEntityRole || data.discoveryData?.mainEntityRole,
            fulfilmentModel: data.fulfilmentModel || data.discoveryData?.fulfilmentModel,
            isAiEnriched: computeIsAiEnriched(data),
            enrichedAt: data.enrichedAt || data.discoveryData?.enrichedAt || data.discoveryData?.lastEnriched,
            enrichedBy: data.enrichedBy || data.discoveryData?.enrichedBy || (computeIsAiEnriched(data) ? 'AI Lead Intelligence' : undefined),
            decisionMakerName: data.decisionMakerName,
            decisionMakerTitle: data.decisionMakerTitle,
            agentReachDossier: data.agentReachDossier || data.discoveryData?.agentReachDossier,
            decisionMakerCandidates: data.decisionMakerCandidates || data.discoveryData?.decisionMakerCandidates || [],
            socialIntelligence: data.socialIntelligence || data.discoveryData?.socialIntelligence,
            leadType: data.leadType,
            demoCompleted: data.demoCompleted,
            fieldSales: data.fieldSales,
            services: normalizeLeadServices(data.services),
            runSchedule: data.runSchedule,
            lastProspected: data.lastProspected,
            dateLeadEntered: data.dateLeadEntered,
            dateRegistrationSent: data.dateRegistrationSent,
            registrationSentAt: data.registrationSentAt,
            localMileRegistrationSentAt: data.localMileRegistrationSentAt,
            dateLocalmileAccepted: data.dateLocalmileAccepted,
            localMileAcceptedAt: data.localMileAcceptedAt,
            customerSource: data.customerSource || data.source || data.leadSource,
            visitNoteID: data.visitNoteID,
            cancellationTheme: data.cancellationTheme,
            cancellationThemeId: data.cancellationThemeId,
            cancellationCategory: data.cancellationCategory || data.cancellationWhy,
            cancellationWhyId: data.cancellationWhyId,
            cancellationReason: data.cancellationReason,
            cancellationReasonId: data.cancellationReasonId,
            cancellationdate: data.cancellationdate || data.cancellationDate,
            cancellationDate: data.cancellationDate || data.cancellationdate,
            cancellationProcessedAt: data.cancellationProcessedAt || data.processedAt || data.cancelledAt || data.serviceCancelledOnDate,
            cancellationProcessedBy: data.cancellationProcessedBy || data.processedBy || data.cancelledBy || data.serviceCancelledBy,
            serviceCancelledOnDate: data.serviceCancelledOnDate,
            serviceCancelledBy: data.serviceCancelledBy,
            cancellationNotes: data.cancellationNotes,
            cancellationRequested: resolveCancellationRequestedFlag(data),
            serviceChangeRequested: resolveServiceChangeRequestedFlag(data),
            scheduledCancellation: data.scheduledCancellation,
            netsuiteLeadStatus: data.netsuiteLeadStatus,
            territoryAudit: data.territoryAudit,
            bucket: data.bucket || (data.fieldSales ? 'field_sales' : 'outbound'),
            inboundDetails: data.inboundDetails,
            attribution: data.attribution,
            marketingChannel: data.marketingChannel || data.attribution?.channel,
            posthogSessionUrl: data.posthogSessionUrl || data.attribution?.posthogSessionUrl || (data.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${data.attribution.posthogSessionId}` : undefined),
            isDuplicate: data.isDuplicate,
            ignoreDuplicateWarning: data.ignoreDuplicateWarning,
            similarLeads: data.similarLeads,
            hasMyPostBusinessAccount: data.hasMyPostBusinessAccount,
            parcelVolumeGreaterThan20: data.parcelVolumeGreaterThan20,
            currentCarrier: data.currentCarrier,
            marketingLists: data.marketingLists,
            hasCreatedJob: data.hasCreatedJob,
            jobCount: data.jobCount,
            lastLocalMileJobCreatedAt: data.lastLocalMileJobCreatedAt,
            localMileTrialsRemaining: data.localMileTrialsRemaining,
            localMileTrialStopped: data.localMileTrialStopped,
            localMileTrialCancelled: data.localMileTrialCancelled,
            trialCancelledAt: data.trialCancelledAt,
            localMileTermsAccepted: data.localMileTermsAccepted,
            localMileTermsAcceptedAt: data.localMileTermsAcceptedAt,
            localMileTnCAcceptedAt: data.localMileTnCAcceptedAt,
            activeJourneys: data.activeJourneys || [],
            bookingUrlId: data.bookingUrlId,
            generalBookingUrlId: data.generalBookingUrlId,
            bookingContactId: data.bookingContactId,
            followUpDate: data.followUpDate,
            parentLeadId: data.parentLeadId,
            multiSiteLocations: data.multiSiteLocations,
            weeklyParcels: data.weeklyParcels,
            prospectPlusId: data.prospectPlusId || data.prospectplusId || data.prospect_plus_id || data.customerEntityId || data.entityId || data.internalid || data.salesRecordInternalId,
            quoteSentAt: data.quoteSentAt,
            signedUpAt: data.signedUpAt,
            scfAcceptedAt: data.scfAcceptedAt,
            tncAcceptedAt: data.tncAcceptedAt,
            termsAcceptedAt: data.termsAcceptedAt,
            emailTermsAcceptedAt: data.emailTermsAcceptedAt,
            tncAcceptedByEmail: data.tncAcceptedByEmail,
            tncSentAt: data.tncSentAt,
            tncSentTo: data.tncSentTo,
            trialStartedAt: data.trialStartedAt,
            selectedServiceOption: data.selectedServiceOption || data.selectedService || data.interestedIn,
            inboundPageUrl: data.inboundPageUrl || data.pageUrl || data.pageURL || data.inboundDetails?.landingPage || data.attribution?.landingPage || data.sourcePageUrl,
            pageURL: data.pageURL || data.inboundPageUrl || data.pageUrl,
            lpoPlusStatus: data.lpoPlusStatus,
            lpoPlusProvisionedAt: data.lpoPlusProvisionedAt,
            lpoPlusPasswordResetAt: data.lpoPlusPasswordResetAt,
            defaultPassword: data.defaultPassword,
            isParentLead: data.isParentLead,
            isChildLead: data.isChildLead,
            isLpoLead: data.isLpoLead,
            lpoLeadId: data.lpoLeadId,
            linkedLpoLeadId: data.linkedLpoLeadId,
            lpoLeadName: data.lpoLeadName,
            lpoName: data.lpoName,
            ausPostParentLpoId: data.ausPostParentLpoId,
            parent_lpo_id: data.parent_lpo_id,
            createdParentLeadId: data.createdParentLeadId,
            createdChildLeadIds: data.createdChildLeadIds,
            source: data.source,
            leadSource: data.leadSource,
            linkedFranchiseeIds: data.linkedFranchiseeIds,
            linkedFranchisees: data.linkedFranchisees,
            notUsingLpoPlus: data.notUsingLpoPlus,
            not_using_lpo_plus: data.not_using_lpo_plus,
            franchiseeInternalId: data.franchiseeInternalId,
            pricingNotes: data.pricingNotes || data.pricing_notes || '',
            specialCustomerType: data.specialCustomerType,
            specialBillingRole: data.specialBillingRole,
            linkedSpecialAccountId: data.linkedSpecialAccountId !== undefined && data.linkedSpecialAccountId !== null ? String(data.linkedSpecialAccountId) : undefined,
            linkedSpecialAccountCollection: data.linkedSpecialAccountCollection,
            linkedSpecialAccountName: data.linkedSpecialAccountName,
            specialCustomerGroupId: data.specialCustomerGroupId,
            accountAdminFee: data.accountAdminFee,
            accountAdminFeeNotApplicable: data.accountAdminFeeNotApplicable,
            customerInvoiceTerms: data.customerInvoiceTerms,
            invoiceTerms: data.invoiceTerms,
            maapBankAcctNo: data.maapBankAcctNo || data.maap_bank_acct_no || data.maapBankAccountNo,
            customerPO: data.customerPO || data.customerPo || data.poNumber || data.purchaseOrderNumber,
            customerPo: data.customerPo || data.customerPO || data.poNumber || data.purchaseOrderNumber,
            poNumber: data.poNumber || data.customerPO || data.customerPo || data.purchaseOrderNumber,
            serviceFuelSurcharge: data.serviceFuelSurcharge,
            serviceFuelSurchargeValue: data.serviceFuelSurchargeValue,
            fixedFuelSurcharge: typeof data.fixedFuelSurcharge === 'boolean' ? data.fixedFuelSurcharge : undefined,
            requiresPortalInvoiceSubmission: Boolean(data.requiresPortalInvoiceSubmission),
            invoicePortalUrl: data.invoicePortalUrl || '',
            rtaDisplayName: data.rtaDisplayName || '',
            updateInvoiceDate: Boolean(data.updateInvoiceDate),
            invoiceMethod: data.invoiceMethod || '',
            invoiceConsolidationMethod: data.invoiceConsolidationMethod || '',
            invoiceByEmail: Boolean(data.invoiceByEmail),
            excludeFromBatchPrinting: Boolean(data.excludeFromBatchPrinting),
            excludeFromDebtorCampaign: Boolean(data.excludeFromDebtorCampaign),
            consolidatedInvoices: Boolean(data.consolidatedInvoices),
            nationalAccounts: Boolean(data.nationalAccounts),
            useHosName: Boolean(data.useHosName),
        };

        if (includeSubCollections) {
            const [contacts, activities, emails, notes, transcripts, tasks, appointments, invoices, bucketHistory, companyInsights, additionalAddresses] = await Promise.all([
                getSubCollection<Contact>('leads', leadId, 'contacts', documentId()),
                getSubCollection<Activity>('leads', leadId, 'activity', 'date'),
                getSubCollection<EmailRecord>('leads', leadId, 'emails', 'sentAt', 'desc'),
                getSubCollection<Note>('leads', leadId, 'notes', 'date'),
                getSubCollection<Transcript>('leads', leadId, 'transcripts', 'date'),
                getSubCollection<Task>('leads', leadId, 'tasks', 'dueDate', 'asc'),
                getSubCollection<Appointment>('leads', leadId, 'appointments', 'duedate'),
                getSubCollection<Invoice>('leads', leadId, 'invoices', 'invoiceDate', 'desc'),
                getSubCollection<any>('leads', leadId, 'bucket_history', 'date', 'desc'),
                getSubCollection<CompanyInsight>('leads', leadId, 'company_insights', 'scannedAt', 'desc'),
                getSubCollection<TaggedAddress>('leads', leadId, 'addresses', documentId())
            ]);

            let finalContacts = contacts;
            if (contacts.length === 0) {
                if (data.contacts && Array.isArray(data.contacts) && data.contacts.length > 0) {
                    finalContacts = data.contacts.map((c: any, i: number) => ({
                        id: c.id || `contact-${i}`,
                        name: c.name || data.contactName || data.lpoOwnerName || 'Primary Contact',
                        email: c.email || data.contactEmail || data.customerServiceEmail || '',
                        phone: c.phone || c.mobile || data.contactPhone || data.customerPhone || '',
                        mobile: c.mobile || c.phone || data.contactPhone || data.customerPhone || '',
                        title: c.title || 'Primary Contact',
                        isPrimary: i === 0 || c.isPrimary
                    } as unknown as Contact));
                } else {
                    const legacyName = (typeof data.contactName === 'string' && data.contactName.trim().toLowerCase() !== 'n/a') ? data.contactName.trim() : (data.lpoOwnerName || data.lpoContactName || '');
                    const legacyEmail = (typeof data.contactEmail === 'string' && data.contactEmail.trim().toLowerCase() !== 'n/a') ? data.contactEmail.trim() : (data.customerServiceEmail || data.email || '');
                    const legacyPhone = (typeof data.contactPhone === 'string' && data.contactPhone.trim().toLowerCase() !== 'n/a') ? data.contactPhone.trim() : (data.customerPhone || data.phone || '');
                    if (legacyName || legacyEmail || legacyPhone) {
                        finalContacts = [{
                            id: 'primary-contact',
                            name: legacyName || 'Primary Contact',
                            email: legacyEmail,
                            phone: legacyPhone,
                            mobile: legacyPhone,
                            title: 'Primary Contact',
                            isPrimary: true
                        } as unknown as Contact];
                    }
                }
            }

            transformedLead.contacts = finalContacts;
            transformedLead.activity = activities;
            transformedLead.emails = emails;
            transformedLead.notes = notes;
            transformedLead.transcripts = transcripts;
            transformedLead.tasks = tasks;
            transformedLead.appointments = appointments;
            transformedLead.invoices = invoices;
            transformedLead.contactCount = finalContacts.length;
            transformedLead.bucketHistory = bucketHistory;
            transformedLead.companyInsights = companyInsights;
            transformedLead.additionalAddresses = mergeAdditionalAddresses(
                Array.isArray(data.additionalAddresses) ? data.additionalAddresses : [],
                additionalAddresses
            );
        }

        return transformedLead;
    } catch (error) {
        console.error(`Firebase fetch failed for lead ${leadId}:`, error);
        return null;
    }
}

async function getCompanyFromFirebase(companyId: string, includeSubCollections = true): Promise<Lead | null> {
    if (!companyId) return null;
    try {
        const companyRef = doc(firestore, 'companies', companyId);
        const docSnapshot = await getDoc(companyRef);

        if (!docSnapshot.exists()) return null;

        const data = sanitizeData(docSnapshot.data() || {});
        const companyName = data.companyName || 'Unknown Company';

        let address: Address | undefined;
        if (data.address && typeof data.address === 'object') {
            address = data.address;
        } else if (data.street || data.city || data.state || data.zip || data.country) {
            address = {
                address1: data.address1,
                street: data.street || '',
                city: data.city || '',
                state: data.state || '',
                zip: data.zip || '',
                country: data.country || ''
            };
        }

        const transformedCompany: Lead = {
            id: docSnapshot.id,
            isCompany: true,
            internalid: data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.salesRecordInternalId || '')),
            internalId: data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.salesRecordInternalId || '')),
            entityId: data['customerEntityId'] || data['entityId'] || '',
            salesRecordInternalId: data.salesRecordInternalId,
            companyName: companyName,
            status: safeGetStatus(data.customerStatus || data.status || 'Signed'),
            customerStatus: normalizeCustomerStatusValue(data.customerStatus || data.status, true),
            statusReason: data.statusReason,
            profile: `A company profile for ${data.companyName || 'Unknown Company'}.`,
            address: address,
            postalAddress: data.postalAddress,
            billingAddressType: data.billingAddressType,
            billingAddress: data.billingAddress,
            sofLink: data.sofLink,
            sofDetails: data.sofDetails,
            latitude: data.latitude,
            longitude: data.longitude,
            franchisee: data.franchisee,
            franchisee_id: data.franchisee_id || data.franchiseeInternalId || data.franchiseeId,
            potentialFranchisees: data.potentialFranchisees,
            websiteUrl: data.websiteUrl === 'null' ? undefined : data.websiteUrl,
            industryCategory: data.industryCategory,
            industrySubCategory: data.industrySubCategory,
            salesRepAssigned: data.salesRepAssigned,
            salesRepAssignedCalendlyLink: data.salesRepAssignedCalendlyLink,
            dialerAssigned: data.dialerAssigned,
            assignedToDialerAt: data.assignedToDialerAt,
            accountManagerAssigned: data.accountManagerAssigned,
            customerSuccessAssigned: data.customerSuccessAssigned,
            debtManagementAssigned: data.debtManagementAssigned,
            fieldRepAssigned: data.fieldRepAssigned,
            campaign: resolveLeadCampaign(data),
            customerEmail: data.customerEmail,
            customerServiceEmail: data.customerServiceEmail,
            customerPhone: data.customerPhone,
            abn: data.abn,
            aiScore: data.aiScore,
            aiReason: data.aiReason,
            discoveryData: data.discoveryData,
            companyDescription: data.companyDescription,
            // Enrichment Fields (BR - BZ)
            lodgementEvidence: data.lodgementEvidence || data.discoveryData?.lodgementEvidence,
            prospectSummary: data.prospectSummary || data.discoveryData?.prospectSummary,
            shipperEvidence: data.shipperEvidence || data.discoveryData?.shipperEvidence,
            shopifyDetected: data.shopifyDetected || data.discoveryData?.shopifyDetected,
            ecommercePlatform: data.ecommercePlatform || data.discoveryData?.ecommercePlatform || data.shopifyDetected || data.discoveryData?.shopifyDetected,
            xeroDetected: data.xeroDetected || data.discoveryData?.xeroDetected,
            apRelationship: data.apRelationship || data.discoveryData?.apRelationship,
            suggestedProduct: data.suggestedProduct || data.discoveryData?.suggestedProduct,
            suggestedOpener: data.suggestedOpener || data.discoveryData?.suggestedOpener,
            suggestedPersonalisation: data.suggestedPersonalisation || data.discoveryData?.suggestedPersonalisation,
            similarSignedCustomers: data.similarSignedCustomers || data.discoveryData?.similarSignedCustomers || [],
            hasParcelShipping: data.hasParcelShipping ?? data.discoveryData?.hasParcelShipping,
            hasMultipleBranches: data.hasMultipleBranches ?? data.discoveryData?.hasMultipleBranches,
            totalBranchCount: data.totalBranchCount || data.discoveryData?.totalBranchCount,
            branchLocations: data.branchLocations || data.discoveryData?.branchLocations || [],
            hasPoBox: data.hasPoBox ?? data.discoveryData?.hasPoBox,
            postalAddresses: data.postalAddresses || data.discoveryData?.postalAddresses || [],
            hasSeparateEcommerceEntity: data.hasSeparateEcommerceEntity ?? data.discoveryData?.hasSeparateEcommerceEntity,
            linkedEcommerceEntities: data.linkedEcommerceEntities || data.discoveryData?.linkedEcommerceEntities || [],
            mainEntityRole: data.mainEntityRole || data.discoveryData?.mainEntityRole,
            fulfilmentModel: data.fulfilmentModel || data.discoveryData?.fulfilmentModel,
            isAiEnriched: computeIsAiEnriched(data),
            enrichedAt: data.enrichedAt || data.discoveryData?.enrichedAt || data.discoveryData?.lastEnriched,
            enrichedBy: data.enrichedBy || data.discoveryData?.enrichedBy || (computeIsAiEnriched(data) ? 'AI Lead Intelligence' : undefined),
            leadType: data.leadType,
            demoCompleted: data.demoCompleted,
            fieldSales: data.fieldSales,
            services: normalizeLeadServices(data.services),
            runSchedule: data.runSchedule,
            lastProspected: data.lastProspected,
            dateLeadEntered: data.dateLeadEntered,
            dateRegistrationSent: data.dateRegistrationSent,
            registrationSentAt: data.registrationSentAt,
            localMileRegistrationSentAt: data.localMileRegistrationSentAt,
            dateLocalmileAccepted: data.dateLocalmileAccepted,
            localMileAcceptedAt: data.localMileAcceptedAt,
            customerSource: data.customerSource || data.source || data.leadSource,
            visitNoteID: data.visitNoteID,
            cancellationTheme: data.cancellationTheme,
            cancellationThemeId: data.cancellationThemeId,
            cancellationCategory: data.cancellationCategory || data.cancellationWhy,
            cancellationWhyId: data.cancellationWhyId,
            cancellationReason: data.cancellationReason,
            cancellationReasonId: data.cancellationReasonId,
            cancellationdate: data.cancellationdate || data.cancellationDate,
            cancellationDate: data.cancellationDate || data.cancellationdate,
            cancellationProcessedAt: data.cancellationProcessedAt || data.processedAt || data.cancelledAt || data.serviceCancelledOnDate,
            cancellationProcessedBy: data.cancellationProcessedBy || data.processedBy || data.cancelledBy || data.serviceCancelledBy,
            serviceCancelledOnDate: data.serviceCancelledOnDate,
            serviceCancelledBy: data.serviceCancelledBy,
            cancellationNotes: data.cancellationNotes,
            cancellationRequested: resolveCancellationRequestedFlag(data),
            serviceChangeRequested: resolveServiceChangeRequestedFlag(data),
            scheduledCancellation: data.scheduledCancellation,
            netsuiteLeadStatus: data.netsuiteLeadStatus,
            territoryAudit: data.territoryAudit,
            bucket: data.bucket || (data.fieldSales ? 'field_sales' : (data.accountManagerAssigned ? 'account_manager' : 'account_manager')),
            inboundDetails: data.inboundDetails,
            attribution: data.attribution,
            marketingChannel: data.marketingChannel || data.attribution?.channel,
            posthogSessionUrl: data.posthogSessionUrl || data.attribution?.posthogSessionUrl || (data.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${data.attribution.posthogSessionId}` : undefined),
            isDuplicate: data.isDuplicate,
            ignoreDuplicateWarning: data.ignoreDuplicateWarning,
            similarLeads: data.similarLeads,
            hasMyPostBusinessAccount: data.hasMyPostBusinessAccount,
            parcelVolumeGreaterThan20: data.parcelVolumeGreaterThan20,
            currentCarrier: data.currentCarrier,
            marketingLists: data.marketingLists,
            hasCreatedJob: data.hasCreatedJob,
            jobCount: data.jobCount,
            lastLocalMileJobCreatedAt: data.lastLocalMileJobCreatedAt,
            localMileTrialsRemaining: data.localMileTrialsRemaining,
            localMileTrialStopped: data.localMileTrialStopped,
            localMileTrialCancelled: data.localMileTrialCancelled,
            trialCancelledAt: data.trialCancelledAt,
            localMileTermsAccepted: data.localMileTermsAccepted,
            localMileTermsAcceptedAt: data.localMileTermsAcceptedAt,
            localMileTnCAcceptedAt: data.localMileTnCAcceptedAt,
            activeJourneys: data.activeJourneys || [],
            parentLeadId: data.parentLeadId,
            multiSiteLocations: data.multiSiteLocations,
            weeklyParcels: data.weeklyParcels,
            prospectPlusId: data.prospectPlusId || data.prospectplusId || data.prospect_plus_id || data.customerEntityId || data.entityId || data.internalid || data.salesRecordInternalId,
            quoteSentAt: data.quoteSentAt,
            signedUpAt: data.signedUpAt,
            scfAcceptedAt: data.scfAcceptedAt,
            tncAcceptedAt: data.tncAcceptedAt,
            termsAcceptedAt: data.termsAcceptedAt,
            emailTermsAcceptedAt: data.emailTermsAcceptedAt,
            tncAcceptedByEmail: data.tncAcceptedByEmail,
            tncSentAt: data.tncSentAt,
            tncSentTo: data.tncSentTo,
            trialStartedAt: data.trialStartedAt,
            isExported: data.isExported || false,
            exportedAt: data.exportedAt,
            exportedBy: data.exportedBy,
            exportedToCompany: data.exportedToCompany,
            exportBatchId: data.exportBatchId,
            exportHistory: data.exportHistory || [],
            lpoPlusStatus: data.lpoPlusStatus,
            lpoPlusProvisionedAt: data.lpoPlusProvisionedAt,
            lpoPlusPasswordResetAt: data.lpoPlusPasswordResetAt,
            defaultPassword: data.defaultPassword,
            isParentLead: data.isParentLead,
            isChildLead: data.isChildLead,
            isLpoLead: data.isLpoLead,
            lpoLeadId: data.lpoLeadId,
            linkedLpoLeadId: data.linkedLpoLeadId,
            lpoLeadName: data.lpoLeadName,
            lpoName: data.lpoName,
            ausPostParentLpoId: data.ausPostParentLpoId,
            parent_lpo_id: data.parent_lpo_id,
            createdParentLeadId: data.createdParentLeadId,
            createdChildLeadIds: data.createdChildLeadIds,
            source: data.source,
            leadSource: data.leadSource,
            linkedFranchiseeIds: data.linkedFranchiseeIds,
            linkedFranchisees: data.linkedFranchisees,
            notUsingLpoPlus: data.notUsingLpoPlus,
            not_using_lpo_plus: data.not_using_lpo_plus,
            franchiseeInternalId: data.franchiseeInternalId,
            pricingNotes: data.pricingNotes || data.pricing_notes || '',
            specialCustomerType: data.specialCustomerType,
            specialBillingRole: data.specialBillingRole,
            linkedSpecialAccountId: data.linkedSpecialAccountId !== undefined && data.linkedSpecialAccountId !== null ? String(data.linkedSpecialAccountId) : undefined,
            linkedSpecialAccountCollection: data.linkedSpecialAccountCollection,
            linkedSpecialAccountName: data.linkedSpecialAccountName,
            specialCustomerGroupId: data.specialCustomerGroupId,
            accountAdminFee: data.accountAdminFee,
            accountAdminFeeNotApplicable: data.accountAdminFeeNotApplicable,
            customerInvoiceTerms: data.customerInvoiceTerms,
            invoiceTerms: data.invoiceTerms,
            maapBankAcctNo: data.maapBankAcctNo || data.maap_bank_acct_no || data.maapBankAccountNo,
            customerPO: data.customerPO || data.customerPo || data.poNumber || data.purchaseOrderNumber,
            customerPo: data.customerPo || data.customerPO || data.poNumber || data.purchaseOrderNumber,
            poNumber: data.poNumber || data.customerPO || data.customerPo || data.purchaseOrderNumber,
            serviceFuelSurcharge: data.serviceFuelSurcharge,
            serviceFuelSurchargeValue: data.serviceFuelSurchargeValue,
            fixedFuelSurcharge: typeof data.fixedFuelSurcharge === 'boolean' ? data.fixedFuelSurcharge : undefined,
            requiresPortalInvoiceSubmission: Boolean(data.requiresPortalInvoiceSubmission),
            invoicePortalUrl: data.invoicePortalUrl || '',
            rtaDisplayName: data.rtaDisplayName || '',
            updateInvoiceDate: Boolean(data.updateInvoiceDate),
            invoiceMethod: data.invoiceMethod || '',
            invoiceConsolidationMethod: data.invoiceConsolidationMethod || '',
            invoiceByEmail: Boolean(data.invoiceByEmail),
            excludeFromBatchPrinting: Boolean(data.excludeFromBatchPrinting),
            excludeFromDebtorCampaign: Boolean(data.excludeFromDebtorCampaign),
            consolidatedInvoices: Boolean(data.consolidatedInvoices),
            nationalAccounts: Boolean(data.nationalAccounts),
            useHosName: Boolean(data.useHosName),
        };

        if (includeSubCollections) {
            const [contacts, activities, emails, notes, transcripts, tasks, appointments, invoices, bucketHistory, companyInsights, additionalAddresses, scfs] = await Promise.all([
                getSubCollection<Contact>('companies', companyId, 'contacts', documentId()),
                getSubCollection<Activity>('companies', companyId, 'activity', 'date'),
                getSubCollection<EmailRecord>('companies', companyId, 'emails', 'sentAt', 'desc'),
                getSubCollection<Note>('companies', companyId, 'notes', 'date'),
                getSubCollection<Transcript>('companies', companyId, 'transcripts', 'date'),
                getSubCollection<Task>('companies', companyId, 'tasks', 'dueDate', 'asc'),
                getSubCollection<Appointment>('companies', companyId, 'appointments', 'duedate'),
                getSubCollection<Invoice>('companies', companyId, 'invoices', 'invoiceDate', 'desc'),
                getSubCollection<any>('companies', companyId, 'bucket_history', 'date', 'desc'),
                getSubCollection<CompanyInsight>('companies', companyId, 'company_insights', 'scannedAt', 'desc'),
                getSubCollection<TaggedAddress>('companies', companyId, 'addresses', documentId()),
                getSubCollection<any>('companies', companyId, 'scfs', documentId())
            ]);

            let finalCompanyContacts = contacts;
            if (contacts.length === 0 && (data.contactName || data.contactEmail || data.contactPhone)) {
                const legacyName = typeof data.contactName === 'string' && data.contactName.trim().toLowerCase() !== 'n/a' ? data.contactName.trim() : '';
                const legacyEmail = typeof data.contactEmail === 'string' && data.contactEmail.trim().toLowerCase() !== 'n/a' ? data.contactEmail.trim() : '';
                const legacyPhone = typeof data.contactPhone === 'string' && data.contactPhone.trim().toLowerCase() !== 'n/a' ? data.contactPhone.trim() : '';
                if (legacyName || legacyEmail || legacyPhone) {
                    finalCompanyContacts = [{
                        id: 'legacy-primary-contact',
                        name: legacyName || 'Primary Contact',
                        email: legacyEmail,
                        phone: legacyPhone,
                        isPrimary: true
                    } as Contact];
                }
            }

            transformedCompany.contacts = finalCompanyContacts;
            transformedCompany.activity = activities;
            transformedCompany.emails = emails;
            transformedCompany.notes = notes;
            transformedCompany.transcripts = transcripts;
            transformedCompany.tasks = tasks;
            transformedCompany.appointments = appointments;
            transformedCompany.invoices = invoices;
            transformedCompany.contactCount = finalCompanyContacts.length;
            transformedCompany.bucketHistory = bucketHistory;
            transformedCompany.companyInsights = companyInsights;
            transformedCompany.additionalAddresses = mergeAdditionalAddresses(
                Array.isArray(data.additionalAddresses) ? data.additionalAddresses : [],
                additionalAddresses
            );
            transformedCompany.scfs = scfs;
        }

        return transformedCompany;
    } catch (error) {
        console.error(`Firebase fetch failed for company ${companyId}:`, error);
        return null;
    }
}

async function getLeadsFromFirebase(options?: { leadId?: string, leadIds?: string[], summary?: boolean, dialerAssigned?: string, franchisee?: string, includeDuplicates?: boolean }): Promise<Lead[]> {
    const { leadId, leadIds, summary = false, dialerAssigned, franchisee, includeDuplicates = false } = options || {};

    if (leadId) {
        const lead = await getLeadFromFirebase(leadId, !summary);
        return lead ? [lead] : [];
    }

    if (leadIds && leadIds.length > 0) {
        const leads = await Promise.all(leadIds.map(id => getLeadFromFirebase(id, !summary)));
        return leads.filter((l): l is Lead => l !== null);
    }

    try {
        let leadsQuery = query(collection(firestore, 'leads'));
        if (dialerAssigned) leadsQuery = query(leadsQuery, where('dialerAssigned', '==', dialerAssigned));
        if (franchisee) leadsQuery = query(leadsQuery, where('franchisee', '==', franchisee));

        const snapshot = await getDocs(leadsQuery);
        const leads = snapshot.docs
            .filter((doc) => !doc.id.startsWith('fran-training-') && (includeDuplicates || !doc.data().isDuplicate))
            .map((doc) => {
                const data = sanitizeData(doc.data() || {});
                let address: Address | undefined;
                if (data.address && typeof data.address === 'object') {
                    address = data.address;
                } else if (data.street || data.city || data.state || data.zip || data.country) {
                    address = {
                        address1: data.address1 || '',
                        street: data.street || '',
                        city: data.city || '',
                        state: data.state || '',
                        zip: data.zip || '',
                        country: data.country || ''
                    };
                }

                return {
                    id: doc.id,
                    internalid: data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.salesRecordInternalId || '')),
                    internalId: data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.salesRecordInternalId || '')),
                    entityId: data['customerEntityId'] || data['entityId'] || '',
                    salesRecordInternalId: data.salesRecordInternalId,
                    companyName: data.companyName || data.company || data.name || data.customerName || 'Unknown Company',
                    status: safeGetStatus(data.customerStatus),
                    customerStatus: normalizeCustomerStatusValue(data.customerStatus, false),
                    statusReason: data.statusReason,
                    profile: `A lead for ${data.companyName}.`,
                    address: address,
                    postalAddress: data.postalAddress,
                    billingAddressType: data.billingAddressType,
                    billingAddress: data.billingAddress,
                    sofLink: data.sofLink,
                    sofDetails: data.sofDetails,
                    latitude: data.latitude,
                    longitude: data.longitude,
                    franchisee: data.franchisee,
                    franchisee_id: data.franchisee_id || data.franchiseeInternalId || data.franchiseeId,
                    potentialFranchisees: data.potentialFranchisees,
                    websiteUrl: data.websiteUrl === 'null' ? undefined : data.websiteUrl,
                    industryCategory: data.industryCategory,
                    industrySubCategory: data.industrySubCategory,
                    salesRepAssigned: data.salesRepAssigned,
                    salesRepAssignedCalendlyLink: data.salesRepAssignedCalendlyLink,
                    dialerAssigned: data.dialerAssigned,
                    assignedToDialerAt: data.assignedToDialerAt,
                    accountManagerAssigned: data.accountManagerAssigned,
                    customerSuccessAssigned: data.customerSuccessAssigned,
                    debtManagementAssigned: data.debtManagementAssigned,
                    fieldRepAssigned: data.fieldRepAssigned,
                    campaign: resolveLeadCampaign(data),
                    customerEmail: data.customerEmail,
                    customerServiceEmail: data.customerServiceEmail,
                    customerPhone: data.customerPhone,
                    abn: data.abn,
                    contactCount: data.contactCount || 0,
                    aiScore: data.aiScore,
                    aiReason: data.aiReason,
                    discoveryData: data.discoveryData,
                    companyDescription: data.companyDescription,
                    // Enrichment Fields (BR - BZ)
                    lodgementEvidence: data.lodgementEvidence || data.discoveryData?.lodgementEvidence,
                    prospectSummary: data.prospectSummary || data.discoveryData?.prospectSummary,
                    shipperEvidence: data.shipperEvidence || data.discoveryData?.shipperEvidence,
                    shopifyDetected: data.shopifyDetected || data.discoveryData?.shopifyDetected,
                    ecommercePlatform: data.ecommercePlatform || data.discoveryData?.ecommercePlatform || data.shopifyDetected || data.discoveryData?.shopifyDetected,
                    xeroDetected: data.xeroDetected || data.discoveryData?.xeroDetected,
                    apRelationship: data.apRelationship || data.discoveryData?.apRelationship,
                    suggestedProduct: data.suggestedProduct || data.discoveryData?.suggestedProduct,
                    suggestedOpener: data.suggestedOpener || data.discoveryData?.suggestedOpener,
                    suggestedPersonalisation: data.suggestedPersonalisation || data.discoveryData?.suggestedPersonalisation,
                    similarSignedCustomers: data.similarSignedCustomers || data.discoveryData?.similarSignedCustomers || [],
                    hasParcelShipping: data.hasParcelShipping ?? data.discoveryData?.hasParcelShipping,
                    hasMultipleBranches: data.hasMultipleBranches ?? data.discoveryData?.hasMultipleBranches,
                    totalBranchCount: data.totalBranchCount || data.discoveryData?.totalBranchCount,
                    branchLocations: data.branchLocations || data.discoveryData?.branchLocations || [],
                    hasPoBox: data.hasPoBox ?? data.discoveryData?.hasPoBox,
                    postalAddresses: data.postalAddresses || data.discoveryData?.postalAddresses || [],
                    hasSeparateEcommerceEntity: data.hasSeparateEcommerceEntity ?? data.discoveryData?.hasSeparateEcommerceEntity,
                    linkedEcommerceEntities: data.linkedEcommerceEntities || data.discoveryData?.linkedEcommerceEntities || [],
                    mainEntityRole: data.mainEntityRole || data.discoveryData?.mainEntityRole,
                    fulfilmentModel: data.fulfilmentModel || data.discoveryData?.fulfilmentModel,
                    isAiEnriched: computeIsAiEnriched(data),
                    enrichedAt: data.enrichedAt || data.discoveryData?.enrichedAt || data.discoveryData?.lastEnriched,
                    enrichedBy: data.enrichedBy || data.discoveryData?.enrichedBy || (computeIsAiEnriched(data) ? 'AI Lead Intelligence' : undefined),
                    decisionMakerName: data.decisionMakerName,
                    decisionMakerTitle: data.decisionMakerTitle,
                    agentReachDossier: data.agentReachDossier || data.discoveryData?.agentReachDossier,
                    decisionMakerCandidates: data.decisionMakerCandidates || data.discoveryData?.decisionMakerCandidates || [],
                    socialIntelligence: data.socialIntelligence || data.discoveryData?.socialIntelligence,
                    leadType: data.leadType,
                    demoCompleted: data.demoCompleted,
                    fieldSales: data.fieldSales,
                    services: normalizeLeadServices(data.services),
                    runSchedule: data.runSchedule,
                    lastProspected: data.lastProspected,
                    dateLeadEntered: data.dateLeadEntered,
                    dateRegistrationSent: data.dateRegistrationSent,
                    registrationSentAt: data.registrationSentAt,
                    localMileRegistrationSentAt: data.localMileRegistrationSentAt,
                    dateLocalmileAccepted: data.dateLocalmileAccepted,
                    localMileAcceptedAt: data.localMileAcceptedAt,
                    customerSource: data.customerSource || data.source || data.leadSource,
                    visitNoteID: data.visitNoteID,
                    netsuiteLeadStatus: data.netsuiteLeadStatus,
                    bucket: data.bucket || (data.fieldSales ? 'field_sales' : (data.accountManagerAssigned ? 'account_manager' : 'account_manager')),
                    inboundDetails: data.inboundDetails,
                    attribution: data.attribution,
                    marketingChannel: data.marketingChannel || data.attribution?.channel,
                    posthogSessionUrl: data.posthogSessionUrl || data.attribution?.posthogSessionUrl || (data.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${data.attribution.posthogSessionId}` : undefined),
                    isDuplicate: data.isDuplicate,
                    ignoreDuplicateWarning: data.ignoreDuplicateWarning,
                    similarLeads: data.similarLeads,
                    hasMyPostBusinessAccount: data.hasMyPostBusinessAccount,
                    parcelVolumeGreaterThan20: data.parcelVolumeGreaterThan20,
                    currentCarrier: data.currentCarrier,
                    marketingLists: data.marketingLists,
                    hasCreatedJob: data.hasCreatedJob,
                    jobCount: data.jobCount,
                    lastLocalMileJobCreatedAt: data.lastLocalMileJobCreatedAt,
                    localMileTrialsRemaining: data.localMileTrialsRemaining,
                    localMileTermsAccepted: data.localMileTermsAccepted,
                    localMileTermsAcceptedAt: data.localMileTermsAcceptedAt,
                    localMileTnCAcceptedAt: data.localMileTnCAcceptedAt,
                    activeJourneys: data.activeJourneys || [],
                    bookingUrlId: data.bookingUrlId,
                    bookingContactId: data.bookingContactId,
                    followUpDate: data.followUpDate,
                    selectedServiceOption: data.selectedServiceOption || data.selectedService || data.interestedIn,
                    inboundPageUrl: data.inboundPageUrl || data.pageUrl || data.pageURL || data.inboundDetails?.landingPage || data.attribution?.landingPage || data.sourcePageUrl,
                    pageURL: data.pageURL || data.inboundPageUrl || data.pageUrl,
                    prospectPlusId: data.prospectPlusId || data.prospectplusId || data.prospect_plus_id || data.customerEntityId || data.entityId || data.internalid || data.salesRecordInternalId,
                    cancellationTheme: data.cancellationTheme,
                    cancellationThemeId: data.cancellationThemeId,
                    cancellationCategory: data.cancellationCategory || data.cancellationWhy,
                    cancellationWhyId: data.cancellationWhyId,
                    cancellationReason: data.cancellationReason,
                    cancellationReasonId: data.cancellationReasonId,
                    cancellationdate: data.cancellationdate || data.cancellationDate,
                    cancellationDate: data.cancellationDate || data.cancellationdate,
                    cancellationProcessedAt: data.cancellationProcessedAt || data.processedAt || data.cancelledAt || data.serviceCancelledOnDate,
                    cancellationProcessedBy: data.cancellationProcessedBy || data.processedBy || data.cancelledBy || data.serviceCancelledBy,
                    cancellationNotes: data.cancellationNotes,
                    cancellationRequested: resolveCancellationRequestedFlag(data),
                    serviceChangeRequested: resolveServiceChangeRequestedFlag(data),
                    scheduledCancellation: data.scheduledCancellation,
                    serviceCancelledOnDate: data.serviceCancelledOnDate,
                    serviceCancelledBy: data.serviceCancelledBy,
                    territoryAudit: data.territoryAudit,
                    pricingNotes: data.pricingNotes || data.pricing_notes || '',
                    specialCustomerType: data.specialCustomerType,
                    specialBillingRole: data.specialBillingRole,
                    linkedSpecialAccountId: data.linkedSpecialAccountId !== undefined && data.linkedSpecialAccountId !== null ? String(data.linkedSpecialAccountId) : undefined,
                    linkedSpecialAccountCollection: data.linkedSpecialAccountCollection,
                    linkedSpecialAccountName: data.linkedSpecialAccountName,
                    specialCustomerGroupId: data.specialCustomerGroupId,
                    accountAdminFee: data.accountAdminFee,
                    accountAdminFeeNotApplicable: data.accountAdminFeeNotApplicable,
                    customerInvoiceTerms: data.customerInvoiceTerms,
                    invoiceTerms: data.invoiceTerms,
                    maapBankAcctNo: data.maapBankAcctNo || data.maap_bank_acct_no || data.maapBankAccountNo,
                    customerPO: data.customerPO || data.customerPo || data.poNumber || data.purchaseOrderNumber,
                    customerPo: data.customerPo || data.customerPO || data.poNumber || data.purchaseOrderNumber,
                    poNumber: data.poNumber || data.customerPO || data.customerPo || data.purchaseOrderNumber,
                    serviceFuelSurcharge: data.serviceFuelSurcharge,
                    serviceFuelSurchargeValue: data.serviceFuelSurchargeValue,
                    fixedFuelSurcharge: typeof data.fixedFuelSurcharge === 'boolean' ? data.fixedFuelSurcharge : undefined,
                    requiresPortalInvoiceSubmission: Boolean(data.requiresPortalInvoiceSubmission),
                    invoicePortalUrl: data.invoicePortalUrl || '',
                    rtaDisplayName: data.rtaDisplayName || '',
                    updateInvoiceDate: Boolean(data.updateInvoiceDate),
                    invoiceMethod: data.invoiceMethod || '',
                    invoiceConsolidationMethod: data.invoiceConsolidationMethod || '',
                    invoiceByEmail: Boolean(data.invoiceByEmail),
                    excludeFromBatchPrinting: Boolean(data.excludeFromBatchPrinting),
                    excludeFromDebtorCampaign: Boolean(data.excludeFromDebtorCampaign),
                    consolidatedInvoices: Boolean(data.consolidatedInvoices),
                    nationalAccounts: Boolean(data.nationalAccounts),
                    useHosName: Boolean(data.useHosName),
                } as Lead;
            });

        if (!summary) {
            const BATCH_SIZE = 15;
            const leadsWithContacts: Lead[] = [];
            for (let i = 0; i < leads.length; i += BATCH_SIZE) {
                const batch = leads.slice(i, i + BATCH_SIZE);
                const batchResults = await Promise.all(
                    batch.map(async (lead) => {
                        try {
                            const contacts = await getSubCollection<Contact>('leads', lead.id, 'contacts', documentId());
                            return { ...lead, contacts, contactCount: contacts.length };
                        } catch (err) {
                            console.warn(`Failed to fetch contacts for lead ${lead.id}:`, err);
                            return lead;
                        }
                    })
                );
                leadsWithContacts.push(...batchResults);
            }
            return leadsWithContacts;
        }

        return leads;
    } catch (error) {
        console.error("Firebase fetch failed:", error);
        return [];
    }
}

function subscribeLeadsFromFirebase(
    callback: (leads: Lead[]) => void,
    options?: { dialerAssigned?: string, franchisee?: string, bucket?: string }
): () => void {
    const { dialerAssigned, franchisee, bucket } = options || {};

    let leadsQuery = query(collection(firestore, 'leads'));
    if (dialerAssigned) leadsQuery = query(leadsQuery, where('dialerAssigned', '==', dialerAssigned));
    if (franchisee) leadsQuery = query(leadsQuery, where('franchisee', '==', franchisee));
    if (bucket) leadsQuery = query(leadsQuery, where('bucket', '==', bucket));

    return onSnapshot(leadsQuery, (snapshot) => {
        const leads = snapshot.docs
            .filter((doc) => !doc.data().isDuplicate)
            .map((doc) => {
                const data = sanitizeData(doc.data() || {});
                let address: Address | undefined;
                if (data.address && typeof data.address === 'object') {
                    address = data.address;
                } else if (data.street || data.city || data.state || data.zip || data.country) {
                    address = {
                        address1: data.address1 || '',
                        street: data.street || '',
                        city: data.city || '',
                        state: data.state || '',
                        zip: data.zip || '',
                        country: data.country || ''
                    };
                }

                return {
                    id: doc.id,
                    internalid: data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.salesRecordInternalId || '')),
                    internalId: data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : (data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : (data.salesRecordInternalId || '')),
                    entityId: data['customerEntityId'] || data['entityId'] || '',
                    salesRecordInternalId: data.salesRecordInternalId,
                    companyName: data.companyName || 'Unknown Company',
                    status: safeGetStatus(data.customerStatus),
                    customerStatus: normalizeCustomerStatusValue(data.customerStatus, false),
                    statusReason: data.statusReason,
                    profile: `A lead for ${data.companyName}.`,
                    address: address,
                    postalAddress: data.postalAddress,
                    sofLink: data.sofLink,
                    sofDetails: data.sofDetails,
                    latitude: data.latitude,
                    longitude: data.longitude,
                    franchisee: data.franchisee,
                    websiteUrl: data.websiteUrl === 'null' ? undefined : data.websiteUrl,
                    industryCategory: data.industryCategory,
                    industrySubCategory: data.industrySubCategory,
                    salesRepAssigned: data.salesRepAssigned,
                    salesRepAssignedCalendlyLink: data.salesRepAssignedCalendlyLink,
                    dialerAssigned: data.dialerAssigned,
                    assignedToDialerAt: data.assignedToDialerAt,
                    accountManagerAssigned: data.accountManagerAssigned,
                    customerSuccessAssigned: data.customerSuccessAssigned,
                    debtManagementAssigned: data.debtManagementAssigned,
                    fieldRepAssigned: data.fieldRepAssigned,
                    campaign: resolveLeadCampaign(data),
                    customerEmail: data.customerEmail,
                    customerServiceEmail: data.customerServiceEmail,
                    customerPhone: data.customerPhone,
                    abn: data.abn,
                    contactCount: data.contactCount || 0,
                    aiScore: data.aiScore,
                    aiReason: data.aiReason,
                    discoveryData: data.discoveryData,
                    companyDescription: data.companyDescription,
                    // Enrichment Fields
                    lodgementEvidence: data.lodgementEvidence || data.discoveryData?.lodgementEvidence,
                    prospectSummary: data.prospectSummary || data.discoveryData?.prospectSummary,
                    shipperEvidence: data.shipperEvidence || data.discoveryData?.shipperEvidence,
                    shopifyDetected: data.shopifyDetected || data.discoveryData?.shopifyDetected,
                    ecommercePlatform: data.ecommercePlatform || data.discoveryData?.ecommercePlatform || data.shopifyDetected || data.discoveryData?.shopifyDetected,
                    xeroDetected: data.xeroDetected || data.discoveryData?.xeroDetected,
                    apRelationship: data.apRelationship || data.discoveryData?.apRelationship,
                    suggestedProduct: data.suggestedProduct || data.discoveryData?.suggestedProduct,
                    suggestedOpener: data.suggestedOpener || data.discoveryData?.suggestedOpener,
                    suggestedPersonalisation: data.suggestedPersonalisation || data.discoveryData?.suggestedPersonalisation,
                    similarSignedCustomers: data.similarSignedCustomers || data.discoveryData?.similarSignedCustomers || [],
                    hasParcelShipping: data.hasParcelShipping ?? data.discoveryData?.hasParcelShipping,
                    hasMultipleBranches: data.hasMultipleBranches ?? data.discoveryData?.hasMultipleBranches,
                    totalBranchCount: data.totalBranchCount || data.discoveryData?.totalBranchCount,
                    branchLocations: data.branchLocations || data.discoveryData?.branchLocations || [],
                    hasPoBox: data.hasPoBox ?? data.discoveryData?.hasPoBox,
                    postalAddresses: data.postalAddresses || data.discoveryData?.postalAddresses || [],
                    hasSeparateEcommerceEntity: data.hasSeparateEcommerceEntity ?? data.discoveryData?.hasSeparateEcommerceEntity,
                    linkedEcommerceEntities: data.linkedEcommerceEntities || data.discoveryData?.linkedEcommerceEntities || [],
                    mainEntityRole: data.mainEntityRole || data.discoveryData?.mainEntityRole,
                    fulfilmentModel: data.fulfilmentModel || data.discoveryData?.fulfilmentModel,
                    isAiEnriched: computeIsAiEnriched(data),
                    enrichedAt: data.enrichedAt || data.discoveryData?.enrichedAt || data.discoveryData?.lastEnriched,
                    enrichedBy: data.enrichedBy || data.discoveryData?.enrichedBy || (computeIsAiEnriched(data) ? 'AI Lead Intelligence' : undefined),
                    decisionMakerName: data.decisionMakerName,
                    decisionMakerTitle: data.decisionMakerTitle,
                    agentReachDossier: data.agentReachDossier || data.discoveryData?.agentReachDossier,
                    decisionMakerCandidates: data.decisionMakerCandidates || data.discoveryData?.decisionMakerCandidates || [],
                    socialIntelligence: data.socialIntelligence || data.discoveryData?.socialIntelligence,
                    leadType: data.leadType,
                    demoCompleted: data.demoCompleted,
                    fieldSales: data.fieldSales,
                    services: normalizeLeadServices(data.services),
                    runSchedule: data.runSchedule,
                    lastProspected: data.lastProspected,
                    dateLeadEntered: data.dateLeadEntered,
                    dateRegistrationSent: data.dateRegistrationSent,
                    registrationSentAt: data.registrationSentAt,
                    localMileRegistrationSentAt: data.localMileRegistrationSentAt,
                    dateLocalmileAccepted: data.dateLocalmileAccepted,
                    localMileAcceptedAt: data.localMileAcceptedAt,
                    customerSource: data.customerSource || data.source,
                    visitNoteID: data.visitNoteID,
                    netsuiteLeadStatus: data.netsuiteLeadStatus,
                    bucket: data.bucket || (data.fieldSales ? 'field_sales' : 'outbound'),
                    inboundDetails: data.inboundDetails,
                    attribution: data.attribution,
                    marketingChannel: data.marketingChannel || data.attribution?.channel,
                    posthogSessionUrl: data.posthogSessionUrl || data.attribution?.posthogSessionUrl || (data.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${data.attribution.posthogSessionId}` : undefined),
                    isDuplicate: data.isDuplicate,
                    ignoreDuplicateWarning: data.ignoreDuplicateWarning,
                    similarLeads: data.similarLeads,
                    hasMyPostBusinessAccount: data.hasMyPostBusinessAccount,
                    parcelVolumeGreaterThan20: data.parcelVolumeGreaterThan20,
                    currentCarrier: data.currentCarrier,
                    marketingLists: data.marketingLists,
                    hasCreatedJob: data.hasCreatedJob,
                    jobCount: data.jobCount,
                    lastLocalMileJobCreatedAt: data.lastLocalMileJobCreatedAt,
                    localMileTrialsRemaining: data.localMileTrialsRemaining,
                    localMileTermsAccepted: data.localMileTermsAccepted,
                    localMileTermsAcceptedAt: data.localMileTermsAcceptedAt,
                    localMileTnCAcceptedAt: data.localMileTnCAcceptedAt,
                    activeJourneys: data.activeJourneys || [],
                    bookingUrlId: data.bookingUrlId,
                    followUpDate: data.followUpDate,
                    selectedServiceOption: data.selectedServiceOption || data.selectedService || data.interestedIn,
                    inboundPageUrl: data.inboundPageUrl || data.pageUrl || data.pageURL || data.inboundDetails?.landingPage || data.attribution?.landingPage || data.sourcePageUrl,
                    pageURL: data.pageURL || data.inboundPageUrl || data.pageUrl,
                    prospectPlusId: data.prospectPlusId || data.prospectplusId || data.prospect_plus_id || data.customerEntityId || data.entityId || data.internalid || data.salesRecordInternalId,
                    cancellationTheme: data.cancellationTheme,
                    cancellationThemeId: data.cancellationThemeId,
                    cancellationCategory: data.cancellationCategory || data.cancellationWhy,
                    cancellationWhyId: data.cancellationWhyId,
                    cancellationReason: data.cancellationReason,
                    cancellationReasonId: data.cancellationReasonId,
                    cancellationdate: data.cancellationdate || data.cancellationDate,
                    cancellationDate: data.cancellationDate || data.cancellationdate,
                    cancellationProcessedAt: data.cancellationProcessedAt || data.processedAt || data.cancelledAt || data.serviceCancelledOnDate,
                    cancellationProcessedBy: data.cancellationProcessedBy || data.processedBy || data.cancelledBy || data.serviceCancelledBy,
                    cancellationNotes: data.cancellationNotes,
                    cancellationRequested: resolveCancellationRequestedFlag(data),
                    serviceChangeRequested: resolveServiceChangeRequestedFlag(data),
                    scheduledCancellation: data.scheduledCancellation,
                    serviceCancelledOnDate: data.serviceCancelledOnDate,
                    serviceCancelledBy: data.serviceCancelledBy,
                    territoryAudit: data.territoryAudit,
                    pricingNotes: data.pricingNotes || data.pricing_notes || '',
                    specialCustomerType: data.specialCustomerType,
                    specialBillingRole: data.specialBillingRole,
                    linkedSpecialAccountId: data.linkedSpecialAccountId !== undefined && data.linkedSpecialAccountId !== null ? String(data.linkedSpecialAccountId) : undefined,
                    linkedSpecialAccountCollection: data.linkedSpecialAccountCollection,
                    linkedSpecialAccountName: data.linkedSpecialAccountName,
                    specialCustomerGroupId: data.specialCustomerGroupId,
                    accountAdminFee: data.accountAdminFee,
                    accountAdminFeeNotApplicable: data.accountAdminFeeNotApplicable,
                    customerInvoiceTerms: data.customerInvoiceTerms,
                    invoiceTerms: data.invoiceTerms,
                    maapBankAcctNo: data.maapBankAcctNo || data.maap_bank_acct_no || data.maapBankAccountNo,
                    customerPO: data.customerPO || data.customerPo || data.poNumber || data.purchaseOrderNumber,
                    customerPo: data.customerPo || data.customerPO || data.poNumber || data.purchaseOrderNumber,
                    poNumber: data.poNumber || data.customerPO || data.customerPo || data.purchaseOrderNumber,
                    serviceFuelSurcharge: data.serviceFuelSurcharge,
                    serviceFuelSurchargeValue: data.serviceFuelSurchargeValue,
                    fixedFuelSurcharge: typeof data.fixedFuelSurcharge === 'boolean' ? data.fixedFuelSurcharge : undefined,
                    requiresPortalInvoiceSubmission: Boolean(data.requiresPortalInvoiceSubmission),
                    invoicePortalUrl: data.invoicePortalUrl || '',
                    rtaDisplayName: data.rtaDisplayName || '',
                    updateInvoiceDate: Boolean(data.updateInvoiceDate),
                    invoiceMethod: data.invoiceMethod || '',
                    invoiceConsolidationMethod: data.invoiceConsolidationMethod || '',
                    invoiceByEmail: Boolean(data.invoiceByEmail),
                    excludeFromBatchPrinting: Boolean(data.excludeFromBatchPrinting),
                    excludeFromDebtorCampaign: Boolean(data.excludeFromDebtorCampaign),
                    consolidatedInvoices: Boolean(data.consolidatedInvoices),
                    nationalAccounts: Boolean(data.nationalAccounts),
                    useHosName: Boolean(data.useHosName),
                } as Lead;
            });
        callback(leads);
    }, (error) => {
        console.error("Firestore onSnapshot subscription failed:", error);
    });
}

async function getCompaniesFromFirebase(options?: { franchisee?: string, skipCoordinateCheck?: boolean }): Promise<Lead[]> {
    const { franchisee, skipCoordinateCheck = false } = options || {};
    try {
        let companiesQuery = query(collection(firestore, 'companies'));
        if (franchisee) companiesQuery = query(companiesQuery, where('franchisee', '==', franchisee));
        const snapshot = await getDocs(companiesQuery);

        return snapshot.docs.map((doc): Lead | null => {
            const rawData = doc.data() || {};
            const lat = parseFloat(rawData.latitude);
            const lng = parseFloat(rawData.longitude);

            if (!skipCoordinateCheck && (isNaN(lat) || isNaN(lng))) return null;

            let address: Address | undefined;
            if (rawData.address && typeof rawData.address === 'object') {
                address = sanitizeData(rawData.address);
            } else if (rawData.street || rawData.city || rawData.state || rawData.zip || rawData.country) {
                address = {
                    address1: rawData.address1,
                    street: rawData.street || '',
                    city: rawData.city || '',
                    state: rawData.state || '',
                    zip: rawData.zip || '',
                    country: rawData.country || ''
                };
            }

            const companyName = rawData.companyName || rawData.company || rawData.name || rawData.customerName || 'Unknown Company';
            const rawStatus = rawData.customerStatus || rawData.status;
            const normalizedStatus = normalizeCustomerStatusValue(rawStatus, true);

            return {
                id: doc.id,
                isCompany: true,
                internalid: rawData.internalid !== undefined && rawData.internalid !== null ? String(rawData.internalid) : (rawData.internalId !== undefined && rawData.internalId !== null ? String(rawData.internalId) : (rawData.salesRecordInternalId || '')),
                internalId: rawData.internalId !== undefined && rawData.internalId !== null ? String(rawData.internalId) : (rawData.internalid !== undefined && rawData.internalid !== null ? String(rawData.internalid) : (rawData.salesRecordInternalId || '')),
                entityId: rawData['customerEntityId'] || rawData['entityId'] || '',
                salesRecordInternalId: rawData.salesRecordInternalId,
                companyName,
                status: safeGetStatus(normalizedStatus),
                customerStatus: normalizedStatus,
                profile: `A company profile for ${companyName}.`,
                address: address,
                postalAddress: sanitizeData(rawData.postalAddress),
                sofLink: rawData.sofLink,
                sofDetails: sanitizeData(rawData.sofDetails),
                latitude: isNaN(lat) ? undefined : lat,
                longitude: isNaN(lng) ? undefined : lng,
                franchisee: rawData.franchisee,
                franchisee_id: rawData.franchisee_id || rawData.franchiseeInternalId || rawData.franchiseeId,
                websiteUrl: rawData.websiteUrl === 'null' ? undefined : rawData.websiteUrl,
                industryCategory: rawData.industryCategory,
                customerEmail: rawData.customerEmail,
                customerServiceEmail: rawData.customerServiceEmail,
                customerPhone: rawData.customerPhone,
                abn: rawData.abn,
                salesRepAssigned: rawData.salesRepAssigned,
                dialerAssigned: rawData.dialerAssigned,
                assignedToDialerAt: sanitizeData(rawData.assignedToDialerAt),
                accountManagerAssigned: rawData.accountManagerAssigned,
                customerSuccessAssigned: rawData.customerSuccessAssigned,
                debtManagementAssigned: rawData.debtManagementAssigned,
                fieldRepAssigned: rawData.fieldRepAssigned,
                campaign: resolveLeadCampaign(rawData),
                fieldSales: rawData.fieldSales,
                services: sanitizeData(rawData.services) || [],
                runSchedule: sanitizeData(rawData.runSchedule),
                ampoRate: rawData.ampoRate,
                pmpoRate: rawData.pmpoRate,
                packageRate: rawData.packageRate,
                lastProspected: sanitizeData(rawData.lastProspected),
                dateLeadEntered: sanitizeData(rawData.dateLeadEntered),
                dateRegistrationSent: sanitizeData(rawData.dateRegistrationSent),
                registrationSentAt: sanitizeData(rawData.registrationSentAt),
                localMileRegistrationSentAt: sanitizeData(rawData.localMileRegistrationSentAt),
                dateLocalmileAccepted: sanitizeData(rawData.dateLocalmileAccepted),
                localMileAcceptedAt: sanitizeData(rawData.localMileAcceptedAt),
                customerSource: rawData.customerSource || rawData.source || rawData.leadSource,
                visitNoteID: rawData.visitNoteID,
                netsuiteLeadStatus: rawData.netsuiteLeadStatus,
                bucket: rawData.bucket || (rawData.fieldSales ? 'field_sales' : 'outbound'),
                inboundDetails: sanitizeData(rawData.inboundDetails),
                attribution: sanitizeData(rawData.attribution),
                marketingChannel: rawData.marketingChannel || rawData.attribution?.channel,
                posthogSessionUrl: rawData.posthogSessionUrl || rawData.attribution?.posthogSessionUrl || (rawData.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${rawData.attribution.posthogSessionId}` : undefined),
                isDuplicate: rawData.isDuplicate,
                ignoreDuplicateWarning: rawData.ignoreDuplicateWarning,
                similarLeads: sanitizeData(rawData.similarLeads),
                hasMyPostBusinessAccount: rawData.hasMyPostBusinessAccount,
                parcelVolumeGreaterThan20: rawData.parcelVolumeGreaterThan20,
                currentCarrier: rawData.currentCarrier,
                marketingLists: sanitizeData(rawData.marketingLists),
                activeJourneys: sanitizeData(rawData.activeJourneys) || [],
                selectedServiceOption: rawData.selectedServiceOption || rawData.selectedService || rawData.interestedIn,
                inboundPageUrl: rawData.inboundPageUrl || rawData.pageUrl || rawData.pageURL || rawData.inboundDetails?.landingPage || rawData.attribution?.landingPage || rawData.sourcePageUrl,
                pageURL: rawData.pageURL || rawData.inboundPageUrl || rawData.pageUrl,
                prospectPlusId: rawData.prospectPlusId || rawData.prospectplusId || rawData.prospect_plus_id || rawData.customerEntityId || rawData.entityId || rawData.internalid || rawData.salesRecordInternalId,
                cancellationTheme: rawData.cancellationTheme,
                cancellationThemeId: rawData.cancellationThemeId,
                cancellationCategory: rawData.cancellationCategory || rawData.cancellationWhy,
                cancellationWhyId: rawData.cancellationWhyId,
                cancellationReason: rawData.cancellationReason,
                cancellationReasonId: rawData.cancellationReasonId,
                cancellationdate: sanitizeData(rawData.cancellationdate || rawData.cancellationDate),
                cancellationDate: sanitizeData(rawData.cancellationDate || rawData.cancellationdate),
                cancellationProcessedAt: sanitizeData(rawData.cancellationProcessedAt || rawData.processedAt || rawData.cancelledAt || rawData.serviceCancelledOnDate),
                cancellationProcessedBy: rawData.cancellationProcessedBy || rawData.processedBy || rawData.cancelledBy || rawData.serviceCancelledBy,
                cancellationNotes: rawData.cancellationNotes,
                serviceCancelledOnDate: sanitizeData(rawData.serviceCancelledOnDate),
                serviceCancelledBy: rawData.serviceCancelledBy,
                territoryAudit: sanitizeData(rawData.territoryAudit),
                specialCustomerType: rawData.specialCustomerType,
                specialBillingRole: rawData.specialBillingRole,
                linkedSpecialAccountId: rawData.linkedSpecialAccountId !== undefined && rawData.linkedSpecialAccountId !== null ? String(rawData.linkedSpecialAccountId) : undefined,
                linkedSpecialAccountCollection: rawData.linkedSpecialAccountCollection,
                linkedSpecialAccountName: rawData.linkedSpecialAccountName,
                specialCustomerGroupId: rawData.specialCustomerGroupId,
                accountAdminFee: rawData.accountAdminFee,
                accountAdminFeeNotApplicable: rawData.accountAdminFeeNotApplicable,
                customerInvoiceTerms: rawData.customerInvoiceTerms,
                invoiceTerms: rawData.invoiceTerms,
                maapBankAcctNo: rawData.maapBankAcctNo || rawData.maap_bank_acct_no || rawData.maapBankAccountNo,
                customerPO: rawData.customerPO || rawData.customerPo || rawData.poNumber || rawData.purchaseOrderNumber,
                customerPo: rawData.customerPo || rawData.customerPO || rawData.poNumber || rawData.purchaseOrderNumber,
                poNumber: rawData.poNumber || rawData.customerPO || rawData.customerPo || rawData.purchaseOrderNumber,
                serviceFuelSurcharge: rawData.serviceFuelSurcharge,
                serviceFuelSurchargeValue: rawData.serviceFuelSurchargeValue,
                fixedFuelSurcharge: typeof rawData.fixedFuelSurcharge === 'boolean' ? rawData.fixedFuelSurcharge : undefined,
                requiresPortalInvoiceSubmission: Boolean(rawData.requiresPortalInvoiceSubmission),
                invoicePortalUrl: rawData.invoicePortalUrl || '',
                rtaDisplayName: rawData.rtaDisplayName || '',
                updateInvoiceDate: Boolean(rawData.updateInvoiceDate),
                invoiceMethod: rawData.invoiceMethod || '',
                invoiceConsolidationMethod: rawData.invoiceConsolidationMethod || '',
                invoiceByEmail: Boolean(rawData.invoiceByEmail),
                excludeFromBatchPrinting: Boolean(rawData.excludeFromBatchPrinting),
                excludeFromDebtorCampaign: Boolean(rawData.excludeFromDebtorCampaign),
                consolidatedInvoices: Boolean(rawData.consolidatedInvoices),
                nationalAccounts: Boolean(rawData.nationalAccounts),
                useHosName: Boolean(rawData.useHosName),
                hasInvoiceTemplate: rawData.hasInvoiceTemplate,
                cancellationRequested: resolveCancellationRequestedFlag(rawData),
                serviceChangeRequested: resolveServiceChangeRequestedFlag(rawData),
                scheduledCancellation: sanitizeData(rawData.scheduledCancellation),
            } as Lead;
        })
            .filter((company): company is Lead => company !== null);
    } catch (error) {
        console.error("Firebase fetch for companies failed:", error);
        return [];
    }
}

async function getArchivedLeads(franchisee?: string): Promise<Lead[]> {
    try {
        const archivedStatusesForQuery: (LeadStatus | 'Signed')[] = ['Lost', 'Qualified', 'Won', 'LPO Review', 'LPO Opportunity', 'Pre Qualified', 'Unqualified', 'Trialing ShipMate', 'Signed', 'LocalMile Pending', 'LocalMile Opportunity', 'Free Trial', 'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'Lost Customer', 'In Qualification', 'Quote Sent', 'Quote Accepted', 'Future Follow-up', 'Appointment Booked', 'LocalMile Trial Stopped', 'ShipMate Trial Stopped'];

        let q = query(collection(firestore, 'leads'), where('customerStatus', 'in', archivedStatusesForQuery));
        if (franchisee) q = query(q, where('franchisee', '==', franchisee));

        const snapshot = await getDocs(q);
        const leads: Lead[] = snapshot.docs.map((doc) => {
            const data = sanitizeData(doc.data() || {});
            return {
                id: doc.id,
                entityId: data['customerEntityId'] || data['entityId'] || '',
                salesRecordInternalId: data.salesRecordInternalId,
                companyName: data.companyName || 'Unknown Company',
                status: safeGetStatus(data.customerStatus),
                customerStatus: data.customerStatus,
                statusReason: data.statusReason,
                profile: `A lead for ${data.companyName}.`,
                address: data.address,
                postalAddress: data.postalAddress,
                sofLink: data.sofLink,
                sofDetails: data.sofDetails,
                franchisee: data.franchisee,
                dialerAssigned: data.dialerAssigned,
                assignedToDialerAt: data.assignedToDialerAt,
                salesRepAssigned: data.salesRepAssigned,
                accountManagerAssigned: data.accountManagerAssigned,
                customerSuccessAssigned: data.customerSuccessAssigned,
                debtManagementAssigned: data.debtManagementAssigned,
                fieldRepAssigned: data.fieldRepAssigned,
                industryCategory: data.industryCategory,
                abn: data.abn,
                discoveryData: data.discoveryData,
                fieldSales: data.fieldSales,
                services: normalizeLeadServices(data.services),
                lastProspected: data.lastProspected,
                dateLeadEntered: data.dateLeadEntered,
                dateRegistrationSent: data.dateRegistrationSent,
                registrationSentAt: data.registrationSentAt,
                localMileRegistrationSentAt: data.localMileRegistrationSentAt,
                dateLocalmileAccepted: data.dateLocalmileAccepted,
                localMileAcceptedAt: data.localMileAcceptedAt,
                customerSource: data.customerSource || data.source,
                visitNoteID: data.visitNoteID,
                bucket: data.bucket || (data.fieldSales ? 'field_sales' : 'outbound'),
                inboundDetails: data.inboundDetails,
                attribution: data.attribution,
                marketingChannel: data.marketingChannel || data.attribution?.channel,
                posthogSessionUrl: data.posthogSessionUrl || data.attribution?.posthogSessionUrl || (data.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${data.attribution.posthogSessionId}` : undefined),
                isDuplicate: data.isDuplicate,
                ignoreDuplicateWarning: data.ignoreDuplicateWarning,
                similarLeads: data.similarLeads,
                hasMyPostBusinessAccount: data.hasMyPostBusinessAccount,
                parcelVolumeGreaterThan20: data.parcelVolumeGreaterThan20,
                currentCarrier: data.currentCarrier,
                marketingLists: data.marketingLists,
                activeJourneys: data.activeJourneys || [],
                selectedServiceOption: data.selectedServiceOption || data.selectedService || data.interestedIn,
                inboundPageUrl: data.inboundPageUrl || data.pageUrl || data.pageURL || data.inboundDetails?.landingPage || data.attribution?.landingPage || data.sourcePageUrl,
                pageURL: data.pageURL || data.inboundPageUrl || data.pageUrl,
            };
        });

        return leads.sort((a, b) => {
            const dateA = a.lastProspected ? new Date(a.lastProspected).getTime() : 0;
            const dateB = b.lastProspected ? new Date(b.lastProspected).getTime() : 0;
            return dateB - dateA;
        });
    } catch (error) {
        console.error("Firebase fetch for archived leads failed:", error);
        return [];
    }
}

async function getAllLeadsForReport(franchisee?: string): Promise<Lead[]> {
    try {
        let leadsQuery = query(collection(firestore, 'leads'));
        if (franchisee) leadsQuery = query(leadsQuery, where('franchisee', '==', franchisee));
        const snapshot = await getDocs(leadsQuery);
        return snapshot.docs.map(doc => {
            const data = sanitizeData(doc.data() || {});
            return {
                id: doc.id,
                entityId: data.entityId || data.customerEntityId || '',
                salesRecordInternalId: data.salesRecordInternalId,
                companyName: data.companyName || 'Unknown Company',
                dialerAssigned: data.dialerAssigned,
                assignedToDialerAt: data.assignedToDialerAt,
                salesRepAssigned: data.salesRepAssigned,
                accountManagerAssigned: data.accountManagerAssigned,
                customerSuccessAssigned: data.customerSuccessAssigned,
                debtManagementAssigned: data.debtManagementAssigned,
                fieldRepAssigned: data.fieldRepAssigned,
                status: safeGetStatus(data.customerStatus),
                customerStatus: data.customerStatus,
                statusReason: data.statusReason,
                profile: data.profile || `A lead for ${data.companyName || 'Unknown Company'}.`,
                address: data.address,
                postalAddress: data.postalAddress,
                sofLink: data.sofLink,
                sofDetails: data.sofDetails,
                abn: data.abn,
                campaign: resolveLeadCampaign(data),
                leadType: data.leadType,
                demoCompleted: data.demoCompleted,
                franchisee: data.franchisee,
                fieldSales: data.fieldSales === true,
                activity: [],
                lastProspected: data.lastProspected,
                dateLeadEntered: data.dateLeadEntered,
                dateRegistrationSent: data.dateRegistrationSent,
                registrationSentAt: data.registrationSentAt,
                localMileRegistrationSentAt: data.localMileRegistrationSentAt,
                dateLocalmileAccepted: data.dateLocalmileAccepted,
                localMileAcceptedAt: data.localMileAcceptedAt,
                customerSource: data.customerSource || data.source,
                visitNoteID: data.visitNoteID,
                netsuiteLeadStatus: data.netsuiteLeadStatus,
                bucket: data.bucket || (data.fieldSales ? 'field_sales' : 'outbound'),
                inboundDetails: data.inboundDetails,
                attribution: data.attribution,
                marketingChannel: data.marketingChannel || data.attribution?.channel,
                posthogSessionUrl: data.posthogSessionUrl || data.attribution?.posthogSessionUrl || (data.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${data.attribution.posthogSessionId}` : undefined),
                isDuplicate: data.isDuplicate,
                ignoreDuplicateWarning: data.ignoreDuplicateWarning,
                similarLeads: data.similarLeads,
                hasMyPostBusinessAccount: data.hasMyPostBusinessAccount,
                parcelVolumeGreaterThan20: data.parcelVolumeGreaterThan20,
                currentCarrier: data.currentCarrier,
                marketingLists: data.marketingLists,
                activeJourneys: data.activeJourneys || [],
                selectedServiceOption: data.selectedServiceOption || data.selectedService || data.interestedIn,
                inboundPageUrl: data.inboundPageUrl || data.pageUrl || data.pageURL || data.inboundDetails?.landingPage || data.attribution?.landingPage || data.sourcePageUrl,
                pageURL: data.pageURL || data.inboundPageUrl || data.pageUrl,
            } as Lead;
        });
    } catch (error) {
        console.error("Failed to fetch leads for report:", error);
        return [];
    }
}

async function getSubCollection<T>(
    parentCollection: string,
    docId: string,
    subCollectionName: string,
    orderByField: string | FieldPath,
    orderDirection: 'asc' | 'desc' = 'desc'
): Promise<T[]> {
    try {
        const ref = collection(firestore, parentCollection, docId, subCollectionName);
        const snapshot = await getDocs(ref);
        const items = snapshot.docs.map(doc => {
            const data = sanitizeData(doc.data() || {});
            if (subCollectionName === 'invoices') {
                const rawType = String(data.invoiceType || data.type || data.invoice_type || '').trim();
                const lowerType = rawType.toLowerCase();
                if (
                    !rawType ||
                    rawType === '- None -' ||
                    lowerType === 'service invoice' ||
                    lowerType === 'serivce invoice' ||
                    lowerType === 'serivce' ||
                    lowerType === 'standard service'
                ) {
                    data.invoiceType = 'Service';
                }
            }
            return { id: doc.id, ...data } as T;
        });

        if (orderByField) {
            const field = typeof orderByField === 'string' ? orderByField : 'id';
            items.sort((a: any, b: any) => {
                const valA = a[field];
                const valB = b[field];
                if (valA === undefined || valA === null) return 1;
                if (valB === undefined || valB === null) return -1;
                if (valA < valB) return orderDirection === 'asc' ? -1 : 1;
                if (valA > valB) return orderDirection === 'asc' ? 1 : -1;
                return 0;
            });
        }
        return items;
    } catch (error) {
        console.error(`Error in getSubCollection for ${parentCollection}/${docId}/${subCollectionName}:`, error);
        return [];
    }
}

async function getAllCallActivities(startDate?: string, endDate?: string): Promise<any[]> {
    try {
        let q = query(
            collectionGroup(firestore, 'activity'),
            where('type', '==', 'Call')
        );

        const startMs = startDate ? new Date(startDate).getTime() : null;
        const endMs = endDate ? new Date(endDate).getTime() : null;

        if (startDate && startMs !== null && !isNaN(startMs)) {
            const expandedStart = new Date(startMs - 14 * 60 * 60 * 1000).toISOString();
            q = query(q, where('date', '>=', expandedStart));
        }
        if (endDate && endMs !== null && !isNaN(endMs)) {
            // Historical activities logged via getSydneyISOString() have '+11:00' / '+10:00' offsets,
            // which sort lexicographically after UTC 'Z' strings for afternoon calls.
            // Expand the Firestore query window by 14h and filter by exact timestamp in memory.
            const expandedEnd = new Date(endMs + 14 * 60 * 60 * 1000).toISOString();
            q = query(q, where('date', '<=', expandedEnd));
        }

        q = query(q, orderBy('date', 'desc'));

        let activitySnapshot;
        try {
            activitySnapshot = await getDocs(q);
        } catch (idxError: any) {
            console.warn('[getAllCallActivities] Query with index failed, falling back to client-side date filter:', idxError.message);
            // Fallback in case index is still building or not present: query type='Call' and filter date in memory
            const fallbackQuery = query(collectionGroup(firestore, 'activity'), where('type', '==', 'Call'));
            const fallbackSnap = await getDocs(fallbackQuery);
            activitySnapshot = { docs: fallbackSnap.docs };
        }

        const callActivityDocs = activitySnapshot.docs.filter(doc => {
            const data = doc.data() as Activity;
            if (!data.date) return false;
            const callMs = new Date(data.date).getTime();
            if (isNaN(callMs)) return false;
            if (startMs !== null && !isNaN(startMs) && callMs < startMs) return false;
            if (endMs !== null && !isNaN(endMs) && callMs > endMs) return false;
            return true;
        });
        if (callActivityDocs.length === 0) return [];

        const franchiseeIdSet = new Set(
            callActivityDocs
                .filter(doc => doc.ref.parent.parent?.parent?.id === 'franchisees')
                .map(doc => doc.ref.parent.parent!.id)
        );
        const leadIds = [...new Set(callActivityDocs.filter(doc => doc.ref.parent.parent?.parent?.id !== 'franchisees').map(doc => doc.ref.parent.parent!.id))];
        const franchiseeIds = [...franchiseeIdSet];
        const companyIdSet = new Set(
            callActivityDocs
                .filter(doc => doc.ref.parent.parent?.parent?.id === 'companies')
                .map(doc => doc.ref.parent.parent!.id)
        );
        const leadsData: Record<string, Lead> = {};
        const franchiseesData: Record<string, any> = {};

        // Fetch from franchisees collection for franchisee-only calls
        if (franchiseeIds.length > 0) {
            for (let i = 0; i < franchiseeIds.length; i += 30) {
                const chunk = franchiseeIds.slice(i, i + 30);
                const franQuery = query(collection(firestore, 'franchisees'), where(documentId(), 'in', chunk));
                const franSnapshot = await getDocs(franQuery);
                franSnapshot.forEach(docSnap => {
                    franchiseesData[docSnap.id] = sanitizeData(docSnap.data());
                });
            }
        }

        // Fetch from companies collection first for known company IDs
        const knownCompanyIds = leadIds.filter(id => companyIdSet.has(id));
        if (knownCompanyIds.length > 0) {
            for (let i = 0; i < knownCompanyIds.length; i += 30) {
                const chunk = knownCompanyIds.slice(i, i + 30);
                const companiesQuery = query(collection(firestore, 'companies'), where(documentId(), 'in', chunk));
                const companiesSnapshot = await getDocs(companiesQuery);
                companiesSnapshot.forEach(doc => {
                    leadsData[doc.id] = { ...(sanitizeData(doc.data()) as Lead), isCompany: true };
                });
            }
        }

        // Fetch from leads collection for remaining IDs
        const remainingForLeads = leadIds.filter(id => !leadsData[id]);
        for (let i = 0; i < remainingForLeads.length; i += 30) {
            const chunk = remainingForLeads.slice(i, i + 30);
            const leadsQuery = query(collection(firestore, 'leads'), where(documentId(), 'in', chunk));
            const leadsSnapshot = await getDocs(leadsQuery);
            leadsSnapshot.forEach(doc => {
                leadsData[doc.id] = sanitizeData(doc.data()) as Lead;
            });
        }

        // Fetch from companies collection for any still-missing IDs
        const missingIds = leadIds.filter(id => !leadsData[id]);
        if (missingIds.length > 0) {
            for (let i = 0; i < missingIds.length; i += 30) {
                const chunk = missingIds.slice(i, i + 30);
                const companiesQuery = query(collection(firestore, 'companies'), where(documentId(), 'in', chunk));
                const companiesSnapshot = await getDocs(companiesQuery);
                companiesSnapshot.forEach(doc => {
                    leadsData[doc.id] = { ...(sanitizeData(doc.data()) as Lead), isCompany: true };
                    companyIdSet.add(doc.id);
                });
            }
        }

        // Fetch bucket history and activities for each lead/company in parallel
        const bucketHistories: Record<string, any[]> = {};
        const leadActivities: Record<string, any[]> = {};
        await Promise.all(leadIds.map(async (leadId) => {
            bucketHistories[leadId] = [];
            leadActivities[leadId] = [];
            const isComp = companyIdSet.has(leadId) || Boolean(leadsData[leadId]?.isCompany);
            const primaryCol = isComp ? 'companies' : 'leads';
            const secondaryCol = isComp ? 'leads' : 'companies';

            // Bucket history fetch
            try {
                let historySnap = await getDocs(query(
                    collection(firestore, primaryCol, leadId, 'bucket_history')
                ));
                if (historySnap.empty) {
                    historySnap = await getDocs(query(
                        collection(firestore, secondaryCol, leadId, 'bucket_history')
                    ));
                }
                historySnap.forEach(doc => {
                    bucketHistories[leadId].push(sanitizeData(doc.data()));
                });
            } catch (err) {
                // Ignore
            }

            // Lead/company activity subcollection fetch (collection name is 'activity')
            try {
                let activitySnap = await getDocs(query(
                    collection(firestore, primaryCol, leadId, 'activity')
                ));
                if (activitySnap.empty) {
                    activitySnap = await getDocs(query(
                        collection(firestore, secondaryCol, leadId, 'activity')
                    ));
                }
                activitySnap.forEach(doc => {
                    leadActivities[leadId].push(sanitizeData(doc.data()));
                });
            } catch (err) {
                // Ignore
            }
        }));

        const rawCalls = callActivityDocs.map(activityDoc => {
            const activityData = sanitizeData(activityDoc.data()) as Activity;
            const parentCol = activityDoc.ref.parent.parent?.parent?.id;
            const parentId = activityDoc.ref.parent.parent?.id;
            if (!parentId) return null;

            if (parentCol === 'franchisees') {
                const fran = franchiseesData[parentId];
                const franName = activityData.franchiseeName || fran?.name || fran?.mainContact || `Franchisee ${parentId}`;
                return {
                    ...activityData,
                    id: activityDoc.id,
                    leadId: parentId,
                    entityType: 'franchisee' as const,
                    isCompany: false,
                    isFranchiseeCall: true,
                    callTargetType: activityData.callTargetType || 'franchisee',
                    franchiseeId: activityData.franchiseeId || parentId,
                    franchiseeName: franName,
                    prospectPlusId: fran?.internalId || parentId,
                    leadName: franName,
                    leadStatus: 'Franchisee' as LeadStatus,
                    dialerAssigned: activityData.author || fran?.salesRepAssigned || 'Unassigned',
                    accountManagerAssigned: fran?.salesRepAssigned || 'Unassigned',
                    leadBucket: 'franchisee',
                };
            }

            const leadId = parentId;
            if (!leadsData[leadId]) return null;

            const isComp = companyIdSet.has(leadId) || Boolean(leadsData[leadId]?.isCompany);
            const rawDocStatus = String(leadsData[leadId].customerStatus || leadsData[leadId].status || '').trim();
            const isLostCustomerStatus = rawDocStatus === 'Lost Customer' || rawDocStatus === 'Lost';
            const isSignedCustomer =
                !isLostCustomerStatus &&
                (isComp ||
                    rawDocStatus === 'Signed' ||
                    rawDocStatus === 'Won' ||
                    rawDocStatus === 'Customer' ||
                    rawDocStatus === 'Signed Customer' ||
                    rawDocStatus === 'Cancellation Requested' ||
                    rawDocStatus === 'Service Change Requested' ||
                    rawDocStatus === 'Cancellation Pending' ||
                    Boolean((leadsData[leadId] as any).cancellationRequested) ||
                    Boolean((leadsData[leadId] as any).serviceChangeRequested));

            const normalizeTimelineStatus = (st: string): LeadStatus | null => {
                const s = st.trim();
                if (
                    s === 'Cancellation Requested' ||
                    s === 'Service Change Requested' ||
                    s === 'Cancellation Pending'
                ) {
                    return null;
                }
                if (s === 'Signed' || s === 'Won' || s === 'Customer' || s === 'Signed Customer') {
                    return 'Signed' as unknown as LeadStatus;
                }
                return s as LeadStatus;
            };

            const currentStatus: LeadStatus = isSignedCustomer
                ? ('Signed' as unknown as LeadStatus)
                : ((normalizeCustomerStatusValue(rawDocStatus, isComp) || 'New') as LeadStatus);

            const history = bucketHistories[leadId] || [];
            const transitions = history
                .filter((h: any) => h.date && new Date(h.date).getTime() > new Date(activityData.date).getTime())
                .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());

            const nextTransition = transitions[0];

            // Resolve status transitions
            const activities = leadActivities[leadId] || [];
            const statusChanges = activities
                .map(act => {
                    if (!act.notes) return null;
                    const match = act.notes.match(/Status changed to ([^(.\n]+)/);
                    if (!match || !match[1]) return null;
                    const normalized = normalizeTimelineStatus(match[1]);
                    return normalized ? { status: normalized, date: act.date } : null;
                })
                .filter((a): a is { status: LeadStatus; date: string } => a !== null)
                .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

            const timeline: { status: LeadStatus; date: Date }[] = [];
            const enteredDate = new Date(leadsData[leadId].dateLeadEntered || activityData.date);
            const initialStatus: LeadStatus = (isSignedCustomer && statusChanges.length === 0)
                ? ('Signed' as unknown as LeadStatus)
                : 'New';
            timeline.push({ status: initialStatus, date: enteredDate });

            statusChanges.forEach(sc => {
                if (timeline.length === 0 || timeline[timeline.length - 1].status !== sc.status) {
                    timeline.push({ status: sc.status, date: new Date(sc.date) });
                }
            });
            if (timeline.length === 0 || timeline[timeline.length - 1].status !== currentStatus) {
                timeline.push({ status: currentStatus, date: new Date() });
            }

            let statusAtCall: LeadStatus = initialStatus;
            const callTime = new Date(activityData.date).getTime();
            for (let i = 0; i < timeline.length; i++) {
                if (timeline[i].date.getTime() <= callTime) {
                    statusAtCall = timeline[i].status;
                } else {
                    break;
                }
            }

            let nextStatus: LeadStatus | undefined = undefined;
            for (let i = 0; i < timeline.length; i++) {
                if (timeline[i].date.getTime() > callTime) {
                    if (timeline[i].status !== statusAtCall) {
                        nextStatus = timeline[i].status;
                        break;
                    }
                }
            }

            const sortedHistory = [...history].sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
            let bucketAtCall = '';
            const pastTransitions = sortedHistory.filter((h: any) => h.date && new Date(h.date).getTime() <= callTime);
            if (pastTransitions.length > 0) {
                bucketAtCall = pastTransitions[pastTransitions.length - 1].newBucket;
            } else if (sortedHistory.length > 0) {
                bucketAtCall = sortedHistory[0].oldBucket;
            } else {
                bucketAtCall = leadsData[leadId].bucket || (leadsData[leadId].fieldSales ? 'field_sales' : (isComp ? 'customer_success' : 'outbound'));
            }
            if (!bucketAtCall) {
                bucketAtCall = leadsData[leadId].bucket || (leadsData[leadId].fieldSales ? 'field_sales' : (isComp ? 'customer_success' : 'outbound'));
            }

            return {
                ...activityData,
                id: activityDoc.id,
                leadId: leadId,
                isCompany: isComp,
                prospectPlusId: leadsData[leadId].prospectPlusId || leadId,
                leadName: leadsData[leadId].companyName || 'Unknown Lead',
                leadStatus: currentStatus,
                dialerAssigned: leadsData[leadId].dialerAssigned || 'Unassigned',
                accountManagerAssigned: leadsData[leadId].accountManagerAssigned || 'Unassigned',
                leadBucket: bucketAtCall,
                movedFromBucket: nextTransition ? nextTransition.oldBucket : undefined,
                movedToBucket: nextTransition ? nextTransition.newBucket : undefined,
                movedFromStatus: nextStatus ? statusAtCall : undefined,
                movedToStatus: nextStatus,
            };
        }).filter((call): call is any => call !== null);

        const finalCalls: any[] = [];
        const callsByLead: Record<string, any[]> = {};
        rawCalls.forEach(c => {
            if (!callsByLead[c.leadId]) callsByLead[c.leadId] = [];
            callsByLead[c.leadId].push(c);
        });

        Object.values(callsByLead).forEach(leadCalls => {
            const outcomes = leadCalls.filter(c => (c.notes && c.notes.includes('Outcome: ')) || c.callId);
            const attempts = leadCalls.filter(
                c =>
                    !c.callId &&
                    !(c.notes && c.notes.includes('Outcome: ')) &&
                    ((c.notes && c.notes.includes('Initiated call')) ||
                        c.aircallStatus === 'initiated' ||
                        c.telephonyStatus === 'initiated')
            );
            finalCalls.push(...outcomes);
            attempts.forEach(attempt => {
                const attemptTime = new Date(attempt.date).getTime();
                const matched = outcomes.some(outcome => Math.abs(new Date(outcome.date).getTime() - attemptTime) < 5 * 60 * 1000);
                if (!matched) finalCalls.push(attempt);
            });
        });

        return finalCalls.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (error) {
        console.error('Failed to fetch call activities:', error);
        throw new Error('Failed to fetch call activities.');
    }
}

async function getAllActivities(checkInOnly = false): Promise<Array<Activity & { leadId: string }>> {
    try {
        const activitiesSnapshot = await getDocs(collectionGroup(firestore, 'activity'));
        let allActivities = activitiesSnapshot.docs.map(doc => {
            const activityData = sanitizeData(doc.data()) as Activity;
            return { ...activityData, id: doc.id, leadId: doc.ref.parent.parent!.id };
        });
        if (checkInOnly) allActivities = allActivities.filter(a => a.notes === 'Checked in at location via map.');
        return allActivities.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (error) {
        return [];
    }
}

async function getUserActivitiesForPeriod(displayName: string, startDate: string): Promise<Activity[]> {
    try {
        const q = query(collectionGroup(firestore, 'activity'), where('author', '==', displayName));
        const snapshot = await getDocs(q);
        return snapshot.docs
            .map(doc => ({ ...sanitizeData(doc.data()), id: doc.id, leadId: doc.ref.parent.parent!.id } as Activity))
            .filter(a => a.date >= startDate);
    } catch (error) {
        return [];
    }
}

async function getAllTranscripts(): Promise<Transcript[]> {
    try {
        const [transcriptsSnap, unassignedSnap] = await Promise.all([
            getDocs(collectionGroup(firestore, 'transcripts')),
            getDocs(collection(firestore, 'unassigned_calls')).catch(() => null),
        ]);

        const seenCallIds = new Set<string>();
        const results: Transcript[] = [];

        for (const docSnap of transcriptsSnap.docs) {
            const data = sanitizeData(docSnap.data());
            const parentDoc = docSnap.ref.parent.parent;
            const sourceCollection = parentDoc?.parent?.id;
            const sourceRecordId = parentDoc?.id;
            if (data.callId) {
                seenCallIds.add(String(data.callId));
            }
            results.push({
                ...data,
                id: docSnap.id,
                ...(sourceCollection ? { sourceCollection } : {}),
                ...(sourceRecordId ? { sourceRecordId } : {}),
            } as Transcript);
        }

        if (unassignedSnap) {
            for (const docSnap of unassignedSnap.docs) {
                const data = sanitizeData(docSnap.data());
                const rawContent = data.transcriptContent || data.transcriptText || data.transcript;
                if (typeof rawContent !== 'string' || rawContent.trim().length === 0) continue;
                const callId = data.callId ? String(data.callId) : docSnap.id;
                if (seenCallIds.has(callId)) continue;
                seenCallIds.add(callId);

                results.push({
                    id: `unassigned_${docSnap.id}`,
                    callId,
                    date: data.date || data.createdAt || new Date().toISOString(),
                    author: data.author || 'Unassigned',
                    content: rawContent,
                    analysis: data.transcriptAnalysis || data.analysis,
                    phoneNumber: data.phoneNumber,
                    recordingUrl: data.recordingUrl,
                    telephonyProvider: data.telephonyProvider,
                    eightByEightRecordingObjectId: data.eightByEightRecordingObjectId,
                    eightByEightStorageRegion: data.eightByEightStorageRegion,
                    sourceCollection: 'unassigned_calls',
                    sourceRecordId: docSnap.id,
                });
            }
        }

        return results.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } catch (error) {
        return [];
    }
}

async function getAllAppointments(startDate?: string, endDate?: string): Promise<Array<Appointment & { leadId: string; leadName: string; dialerAssigned?: string; leadStatus: LeadStatus; discoveryData?: DiscoveryData }>> {
    try {
        const apptQuery = query(collectionGroup(firestore, 'appointments'));
        const appointmentsSnapshot = await getDocs(apptQuery);
        let filteredDocs = appointmentsSnapshot.docs;

        if (startDate || endDate) {
            const start = startDate ? new Date(startDate).getTime() : -Infinity;
            const end = endDate ? new Date(endDate).getTime() : Infinity;
            filteredDocs = filteredDocs.filter(doc => {
                const data = doc.data();
                const dateStr = data.date || data.duedate || data.appointmentDate || data.createdAt;
                if (!dateStr) return true;
                const time = new Date(dateStr).getTime();
                if (isNaN(time)) return true;
                return time >= start && time <= end;
            });
        }

        const leadIds = [...new Set(filteredDocs.map(doc => doc.ref.parent.parent!.id))];
        if (leadIds.length === 0) return [];

        const leadsData: Record<string, Lead> = {};
        const leadsChunks: string[][] = [];
        for (let i = 0; i < leadIds.length; i += 30) {
            leadsChunks.push(leadIds.slice(i, i + 30));
        }
        const leadsSnapshots = await Promise.all(
            leadsChunks.map(chunk => getDocs(query(collection(firestore, 'leads'), where(documentId(), 'in', chunk))))
        );
        leadsSnapshots.forEach(snap => {
            snap.forEach(doc => { leadsData[doc.id] = sanitizeData(doc.data()) as Lead; });
        });

        const missingIds = leadIds.filter(id => !leadsData[id]);
        if (missingIds.length > 0) {
            const compChunks: string[][] = [];
            for (let i = 0; i < missingIds.length; i += 30) {
                compChunks.push(missingIds.slice(i, i + 30));
            }
            const compSnapshots = await Promise.all(
                compChunks.map(chunk => getDocs(query(collection(firestore, 'companies'), where(documentId(), 'in', chunk))))
            );
            compSnapshots.forEach(snap => {
                snap.forEach(doc => { leadsData[doc.id] = sanitizeData(doc.data()) as Lead; });
            });
        }

        return filteredDocs.map(doc => {
            const data = sanitizeData(doc.data()) as any;
            const leadId = doc.ref.parent.parent!.id;
            const lead = leadsData[leadId];
            return {
                ...data,
                id: doc.id,
                leadId,
                prospectPlusId: lead?.prospectPlusId || leadId,
                leadName: (data.isTraining || data.type === 'Teams Training Session')
                    ? (data.leadName || 'Prospect+ Training x Aleyna')
                    : (lead?.companyName || (data.leadName && data.leadName !== 'Unknown Lead' ? data.leadName : 'Prospect+ Training x Aleyna')),
                dialerAssigned: lead?.dialerAssigned,
                leadStatus: (lead?.customerStatus || lead?.status) as LeadStatus,
                discoveryData: lead?.discoveryData,
            };
        }).filter(a => !!a.leadId).sort((a, b) => new Date(a.duedate).getTime() - new Date(b.duedate).getTime());
    } catch (error) {
        return [];
    }
}

async function addContactToLead(leadId: string, contact: Omit<Contact, 'id'>, collectionName: 'leads' | 'companies' = 'leads'): Promise<string> {
    try {
        if (contact.email?.trim()) {
            try {
                const nsRes = await sendContactToNetSuite({
                    leadId,
                    contact,
                    collectionName,
                });
                if (nsRes.success && nsRes.contactId) {
                    await logActivity(leadId, { type: 'Update', notes: `New contact added: ${contact.name}${contact.isPrimary ? ' (Primary Contact)' : ''}` }, collectionName);
                    return nsRes.contactId;
                }
            } catch (nsErr) {
                console.warn(`[addContactToLead] NetSuite contact creation failed for ${collectionName}/${leadId}, falling back to local Firestore:`, nsErr);
            }
        }

        if (contact.isPrimary) {
            const contactsRef = collection(firestore, collectionName, leadId, 'contacts');
            const q = query(contactsRef, where('isPrimary', '==', true));
            const snap = await getDocs(q);
            const batch = writeBatch(firestore);
            snap.docs.forEach(docSnap => {
                batch.update(docSnap.ref, { isPrimary: false });
            });
            await batch.commit();
        }

        const contactsRef = collection(firestore, collectionName, leadId, 'contacts');
        const docRef = await addDoc(contactsRef, prepareForFirestore({ ...contact, syncedWithNetSuite: false }));

        await logActivity(leadId, { type: 'Update', notes: `New contact added: ${contact.name}${contact.isPrimary ? ' (Primary Contact)' : ''}` }, collectionName);
        const parentRef = doc(firestore, collectionName, leadId);
        const parentDoc = await getDoc(parentRef);
        await updateDoc(parentRef, { contactCount: (parentDoc.data()?.contactCount || 0) + 1 });

        return docRef.id;
    } catch (error) {
        console.error(`Failed to add contact to ${collectionName}/${leadId}:`, error);
        throw new Error('Failed to add contact');
    }
}

async function updateLeadSalesRep(leadId: string, salesRep: string | null, calendlyLink: string | null): Promise<void> {
    try {
        await updateDoc(doc(firestore, 'leads', leadId), { salesRepAssigned: salesRep, salesRepAssignedCalendlyLink: calendlyLink });
        await logActivity(leadId, { type: 'Update', notes: salesRep ? `Lead assigned to sales rep ${salesRep}` : `Lead unassigned` });
    } catch (error) {
        throw new Error('Failed to update sales rep');
    }
}

async function updateLeadDialerRep(leadId: string, dialerRep: string | null, isInbound: boolean = false): Promise<void> {
    try {
        const updateField = isInbound ? 'salesRepAssigned' : 'dialerAssigned';
        const now = new Date().toISOString();
        const updateData: any = { [updateField]: dialerRep === null ? deleteField() : dialerRep };
        if (!isInbound && dialerRep !== null) {
            updateData.assignedToDialerAt = now;
        }
        await updateDoc(doc(firestore, 'leads', leadId), updateData);
        await logActivity(leadId, { type: 'Update', notes: dialerRep ? `Lead assigned to ${isInbound ? 'sales rep' : 'dialer'} ${dialerRep}` : `Lead unassigned` });
    } catch (error) {
        throw new Error(`Failed to update ${isInbound ? 'sales rep' : 'dialer'}`);
    }
}

async function updateLeadAccountManager(leadId: string, accountManager: string | null): Promise<void> {
    try {
        const colName = await getLeadOrCompanyCollection(leadId);
        const leadRef = doc(firestore, colName, leadId);
        const updateData: any = {
            accountManagerAssigned: (!accountManager || accountManager === 'Unassigned' || accountManager === 'none') ? deleteField() : accountManager,
            updatedAt: new Date().toISOString()
        };
        await updateDoc(leadRef, updateData);
        await logActivity(leadId, {
            type: 'Update',
            notes: accountManager && accountManager !== 'Unassigned' && accountManager !== 'none'
                ? `Account Manager updated to ${accountManager}`
                : `Account Manager unassigned`
        });
    } catch (error) {
        console.error(`Failed to update Account Manager for ${leadId}:`, error);
        throw new Error('Failed to update Account Manager');
    }
}

async function updateLeadAvatar(leadId: string, avatarUrl: string): Promise<void> {
    try {
        await updateDoc(doc(firestore, 'leads', leadId), { avatarUrl });
        await logActivity(leadId, { type: 'Update', notes: `Lead avatar updated.` });
    } catch (error) {
        throw new Error('Failed to update avatar');
    }
}

async function updateLeadStatus(
    leadId: string,
    status: LeadStatus,
    reason?: string,
    options?: { source?: string; isDataManagement?: boolean; author?: string; authorEmail?: string; authorUid?: string }
): Promise<void> {
    try {
        const auth = getAuth(app);
        const currentUser = auth.currentUser;
        const resolvedAuthorName = options?.author || currentUser?.displayName || '';
        const resolvedAuthorEmail = options?.authorEmail || currentUser?.email || '';
        const resolvedAuthorUid = options?.authorUid || currentUser?.uid || '';

        const updates: any = { customerStatus: status, statusReason: reason || '' };
        const now = new Date().toISOString();
        const colName = await getLeadOrCompanyCollection(leadId);
        const leadRef = doc(firestore, colName, leadId);
        let leadSnap = await getDoc(leadRef);
        if (!leadSnap.exists() && colName === 'companies') {
            const altRef = doc(firestore, 'leads', leadId);
            const altSnap = await getDoc(altRef);
            if (altSnap.exists()) leadSnap = altSnap;
        }
        const leadData = leadSnap.exists() ? leadSnap.data() : {};
        const currentBucket = leadData?.bucket || (leadData?.fieldSales ? 'field_sales' : 'outbound');

        if (status === 'Quote Sent') {
            updates.quoteSentAt = now;
        } else if (status === 'Won' || (status as string) === 'Signed') {
            updates.signedUpAt = now;
            if (resolvedAuthorName) updates.convertedBy = resolvedAuthorName;
            if (resolvedAuthorEmail) updates.convertedByEmail = resolvedAuthorEmail;
            if (resolvedAuthorUid) updates.convertedByUid = resolvedAuthorUid;
        } else if (['Trialing ShipMate', 'Trialing LocalMile', 'Free Trial'].includes(status)) {
            updates.trialStartedAt = now;
        } else if (status === 'LocalMile Opportunity') {
            updates.trialStartedAt = now;
            if (currentBucket !== 'outbound') {
                updates.bucket = 'account_manager';
            }
        } else if (status === 'LocalMile Pending') {
            updates.bucket = 'account_manager';
        } else if (status === 'Lost' || status === 'Lost Customer' || String(status).toLowerCase().includes('lost')) {
            updates.cancellationProcessedAt = now;
            if (resolvedAuthorName) updates.cancellationProcessedBy = resolvedAuthorName;
        }
        await updateDoc(leadRef, updates);

        // Synchronize status across LPO Parent and Child leads hierarchy (Strictly for LPO Network bucket / LPO leads)
        const isLpoLeadProcess = Boolean(
            leadData?.bucket === 'lpo_network' ||
            (leadData?.bucket as string)?.toLowerCase() === 'lpo_network' ||
            leadData?.bucket === 'LPO Network' ||
            leadData?.source === 'LPO Lead Conversion' ||
            leadData?.leadSource === 'LPO Expressions of Interest' ||
            leadData?.lpoLeadId ||
            leadData?.linkedLpoLeadId
        );

        const isChildLeadOrCompany = Boolean(
            leadData?.isChildLead ||
            (leadData?.parentLeadId && leadData?.parentLeadId !== leadId)
        );
        const isLostStatus = isLostLeadStatus(status) || status === 'Lost' || (status as string) === 'Lost Customer';

        // Rules:
        // 1. When child company is marked lost (or changes status), parent and other child companies should NOT be marked lost or changed status.
        // 2. When parent company is marked lost, child companies should NOT be marked lost.
        if (isLpoLeadProcess && !isChildLeadOrCompany && !isLostStatus) {
            try {
                const syncPayload: any = {
                    status: status,
                    customerStatus: status,
                    statusReason: reason || '',
                    updatedAt: new Date()
                };
                if (updates.quoteSentAt) syncPayload.quoteSentAt = updates.quoteSentAt;
                if (updates.signedUpAt) syncPayload.signedUpAt = updates.signedUpAt;
                if (updates.scfAcceptedAt) syncPayload.scfAcceptedAt = updates.scfAcceptedAt;
                if (updates.trialStartedAt) syncPayload.trialStartedAt = updates.trialStartedAt;

                let parentIdToSync = leadData?.isParentLead ? leadId : leadData?.parentLeadId;

                if (!parentIdToSync && !leadData?.isParentLead) {
                    const qFindParent = query(collection(firestore, 'leads'), where('createdChildLeadIds', 'array-contains', leadId));
                    const pSnap = await getDocs(qFindParent);
                    if (!pSnap.empty) parentIdToSync = pSnap.docs[0].id;
                }

                if (parentIdToSync) {
                    if (parentIdToSync !== leadId) {
                        await updateDoc(doc(firestore, 'leads', parentIdToSync), syncPayload).catch(err => console.warn('Parent lead status sync warning:', err));
                    }

                    const qChild = query(collection(firestore, 'leads'), where('parentLeadId', '==', parentIdToSync));
                    const childSnap = await getDocs(qChild);
                    for (const childDoc of childSnap.docs) {
                        const cData = childDoc.data();
                        if (childDoc.id !== leadId && childDoc.id !== parentIdToSync && !cData?.isParentLead) {
                            await updateDoc(doc(firestore, 'leads', childDoc.id), syncPayload).catch(err => console.warn('Child lead status sync warning:', err));
                        }
                    }
                }
            } catch (syncErr) {
                console.warn('Error syncing LPO lead status across hierarchy:', syncErr);
            }
        }

        // Synchronize status to linked lpo_leads documents if present
        try {
            let lpoStatusToSet: string | null = null;
            const statusStr = String(status);
            if (statusStr === 'Quote Sent' || statusStr === 'SCF Sent') {
                lpoStatusToSet = 'SCF Sent';
            } else if (statusStr === 'Quote Accepted' || statusStr === 'SCF Accepted') {
                lpoStatusToSet = 'SCF Accepted';
            } else if (statusStr === 'Signed' || statusStr === 'Won' || statusStr === 'Signed Customer') {
                lpoStatusToSet = 'Signed';
            } else if (isLostStatus) {
                lpoStatusToSet = 'Lost';
            }

            if (lpoStatusToSet) {
                const targetParentId = leadData?.createdParentLeadId || leadData?.parentLeadId || leadData?.linkedLeadId || leadId;
                const qLpo1 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', targetParentId));
                const qLpo2 = query(collection(firestore, 'lpo_leads'), where('linkedLeadId', '==', targetParentId));
                const qLpo3 = query(collection(firestore, 'lpo_leads'), where('createdChildLeadIds', 'array-contains', leadId));

                const [snap1, snap2, snap3] = await Promise.all([
                    getDocs(qLpo1).catch(() => ({ docs: [] as any[] })),
                    getDocs(qLpo2).catch(() => ({ docs: [] as any[] })),
                    getDocs(qLpo3).catch(() => ({ docs: [] as any[] })),
                ]);

                const lpoDocsMap = new Map<string, any>();
                [...snap1.docs, ...snap2.docs, ...snap3.docs].forEach(d => lpoDocsMap.set(d.id, d.ref));

                for (const lpoRef of lpoDocsMap.values()) {
                    await updateDoc(lpoRef, {
                        status: lpoStatusToSet,
                        updatedAt: serverTimestamp()
                    }).catch(err => console.warn('Linked lpo_leads status update warning:', err));
                }
            }
        } catch (lpoSyncErr) {
            console.warn('Error syncing linked lpo_leads status:', lpoSyncErr);
        }

        const isDataMgmt = Boolean(options?.isDataManagement || options?.source === 'data_management' || (reason && reason.toLowerCase().includes('data management')));
        let logNotes = reason ? `Status changed to ${status} (Reason: ${reason})` : `Status changed to ${status}`;
        if (isDataMgmt) {
            logNotes = `Status changed to ${status} via Data Management${reason ? ` (${reason})` : ''}`;
        } else if (status === 'LocalMile Pending') {
            logNotes += ' - Moved to Account Manager';
        }
        await logActivity(leadId, {
            type: 'Update',
            notes: logNotes,
            author: options?.author,
            ...(isDataMgmt ? { source: 'data_management', isDataManagement: true, isAutomated: true } : {})
        });

        if (status === 'Won' || (status as string) === 'Signed') {
            try {
                await duplicateLeadToCompanies(leadId, {
                    source: options?.source,
                    isDataManagement: isDataMgmt,
                    author: resolvedAuthorName,
                    authorEmail: resolvedAuthorEmail,
                    authorUid: resolvedAuthorUid,
                });
            } catch (err) {
                console.error("Failed to duplicate lead to companies on status Won/Signed:", err);
            }

            const prevStatus = leadData?.customerStatus || leadData?.status || leadData?.netsuiteLeadStatus;
            if (isLostStatusForSignUpSync(prevStatus)) {
                syncCompanySignedToNetSuite1900({
                    leadId,
                    userEmail: resolvedAuthorEmail || undefined,
                }).catch(err => {
                    console.error("Failed to sync company back to Signed via NetSuite API 1900:", err);
                });
            }
        } else if (isLostStatus || status === 'ShipMate Trial Stopped' || status === 'LocalMile Trial Stopped') {
            const resolvedNsId = String(
                leadData?.netsuiteId ||
                leadData?.internalid ||
                leadData?.internalId ||
                leadData?.customerEntityId ||
                (/^\d+$/.test(String(leadId).trim()) ? String(leadId).trim() : '')
            ).trim();
            deactivateMailPlusCustomerForLead(leadId, resolvedNsId || undefined, options?.author, {
                deactivateStaff: true,
            }).catch(err => {
                console.error("Failed to deactivate MailPlus customer/lead on status Lost:", err);
            });
            try {
                await deactivateLocalMileAccessForLead(leadId);
            } catch (err) {
                console.error("Failed to deactivate LocalMile access on status Lost/Lost Customer:", err);
            }
        }
    } catch (error) {
        throw new Error('Failed to update status');
    }
}

async function updateLeadSingleBucket(
    leadId: string,
    newBucket: string,
    reason?: string,
    options?: {
        source?: string;
        isDataManagement?: boolean;
        author?: string;
        assignee?: string;
        assigneeField?: 'dialerAssigned' | 'accountManagerAssigned' | 'fieldRepAssigned' | 'salesRepAssigned' | 'customerSuccessAssigned' | 'debtManagementAssigned';
        extraUpdates?: Record<string, any>;
    }
): Promise<void> {
    try {
        const colName = await getLeadOrCompanyCollection(leadId);
        const leadRef = doc(firestore, colName, leadId);
        let leadSnap = await getDoc(leadRef);
        if (!leadSnap.exists() && colName === 'companies') {
            const altRef = doc(firestore, 'leads', leadId);
            const altSnap = await getDoc(altRef);
            if (altSnap.exists()) leadSnap = altSnap;
        }
        const leadData = leadSnap.exists() ? leadSnap.data() : {};
        const oldBucket = leadData?.bucket || (leadData?.fieldSales ? 'field_sales' : 'outbound');

        const updates: any = {
            bucket: newBucket,
            fieldSales: newBucket === 'field_sales',
            updatedAt: new Date().toISOString(),
            ...(options?.extraUpdates || {})
        };

        if (options?.assigneeField && options.assignee) {
            updates[options.assigneeField] = options.assignee;
            if (options.assigneeField === 'dialerAssigned') {
                updates.assignedToDialerAt = new Date().toISOString();
            }
        }

        if (newBucket === 'lpo_plus') {
            updates.lpoPlusOpportunity = true;
        }

        if (newBucket === 'lpo_network') {
            updates.accountManagerAssigned = options?.assignee || "Kerry O'Neill";
        }

        let resolvedMultisiteAmName: string | null = null;
        if (isMultiSiteBucket(newBucket)) {
            const multisiteAm = await resolveMultisiteAccountManager();
            resolvedMultisiteAmName = multisiteAm.displayName;
            updates.accountManagerAssigned = multisiteAm.displayName;
            updates.salesRepAssigned = multisiteAm.displayName;
            updates.accountManagerUid = multisiteAm.uid;
            updates.assignedTo = multisiteAm.uid;
        }

        await updateDoc(leadRef, updates);

        // Log bucket history
        const historyRef = collection(firestore, 'leads', leadId, 'bucket_history');
        await addDoc(historyRef, {
            oldBucket: oldBucket || 'unassigned',
            newBucket: newBucket,
            date: new Date().toISOString(),
            author: options?.author || 'Data Management'
        });

        // Log activity note
        const isDataMgmt = Boolean(options?.isDataManagement || options?.source === 'data_management' || (reason && reason.toLowerCase().includes('data management')));
        let logNotes = `Bucket changed from ${oldBucket || 'unassigned'} to ${newBucket} via Data Management${reason ? ` (${reason})` : ''}`;
        if (resolvedMultisiteAmName) {
            logNotes = `Bucket changed to ${newBucket} and automatically assigned to ${resolvedMultisiteAmName}${reason ? ` (${reason})` : ''}`;
        } else if (options?.assignee) {
            logNotes = `Bucket changed to ${newBucket} and assigned to ${options.assignee} via Data Management${reason ? ` (${reason})` : ''}`;
        }

        await logActivity(leadId, {
            type: 'Update',
            notes: logNotes,
            ...(isDataMgmt ? { source: 'data_management', isDataManagement: true, isAutomated: true } : {})
        });
    } catch (err) {
        console.error('Failed to update lead bucket:', err);
        throw new Error('Failed to update bucket');
    }
}

async function updateLeadAiScore(leadId: string, score: number, reason: string): Promise<void> {
    try {
        await updateDoc(doc(firestore, 'leads', leadId), { aiScore: score, aiReason: reason });
    } catch (error) {
        throw new Error('Failed to update AI score');
    }
}

async function updateLeadNextBestAction(leadId: string, action: string): Promise<void> {
    try {
        await updateDoc(doc(firestore, 'leads', leadId), { nextBestAction: action });
    } catch (error) {
        throw new Error('Failed to update Next Best Action');
    }
}

async function updateLeadFieldSales(leadId: string, isFieldSales: boolean): Promise<void> {
    try {
        const leadRef = doc(firestore, 'leads', leadId);
        const leadSnap = await getDoc(leadRef);
        const oldBucket = leadSnap.exists() ? (leadSnap.data()?.bucket || (leadSnap.data()?.fieldSales ? 'field_sales' : 'outbound')) : 'unknown';
        const newBucket = isFieldSales ? 'field_sales' : 'outbound';

        await updateDoc(leadRef, {
            fieldSales: isFieldSales,
            bucket: newBucket
        });
        await logActivity(leadId, {
            type: 'Update',
            notes: `Lead moved to ${isFieldSales ? 'Field Sales' : 'Outbound'} bucket.`
        });
        await logBucketChange(leadId, oldBucket, newBucket, 'System');
    } catch (error) {
        console.error(`Failed to update fieldSales for lead ${leadId}:`, error);
        throw new Error('Failed to update bucket allocation');
    }
}

async function logCallActivity(
    leadId: string,
    callData: { outcome: string; notes: string; author: string; salesRecordInternalId?: string; userRole?: string; }
): Promise<LeadStatus | undefined> {
    const { status, reason: outcomeReason } = REVERSE_OUTCOME_TO_STATUS_MAP[callData.outcome] || {};
    const notesToLog = `Outcome: ${callData.outcome}${outcomeReason ? ` (${outcomeReason})` : ''}. Notes: ${callData.notes || 'N/A'}`;

    const leadRef = doc(firestore, 'leads', leadId);
    const leadSnap = await getDoc(leadRef);
    const leadData = leadSnap.exists() ? leadSnap.data() : {};
    const currentStatus = leadData?.customerStatus || leadData?.status;

    const callerRole = (callData.userRole || 'user').toLowerCase().trim();
    const dialerRoles = ['dialer', 'dialers', 'lead gen', 'lead_gen', 'leadgen', 'user'];
    const isDialer = dialerRoles.includes(callerRole);

    const isLocalMileOpp = currentStatus === 'LocalMile Opportunity' && isDialer;

    const normalizedCurrentStatus = (currentStatus || '').trim().toLowerCase();
    const protectedStatuses = ['quote sent', 'quote accepted', 'won', 'signed', ...(isDialer ? ['localmile opportunity'] : [])];
    const isCurrentStatusProtected = protectedStatuses.includes(normalizedCurrentStatus);

    const isLostStatus = status === 'Lost' || status === 'Lost Customer' || (status && status.toLowerCase().includes('lost')) || (callData.outcome && callData.outcome.toLowerCase().includes('lost'));

    // Special logic for "Prospect - No Access/No Contact" processing
    if (callData.outcome === 'Prospect - No Access/No Contact' && !isLocalMileOpp && !isCurrentStatusProtected) {
        try {
            if (leadData?.visitNoteID) {
                const noteRef = doc(firestore, 'visitnotes', leadData.visitNoteID);
                const noteSnap = await getDoc(noteRef);
                const noteData = noteSnap.data();

                if (noteData?.capturedByUid) {
                    const userRef = doc(firestore, 'users', noteData.capturedByUid);
                    const userSnap = await getDoc(userRef);
                    const capturer = userSnap.data();

                    const updateData: any = {
                        customerStatus: 'New',
                        fieldSales: false,
                        dialerAssigned: capturer?.linkedBDR || ''
                    };

                    await updateDoc(leadRef, updateData);

                    const assignMsg = capturer?.linkedBDR
                        ? `assigned to ${capturer.linkedBDR} (Linked BDR for ${noteData.capturedBy})`
                        : `Unassigned`;

                    await Promise.all([
                        logActivity(leadId, { type: 'Update', notes: notesToLog, author: callData.author }),
                        logActivity(leadId, {
                            type: 'Update',
                            notes: `Moved to Outbound and ${assignMsg}.`,
                            author: callData.author
                        })
                    ]);
                    return 'New';
                }
            }
        } catch (e) {
            console.error("Error in Prospect No Contact processing:", e);
            // Fall through to standard processing
        }
    }

    // Special logic for "Unqualified Opportunity" processing
    if (callData.outcome === 'Unqualified Opportunity' && !isLocalMileOpp && !isCurrentStatusProtected) {
        try {
            if (leadData?.visitNoteID) {
                const noteRef = doc(firestore, 'visitnotes', leadData.visitNoteID);
                const noteSnap = await getDoc(noteRef);
                const noteData = noteSnap.data();

                if (noteData?.capturedByUid) {
                    const userRef = doc(firestore, 'users', noteData.capturedByUid);
                    const userSnap = await getDoc(userRef);
                    const capturer = userSnap.data();

                    if (capturer?.linkedBDR) {
                        await updateDoc(leadRef, {
                            customerStatus: 'Priority Field Lead',
                            fieldSales: false,
                            dialerAssigned: capturer.linkedBDR,
                            statusReason: outcomeReason || ''
                        });
                        await Promise.all([
                            logActivity(leadId, { type: 'Update', notes: notesToLog, author: callData.author }),
                            logActivity(leadId, {
                                type: 'Update',
                                notes: `Moved to Outbound and assigned to ${capturer.linkedBDR} (Linked BDR for ${noteData.capturedBy}).`,
                                author: callData.author
                            })
                        ]);
                        return 'Priority Field Lead';
                    }
                }
            }
        } catch (e) {
            console.error("Error in special outcome processing:", e);
            // Fall through to standard processing
        }
    }

    // Prevent changing status if lead is in a protected state ('Quote Sent', 'Quote Accepted', 'Won', 'Signed', or 'LocalMile Opportunity' for dialers), unless outcome is Lost
    const shouldUpdateStatus = status && (!currentStatus || !isCurrentStatusProtected || isLostStatus);

    // Special handling for Appointment Booked outcome: transition bucket to account_manager
    if (callData.outcome === 'Appointment Booked') {
        try {
            const currentBucket = leadData?.bucket || (leadData?.fieldSales ? 'field_sales' : 'outbound');
            if (currentBucket !== 'account_manager') {
                const nowIso = new Date().toISOString();
                const bucketHistoryEntry = {
                    id: `bh-${Date.now()}`,
                    oldBucket: currentBucket,
                    newBucket: 'account_manager',
                    date: nowIso,
                    author: callData.author || 'System'
                };
                await updateDoc(leadRef, {
                    bucket: 'account_manager',
                    bucketHistory: arrayUnion(bucketHistoryEntry)
                });
                await logActivity(leadId, {
                    type: 'Update',
                    notes: `Lead moved to Account Manager bucket after logging outcome Appointment Booked.`,
                    author: callData.author
                });
            }
        } catch (e) {
            console.error("Error updating bucket to account_manager on Appointment Booked:", e);
        }
    }

    await Promise.all([
        logActivity(leadId, { type: 'Update', notes: notesToLog, author: callData.author }),
        updateDoc(leadRef, { attemptCount: increment(1), totalCalls: increment(1) }).catch(err => console.warn('Could not increment attemptCount on lead:', err)),
        shouldUpdateStatus ? updateLeadStatus(leadId, status, outcomeReason) : Promise.resolve()
    ]);

    return shouldUpdateStatus ? status : currentStatus;
}

async function logCsCallActivity(
    leadId: string,
    callData: { outcome: string; notes: string; author: string; salesRecordInternalId?: string; },
    collectionName: 'leads' | 'companies' = 'leads'
): Promise<void> {
    const nowStr = new Date().toISOString();
    const leadRef = doc(firestore, collectionName, leadId);

    const csCallEntry = {
        outcome: callData.outcome,
        notes: callData.notes || '',
        author: callData.author || 'System',
        date: nowStr,
        salesRecordInternalId: callData.salesRecordInternalId || '',
        isCustomerSuccess: true
    };

    const notesToLog = `[CS Outcome] ${callData.outcome}. Notes: ${callData.notes || 'N/A'}`;

    const csCallsRef = collection(firestore, collectionName, leadId, 'cs_calls');

    await Promise.all([
        addDoc(csCallsRef, prepareForFirestore(csCallEntry)).catch(err => console.warn('Could not add to cs_calls subcollection:', err)),
        logActivity(leadId, { type: 'Update', notes: notesToLog, author: callData.author }, collectionName),
        updateDoc(leadRef, {
            csCalled: true,
            lastCsContactedDate: nowStr,
            lastCsOutcome: callData.outcome,
            lastCsNotes: callData.notes || '',
            lastCsAuthor: callData.author || '',
            csCallCount: increment(1),
            csOutcomeHistory: arrayUnion(csCallEntry)
        }).catch(err => console.warn('Could not update CS fields on lead:', err))
    ]);
}

async function logNoteActivity(leadId: string, noteData: { content: string; author: string; date: string; title?: string; userEmail?: string }, collectionName?: 'leads' | 'companies' | string): Promise<void> {
    const colName = (collectionName === 'companies' || collectionName === 'leads')
        ? collectionName
        : await getLeadOrCompanyCollection(leadId);

    const { userEmail: providedUserEmail, ...firestoreNoteData } = noteData;
    await addDoc(collection(firestore, colName, leadId, 'notes'), { ...firestoreNoteData, syncedWithNetSuite: true });
    await logActivity(leadId, { type: 'Update', notes: `Note added: ${noteData.content.substring(0, 100)}...`, date: noteData.date }, colName);

    try {
        const recordRef = doc(firestore, colName, leadId);
        const recordSnap = await getDoc(recordRef);
        if (recordSnap.exists()) {
            const recordData = recordSnap.data() || {};
            const resolvedUserEmail = providedUserEmail || getAuth(app).currentUser?.email || undefined;
            await sendCompanyCustomerUpdateToNetSuite({
                internalId: recordData.internalId || recordData.internalid || recordData.netsuiteId || (/^\d+$/.test(String(leadId)) ? String(leadId) : '') || leadId,
                companyName: recordData.companyName || '',
                abn: recordData.abn || '',
                email: recordData.customerServiceEmail || recordData.email || '',
                serviceEmail: recordData.customerServiceEmail || recordData.email || '',
                accountsEmail: recordData.customerEmail || '',
                phone: recordData.customerPhone || recordData.phone || '',
                website: recordData.websiteUrl || recordData.website || '',
                industry: recordData.industryCategory || '',
                franchiseeId: recordData.franchisee_id || recordData.franchiseeId || '',
                prospectPlusId: recordData.prospectPlusId || leadId,
                noteTitle: noteData.title || `Note - ${noteData.author || 'User'}`,
                noteBody: noteData.content || '',
                noteAuthorId: '1952193',
                userEmail: resolvedUserEmail,
            });
        }
    } catch (nsErr) {
        console.error(`[NetSuite Note Sync Error] Failed to sync note to NetSuite for ${colName}:`, nsErr);
    }

    try {
        const leadRef = doc(firestore, colName, leadId);
        const leadSnap = await getDoc(leadRef);
        if (leadSnap.exists()) {
            const lData = leadSnap.data() || {};
            const targetParentId = lData.createdParentLeadId || lData.parentLeadId || lData.linkedLeadId || leadId;
            const lpoId = lData.lpoLeadId || lData.linkedLpoLeadId;

            const lpoIdsToUpdate = new Set<string>();
            if (lpoId) lpoIdsToUpdate.add(lpoId);

            if (targetParentId) {
                const q1 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', targetParentId));
                const s1 = await getDocs(q1);
                s1.docs.forEach(d => lpoIdsToUpdate.add(d.id));

                const q2 = query(collection(firestore, 'lpo_leads'), where('linkedLeadId', '==', targetParentId));
                const s2 = await getDocs(q2);
                s2.docs.forEach(d => lpoIdsToUpdate.add(d.id));
            }

            const q3 = query(collection(firestore, 'lpo_leads'), where('createdChildLeadIds', 'array-contains', leadId));
            const s3 = await getDocs(q3);
            s3.docs.forEach(d => lpoIdsToUpdate.add(d.id));

            for (const resolvedLpoId of Array.from(lpoIdsToUpdate)) {
                await addDoc(collection(firestore, 'lpo_leads', resolvedLpoId, 'activity'), {
                    type: 'Note',
                    notes: `Note added on Lead (${lData.companyName || leadId}): ${noteData.content}`,
                    author: noteData.author || 'System User',
                    createdAt: noteData.date || new Date().toISOString()
                });
            }
        }
    } catch (err) {
        console.warn('Could not sync note to linked lpo_leads:', err);
    }
}

async function updateNoteActivity(leadId: string, noteId: string, content: string, collectionName?: 'leads' | 'companies' | string): Promise<void> {
    const colName = (collectionName === 'companies' || collectionName === 'leads')
        ? collectionName
        : await getLeadOrCompanyCollection(leadId);

    const noteRef = doc(firestore, colName, leadId, 'notes', noteId);
    await updateDoc(noteRef, { content, syncedWithNetSuite: false });
    await logActivity(leadId, { type: 'Update', notes: `Note edited: ${content.substring(0, 100)}...` }, colName);
}


async function logTranscriptActivity(leadId: string, transcriptData: { content: string; author?: string, callId: string, phoneNumber?: string }): Promise<Transcript> {
    const ref = collection(firestore, 'leads', leadId, 'transcripts');
    const existing = await getDocs(query(ref, where('callId', '==', transcriptData.callId), limit(1)));
    if (!existing.empty) return sanitizeData({ id: existing.docs[0].id, ...existing.docs[0].data() }) as Transcript;

    const newTranscript = { ...transcriptData, author: transcriptData.author || 'System', date: new Date().toISOString() };
    const docRef = await addDoc(ref, prepareForFirestore(newTranscript));
    await logActivity(leadId, { type: 'Update', notes: `Transcript added for call ID ${transcriptData.callId}` });
    return { ...newTranscript, id: docRef.id } as Transcript;
}

async function updateContactInLead(leadId: string, contactId: string, contactData: Partial<Omit<Contact, 'id'>>, collectionName: 'leads' | 'companies' = 'leads'): Promise<void> {
    const contactRef = doc(firestore, collectionName, leadId, 'contacts', contactId);
    let mergedContact: Partial<Contact> = { ...contactData, id: contactId };

    try {
        const existingSnap = await getDoc(contactRef);
        if (existingSnap.exists()) {
            mergedContact = { ...existingSnap.data(), ...contactData, id: contactId };
        }
    } catch {
        // Proceed with provided contactData if read fails
    }

    if (mergedContact.email?.trim()) {
        try {
            const nsRes = await sendContactToNetSuite({
                leadId,
                collectionName,
                contact: mergedContact,
            });
            if (nsRes.success) {
                await logActivity(leadId, { type: 'Update', notes: `Contact updated: ${mergedContact.name || ''}` }, collectionName);
                return;
            }
        } catch (nsErr) {
            console.warn(`[updateContactInLead] NetSuite contact update failed for ${collectionName}/${leadId}/${contactId}, falling back to local Firestore:`, nsErr);
        }
    }

    if (contactData.isPrimary) {
        const contactsRef = collection(firestore, collectionName, leadId, 'contacts');
        const q = query(contactsRef, where('isPrimary', '==', true));
        const snap = await getDocs(q);
        const batch = writeBatch(firestore);
        snap.docs.forEach(docSnap => {
            if (docSnap.id !== contactId) {
                batch.update(docSnap.ref, { isPrimary: false });
            }
        });
        await batch.commit();
    }
    await setDoc(contactRef, prepareForFirestore({ ...contactData, syncedWithNetSuite: false }), { merge: true });
    await logActivity(leadId, { type: 'Update', notes: `Contact updated: ${contactData.name || ''}` }, collectionName);
}

const SYNTHETIC_CONTACT_ID_RE = /^(primary-contact|legacy-primary-contact|contact-\d+|netsuite-temp-.*)$/;

/**
 * Creates or updates a lead contact directly in Firestore (used as fallback when NetSuite sync fails for leads).
 */
async function upsertLeadContactInFirestore(
    leadId: string,
    contact: Partial<Contact> & { name: string },
    options?: {
        contactId?: string;
        syncedWithNetSuite?: boolean;
        lastNetSuiteError?: string;
        activityNotes?: string;
        author?: string;
    }
): Promise<string> {
    const contactsRef = collection(firestore, 'leads', leadId, 'contacts');
    const rawId = options?.contactId?.trim() || '';
    const isSyntheticOrNew = !rawId || SYNTHETIC_CONTACT_ID_RE.test(rawId);

    const { id: _ignoredId, ...contactWithoutId } = contact;
    const payload = prepareForFirestore({
        ...contactWithoutId,
        syncedWithNetSuite: options?.syncedWithNetSuite ?? false,
        ...(options?.lastNetSuiteError ? { lastNetSuiteError: options.lastNetSuiteError } : {}),
    });

    if (contact.isPrimary) {
        const q = query(contactsRef, where('isPrimary', '==', true));
        const snap = await getDocs(q);
        if (!snap.empty) {
            const batch = writeBatch(firestore);
            snap.docs.forEach(docSnap => {
                if (isSyntheticOrNew || docSnap.id !== rawId) {
                    batch.update(docSnap.ref, { isPrimary: false });
                }
            });
            await batch.commit();
        }
    }

    let savedId: string;
    let shouldIncrementCount = false;

    if (isSyntheticOrNew) {
        const docRef = await addDoc(contactsRef, payload);
        savedId = docRef.id;
        shouldIncrementCount = true;
    } else {
        const contactRef = doc(firestore, 'leads', leadId, 'contacts', rawId);
        const existingSnap = await getDoc(contactRef);
        shouldIncrementCount = !existingSnap.exists();
        await setDoc(contactRef, payload, { merge: true });
        savedId = rawId;
    }

    if (shouldIncrementCount) {
        const parentRef = doc(firestore, 'leads', leadId);
        const parentDoc = await getDoc(parentRef);
        if (parentDoc.exists()) {
            await updateDoc(parentRef, { contactCount: (parentDoc.data()?.contactCount || 0) + 1 });
        }
    }

    await logActivity(
        leadId,
        {
            type: 'Update',
            notes: options?.activityNotes || `Contact saved locally: ${contact.name}`,
            ...(options?.author ? { author: options.author } : {}),
        },
        'leads'
    );

    return savedId;
}

async function deleteContactFromLead(leadId: string, contactId: string, contactName: string, collectionName: 'leads' | 'companies' = 'leads'): Promise<void> {
    await deleteDoc(doc(firestore, collectionName, leadId, 'contacts', contactId));
    await logActivity(leadId, { type: 'Update', notes: `Contact ${contactName} deleted.` }, collectionName);
    const parentRef = doc(firestore, collectionName, leadId);
    const snap = await getDoc(parentRef);
    const parentData = snap.data();
    const updates: Record<string, any> = { contactCount: Math.max(0, (parentData?.contactCount || 0) - 1) };
    if (parentData?.bookingContactId === contactId) {
        updates.bookingContactId = deleteField();
    }
    if (parentData?.serviceCommencementContactId === contactId) {
        updates.serviceCommencementContactId = deleteField();
    }
    await updateDoc(parentRef, updates);
}

function formatDiffValue(val: any, isBoolean = false): string {
    if (isBoolean) {
        return val ? 'Yes' : 'No';
    }
    if (val === undefined || val === null || val === '') {
        return 'None';
    }
    if (Array.isArray(val)) {
        return val.length > 0 ? `${val.length} item(s)` : 'None';
    }
    if (typeof val === 'object') {
        if ('street' in val || 'city' in val || 'state' in val || 'zip' in val || 'address1' in val) {
            const formatted = [val.address1, val.street, val.city, val.state, val.zip].filter(Boolean).join(', ');
            return formatted || 'None';
        }
        try {
            return JSON.stringify(val);
        } catch {
            return String(val);
        }
    }
    return String(val);
}

const IGNORED_DIFF_KEYS = new Set([
    'updatedAt',
    'quoteSentAt',
    'signedUpAt',
    'trialStartedAt',
    'assignedToDialerAt',
    'dateRegistrationSent',
    'registrationSentAt',
    'dateLocalmileAccepted',
    'localMileAcceptedAt',
    'customerPo',
    'poNumber',
    'website',
    'latitude',
    'longitude',
    'franchisee_id',
    'cancellationProcessedAt',
    'cancellationProcessedBy',
    'cancellationThemeId',
    'cancellationWhyId',
    'cancellationReasonId',
]);

async function updateLeadDetails(
    leadId: string,
    oldLead: Lead | MapLead,
    newLeadData: Partial<Lead>,
    options?: { skipActivityLog?: boolean }
): Promise<void> {
    const col = await getLeadOrCompanyCollection(leadId, oldLead);
    const dataToSave = { ...newLeadData };
    const statusVal = newLeadData.customerStatus || newLeadData.status;
    const now = new Date().toISOString();
    const currentBucket = (oldLead as any).bucket || ((oldLead as any).fieldSales ? 'field_sales' : 'outbound');
    if (statusVal) {
        if (statusVal === 'Quote Sent') {
            dataToSave.quoteSentAt = now;
        } else if (statusVal === 'Won') {
            dataToSave.signedUpAt = now;
        } else if (['Trialing ShipMate', 'Trialing LocalMile', 'LocalMile Opportunity', 'Free Trial'].includes(statusVal)) {
            dataToSave.trialStartedAt = now;
            if (statusVal === 'LocalMile Opportunity') {
                if (!dataToSave.dateRegistrationSent) dataToSave.dateRegistrationSent = now;
                if (!dataToSave.registrationSentAt) dataToSave.registrationSentAt = now;
                if (currentBucket !== 'outbound') {
                    dataToSave.bucket = 'account_manager';
                }
            }
        } else if (statusVal === 'LocalMile Pending') {
            dataToSave.bucket = 'account_manager';
            if (!dataToSave.dateLocalmileAccepted) dataToSave.dateLocalmileAccepted = now;
            if (!dataToSave.localMileAcceptedAt) dataToSave.localMileAcceptedAt = now;
        }
    }
    if (newLeadData.dialerAssigned !== undefined && newLeadData.dialerAssigned !== (oldLead as any).dialerAssigned) {
        dataToSave.assignedToDialerAt = now;
    }
    if (dataToSave.bucket && isMultiSiteBucket(dataToSave.bucket)) {
        const multisiteAm = await resolveMultisiteAccountManager();
        dataToSave.accountManagerAssigned = multisiteAm.displayName;
        dataToSave.salesRepAssigned = multisiteAm.displayName;
        (dataToSave as any).accountManagerUid = multisiteAm.uid;
        (dataToSave as any).assignedTo = multisiteAm.uid;
    }

    const fieldDiffs: string[] = [];
    const fieldsToTrack: Array<{ key: keyof Lead; label: string; isBoolean?: boolean }> = [
        { key: 'companyName', label: 'Company Name' },
        { key: 'customerEmail', label: 'Accounts Email' },
        { key: 'customerServiceEmail', label: 'Service Email' },
        { key: 'customerPhone', label: 'Phone' },
        { key: 'accountsPhone', label: 'Accounts Phone' },
        { key: 'websiteUrl', label: 'Website' },
        { key: 'industryCategory', label: 'Industry' },
        { key: 'abn', label: 'ABN' },
        { key: 'franchisee', label: 'Franchisee' },
        { key: 'status', label: 'Status' },
        { key: 'customerStatus', label: 'Customer Status' },
        { key: 'dialerAssigned', label: 'Dialer Assigned' },
        { key: 'salesRepAssigned', label: 'Sales Rep Assigned' },
        { key: 'accountManagerAssigned', label: 'Account Manager' },
        { key: 'leadType', label: 'Lead Type' },
        { key: 'currentCarrier', label: 'Current Carrier' },
        { key: 'companyDescription', label: 'Company Description' },
        { key: 'address', label: 'Site Address' },
        { key: 'postalAddress', label: 'Postal Address' },
        { key: 'billingAddress', label: 'Billing Address' },
        { key: 'billingAddressType', label: 'Billing Address Type' },
        { key: 'partnerLocationName', label: 'Partner Location' },
        { key: 'parentLeadId', label: 'Parent Company ID' },
        { key: 'followUpDate', label: 'Follow-Up Date' },
        { key: 'snoozedUntil', label: 'Snoozed Until' },
        { key: 'providedShipMateOnboarding', label: 'ShipMate Onboarding Provided', isBoolean: true },
        { key: 'cancellationTheme', label: 'Cancellation Theme' },
        { key: 'cancellationCategory', label: 'Cancellation Category' },
        { key: 'cancellationReason', label: 'Cancellation Reason' },
        { key: 'statusReason', label: 'Status Reason' },
        { key: 'pricingNotes', label: 'Pricing Notes' },
        { key: 'accountAdminFeeNotApplicable', label: 'Account Admin Fee Not Applicable', isBoolean: true },
        { key: 'customerInvoiceTerms', label: 'Customer Invoice Terms' },
        { key: 'invoiceTerms', label: 'Invoice Terms' },
        { key: 'serviceFuelSurcharge', label: 'Service Fuel Surcharge' },
        { key: 'serviceFuelSurchargeValue', label: 'Fuel Surcharge Rate' },
        { key: 'fixedFuelSurcharge', label: 'Fixed Fuel Surcharge', isBoolean: true },
        { key: 'maapBankAcctNo', label: 'MAAP Bank Account No.' },
        { key: 'customerPO', label: 'Customer PO#' },
        { key: 'requiresPortalInvoiceSubmission', label: 'Portal Invoice Submission Required', isBoolean: true },
        { key: 'invoicePortalUrl', label: 'Invoice Portal URL' },
        { key: 'rtaDisplayName', label: 'RTA Display Name' },
        { key: 'updateInvoiceDate', label: 'Update Invoice Date', isBoolean: true },
        { key: 'invoiceMethod', label: 'Invoice Method' },
        { key: 'invoiceConsolidationMethod', label: 'Invoice Consolidation Method' },
        { key: 'invoiceByEmail', label: 'Invoice By Email', isBoolean: true },
        { key: 'excludeFromBatchPrinting', label: 'Exclude From Batch Printing', isBoolean: true },
        { key: 'excludeFromDebtorCampaign', label: 'Exclude From Debtor Campaign', isBoolean: true },
        { key: 'consolidatedInvoices', label: 'Consolidated Invoices', isBoolean: true },
        { key: 'nationalAccounts', label: 'National Accounts', isBoolean: true },
        { key: 'useHosName', label: "Use HO's Name", isBoolean: true },
    ];

    const trackedKeys = new Set<string>(fieldsToTrack.map(f => String(f.key)));

    for (const item of fieldsToTrack) {
        const valNew = newLeadData[item.key];
        if (valNew === undefined) continue;
        const valOld = (oldLead as any)?.[item.key];
        const formattedOld = formatDiffValue(valOld, item.isBoolean);
        const formattedNew = formatDiffValue(valNew, item.isBoolean);
        if (formattedNew !== formattedOld) {
            fieldDiffs.push(`${item.label} ("${formattedOld}" → "${formattedNew}")`);
        }
    }

    for (const key of Object.keys(newLeadData)) {
        if (trackedKeys.has(key) || IGNORED_DIFF_KEYS.has(key)) continue;
        const valNew = (newLeadData as any)[key];
        if (valNew === undefined) continue;
        const valOld = (oldLead as any)?.[key];
        const isBool = typeof valNew === 'boolean' || typeof valOld === 'boolean';
        const formattedOld = formatDiffValue(valOld, isBool);
        const formattedNew = formatDiffValue(valNew, isBool);
        if (formattedNew !== formattedOld) {
            const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim();
            fieldDiffs.push(`${label} ("${formattedOld}" → "${formattedNew}")`);
        }
    }

    const activityNote = fieldDiffs.length > 0
        ? `Details updated: ${fieldDiffs.join(', ')}`
        : 'Lead details updated.';

    await updateDoc(doc(firestore, col, leadId), prepareForFirestore(dataToSave));
    if (!options?.skipActivityLog) {
        await logActivity(leadId, { type: 'Update', notes: activityNote }, col);
    }

    if (newLeadData.rtaDisplayName !== undefined) {
        const prevRtaDisplayName = String((oldLead as any)?.rtaDisplayName || '').trim();
        const nextRtaDisplayName = String(newLeadData.rtaDisplayName || '').trim();
        if (nextRtaDisplayName && nextRtaDisplayName !== prevRtaDisplayName) {
            try {
                const currentUser = getAuth(app).currentUser;
                const idToken = currentUser ? await currentUser.getIdToken().catch(() => undefined) : undefined;
                const candidateNsId =
                    (oldLead as any)?.netsuiteId ||
                    (oldLead as any)?.internalid ||
                    (oldLead as any)?.internalId ||
                    (oldLead as any)?.ns_id ||
                    (oldLead as any)?.nsId ||
                    undefined;
                const rtaRes = await changeMailPlusCustomerCompanyNameForLead(
                    leadId,
                    nextRtaDisplayName,
                    candidateNsId ? String(candidateNsId).trim() : undefined,
                    idToken
                );
                if (!rtaRes.success) {
                    console.warn('[updateLeadDetails] Failed to sync RTA Display Name to MailPlus:', rtaRes.message);
                }
            } catch (rtaErr) {
                console.warn('[updateLeadDetails] Error syncing RTA Display Name to MailPlus:', rtaErr);
            }
        }
    }
}

async function updateTranscriptAnalysis(leadId: string, transcriptId: string, analysis: TranscriptAnalysis): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId, 'transcripts', transcriptId), { analysis });
}

async function findLeadByPhoneNumber(phoneNumber: string): Promise<{ id: string } | null> {
    const variations = [phoneNumber, phoneNumber.replace(/\D/g, '')];
    for (const num of variations) {
        let snap = await getDocs(query(collection(firestore, 'leads'), where('customerPhone', '==', num), limit(1)));
        if (!snap.empty) return { id: snap.docs[0].id };
        snap = await getDocs(query(collection(firestore, 'leads'), where('accountsPhone', '==', num), limit(1)));
        if (!snap.empty) return { id: snap.docs[0].id };
    }
    return null;
}

async function getAllUserTasks(displayName: string, options?: { startDate?: string; endDate?: string }): Promise<Array<Task & { leadId: string; leadName: string }>> {
    try {
        const params = new URLSearchParams();
        if (displayName) params.set('user', displayName);
        if (options?.startDate) params.set('startDate', options.startDate);
        if (options?.endDate) params.set('endDate', options.endDate);

        const res = await fetch(`/api/tasks?${params.toString()}`, { cache: 'no-store' });
        if (res.ok) {
            const data = await res.json();
            if (data.success && Array.isArray(data.tasks)) {
                return data.tasks;
            }
        }
    } catch (e) {
        console.warn('Fast /api/tasks fetch failed, falling back to client Firestore SDK:', e);
    }

    try {
        let q = displayName && displayName !== 'all'
            ? query(collectionGroup(firestore, 'tasks'), where('dialerAssigned', '==', displayName))
            : query(collectionGroup(firestore, 'tasks'));
        const snap = await getDocs(q);
        let tasks = snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id, leadId: doc.ref.parent.parent!.id, leadName: doc.data().leadName || 'Lead' } as any));
        if (options?.startDate || options?.endDate) {
            const start = options?.startDate ? new Date(options.startDate).getTime() : -Infinity;
            const end = options?.endDate ? new Date(options.endDate).getTime() : Infinity;
            tasks = tasks.filter(t => {
                if (!t.dueDate) return false;
                const d = new Date(t.dueDate).getTime();
                return !isNaN(d) && d >= start && d <= end;
            });
        }
        return tasks;
    } catch (err) {
        console.error('Failed to get tasks via client Firestore:', err);
        return [];
    }
}

async function addTaskToLead(leadId: string, taskData: { title: string; dueDate: string; author: string; durationMinutes?: number; outlookEventId?: string }): Promise<Task> {
    const leadSnap = await getDoc(doc(firestore, 'leads', leadId));
    const leadData = leadSnap.data();
    const leadName = leadData?.companyName || leadData?.name || 'Lead';
    const newTask = { ...taskData, leadName, dialerAssigned: leadData?.dialerAssigned || null, isCompleted: false, createdAt: new Date().toISOString() };
    const docRef = await addDoc(collection(firestore, 'leads', leadId, 'tasks'), prepareForFirestore(newTask));
    logActivity(leadId, {
        type: 'Update',
        notes: `Task added: "${taskData.title}" (Due: ${taskData.dueDate ? taskData.dueDate.split('T')[0] : 'None'})`,
        author: taskData.author,
    }).catch(() => { });
    return { ...newTask, id: docRef.id } as Task;
}

async function updateTaskInLead(leadId: string, taskId: string, updates: Partial<Task>): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId, 'tasks', taskId), prepareForFirestore(updates));
    logActivity(leadId, {
        type: 'Update',
        notes: `Task updated${updates.title ? `: "${updates.title}"` : ''}.`,
    }).catch(() => { });
}

async function snoozeTaskInLead(
    leadId: string,
    taskId: string,
    snoozedUntil: string,
    snoozedBy?: string
): Promise<{ snoozedUntil: string; snoozedAt: string; snoozedBy?: string }> {
    const snoozedAt = new Date().toISOString();
    const payload: Record<string, any> = {
        snoozedUntil,
        snoozedAt,
    };
    if (snoozedBy) {
        payload.snoozedBy = snoozedBy;
    }
    await updateDoc(doc(firestore, 'leads', leadId, 'tasks', taskId), prepareForFirestore(payload));
    logActivity(leadId, {
        type: 'Update',
        notes: `Task snoozed until ${snoozedUntil.split('T')[0]}.`,
        ...(snoozedBy ? { author: snoozedBy } : {}),
    }).catch(() => { });
    return { snoozedUntil, snoozedAt, ...(snoozedBy ? { snoozedBy } : {}) };
}

async function clearTaskSnoozeInLead(leadId: string, taskId: string): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId, 'tasks', taskId), {
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
    });
}

async function updateTaskCompletion(leadId: string, taskId: string, isCompleted: boolean): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId, 'tasks', taskId), {
        isCompleted,
        completedAt: isCompleted ? new Date().toISOString() : null,
        ...(isCompleted ? { snoozedUntil: null, snoozedAt: null, snoozedBy: null } : {}),
    });
    logActivity(leadId, {
        type: 'Update',
        notes: isCompleted ? 'Task marked as completed.' : 'Task reopened.',
    }).catch(() => { });
}

async function deleteTaskFromLead(leadId: string, taskId: string): Promise<void> {
    await deleteDoc(doc(firestore, 'leads', leadId, 'tasks', taskId));
    logActivity(leadId, {
        type: 'Update',
        notes: 'Task deleted.',
    }).catch(() => { });
}

function isLostLeadStatus(status?: string | null): boolean {
    if (!status) return false;
    const s = status.trim().toLowerCase();
    return (
        s === 'lost' ||
        s === 'lost customer' ||
        s.includes('lost') ||
        s === 'unqualified' ||
        s === 'email brush off' ||
        s === 'out of territory'
    );
}

async function getPendingItemsForLead(leadId: string, leadInState?: Partial<Lead>): Promise<{
    pendingAppointments: Appointment[];
    pendingTasks: Task[];
}> {
    let appts: Appointment[] = [];
    let tasks: Task[] = [];

    if (leadInState?.appointments && Array.isArray(leadInState.appointments) && leadInState.appointments.length > 0) {
        appts = leadInState.appointments;
    } else {
        appts = await getSubCollection<Appointment>('leads', leadId, 'appointments', 'duedate');
    }

    if (leadInState?.tasks && Array.isArray(leadInState.tasks) && leadInState.tasks.length > 0) {
        tasks = leadInState.tasks;
    } else {
        tasks = await getSubCollection<Task>('leads', leadId, 'tasks', 'dueDate', 'asc');
    }

    const pendingAppointments = appts.filter(a => {
        const s = a.appointmentStatus || 'Pending';
        return s !== 'Completed' && s !== 'Cancelled' && s !== 'No Show';
    });

    const pendingTasks = tasks.filter(t => !t.isCompleted);

    return { pendingAppointments, pendingTasks };
}

async function resolvePendingItemsForLead(
    leadId: string,
    appointmentResolutions: Array<{ id: string; status: AppointmentStatus; notes?: string }>,
    taskResolutions: Array<{ id: string; action: 'complete' | 'cancel' | 'keep' }>,
    author: string = 'System'
): Promise<void> {
    const leadRef = doc(firestore, 'leads', leadId);
    const leadSnap = await getDoc(leadRef);
    const leadData = leadSnap.exists() ? leadSnap.data() : {};
    let existingAppts: Appointment[] = leadData?.appointments || [];

    // Process Appointment Updates
    for (const apptRes of appointmentResolutions) {
        const apptRef = doc(firestore, 'leads', leadId, 'appointments', apptRes.id);
        const updates: any = {
            appointmentStatus: apptRes.status,
            updatedAt: new Date().toISOString()
        };
        if (apptRes.notes?.trim()) {
            updates.notes = apptRes.notes.trim();
        }
        await setDoc(apptRef, updates, { merge: true });

        existingAppts = existingAppts.map(a => a.id === apptRes.id ? { ...a, ...updates } : a);

        await logActivity(leadId, {
            type: 'Update',
            notes: `Appointment status updated to ${apptRes.status}${apptRes.notes?.trim() ? `: ${apptRes.notes.trim()}` : ''}`,
            author
        });
    }

    if (appointmentResolutions.length > 0 && leadData?.appointments) {
        await updateDoc(leadRef, { appointments: existingAppts });
    }

    // Process Task Updates
    for (const taskRes of taskResolutions) {
        if (taskRes.action === 'complete') {
            await updateTaskCompletion(leadId, taskRes.id, true);
            await logActivity(leadId, {
                type: 'Update',
                notes: `Task marked as completed on lead lost status change.`,
                author
            });
        } else if (taskRes.action === 'cancel') {
            await deleteTaskFromLead(leadId, taskRes.id);
            await logActivity(leadId, {
                type: 'Update',
                notes: `Task cancelled/deleted on lead lost status change.`,
                author
            });
        }
    }
}

async function updateLeadDiscoveryData(leadId: string, data: DiscoveryData): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId), prepareForFirestore({ discoveryData: data }));
}

async function updateLeadCheckinQuestions(leadId: string, questions: CheckinQuestion[]): Promise<any> {
    const { score, routingTag, scoringReason } = calculateCheckinScore(questions);
    await updateDoc(doc(firestore, 'leads', leadId), prepareForFirestore({ checkinQuestions: questions, checkinScore: score, checkinRoutingTag: routingTag, checkinScoringReason: scoringReason }));
}

async function addScorecard(leadId: string, data: any): Promise<any> {
    const docRef = await addDoc(collection(firestore, 'leads', leadId, 'scorecards'), prepareForFirestore({ ...data, createdAt: new Date().toISOString() }));
    const snap = await getDoc(docRef);
    return { id: docRef.id, ...sanitizeData(snap.data()) };
}

async function updateScorecardAnalysis(leadId: string, scorecardId: string, analysis: any): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId, 'scorecards', scorecardId), { analysis });
}

async function getAllUsers(): Promise<UserProfile[]> {
    const snap = await getDocs(collection(firestore, 'users'));
    return snap.docs.map(doc => ({ ...sanitizeData(doc.data()), uid: doc.id, displayName: `${doc.data().firstName || ''} ${doc.data().lastName || ''}`.trim() || doc.data().email } as UserProfile));
}

async function updateUser(uid: string, data: Partial<UserProfile>): Promise<void> {
    await updateDoc(doc(firestore, 'users', uid), prepareForFirestore(data));
}

async function deleteUserCompletely(uid: string, requestorUid?: string): Promise<void> {
    const auth = getAuth(app);
    const currentUser = auth.currentUser;
    const token = currentUser ? await currentUser.getIdToken() : null;

    const response = await fetch('/api/admin/users/delete', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ uid, requestorUid }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to delete user completely.');
    }
}

async function unlinkUserFromFranchiseeCompletely(uid: string, franchiseeId?: string, requestorUid?: string): Promise<void> {
    const auth = getAuth(app);
    const currentUser = auth.currentUser;
    const token = currentUser ? await currentUser.getIdToken() : null;

    const response = await fetch('/api/admin/users/unlink-franchisee', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ uid, franchiseeId, requestorUid }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to unlink user from franchisee.');
    }
}



async function addAdditionalAddress(leadId: string, address: Omit<TaggedAddress, 'id'>, isCompany: boolean): Promise<string> {
    const colName = isCompany ? 'companies' : 'leads';
    const ref = collection(firestore, colName, leadId, 'addresses');
    const docRef = await addDoc(ref, prepareForFirestore({
        ...address,
        createdAt: new Date().toISOString()
    }));
    const addrSummary = [address.street, address.city, address.state, address.zip].filter(Boolean).join(', ');
    logActivity(leadId, {
        type: 'Update',
        notes: `Additional address added${address.tag ? ` (${address.tag})` : ''}: ${addrSummary || 'Address saved'}`,
    }, colName).catch(() => { });
    return docRef.id;
}

async function updateAdditionalAddress(leadId: string, addressId: string, address: Partial<TaggedAddress>, isCompany: boolean): Promise<void> {
    const colName = isCompany ? 'companies' : 'leads';
    const ref = doc(firestore, colName, leadId, 'addresses', addressId);
    const subSnap = await getDoc(ref);
    if (subSnap.exists()) {
        await updateDoc(ref, prepareForFirestore(address));
    }

    const parentRef = doc(firestore, colName, leadId);
    const parentSnap = await getDoc(parentRef);
    if (parentSnap.exists()) {
        const parentData = parentSnap.data();
        if (Array.isArray(parentData?.additionalAddresses)) {
            const idx = parentData.additionalAddresses.findIndex(
                (item: any) => String(item?.id) === String(addressId)
            );
            if (idx !== -1) {
                const updatedList = [...parentData.additionalAddresses];
                updatedList[idx] = prepareForFirestore({
                    ...updatedList[idx],
                    ...address,
                    id: addressId,
                });
                await updateDoc(parentRef, { additionalAddresses: updatedList });
            }
        }
    }

    const addrSummary = [address.street, address.city, address.state, address.zip].filter(Boolean).join(', ');
    logActivity(leadId, {
        type: 'Update',
        notes: `Additional address updated${address.tag ? ` (${address.tag})` : ''}${addrSummary ? `: ${addrSummary}` : ''}.`,
    }, colName).catch(() => { });
}

async function deleteAdditionalAddress(leadId: string, addressId: string, isCompany: boolean): Promise<void> {
    const colName = isCompany ? 'companies' : 'leads';
    const ref = doc(firestore, colName, leadId, 'addresses', addressId);
    const subSnap = await getDoc(ref);
    if (subSnap.exists()) {
        await deleteDoc(ref);
    }

    const parentRef = doc(firestore, colName, leadId);
    const parentSnap = await getDoc(parentRef);
    if (parentSnap.exists()) {
        const parentData = parentSnap.data();
        if (Array.isArray(parentData?.additionalAddresses)) {
            const filtered = parentData.additionalAddresses.filter(
                (item: any) => String(item?.id) !== String(addressId)
            );
            if (filtered.length !== parentData.additionalAddresses.length) {
                await updateDoc(parentRef, { additionalAddresses: filtered });
            }
        }
    }

    logActivity(leadId, {
        type: 'Update',
        notes: 'Additional address deleted.',
    }, colName).catch(() => { });
}


async function createNotification(userId: string, notification: { title: string, message: string, type: string, [key: string]: any }) {
    const ref = collection(firestore, 'users', userId, 'notifications');
    await addDoc(ref, {
        ...notification,
        createdAt: new Date().toISOString(),
        isRead: false
    });
}

async function markNotificationAsRead(userId: string, notificationId: string): Promise<void> {
    await updateDoc(doc(firestore, 'users', userId, 'notifications', notificationId), { isRead: true });
}

async function markAllNotificationsAsRead(userId: string): Promise<void> {
    const q = query(collection(firestore, 'users', userId, 'notifications'), where('isRead', '==', false));
    const snap = await getDocs(q);
    const batch = writeBatch(firestore);
    snap.docs.forEach(d => batch.update(d.ref, { isRead: true }));
    await batch.commit();
}

async function bulkUpdateLeadDialerRep(leadIds: string[], newDialerReps: (string | null)[], isInbound: boolean = false): Promise<void> {
    const updateField = isInbound ? 'salesRepAssigned' : 'dialerAssigned';
    const now = new Date().toISOString();
    const CHUNK_SIZE = 400; // Firestore allows max 500 writes per batch

    for (let i = 0; i < leadIds.length; i += CHUNK_SIZE) {
        const chunk = leadIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(firestore);
        chunk.forEach((id, chunkIdx) => {
            const globalIdx = i + chunkIdx;
            const rep = newDialerReps[globalIdx % newDialerReps.length];
            const updateData: any = { [updateField]: rep === null ? deleteField() : rep };
            if (!isInbound && rep !== null) {
                updateData.assignedToDialerAt = now;
            }
            batch.update(doc(firestore, 'leads', id), updateData);
        });
        await batch.commit();
    }
}

async function addLeadsToMarketingList(leadIds: string[], listName: string, author: string, noteText: string, keepBucket: boolean = false): Promise<void> {
    const batch = writeBatch(firestore);
    const oldBuckets: Record<string, string> = {};
    try {
        for (const id of leadIds) {
            const snap = await getDoc(doc(firestore, 'leads', id));
            if (snap.exists()) {
                const data = snap.data();
                oldBuckets[id] = data.bucket || (data.fieldSales ? 'field_sales' : 'outbound');
            }
        }
    } catch (e) {
        console.error("Failed to fetch old buckets:", e);
    }

    leadIds.forEach(id => {
        const leadRef = doc(firestore, 'leads', id);
        if (keepBucket) {
            batch.update(leadRef, {
                marketingLists: arrayUnion(listName)
            });
        } else {
            batch.update(leadRef, {
                marketingLists: arrayUnion(listName),
                bucket: 'marketing'
            });
            addBucketChangeToBatch(batch, id, oldBuckets[id] || 'unknown', 'marketing', author);
        }

        // Add note to lead's notes subcollection
        const noteRef = doc(collection(firestore, 'leads', id, 'notes'));
        batch.set(noteRef, {
            content: noteText,
            author,
            date: new Date().toISOString(),
            syncedWithNetSuite: false
        });

        // Log Update activity with the note
        const activityRef = doc(collection(firestore, 'leads', id, 'activity'));
        batch.set(activityRef, prepareForFirestore({
            type: 'Update',
            date: new Date().toISOString(),
            notes: `Added to marketing list: ${listName}. Note: ${noteText}`,
            author
        }));
    });
    await batch.commit();
}

async function removeLeadsFromMarketingList(leadIds: string[], listName: string): Promise<void> {
    const batch = writeBatch(firestore);
    leadIds.forEach(id => {
        batch.update(doc(firestore, 'leads', id), { marketingLists: arrayRemove(listName) });
    });
    await batch.commit();
}

async function renameMarketingList(oldName: string, newName: string): Promise<void> {
    const q = query(collection(firestore, 'leads'), where('marketingLists', 'array-contains', oldName));
    const snapshot = await getDocs(q);

    if (snapshot.empty) return;

    const batch = writeBatch(firestore);
    snapshot.docs.forEach(docSnap => {
        const data = docSnap.data();
        let lists: string[] = Array.isArray(data.marketingLists) ? data.marketingLists : [];
        lists = lists.filter(l => l !== oldName);
        if (!lists.includes(newName)) lists.push(newName);
        batch.update(docSnap.ref, { marketingLists: lists });
    });
    await batch.commit();
}

async function bulkUpdateFieldSales(updates: { id: string, type: 'leads' | 'companies', data?: any }[], fieldSales?: boolean): Promise<void> {
    const batch = writeBatch(firestore);
    updates.forEach(update => {
        const updateData = update.data || { fieldSales };
        batch.update(doc(firestore, update.type, update.id), updateData);
    });
    await batch.commit();
}

async function addCallReview(leadId: string, activityId: string, data: any): Promise<void> {
    await updateDoc(doc(firestore, 'leads', leadId, 'activity', activityId), { review: { ...data, date: new Date().toISOString() }, isReviewed: true });
}

async function getLastNote(leadId: string): Promise<Note | null> {
    try {
        const snap = await getDocs(collection(firestore, 'leads', leadId, 'notes'));
        if (snap.empty) return null;
        const notes = snap.docs.map(doc => sanitizeData({ id: doc.id, ...doc.data() }) as Note);
        notes.sort((a, b) => {
            const dateA = a.date ? new Date(a.date).getTime() : 0;
            const dateB = b.date ? new Date(b.date).getTime() : 0;
            return dateB - dateA;
        });
        return notes[0];
    } catch (err) {
        console.error(`Failed to get last note for lead ${leadId}:`, err);
        return null;
    }
}

async function getLastActivity(leadId: string): Promise<Activity | null> {
    try {
        const snap = await getDocs(collection(firestore, 'leads', leadId, 'activity'));
        if (snap.empty) return null;
        const activities = snap.docs.map(doc => sanitizeData({ id: doc.id, ...doc.data() }) as Activity);
        activities.sort((a, b) => {
            const dateA = a.date ? new Date(a.date).getTime() : 0;
            const dateB = b.date ? new Date(b.date).getTime() : 0;
            return dateB - dateA;
        });
        return activities[0];
    } catch (err) {
        console.error(`Failed to get last activity for lead ${leadId}:`, err);
        return null;
    }
}

async function createNewLead(data: any): Promise<any> {
    const res = await sendNewLeadToNetSuite(data);
    if (!res) {
        return { success: false, message: 'No response from NetSuite service.' };
    }
    if (res.success && res.leadId) {
        return { ...res, leadId: String(res.leadId) };
    }
    return { ...res, success: false, message: res.message || 'Failed to create lead in NetSuite.' };
}

async function prospectWebsiteTool(input: { leadId: string; websiteUrl: string }): Promise<any> {
    return await invokeAiFlow('prospectWebsiteTool', input);
}

async function checkForDuplicateLead(name: string, web?: string, email?: string, addr?: Address): Promise<string | null> {
    const snap = await getDocs(query(collection(firestore, 'leads'), where('companyName', '==', name), limit(1)));
    return snap.empty ? null : snap.docs[0].id;
}

async function findExistingCompanyOrLead(name: string, website?: string, phone?: string): Promise<{ id: string; type: 'Lead' | 'Signed Customer'; companyName: string } | null> {
    const normalizedName = name.trim();
    if (!normalizedName) return null;

    try {
        const collections = [
            { name: 'companies', type: 'Signed Customer' as const }
        ];

        for (const col of collections) {
            // 1. Try Prefix Match (most flexible for "Company Name" vs "Company Name - Region")
            const qName = query(
                collection(firestore, col.name),
                where('companyName', '>=', normalizedName),
                where('companyName', '<=', normalizedName + '\uf8ff'),
                limit(1)
            );
            const snapName = await getDocs(qName);
            if (!snapName.empty) {
                return {
                    id: snapName.docs[0].id,
                    type: col.type,
                    companyName: snapName.docs[0].data().companyName
                };
            }

            // 2. Try Website Match (if provided)
            if (website) {
                const cleanWebsite = website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
                if (cleanWebsite) {
                    const qWeb = query(
                        collection(firestore, col.name),
                        where('websiteUrl', '>=', cleanWebsite),
                        where('websiteUrl', '<=', cleanWebsite + '\uf8ff'),
                        limit(1)
                    );
                    const snapWeb = await getDocs(qWeb);
                    if (!snapWeb.empty) {
                        return {
                            id: snapWeb.docs[0].id,
                            type: col.type,
                            companyName: snapWeb.docs[0].data().companyName
                        };
                    }
                }
            }

            // 3. Try Phone Match (if provided)
            if (phone) {
                const cleanPhone = phone.replace(/\D/g, '');
                if (cleanPhone) {
                    const qPhone = query(
                        collection(firestore, col.name),
                        where('customerPhone', '>=', cleanPhone),
                        where('customerPhone', '<=', cleanPhone + '\uf8ff'),
                        limit(1)
                    );
                    const snapPhone = await getDocs(qPhone);
                    if (!snapPhone.empty) {
                        return {
                            id: snapPhone.docs[0].id,
                            type: col.type,
                            companyName: snapPhone.docs[0].data().companyName
                        };
                    }
                }
            }
        }
    } catch (error) {
        console.error('Error in findExistingCompanyOrLead:', error);
    }

    return null;
}

async function deleteLead(ids: string | string[]): Promise<void> {
    const batch = writeBatch(firestore);
    const list = Array.isArray(ids) ? ids : [ids];
    list.forEach(id => batch.delete(doc(firestore, 'leads', id)));
    await batch.commit();
}

async function deleteCompany(ids: string | string[]): Promise<void> {
    const batch = writeBatch(firestore);
    const list = Array.isArray(ids) ? ids : [ids];
    list.forEach(id => batch.delete(doc(firestore, 'companies', id)));
    await batch.commit();
}

async function bulkDeleteSubCollectionItems(leadId: string, sub: string, ids: string[]): Promise<void> {
    const batch = writeBatch(firestore);
    ids.forEach(id => batch.delete(doc(firestore, 'leads', leadId, sub, id)));
    await batch.commit();
}

async function saveUserRoute(uid: string, data: any): Promise<string> {
    const docRef = await addDoc(collection(firestore, 'users', uid, 'routes'), prepareForFirestore(data));
    return docRef.id;
}

async function getUserRoutes(uid: string): Promise<SavedRoute[]> {
    const snap = await getDocs(query(collection(firestore, 'users', uid, 'routes'), orderBy('createdAt', 'desc')));
    return snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id, directions: doc.data().directions ? JSON.parse(doc.data().directions) : null } as any));
}

async function getAllUserRoutes(): Promise<any[]> {
    const snap = await getDocs(collectionGroup(firestore, 'routes'));
    return snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id, userId: doc.ref.parent.parent!.id, directions: doc.data().directions ? JSON.parse(doc.data().directions) : null }));
}

async function deleteUserRoute(uid: string, rid: string): Promise<void> {
    await deleteDoc(doc(firestore, 'users', uid, 'routes', rid));
}

async function moveUserRoute(src: string, target: string, rid: string): Promise<void> {
    const docSnap = await getDoc(doc(firestore, 'users', src, 'routes', rid));
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'users', target, 'routes', rid), docSnap.data()!);
    batch.delete(doc(firestore, 'users', src, 'routes', rid));
    await batch.commit();
}

function normalizeLeadServices(servicesList: any): ServiceSelection[] {
    if (!Array.isArray(servicesList)) return [];
    return servicesList.map(s => {
        if (!s || typeof s !== 'object') return s;
        const desc = String(s.description || s.details || '').trim();
        return {
            ...s,
            name: s.name || s.service || '',
            ...(desc ? { description: desc, details: desc } : {})
        };
    });
}

async function updateLeadServices(
    id: string,
    s: ServiceSelection[],
    options?: {
        effectiveDate?: string;
        archiveHistory?: boolean;
        reason?: string;
        updatedBy?: string;
    }
): Promise<void> {
    const colName = await getLeadOrCompanyCollection(id);
    const leadRef = doc(firestore, colName, id);
    const mrr = calculateMonthlyValue({ services: s, customerStatus: 'Won' }, true);
    const now = new Date();
    const nowIso = now.toISOString();
    const todaySydney = now.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
    const effectiveDateYmd = options?.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(options.effectiveDate.trim())
        ? options.effectiveDate.trim()
        : todaySydney;

    const sanitizedServices = (s || []).map(svc => {
        const desc = String(svc.description || svc.details || '').trim();
        const cleaned: any = {
            ...svc,
            name: svc.name || (svc as any).service || '',
            frequency: svc.frequency,
            rate: svc.rate !== undefined && svc.rate !== null && svc.rate !== ('' as any) ? Number(svc.rate) : 0,
        };
        if (desc) {
            cleaned.description = desc;
            cleaned.details = desc;
        } else {
            delete cleaned.description;
            delete cleaned.details;
        }
        return cleaned;
    });

    let updatePayload: Record<string, any>;

    if (options?.archiveHistory) {
        const existingSnap = await getDoc(leadRef);
        const existingData = existingSnap.exists() ? existingSnap.data() : null;
        const existingServices: any[] = Array.isArray(existingData?.services) ? existingData.services : [];
        const previousHistory: any[] = Array.isArray(existingData?.serviceHistory) ? existingData.serviceHistory : [];
        const isFutureDated = effectiveDateYmd > todaySydney && existingServices.length > 0;

        if (isFutureDated) {
            updatePayload = prepareForFirestore({
                scheduledServiceChange: {
                    services: sanitizedServices,
                    monthlyValue: mrr,
                    mrr: mrr,
                    effectiveDate: effectiveDateYmd,
                    requestedAt: nowIso,
                    processedBy: options.updatedBy || 'Staff',
                    notes: options.reason || 'Scheduled Service Update',
                },
                updatedAt: now
            });
        } else {
            const historyUpdate = existingServices.length > 0
                ? {
                    serviceHistory: [
                        {
                            services: existingServices,
                            replacedAt: nowIso,
                            replacedBy: options.updatedBy || 'Staff',
                            reason: options.reason || 'Service Update',
                            effectiveDate: effectiveDateYmd,
                        },
                        ...previousHistory,
                    ],
                }
                : {};

            updatePayload = prepareForFirestore({
                services: sanitizedServices,
                monthlyValue: mrr,
                mrr: mrr,
                estimatedMrr: mrr,
                lastServiceChangeDate: nowIso,
                scheduledServiceChange: null,
                ...historyUpdate,
                updatedAt: now
            });
        }
    } else {
        updatePayload = prepareForFirestore({
            services: sanitizedServices,
            monthlyValue: mrr,
            mrr: mrr,
            estimatedMrr: mrr,
            updatedAt: now
        });
    }

    await updateDoc(leadRef, updatePayload);

    const altCol = colName === 'companies' ? 'leads' : 'companies';
    try {
        const altRef = doc(firestore, altCol, id);
        const altSnap = await getDoc(altRef);
        if (altSnap.exists()) {
            await updateDoc(altRef, updatePayload);
        }
    } catch {
        // Ignore if mirror doc does not exist or cannot be updated
    }

    const isScheduledFuture = Boolean(options?.archiveHistory && effectiveDateYmd > todaySydney);
    const serviceNames = sanitizedServices.map(svc => svc.name).filter(Boolean).join(', ');
    const note = isScheduledFuture
        ? `Scheduled service change for ${effectiveDateYmd}: ${sanitizedServices.length} service(s) — New MRR $${mrr.toFixed(2)}${options?.reason ? ` (${options.reason})` : ''}.`
        : `Services updated: ${sanitizedServices.length} service(s)${serviceNames ? ` (${serviceNames})` : ''} — MRR $${mrr.toFixed(2)}${options?.reason ? ` (${options.reason})` : ''}.`;
    logActivity(id, {
        type: 'Update',
        notes: note,
        ...(options?.updatedBy ? { author: options.updatedBy } : {}),
    }, colName).catch(() => { });
}

async function updateLeadCommReg(id: string, commRegId: string, dynamicScfUrl: string): Promise<void> {
    const colName = await getLeadOrCompanyCollection(id);
    const leadRef = doc(firestore, colName, id);
    await updateDoc(leadRef, {
        commRegId,
        dynamicScfUrl,
        updatedAt: new Date()
    });
}

/**
 * Saves territory analysis results for a single lead in the database.
 */
async function saveLeadTerritoryAudit(
    leadId: string,
    audit: Partial<LeadTerritoryAudit>,
    author?: string
): Promise<void> {
    if (!leadId) return;
    const colName = await getLeadOrCompanyCollection(leadId);
    const leadRef = doc(firestore, colName, leadId);
    const auditData: LeadTerritoryAudit = {
        matchType: audit.matchType || 'missing_address',
        distanceOutsideKm: Number(audit.distanceOutsideKm || 0),
        distanceTier: audit.distanceTier || 'unknown',
        matchedFranchisees: (audit.matchedFranchisees || []).map((f) => ({
            id: String(f.id || ''),
            internalId: String(f.internalId || ''),
            name: String(f.name || ''),
        })),
        nearestFranchisee: audit.nearestFranchisee
            ? {
                id: String(audit.nearestFranchisee.id || ''),
                internalId: String(audit.nearestFranchisee.internalId || ''),
                name: String(audit.nearestFranchisee.name || ''),
            }
            : null,
        nearestSuburb: audit.nearestSuburb
            ? {
                suburb: String(audit.nearestSuburb.suburb || ''),
                postcode: String(audit.nearestSuburb.postcode || ''),
                state: String(audit.nearestSuburb.state || ''),
                ...(audit.nearestSuburb.lat !== undefined ? { lat: audit.nearestSuburb.lat } : {}),
                ...(audit.nearestSuburb.lng !== undefined ? { lng: audit.nearestSuburb.lng } : {}),
            }
            : null,
        ...(audit.coordinates ? { coordinates: audit.coordinates } : {}),
        analyzedAt: audit.analyzedAt || new Date().toISOString(),
        ...(author || audit.analyzedBy ? { analyzedBy: author || audit.analyzedBy } : {}),
    };

    await updateDoc(leadRef, {
        territoryAudit: auditData,
    });
}

/**
 * Saves territory analysis results for multiple leads in chunks using batch writes.
 */
async function saveBulkLeadTerritoryAudits(
    items: Array<{ leadId: string; audit: Partial<LeadTerritoryAudit> }>,
    author?: string
): Promise<void> {
    if (!items || items.length === 0) return;
    const CHUNK_SIZE = 400;
    const now = new Date().toISOString();

    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
        const chunk = items.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(firestore);

        for (const item of chunk) {
            if (!item.leadId) continue;
            const audit = item.audit;
            const auditData: LeadTerritoryAudit = {
                matchType: audit.matchType || 'missing_address',
                distanceOutsideKm: Number(audit.distanceOutsideKm || 0),
                distanceTier: audit.distanceTier || 'unknown',
                matchedFranchisees: (audit.matchedFranchisees || []).map((f) => ({
                    id: String(f.id || ''),
                    internalId: String(f.internalId || ''),
                    name: String(f.name || ''),
                })),
                nearestFranchisee: audit.nearestFranchisee
                    ? {
                        id: String(audit.nearestFranchisee.id || ''),
                        internalId: String(audit.nearestFranchisee.internalId || ''),
                        name: String(audit.nearestFranchisee.name || ''),
                    }
                    : null,
                nearestSuburb: audit.nearestSuburb
                    ? {
                        suburb: String(audit.nearestSuburb.suburb || ''),
                        postcode: String(audit.nearestSuburb.postcode || ''),
                        state: String(audit.nearestSuburb.state || ''),
                        ...(audit.nearestSuburb.lat !== undefined ? { lat: audit.nearestSuburb.lat } : {}),
                        ...(audit.nearestSuburb.lng !== undefined ? { lng: audit.nearestSuburb.lng } : {}),
                    }
                    : null,
                ...(audit.coordinates ? { coordinates: audit.coordinates } : {}),
                analyzedAt: audit.analyzedAt || now,
                ...(author || audit.analyzedBy ? { analyzedBy: author || audit.analyzedBy } : {}),
            };

            const ref = doc(firestore, 'leads', item.leadId);
            batch.update(ref, { territoryAudit: auditData });
        }

        await batch.commit();
    }
}

async function updateUserRoute(uid: string, rid: string, data: any): Promise<void> {
    await updateDoc(doc(firestore, 'users', uid, 'routes', rid), prepareForFirestore(data));
}

async function bulkMoveLeadsToNurtureCampaign(
    leadIds: string[],
    journeyId: string,
    author: string,
    noteText: string,
    keepBucket: boolean = false
): Promise<void> {
    const journeyRef = doc(firestore, 'Journeys', journeyId);
    const journeySnap = await getDoc(journeyRef);
    if (!journeySnap.exists()) {
        throw new Error('Nurture campaign not found');
    }
    const journey = journeySnap.data();
    const journeyName = journey.name || 'Nurture Campaign';
    const startNode = journey.nodes?.find((n: any) => n.type === 'trigger');
    const firstEdge = journey.edges?.find((e: any) => e.source === startNode?.id);
    const initialNodeId = firstEdge ? firstEdge.target : (startNode?.id || 'trigger_1');
    const nowStr = new Date().toISOString();

    const batch = writeBatch(firestore);
    const oldBuckets: Record<string, string> = {};
    try {
        for (const id of leadIds) {
            const snap = await getDoc(doc(firestore, 'leads', id));
            if (snap.exists()) {
                const data = snap.data();
                oldBuckets[id] = data.bucket || (data.fieldSales ? 'field_sales' : 'outbound');
            }
        }
    } catch (e) {
        console.error("Failed to fetch old buckets:", e);
    }

    leadIds.forEach((leadId: string) => {
        const leadRef = doc(firestore, 'leads', leadId);

        if (keepBucket) {
            batch.update(leadRef, {
                activeJourneys: arrayUnion(journeyId)
            });
        } else {
            batch.update(leadRef, {
                bucket: 'nurture',
                fieldSales: false,
                activeJourneys: arrayUnion(journeyId)
            });
            addBucketChangeToBatch(batch, leadId, oldBuckets[leadId] || 'unknown', 'nurture', author);
        }

        const stateRef = doc(firestore, 'leads', leadId, 'journey_states', journeyId);
        batch.set(stateRef, {
            leadId,
            journeyId,
            status: 'active',
            currentNodeId: initialNodeId,
            entryTime: nowStr,
            lastExecutionTime: nowStr,
            executionHistory: [
                {
                    nodeId: startNode?.id || 'trigger_1',
                    nodeType: 'trigger',
                    executedAt: nowStr,
                    actionResult: `Enrolled via Nurture bucket shift by ${author}.`
                }
            ]
        });

        // Add note to lead's notes subcollection
        const noteRef = doc(collection(firestore, 'leads', leadId, 'notes'));
        batch.set(noteRef, {
            content: noteText,
            author,
            date: nowStr,
            syncedWithNetSuite: false
        });

        const activityRef = doc(collection(firestore, 'leads', leadId, 'activity'));
        batch.set(activityRef, prepareForFirestore({
            type: 'Update',
            date: nowStr,
            notes: keepBucket
                ? `Enrolled in nurture campaign '${journeyName}'. Note: ${noteText}`
                : `Moved to Nurture bucket and enrolled in campaign '${journeyName}'. Note: ${noteText}`,
            author
        }));
    });

    await batch.commit();
}

async function logBucketChange(leadId: string, oldBucket: string, newBucket: string, author: string): Promise<void> {
    try {
        let effectiveOldBucket = oldBucket || 'unassigned';
        if ((!oldBucket || oldBucket === 'unassigned') && newBucket === 'account_manager') {
            try {
                const leadRef = doc(firestore, 'leads', leadId);
                const leadSnap = await getDoc(leadRef);
                if (leadSnap.exists()) {
                    const data = leadSnap.data();
                    const src = data?.customerSource || data?.source || data?.leadSource || '';
                    if (typeof src === 'string' && (src === 'Website' || src.toLowerCase() === 'website')) {
                        effectiveOldBucket = 'inbound';
                    }
                }
            } catch (err) {
                // Ignore lookup error and proceed with default
            }
        }
        const historyRef = collection(firestore, 'leads', leadId, 'bucket_history');
        await addDoc(historyRef, {
            oldBucket: effectiveOldBucket,
            newBucket: newBucket || 'unassigned',
            date: new Date().toISOString(),
            author: author || 'System'
        });
    } catch (error) {
        console.error('Failed to log bucket change:', error);
    }
}

function addBucketChangeToBatch(batch: any, leadId: string, oldBucket: string, newBucket: string, author: string): void {
    const historyRef = doc(collection(firestore, 'leads', leadId, 'bucket_history'));
    batch.set(historyRef, {
        oldBucket: oldBucket || 'unassigned',
        newBucket: newBucket || 'unassigned',
        date: new Date().toISOString(),
        author: author || 'System'
    });
}

async function bulkMoveLeadsToBucket(data: any): Promise<void> {
    const batch = writeBatch(firestore);
    const newBucket = data.targetBucket || (data.fieldSales ? 'field_sales' : 'outbound');
    const oldBuckets: Record<string, string> = {};
    try {
        for (const id of data.leadIds) {
            const snap = await getDoc(doc(firestore, 'leads', id));
            if (snap.exists()) {
                const dataSnap = snap.data();
                oldBuckets[id] = dataSnap.bucket || (dataSnap.fieldSales ? 'field_sales' : 'outbound');
            }
        }
    } catch (e) {
        console.error("Failed to fetch old buckets:", e);
    }

    const isMultisiteTarget = isMultiSiteBucket(newBucket);
    const multisiteAm = isMultisiteTarget ? await resolveMultisiteAccountManager() : null;

    data.leadIds.forEach((id: string) => {
        const updatePayload: any = {
            fieldSales: data.fieldSales || newBucket === 'field_sales',
            bucket: newBucket
        };
        if (data.assigneeDisplayName !== undefined) {
            updatePayload.dialerAssigned = data.assigneeDisplayName;
        }
        if (isMultisiteTarget && multisiteAm) {
            updatePayload.accountManagerAssigned = multisiteAm.displayName;
            updatePayload.salesRepAssigned = multisiteAm.displayName;
            updatePayload.accountManagerUid = multisiteAm.uid;
            updatePayload.assignedTo = multisiteAm.uid;
        }
        if (newBucket === 'lpo_plus') {
            updatePayload.lpoPlusOpportunity = true;
            updatePayload.status = 'LPO Opportunity';
            updatePayload.customerStatus = 'LPO Opportunity';
            updatePayload.accountManagerAssigned = data.assigneeDisplayName || "Kerry O'Neill";
        }
        if (newBucket === 'lpo_network') {
            updatePayload.accountManagerAssigned = data.assigneeDisplayName || "Kerry O'Neill";
        }
        batch.update(doc(firestore, 'leads', id), updatePayload);
        addBucketChangeToBatch(batch, id, oldBuckets[id] || 'unknown', newBucket, 'System');
    });
    await batch.commit();
}


async function bulkAssignUnassignedLeads(leadIds: string[], newBucket: string, assignmentMap: Record<string, string>, author: string): Promise<void> {
    const batch = writeBatch(firestore);
    const isMultisiteTarget = isMultiSiteBucket(newBucket);
    const multisiteAm = isMultisiteTarget ? await resolveMultisiteAccountManager() : null;

    leadIds.forEach(id => {
        const updateData: any = { bucket: newBucket };
        if (newBucket === 'outbound') updateData.dialerAssigned = assignmentMap[id];
        if (newBucket === 'field_sales') updateData.fieldRepAssigned = assignmentMap[id];
        if (newBucket === 'inbound') updateData.salesRepAssigned = assignmentMap[id];
        if (newBucket === 'account_manager') updateData.accountManagerAssigned = assignmentMap[id];
        if (newBucket === 'customer_success') updateData.customerSuccessAssigned = assignmentMap[id];
        if (newBucket === 'lpo_network') updateData.accountManagerAssigned = assignmentMap[id] || "Kerry O'Neill";
        if (isMultisiteTarget && multisiteAm) {
            updateData.accountManagerAssigned = multisiteAm.displayName;
            updateData.salesRepAssigned = multisiteAm.displayName;
            updateData.accountManagerUid = multisiteAm.uid;
            updateData.assignedTo = multisiteAm.uid;
        }

        batch.update(doc(firestore, 'leads', id), updateData);
        addBucketChangeToBatch(batch, id, 'unassigned', newBucket, author);
    });
    await batch.commit();
}

async function bulkReassignLeads(
    leadIds: string[],
    newBucket: string,
    assignmentMap: Record<string, string>,
    author: string,
    leadCurrentBuckets?: Record<string, string>
): Promise<void> {
    const isMultisiteTarget = isMultiSiteBucket(newBucket);
    const multisiteAm = isMultisiteTarget ? await resolveMultisiteAccountManager() : null;
    const chunkSize = 450;
    for (let i = 0; i < leadIds.length; i += chunkSize) {
        const chunk = leadIds.slice(i, i + chunkSize);
        const batch = writeBatch(firestore);

        chunk.forEach(id => {
            const updateData: any = { bucket: newBucket };
            if (newBucket === 'outbound') updateData.dialerAssigned = assignmentMap[id] || '';
            if (newBucket === 'field_sales') updateData.fieldRepAssigned = assignmentMap[id] || '';
            if (newBucket === 'inbound') updateData.salesRepAssigned = assignmentMap[id] || '';
            if (newBucket === 'account_manager') updateData.accountManagerAssigned = assignmentMap[id] || '';
            if (newBucket === 'customer_success') updateData.customerSuccessAssigned = assignmentMap[id] || '';
            if (newBucket === 'lpo_network') updateData.accountManagerAssigned = assignmentMap[id] || "Kerry O'Neill";
            if (isMultisiteTarget && multisiteAm) {
                updateData.accountManagerAssigned = multisiteAm.displayName;
                updateData.salesRepAssigned = multisiteAm.displayName;
                updateData.accountManagerUid = multisiteAm.uid;
                updateData.assignedTo = multisiteAm.uid;
            }

            batch.update(doc(firestore, 'leads', id), updateData);
            const oldBucket = leadCurrentBuckets?.[id] || 'unassigned';
            addBucketChangeToBatch(batch, id, oldBucket, newBucket, author);
        });
        await batch.commit();
    }
}

async function markLeadsAsExported(
    leadIds: string[],
    exportedToCompany: string,
    authorName: string,
    authorUid: string,
    notes?: string
): Promise<{ batchId: string; leadCount: number }> {
    const exportedAt = new Date().toISOString();
    const batchId = `EXP-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

    const chunkSize = 450;
    for (let i = 0; i < leadIds.length; i += chunkSize) {
        const chunk = leadIds.slice(i, i + chunkSize);
        const batch = writeBatch(firestore);

        for (const id of chunk) {
            const leadRef = doc(firestore, 'leads', id);
            const entry = { exportedAt, exportedBy: authorName, exportedToCompany, batchId };
            batch.update(leadRef, {
                isExported: true,
                exportedAt,
                exportedBy: authorName,
                exportedToCompany,
                exportBatchId: batchId,
                exportHistory: arrayUnion(entry)
            });
        }
        await batch.commit();
    }

    await addDoc(collection(firestore, 'lead_export_batches'), {
        batchId,
        exportedToCompany,
        exportedBy: authorName,
        exportedByUid: authorUid,
        leadCount: leadIds.length,
        exportedAt,
        leadIds,
        notes: notes || ''
    });

    return { batchId, leadCount: leadIds.length };
}


async function deleteLeadsByCampaign(c: string): Promise<void> {
    const snap = await getDocs(query(collection(firestore, 'leads'), where('customerCampaign', '==', c)));
    const batch = writeBatch(firestore);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
}

async function updateContactSendEmail(id: string, cid: string): Promise<void> {
    const colName = await getLeadOrCompanyCollection(id);
    const contactRef = doc(firestore, colName, id, 'contacts', cid);
    const snap = await getDoc(contactRef);
    if (snap.exists()) {
        await updateDoc(contactRef, { sendEmail: 'yes' });
    } else {
        const altCol = colName === 'companies' ? 'leads' : 'companies';
        const altRef = doc(firestore, altCol, id, 'contacts', cid);
        if ((await getDoc(altRef)).exists()) {
            await updateDoc(altRef, { sendEmail: 'yes' });
        }
    }
}

async function addVisitNote(note: any): Promise<string> {
    const docRef = await addDoc(collection(firestore, 'visitnotes'), {
        status: 'New',
        ...prepareForFirestore(note),
        createdAt: new Date().toISOString()
    });
    return docRef.id;
}

async function getVisitNotes(uid?: string): Promise<VisitNote[]> {
    let q: Query = collection(firestore, 'visitnotes');
    if (uid) q = query(q, where('capturedByUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id } as VisitNote)).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

async function updateVisitNote(id: string, data: any): Promise<void> {
    await updateDoc(doc(firestore, 'visitnotes', id), prepareForFirestore(data));
}

async function deleteVisitNote(id: string): Promise<void> {
    await deleteDoc(doc(firestore, 'visitnotes', id));
}

async function logUpsell(data: any): Promise<string> {
    const docRef = await addDoc(collection(firestore, 'upsells'), prepareForFirestore(data));
    return docRef.id;
}

async function getUpsells(uid?: string): Promise<Upsell[]> {
    let q: Query = collection(firestore, 'upsells');
    if (uid) q = query(q, where('repUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id } as Upsell));
}

async function logDailyArea(data: any): Promise<string> {
    const docRef = await addDoc(collection(firestore, 'daily_area_logs'), { ...prepareForFirestore(data), createdAt: new Date().toISOString() });
    return docRef.id;
}

async function getDailyAreaLogs(date?: string): Promise<DailyDeployment[]> {
    try {
        let q = query(collection(firestore, 'daily_area_logs'), orderBy('date', 'desc'));
        if (date) q = query(q, where('date', '==', date));
        const snap = await getDocs(q);
        const logs = snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id } as DailyDeployment));
        return logs.sort((a, b) => {
            if (a.date !== b.date) return 0;
            return a.startTime.localeCompare(b.startTime);
        });
    } catch (error) {
        console.warn('Failed to fetch daily logs:', error);
        return [];
    }
}

async function deleteDailyAreaLog(id: string): Promise<void> {
    await deleteDoc(doc(firestore, 'daily_area_logs', id));
}

async function getTodayDeploymentForUser(uid: string): Promise<DailyDeployment | null> {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
    const snap = await getDocs(query(collection(firestore, 'daily_area_logs'), where('userId', '==', uid), where('date', '==', today), limit(1)));
    return snap.empty ? null : sanitizeData({ id: snap.docs[0].id, ...snap.docs[0].data() }) as DailyDeployment;
}

async function saveFieldSalesSchedule(id: string, data: any): Promise<void> {
    await setDoc(doc(firestore, 'field_sales_schedules', id), { ...prepareForFirestore(data), updatedAt: new Date().toISOString() });
}

async function deleteFieldSalesSchedule(id: string): Promise<void> {
    await deleteDoc(doc(firestore, 'field_sales_schedules', id));
}

async function getFieldSalesSchedules(): Promise<FieldSalesSchedule[]> {
    const snap = await getDocs(collection(firestore, 'field_sales_schedules'));
    return snap.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id } as FieldSalesSchedule));
}

async function getLeadContacts(leadId: string): Promise<Contact[]> {
    return getSubCollection<Contact>('leads', leadId, 'contacts', documentId());
}

async function getLeadActivity(leadId: string): Promise<Activity[]> {
    return getSubCollection<Activity>('leads', leadId, 'activity', 'date');
}

async function getLeadNotes(leadId: string): Promise<Note[]> {
    return getSubCollection<Note>('leads', leadId, 'notes', 'date');
}

async function getAllNotes(): Promise<Note[]> {
    const snapshot = await getDocs(collectionGroup(firestore, 'notes'));
    return snapshot.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id } as Note));
}

async function getLeadTranscripts(leadId: string): Promise<Transcript[]> {
    return getSubCollection<Transcript>('leads', leadId, 'transcripts', 'date');
}

async function getLeadTasks(leadId: string): Promise<Task[]> {
    return getSubCollection<Task>('leads', leadId, 'tasks', 'dueDate', 'asc');
}

async function mergeLeads(masterLeadId: string, duplicateLeadId: string): Promise<{ success: boolean; localMileMerged: boolean; details?: any }> {
    return mergeMultipleLeads(masterLeadId, [duplicateLeadId]);
}

async function mergeMultipleLeads(targetLeadId: string, sourceLeadIds: string[]): Promise<{ success: boolean; localMileMerged: boolean; details?: any }> {
    let totalContactsCount = 0;
    const validSourceLeadIds = sourceLeadIds.filter(id => id && id !== targetLeadId);

    if (validSourceLeadIds.length === 0) {
        return { success: true, localMileMerged: false };
    }

    // Resolve whether the target record lives in 'companies' (e.g. Won / Account Manager) or 'leads'
    const targetCompSnap = await getDoc(doc(firestore, 'companies', targetLeadId));
    const targetLeadSnap = targetCompSnap.exists() ? null : await getDoc(doc(firestore, 'leads', targetLeadId));
    if (!targetCompSnap.exists() && !targetLeadSnap?.exists()) {
        throw new Error(`Target record "${targetLeadId}" was not found in leads or companies.`);
    }
    const targetCollection: 'companies' | 'leads' = targetCompSnap.exists() ? 'companies' : 'leads';

    type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
    const ops: BatchOp[] = [];

    for (const sourceLeadId of validSourceLeadIds) {
        const sourceCompSnap = await getDoc(doc(firestore, 'companies', sourceLeadId));
        const sourceLeadSnap = sourceCompSnap.exists() ? null : await getDoc(doc(firestore, 'leads', sourceLeadId));
        if (!sourceCompSnap.exists() && !sourceLeadSnap?.exists()) continue;

        const sourceCollection: 'companies' | 'leads' = sourceCompSnap.exists() ? 'companies' : 'leads';
        const sourceRef = doc(firestore, sourceCollection, sourceLeadId);

        // Fetch subcollections from source
        const [
            contacts,
            activity,
            emails,
            notes,
            transcripts,
            tasks,
            appointments,
            invoices,
            bucketHistory,
            companyInsights,
            addresses,
            scorecards,
            localMileJobs,
            services,
            scheduledServices,
            documents
        ] = await Promise.all([
            getSubCollection<any>(sourceCollection, sourceLeadId, 'contacts', documentId()),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'activity', 'date'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'emails', 'sentAt', 'desc'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'notes', 'date'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'transcripts', 'date'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'tasks', 'dueDate', 'asc'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'appointments', 'duedate'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'invoices', 'invoiceDate', 'desc'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'bucket_history', 'date', 'desc'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'company_insights', 'scannedAt', 'desc'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'addresses', documentId()),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'scorecards', 'createdAt'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'localMileJobs', 'createdAt'),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'services', documentId()),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'scheduledServices', documentId()),
            getSubCollection<any>(sourceCollection, sourceLeadId, 'documents', documentId())
        ]);

        totalContactsCount += contacts.length;

        const subcollectionEntries: Array<[string, any[]]> = [
            ['contacts', contacts],
            ['activity', activity],
            ['emails', emails],
            ['notes', notes],
            ['transcripts', transcripts],
            ['tasks', tasks],
            ['appointments', appointments],
            ['invoices', invoices],
            ['bucket_history', bucketHistory],
            ['company_insights', companyInsights],
            ['addresses', addresses],
            ['scorecards', scorecards],
            ['localMileJobs', localMileJobs],
            ['services', services],
            ['scheduledServices', scheduledServices],
            ['documents', documents],
        ];

        for (const [subName, items] of subcollectionEntries) {
            for (const item of items) {
                const { id, ...data } = item;
                const destRef = doc(firestore, targetCollection, targetLeadId, subName, `${id}-${sourceLeadId}`);
                ops.push((b) => b.set(destRef, prepareForFirestore(data)));
            }
        }

        ops.push((b) => b.delete(sourceRef));
    }

    // Master main collection fields remain unchanged; update only duplicate metadata flags and contact count
    ops.push((b) =>
        b.update(doc(firestore, targetCollection, targetLeadId), {
            isDuplicate: false,
            similarLeads: [],
            contactCount: increment(totalContactsCount)
        })
    );

    const mergeLog = {
        type: 'Update',
        notes: `Leads merged. Transferred subcollections from duplicate leads: ${validSourceLeadIds.join(', ')}. Master main lead fields preserved.`,
        date: new Date().toISOString()
    };
    ops.push((b) =>
        b.set(
            doc(firestore, targetCollection, targetLeadId, 'activity', `merge-${Date.now()}`),
            prepareForFirestore(mergeLog)
        )
    );

    // Commit in chunks under Firestore's 500-operation writeBatch limit
    const BATCH_LIMIT = 450;
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const chunk = ops.slice(i, i + BATCH_LIMIT);
        const chunkBatch = writeBatch(firestore);
        for (const op of chunk) {
            op(chunkBatch);
        }
        await chunkBatch.commit();
    }

    // Trigger LocalMile Plus database merge for associated accounts
    let localMileMerged = false;
    let localMileDetails: any = null;
    try {
        const response = await fetch('/api/localmile/merge-accounts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                targetLeadId,
                sourceLeadIds: validSourceLeadIds
            })
        });

        if (response.ok) {
            const json = await response.json();
            localMileMerged = Boolean(json.merged);
            localMileDetails = json;
            console.log(`[mergeMultipleLeads] LocalMile merge outcome:`, json);
        } else {
            console.warn(`[mergeMultipleLeads] LocalMile merge API returned status ${response.status}`);
        }
    } catch (lmErr) {
        console.error(`[mergeMultipleLeads] Error invoking LocalMile merge API:`, lmErr);
    }

    return {
        success: true,
        localMileMerged,
        details: localMileDetails
    };
}

async function getAllTasks(): Promise<Task[]> {
    const snapshot = await getDocs(collectionGroup(firestore, 'tasks'));
    return snapshot.docs.map(doc => ({ ...sanitizeData(doc.data()), id: doc.id } as Task));
}

let cachedFranchisees: import('@/lib/types').Franchisee[] | null = null;
let cachedFranchiseesPromise: Promise<import('@/lib/types').Franchisee[]> | null = null;

async function getAllFranchisees(forceRefresh = false): Promise<import('@/lib/types').Franchisee[]> {
    if (!forceRefresh && cachedFranchisees) {
        return cachedFranchisees;
    }
    if (!forceRefresh && cachedFranchiseesPromise) {
        return cachedFranchiseesPromise;
    }
    cachedFranchiseesPromise = (async () => {
        try {
            const snapshot = await getDocs(collection(firestore, 'franchisees'));
            const list = snapshot.docs.map(doc => {
                const data = doc.data() || {};
                return {
                    id: doc.id,
                    internalId: data.internalId || data.prospectPlusId || data.id || doc.id,
                    ...data
                } as import('@/lib/types').Franchisee;
            });
            const sorted = list.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
            cachedFranchisees = sorted;
            registerFranchiseesInCache(sorted);
            return sorted;
        } catch (error) {
            console.error("Failed to fetch franchisees:", error);
            cachedFranchiseesPromise = null;
            return [];
        }
    })();
    return cachedFranchiseesPromise;
}

import { operatorMatchesFranchisee } from '@/lib/operator-franchisee-utils';
import { authFetch } from '@/lib/auth-fetch';

async function getOperatorsForFranchisee(
    franchiseeId: string | number,
    options?: { franchiseeName?: string; aliasIds?: Array<string | number | undefined | null> }
): Promise<import('@/lib/types').Operator[]> {
    try {
        const targetIds = new Set<string>();
        const addId = (val: string | number | undefined | null) => {
            if (val === null || val === undefined) return;
            const s = String(val).trim();
            if (s) targetIds.add(s);
        };
        addId(franchiseeId);
        options?.aliasIds?.forEach(addId);

        const targetNames = new Set<string>();
        if (options?.franchiseeName?.trim()) {
            targetNames.add(options.franchiseeName.trim().toLowerCase());
        }

        // Resolve canonical franchisee aliases & name from cached franchisees if name wasn't provided
        if (targetIds.size > 0 && targetNames.size === 0) {
            try {
                const allFranchisees = await getAllFranchisees();
                const matched = allFranchisees.find(
                    f => targetIds.has(String(f.internalId)) || targetIds.has(String(f.id))
                );
                if (matched) {
                    addId(matched.internalId);
                    addId(matched.id);
                    if (matched.name?.trim()) {
                        targetNames.add(matched.name.trim().toLowerCase());
                    }
                }
            } catch {
                // Non-fatal: proceed with provided IDs
            }
        }

        if (targetIds.size === 0 && targetNames.size === 0) return [];

        const snap = await getDocs(collection(firestore, 'operators'));
        const operatorsMap = new Map<string, import('@/lib/types').Operator>();

        snap.docs.forEach(docSnap => {
            const data = sanitizeData(docSnap.data()) || {};
            if (operatorMatchesFranchisee(data, targetIds, targetNames)) {
                operatorsMap.set(docSnap.id, {
                    internalId: docSnap.id,
                    ...data,
                } as import('@/lib/types').Operator);
            }
        });

        return Array.from(operatorsMap.values()).sort((a, b) => {
            const nameA = `${a.givenNames || ''} ${a.surname || ''}`.trim();
            const nameB = `${b.givenNames || ''} ${b.surname || ''}`.trim();
            return nameA.localeCompare(nameB);
        });
    } catch (error) {
        console.error("Failed to fetch operators:", error);
        return [];
    }
}

async function getFranchiseeByName(name: string): Promise<import('@/lib/types').Franchisee | null> {
    try {
        if (!name) return null;
        const q = query(collection(firestore, 'franchisees'), where('name', '==', name), limit(1));
        const snapshot = await getDocs(q);
        if (snapshot.empty) return null;

        const doc = snapshot.docs[0];
        return {
            internalId: doc.id,
            ...doc.data()
        } as import('@/lib/types').Franchisee;
    } catch (error) {
        console.error("Failed to fetch franchisee by name:", error);
        return null;
    }
}

export async function findFranchiseeForAddress(city: string, state: string, zip: string): Promise<{ name: string; internalId: string; isMultiple?: boolean }> {
    try {
        const snap = await getDocs(collection(firestore, 'franchisees'));
        const franchisees = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
        const leadCity = city?.toLowerCase().trim();
        const leadState = state?.toLowerCase().trim();
        const leadZip = zip?.toLowerCase().trim();

        if (!leadCity && !leadZip) return { name: 'MailPlus Pty Ltd', internalId: '435' };

        const matches = franchisees.filter(f => {
            const checkTerritory = (tList: any[]) => {
                if (!Array.isArray(tList)) return false;
                return tList.some((t: any) => {
                    const subStr = (t.suburbs || t.suburb || '').toLowerCase();
                    const subMatch = leadCity && (
                        subStr === leadCity ||
                        subStr.includes(leadCity) ||
                        subStr.split(',').map((s: string) => s.trim()).includes(leadCity)
                    );
                    const stateMatch = !leadState || !t.state || t.state.toLowerCase().trim() === leadState;
                    const zipMatch = !leadZip || String(t.post_code || t.postcode || '').toLowerCase().trim() === leadZip;

                    if (leadZip && leadCity) {
                        return zipMatch && subMatch && stateMatch;
                    }
                    if (leadZip) {
                        return zipMatch && stateMatch;
                    }
                    return subMatch && stateMatch;
                });
            };

            const inTerritory = checkTerritory(f.territoryJson);
            const inAusPost = checkTerritory(f.ausPostSuburbsJson);
            return inTerritory || inAusPost;
        });

        if (matches.length >= 1) {
            const matchedFranchisee = matches[0];
            const franchiseeName = matchedFranchisee.name || matchedFranchisee.franchiseeName || 'MailPlus Pty Ltd';
            const franchiseeId = matchedFranchisee.internalId || matchedFranchisee.id || '435';
            return {
                name: franchiseeName,
                internalId: String(franchiseeId),
                isMultiple: matches.length > 1
            };
        }

        return { name: 'MailPlus Pty Ltd', internalId: '435' };
    } catch (error) {
        console.error("Failed to find franchisee for address:", error);
        return { name: 'MailPlus Pty Ltd', internalId: '435' };
    }
}

async function postCreateChildLeadToNetSuite(netSuitePayload: Record<string, any>): Promise<{ success: boolean; leadId?: string; salesRecordInternalId?: string; message?: string }> {
    const auth = getAuth(app);
    const currentUser = auth.currentUser;
    const token = currentUser ? await currentUser.getIdToken() : null;

    const response = await fetch('/api/leads/create-child', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(netSuitePayload),
    });

    const rawText = await response.text();
    let parsed: any = null;
    try {
        parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
        throw new Error(`NetSuite child lead API returned non-JSON response (${response.status}): ${rawText.slice(0, 200)}`);
    }

    if (!response.ok || !parsed?.success || !parsed?.leadId) {
        throw new Error(parsed?.message || `Failed to create child lead in NetSuite (HTTP ${response.status}).`);
    }

    return parsed;
}

async function createChildSiteLead(
    parentLeadId: string,
    companyName: string,
    siteAddress: Address,
    localManager: Contact,
    copiedContacts: Contact[],
    notes?: string,
    authorName?: string,
    companyEmail?: string,
    companyPhone?: string,
    customFranchisee?: { name: string; internalId: string }
): Promise<string> {
    // 1. Find Franchisee based on suburb, state & postcode or custom override
    const franchiseeInfo = (customFranchisee && customFranchisee.name)
        ? customFranchisee
        : await findFranchiseeForAddress(siteAddress.city, siteAddress.state, siteAddress.zip);
    const franchiseeName = franchiseeInfo.name;
    const franchiseeInternalId = franchiseeInfo.internalId;

    // 2. Fetch Parent Lead Data for NetSuite Sync (check leads first, then companies)
    let parentLeadData: any = {};
    try {
        const parentDoc = await getDoc(doc(firestore, 'leads', parentLeadId));
        if (parentDoc.exists()) {
            parentLeadData = parentDoc.data();
        } else {
            const companyDoc = await getDoc(doc(firestore, 'companies', parentLeadId));
            if (companyDoc.exists()) {
                parentLeadData = companyDoc.data();
            }
        }
    } catch (e) {
        console.warn("Could not fetch parent lead data for NetSuite sync", e);
    }

    // Resolve Account Manager for Michael.OHalloran@mailplus.com.au
    const multisiteAm = await resolveMultisiteAccountManager();
    const targetAmName = multisiteAm.displayName;
    const targetAmUid = multisiteAm.uid;

    const resolvedCustomerPhone = companyPhone || localManager.phone || parentLeadData.customerPhone || '1300656595';
    const resolvedCustomerEmail = companyEmail || localManager.email || parentLeadData.customerServiceEmail || 'abc@abc.com';

    // 3. Push to NetSuite (NetSuite will create the lead and return NetSuite internalId)
    const netSuitePayload = {
        companyName: companyName,
        websiteUrl: parentLeadData.websiteUrl || '',
        customerPhone: resolvedCustomerPhone,
        customerServiceEmail: resolvedCustomerEmail,
        abn: parentLeadData.abn || '',
        industryCategory: parentLeadData.industryCategory || '',
        campaign: parentLeadData.campaign || 'Multi-Site Child',
        address: siteAddress,
        contact: {
            firstName: localManager.name?.split(' ')[0] || '',
            lastName: localManager.name?.split(' ').slice(1).join(' ') || '',
            title: localManager.title || 'Local Site Contact',
            email: localManager.email || resolvedCustomerEmail,
            phone: localManager.phone || resolvedCustomerPhone
        },
        franchiseeName: franchiseeName,
        franchiseeInternalId: franchiseeInternalId,
        parentLeadId: parentLeadId,
        parentId: parentLeadId,
        parentCustomer: parentLeadId,
        dialerAssigned: parentLeadData.dialerAssigned || '',
        bucket: 'multisite',
        accountManagerUid: targetAmUid,
        assignedTo: targetAmUid,
    };

    const nsResult = await postCreateChildLeadToNetSuite(netSuitePayload);

    const newLeadId = String(nsResult.leadId);

    // 4. Link the child lead to the parent lead using setDoc with merge
    const childLeadPayload: any = {
        parentLeadId: parentLeadId,
        franchisee: franchiseeName || 'MailPlus Pty Ltd',
        franchiseeName: franchiseeName || 'MailPlus Pty Ltd',
        franchisee_id: franchiseeInternalId || '435',
        franchiseeInternalId: franchiseeInternalId || '435',
        ...(nsResult.salesRecordInternalId ? { salesRecordInternalId: nsResult.salesRecordInternalId } : {}),
        address: siteAddress,
        bucket: 'multisite',
        accountManagerUid: targetAmUid,
        assignedTo: targetAmUid,
        accountManagerAssigned: targetAmName,
        salesRepAssigned: targetAmName,
        customerServiceEmail: resolvedCustomerEmail,
        customerPhone: resolvedCustomerPhone
    };

    if (siteAddress.lat !== undefined && siteAddress.lat !== null) {
        childLeadPayload.latitude = siteAddress.lat;
    }
    if (siteAddress.lng !== undefined && siteAddress.lng !== null) {
        childLeadPayload.longitude = siteAddress.lng;
    }

    await setDoc(doc(firestore, 'leads', newLeadId), prepareForFirestore(childLeadPayload), { merge: true });

    // 5. Log Activity on the new child lead
    const activityRef = collection(firestore, 'leads', newLeadId, 'activity');
    await addDoc(activityRef, prepareForFirestore({
        type: 'Update',
        date: new Date().toISOString(),
        notes: `Lead created as a multi-site child from parent lead ${parentLeadId}.`,
        author: authorName || 'System'
    }));

    // 8. Log initial notes if provided
    if (notes && notes.trim()) {
        try {
            await logNoteActivity(newLeadId, {
                content: notes.trim(),
                author: authorName || 'System',
                date: new Date().toISOString()
            });
        } catch (e) {
            console.warn("Failed to log initial notes on child site lead:", e);
        }
    }

    return newLeadId;
}

async function createScfRecord(leadId: string, data: any): Promise<string> {
    const colName = await getLeadOrCompanyCollection(leadId);
    const now = new Date().toISOString();

    // 1. Auto-cancel all existing active/pending/accepted SCFs for this lead or company so only the new SCF is active
    try {
        const existingScfs = await getScfRecords(leadId, false);
        const nonCancelled = (existingScfs || []).filter((s: any) => s.status !== 'Cancelled');
        for (const oldScf of nonCancelled) {
            try {
                const oldDocRef = doc(firestore, colName, leadId, 'scfs', oldScf.id);
                const oldSnap = await getDoc(oldDocRef);
                const oldTargetRef = oldSnap.exists() ? oldDocRef : doc(firestore, colName === 'companies' ? 'leads' : 'companies', leadId, 'scfs', oldScf.id);
                await updateDoc(oldTargetRef, {
                    status: 'Cancelled',
                    cancelledAt: now,
                    cancelledReason: 'Superseded by newly created SCF',
                    updatedAt: now
                });
            } catch (err) {
                console.warn(`[createScfRecord] Failed to cancel older SCF ${oldScf.id}:`, err);
            }
        }
    } catch (queryErr) {
        console.warn(`[createScfRecord] Error querying prior SCFs to cancel for lead ${leadId}:`, queryErr);
    }

    // 2. Create the new SCF document
    const docRef = await addDoc(collection(firestore, colName, leadId, 'scfs'), prepareForFirestore({
        ...data,
        createdAt: data.createdAt || now,
        updatedAt: data.updatedAt || now,
        createdBy: data.createdBy || data.createdByName || data.createdByEmail || 'Unknown User'
    }));
    await updateDoc(docRef, { id: docRef.id });

    // 3. Link supersededByScfId on the cancelled records for complete auditability
    try {
        const existingScfs = await getScfRecords(leadId, false);
        const justCancelled = (existingScfs || []).filter((s: any) => s.id !== docRef.id && s.status === 'Cancelled' && !s.supersededByScfId);
        for (const oldScf of justCancelled) {
            const oldDocRef = doc(firestore, colName, leadId, 'scfs', oldScf.id);
            const oldSnap = await getDoc(oldDocRef);
            const oldTargetRef = oldSnap.exists() ? oldDocRef : doc(firestore, colName === 'companies' ? 'leads' : 'companies', leadId, 'scfs', oldScf.id);
            await updateDoc(oldTargetRef, { supersededByScfId: docRef.id }).catch(() => { });
        }
    } catch {
        // Non-blocking audit link update
    }

    // 4. Auto-assign Account Manager if an AM different from the lead's assigned AM sends out a quote/signup SCF
    try {
        const senderName = String(data.createdByName || data.createdBy || '').trim();
        const senderEmail = String(data.createdByEmail || '').trim();
        const modeStr = `${data.mode || ''} ${data.type || ''} ${data.scfType || ''}`.toLowerCase();
        const isServiceOrEntityChange = Boolean(
            data.isServiceChange ||
            data.isChangeOfEntity ||
            /service\s*change|change\s*of\s*service|add(?:ing)?\s*(?:new\s*)?service|change\s*of\s*entity/i.test(modeStr)
        );
        const isSarah = /\bsarah\b/i.test(senderName) || senderEmail.toLowerCase().includes('sarah.hart');

        if (senderName && senderName !== 'Unknown User' && !isServiceOrEntityChange && !isSarah) {
            const amRoleSet = new Set(['account manager', 'account managers', 'sales manager', 'am']);
            const normRole = (r: unknown) => String(r || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
            let senderIsAm = false;
            let resolvedAmName = senderName;
            let resolvedAmUid: string | undefined;

            const usersRef = collection(firestore, 'users');
            const userSnap = senderEmail
                ? await getDocs(query(usersRef, where('email', '==', senderEmail), limit(1)))
                : await getDocs(query(usersRef, where('displayName', '==', senderName), limit(1)));

            if (!userSnap.empty) {
                const uDoc = userSnap.docs[0];
                const u = uDoc.data() as any;
                const roles = [u.role, u.activeRole, ...(Array.isArray(u.assignedRoles) ? u.assignedRoles : [])].map(normRole);
                senderIsAm = roles.some((r) => amRoleSet.has(r));
                if (u.displayName) resolvedAmName = String(u.displayName).trim();
                resolvedAmUid = uDoc.id;
            }

            if (senderIsAm) {
                const leadRef = doc(firestore, 'leads', leadId);
                const compRef = doc(firestore, 'companies', leadId);
                const [leadSnap, compSnap] = await Promise.all([
                    getDoc(leadRef).catch(() => null),
                    getDoc(compRef).catch(() => null),
                ]);
                const targetSnap = leadSnap?.exists() ? leadSnap : compSnap?.exists() ? compSnap : null;
                const previousAm = String(targetSnap?.data()?.accountManagerAssigned || '').trim();

                if (previousAm.toLowerCase() !== resolvedAmName.toLowerCase()) {
                    const amUpdate: Record<string, any> = {
                        accountManagerAssigned: resolvedAmName,
                        updatedAt: now,
                    };
                    if (resolvedAmUid) amUpdate.accountManagerUid = resolvedAmUid;

                    const updates: Promise<any>[] = [];
                    if (leadSnap?.exists()) updates.push(updateDoc(leadRef, amUpdate).catch(() => {}));
                    if (compSnap?.exists()) updates.push(updateDoc(compRef, amUpdate).catch(() => {}));
                    await Promise.all(updates);

                    await logActivity(leadId, {
                        type: 'Note',
                        notes: `Account Manager automatically updated from "${previousAm || 'Unassigned'}" to "${resolvedAmName}" because ${resolvedAmName} sent out the ${data.isResell ? 'resell' : 'quote / signup'} SCF (${docRef.id}).`,
                        author: resolvedAmName,
                        ...(senderEmail ? { email: senderEmail } : {}),
                    }).catch(() => {});
                }
            }
        }
    } catch (amSyncErr) {
        console.warn(`[createScfRecord] Non-blocking AM auto-sync failed for ${leadId}:`, amSyncErr);
    }

    return docRef.id;
}

export function isScfSignedOrAccepted(scfData: any): boolean {
    if (!scfData) return false;
    const status = scfData.status || '';
    if (status === 'Cancelled' || status === 'Superseded') return false;
    return status === 'Accepted' || status === 'Signed' || status === 'Quote Accepted';
}

async function getScfRecord(leadId: string, scfId: string): Promise<any> {
    const colName = await getLeadOrCompanyCollection(leadId);
    const docSnap = await getDoc(doc(firestore, colName, leadId, 'scfs', scfId));
    if (docSnap.exists()) return { id: docSnap.id, ...docSnap.data() };
    const altCol = colName === 'companies' ? 'leads' : 'companies';
    const altSnap = await getDoc(doc(firestore, altCol, leadId, 'scfs', scfId));
    if (altSnap.exists()) return { id: altSnap.id, ...altSnap.data() };
    return null;
}

async function reconcileLeadScfStatuses(leadId: string): Promise<any[]> {
    const colName = await getLeadOrCompanyCollection(leadId);
    const snap = await getDocs(collection(firestore, colName, leadId, 'scfs'));
    let records = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    if (records.length === 0) {
        const altCol = colName === 'companies' ? 'leads' : 'companies';
        const altSnap = await getDocs(collection(firestore, altCol, leadId, 'scfs'));
        records = altSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }
    if (!records || records.length <= 1) return records;

    // Identify all accepted records
    const acceptedRecords = records.filter(
        (s: any) => s.status === 'Accepted' || s.status === 'Signed' || (s.status !== 'Cancelled' && (s.acceptedAt || s.signedAt))
    );

    if (acceptedRecords.length > 1) {
        // Sort descending: newest accepted first
        acceptedRecords.sort((a: any, b: any) => {
            const dateA = new Date(a.acceptedAt || a.createdAt || 0).getTime();
            const dateB = new Date(b.acceptedAt || b.createdAt || 0).getTime();
            return dateB - dateA;
        });

        const latestAccepted = acceptedRecords[0];
        const olderAccepted = acceptedRecords.slice(1);
        const now = new Date().toISOString();

        for (const oldScf of olderAccepted) {
            try {
                const oldDocRef = doc(firestore, colName, leadId, 'scfs', oldScf.id);
                const oldSnap = await getDoc(oldDocRef);
                const oldTargetRef = oldSnap.exists() ? oldDocRef : doc(firestore, colName === 'companies' ? 'leads' : 'companies', leadId, 'scfs', oldScf.id);
                await updateDoc(oldTargetRef, {
                    status: 'Cancelled',
                    cancelledAt: now,
                    cancelledReason: `Auto-reconciled: duplicate accepted SCF superseded by latest agreement (${latestAccepted.id})`,
                    supersededByScfId: latestAccepted.id,
                    updatedAt: now
                });
                (oldScf as any).status = 'Cancelled';
                (oldScf as any).cancelledAt = now;
                (oldScf as any).cancelledReason = `Auto-reconciled: duplicate accepted SCF superseded by latest agreement (${latestAccepted.id})`;
                (oldScf as any).supersededByScfId = latestAccepted.id;
            } catch (err) {
                console.warn(`[reconcileLeadScfStatuses] Failed to reconcile duplicate accepted SCF ${oldScf.id}:`, err);
            }
        }
    }

    return records;
}

async function getScfRecords(leadId: string, autoReconcile = true): Promise<any[]> {
    const colName = await getLeadOrCompanyCollection(leadId);
    const snap = await getDocs(collection(firestore, colName, leadId, 'scfs'));
    let records = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    if (records.length === 0) {
        const altCol = colName === 'companies' ? 'leads' : 'companies';
        const altSnap = await getDocs(collection(firestore, altCol, leadId, 'scfs'));
        records = altSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }

    if (autoReconcile && records.length > 1) {
        const acceptedCount = records.filter(
            (s: any) => s.status === 'Accepted' || s.status === 'Signed' || (s.status !== 'Cancelled' && (s.acceptedAt || s.signedAt))
        ).length;
        if (acceptedCount > 1) {
            records = await reconcileLeadScfStatuses(leadId);
        }
    }

    return records;
}

async function updateScfStatus(leadId: string, scfId: string, status: 'Pending' | 'Accepted' | 'Cancelled', reason?: string): Promise<void> {
    const existing = await getScfRecord(leadId, scfId);
    if (existing && isScfSignedOrAccepted(existing) && status !== existing.status && status !== 'Cancelled') {
        throw new Error('Signed or accepted Service Commencement Forms cannot be modified or set to pending.');
    }
    const colName = await getLeadOrCompanyCollection(leadId);
    const docRef = doc(firestore, colName, leadId, 'scfs', scfId);
    const docSnap = await getDoc(docRef);
    const targetRef = docSnap.exists() ? docRef : doc(firestore, colName === 'companies' ? 'leads' : 'companies', leadId, 'scfs', scfId);
    const now = new Date().toISOString();
    const updatePayload: any = {
        status,
        updatedAt: now
    };
    if (status === 'Cancelled') {
        updatePayload.cancelledAt = now;
        if (reason) updatePayload.cancelledReason = reason;
    }
    await updateDoc(targetRef, updatePayload);
    logActivity(leadId, {
        type: 'Update',
        notes: `SCF status updated to ${status}${reason ? ` (${reason})` : ''}.`,
    }, colName).catch(() => { });
}

async function updateScfRecord(leadId: string, scfId: string, data: any): Promise<void> {
    const existing = await getScfRecord(leadId, scfId);
    if (existing && isScfSignedOrAccepted(existing)) {
        throw new Error('Signed or accepted Service Commencement Forms are locked and cannot be edited.');
    }
    const colName = await getLeadOrCompanyCollection(leadId);
    const docRef = doc(firestore, colName, leadId, 'scfs', scfId);
    const docSnap = await getDoc(docRef);
    const targetRef = docSnap.exists() ? docRef : doc(firestore, colName === 'companies' ? 'leads' : 'companies', leadId, 'scfs', scfId);
    await updateDoc(targetRef, prepareForFirestore({
        ...data,
        updatedAt: new Date().toISOString()
    }));
    logActivity(leadId, {
        type: 'Update',
        notes: 'SCF details updated.',
    }, colName).catch(() => { });
}

async function updateScfPdfUrl(leadId: string, scfId: string, pdfUrl: string, pdfName?: string, uploadedBy?: string): Promise<void> {
    const now = new Date().toISOString();
    const colName = await getLeadOrCompanyCollection(leadId);
    const docRef = doc(firestore, colName, leadId, 'scfs', scfId);
    const docSnap = await getDoc(docRef);
    const targetRef = docSnap.exists() ? docRef : doc(firestore, colName === 'companies' ? 'leads' : 'companies', leadId, 'scfs', scfId);
    await updateDoc(targetRef, prepareForFirestore({
        uploadedPdfUrl: pdfUrl,
        uploadedPdfName: pdfName || 'SCF_Document.pdf',
        uploadedPdfAt: now,
        uploadedPdfBy: uploadedBy || '',
        updatedAt: now
    }));
    logActivity(leadId, {
        type: 'Update',
        notes: `SCF PDF uploaded: ${pdfName || 'SCF_Document.pdf'}.`,
        ...(uploadedBy ? { author: uploadedBy } : {}),
    }, colName).catch(() => { });
}

async function createMultiFranchiseeChildLead(parentLeadId: string, franchiseeName: string, franchiseeId: string): Promise<string> {
    // 1. Fetch Parent Lead Data
    let parentLeadData: any = {};
    const parentDoc = await getDoc(doc(firestore, 'leads', parentLeadId));
    if (parentDoc.exists()) {
        parentLeadData = parentDoc.data();
    } else {
        throw new Error('Parent lead not found.');
    }

    // 2. Fetch Parent Contacts
    const parentContacts = await getLeadContacts(parentLeadId);
    const primaryContact = parentContacts[0] || {};

    const childCompanyName = `${parentLeadData.companyName} - ${franchiseeName}`;

    // 3. Push to NetSuite (NetSuite will create the lead in NetSuite and return leadId)
    const netSuitePayload = {
        companyName: childCompanyName,
        websiteUrl: parentLeadData.websiteUrl || '',
        customerPhone: parentLeadData.customerPhone || '',
        customerServiceEmail: parentLeadData.customerServiceEmail || '',
        abn: parentLeadData.abn || '',
        industryCategory: parentLeadData.industryCategory || '',
        campaign: parentLeadData.campaign || 'Multi-Franchisee Child',
        address: parentLeadData.address || { street: '', city: '', state: '', zip: '', country: 'Australia' },
        contact: {
            firstName: primaryContact.name?.split(' ')[0] || '',
            lastName: primaryContact.name?.split(' ').slice(1).join(' ') || '',
            title: primaryContact.title || 'Contact',
            email: primaryContact.email || '',
            phone: primaryContact.phone || ''
        },
        franchiseeInternalId: franchiseeId,
        franchiseeName: franchiseeName,
        dialerAssigned: parentLeadData.dialerAssigned || '',
    };

    const nsResult = await postCreateChildLeadToNetSuite(netSuitePayload);

    const newLeadId = String(nsResult.leadId);

    // 4. Create child lead in Firestore
    const childLeadData = {
        ...parentLeadData,
        id: newLeadId,
        companyName: childCompanyName,
        parentLeadId: parentLeadId,
        franchisee: franchiseeName,
        franchisee_id: franchiseeId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
    if (nsResult.salesRecordInternalId) {
        childLeadData.salesRecordInternalId = nsResult.salesRecordInternalId;
    } else {
        delete childLeadData.salesRecordInternalId;
    }
    // remove subcollections or other references that shouldn't be duplicated in root document fields
    delete childLeadData.contacts;
    delete childLeadData.activity;
    delete childLeadData.notes;
    delete childLeadData.tasks;
    delete childLeadData.appointments;
    delete childLeadData.invoices;

    await setDoc(doc(firestore, 'leads', newLeadId), childLeadData);

    // 5. Copy contacts
    const contactsSubRef = collection(firestore, 'leads', newLeadId, 'contacts');
    for (const contact of parentContacts) {
        const { id, ...contactData } = contact;
        if (contactData.name) {
            await addDoc(contactsSubRef, prepareForFirestore({
                ...contactData,
                createdAt: new Date().toISOString()
            }));
        }
    }

    // 6. Log activity on new child lead
    const activityRef = collection(firestore, 'leads', newLeadId, 'activity');
    await addDoc(activityRef, prepareForFirestore({
        type: 'Update',
        date: new Date().toISOString(),
        notes: `Lead created for franchisee "${franchiseeName}" from parent lead ${parentLeadId}.`,
        author: 'System'
    }));

    return newLeadId;
}

async function setupMultiFranchiseeArchitecture(leadId: string, selectedFranchisees: { name: string; id: string }[]): Promise<void> {
    const parentLeadRef = doc(firestore, 'leads', leadId);

    // 1. Update the parent lead in Firestore to MailPlus Pty. Ltd (435)
    await updateDoc(parentLeadRef, {
        franchisee: 'MailPlus Pty. Ltd',
        franchisee_id: '435',
        potentialFranchisees: selectedFranchisees.map(f => f.name),
        updatedAt: new Date().toISOString()
    });

    // 2. Sync parent lead update to NetSuite (Script 1900)
    const parentSnap = await getDoc(parentLeadRef);
    const parentData = parentSnap.data() || {};
    const nsResult = await sendCompanyCustomerUpdateToNetSuite({
        internalId: leadId,
        companyName: parentData.companyName || '',
        email: parentData.customerServiceEmail || '',
        serviceEmail: parentData.customerServiceEmail || '',
        accountsEmail: parentData.customerEmail || '',
        phone: parentData.customerPhone || '',
        website: parentData.websiteUrl || '',
        industry: parentData.industryCategory || '',
        franchiseeId: '435',
        prospectPlusId: leadId,
        abn: parentData.abn || '',
        userEmail: getAuth(app).currentUser?.email || undefined,
    });
    if (!nsResult.success) {
        console.warn(`NetSuite parent update warning: ${nsResult.message}`);
    }

    // 3. Log activity on parent lead
    const activityRef = collection(firestore, 'leads', leadId, 'activity');
    await addDoc(activityRef, prepareForFirestore({
        type: 'Update',
        date: new Date().toISOString(),
        notes: `Multi-franchisee routing enabled. Assigned to MailPlus Pty. Ltd. Servicing franchisees: ${selectedFranchisees.map(f => f.name).join(', ')}.`,
        author: 'System'
    }));

    // 4. Create child leads
    for (const f of selectedFranchisees) {
        await createMultiFranchiseeChildLead(leadId, f.name, f.id);
    }
}

async function getSiblingLeads(parentLeadId: string): Promise<Lead[]> {
    if (!parentLeadId) return [];
    const qLeads1 = query(collection(firestore, 'leads'), where('parentLeadId', '==', parentLeadId));
    const qLeads2 = query(collection(firestore, 'leads'), where('parentCompanyId', '==', parentLeadId));
    const qCompanies1 = query(collection(firestore, 'companies'), where('parentLeadId', '==', parentLeadId));
    const qCompanies2 = query(collection(firestore, 'companies'), where('parentCompanyId', '==', parentLeadId));
    const [snapLeads1, snapLeads2, snapCompanies1, snapCompanies2] = await Promise.all([
        getDocs(qLeads1),
        getDocs(qLeads2),
        getDocs(qCompanies1),
        getDocs(qCompanies2)
    ]);

    const seenLeadIds = new Set<string>();
    const allLeadDocs = [...snapLeads1.docs, ...snapLeads2.docs].filter(d => {
        if (seenLeadIds.has(d.id)) return false;
        seenLeadIds.add(d.id);
        return true;
    });
    const leads = allLeadDocs.map(doc => ({ id: doc.id, isFromCompaniesCollection: false, ...sanitizeData(doc.data()) } as any as Lead));
    const seenCompanyIds = new Set<string>();
    const allCompanyDocs = [...snapCompanies1.docs, ...snapCompanies2.docs].filter(d => {
        if (seenCompanyIds.has(d.id)) return false;
        seenCompanyIds.add(d.id);
        return true;
    });

    const companies = allCompanyDocs.map(doc => {
        const data = sanitizeData(doc.data() || {});
        let address = data.address;
        if (!address && (data.street || data.city || data.state || data.zip || data.country)) {
            address = {
                address1: data.address1,
                street: data.street || '',
                city: data.city || '',
                state: data.state || '',
                zip: data.zip || '',
                country: data.country || ''
            };
        }
        return {
            ...data,
            id: doc.id,
            isFromCompaniesCollection: true,
            isParentLead: data.isParentLead,
            isChildLead: data.isChildLead,
            entityId: data['customerEntityId'] || data['entityId'] || '',
            companyName: data.companyName || 'Unknown Company',
            status: safeGetStatus(data.customerStatus),
            customerStatus: data.customerStatus,
            address: address,
            latitude: data.latitude,
            longitude: data.longitude,
            franchisee: data.franchisee,
            abn: data.abn,
            parentLeadId: data.parentLeadId || data.parentCompanyId,
            parentCompanyId: data.parentCompanyId || data.parentLeadId,
            multiSiteLocations: data.multiSiteLocations,
            profile: data.profile || `A lead for ${data.companyName || 'Unknown Company'}.`
        } as unknown as Lead;
    });

    return [...leads, ...companies];
}

async function duplicateLeadToCompanies(
    leadId: string,
    options?: {
        source?: string;
        isDataManagement?: boolean;
        author?: string;
        authorEmail?: string;
        authorUid?: string;
    }
): Promise<void> {
    try {
        const leadRef = doc(firestore, 'leads', leadId);
        const leadSnap = await getDoc(leadRef);
        if (!leadSnap.exists()) {
            console.error(`Lead with ID ${leadId} not found for duplication.`);
            return;
        }

        const leadData = leadSnap.data();
        const companyRef = doc(firestore, 'companies', leadId);
        const existingCompanySnap = await getDoc(companyRef);
        const isNewCompanyDoc = !existingCompanySnap.exists();
        const alreadyNotified = Boolean(
            existingCompanySnap.exists() && existingCompanySnap.data()?.signupItNotificationSentAt
        );

        // 1. Copy the main document to companies, preserving initial signup AM & signedDate
        const existingCompanyData = existingCompanySnap.exists() ? existingCompanySnap.data() : undefined;
        const signedUpAccountManager =
            existingCompanyData?.signedUpAccountManager ||
            leadData?.signedUpAccountManager ||
            leadData?.accountManagerAssigned ||
            leadData?.salesRepAssigned ||
            undefined;
        const signedDate =
            existingCompanyData?.signedDate ||
            leadData?.signedDate ||
            leadData?.wonDate ||
            new Date().toISOString();
        await setDoc(companyRef, prepareForFirestore({
            ...leadData,
            ...(signedUpAccountManager ? { signedUpAccountManager } : {}),
            signedDate,
        }));

        // 2. Define the subcollections to copy
        const subcollections = [
            'contacts',
            'activity',
            'emails',
            'notes',
            'transcripts',
            'tasks',
            'appointments',
            'invoices',
            'addresses',
            'scfs',
            'services',
            'pricing_table',
            'pricing',
            'company_insights',
            'bucket_history'
        ];

        // 3. For each subcollection, read all docs from leads and write them to companies
        for (const subName of subcollections) {
            const sourceColRef = collection(firestore, 'leads', leadId, subName);
            const sourceSnap = await getDocs(sourceColRef);

            if (!sourceSnap.empty) {
                const destColRef = collection(firestore, 'companies', leadId, subName);
                const batch = writeBatch(firestore);
                sourceSnap.docs.forEach(docSnap => {
                    const destDocRef = doc(destColRef, docSnap.id);
                    batch.set(destDocRef, prepareForFirestore(docSnap.data()));
                });
                await batch.commit();
            }
        }
        console.log(`Successfully duplicated lead ${leadId} to companies collection.`);

        // 4. Send onboarding notification email to mailplusit@mailplus.com.au from the converting user
        if (!options?.isDataManagement && (isNewCompanyDoc || (options?.source === 'signup' && !alreadyNotified))) {
            try {
                const auth = getAuth(app);
                const currentUser = auth.currentUser;
                const converterUid = options?.authorUid || currentUser?.uid || leadData?.convertedByUid || '';
                const converterEmail = options?.authorEmail || currentUser?.email || leadData?.convertedByEmail || '';
                const converterName = options?.author || currentUser?.displayName || leadData?.convertedBy || '';

                await authFetch('/api/notifications/email', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        type: 'lead_signed_up_it_notification',
                        payload: {
                            leadId,
                            converterUid,
                            converterEmail,
                            converterName,
                        },
                    }),
                });
            } catch (notifyErr) {
                console.error(`Failed to send IT signup notification email for ${leadId}:`, notifyErr);
            }
        }
    } catch (error) {
        console.error('Error duplicating lead to companies:', error);
        throw error;
    }
}

async function bulkUpdateDialerAssignmentDate(leadIds: string[], newDate: string): Promise<void> {
    const batch = writeBatch(firestore);
    leadIds.forEach(id => {
        batch.update(doc(firestore, 'leads', id), { assignedToDialerAt: newDate });
    });
    await batch.commit();
}

function extractInvoiceYearMonth(invData: any): string[] {
    const months = new Set<string>();
    const parseToYM = (val: any): string => {
        if (!val) return '';
        const s = String(val).trim();
        if (!s) return '';
        if (/^\d{4}-\d{2}$/.test(s)) return s;
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 7);
        if (s.includes('/')) {
            const parts = s.split('/');
            if (parts.length === 3) {
                const m = parts[1].padStart(2, '0');
                const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
                if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
            }
        }
        const d = new Date(s);
        if (!isNaN(d.getTime())) {
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }
        return '';
    };

    if (invData.billingMonth) {
        const ym = parseToYM(invData.billingMonth);
        if (ym) months.add(ym);
    }
    if (invData.periodStartDate) {
        const ym = parseToYM(invData.periodStartDate);
        if (ym) months.add(ym);
    }
    if (invData.periodEndDate) {
        const ym = parseToYM(invData.periodEndDate);
        if (ym) months.add(ym);
    }
    if (invData.invoiceDate) {
        const ym = parseToYM(invData.invoiceDate);
        if (ym) months.add(ym);
    }
    if (invData.tranDate) {
        const ym = parseToYM(invData.tranDate);
        if (ym) months.add(ym);
    }
    return Array.from(months);
}

function isMpProductsInvoice(invData: any): boolean {
    if (!invData) return false;
    const rawType = String(
        invData.invoiceType || invData.type || invData.invoice_type || ''
    )
        .trim()
        .toLowerCase();
    return (
        rawType === 'mp products' ||
        rawType === 'mp product' ||
        rawType.includes('mp products')
    );
}

function isMpShopInvoice(invData: any): boolean {
    if (!invData) return false;
    const rawType = String(
        invData.invoiceType || invData.type || invData.invoice_type || ''
    )
        .trim()
        .toLowerCase();
    return rawType === 'mp shop' || rawType.includes('mp shop');
}

const EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS = new Set([
    'resource',
    'resources',
    'service invoice',
    'serivce invoice',
    'standard service',
]);

function hasExcludedCustomerInvoicingLineItems(invData: any): boolean {
    if (!invData || typeof invData !== 'object') return false;

    const lineItems = getInvoiceLineItems(invData);

    // When an invoice has no line items at all, InvoiceDetailsDialog renders a fallback
    // line item using `invoice.invoiceType || 'Standard Service'` (e.g. "Service Invoice" with Details "-").
    if (lineItems.length === 0) {
        return true;
    }

    // Check if any parsed line item matches the excluded line items ("Resource", "Service Invoice", etc.)
    const hasExcludedNormalizedItem = lineItems.some((item) => {
        const name = String(item.service || '').trim().toLowerCase();
        return EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS.has(name);
    });
    if (hasExcludedNormalizedItem) {
        return true;
    }

    // Also inspect raw items array directly in case itemName/item/description was stored under another key
    const rawItems =
        invData.items ??
        invData.lineItems ??
        invData.invoiceItems ??
        invData.lines ??
        invData.itemLines;
    if (Array.isArray(rawItems)) {
        for (const raw of rawItems) {
            if (!raw || typeof raw !== 'object') continue;
            const candidates = [
                raw.service,
                raw.itemName,
                raw.item,
                raw.name,
                raw.description,
                raw.serviceName,
                raw.product,
                raw.lineItem,
                raw.title,
            ];
            for (const c of candidates) {
                if (!c) continue;
                const clean = String(c).trim().toLowerCase();
                if (EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS.has(clean)) {
                    return true;
                }
            }
        }
    }

    return false;
}

function isExcludedCustomerInvoicingInvoice(invData: any): boolean {
    if (!invData) return true;
    if (isMpProductsInvoice(invData)) return true;
    if (isMpShopInvoice(invData)) return true;
    if (hasExcludedCustomerInvoicingLineItems(invData)) return true;
    return false;
}

function parseInvoiceTimestamp(inv: any): number {
    if (!inv) return 0;
    const raw = inv.invoiceDate || inv.tranDate || inv.periodEndDate || inv.createdAt || inv.updatedAt;
    if (!raw) return 0;
    if (typeof raw === 'object' && 'seconds' in raw) {
        return Number(raw.seconds) * 1000;
    }
    const s = String(raw).trim();
    if (!s) return 0;
    if (s.includes('/')) {
        const parts = s.split('/');
        if (parts.length === 3) {
            const d = parseInt(parts[0], 10);
            const m = parseInt(parts[1], 10) - 1;
            const y = parts[2].length === 2 ? 2000 + parseInt(parts[2], 10) : parseInt(parts[2], 10);
            const dt = new Date(y, m, d);
            if (!isNaN(dt.getTime())) return dt.getTime();
        }
    }
    const parsed = Date.parse(s);
    return isNaN(parsed) ? 0 : parsed;
}

function mapDocToInvoice(docSnap: { id: string; data: () => any }): Invoice {
    const data = sanitizeData(docSnap.data() || {});
    const rawInvoiceType = String(data.invoiceType || data.type || data.invoice_type || '').trim();
    const lowerInvoiceType = rawInvoiceType.toLowerCase();
    const resolvedInvoiceType =
        !rawInvoiceType ||
            rawInvoiceType === '- None -' ||
            lowerInvoiceType === 'service invoice' ||
            lowerInvoiceType === 'serivce invoice' ||
            lowerInvoiceType === 'serivce' ||
            lowerInvoiceType === 'standard service'
            ? 'Service'
            : rawInvoiceType;
    return {
        id: docSnap.id,
        documentId: docSnap.id,
        invoiceDocumentID: data.invoiceDocumentID || docSnap.id,
        invoiceInternalID: data.invoiceInternalID || '',
        invoiceDate: data.invoiceDate || '',
        invoiceTotal: data.invoiceTotal != null ? data.invoiceTotal : '0.00',
        invoiceURL: data.invoiceURL || '',
        invoiceStatus: data.invoiceStatus || data.status || 'Paid In Full',
        syncedWithNetSuite: data.syncedWithNetSuite !== undefined ? Boolean(data.syncedWithNetSuite) : true,
        items: Array.isArray(data.items) ? data.items : [],
        ...data,
        invoiceType: resolvedInvoiceType,
    } as Invoice;
}

async function getAllCompanyInvoicesFromFirebase(): Promise<Record<string, Invoice[]>> {
    let snap;
    try {
        snap = await getDocs(
            query(collectionGroup(firestore, 'invoices'), orderBy('invoiceDate', 'desc'), limit(5000))
        );
    } catch {
        snap = await getDocs(query(collectionGroup(firestore, 'invoices'), limit(5000)));
    }
    const grouped: Record<string, Invoice[]> = {};

    for (const docSnap of snap.docs) {
        const rawData = docSnap.data() || {};

        const parentCompanyId =
            docSnap.ref.parent?.parent?.id ||
            (rawData.companyId ? String(rawData.companyId) : '') ||
            (rawData.leadId ? String(rawData.leadId) : '');
        if (!parentCompanyId) continue;

        const inv = mapDocToInvoice(docSnap);
        if (!grouped[parentCompanyId]) {
            grouped[parentCompanyId] = [];
        }
        grouped[parentCompanyId].push(inv);
    }

    for (const companyId of Object.keys(grouped)) {
        grouped[companyId].sort((a, b) => {
            const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
            if (diff !== 0) return diff;
            return String(b.id || '').localeCompare(String(a.id || ''));
        });
    }

    return grouped;
}

async function getCompanyInvoicesByIdsFromFirebase(companyIds: string[]): Promise<Record<string, Invoice[]>> {
    if (!companyIds || companyIds.length === 0) return {};
    const grouped: Record<string, Invoice[]> = {};
    const BATCH_SIZE = 25;

    for (let i = 0; i < companyIds.length; i += BATCH_SIZE) {
        const batch = companyIds.slice(i, i + BATCH_SIZE);
        await Promise.all(
            batch.map(async (companyId) => {
                if (!companyId) return;
                try {
                    const invoicesRef = collection(firestore, 'companies', companyId, 'invoices');
                    const snap = await getDocs(invoicesRef);
                    if (snap.empty) return;
                    const list = snap.docs.map((docSnap) => mapDocToInvoice(docSnap));
                    list.sort((a, b) => {
                        const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
                        if (diff !== 0) return diff;
                        return String(b.id || '').localeCompare(String(a.id || ''));
                    });
                    grouped[companyId] = list;
                } catch (err) {
                    console.warn(`Failed to fetch invoices for company ${companyId}:`, err);
                }
            })
        );
    }

    return grouped;
}

/**
 * Resolves the invoice for `yearMonth` and the most recent eligible invoice
 * from a month strictly prior to `yearMonth`.
 */
function resolveMonthAndPriorInvoice(
    docsList: Invoice[],
    yearMonth: string
): { monthInvoice: Invoice | null; lastInvoice: Invoice | null } {
    const monthInvoice =
        docsList.find((inv) => extractInvoiceYearMonth(inv).includes(yearMonth)) || null;
    const lastInvoice =
        docsList.find((inv) => {
            if (inv === monthInvoice) return false;
            const yms = extractInvoiceYearMonth(inv);
            if (yms.includes(yearMonth)) return false;
            return yms.length === 0 || yms.some((ym) => ym < yearMonth);
        }) || null;

    return { monthInvoice, lastInvoice };
}

function resolveInvoicesForMonthFromGrouped(
    groupedInvoices: Record<string, Invoice[]>,
    companyIds: string[],
    yearMonth: string
): {
    monthInvoicesMap: Record<string, Invoice | null>;
    lastInvoicesMap: Record<string, Invoice | null>;
} {
    const monthInvoicesMap: Record<string, Invoice | null> = {};
    const lastInvoicesMap: Record<string, Invoice | null> = {};

    for (const companyId of companyIds) {
        const docsList = (groupedInvoices[companyId] || []).filter(
            (inv) => !isExcludedCustomerInvoicingInvoice(inv)
        );
        const { monthInvoice, lastInvoice } = resolveMonthAndPriorInvoice(docsList, yearMonth);

        monthInvoicesMap[companyId] = monthInvoice;
        lastInvoicesMap[companyId] = lastInvoice;
    }

    return { monthInvoicesMap, lastInvoicesMap };
}

export interface MpProductsMonthSummary {
    count: number;
    totalAmount: number;
    invoiceDocIds: string[];
    invoices: Invoice[];
}

function resolveMpProductsInvoicesForMonthFromGrouped(
    groupedInvoices: Record<string, Invoice[]>,
    companyIds: string[],
    yearMonth: string
): Record<string, MpProductsMonthSummary> {
    const result: Record<string, MpProductsMonthSummary> = {};
    for (const companyId of companyIds) {
        const mpInvoices = (groupedInvoices[companyId] || []).filter((inv) => {
            if (!isMpProductsInvoice(inv)) return false;
            const yms = extractInvoiceYearMonth(inv);
            return yms.includes(yearMonth);
        });
        if (mpInvoices.length > 0) {
            let totalAmount = 0;
            const invoiceDocIds: string[] = [];
            for (const inv of mpInvoices) {
                const amt = Number(inv.invoiceTotal ?? (inv as any).totalAmount ?? 0);
                if (!isNaN(amt)) totalAmount += amt;
                const docId = String(inv.invoiceDocumentID || inv.id || '').trim();
                if (docId) invoiceDocIds.push(docId);
            }
            result[companyId] = {
                count: mpInvoices.length,
                totalAmount,
                invoiceDocIds,
                invoices: mpInvoices,
            };
        }
    }
    return result;
}

async function getInvoiceForCompanyByMonth(companyId: string, yearMonth: string): Promise<{ monthInvoice: Invoice | null; lastInvoice: Invoice | null; previousInvoices: Invoice[] }> {
    if (!companyId) return { monthInvoice: null, lastInvoice: null, previousInvoices: [] };
    try {
        const invoicesRef = collection(firestore, 'companies', companyId, 'invoices');
        const snap = await getDocs(invoicesRef);
        if (snap.empty) return { monthInvoice: null, lastInvoice: null, previousInvoices: [] };

        const docsList: Invoice[] = snap.docs
            .map(docSnap => mapDocToInvoice(docSnap))
            // Exclude MP Products and invoices with excluded line items ("Resource", "Service Invoice") so they do not mark a customer as invoice completed
            .filter(inv => !isExcludedCustomerInvoicingInvoice(inv))
            .sort((a, b) => {
                const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
                if (diff !== 0) return diff;
                return String(b.id || '').localeCompare(String(a.id || ''));
            });

        const { monthInvoice, lastInvoice } = resolveMonthAndPriorInvoice(docsList, yearMonth);
        const previousInvoices = docsList.filter((inv) => {
            if (inv === monthInvoice) return false;
            const yms = extractInvoiceYearMonth(inv);
            if (yms.includes(yearMonth)) return false;
            return yms.length === 0 || yms.some((ym) => ym < yearMonth);
        });

        return { monthInvoice, lastInvoice, previousInvoices };
    } catch (error) {
        console.error(`Failed to fetch invoices for company ${companyId} (${yearMonth}):`, error);
        return { monthInvoice: null, lastInvoice: null, previousInvoices: [] };
    }
}

async function getInvoicesForCompaniesByMonth(
    companyIds: string[],
    yearMonth: string
): Promise<{
    monthInvoicesMap: Record<string, Invoice | null>;
    lastInvoicesMap: Record<string, Invoice | null>;
}> {
    if (!companyIds || companyIds.length === 0) {
        return { monthInvoicesMap: {}, lastInvoicesMap: {} };
    }

    // Only use a full-database collectionGroup scan when fetching for > 250 companies (e.g. global Admin view).
    // For smaller sets (such as a single Franchisee's territory), batched subcollection queries are orders of magnitude faster and avoid WebChannel stream overload.
    if (companyIds.length > 250) {
        try {
            const grouped = await getAllCompanyInvoicesFromFirebase();
            return resolveInvoicesForMonthFromGrouped(grouped, companyIds, yearMonth);
        } catch (err) {
            console.warn('CollectionGroup invoices fetch failed, falling back to batched queries:', err);
        }
    }

    const monthInvoicesMap: Record<string, Invoice | null> = {};
    const lastInvoicesMap: Record<string, Invoice | null> = {};
    const BATCH_SIZE = 25;
    for (let i = 0; i < companyIds.length; i += BATCH_SIZE) {
        const batch = companyIds.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
            batch.map(async (companyId) => {
                const res = await getInvoiceForCompanyByMonth(companyId, yearMonth);
                return { companyId, ...res };
            })
        );
        batchResults.forEach(({ companyId, monthInvoice, lastInvoice }) => {
            monthInvoicesMap[companyId] = monthInvoice;
            lastInvoicesMap[companyId] = lastInvoice;
        });
    }
    return { monthInvoicesMap, lastInvoicesMap };
}

async function getLastInvoiceForCompany(companyId: string): Promise<Invoice | null> {
    if (!companyId) return null;
    try {
        const invoicesRef = collection(firestore, 'companies', companyId, 'invoices');
        const snap = await getDocs(invoicesRef);
        if (snap.empty) return null;
        const docsList: Invoice[] = snap.docs
            .map(docSnap => mapDocToInvoice(docSnap))
            .filter(inv => !isExcludedCustomerInvoicingInvoice(inv))
            .sort((a, b) => {
                const diff = parseInvoiceTimestamp(b) - parseInvoiceTimestamp(a);
                if (diff !== 0) return diff;
                return String(b.id || '').localeCompare(String(a.id || ''));
            });
        return docsList[0] || null;
    } catch (error) {
        console.error(`Failed to fetch last invoice for company ${companyId}:`, error);
        return null;
    }
}

async function getLastInvoicesForCompanies(companyIds: string[]): Promise<Record<string, Invoice | null>> {
    if (!companyIds || companyIds.length === 0) return {};
    const results: Record<string, Invoice | null> = {};
    const BATCH_SIZE = 15;
    for (let i = 0; i < companyIds.length; i += BATCH_SIZE) {
        const batch = companyIds.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
            batch.map(async (companyId) => {
                const inv = await getLastInvoiceForCompany(companyId);
                return { companyId, inv };
            })
        );
        batchResults.forEach(({ companyId, inv }) => {
            results[companyId] = inv;
        });
    }
    return results;
}

async function deleteCompanyInvoiceFromFirebase(
    companyId: string | undefined | null,
    invoiceId: string,
    requestorUid?: string
): Promise<{ success: boolean; deletedCount: number; error?: string }> {
    const cleanInvoiceId = String(invoiceId || '').trim().replace(/^#/, '');
    if (!cleanInvoiceId) {
        return { success: false, deletedCount: 0, error: 'Missing invoiceId' };
    }

    const cleanLower = cleanInvoiceId.toLowerCase();
    const resolvedUid = requestorUid || getAuth(app).currentUser?.uid || '';
    const targetCompanyId = String(companyId || 'any').trim() || 'any';
    let deletedCount = 0;

    // 1. Delete via server API endpoint (handles Admin SDK + in-memory subcollection scan)
    try {
        const res = await fetch(
            `/api/companies/${encodeURIComponent(targetCompanyId)}/invoices/${encodeURIComponent(
                cleanInvoiceId
            )}?requestorUid=${encodeURIComponent(resolvedUid)}`,
            {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ requestorUid: resolvedUid }),
            }
        );
        const data = await res.json().catch(() => null);
        if (res.status === 403) {
            return {
                success: false,
                deletedCount: 0,
                error: data?.message || 'Forbidden: Only Admins and Superadmins can delete invoices.',
            };
        }
        if (res.ok && data?.success) {
            deletedCount += Number(data.deletedCount || 1);
            return { success: true, deletedCount };
        }
    } catch (apiErr) {
        console.warn('API invoice delete fallback warning:', apiErr);
    }

    // 2. Fallback: ensure deletion via client SDK without field queries (avoids FAILED_PRECONDITION index errors)
    if (companyId && companyId !== 'any') {
        for (const colName of ['companies', 'leads'] as const) {
            try {
                const subRef = collection(firestore, colName, companyId, 'invoices');
                const directRef = doc(subRef, cleanInvoiceId);
                const directSnap = await getDoc(directRef);
                if (directSnap.exists()) {
                    await deleteDoc(directRef);
                    deletedCount++;
                }

                const allSnap = await getDocs(subRef);
                for (const d of allSnap.docs) {
                    const data = d.data() || {};
                    const candidates = [
                        d.id,
                        data.invoiceDocumentID,
                        data.invoiceInternalID,
                        data.documentId,
                        data.invoiceNum,
                        data.id,
                    ];
                    const isMatch = candidates.some(
                        (c) => c != null && String(c).replace(/^#/, '').trim().toLowerCase() === cleanLower
                    );
                    if (isMatch) {
                        await deleteDoc(d.ref);
                        deletedCount++;
                    }
                }
            } catch {
                // Ignore client SDK errors if already deleted by server
            }
        }
    }

    if (deletedCount === 0) {
        return {
            success: false,
            deletedCount: 0,
            error: `Invoice #${cleanInvoiceId} could not be found or deleted.`,
        };
    }

    return { success: true, deletedCount };
}

export {
    computeIsAiEnriched,
    safeGetStatus,
    extractInvoiceYearMonth,
    isMpProductsInvoice,
    isMpShopInvoice,
    hasExcludedCustomerInvoicingLineItems,
    isExcludedCustomerInvoicingInvoice,
    mapDocToInvoice,
    parseInvoiceTimestamp,
    getAllCompanyInvoicesFromFirebase,
    getCompanyInvoicesByIdsFromFirebase,
    resolveInvoicesForMonthFromGrouped,
    resolveMpProductsInvoicesForMonthFromGrouped,
    getInvoiceForCompanyByMonth,
    getInvoicesForCompaniesByMonth,
    getLastInvoiceForCompany,
    getLastInvoicesForCompanies,
    deleteCompanyInvoiceFromFirebase,
    bulkUpdateDialerAssignmentDate,
    createMultiFranchiseeChildLead,
    setupMultiFranchiseeArchitecture,
    getSiblingLeads,
    bulkAssignUnassignedLeads,
    bulkReassignLeads,
    markLeadsAsExported,
    getLeadsFromFirebase,
    subscribeLeadsFromFirebase,
    getCompaniesFromFirebase,
    getCompanyFromFirebase,
    getArchivedLeads,
    addContactToLead,
    updateLeadSalesRep,
    updateLeadDialerRep,
    updateLeadAccountManager,
    updateLeadStatus,
    updateLeadSingleBucket,
    duplicateLeadToCompanies,
    logCallActivity,
    logCsCallActivity,
    logNoteActivity,
    updateNoteActivity,
    updateContactInLead,
    upsertLeadContactInFirestore,
    deleteContactFromLead,
    updateLeadDetails,
    saveLeadTerritoryAudit,
    saveBulkLeadTerritoryAudits,
    logActivity,
    getLeadFromFirebase,
    addAdditionalAddress,
    updateAdditionalAddress,
    deleteAdditionalAddress,
    getLeadContacts,
    getLeadActivity,
    getLeadNotes,
    getAllNotes,
    getAllActivities,
    getAllAppointments,
    getAllLeadsForReport,
    getLeadTranscripts,
    updateLeadAvatar,
    getUserPhoneNumber,
    getUserAircallId,
    findActivityByCallId,
    updateActivity,
    updateLeadAiScore,
    updateLeadNextBestAction,
    logTranscriptActivity,
    updateTranscriptAnalysis,
    getAllTranscripts,
    getAllCallActivities,
    logFranchiseeActivity,
    getFranchiseeCallActivities,
    findLeadByPhoneNumber,
    getLeadTasks,
    getAllUserTasks,
    getAllTasks,
    addTaskToLead,
    updateTaskInLead,
    snoozeTaskInLead,
    clearTaskSnoozeInLead,
    updateTaskCompletion,
    deleteTaskFromLead,
    isLostLeadStatus,
    getPendingItemsForLead,
    resolvePendingItemsForLead,
    updateLeadDiscoveryData,
    updateLeadFieldSales,
    updateLeadCheckinQuestions,
    addScorecard,
    updateScorecardAnalysis,
    getAllUsers,
    updateUser,
    deleteUserCompletely,
    unlinkUserFromFranchiseeCompletely,
    createNotification,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    bulkUpdateLeadDialerRep,
    addLeadsToMarketingList,
    removeLeadsFromMarketingList,
    renameMarketingList,
    bulkUpdateFieldSales,
    addCallReview,
    getLastNote,
    getLastActivity,
    createNewLead,
    prospectWebsiteTool,
    checkForDuplicateLead,
    deleteLead,
    deleteCompany,
    bulkDeleteSubCollectionItems,
    getSubCollection,
    saveUserRoute,
    getUserRoutes,
    deleteUserRoute,
    getAllUserRoutes,
    moveUserRoute,
    updateLeadServices,
    updateLeadServices as updateCompanyServices,
    updateLeadCommReg,
    updateUserRoute,
    bulkMoveLeadsToBucket,
    resolveMultisiteAccountManager,
    bulkMoveLeadsToNurtureCampaign,
    deleteLeadsByCampaign,
    updateContactSendEmail,
    getUserActivitiesForPeriod,
    addVisitNote,
    getVisitNotes,
    updateVisitNote,
    deleteVisitNote,
    logUpsell,
    getUpsells,
    logDailyArea,
    getDailyAreaLogs,
    deleteDailyAreaLog,
    getTodayDeploymentForUser,
    saveFieldSalesSchedule,
    deleteFieldSalesSchedule,
    getFieldSalesSchedules,
    findExistingCompanyOrLead,
    mergeLeads,
    mergeMultipleLeads,
    dismissDuplicateWarning,
    getAllFranchisees,
    createChildSiteLead,
    createScfRecord,
    getScfRecord,
    getScfRecords,
    reconcileLeadScfStatuses,
    updateScfStatus,
    updateScfRecord,
    updateScfPdfUrl,
    getFranchiseeByName,
    logBucketChange,
    addBucketChangeToBatch,
    addCompanyInsight,
    getCompanyInsights,
    getOperatorsForFranchisee,
    updateFranchiseeCampaigns,
    ensureLeadFranchiseeId,
    generateProspectPlusIdClient,
};
export async function getServices() {
    const { isSurchargeOrFeeLineItem } = await import('@/lib/surcharges-fees-types');
    const q = query(collection(firestore, 'services'), where('isActive', '==', true));
    const snapshot = await getDocs(q);
    return snapshot.docs
        .map(doc => ({
            id: doc.id,
            ...doc.data()
        }))
        .filter((s: any) => s.isLegacy !== true && !isSurchargeOrFeeLineItem(s)) as any[];
}

async function addCompanyInsight(leadId: string, insight: Omit<CompanyInsight, 'id'>): Promise<string> {
    try {
        const insightsRef = collection(firestore, 'leads', leadId, 'company_insights');
        const docRef = await addDoc(insightsRef, prepareForFirestore({
            ...insight,
            scannedAt: new Date().toISOString()
        }));
        logActivity(leadId, {
            type: 'Update',
            notes: `Company insight added${(insight as any).title ? `: ${(insight as any).title}` : ''}.`,
        }).catch(() => { });
        return docRef.id;
    } catch (error) {
        console.error(`Failed to add company insight for lead ${leadId}:`, error);
        throw new Error(`Failed to save company insight to Firebase`);
    }
}

async function getCompanyInsights(leadId: string): Promise<CompanyInsight[]> {
    try {
        return await getSubCollection<CompanyInsight>('leads', leadId, 'company_insights', 'scannedAt', 'desc');
    } catch (error) {
        console.error(`Failed to get company insights for lead ${leadId}:`, error);
        return [];
    }
}

async function dismissDuplicateWarning(leadId: string): Promise<void> {
    try {
        let updated = false;

        // Check leads collection
        const leadRef = doc(firestore, 'leads', leadId);
        const leadSnap = await getDoc(leadRef);
        if (leadSnap.exists()) {
            await updateDoc(leadRef, {
                ignoreDuplicateWarning: true,
                isDuplicate: false,
                similarLeads: []
            });
            const activityRef = doc(firestore, 'leads', leadId, 'activity', `dismiss-dup-${Date.now()}`);
            await setDoc(activityRef, prepareForFirestore({
                type: 'Update',
                notes: 'User marked record as Not a Duplicate (dismissed duplicate warning).',
                date: new Date().toISOString()
            }));
            updated = true;
        }

        // Check companies collection
        const companyRef = doc(firestore, 'companies', leadId);
        const companySnap = await getDoc(companyRef);
        if (companySnap.exists()) {
            await updateDoc(companyRef, {
                ignoreDuplicateWarning: true,
                isDuplicate: false,
                similarLeads: []
            });
            const activityRef = doc(firestore, 'companies', leadId, 'activity', `dismiss-dup-${Date.now()}`);
            await setDoc(activityRef, prepareForFirestore({
                type: 'Update',
                notes: 'User marked record as Not a Duplicate (dismissed duplicate warning).',
                date: new Date().toISOString()
            }));
            updated = true;
        }

        if (!updated) {
            await updateDoc(leadRef, {
                ignoreDuplicateWarning: true,
                isDuplicate: false,
                similarLeads: []
            });
        }
    } catch (error) {
        console.error("Failed to dismiss duplicate warning:", error);
        throw error;
    }
}


async function updateFranchiseeCampaigns(franchiseeId: string, campaignPriorities: { campaign: string; priority: 'High' | 'Medium' | 'Low' }[]): Promise<void> {
    try {
        const docRef = doc(firestore, 'franchisees', franchiseeId);
        await updateDoc(docRef, {
            campaignPriorities,
            updatedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error(`Failed to update campaigns for franchisee ${franchiseeId}:`, error);
        throw new Error(`Failed to update franchisee campaigns`);
    }
}

async function ensureLeadFranchiseeId(leadId: string, franchiseeName?: string): Promise<string | null> {
    try {
        if (!leadId) return null;
        let leadRef = doc(firestore, 'leads', leadId);
        let leadSnap = await getDoc(leadRef);

        // If not found in leads, check companies (Won leads)
        if (!leadSnap.exists()) {
            leadRef = doc(firestore, 'companies', leadId);
            leadSnap = await getDoc(leadRef);
        }

        if (leadSnap.exists()) {
            const data = leadSnap.data();
            if (data.franchisee_id) {
                return data.franchisee_id;
            }

            const nameToLookup = franchiseeName || data.franchisee;
            if (nameToLookup && nameToLookup !== 'Unassigned') {
                const franchisee = await getFranchiseeByName(nameToLookup);
                if (franchisee && franchisee.internalId) {
                    await updateDoc(leadRef, { franchisee_id: franchisee.internalId });
                    return franchisee.internalId;
                }
            }
        }
    } catch (error) {
        console.error("Failed to ensure franchisee ID:", error);
    }
    return null;
}

/**
 * Checks whether all leads in an LPO Lead Hierarchy (parent and child leads) are synced with NetSuite.
 */
export async function checkLpoHierarchyNetSuiteSync(leadId: string): Promise<{
    isAllSynced: boolean;
    unsyncedCount: number;
    unsyncedNames: string[];
}> {
    try {
        const leadRef = doc(firestore, 'leads', leadId);
        const leadSnap = await getDoc(leadRef);
        if (!leadSnap.exists()) {
            return { isAllSynced: true, unsyncedCount: 0, unsyncedNames: [] };
        }

        const leadData = leadSnap.data();
        const parentId = leadData.isParentLead ? leadId : (leadData.parentLeadId || leadId);

        const allLeads: { id: string; name: string; isSynced: boolean }[] = [];

        if (parentId) {
            const pRef = doc(firestore, 'leads', parentId);
            const pSnap = await getDoc(pRef);
            if (pSnap.exists()) {
                const pData = pSnap.data();
                const isSynced = Boolean(pData.syncedWithNetSuite || pData.netsuiteId || pData.internalid);
                allLeads.push({ id: pSnap.id, name: pData.companyName || pData.lpoName || 'Parent Lead', isSynced });
            }
        }

        const qChild = query(collection(firestore, 'leads'), where('parentLeadId', '==', parentId));
        const childSnap = await getDocs(qChild);
        childSnap.docs.forEach(d => {
            const cData = d.data();
            const isSynced = Boolean(cData.syncedWithNetSuite || cData.netsuiteId || cData.internalid);
            if (!allLeads.some(l => l.id === d.id)) {
                allLeads.push({ id: d.id, name: cData.companyName || cData.lpoName || 'Child Lead', isSynced });
            }
        });

        if (leadData.createdChildLeadIds && Array.isArray(leadData.createdChildLeadIds)) {
            for (const childId of leadData.createdChildLeadIds) {
                if (!allLeads.some(l => l.id === childId)) {
                    try {
                        const cSnap = await getDoc(doc(firestore, 'leads', childId));
                        if (cSnap.exists()) {
                            const cData = cSnap.data();
                            const isSynced = Boolean(cData.syncedWithNetSuite || cData.netsuiteId || cData.internalid);
                            allLeads.push({ id: cSnap.id, name: cData.companyName || cData.lpoName || 'Child Lead', isSynced });
                        }
                    } catch (e) { }
                }
            }
        }

        const unsynced = allLeads.filter(l => !l.isSynced);
        return {
            isAllSynced: unsynced.length === 0,
            unsyncedCount: unsynced.length,
            unsyncedNames: unsynced.map(u => u.name)
        };
    } catch (err) {
        console.warn('Error checking LPO NetSuite sync status:', err);
        return { isAllSynced: true, unsyncedCount: 0, unsyncedNames: [] };
    }
}

/**
 * Synchronizes the parent lead and all child leads in an LPO Lead hierarchy to NetSuite.
 */
export async function syncLpoHierarchyWithNetSuite(parentLeadId: string): Promise<{
    success: boolean;
    count: number;
    newParentDocId?: string;
    message: string;
}> {
    try {
        const parentRef = doc(firestore, 'leads', parentLeadId);
        const parentSnap = await getDoc(parentRef);
        if (!parentSnap.exists()) {
            return { success: false, count: 0, message: 'Parent lead document not found.' };
        }

        const parentData = parentSnap.data();
        const targetParentId = parentData.isParentLead ? parentLeadId : (parentData.parentLeadId || parentLeadId);

        const oldChildIds: string[] = [];
        const qChild = query(collection(firestore, 'leads'), where('parentLeadId', '==', targetParentId));
        const childSnap = await getDocs(qChild);
        childSnap.docs.forEach(d => {
            if (d.id !== targetParentId && !oldChildIds.includes(d.id)) {
                oldChildIds.push(d.id);
            }
        });

        if (parentData.createdChildLeadIds && Array.isArray(parentData.createdChildLeadIds)) {
            parentData.createdChildLeadIds.forEach((id: string) => {
                if (id !== targetParentId && !oldChildIds.includes(id)) {
                    oldChildIds.push(id);
                }
            });
        }

        // 1. Re-key Parent Lead first
        let newParentId = targetParentId;
        const isParentAlreadyNumeric = /^\d+$/.test(targetParentId);

        if (!isParentAlreadyNumeric) {
            const parentRekeyRes = await rekeyLeadToNetSuite(targetParentId);
            if (!parentRekeyRes.success || !parentRekeyRes.newDocId) {
                return {
                    success: false,
                    count: 0,
                    message: `Failed to create Parent lead in NetSuite: ${parentRekeyRes.error || 'Unknown error'}`
                };
            }
            newParentId = parentRekeyRes.newDocId;
        }

        // 2. Re-key each Child Lead and update parentLeadId to point to newParentId
        const newChildIds: string[] = [];

        for (const childId of oldChildIds) {
            const isChildAlreadyNumeric = /^\d+$/.test(childId);
            let newChildId = childId;

            try {
                await updateDoc(doc(firestore, 'leads', childId), {
                    parentLeadId: newParentId,
                    updatedAt: new Date()
                });
            } catch (e) { }

            if (!isChildAlreadyNumeric) {
                const childRekeyRes = await rekeyLeadToNetSuite(childId);
                if (childRekeyRes.success && childRekeyRes.newDocId) {
                    newChildId = childRekeyRes.newDocId;
                }
            }

            try {
                await updateDoc(doc(firestore, 'leads', newChildId), {
                    parentLeadId: newParentId,
                    isChildLead: true,
                    syncedWithNetSuite: true,
                    netsuiteId: newChildId,
                    internalid: newChildId,
                    updatedAt: new Date()
                });
            } catch (e) { }

            newChildIds.push(newChildId);
        }

        // 3. Update Parent Lead doc with newChildIds array
        try {
            await updateDoc(doc(firestore, 'leads', newParentId), {
                createdChildLeadIds: newChildIds,
                isParentLead: true,
                syncedWithNetSuite: true,
                netsuiteId: newParentId,
                internalid: newParentId,
                updatedAt: new Date()
            });
        } catch (e) { }

        // 4. Update linked lpo_leads document if exists with new numeric IDs
        try {
            const lpoIdsToUpdate = new Set<string>();

            const qLpo1 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', targetParentId));
            const lpoSnap1 = await getDocs(qLpo1);
            lpoSnap1.docs.forEach(d => lpoIdsToUpdate.add(d.id));

            if (newParentId !== targetParentId) {
                const qLpo2 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', newParentId));
                const lpoSnap2 = await getDocs(qLpo2);
                lpoSnap2.docs.forEach(d => lpoIdsToUpdate.add(d.id));
            }

            const qLpo3 = query(collection(firestore, 'lpo_leads'), where('linkedLeadId', '==', targetParentId));
            const lpoSnap3 = await getDocs(qLpo3);
            lpoSnap3.docs.forEach(d => lpoIdsToUpdate.add(d.id));

            if (parentData.lpoLeadId) lpoIdsToUpdate.add(parentData.lpoLeadId);
            if (parentData.linkedLpoLeadId) lpoIdsToUpdate.add(parentData.linkedLpoLeadId);

            for (const lpoId of Array.from(lpoIdsToUpdate)) {
                try {
                    const lpoRef = doc(firestore, 'lpo_leads', lpoId);
                    await updateDoc(lpoRef, {
                        createdParentLeadId: newParentId,
                        createdChildLeadIds: newChildIds,
                        linkedLeadId: newParentId,
                        updatedAt: new Date()
                    });
                } catch (e) {
                    console.warn(`Failed to update lpo_leads document ${lpoId} in syncLpoHierarchyWithNetSuite:`, e);
                }
            }
        } catch (e) {
            console.warn('Error updating lpo_leads in syncLpoHierarchyWithNetSuite:', e);
        }

        return {
            success: true,
            count: 1 + newChildIds.length,
            newParentDocId: newParentId,
            message: `Parent lead and ${newChildIds.length} child lead(s) successfully created in NetSuite and converted to numeric NetSuite IDs.`
        };
    } catch (err: any) {
        console.error('Error in syncLpoHierarchyWithNetSuite:', err);
        return {
            success: false,
            count: 0,
            message: err.message || 'Failed to sync and convert LPO hierarchy to NetSuite IDs.'
        };
    }
}

/**
 * Fetches all LPO Parent leads linked to a given franchisee.
/**
 * Helper to match an LPO document to a franchisee across various linking formats:
 * - array of linkedFranchisees (objects { franchiseeId, name } or string IDs/names)
 * - linkedFranchiseeIds or linkedLPOFranchisees array
 * - string fields (companyNameFranchise, linkedFranchiseeName, franchisee, franchiseeName) which may be single or comma-separated
 * - direct ID fields (franchiseeInternalId, franchisee_id, franchiseeId)
 */
function isFranchiseeLinkedToLpo(
    data: any,
    fId: string,
    fName: string,
    fCode?: string
): boolean {
    if (!data) return false;
    const fIdTrim = (fId || '').trim();
    const fNameLower = (fName || '').trim().toLowerCase();
    const fCodeLower = (fCode || '').trim().toLowerCase();

    // 1. Array of linkedFranchisees (objects or strings)
    if (Array.isArray(data.linkedFranchisees)) {
        for (const lf of data.linkedFranchisees) {
            if (typeof lf === 'object' && lf !== null) {
                const lfId = String(lf.franchiseeId || lf.internalId || lf.id || '').trim();
                const lfName = String(lf.name || lf.franchiseeName || '').trim().toLowerCase();
                if (fIdTrim && lfId === fIdTrim) return true;
                if (fNameLower && lfName === fNameLower) return true;
            } else if (typeof lf === 'string') {
                const lfStr = lf.trim();
                if (fIdTrim && lfStr === fIdTrim) return true;
                if (fNameLower && lfStr.toLowerCase() === fNameLower) return true;
            }
        }
    }

    // 2. linkedFranchiseeIds or linkedLPOFranchisees array
    for (const arrField of ['linkedFranchiseeIds', 'linkedLPOFranchisees']) {
        if (Array.isArray(data[arrField])) {
            if (fIdTrim && data[arrField].some((id: any) => String(id).trim() === fIdTrim)) return true;
        }
    }

    // 3. String fields that could be single or comma-separated
    for (const strField of ['companyNameFranchise', 'linkedFranchiseeName', 'franchisee', 'franchiseeName']) {
        const val = data[strField];
        if (typeof val === 'string' && val.trim()) {
            const parts = val.split(',').map((p: string) => p.trim().toLowerCase());
            if (fNameLower && parts.includes(fNameLower)) return true;
            if (fIdTrim && parts.includes(fIdTrim.toLowerCase())) return true;
            if (fCodeLower && parts.includes(fCodeLower)) return true;
        }
    }

    // 4. Direct ID fields
    for (const idField of ['franchiseeInternalId', 'franchisee_id', 'franchiseeId']) {
        const val = String(data[idField] || '').trim();
        if (fIdTrim && val === fIdTrim) return true;
    }

    return false;
}

/**
 * Fetches all LPO Parent leads linked to a given franchisee.
 * Finds leads in 'lpo_leads', 'companies' (lpo_network/isLpoLead), and 'leads' (lpo_network)
 * where the linked franchisee matches the selected franchisee,
 * and extracts the Parent LPO Lead ID and company name.
 */
export async function getLpoParentsForFranchisee(
    franchisee: { internalId: string; name?: string; code?: string }
): Promise<{ id: string; companyName: string }[]> {
    if (!franchisee || !franchisee.internalId) return [];

    const fId = String(franchisee.internalId).trim();
    const fName = franchisee.name ? franchisee.name.trim() : '';
    const fCode = franchisee.code ? franchisee.code.trim() : '';

    const parentMap = new Map<string, string>(); // Map<parentLpoId, companyName>
    const missingParentIds = new Set<string>();

    const addParent = (id: string, name?: string) => {
        if (!id) return;
        const cleanId = String(id).trim();
        if (!cleanId) return;
        const existingName = parentMap.get(cleanId);
        if (!existingName || existingName === cleanId) {
            parentMap.set(cleanId, (name && name.trim()) ? name.trim() : cleanId);
        }
    };

    try {
        // 1. Check 'lpo_leads' collection (Primary source for LPOs)
        const snapLpoLeads = await getDocs(collection(firestore, 'lpo_leads')).catch(() => ({ docs: [] }));
        snapLpoLeads.docs.forEach(d => {
            const data = d.data();
            if (isFranchiseeLinkedToLpo(data, fId, fName, fCode)) {
                const parentId = data.createdParentLeadId || data.linkedLeadId || d.id;
                const pName = data.linkedLeadCompanyName || data.lpoName || data.companyName || d.id;
                addParent(parentId, pName);
                if (data.createdParentLeadId || data.linkedLeadId) {
                    missingParentIds.add(String(data.createdParentLeadId || data.linkedLeadId).trim());
                }
            }
        });

        // 2. Check 'companies' collection where isLpoLead is true or bucket is lpo_network
        const [snapCompLpo, snapCompFran] = await Promise.all([
            getDocs(query(collection(firestore, 'companies'), where('bucket', '==', 'lpo_network'))).catch(() => ({ docs: [] })),
            getDocs(query(collection(firestore, 'companies'), where('linkedLPOFranchisees', 'array-contains', fId))).catch(() => ({ docs: [] }))
        ]);
        const uniqueCompDocs = new Map<string, any>();
        [...snapCompLpo.docs, ...snapCompFran.docs].forEach(d => uniqueCompDocs.set(d.id, d.data()));

        uniqueCompDocs.forEach((data, compId) => {
            if (data.isLpoLead || data.bucket === 'lpo_network' || String(data.customerSource || '').toLowerCase().includes('lpo') || String(data.source || '').toLowerCase().includes('lpo')) {
                if (isFranchiseeLinkedToLpo(data, fId, fName, fCode)) {
                    const parentId = data.parentLeadId || data.parent_lpo_id || compId;
                    const pName = data.companyName || data.name || compId;
                    addParent(parentId, pName);
                }
            }
        });

        // 3. Check 'leads' collection with bucket == 'lpo_network'
        const qLpoNet = query(collection(firestore, 'leads'), where('bucket', '==', 'lpo_network'));
        const snapLeads = await getDocs(qLpoNet).catch(() => ({ docs: [] }));
        snapLeads.docs.forEach(d => {
            const data = d.data();
            if (isFranchiseeLinkedToLpo(data, fId, fName, fCode)) {
                const parentLeadId = data.parentLeadId || data.ausPostParentLpoId || data.linkedLpoLeadId || data.lpoLeadId || (data.isParentLead ? d.id : null);
                if (parentLeadId) {
                    const pName = data.companyName || data.lpoName || data.name || parentLeadId;
                    addParent(parentLeadId, pName);
                    missingParentIds.add(String(parentLeadId).trim());
                } else if (data.isParentLead || !data.isChildLead) {
                    addParent(d.id, data.companyName || data.lpoName || data.name || d.id);
                }
            }
        });

        // Fetch official company/lead details for missing parent IDs in parallel
        if (missingParentIds.size > 0) {
            await Promise.all(
                Array.from(missingParentIds).map(async (pId) => {
                    try {
                        const cDoc = await getDoc(doc(firestore, 'companies', pId));
                        if (cDoc.exists()) {
                            const cData = cDoc.data();
                            const cName = cData?.companyName || cData?.name;
                            if (cName) addParent(pId, cName);
                        } else {
                            const pDoc = await getDoc(doc(firestore, 'leads', pId));
                            if (pDoc.exists()) {
                                const pData = pDoc.data();
                                const pName = pData?.companyName || pData?.lpoName || pData?.name;
                                if (pName) addParent(pId, pName);
                            }
                        }
                    } catch (err) {
                        console.error(`Error fetching parent LPO lead details for ${pId}:`, err);
                    }
                })
            );
        }
    } catch (err) {
        console.error('Error fetching LPO parents for franchisee:', err);
    }

    const result = Array.from(parentMap.entries()).map(([id, companyName]) => ({
        id,
        companyName
    }));

    result.sort((a, b) => a.companyName.localeCompare(b.companyName));
    return result;
}

/**
 * Fetches all available LPO Parents across the entire network (from lpo_leads and LPO companies).
 * Useful as a catalog fallback when a franchisee does not yet have specifically tagged LPOs.
 */
export async function getAllLpoParents(): Promise<{ id: string; companyName: string }[]> {
    const parentMap = new Map<string, string>(); // Map<id, companyName>

    const addParent = (id: string, name?: string) => {
        if (!id) return;
        const cleanId = String(id).trim();
        if (!cleanId) return;
        const cleanName = (name && name.trim()) ? name.trim() : cleanId;
        const existingName = parentMap.get(cleanId);
        if (!existingName || existingName === cleanId) {
            parentMap.set(cleanId, cleanName);
        }
    };

    try {
        const snapLpoLeads = await getDocs(collection(firestore, 'lpo_leads')).catch(() => ({ docs: [] }));
        snapLpoLeads.docs.forEach(d => {
            const data = d.data();
            const parentId = data.createdParentLeadId || data.linkedLeadId || d.id;
            const pName = data.linkedLeadCompanyName || data.lpoName || data.companyName || d.id;
            addParent(parentId, pName);
        });

        const snapLpoCompanies = await getDocs(query(collection(firestore, 'companies'), where('bucket', '==', 'lpo_network'))).catch(() => ({ docs: [] }));
        snapLpoCompanies.docs.forEach(d => {
            const data = d.data();
            const parentId = data.parentLeadId || data.parent_lpo_id || d.id;
            const pName = data.companyName || data.name || d.id;
            addParent(parentId, pName);
        });
    } catch (err) {
        console.error('Error fetching all LPO parents:', err);
    }

    // Deduplicate by companyName: if multiple IDs point to same name, prefer numeric NetSuite/Lead ID
    const byNameMap = new Map<string, { id: string; companyName: string }>();
    parentMap.forEach((companyName, id) => {
        const key = companyName.toLowerCase().trim();
        const existing = byNameMap.get(key);
        if (!existing) {
            byNameMap.set(key, { id, companyName });
        } else {
            const isCurrentNumeric = /^\d+$/.test(id);
            const isExistingNumeric = /^\d+$/.test(existing.id);
            if (isCurrentNumeric && !isExistingNumeric) {
                byNameMap.set(key, { id, companyName });
            }
        }
    });

    const result = Array.from(byNameMap.values());
    result.sort((a, b) => a.companyName.localeCompare(b.companyName));
    return result;
}


