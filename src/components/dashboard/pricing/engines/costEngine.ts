import { PricingInputs, CostBreakdown } from './types';

/**
 * Resolves the effective acquisition cost C for a unit:
 * - fsc_owned uses landedCost (falling back to vendorCost if landedCost not provided)
 * - marketplace (shared / exclusive) uses agreed vendorCost
 */
export function resolveAcquisitionCost(inputs: PricingInputs): number {
  if (inputs.rightsType === 'fsc_owned' && inputs.landedCost && inputs.landedCost > 0) {
    return inputs.landedCost;
  }
  return Math.max(0, inputs.vendorCost || 0);
}

/**
 * Resolves the applicable VAT-ready rate decimal V based on tax classification.
 */
export function resolveVatRateDecimal(inputs: PricingInputs): number {
  if (inputs.taxClassification === 'zero_rated' || inputs.taxClassification === 'exempt') {
    return 0;
  }
  return Math.max(0, inputs.taxRate || 0) / 100;
}

/**
 * Computes the server-authoritative recommended selling price P from V3.0 Section 2:
 *   B = C + A' + M + K + D
 *   P_raw = B / [1 / (1 + V) - G]
 *   P = ceil(P_raw / increment) * increment
 */
export function computeRecommendedPrice(inputs: PricingInputs): {
  unroundedPrice: number;
  roundedPrice: number;
  denominator: number;
  subtotalB: number;
} {
  const C = resolveAcquisitionCost(inputs);
  if (C <= 0) {
    return { unroundedPrice: 0, roundedPrice: 0, denominator: 1, subtotalB: 0 };
  }

  const cacRateDec = (inputs.cacRate ?? inputs.marketingRate ?? 15) / 100;
  const markupRateDec = (inputs.markupRate ?? 15) / 100;
  const A = C * cacRateDec;
  const concession = Math.min(A, Math.max(0, inputs.cacConcession || 0));
  const A_eff = A - concession;
  const M = C * markupRateDec;
  const K = Math.max(0, inputs.packagingCost || 0);
  const D = Math.max(0, inputs.deliveryCost || 0);
  const ops = Math.max(0, inputs.operationsCost || 0);

  const V = resolveVatRateDecimal(inputs);
  const G = Math.max(0, inputs.gatewayRate || 0) / 100;
  const denominator = (1 / (1 + V)) - G;

  if (denominator <= 0) {
    throw new Error(`Invalid pricing denominator (${denominator.toFixed(6)} <= 0): combined VAT and payment rates exceed 100%.`);
  }

  const subtotalB = C + A_eff + M + K + D + ops;
  const unroundedPrice = subtotalB / denominator;
  const increment = inputs.roundingIncrement && inputs.roundingIncrement > 0 ? inputs.roundingIncrement : 1;
  const roundedPrice = Math.ceil(unroundedPrice / increment) * increment;

  return { unroundedPrice, roundedPrice, denominator, subtotalB };
}

/**
 * Computes the full V3.0 cost, provision, tax, and CAC breakdown for either:
 * - the recommended price (when inputs.sellingPrice === recommendedPrice or unset), or
 * - an explicit/discounted selling price (protecting C, M, K, D before shrinking remaining CAC).
 */
