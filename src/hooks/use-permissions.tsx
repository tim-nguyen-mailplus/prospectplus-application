"use client";

import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot, getDoc, setDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { UserRole } from '@/lib/types';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  canAccessCustomerInvoicing,
  canManageRunSchedules,
  canAccessAskProspectPlus,
  canAccessAccountingAndFinance,
  canAccessInvoicingCatalog,
  canAccessFranchiseeCommission,
  canAccessFinancialReporting,
  canAccessDebtManagement,
  canAccessDebtReporting,
  canAccessMissingFuelSurcharge,
  canAccessAccountsEnquiriesReporting,
  isExcludedAccountingUser,
} from '@/lib/lead-permissions';
import { EMPTY_NAVIGATION_CONFIG, NavigationConfig, UserAccessOverride, getParentFeatureId } from '@/lib/navigation-config';

interface PermissionsContextType {
  roleAccessMatrix: Record<string, string[]>;
  userOverrides: Record<string, UserAccessOverride>;
  navigationConfig: NavigationConfig;
  canView: (feature: string) => boolean;
  isExplicitUserGrant: (feature: string) => boolean;
  loadingPermissions: boolean;
}

const PermissionsContext = createContext<PermissionsContextType>({
  roleAccessMatrix: {},
  userOverrides: {},
  navigationConfig: EMPTY_NAVIGATION_CONFIG,
  canView: () => false,
  isExplicitUserGrant: () => false,
  loadingPermissions: true,
});

