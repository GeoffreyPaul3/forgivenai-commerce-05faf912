import { PricingInputs, CostBreakdown, ProfitResult } from './types';

/**
 * Computes Gross Profit and Realised FSC Economic Contribution (V3.0 Section 7):
 * - Realised FSC contribution = targetMarkup + roundingResidual (= sellingPrice - totalCost)
 * - First-stage split: 80% Ordinary Obligations, 20% Protected Liquidity (12% Emergency Reserve, 5% Working Capital, 3% Debt Protection)
 */
export function computeProfit(inputs: PricingInputs, costs: CostBreakdown): ProfitResult {
  const sellingPrice = inputs.sellingPrice > 0 ? inputs.sellingPrice : costs.recommendedPrice;
  const grossProfit = sellingPrice - costs.gatewayFee - costs.vatEquivalent - costs.acquisitionCost - costs.operationsCost;
  const realisedContribution = sellingPrice > 0 ? sellingPrice - costs.totalCost : 0;

  const positiveContrib = Math.max(0, realisedContribution);
  const ordinaryObligationsAllocation = positiveContrib * 0.80;
  const protectedLiquidityAllocation = positiveContrib * 0.20;
  const emergencyReserveAllocation = protectedLiquidityAllocation * 0.60;        // 12% of total contribution
  const workingCapitalProtectionAllocation = protectedLiquidityAllocation * 0.25; // 5% of total contribution
  const debtProtectionAllocation = protectedLiquidityAllocation * 0.15;          // 3% of total contribution

  return {
    grossProfit,
    realisedContribution,
    netProfit: realisedContribution,
    ordinaryObligationsAllocation,
    protectedLiquidityAllocation,
    emergencyReserveAllocation,
    workingCapitalProtectionAllocation,
    debtProtectionAllocation,
    isNegativeContribution: sellingPrice > 0 && realisedContribution < 0,
  };
}
