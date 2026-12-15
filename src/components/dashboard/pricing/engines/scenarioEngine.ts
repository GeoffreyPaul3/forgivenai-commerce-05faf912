import { PricingInputs, ScenarioResult } from './types';
import { computeCosts } from './costEngine';
import { computeProfit } from './profitEngine';
import { computeMargins } from './marginEngine';
import { computeHealth } from './healthEngine';

export interface ScenarioDefinition {
  id: string;
  label: string;
  delta: (inputs: PricingInputs) => PricingInputs;
}

/**
 * V3.0 Scenario Engine (Section 9):
 * Covers acquisition cost, markup, commission, payment fees, discounts, packaging,
 * FSC-funded delivery (note: free customer delivery incurs real courier cost!), and VAT/tax.
 */
export const DEFAULT_SCENARIOS: ScenarioDefinition[] = [
  { id: 'commission_15', label: 'Agent Tier → 15%', delta: (i) => ({ ...i, commissionRate: 15 }) },
  { id: 'gateway_up', label: 'Payment Provision +1%', delta: (i) => ({ ...i, gatewayRate: i.gatewayRate + 1 }) },
  { id: 'vendor_up_15', label: 'Acquisition Cost +15%', delta: (i) => ({ ...i, vendorCost: i.vendorCost * 1.15 }) },
  { id: 'discount_10', label: '10% Retail Discount', delta: (i) => ({ ...i, sellingPrice: (i.sellingPrice > 0 ? i.sellingPrice : computeCosts(i).recommendedPrice) * 0.90 }) },
  { id: 'fsc_funded_delivery', label: 'Free Delivery (MWK 2,500 FSC Cost)', delta: (i) => ({ ...i, deliveryCost: (i.deliveryCost || 0) + 2500 }) },
  { id: 'packaging_up', label: 'Packaging +MWK 500', delta: (i) => ({ ...i, packagingCost: (i.packagingCost || 0) + 500 }) },
  { id: 'markup_20', label: 'FSC Markup → 20%', delta: (i) => ({ ...i, markupRate: 20, sellingPrice: 0 }) },
  { id: 'zero_rated_vat', label: 'Zero-Rated / Exempt VAT', delta: (i) => ({ ...i, taxClassification: 'zero_rated', sellingPrice: 0 }) },
];

export function runScenario(baseInputs: PricingInputs, baseNetProfit: number, scenario: ScenarioDefinition): ScenarioResult {
  const nextInputs = scenario.delta(baseInputs);
  const nextCosts = computeCosts(nextInputs);
  const effectivePrice = nextInputs.sellingPrice > 0 ? nextInputs.sellingPrice : nextCosts.recommendedPrice;
  const resolvedInputs = { ...nextInputs, sellingPrice: effectivePrice };
  const nextProfit = computeProfit(resolvedInputs, nextCosts);
  const nextMargins = computeMargins(resolvedInputs, nextCosts, nextProfit);
  const nextHealth = computeHealth(nextMargins, resolvedInputs.targetMarginPct, nextProfit, nextCosts);

  return {
    label: scenario.label,
    netProfit: nextProfit.realisedContribution,
    netMarginPct: nextMargins.contributionMarginPct,
    roi: nextMargins.roi,
    delta: nextProfit.realisedContribution - baseNetProfit,
    sellingPrice: effectivePrice,
    healthTier: nextHealth.tier,
  };
}