// Default initial configuration based on requirements
export const DEFAULT_ROLE_ACCESS: Record<string, string[]> = {
  executiveDashboard: ['Sales Manager'],
  aiMailbox: ['admin', 'superadmin', 'super user', 'Sales Manager', 'Marketing Manager', 'Account Managers', 'Account Manager', 'account managers'],
  tickets: ['superadmin', 'Customer Service', 'Marketing Manager', 'Marketing Specialist', 'Customer Success', 'customer success', 'customer_success'],
  marketingGroup: ['Marketing Manager', 'Marketing Specialist', 'Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'Customer Service', 'Customer Success', 'customer service', 'customer success', 'customer_service', 'customer_success'],
  fieldSalesD2D: ['Field Sales', 'Field Sales Admin', 'Dashback', 'Marketing Specialist'],
  captureVisit: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback', 'Marketing Specialist'],
  visitNotes: ['Lead Gen', 'Lead Gen Admin', 'Field Sales', 'Field Sales Admin', 'Dashback', 'Sales Manager', 'Marketing Specialist'],
  routesCoverage: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback', 'Marketing Specialist'],
  teamSchedules: ['Field Sales Admin', 'Marketing Specialist'],
  newLead: ['Marketing Manager', 'Marketing Specialist', 'Lead Gen', 'Lead Gen Admin', 'Field Sales Admin', 'Account Managers', 'Account Manager', 'Customer Success', 'Sales Manager', 'Customer Service', 'Outbound Admin', 'Franchisee'],
  outboundLeads: ['user', 'Outbound Admin', 'Lead Gen', 'Lead Gen Admin', 'Franchisee', 'Sales Manager', 'Marketing Specialist'],
  inboundLeads: ['Lead Gen Admin', 'Sales Manager', 'Account Managers', 'Account Manager', 'Franchisee', 'Marketing Specialist'],
  importLeads: ['superadmin', 'Marketing Specialist'],
  inReviewLeads: ['superadmin', 'Marketing Specialist'],
  unassignedLeads: ['Lead Gen Admin', 'Marketing Specialist'],
  accountManagerPipeline: ['Sales Manager', 'Account Managers', 'Account Manager', 'Marketing Specialist'],
  customerSuccessPipeline: ['Customer Success', 'Marketing Manager'],
  reporting: ['Field Sales', 'Field Sales Admin', 'Account Managers', 'Account Manager', 'account managers', 'Sales Manager', 'user', 'Outbound Admin', 'Marketing Specialist'],
  reportBuilder: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'account managers',
    'Customer Service', 'Customer Success', 'Dashback', 'Data Admin', 'Debt Management',
    'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance', 'Finance Manager',
    'Franchisee', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user',
  ],
  appointmentReporting: ['admin', 'superadmin', 'super user', 'Sales Manager', 'Outbound Admin', 'Marketing Specialist'],
  missedCallsReport: ['admin', 'superadmin', 'super user', 'Data Admin', 'Sales Manager', 'Outbound Admin', 'Marketing Specialist'],
  fieldActivityReport: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback', 'Sales Manager'],
  inboundReporting: ['Lead Gen Admin', 'Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'Marketing Manager', 'Marketing Specialist'],
  amReporting: ['Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'Marketing Specialist'],
  customerSuccessReporting: ['Customer Success', 'Marketing Manager', 'Marketing Specialist'],
  archivedLeads: ['admin', 'Marketing Manager', 'Marketing Specialist', 'Lead Gen Admin', 'Dashback', 'Sales Manager', 'Account Managers', 'Account Manager', 'account managers', 'dialers', 'Dialer', 'user', 'Outbound Admin'],
  deploymentHistory: ['Sales Manager', 'Field Sales Admin'],
  signedCustomers: ['Marketing Manager', 'Marketing Specialist', 'Lead Gen Admin', 'Franchisee', 'Account Managers', 'Account Manager', 'account managers', 'Customer Success', 'Sales Manager', 'Customer Service', 'Operations', 'operations', 'Operations Manager', 'operations manager'],
  salesCommissionSignups: ['admin', 'superadmin', 'Sales Manager', 'sales manager', 'sales_manager', 'Finance Manager', 'Finanace Manager', 'finance manager', 'finance_manager'],
  scans: ['superadmin', 'Customer Success', 'Account Managers', 'Account Manager', 'account managers', 'Sales Manager', 'Marketing Manager', 'Marketing Specialist', 'Customer Service', 'Franchisee', 'franchisee'],
  historyAppointments: ['Marketing Manager', 'Marketing Specialist', 'user', 'Outbound Admin', 'Lead Gen Admin', 'Dashback', 'Account Managers', 'Account Manager', 'account managers'], // history but not Field Sales/Franchisee
  historyCallsTranscripts: ['Marketing Manager', 'Marketing Specialist', 'user', 'Outbound Admin', 'Lead Gen Admin', 'Dashback', 'Account Managers', 'Account Manager', 'account managers'], // history but not Field Sales/Franchisee/Field Sales Admin
  unassignedCalls: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'account managers',
    'Customer Service', 'Customer Success', 'Dashback', 'Data Admin', 'Debt Management',
    'Dialer', 'dialers', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Franchisee', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager',
    'Marketing Specialist', 'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user',
  ],
  checkIns: ['Field Sales', 'Field Sales Admin', 'Lead Gen Admin', 'Dashback', 'Marketing Specialist'],
  franchisees: ['Account Managers', 'Account Manager', 'account managers', 'dialers', 'Dialer', 'Marketing Manager', 'Marketing Specialist', 'Customer Success', 'customer success', 'customer_success', 'Customer Service', 'customer service', 'customer_service', 'Sales Manager', 'Operations', 'operations'],
  franchiseeLeaveRegister: [
    'admin', 'superadmin', 'super user', 'Operations', 'Operations Manager',
    'Marketing Manager', 'Customer Service', 'Customer Success',
    'Sales Manager', 'Account Manager', 'Account Managers', 'Finance', 'Debt Management', 'Finance Manager', 'Franchisee'
  ],
  territoryMap: ['superadmin', 'admin', 'Franchisee', 'franchisee', 'Executive', 'executive', 'Outbound Admin', 'outbound admin', 'Customer Service', 'customer service', 'customer_service', 'Customer Success', 'customer success', 'customer_success', 'Operations', 'operations'],
  topBarcodesUsers: ['superadmin', 'Marketing Manager', 'Marketing Specialist', 'Customer Service', 'Customer Success', 'Sales Manager', 'Account Managers', 'Account Manager', 'Franchisee', 'franchisee'],
  parcelStatistics: ['superadmin', 'admin', 'Executive', 'executive', 'Operations', 'operations', 'Operations Manager', 'Marketing Manager', 'Marketing Specialist', 'Customer Service', 'Customer Success', 'Sales Manager', 'Account Managers', 'Account Manager', 'Franchisee', 'franchisee'],
  partnerLodgements: ['superadmin', 'admin', 'Executive', 'executive', 'Operations', 'operations', 'Operations Manager', 'Marketing Manager', 'Marketing Specialist', 'Customer Service', 'Customer Success', 'Sales Manager', 'Account Managers', 'Account Manager', 'Franchisee', 'franchisee'],
  lpoLeads: ['superadmin', 'operations', 'admin'],
  lpoOpportunities: ['superadmin', 'operations', 'admin', 'Marketing Specialist'],
  franchiseeVerification: ['admin', 'superadmin', 'Marketing Specialist'],
  customerSuccessOnboarding: ['Customer Success', 'Marketing Manager', 'superadmin', 'admin'],
  multisiteReporting: ['admin', 'superadmin', 'Marketing Manager', 'Marketing Specialist', 'Customer Success', 'customer success', 'customer_success', 'Account Managers', 'Account Manager', 'account managers', 'Sales Manager'],
  cancellationReporting: ['admin', 'superadmin', 'Marketing Manager', 'marketing manager', 'Customer Success', 'customer success', 'customer_success', 'Customer Service', 'customer service'],
  churnRiskWarning: ['admin', 'superadmin', 'super user', 'Customer Success', 'customer success', 'customer_success', 'Customer Service', 'customer service', 'Account Manager', 'Account Managers', 'account managers', 'Sales Manager', 'Marketing Manager', 'Franchisee', 'franchisee'],
  posthogReporting: ['admin', 'superadmin', 'Marketing Manager', 'marketing manager'],
  revenueAnalysis: ['admin', 'superadmin', 'super user', 'Sales Manager', 'sales manager', 'sales_manager', 'Account Managers', 'Account Manager', 'account managers', 'Marketing Specialist'],
  customerInvoicing: ['admin', 'superadmin', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager', 'finance', 'debt management', 'finance manager'],
  accountingAndFinance: ['admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'],
  invoicingCatalog: ['admin', 'superadmin', 'super user', 'Finance Manager', 'Finanace Manager'],
  franchiseeCommission: ['admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'],
  financialReporting: [
    'admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager',
    'Sales Manager', 'Marketing Manager', 'Account Manager', 'Account Managers', 'Operations', 'Operations Manager'
  ],
  debtManagement: ['admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'],
  debtReporting: ['admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'],
  missingFuelSurcharge: ['admin', 'superadmin', 'Finance Manager', 'Finanace Manager'],
  accountsEnquiriesReporting: ['admin', 'superadmin', 'super user', 'Finance Manager', 'Finanace Manager', 'Customer Success', 'Marketing Manager', 'Sales Manager'],
  runSchedules: ['admin', 'superadmin', 'Operations', 'operations', 'Operations Manager', 'operations manager', 'Franchisee', 'franchisee', 'Marketing Specialist'],
  askProspectPlus: [
    'admin', 'superadmin', 'super user', 'Sales Manager', 'Account Managers', 'Account Manager',
    'Customer Success', 'Customer Service', 'Marketing Manager', 'Marketing Specialist', 'Operations', 'Operations Manager',
    'Outbound Admin', 'Lead Gen', 'Lead Gen Admin', 'Field Sales', 'Field Sales Admin', 'Dashback',
    'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager', 'user', 'Dialer', 'dialers'
  ],
  leadProfile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Franchisee', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user', 'Dialer', 'dialers'
  ],
  companyProfile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Franchisee', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  // Profile Button & Action Permissions
  btnLeadMerge: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist', 'Operations',
    'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnLeadEditProfile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnCompleteReSign: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist', 'Operations',
    'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnLeadSaleDeals: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Dashback', 'Field Sales',
    'Field Sales Admin', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnLeadQuoteAndSignup: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Dashback', 'Field Sales',
    'Field Sales Admin', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnSendMultisiteEmail: [
    'admin', 'superadmin', 'super user', 'Sales Manager', 'Account Manager', 'Account Managers'
  ],
  btnResellSendQuote: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Success', 'Dashback',
    'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnNotifyAmUpsell: [
    'admin', 'superadmin', 'Customer Success', 'Customer Service', 'user'
  ],
  btnCreateCustomerInvoice: [
    'admin', 'superadmin', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'
  ],
  btnOrganiseOnboarding: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnLogAccountsEnquiry: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnRequestServiceChange: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnRequestCancellation: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnCancelCustomerDirectly: [
    'admin', 'superadmin'
  ],
  btnLogOutcomeCall: [
    'admin', 'superadmin', 'Sales Manager', 'Lead Gen Admin', 'Field Sales', 'Dashback', 'Field Sales Admin',
    'user', 'Lead Gen', 'Account Manager', 'Account Managers', 'Customer Service', 'Operations', 'Operations Manager'
  ],
  btnLogNote: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnScheduleAppointment: [
    'admin', 'superadmin', 'Sales Manager', 'Lead Gen Admin', 'user', 'Lead Gen', 'Account Manager',
    'Account Managers', 'Customer Service', 'Operations', 'Operations Manager'
  ],
  btnGrantLocalMile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnReactivateLocalMile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnStopFreeTrial: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnDeactivateLocalMile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnTransferLocalMile: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnGrantShipMate: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnChangeBucket: [
    'admin', 'superadmin', 'Sales Manager', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Account Manager', 'Account Managers'
  ],
  btnReassignLead: [
    'admin', 'superadmin', 'Sales Manager', 'Outbound Admin', 'Lead Gen Admin', 'Marketing Manager',
    'Marketing Specialist', 'Account Manager', 'Account Managers'
  ],
  btnRequestLeadAssignment: [
    'admin', 'superadmin', 'Account Manager', 'Account Managers'
  ],
  btnAddToMarketingList: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnEditSignedAddress: [
    'admin', 'superadmin', 'Marketing Specialist'
  ],
  btnChangeFranchisee: [
    'admin', 'superadmin', 'Marketing Specialist', 'Sales Manager', 'Account Manager', 'Account Managers',
    'Customer Service', 'Customer Success', 'Dashback', 'Data Admin', 'Debt Management', 'Field Sales',
    'Field Sales Admin', 'Finanace Manager', 'Finance', 'Finance Manager', 'Lead Gen',
    'Lead Gen Admin', 'Marketing Manager', 'Operations', 'Operations Manager', 'Outbound Admin', 'super user'
  ],
  btnManageInvoicingRules: [
    'admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'
  ],
  btnManageRtaStatus: [
    'admin', 'superadmin', 'super user', 'Finance', 'Debt Management', 'Finance Manager', 'Finanace Manager'
  ],
  btnEmailAleyna: [],
  btnPushToLpoPlus: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
  btnSyncLpoNetSuite: [
    'admin', 'superadmin', 'super user', 'Marketing Specialist', 'Operations', 'Operations Manager'
  ],
  btnReprocessNetSuite1900: [
    'admin', 'superadmin'
  ],
  btnReprocessNetSuiteCancellation: [
    'admin', 'superadmin'
  ],
  btnResendSignupConfirmation: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnCallAircall: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager', 'user'
  ],
  btnSendSms: [
    'admin', 'superadmin', 'super user', 'Account Manager', 'Account Managers', 'Customer Service', 'Customer Success',
    'Dashback', 'Data Admin', 'Debt Management', 'Field Sales', 'Field Sales Admin', 'Finanace Manager', 'Finance',
    'Finance Manager', 'Lead Gen', 'Lead Gen Admin', 'Marketing Manager', 'Marketing Specialist',
    'Operations', 'Operations Manager', 'Outbound Admin', 'Sales Manager'
  ],
};

