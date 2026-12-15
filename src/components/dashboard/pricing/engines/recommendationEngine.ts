import { PricingInputs, MarginResult, ProfitResult, CostBreakdown, PricingRule, fmt } from './types';

/**
 * V3.0 Recommendation Rules Engine (Section 9):
 * - Blocks negative-contribution pricing automatically (Priority 1)
 * - Compares agent commission + loyalty concessions against available CAC (never arbitrary >70% vendor share)
 * - Distinguishes low positive margin from actual losses and reports safe CAC-backed discount headroom
 */
export const PRICING_RULES: PricingRule[] = [
  {
    id: 'negative_contribution_blocked',
    condition: (_i, _m, p) => p.isNegativeContribution,
    severity: 'critical',
    priority: 1,
    title: () => 'Negative Contribution — Blocked Automatically',
    message: (i, m, p) =>
      `Selling price MWK ${fmt(i.sellingPrice)} yields a contribution deficit of MWK ${fmt(Math.abs(p.realisedContribution))}. Minimum break-even price (including payment & VAT provisions) is MWK ${fmt(Math.ceil(m.breakEvenPrice))}.`
  },
  {
    id: 'cac_overcommitted',
    condition: (_i, _m, _p, c) => !!c && c.cacExceeded,
    severity: 'critical',
    priority: 2,
    title: () => 'Commission & Loyalty Exceed Available CAC',
    message: (_i, _m, _p, c) =>
      `Committed agent commission (MWK ${fmt(c?.commissionAmount || 0)}) + requested loyalty benefit exceeds available CAC (MWK ${fmt(c?.marketingCost || 0)}). Policy prohibits auto top-up from FSC markup.`
  },
  {
    id: 'markup_below_target',
    condition: (i, _m, p, c) => {
      if (!c || p.isNegativeContribution || i.sellingPrice <= 0) return false;
      return p.realisedContribution + 0.5 < c.targetMarkup;
    },
    severity: 'warning',
    priority: 3,
    title: (_i, m) => `Contribution Below Target (${m.markupPct.toFixed(1)}% on Cost)`,
    message: (i, _m, _p, c) =>
      `Recommended V3.0 price is MWK ${fmt(c?.recommendedPrice || 0)} to preserve full MWK ${fmt(c?.targetMarkup || 0)} FSC markup plus CAC, packaging, payment & VAT provisions (current price: MWK ${fmt(i.sellingPrice)}).`
  },
  {
    id: 'commission_vs_cac_tight',
    condition: (_i, _m, _p, c) => !!c && c.marketingCost > 0 && !c.cacExceeded && (c.commissionAmount / c.marketingCost) > 0.85,
    severity: 'info',
    priority: 4,
    title: (_i, _m, _p, c) => `Agent Commission Uses ${c && c.marketingCost > 0 ? ((c.commissionAmount / c.marketingCost) * 100).toFixed(0) : 0}% of CAC`,
    message: (_i, _m, _p, c) =>
      `Only MWK ${fmt(c?.remainingCacPool || 0)} remains in CAC after agent commission. Cap additional customer loyalty concessions within remaining CAC.`
  },
  {
    id: 'healthy_contribution',
    condition: (_i, _m, p, c) => !!c && !p.isNegativeContribution && p.realisedContribution + 0.5 >= c.targetMarkup,
    severity: 'success',
    priority: 10,
    title: (_i, m) => `Compliant — ${m.contributionMarginPct.toFixed(1)}% Contribution Margin`,
    message: (_i, m, p, c) =>
      `FSC realises MWK ${fmt(p.realisedContribution)} contribution (${m.markupPct.toFixed(1)}% on cost; MWK ${fmt(c?.remainingCacPool || 0)} unspent CAC). Max CAC-safe discount: ${m.maxCacDiscountPct.toFixed(1)}% (break-even: ${m.maxSafeDiscountPct.toFixed(1)}%).`
  }
];

export function evaluateRules(
  inputs: PricingInputs,
  margins: MarginResult,
  profit: ProfitResult,
  costs?: CostBreakdown
): PricingRule[] {
  return PRICING_RULES
    .filter((rule) => rule.condition(inputs, margins, profit, costs))
    .sort((a, b) => a.priority - b.priority);
}
