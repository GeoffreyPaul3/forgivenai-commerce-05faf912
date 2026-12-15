import { describe, it, expect } from 'vitest';
import { computeCosts, computeRecommendedPrice } from '@/components/dashboard/pricing/engines/costEngine';
import { computeProfit } from '@/components/dashboard/pricing/engines/profitEngine';
import { computeMargins } from '@/components/dashboard/pricing/engines/marginEngine';
import { computeHealth } from '@/components/dashboard/pricing/engines/healthEngine';
import { evaluateRules } from '@/components/dashboard/pricing/engines/recommendationEngine';
import { computeSensitivity } from '@/components/dashboard/pricing/engines/sensitivityEngine';
import { runScenario, DEFAULT_SCENARIOS } from '@/components/dashboard/pricing/engines/scenarioEngine';
import { computeForecast } from '@/components/dashboard/pricing/engines/forecastEngine';
import { PricingInputs } from '@/components/dashboard/pricing/engines/types';
import { PortfolioFinancialEngine } from '@/services/PortfolioFinancialEngine';

const V3_BASE_INPUTS: PricingInputs = {
  vendorCost: 10000,
  operationsCost: 0,
  sellingPrice: 0,
  gatewayRate: 3,
  cacRate: 15,
  marketingRate: 15,
  markupRate: 15,
  commissionRate: 8,
  loyaltyRate: 0,
  platformRate: 0,
  reserveRate: 0,
  taxRate: 17.5,
  taxClassification: 'standard',
  vatRegistered: false,
  packagingCost: 1000,
  deliveryCost: 0,
  targetMarginPct: 15,
  rightsType: 'shared',
  roundingIncrement: 1,
};