const FRANCHISEE_RESTRICTED_BUTTONS = new Set([
  'btnLeadSaleDeals',
  'btnGrantLocalMile',
  'btnGrantShipMate',
  'btnReactivateLocalMile',
  'btnDeactivateLocalMile',
  'btnStopFreeTrial',
  'btnTransferLocalMile',
  'btnChangeFranchisee',
  'btnPushToLpoPlus',
  'btnRequestCancellation',
  'btnRequestServiceChange',
  'btnOrganiseOnboarding',
  'btnLogAccountsEnquiry',
  'btnLeadEditProfile',
  'btnLogNote',
  'btnCallAircall',
  'btnEmailAleyna',
]);

export const PermissionsProvider = ({ children }: { children: React.ReactNode }) => {
  const { userProfile } = useAuth();
  const [roleAccessMatrix, setRoleAccessMatrix] = useState<Record<string, string[]>>({});
  const [userOverrides, setUserOverrides] = useState<Record<string, UserAccessOverride>>({});
  const [navigationConfig, setNavigationConfig] = useState<NavigationConfig>(EMPTY_NAVIGATION_CONFIG);
  const [loadingPermissions, setLoadingPermissions] = useState(true);

  useEffect(() => {
    const matrixDocRef = doc(firestore, 'settings', 'roleAccessMatrix');
    const navDocRef = doc(firestore, 'settings', 'navigationConfig');

    const applyPendingPermissionSeeds = (data: Record<string, any>) => {
      const currentFeatures: Record<string, any> = { ...(data.features || {}) };
      let needsUpdate = false;
      for (const [key, defaultRoles] of Object.entries(DEFAULT_ROLE_ACCESS)) {
        if (currentFeatures[key] === undefined) {
          currentFeatures[key] = defaultRoles;
          needsUpdate = true;
        }
      }
      // One-time seed: mirror existing Finance permissions to Debt Management
      if (!data.debtManagementRoleSeeded) {
        for (const [key, roles] of Object.entries(currentFeatures)) {
          if (Array.isArray(roles)) {
            const hasFinance = roles.some((r) => String(r).toLowerCase().trim() === 'finance');
            const hasDebtMgmt = roles.some((r) => String(r).toLowerCase().trim() === 'debt management');
            if (hasFinance && !hasDebtMgmt) {
              currentFeatures[key] = [...roles, 'Debt Management'];
            }
          }
        }
        needsUpdate = true;
      }
      // One-time seed: populate Marketing Specialist permissions into existing Firestore matrix
      if (!data.marketingSpecialistRoleSeeded) {
        for (const [key, defaultRoles] of Object.entries(DEFAULT_ROLE_ACCESS)) {
          if (
            defaultRoles.includes('Marketing Specialist') &&
            Array.isArray(currentFeatures[key]) &&
            !currentFeatures[key].some(
              (r: any) => String(r).toLowerCase().trim() === 'marketing specialist'
            )
          ) {
            currentFeatures[key] = [...currentFeatures[key], 'Marketing Specialist'];
          }
        }
        needsUpdate = true;
      }
      // One-time seed: remove Franchisee from restricted profile, LocalMile, and Sale Deals actions
      if (!data.franchiseeRestrictedDealsPortalSeeded || !data.franchiseeRestrictedProfileActionsSeeded) {
        for (const restrictedKey of FRANCHISEE_RESTRICTED_BUTTONS) {
          if (Array.isArray(currentFeatures[restrictedKey])) {
            currentFeatures[restrictedKey] = currentFeatures[restrictedKey].filter(
              (r: any) => String(r).toLowerCase().trim() !== 'franchisee'
            );
          }
        }
        needsUpdate = true;
      }
      // One-time seed: ensure Marketing Specialist has access to /lpo-opportunities
      if (!data.marketingSpecialistLpoOpportunitiesSeeded) {
        if (
          Array.isArray(currentFeatures.lpoOpportunities) &&
          !currentFeatures.lpoOpportunities.some(
            (r: any) => String(r).toLowerCase().trim() === 'marketing specialist'
          )
        ) {
          currentFeatures.lpoOpportunities = [...currentFeatures.lpoOpportunities, 'Marketing Specialist'];
        }
        needsUpdate = true;
      }
      // One-time seed: ensure Marketing Specialist has access to all Sales & CRM and requested Analytics & Reports pages
      if (!data.marketingSpecialistSalesAndReportsSeeded) {
        const salesAndReportKeys = [
          'newLead',
          'outboundLeads',
          'inboundLeads',
          'importLeads',
          'franchiseeVerification',
          'inReviewLeads',
          'unassignedLeads',
          'archivedLeads',
          'accountManagerPipeline',
          'signedCustomers',
          'reporting',
          'appointmentReporting',
          'inboundReporting',
          'multisiteReporting',
          'amReporting',
          'revenueAnalysis',
          'customerSuccessReporting',
        ];
        for (const key of salesAndReportKeys) {
          if (
            Array.isArray(currentFeatures[key]) &&
            !currentFeatures[key].some(
              (r: any) => String(r).toLowerCase().trim() === 'marketing specialist'
            )
          ) {
            currentFeatures[key] = [...currentFeatures[key], 'Marketing Specialist'];
          }
        }
        needsUpdate = true;
      }
      return { features: currentFeatures, needsUpdate };
    };

    // Seed default if it doesn't exist, or add newly introduced feature keys without overwriting existing choices
    const seedDefault = async () => {
      try {
        const snapshot = await getDoc(matrixDocRef);
        if (!snapshot.exists()) {
          await setDoc(matrixDocRef, {
            features: DEFAULT_ROLE_ACCESS,
            debtManagementRoleSeeded: true,
            marketingSpecialistRoleSeeded: true,
            franchiseeRestrictedDealsPortalSeeded: true,
            franchiseeRestrictedProfileActionsSeeded: true,
            marketingSpecialistLpoOpportunitiesSeeded: true,
            marketingSpecialistSalesAndReportsSeeded: true,
          });
        } else {
          const data = snapshot.data() || {};
          const { features: currentFeatures, needsUpdate } = applyPendingPermissionSeeds(data);
          if (needsUpdate) {
            await setDoc(
              matrixDocRef,
              {
                features: currentFeatures,
                debtManagementRoleSeeded: true,
                marketingSpecialistRoleSeeded: true,
                franchiseeRestrictedDealsPortalSeeded: true,
                franchiseeRestrictedProfileActionsSeeded: true,
                marketingSpecialistLpoOpportunitiesSeeded: true,
                marketingSpecialistSalesAndReportsSeeded: true,
              },
              { merge: true }
            );
          }
        }
      } catch (e) {
        console.error("Error seeding default permissions:", e);
      }
    };
    seedDefault();

    const unsubscribeMatrix = onSnapshot(matrixDocRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() || {};
        const { features } = applyPendingPermissionSeeds(data);
        setRoleAccessMatrix(features);
        setUserOverrides(data.userOverrides || {});
      } else {
        setRoleAccessMatrix(DEFAULT_ROLE_ACCESS);
        setUserOverrides({});
      }
      setLoadingPermissions(false);
    }, (error) => {
      console.error("Error fetching permissions:", error);
      setRoleAccessMatrix(DEFAULT_ROLE_ACCESS);
      setUserOverrides({});
      setLoadingPermissions(false);
    });

    const unsubscribeNav = onSnapshot(navDocRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setNavigationConfig({
          overrides: data?.overrides || {},
          customItems: Array.isArray(data?.customItems) ? data.customItems : [],
        });
      } else {
        setNavigationConfig(EMPTY_NAVIGATION_CONFIG);
      }
    }, (error) => {
      console.error("Error fetching navigation config:", error);
      setNavigationConfig(EMPTY_NAVIGATION_CONFIG);
    });

    return () => {
      unsubscribeMatrix();
      unsubscribeNav();
    };
  }, []);

  const isExplicitUserGrant = (feature: string): boolean => {
    const uid = userProfile?.uid;
    if (!uid) return false;
    const override = userOverrides[uid];
    if (override?.deny?.includes(feature)) return false;
    if (override?.grant?.includes(feature)) return true;
    const parentId = getParentFeatureId(feature);
    if (parentId && override?.grant?.includes(parentId) && !override?.deny?.includes(parentId)) {
      return true;
    }
    return false;
  };

  const canView = (feature: string): boolean => {
    if (!userProfile) return false;

    const isSuper = Boolean(userProfile.uid && (SUPER_ADMIN_UIDS.includes(userProfile.uid) || userProfile.activeRole?.toLowerCase() === 'superadmin'));
    const parentFeature = getParentFeatureId(feature);

    // Explicitly block restricted admin/accounting UIDs from finance & partners features even when activeRole is admin/superadmin
    const excludedAdminFeatures = [
      'accountingAndFinance',
      'invoicingCatalog',
      'franchiseeCommission',
      'financialReporting',
      'debtManagement',
      'debtReporting',
      'customerInvoicing',
    ];
    if (
      (excludedAdminFeatures.includes(feature) || (parentFeature && excludedAdminFeatures.includes(parentFeature))) &&
      isExcludedAccountingUser(userProfile, userProfile.uid)
    ) {
      return false;
    }

    // Per-user explicit overrides take precedence over role matrix
    if (userProfile.uid && userOverrides[userProfile.uid]) {
      const override = userOverrides[userProfile.uid];
      if (override.deny?.includes(feature)) return false;
      if (override.grant?.includes(feature)) return true;
    }

    // All authenticated users can access Unassigned Calls to link/classify their own calls
    if (feature === 'unassignedCalls') {
      return true;
    }

    if (!userProfile.activeRole) return false;

    // Admin / Superadmin always has access
    const userRoleNormalized = userProfile.activeRole.toLowerCase().replace(/_/g, ' ').trim();
    if (userRoleNormalized === 'admin' || userRoleNormalized === 'superadmin') return true;

    if (userRoleNormalized === 'franchisee' && FRANCHISEE_RESTRICTED_BUTTONS.has(feature)) {
      return false;
    }

    const hasExplicitMatrix = Object.prototype.hasOwnProperty.call(roleAccessMatrix, feature);
    if (hasExplicitMatrix) {
      const explicitRoles = roleAccessMatrix[feature] || [];
      return explicitRoles.some(r => r.toLowerCase().replace(/_/g, ' ').trim() === userRoleNormalized);
    }

    // If this individual page hasn't been customized yet, inherit from its parent group feature if present
    if (parentFeature) {
      if (userProfile.uid && userOverrides[userProfile.uid]) {
        const override = userOverrides[userProfile.uid];
        if (override.deny?.includes(parentFeature)) return false;
        if (override.grant?.includes(parentFeature)) return true;
      }
      if (Object.prototype.hasOwnProperty.call(roleAccessMatrix, parentFeature)) {
        const parentRoles = roleAccessMatrix[parentFeature] || [];
        return parentRoles.some(r => r.toLowerCase().replace(/_/g, ' ').trim() === userRoleNormalized);
      }
      const parentDefaultRoles = DEFAULT_ROLE_ACCESS[parentFeature] || [];
      return parentDefaultRoles.some(r => r.toLowerCase().replace(/_/g, ' ').trim() === userRoleNormalized);
    }

    // Explicitly restrict importLeads to superadmins and Marketing Specialist by default
    if (feature === 'importLeads') {
      return isSuper || userRoleNormalized === 'marketing specialist';
    }

    // Fallback defaults when feature has not been explicitly customized in Firestore
    if (userProfile.activeRole?.toLowerCase() === 'franchisee' && ['reporting', 'inboundReporting', 'fieldActivityReport', 'fieldSalesD2D', 'visitNotes', 'captureVisit', 'askProspectPlus'].includes(feature)) {
      return false;
    }

    if (feature === 'askProspectPlus') {
      return canAccessAskProspectPlus(userProfile, isSuper);
    }
    if (feature === 'customerInvoicing') {
      return canAccessCustomerInvoicing(userProfile, isSuper);
    }
    if (feature === 'runSchedules') {
      return canManageRunSchedules(userProfile, isSuper);
    }
    if (feature === 'accountingAndFinance') {
      return canAccessAccountingAndFinance(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'invoicingCatalog') {
      return canAccessInvoicingCatalog(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'franchiseeCommission') {
      return canAccessFranchiseeCommission(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'financialReporting') {
      return canAccessFinancialReporting(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'debtManagement') {
      return canAccessDebtManagement(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'debtReporting') {
      return canAccessDebtReporting(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'missingFuelSurcharge') {
      return canAccessMissingFuelSurcharge(userProfile, isSuper, userProfile.uid);
    }
    if (feature === 'accountsEnquiriesReporting') {
      return canAccessAccountsEnquiriesReporting(userProfile, isSuper);
    }

    // Special case for ncyhwLtOG1W7TZ43PkYCcObeCAf2 and marketing
    if (feature === 'marketingGroup' && userProfile.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2') return true;

    const defaultRoles = DEFAULT_ROLE_ACCESS[feature] || [];
    return defaultRoles.some(r => r.toLowerCase().replace(/_/g, ' ').trim() === userRoleNormalized);
  };

  return (
    <PermissionsContext.Provider value={{ roleAccessMatrix, userOverrides, navigationConfig, canView, isExplicitUserGrant, loadingPermissions }}>
      {children}
    </PermissionsContext.Provider>
  );
};

export const usePermissions = () => useContext(PermissionsContext);
