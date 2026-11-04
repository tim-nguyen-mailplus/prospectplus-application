/**
 * Product Line Item & Pricing Plans Specification
 */

export interface FranchiseeProductCommissionOverride {
  franchiseeId: string;
  franchiseeName: string;
  commissionRate?: number; // Custom franchisee commission amount ($ per unit)
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ProductDoc {
  id: string; // Document ID (Internal ID e.g. "10190")
  internalId?: string; // NetSuite Internal ID e.g. "10190"
  name: string; // e.g. "MailPlus Express - 1kg Business (MP)"
  displayName?: string; // e.g. "MailPlus Express - 1kg Business (MP)"
  deliverySpeed: string; // e.g. "Express" | "Premium"
  pricePlan: string; // e.g. "Express Business" | "Express Merchant" | "Premium Business" | "Premium Merchant"
  carrier: string; // e.g. "MP" | "TOLL" | "StarTrack"
  productWeight: string; // e.g. "1kg", "3kg", "500g", "5kg", "10kg", "20kg", "B4", "C5", "DL"
  productType: string; // e.g. "Satchel" | "Envelope" | "Parcel"
  salesPriceIncGst: number; // e.g. 24.31
  salesPriceExcGst: number; // e.g. 22.10
  purchasePriceExcGst: number; // e.g. 11.90 or 0.00
  partnerCommissionRate: number; // Franchisee Commission amount ($ AUD per unit, e.g. 12.57, 1.13)
  isActive: boolean;
  createdAt?: any;
  updatedAt?: any;
  lastUpdatedAt?: any;
  updatedBy?: string;
  franchiseeCommissions?: Record<string, FranchiseeProductCommissionOverride>;
}

export const PRODUCT_DELIVERY_SPEEDS = [
  'Express',
  'Premium',
  'Standard',
] as const;

export const PRODUCT_PRICE_PLANS = [
  'Express Business',
  'Express Merchant',
  'Premium Business',
  'Premium Merchant',
] as const;

export const PRODUCT_CARRIERS = [
  'MP',
  'TOLL',
  'StarTrack',
  'AusPost',
] as const;

export const PRODUCT_TYPES = [
  'Satchel',
  'Envelope',
  'Parcel',
] as const;