describe('Unified Financial Policy V3.0 — Release Acceptance Tests', () => {
  it('A1. Verifies exact Section 2 worked pricing example (10,000 -> 17,051.04949 -> 17,052)', () => {
    const rec = computeRecommendedPrice(V3_BASE_INPUTS);
    expect(rec.subtotalB).toBeCloseTo(14000, 6);
    expect(rec.unroundedPrice).toBeCloseTo(17051.04949, 4);
    expect(rec.roundedPrice).toBe(17052);

    const costs = computeCosts({ ...V3_BASE_INPUTS, sellingPrice: rec.roundedPrice });
    expect(costs.cacEntitlement).toBeCloseTo(1500, 4);
    expect(costs.targetMarkup).toBeCloseTo(1500, 4);
    expect(costs.packagingCost).toBe(1000);
    expect(costs.deliveryCost).toBe(0);
    expect(costs.gatewayFee).toBeCloseTo(17052 * 0.03, 4); // 511.56
    expect(costs.vatEquivalent).toBeCloseTo((17052 * 0.175) / 1.175, 4); // ~2539.66
    expect(costs.roundingResidual).toBeGreaterThan(0);
    expect(costs.roundingResidual).toBeLessThan(1);

    const profit = computeProfit({ ...V3_BASE_INPUTS, sellingPrice: rec.roundedPrice }, costs);
    // Exact identity: P = C + A + M_realised + K + D + F + T
    const reconstructed =
      costs.acquisitionCost +
      costs.marketingCost +
      profit.realisedContribution +
      costs.packagingCost +
      costs.deliveryCost +
      costs.gatewayFee +
      costs.vatEquivalent;
    expect(reconstructed).toBeCloseTo(17052, 6);
    expect(profit.realisedContribution).toBeCloseTo(costs.targetMarkup + costs.roundingResidual, 6);
  });

  it('A2. Verifies VAT-unregistered vs registered price continuity and exempt/zero-rated handling', () => {
    const unregisteredPrice = computeRecommendedPrice({ ...V3_BASE_INPUTS, vatRegistered: false }).roundedPrice;
    const registeredPrice = computeRecommendedPrice({ ...V3_BASE_INPUTS, vatRegistered: true }).roundedPrice;
    expect(unregisteredPrice).toBe(registeredPrice); // Price continuity preserved!

    const unregCosts = computeCosts({ ...V3_BASE_INPUTS, vatRegistered: false, sellingPrice: unregisteredPrice });
    expect(unregCosts.taxAmount).toBe(0);
    expect(unregCosts.additionalOrdinaryRevenue).toBeGreaterThan(2500);

    const regCosts = computeCosts({ ...V3_BASE_INPUTS, vatRegistered: true, sellingPrice: registeredPrice });
    expect(regCosts.taxAmount).toBeGreaterThan(2500);
    expect(regCosts.additionalOrdinaryRevenue).toBe(0);

    const exemptRec = computeRecommendedPrice({ ...V3_BASE_INPUTS, taxClassification: 'exempt' });
    // B = 14,000, V = 0, G = 0.03 => 14,000 / 0.97 = 14,432.989 -> 14,433
    expect(exemptRec.roundedPrice).toBe(14433);
  });

  it('A3. Supports cost-basis CAC concession and retail discount protection', () => {
    // Cost-basis concession X = 500 => A' = 1,000, B' = 13,500
    const concRec = computeRecommendedPrice({ ...V3_BASE_INPUTS, cacConcession: 500 });
    expect(concRec.subtotalB).toBe(13500);
    expect(concRec.roundedPrice).toBeLessThan(17052);

    // Retail discount down to MWK 16,300 (with 8% agent): protects C, M, K, D and committed 800 commission, absorbing from uncommitted CAC
    const discCosts = computeCosts({ ...V3_BASE_INPUTS, sellingPrice: 16300 });
    const discProfit = computeProfit({ ...V3_BASE_INPUTS, sellingPrice: 16300 }, discCosts);
    expect(discCosts.marketingCost).toBeLessThan(discCosts.cacEntitlement);
    expect(discCosts.marketingCost).toBeGreaterThanOrEqual(discCosts.commissionAmount);
    expect(discProfit.realisedContribution).toBeCloseTo(1500, 2);

    // Direct sale (0% agent) discounted to MWK 16,000 preserves full MWK 1,500 markup inside CAC
    const directDiscCosts = computeCosts({ ...V3_BASE_INPUTS, commissionRate: 0, sellingPrice: 16000 });
    const directDiscProfit = computeProfit({ ...V3_BASE_INPUTS, commissionRate: 0, sellingPrice: 16000 }, directDiscCosts);
    expect(directDiscProfit.realisedContribution).toBeCloseTo(1500, 2);

    // Retail discount to MWK 16,000 with 8% agent protects 800 commission and trims contribution by 162.98
    const agentTightCosts = computeCosts({ ...V3_BASE_INPUTS, sellingPrice: 16000 });
    const agentTightProfit = computeProfit({ ...V3_BASE_INPUTS, sellingPrice: 16000 }, agentTightCosts);
    expect(agentTightCosts.marketingCost).toBe(800);
    expect(agentTightProfit.realisedContribution).toBeCloseTo(1337.0213, 2);

    // Severe discount below break-even triggers negative contribution block
    const lossInputs = { ...V3_BASE_INPUTS, sellingPrice: 12000 };
    const lossCosts = computeCosts(lossInputs);
    const lossProfit = computeProfit(lossInputs, lossCosts);
    const lossMargins = computeMargins(lossInputs, lossCosts, lossProfit);
    expect(lossProfit.isNegativeContribution).toBe(true);
    const rules = evaluateRules(lossInputs, lossMargins, lossProfit, lossCosts);
    expect(rules[0].id).toBe('negative_contribution_blocked');
  });

  it('B. Enforces CAC cap on combined agent commission + customer loyalty (no markup top-up)', () => {
    // Agent 15% + Loyalty 8% on 15% CAC => commission 1,500 consumes all CAC, loyalty capped at 0, cacExceeded flagged
    const inputs = { ...V3_BASE_INPUTS, sellingPrice: 17052, commissionRate: 15, loyaltyRate: 8 };
    const costs = computeCosts(inputs);
    expect(costs.commissionAmount).toBe(1500);
    expect(costs.loyaltyBenefitAmount).toBe(0);
    expect(costs.cacExceeded).toBe(true);

    // Agent 8% + Loyalty 8% on 15% CAC => commission 800 protected, loyalty gets remaining 700
    const inputs2 = { ...V3_BASE_INPUTS, sellingPrice: 17052, commissionRate: 8, loyaltyRate: 8 };
    const costs2 = computeCosts(inputs2);
    expect(costs2.commissionAmount).toBe(800);
    expect(costs2.loyaltyBenefitAmount).toBe(700);
    expect(costs2.remainingCacPool).toBe(0);
    expect(costs2.cacExceeded).toBe(true);
  });

  it('C & F. Computes variable-fee break-even, loss-item sensitivity, free-delivery scenario & zero default velocity', () => {
    const inputs = { ...V3_BASE_INPUTS, sellingPrice: 17052 };
    const costs = computeCosts(inputs);
    const profit = computeProfit(inputs, costs);
    const margins = computeMargins(inputs, costs, profit);

    // Verify breakEvenPrice yields ~0 contribution when plugged back in!
    const beCosts = computeCosts({ ...inputs, sellingPrice: margins.breakEvenPrice });
    const beProfit = computeProfit({ ...inputs, sellingPrice: margins.breakEvenPrice }, beCosts);
    expect(beProfit.realisedContribution).toBeCloseTo(0, 1);

    // Sensitivity runs on BOTH profitable AND loss-making items and perturbs zero-valued delivery
    const lossSens = computeSensitivity({ ...V3_BASE_INPUTS, sellingPrice: 12000 }, computeCosts({ ...V3_BASE_INPUTS, sellingPrice: 12000 }), computeProfit({ ...V3_BASE_INPUTS, sellingPrice: 12000 }, computeCosts({ ...V3_BASE_INPUTS, sellingPrice: 12000 })));
    expect(lossSens.length).toBeGreaterThan(0);
    expect(lossSens.some((s) => s.key === 'deliveryCost')).toBe(true);

    // Free delivery to customer costs FSC MWK 2,500 (700 absorbed by uncommitted CAC + 1,800 net contribution drop)
    const freeDelivScenario = DEFAULT_SCENARIOS.find((s) => s.id === 'fsc_funded_delivery')!;
    const scenRes = runScenario(inputs, profit.realisedContribution, freeDelivScenario);
    expect(scenRes.delta).toBeCloseTo(-1800, 1);

    // When CAC is fully committed (15% agent tier), free delivery reduces contribution by the full MWK 2,500
    const fullCacInputs = { ...inputs, commissionRate: 15 };
    const fullCacProfit = computeProfit(fullCacInputs, computeCosts(fullCacInputs));
    const scenResFullCac = runScenario(fullCacInputs, fullCacProfit.realisedContribution, freeDelivScenario);
    expect(scenResFullCac.delta).toBeCloseTo(-2500, 1);

    // Forecast does NOT invent 2 units/day demand
    const forecast = computeForecast(inputs, profit);
    expect(forecast.dailyVelocityUsed).toBe(0);
    expect(forecast.month.revenue).toBe(0);
    expect(forecast.projections.find((p) => p.sales === 100)?.revenue).toBe(17052 * 100);

    // Positive low-margin item is not marked Unprofitable
    const lowHealth = computeHealth({ ...margins, contributionMarginPct: 2, roi: 3, costRatio: 98 }, 15, { ...profit, realisedContribution: 200 });
    expect(lowHealth.tier).toBe('Low Margin');
  });

  it('D & E. Verifies Portfolio Engine: 80/12/5/3 primary split, 35/35/20/10 surplus on 10M, 6-month runway, packaging 70% saving & demo exclusion', () => {
    const engine = new PortfolioFinancialEngine(
      [
        {
          id: 'ord-1',
          total: 50000000,
          status: 'paid',
          created_at: '2026-12-05T10:00:00Z',
          items: [{ product_id: 'p1', name: 'Luxury Item', price: 10000000, quantity: 5, vendor_cost: 4000000 }],
          total_vendor_cost: 20000000,
          cac_total: 3000000,
          packaging_total: 5000,
          actual_packaging_cost: 1500,
          logistics_total: 0,
          payment_provision_total: 1500000,
          vat_equivalent_total: 7446808.51,
          additional_ordinary_revenue: 7446808.51,
          output_vat_liability: 0,
          fsc_markup_total: 15000000,
          net_fsc_contribution: 15000000,
          agent_commission_total: 1600000,
          loyalty_discount_total: 0,
          customer_id: 'c1',
        },
        {
          id: 'ord-demo',
          total: 99999999,
          status: 'paid',
          is_demo: true,
          created_at: '2026-12-06T10:00:00Z',
          items: [{ product_id: 'p1', name: 'Demo', price: 99999999, quantity: 1 }],
        },
      ],
      [{ id: 'p1', name: 'Luxury Item', vendor_cost: 4000000, price: 10000000, rights_type: 'shared' }],
      [],
      {
        commission_rate: 8,
        cac_rate: 15,
        fsc_markup_rate: 15,
        gateway_rate: 3,
        marketing_rate: 15,
        platform_rate: 0,
        reserve_rate: 0,
        tax_rate: 17.5,
        vat_pricing_rate: 17.5,
        vat_registered: false,
        vat_turnover_threshold: 50000000,
        packaging_cost: 1000,
        delivery_cost: 0,
        operations_cost: 0,
        monthly_ordinary_obligations: 2000000, // 80% of 15M = 12M => Eligible surplus = 12M - 2M = 10M!
      }
    );

    // Demo order excluded!
    expect(engine.getRevenue()).toBe(50000000);

    // Stage 1 (80/12/5/3) on 15,000,000 contribution
    const dist = engine.getContributionDistribution();
    expect(dist.ordinaryOperations).toBeCloseTo(12000000, 2);
    expect(dist.emergencyReserve).toBeCloseTo(1800000, 2);
    expect(dist.workingCapitalProtection).toBeCloseTo(750000, 2);
    expect(dist.debtProtection).toBeCloseTo(450000, 2);

    // Stage 2 (35/35/20/10) on MWK 10,000,000 eligible surplus (Section 8 worked example)
    expect(dist.eligibleSurplus).toBeCloseTo(10000000, 2);
    expect(dist.infrastructure).toBeCloseTo(3500000, 2);
    expect(dist.reinvestment).toBeCloseTo(3500000, 2);
    expect(dist.ownership).toBeCloseTo(2000000, 2);
    expect(dist.employeeBonus).toBeCloseTo(1000000, 2);
    expect(dist.ownershipActive).toBe(false);
    expect(dist.bonusActive).toBe(false);

    // Packaging efficiency worked example: 5 items * 1000 = 5000 alloc, actual 1500 => saving 3500 (70%), cost/item 300
    const pkg = engine.getPackagingEfficiency();
    expect(pkg.allocation).toBe(5000);
    expect(pkg.actualCost).toBe(1500);
    expect(pkg.saving).toBe(3500);
    expect(pkg.savingRatePct).toBeCloseTo(70, 2);
    expect(pkg.costPerItem).toBe(300);

    // VAT readiness threshold reached at 50M
    const vat = engine.getVatCompliance(50000000);
    expect(vat.vatRegistered).toBe(false);
    expect(vat.remainingHeadroom).toBe(0);
    expect(vat.alertLevel).toBe('urgent');
    expect(vat.additionalOrdinaryRevenue).toBeCloseTo(7446808.51, 2);

    // Treasury 6-month runway check: 10M cash reserve / 2M monthly obligations = 5.0 months (Healthy)
    const treasury = engine.getTreasuryAnalytics(10000000);
    expect(treasury.runway).toBeCloseTo(5.0, 2);
    expect(treasury.operatingSustainability).toBe('Healthy');
  });
});
