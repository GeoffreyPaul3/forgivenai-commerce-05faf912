import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { PricingInputs, FullPricingResult } from './engines/types';
import { computeCosts, computeRecommendedPrice } from './engines/costEngine';
import { computeProfit } from './engines/profitEngine';
import { computeMargins } from './engines/marginEngine';
import { computeHealth } from './engines/healthEngine';
import { evaluateRules } from './engines/recommendationEngine';
import { computeSensitivity } from './engines/sensitivityEngine';
import { runScenario, DEFAULT_SCENARIOS } from './engines/scenarioEngine';
import { computeForecast } from './engines/forecastEngine';

/**
 * Authoritative V3.0 policy defaults (2 December 2026):
 * - 15% CAC on acquisition cost
 * - 15% FSC markup on acquisition cost (all ownership modes)
 * - 8% Tier 1 closing-agent commission (inside CAC)
 * - 3% Payment fund provision on selling price
 * - 17.5% VAT-ready pricing allowance (ordinary revenue until VAT-registered)
 * - MWK 1,000 packaging fund provision per unit
 * - MWK 0 delivery provision & MWK 0 unit operations charge
 */
export const DEFAULT_POLICY_V3 = {
  commission_rate: 8.00,
  cac_rate: 15.00,
  fsc_markup_rate: 15.00,
  gateway_rate: 3.00,
  marketing_rate: 15.00,
  platform_rate: 0.00,
  reserve_rate: 0.00,
  tax_rate: 17.50,
  vat_pricing_rate: 17.50,
  vat_registered: false,
  packaging_cost: 1000.00,
  delivery_cost: 0.00,
  operations_cost: 0.00,
  target_margin: 15.00,
  rounding_increment: 1.00,
};

