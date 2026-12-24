export type ChurnRiskTier = 'Critical' | 'High' | 'Medium' | 'Low';

export type RecommendedRetentionOffer =
  | 'rate_review'
  | 'shipmate_trial'
  | 'localmile_trial'
  | 'am_escalation'
  | 'service_recovery_call';

export type ChurnPlaybookActionType =
  | RecommendedRetentionOffer
  | 'dismissed';

export interface ChurnSignalSnapshot {
  companyId: string;
  companyName: string;
  franchisee: string;
  customerStatus: string;
  currentMrr: number;
  recentScanCount: number;
  priorScanCount: number;
  scanDropPct: number;
  openTicketCount: number;
  negativeTicketCount: number;
  overdueInvoiceCount: number;
  overdueAmount: number;
  hasShipMate: boolean;
  hasLocalMile: boolean;
  riskScore: number;
  riskTier: ChurnRiskTier;
  signalReasons: string[];
  lastPlaybookAction?: {
    actionType: ChurnPlaybookActionType;
    actionedAt: string;
    actionedByName?: string;
  } | null;
}

export interface SavePlaybookRecommendation {
  recommendedOffer: RecommendedRetentionOffer;
  headline: string;
  rationale: string;
  talkingPoints: string[];
  draftOutreachSubject: string;
  draftOutreachBody: string;
}

export type CancellationIntentClass =
  | 'genuinely_closing'
  | 'price_shopping'
  | 'service_issue'
  | 'temporarily_paused'
  | 'unclear';

export interface RetentionCoachResult {
  summary: string;
  intentClassification: CancellationIntentClass;
  intentConfidence: 'High' | 'Medium' | 'Low';
  intentEvidence: string[];
  suggestedThemeId: string;
  suggestedThemeName: string;
  suggestedWhyId: string;
  suggestedWhyName: string;
  suggestedReasonId: string;
  suggestedReasonName: string;
  suggestedSaveStrategy: string;
  saveScript: string;
  winBackEmailSubject: string;
  winBackEmailBody: string;
}
