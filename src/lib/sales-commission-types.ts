export interface ServiceLineSummary {
  name: string;
  rate: number;
  rateType?: string;
  frequencyLabel: string;
}

export interface SalesCommissionRecord {
  companyId: string;
  entityId: string;
  companyName: string;
  franchisee: string;
  state: string;
  customerSource: string;
  customerStatus: string;
  signedDate: string | null;
  signedMonth: string | null; // YYYY-MM
  signedUpAccountManager: string;
  currentAccountManager: string;
  salesRepAssigned: string;
  leadAccountManager: string;
  hasAmDiscrepancy: boolean;
  isAmLocked: boolean;
  services: ServiceLineSummary[];
  serviceCount: number;
  mrr: number;
}

export interface AmCommissionRollup {
  accountManager: string;
  customerCount: number;
  serviceCount: number;
  totalMrr: number;
  discrepancyCount: number;
}

export interface SalesCommissionSummary {
  totalCustomers: number;
  totalMrr: number;
  totalServices: number;
  discrepancyCount: number;
  byAccountManager: AmCommissionRollup[];
}

export interface SalesCommissionResponse {
  records: SalesCommissionRecord[];
  summary: SalesCommissionSummary;
  filterOptions: {
    months: string[];
    accountManagers: string[];
  };
  generatedAt: string;
}