export function usePricingEngine(
  vendorCost: number,
  operationsCost: number = 0,
  policyOverrides?: Partial<PricingInputs>,
  observedDailyVelocity: number = 0
): FullPricingResult {
  const { data: activePolicy } = useQuery({
    queryKey: ['activePricingPolicy'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_active_pricing_policy');
      if (error || !data || data.length === 0) {
        const { data: directData } = await supabase
          .from('pricing_policies')
          .select('*')
          .eq('is_active', true)
          .maybeSingle();
        return directData || DEFAULT_POLICY_V3;
      }
      return data[0];
    },
    staleTime: 10 * 60 * 1000,
  });

  return useMemo(() => {
    const policy: any = activePolicy || DEFAULT_POLICY_V3;
    const isValid = vendorCost > 0;

    const cacRate = policyOverrides?.cacRate ?? policy.cac_rate ?? policy.marketing_rate ?? DEFAULT_POLICY_V3.cac_rate;
    const markupRate = policyOverrides?.markupRate ?? policy.fsc_markup_rate ?? DEFAULT_POLICY_V3.fsc_markup_rate;
    const taxRate = policyOverrides?.taxRate ?? policy.vat_pricing_rate ?? policy.tax_rate ?? DEFAULT_POLICY_V3.vat_pricing_rate;

    // Under V3.0, ordinary overhead is funded from FSC contribution (operationsCost defaults to 0 unless explicitly overridden)
    const effectiveOpsCost = policyOverrides?.operationsCost ?? operationsCost ?? 0;

    const baseInputs: PricingInputs = {
      vendorCost,
      landedCost: policyOverrides?.landedCost,
      operationsCost: effectiveOpsCost,
      sellingPrice: policyOverrides?.sellingPrice ?? 0,
      gatewayRate: policyOverrides?.gatewayRate ?? policy.gateway_rate ?? DEFAULT_POLICY_V3.gateway_rate,
      cacRate,
      marketingRate: cacRate,
      markupRate,
      commissionRate: policyOverrides?.commissionRate ?? policy.commission_rate ?? DEFAULT_POLICY_V3.commission_rate,
      loyaltyRate: policyOverrides?.loyaltyRate ?? 0,
      platformRate: policyOverrides?.platformRate ?? policy.platform_rate ?? 0,
      reserveRate: policyOverrides?.reserveRate ?? policy.reserve_rate ?? 0,
      taxRate,
      taxClassification: policyOverrides?.taxClassification ?? 'standard',
      vatRegistered: policyOverrides?.vatRegistered ?? policy.vat_registered ?? false,
      packagingCost: policyOverrides?.packagingCost ?? policy.packaging_cost ?? DEFAULT_POLICY_V3.packaging_cost,
      deliveryCost: policyOverrides?.deliveryCost ?? policy.delivery_cost ?? DEFAULT_POLICY_V3.delivery_cost,
      targetMarginPct: policyOverrides?.targetMarginPct ?? policy.target_margin ?? DEFAULT_POLICY_V3.target_margin,
      rightsType: policyOverrides?.rightsType ?? 'shared',
      roundingIncrement: policyOverrides?.roundingIncrement ?? policy.rounding_increment ?? 1,
      cacConcession: policyOverrides?.cacConcession ?? 0,
    };

    const recommended = isValid ? computeRecommendedPrice(baseInputs).roundedPrice : 0;
    const inputs: PricingInputs = {
      ...baseInputs,
      sellingPrice: baseInputs.sellingPrice > 0 ? baseInputs.sellingPrice : recommended,
    };

    const costs = computeCosts(inputs);
    const profit = computeProfit(inputs, costs);
    const margins = computeMargins(inputs, costs, profit);
    const health = computeHealth(margins, inputs.targetMarginPct, profit, costs);
    const recommendations = evaluateRules(inputs, margins, profit, costs);
    const sensitivity = computeSensitivity(inputs, costs, profit);
    const forecast = computeForecast(inputs, profit, observedDailyVelocity);
    const scenarios = DEFAULT_SCENARIOS.map((s) => runScenario(inputs, profit.realisedContribution, s));

    // Legacy aliases
    const sellingPrice = inputs.sellingPrice;
    const grossProfit = profit.grossProfit;
    const grossMarginPct = margins.grossMarginPct;
    const breakEvenPrice = margins.breakEvenPrice;
    const maxDiscountPct = margins.maxSafeDiscountPct;
    const markupPct = margins.markupPct;
    const minProfitablePrice = Math.ceil(breakEvenPrice);

    const confidenceScore = health.score;
    const confidenceLabel = health.tier;
    const executiveInsight = recommendations.length > 0
      ? recommendations[0].message(inputs, margins, profit, costs)
      : '';

    const vendorCostPct = margins.vendorShare;
    const operationsPct = sellingPrice > 0 ? (effectiveOpsCost / sellingPrice) * 100 : 0;
    const fscProfitPct = margins.contributionMarginPct;

    // Recalculate price for target contribution margin % dynamically respecting G and V
    const priceForMargin = (targetPct: number) => {
      const V = (inputs.taxClassification === 'zero_rated' || inputs.taxClassification === 'exempt')
        ? 0
        : (inputs.taxRate / 100);
      const G = inputs.gatewayRate / 100;
      const t = targetPct / 100;
      const denom = (1 / (1 + V)) - G - t;
      if (denom <= 0) return 0;
      const nonMarkupCosts = costs.acquisitionCost + costs.marketingCost + costs.packagingCost + costs.deliveryCost + costs.operationsCost;
      return Math.ceil(nonMarkupCosts / denom);
    };

    const discountedPrice = (pct: number) => sellingPrice * (1 - pct / 100);
    const discountedProfit = (pct: number) => {
      const dp = discountedPrice(pct);
      const dc = computeCosts({ ...inputs, sellingPrice: dp });
      return computeProfit({ ...inputs, sellingPrice: dp }, dc).realisedContribution;
    };
    const discountedMargin = (pct: number) => {
      const dp = discountedPrice(pct);
      return dp > 0 ? (discountedProfit(pct) / dp) * 100 : 0;
    };

    return {
      inputs,
      isValid,
      costs,
      profit,
      margins,
      health,
      recommendations,
      sensitivity,
      scenarios,
      forecast,

      sellingPrice,
      grossProfit,
      grossMarginPct,
      markupPct,
      breakEvenPrice,
      maxDiscountPct,
      minProfitablePrice,
      confidenceScore,
      confidenceLabel,
      executiveInsight,
      vendorCostPct,
      operationsPct,
      fscProfitPct,
      priceForMargin,
      discountedPrice,
      discountedProfit,
      discountedMargin,
    };
  }, [vendorCost, operationsCost, activePolicy, policyOverrides, observedDailyVelocity]);
}
