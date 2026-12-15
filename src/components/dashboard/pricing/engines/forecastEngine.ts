import { PricingInputs, ProfitResult, ForecastResult } from './types';

/**
 * V3.0 Forecast Engine (Section 9):
 * Retains horizons [1, 7, 30, 90, 365] and milestones [1, 10, 50, 100, 500, 1000].
 * Does NOT invent a 2-unit/day demand assumption — defaults to 0 unless supplied by
 * observed historical velocity or explicit required-velocity planning.
 */
export function computeForecast(inputs: PricingInputs, profit: ProfitResult, observedDailyVelocity: number = 0): ForecastResult {
  const velocity = Math.max(0, observedDailyVelocity || 0);
  const dRevenue = inputs.sellingPrice * velocity;
  const dProfit = profit.realisedContribution * velocity;

  const projections = [1, 10, 50, 100, 500, 1000].map((sales) => ({
    label: `${sales} Sales`,
    sales,
    revenue: inputs.sellingPrice * sales,
    profit: profit.realisedContribution * sales,
  }));

  return {
    dailyVelocityUsed: velocity,
    day: { revenue: dRevenue, profit: dProfit },
    week: { revenue: dRevenue * 7, profit: dProfit * 7 },
    month: { revenue: dRevenue * 30, profit: dProfit * 30 },
    quarter: { revenue: dRevenue * 90, profit: dProfit * 90 },
    year: { revenue: dRevenue * 365, profit: dProfit * 365 },
    projections,
  };
}
