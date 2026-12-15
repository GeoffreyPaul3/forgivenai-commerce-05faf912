import { MarginResult, HealthResult, CostBreakdown, ProfitResult } from './types';

export interface HealthWeights {
  contributionWeight: number; // default 40
  roiWeight: number;          // default 40
  costEfficiencyWeight: number; // default 20
  roiBenchmarkPct: number;    // default 15 (matches 15% default cost-based markup)
}

const DEFAULT_WEIGHTS: HealthWeights = {
  contributionWeight: 40,
  roiWeight: 40,
  costEfficiencyWeight: 20,
  roiBenchmarkPct: 15,
};

/**
 * Computes configurable 0–100 Financial Health Score (V3.0 Section 9).
 * Avoids labelling positive-contribution items as 'Unprofitable' based solely on score.
 */
export function computeHealth(
  margins: MarginResult,
  targetMarginPct: number,
  profit?: ProfitResult,
  costs?: CostBreakdown,
  weights: HealthWeights = DEFAULT_WEIGHTS
): HealthResult {
  const effectiveTarget = targetMarginPct > 0 ? targetMarginPct : 10;
  let score = 0;

  // 1. Contribution Margin component
  if (margins.contributionMarginPct >= effectiveTarget) {
    score += weights.contributionWeight;
  } else if (margins.contributionMarginPct > 0) {
    score += (margins.contributionMarginPct / effectiveTarget) * weights.contributionWeight;
  }

  // 2. Cost-based Markup / ROI component
  if (margins.roi >= weights.roiBenchmarkPct) {
    score += weights.roiWeight;
  } else if (margins.roi > 0) {
    score += (margins.roi / weights.roiBenchmarkPct) * weights.roiWeight;
  }

  // 3. Cost Efficiency & CAC coverage component
  if (margins.costRatio < 85) {
    score += weights.costEfficiencyWeight;
  } else if (margins.costRatio < 100) {
    score += ((100 - margins.costRatio) / 15) * weights.costEfficiencyWeight;
  }

  // Penalize CAC over-commitment if commission + loyalty exceed available CAC
  if (costs?.cacExceeded) {
    score = Math.max(0, score - 15);
  }

  score = Math.min(100, Math.max(0, Math.round(score)));

  const hasPositiveContribution = (profit?.realisedContribution ?? margins.contributionMarginPct) > 0;

  let tier: HealthResult['tier'] = 'Unprofitable';
  let color = 'text-red-500';

  if (!hasPositiveContribution) {
    tier = 'Unprofitable';
    color = 'text-red-500';
  } else if (score >= 90) {
    tier = 'Excellent';
    color = 'text-emerald-500';
  } else if (score >= 75) {
    tier = 'Healthy';
    color = 'text-green-500';
  } else if (score >= 55) {
    tier = 'Needs Review';
    color = 'text-amber-500';
  } else {
    // V3.0 Section 9: distinguish positive low-margin sales from actual losses
    tier = 'Low Margin';
    color = 'text-amber-600';
  }

  return { score, tier, color };
}
