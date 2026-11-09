"use client";

import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { UserRole } from '@/lib/types';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { canAccessCustomerInvoicing, canManageRunSchedules, canAccessAskProspectPlus } from '@/lib/lead-permissions';

interface PermissionsContextType {
  roleAccessMatrix: Record<string, string[]>;
  canView: (feature: string) => boolean;
  loadingPermissions: boolean;
}

const PermissionsContext = createContext<PermissionsContextType>({
  roleAccessMatrix: {},
  canView: () => false,
  loadingPermissions: true,
});

// Default initial configuration based on requirements
export const DEFAULT_ROLE_ACCESS: Record<string, string[]> = {
  executiveDashboard: ['Sales Manager'],
  tickets: ['superadmin', 'Customer Service', 'Marketing Manager', 'Customer Success', 'customer success', 'customer_success'],
  marketingGroup: ['Marketing Manager', 'Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'Customer Service', 'Customer Success', 'customer service', 'customer success', 'customer_service', 'customer_success'],
  fieldSalesD2D: ['Field Sales', 'Field Sales Admin', 'Dashback'],
  captureVisit: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback'],
  visitNotes: ['Lead Gen', 'Lead Gen Admin', 'Field Sales', 'Field Sales Admin', 'Dashback', 'Sales Manager'],
  routesCoverage: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback'],
  teamSchedules: ['Field Sales Admin'],
  newLead: ['Marketing Manager', 'Lead Gen', 'Lead Gen Admin', 'Field Sales Admin', 'Account Managers', 'Account Manager', 'Customer Success', 'Sales Manager', 'Customer Service', 'Outbound Admin', 'Franchisee'],
  outboundLeads: ['user', 'Outbound Admin', 'Lead Gen', 'Lead Gen Admin', 'Franchisee', 'Sales Manager'],
  inboundLeads: ['Lead Gen Admin', 'Sales Manager', 'Account Managers', 'Account Manager', 'Franchisee'],
  importLeads: ['superadmin'],
  inReviewLeads: ['superadmin'],
  unassignedLeads: ['Lead Gen Admin'],
  accountManagerPipeline: ['Sales Manager', 'Account Managers', 'Account Manager'],
  customerSuccessPipeline: ['Customer Success', 'Marketing Manager'],
  reporting: ['Field Sales', 'Field Sales Admin', 'Account Managers', 'Account Manager', 'account managers', 'Sales Manager', 'user', 'Outbound Admin'],
  fieldActivityReport: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback', 'Sales Manager'],
  inboundReporting: ['Lead Gen Admin', 'Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'Marketing Manager'],
  amReporting: ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers'],
  archivedLeads: ['admin', 'Marketing Manager', 'Lead Gen Admin', 'Dashback', 'Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'dialers', 'Dialer', 'user', 'Outbound Admin'],
  deploymentHistory: ['Sales Manager', 'Field Sales Admin'],
  signedCustomers: ['Marketing Manager', 'Lead Gen Admin', 'Franchisee', 'Account Managers', 'Account Manager', 'account managers', 'Customer Success', 'Sales Manager', 'Customer Service', 'Operations', 'operations', 'Operations Manager', 'operations manager'],
  scans: ['superadmin', 'Customer Success', 'Account Managers', 'Account Manager', 'account managers', 'Sales Manager', 'Marketing Manager', 'Customer Service', 'Franchisee', 'franchisee'],
  historyAppointments: ['Marketing Manager', 'user', 'Outbound Admin', 'Lead Gen Admin', 'Dashback', 'Account Managers', 'Account Manager', 'account managers'], // history but not Field Sales/Franchisee
  historyCallsTranscripts: ['Marketing Manager', 'user', 'Outbound Admin', 'Lead Gen Admin', 'Dashback', 'Account Managers', 'Account Manager', 'account managers'], // history but not Field Sales/Franchisee/Field Sales Admin
  checkIns: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback'],
  franchisees: ['Account Managers', 'Account Manager', 'account managers', 'dialers', 'Dialer', 'Marketing Manager', 'Customer Success', 'customer success', 'customer_success', 'Customer Service', 'customer service', 'customer_service', 'Sales Manager', 'Operations', 'operations'],
  territoryMap: ['superadmin', 'admin', 'Franchisee', 'franchisee', 'Executive', 'executive', 'Outbound Admin', 'outbound admin', 'Customer Service', 'customer service', 'customer_service', 'Customer Success', 'customer success', 'customer_success', 'Operations', 'operations'],
  topBarcodesUsers: ['superadmin', 'Marketing Manager', 'Customer Service', 'Customer Success', 'Sales Manager', 'Account Managers', 'Account Manager', 'Franchisee', 'franchisee'],
  lpoLeads: ['superadmin', 'operations', 'admin'],
  franchiseeVerification: ['admin', 'superadmin'],
  customerSuccessOnboarding: ['Customer Success', 'Marketing Manager', 'superadmin', 'admin'],
  multisiteReporting: ['admin', 'superadmin', 'Marketing Manager', 'Customer Success', 'customer success', 'customer_success', 'Account Managers', 'Account Manager', 'account managers', 'Sales Manager'],
  cancellationReporting: ['admin', 'superadmin', 'Marketing Manager', 'marketing manager', 'Customer Success', 'customer success', 'customer_success', 'Customer Service', 'customer service'],
  posthogReporting: ['admin', 'superadmin', 'Marketing Manager', 'marketing manager'],
  revenueAnalysis: ['admin', 'superadmin', 'super user', 'Sales Manager', 'sales manager', 'sales_manager', 'Account Managers', 'Account Manager', 'account managers'],
  customerInvoicing: ['admin', 'superadmin', 'Finance', 'Finance Manager', 'finance', 'finance manager'],
  runSchedules: ['admin', 'superadmin', 'Operations', 'operations', 'Operations Manager', 'operations manager', 'Franchisee', 'franchisee'],
  askProspectPlus: [
    'admin', 'superadmin', 'super user', 'Sales Manager', 'Account Managers', 'Account Manager',
    'Customer Success', 'Customer Service', 'Marketing Manager', 'Operations', 'Operations Manager',
    'Outbound Admin', 'Lead Gen', 'Lead Gen Admin', 'Field Sales', 'Field Sales Admin', 'Dashback',
    'Finance', 'Finance Manager', 'user', 'Dialer', 'dialers'
  ],
};

export const PermissionsProvider = ({ children }: { children: React.ReactNode }) => {
  const { userProfile, loading } = useAuth();
  const [roleAccessMatrix, setRoleAccessMatrix] = useState<Record<string, string[]>>({});
  const [loadingPermissions, setLoadingPermissions] = useState(true);

  useEffect(() => {
    // We can fetch this regardless of user state to have it ready, or only if logged in.
    const matrixDocRef = doc(firestore, 'settings', 'roleAccessMatrix');
    
    // Seed default if it doesn't exist or ensure reporting includes user / Outbound Admin
    const seedDefault = async () => {
        try {
            const snapshot = await getDoc(matrixDocRef);
            if (!snapshot.exists()) {
                await setDoc(matrixDocRef, { features: DEFAULT_ROLE_ACCESS });
            } else {
                const currentFeatures = snapshot.data()?.features || {};
                let needsUpdate = false;

                const currentReporting: string[] = currentFeatures.reporting || [];
                if (!currentReporting.includes('user') || !currentReporting.includes('Outbound Admin')) {
                    currentFeatures.reporting = Array.from(new Set([...currentReporting, 'user', 'Outbound Admin']));
                    needsUpdate = true;
                }

                const currentNewLead: string[] = currentFeatures.newLead || DEFAULT_ROLE_ACCESS.newLead;
                if (!currentNewLead.includes('Outbound Admin') || !currentNewLead.includes('Franchisee')) {
                    currentFeatures.newLead = Array.from(new Set([...currentNewLead, 'Outbound Admin', 'Franchisee']));
                    needsUpdate = true;
                }

                const currentImportLeads: string[] = currentFeatures.importLeads || DEFAULT_ROLE_ACCESS.importLeads;
                if (currentImportLeads.some(r => r !== 'superadmin')) {
                    currentFeatures.importLeads = ['superadmin'];
                    needsUpdate = true;
                }

                const currentArchivedLeads: string[] = currentFeatures.archivedLeads || DEFAULT_ROLE_ACCESS.archivedLeads;
                if (!currentArchivedLeads.includes('Outbound Admin') || !currentArchivedLeads.includes('user')) {
                    currentFeatures.archivedLeads = Array.from(new Set([...currentArchivedLeads, 'Outbound Admin', 'user']));
                    needsUpdate = true;
                }

                const currentTerritoryMap: string[] = currentFeatures.territoryMap || DEFAULT_ROLE_ACCESS.territoryMap;
                if (!currentTerritoryMap.includes('Customer Service') || !currentTerritoryMap.includes('Customer Success') || !currentTerritoryMap.includes('Operations')) {
                    currentFeatures.territoryMap = Array.from(new Set([
                        ...currentTerritoryMap,
                        'Customer Service', 'customer service', 'customer_service',
                        'Customer Success', 'customer success', 'customer_success',
                        'Franchisee', 'franchisee', 'Executive', 'executive', 'Outbound Admin', 'outbound admin',
                        'Operations', 'operations'
                    ]));
                    needsUpdate = true;
                }

                const currentSignedCustomers: string[] = currentFeatures.signedCustomers || DEFAULT_ROLE_ACCESS.signedCustomers;
                if (!currentSignedCustomers.includes('Operations') || !currentSignedCustomers.includes('operations')) {
                    currentFeatures.signedCustomers = Array.from(new Set([
                        ...currentSignedCustomers,
                        'Operations', 'operations', 'Operations Manager', 'operations manager'
                    ]));
                    needsUpdate = true;
                }

                const currentFranchisees: string[] = currentFeatures.franchisees || DEFAULT_ROLE_ACCESS.franchisees;
                if (!currentFranchisees.includes('Customer Service') || !currentFranchisees.includes('Customer Success') || !currentFranchisees.includes('Operations')) {
                    currentFeatures.franchisees = Array.from(new Set([
                        ...currentFranchisees,
                        'Customer Service', 'customer service', 'customer_service',
                        'Customer Success', 'customer success', 'customer_success',
                        'Operations', 'operations'
                    ]));
                    needsUpdate = true;
                }

                const currentHistoryAppointments: string[] = currentFeatures.historyAppointments || DEFAULT_ROLE_ACCESS.historyAppointments;
                if (!currentHistoryAppointments.includes('Outbound Admin')) {
                    currentFeatures.historyAppointments = Array.from(new Set([...currentHistoryAppointments, 'Outbound Admin']));
                    needsUpdate = true;
                }

                const currentHistoryCallsTranscripts: string[] = currentFeatures.historyCallsTranscripts || DEFAULT_ROLE_ACCESS.historyCallsTranscripts;
                if (!currentHistoryCallsTranscripts.includes('Outbound Admin')) {
                    currentFeatures.historyCallsTranscripts = Array.from(new Set([...currentHistoryCallsTranscripts, 'Outbound Admin']));
                    needsUpdate = true;
                }

                if (!currentFeatures.multisiteReporting) {
                    currentFeatures.multisiteReporting = DEFAULT_ROLE_ACCESS.multisiteReporting;
                    needsUpdate = true;
                }

                const currentTickets: string[] = currentFeatures.tickets || DEFAULT_ROLE_ACCESS.tickets;
                if (!currentTickets.includes('Customer Success')) {
                    currentFeatures.tickets = Array.from(new Set([
                        ...currentTickets,
                        'Customer Success', 'customer success', 'customer_success'
                    ]));
                    needsUpdate = true;
                }

                const currentMarketingGroup: string[] = currentFeatures.marketingGroup || DEFAULT_ROLE_ACCESS.marketingGroup;
                if (!currentMarketingGroup.includes('Customer Service') || !currentMarketingGroup.includes('Customer Success')) {
                    currentFeatures.marketingGroup = Array.from(new Set([
                        ...currentMarketingGroup,
                        'Customer Service', 'customer service', 'customer_service',
                        'Customer Success', 'customer success', 'customer_success'
                    ]));
                    needsUpdate = true;
                }

                if (!currentFeatures.revenueAnalysis) {
                    currentFeatures.revenueAnalysis = DEFAULT_ROLE_ACCESS.revenueAnalysis;
                    needsUpdate = true;
                }

                if (!currentFeatures.customerInvoicing) {
                    currentFeatures.customerInvoicing = DEFAULT_ROLE_ACCESS.customerInvoicing;
                    needsUpdate = true;
                }

                if (!currentFeatures.runSchedules) {
                    currentFeatures.runSchedules = DEFAULT_ROLE_ACCESS.runSchedules;
                    needsUpdate = true;
                }

                const currentScans: string[] = currentFeatures.scans || DEFAULT_ROLE_ACCESS.scans;
                if (!currentScans.includes('Franchisee') || !currentScans.includes('franchisee')) {
                    currentFeatures.scans = Array.from(new Set([...currentScans, 'Franchisee', 'franchisee']));
                    needsUpdate = true;
                }

                const currentTopBarcodesUsers: string[] = currentFeatures.topBarcodesUsers || DEFAULT_ROLE_ACCESS.topBarcodesUsers;
                if (!currentTopBarcodesUsers.includes('Franchisee') || !currentTopBarcodesUsers.includes('franchisee')) {
                    currentFeatures.topBarcodesUsers = Array.from(new Set([...currentTopBarcodesUsers, 'Franchisee', 'franchisee']));
                    needsUpdate = true;
                }

                if (needsUpdate) {
                    await setDoc(matrixDocRef, { features: currentFeatures }, { merge: true });
                }
            }
        } catch (e) {
            console.error("Error seeding default permissions:", e);
        }
    };
    seedDefault();

    const unsubscribe = onSnapshot(matrixDocRef, (docSnap) => {
      if (docSnap.exists()) {
        setRoleAccessMatrix(docSnap.data().features || {});
      } else {
        setRoleAccessMatrix(DEFAULT_ROLE_ACCESS);
      }
      setLoadingPermissions(false);
    }, (error) => {
        console.error("Error fetching permissions:", error);
        setRoleAccessMatrix(DEFAULT_ROLE_ACCESS);
        setLoadingPermissions(false);
    });

    return () => unsubscribe();
  }, []);

  const canView = (feature: string): boolean => {
    if (!userProfile) return false;

    // Explicitly restrict importLeads to superadmins only
    if (feature === 'importLeads') {
      return Boolean(userProfile.uid && (SUPER_ADMIN_UIDS.includes(userProfile.uid) || userProfile.activeRole?.toLowerCase() === 'superadmin'));
    }

    if (!userProfile.activeRole) return false;
    
    // Explicitly restrict Franchisee role from reporting, field sales, visit notes, capture visit, and Ask Prospect+
    if (userProfile.activeRole?.toLowerCase() === 'franchisee' && ['reporting', 'inboundReporting', 'fieldActivityReport', 'fieldSalesD2D', 'visitNotes', 'captureVisit', 'askProspectPlus'].includes(feature)) {
      return false;
    }

    if (feature === 'askProspectPlus') {
      return canAccessAskProspectPlus(userProfile, Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)));
    }

    // Explicitly restrict Outbound Reporting from Marketing Manager, Lead Gen Admin, and Dashback
    if (feature === 'reporting' && ['Marketing Manager', 'Lead Gen Admin', 'Dashback'].includes(userProfile.activeRole)) {
      return false;
    }

    // Explicitly restrict Executive Dashboard and Field Activity from Marketing Manager
    if (['executiveDashboard', 'fieldActivityReport'].includes(feature) && ['Marketing Manager'].includes(userProfile.activeRole)) {
      return false;
    }

    // Admin always has access to everything
    if (userProfile.activeRole === 'admin' || userProfile.activeRole?.toLowerCase() === 'admin' || userProfile.activeRole?.toLowerCase() === 'superadmin') return true;

    // Territory map override
    if (feature === 'territoryMap') {
      const roleLower = userProfile.activeRole.toLowerCase();
      if (['admin', 'superadmin', 'franchisee', 'executive', 'outbound admin', 'customer service', 'customer_service', 'customer success', 'customer_success', 'operations'].includes(roleLower) || roleLower.includes('operations')) {
        return true;
      }
    }

    // Franchisees override
    if (feature === 'franchisees') {
      const roleLower = userProfile.activeRole.toLowerCase();
      if (['admin', 'superadmin', 'operations'].includes(roleLower) || roleLower.includes('operations')) {
        return true;
      }
    }

    // Signed Customers override
    if (feature === 'signedCustomers') {
      const roleLower = userProfile.activeRole.toLowerCase();
      if (['admin', 'superadmin', 'operations', 'operations manager'].includes(roleLower) || roleLower.includes('operations')) {
        return true;
      }
    }

    // Special case for ncyhwLtOG1W7TZ43PkYCcObeCAf2 and marketing
    if (feature === 'marketingGroup' && userProfile.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2') return true;

    // Hardcode override for AMs, Sales Managers, Customer Service, and Customer Success to view templates/library & marketing group
    if (feature === 'marketingGroup') {
      const roleLower = userProfile.activeRole.toLowerCase().replace(/_/g, ' ').trim();
      if (['sales manager', 'account managers', 'account manager', 'customer service', 'customer success'].includes(roleLower)) {
        return true;
      }
    }

    // Hardcode override for Dialers and users with role 'user' to view Archived Leads page
    if (feature === 'archivedLeads' && ['dialers', 'Dialer', 'user'].includes(userProfile.activeRole)) {
      return true;
    }

    // Hardcode override for Marketing Manager to access Inbound Reporting
    if (feature === 'inboundReporting' && userProfile.activeRole === 'Marketing Manager') {
      return true;
    }

    // Explicit override for user and Outbound Admin to access Outbound Reporting and History pages
    if (feature === 'reporting' && ['user', 'Outbound Admin'].includes(userProfile.activeRole)) {
      return true;
    }

    if (['historyAppointments', 'historyCallsTranscripts'].includes(feature) && ['Outbound Admin'].includes(userProfile.activeRole)) {
      return true;
    }

    // Explicit override for Franchisee to create leads and view Scans / Top Users / Scan Reporting
    if (['newLead', 'scans', 'topBarcodesUsers'].includes(feature) && (userProfile.activeRole === 'Franchisee' || userProfile.activeRole?.toLowerCase() === 'franchisee')) {
      return true;
    }

    // Explicit override for Revenue Analysis (Admins, Superadmins, Sales Manager, Account Managers)
    if (feature === 'revenueAnalysis') {
      const roleLower = userProfile.activeRole.toLowerCase().replace(/_/g, ' ').trim();
      if (['admin', 'superadmin', 'super user', 'sales manager', 'account manager', 'account managers'].includes(roleLower)) {
        return true;
      }
      if ((userProfile.assignedRoles || []).some((r: any) => ['admin', 'superadmin', 'super user', 'sales manager', 'account manager', 'account managers'].includes(String(r).toLowerCase().replace(/_/g, ' ').trim()))) {
        return true;
      }
    }

    // Explicit override for Customer Invoicing (Admins, Superadmins, or whitelisted franchisee emails)
    if (feature === 'customerInvoicing') {
      return canAccessCustomerInvoicing(userProfile, Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)));
    }

    // Explicit override for Customer Run Schedules (Operations, Admins, Superadmins, and Franchisees)
    if (feature === 'runSchedules') {
      return canManageRunSchedules(userProfile, Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)));
    }

    const firestoreRoles = roleAccessMatrix[feature] || [];
    const defaultRoles = DEFAULT_ROLE_ACCESS[feature] || [];
    const allowedRoles = Array.from(new Set([...firestoreRoles, ...defaultRoles]));
    
    const userRoleNormalized = userProfile.activeRole.toLowerCase().replace(/_/g, ' ').trim();
    return allowedRoles.some(r => r.toLowerCase().replace(/_/g, ' ').trim() === userRoleNormalized);
  };

  return (
    <PermissionsContext.Provider value={{ roleAccessMatrix, canView, loadingPermissions }}>
      {children}
    </PermissionsContext.Provider>
  );
};

export const usePermissions = () => useContext(PermissionsContext);
