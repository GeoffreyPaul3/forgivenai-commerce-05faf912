import { PricingInputs, CostBreakdown, ProfitResult, MarginResult } from './types';
import { resolveVatRateDecimal } from './costEngine';

/**
 * Computes V3.0 contribution margins, cost-based markup, variable-fee break-even price,
 * and safe discount bounds (Section 2 & Section 9).
 */
export function computeMargins(inputs: PricingInputs, costs: CostBreakdown, profit: ProfitResult): MarginResult {
  const sellingPrice = inputs.sellingPrice > 0 ? inputs.sellingPrice : costs.recommendedPrice;
  const C = costs.acquisitionCost;

  const grossMarginPct = sellingPrice > 0 ? (profit.grossProfit / sellingPrice) * 100 : 0;
  const contributionMarginPct = sellingPrice > 0 ? (profit.realisedContribution / sellingPrice) * 100 : 0;
  const netMarginPct = contributionMarginPct;

  // Cost-based markup = designated/realised markup / acquisition cost
  const markupPct = C > 0 ? (profit.realisedContribution / C) * 100 : 0;

  // Marketplace contribution ratio = contribution / vendorCost; Owned ROI = contribution / totalCost
  const contributionRatioPct = C > 0 ? (profit.realisedContribution / C) * 100 : 0;
  const roi = inputs.rightsType === 'fsc_owned'
    ? (costs.totalCost > 0 ? (profit.realisedContribution / costs.totalCost) * 100 : 0)
    : contributionRatioPct;

  const costRatio = sellingPrice > 0 ? (costs.totalCost / sellingPrice) * 100 : 0;
  const profitMultiple = C > 0 ? sellingPrice / C : 0;

  const vendorShare = sellingPrice > 0 ? (C / sellingPrice) * 100 : 0;
  const fscShare = contributionMarginPct;
  const agentShare = sellingPrice > 0 ? (costs.commissionAmount / sellingPrice) * 100 : 0;

  // Break-even recalculates variable payment provision G and VAT-equivalent V dynamically!
  const V = resolveVatRateDecimal(inputs);
  const G = Math.max(0, inputs.gatewayRate || 0) / 100;
  const extraRate = (Math.max(0, inputs.platformRate || 0) + Math.max(0, inputs.reserveRate || 0)) / 100;
  const denom = (1 / (1 + V)) - G - extraRate;

  // Break-even (0 contribution, recovering C + K + D + ops + committed closing-agent commission)
  const committedCacFloor = Math.min(costs.cacEntitlement, costs.commissionAmount);
  const fixedRecoveryWithoutMarkup = C + costs.packagingCost + costs.deliveryCost + costs.operationsCost + committedCacFloor;
  const breakEvenPrice = denom > 0 ? fixedRecoveryWithoutMarkup / denom : costs.totalCost;

  // Minimum price preserving full target FSC markup (absorbing only uncommitted CAC)
  const fixedWithMarkupMinCac = C + costs.targetMarkup + costs.packagingCost + costs.deliveryCost + costs.operationsCost + committedCacFloor;
  const minCacProtectedPrice = denom > 0 ? fixedWithMarkupMinCac / denom : costs.totalCost;

  const maxSafeDiscountPct = sellingPrice > 0 ? Math.max(0, ((sellingPrice - breakEvenPrice) / sellingPrice) * 100) : 0;
  const maxCacDiscountPct = sellingPrice > 0 ? Math.max(0, ((sellingPrice - minCacProtectedPrice) / sellingPrice) * 100) : 0;

  return {
    grossMarginPct,
    netMarginPct,
    contributionMarginPct,
    markupPct,
    roi,
    contributionRatioPct,
    costRatio,
    profitMultiple,
    vendorShare,
    fscShare,
    agentShare,
    breakEvenPrice,
    minCacProtectedPrice,
    maxSafeDiscountPct,
    maxCacDiscountPct,
  };
}