export function computeCosts(inputs: PricingInputs): CostBreakdown {
  const C = resolveAcquisitionCost(inputs);
  const operationsCost = Math.max(0, inputs.operationsCost || 0);
  const packagingCost = Math.max(0, inputs.packagingCost || 0);
  const deliveryCost = Math.max(0, inputs.deliveryCost || 0);

  const cacRateDec = (inputs.cacRate ?? inputs.marketingRate ?? 15) / 100;
  const markupRateDec = (inputs.markupRate ?? 15) / 100;
  const commissionRateDec = Math.max(0, inputs.commissionRate || 0) / 100;
  const loyaltyRateDec = Math.max(0, inputs.loyaltyRate || 0) / 100;
  const G = Math.max(0, inputs.gatewayRate || 0) / 100;
  const V = resolveVatRateDecimal(inputs);
  const platformRateDec = Math.max(0, inputs.platformRate || 0) / 100;
  const reserveRateDec = Math.max(0, inputs.reserveRate || 0) / 100;

  const cacEntitlement = C * cacRateDec;
  const targetMarkup = C * markupRateDec;

  const rec = computeRecommendedPrice(inputs);
  const sellingPrice = inputs.sellingPrice > 0 ? inputs.sellingPrice : rec.roundedPrice;

  // Provisions recomputed on actual final selling price P
  const gatewayFee = sellingPrice * G;
  const vatEquivalent = V > 0 ? (sellingPrice * V) / (1 + V) : 0;
  const isRegistered = !!inputs.vatRegistered;
  const taxAmount = isRegistered ? vatEquivalent : 0;
  const additionalOrdinaryRevenue = !isRegistered ? vatEquivalent : 0;

  const platformFee = sellingPrice * platformRateDec;
  const reserveAmount = sellingPrice * reserveRateDec;

  // Net receipts available after payment provision, VAT-equivalent, and legacy extra fees
  const netReceiptsAfterProvisions = sellingPrice - gatewayFee - vatEquivalent - platformFee - reserveAmount;

  // Protected non-CAC costs: C + K + D + ops
  const protectedBaseCosts = C + packagingCost + deliveryCost + operationsCost;

  // Determine effective CAC remaining after retail discount or explicit concession
  const rawCommissionAmount = C * commissionRateDec;
  const committedCommission = Math.min(cacEntitlement, rawCommissionAmount);
  const concession = Math.min(cacEntitlement, Math.max(0, inputs.cacConcession || 0));
  let marketingCost: number;
  let roundingResidual = 0;

  if (inputs.sellingPrice <= 0 || Math.abs(sellingPrice - rec.roundedPrice) < 0.0001) {
    // At recommended price: CAC = A - concession; rounding delta posts to FSC contribution
    marketingCost = Math.max(committedCommission, cacEntitlement - concession);
    roundingResidual = sellingPrice > 0
      ? sellingPrice - (protectedBaseCosts + marketingCost + targetMarkup + gatewayFee + vatEquivalent + platformFee + reserveAmount)
      : 0;
  } else {
    // Explicit / discounted selling price: protect C, M, K, D and committed commission first
    const availableAfterProtectedAndMarkup = netReceiptsAfterProvisions - protectedBaseCosts - targetMarkup;
    if (availableAfterProtectedAndMarkup >= cacEntitlement) {
      // Price is at or above standard: CAC is capped at entitlement A (extra surplus goes to FSC contribution)
      marketingCost = cacEntitlement;
      roundingResidual = availableAfterProtectedAndMarkup - cacEntitlement;
    } else if (availableAfterProtectedAndMarkup >= committedCommission) {
      // Retail discount absorbed by uncommitted CAC without hurting M or committed commission
      marketingCost = availableAfterProtectedAndMarkup;
      roundingResidual = 0;
    } else {
      // Discount exceeded uncommitted CAC; committed commission stays owed, shortfall reduces FSC contribution
      marketingCost = committedCommission;
      roundingResidual = availableAfterProtectedAndMarkup - committedCommission;
    }
  }

  // Commission & Loyalty funded strictly inside available CAC (no automatic top-up from FSC markup)
  const commissionAmount = rawCommissionAmount;
  const requestedLoyalty = C * loyaltyRateDec;
  const cacAfterCommission = Math.max(0, marketingCost - commissionAmount);
  const loyaltyBenefitAmount = Math.min(requestedLoyalty, cacAfterCommission);
  const remainingCacPool = Math.max(0, marketingCost - commissionAmount - loyaltyBenefitAmount);
  const cacExceeded = (commissionAmount + requestedLoyalty) > marketingCost + 0.0001;

  const totalDirectCosts = C + operationsCost + packagingCost + deliveryCost;
  const totalSalesCosts = marketingCost; // Commission & loyalty are funded INSIDE CAC (not added twice!)
  const totalBusinessCosts = gatewayFee + vatEquivalent + platformFee + reserveAmount;
  const totalCost = totalDirectCosts + totalSalesCosts + totalBusinessCosts;

  return {
    acquisitionCost: C,
    vendorCost: C,
    operationsCost,
    gatewayFee,
    cacEntitlement,
    marketingCost,
    targetMarkup,
    commissionAmount,
    loyaltyBenefitAmount,
    remainingCacPool,
    cacExceeded,
    vatEquivalent,
    taxAmount,
    additionalOrdinaryRevenue,
    roundingResidual,
    platformFee,
    reserveAmount,
    packagingCost,
    deliveryCost,
    unroundedRecommendedPrice: rec.unroundedPrice,
    recommendedPrice: rec.roundedPrice,
    protectedSubtotal: rec.subtotalB,
    totalDirectCosts,
    totalSalesCosts,
    totalBusinessCosts,
    totalCost,
  };
}
