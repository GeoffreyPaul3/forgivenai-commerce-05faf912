import { PricingInputs, CostBreakdown, ProfitResult, SensitivityFactor } from './types';
import { computeCosts } from './costEngine';
import { computeProfit } from './profitEngine';

/**
 * V3.0 Sensitivity Engine (Section 9):
 * Runs on BOTH profitable and loss-making items.
 * Uses +1% perturbation for non-zero inputs and absolute step perturbation for zero-valued inputs
 * (e.g., +MWK 100 on zero fixed costs, +0.5% on zero rate fields) so every driver is measurable.
 */
export function computeSensitivity(inputs: PricingInputs, costs: CostBreakdown, profit: ProfitResult): SensitivityFactor[] {
  const effectivePrice = inputs.sellingPrice > 0 ? inputs.sellingPrice : costs.recommendedPrice;
  if (effectivePrice <= 0) return [];

  const drivers: Array<{
    key: string;
    label: string;
    currentValue: number;
    mutate: (i: PricingInputs) => { next: PricingInputs; label: string };
  }> = [
    {
      key: 'vendorCost',
      label: 'Acquisition Cost',
      currentValue: costs.acquisitionCost,
      mutate: (i) => ({
        next: i.rightsType === 'fsc_owned' && i.landedCost
          ? { ...i, landedCost: i.landedCost * 1.01 }
          : { ...i, vendorCost: i.vendorCost * 1.01 },
        label: '+1%',
      }),
    },
    {
      key: 'packagingCost',
      label: 'Packaging Provision',
      currentValue: costs.packagingCost,
      mutate: (i) => i.packagingCost > 0
        ? { next: { ...i, packagingCost: i.packagingCost * 1.01 }, label: '+1%' }
        : { next: { ...i, packagingCost: 100 }, label: '+MWK 100' },
    },
    {
      key: 'deliveryCost',
      label: 'FSC Delivery Provision',
      currentValue: costs.deliveryCost,
      mutate: (i) => i.deliveryCost > 0
        ? { next: { ...i, deliveryCost: i.deliveryCost * 1.01 }, label: '+1%' }
        : { next: { ...i, deliveryCost: 500 }, label: '+MWK 500' },
    },
    {
      key: 'gatewayRate',
      label: 'Payment Provision',
      currentValue: costs.gatewayFee,
      mutate: (i) => i.gatewayRate > 0
        ? { next: { ...i, gatewayRate: i.gatewayRate * 1.01 }, label: '+1% rel' }
        : { next: { ...i, gatewayRate: 0.5 }, label: '+0.5%' },
    },
    {
      key: 'taxRate',
      label: 'VAT-Ready Rate',
      currentValue: costs.vatEquivalent,
      mutate: (i) => i.taxRate > 0
        ? { next: { ...i, taxRate: i.taxRate * 1.01 }, label: '+1% rel' }
        : { next: { ...i, taxRate: 1.0, taxClassification: 'standard' }, label: '+1.0%' },
    },
    {
      key: 'cacRate',
      label: 'CAC Allocation',
      currentValue: costs.marketingCost,
      mutate: (i) => {
        const cur = i.cacRate ?? i.marketingRate ?? 15;
        return cur > 0
          ? { next: { ...i, cacRate: cur * 1.01, marketingRate: cur * 1.01 }, label: '+1%' }
          : { next: { ...i, cacRate: 1, marketingRate: 1 }, label: '+1%' };
      },
    },
  ];

  // Keep selling price fixed during cost perturbation so impact on contribution is measured directly
  const baseInputs: PricingInputs = { ...inputs, sellingPrice: effectivePrice };
  let totalImpact = 0;

  const rawFactors = drivers.map((driver) => {
    const { next, label } = driver.mutate(baseInputs);
    const nextCosts = computeCosts(next);
    const nextProfit = computeProfit(next, nextCosts);
    const impact = Math.abs(profit.realisedContribution - nextProfit.realisedContribution);
    totalImpact += impact;
    return {
      key: driver.key,
      label: driver.label,
      currentValue: driver.currentValue,
      impactOnProfit: impact,
      perturbationLabel: label,
    };
  });

  if (totalImpact === 0) return [];

  return rawFactors
    .filter((f) => f.impactOnProfit > 0)
    .map((f) => ({
      ...f,
      impactPct: (f.impactOnProfit / totalImpact) * 100,
      direction: 'negative' as const,
    }))
    .sort((a, b) => b.impactPct - a.impactPct);
}
