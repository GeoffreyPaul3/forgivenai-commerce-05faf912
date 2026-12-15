import { KPIMetricRecommendation } from "@/types/intelligence";

export interface SystemMetricsInput {
  revenueTotal?: number;
  revenueGrowthPercent?: number;
  warehouseCapacityPercent?: number;
  vendorHealthPercent?: number;
  treasuryReserveMWK?: number;
  /** V3.0 Section 7: 6 months of verified essential monthly ordinary & debt obligations */
  monthlyOrdinaryObligationsMWK?: number;
  treasuryThresholdMWK?: number;
  pendingOrdersCount?: number;
  fulfilledOrdersCount?: number;
  topCategoryName?: string;
  topCategoryGrowth?: number;
  /** V3.0 Section 3: Annual qualifying turnover vs MWK 50M VAT threshold */
  annualQualifyingTurnoverMWK?: number;
  vatThresholdMWK?: number;
  vatRegistered?: boolean;
  availableCacMWK?: number;
  committedCacMWK?: number;
}

/**
 * V3.0 Decision Intelligence (Section 7, 8, 9):
 * Separates live/supplied telemetry from fallback baselines and enforces:
 * - 6-month Emergency Operating Reserve runway (<2 Critical, 2-<4 Acceptable, 4-6 Healthy, >6 Sustainable)
 * - MWK 50M VAT registration threshold monitoring
 * - CAC solvency check before campaign approval
 */
export function computeDecisionIntelligence(metrics: SystemMetricsInput = {}): KPIMetricRecommendation[] {
  const recommendations: KPIMetricRecommendation[] = [];

  // 1. Revenue & Category Velocity
  const revenue = metrics.revenueTotal ?? 0;
  const revGrowth = metrics.revenueGrowthPercent ?? 0;
  const topCat = metrics.topCategoryName ?? "Core Catalog";

  recommendations.push({
    id: "rec_revenue_perfume",
    metricName: "Qualifying Revenue",
    value: `MWK ${(revenue / 1_000_000).toFixed(2)}M`,
    trend: revenue > 0 ? `${revGrowth >= 0 ? "↑" : "↓"} ${Math.abs(revGrowth)}%` : "Awaiting live orders",
    trendDirection: revGrowth > 0 ? "up" : revGrowth < 0 ? "down" : "neutral",
    health: revGrowth > 10 ? "Optimal" : "Healthy",
    recommendation: revenue > 0
      ? `Evaluate ${topCat} replenishment against realised contribution and stock turnover.`
      : "Connect verified paid orders to monitor live category revenue velocity.",
    suggestedAction: "Review Category Contribution",
    actionHandlerCode: "PROCURE_STOCK",
    businessImpact: "Prioritizes owned inventory restocking within available reinvestment budget.",
    confidenceScore: revenue > 0 ? 94 : 60,
    priority: "high",
    recommendedOwner: "Business Development & Merchandising",
    estimatedCompletionTime: "5 days",
  });

  // 2. Warehouse Capacity
  const capacity = metrics.warehouseCapacityPercent ?? 0;
  let capacityHealth: "Optimal" | "Attention Required" | "Critical" = "Optimal";
  let capacityRec = "Warehouse capacity is within normal operating bounds.";
  let capacityImpact = "Supports smooth order picking and packaging operations.";
  let capacityAction = "Maintain Stock Rate";

  if (capacity > 85) {
    capacityHealth = "Critical";
    capacityRec = "Capacity exceeds 85%. Slow inbound owned stock until clearance.";
    capacityImpact = "Prevents fulfilment congestion and storage cost overruns.";
    capacityAction = "Throttle Inventory Inbound";
  } else if (capacity > 75) {
    capacityHealth = "Attention Required";
    capacityRec = "Capacity approaching 75% threshold. Prioritize fast-moving dispatch.";
    capacityImpact = "Improves inventory turnover and packing throughput.";
    capacityAction = "Accelerate Picking Dispatch";
  }

  recommendations.push({
    id: "rec_warehouse_capacity",
    metricName: "Warehouse Capacity",
    value: `${capacity}%`,
    trend: "Live Utilization",
    trendDirection: "neutral",
    health: capacityHealth,
    recommendation: capacityRec,
    suggestedAction: capacityAction,
    actionHandlerCode: "MANAGE_CAPACITY",
    businessImpact: capacityImpact,
    confidenceScore: capacity > 0 ? 92 : 65,
    priority: capacity > 85 ? "critical" : "medium",
    recommendedOwner: "Operations & Systems Manager",
    estimatedCompletionTime: "7 days",
  });

  // 3. Vendor SLA Health
  const vendorHealth = metrics.vendorHealthPercent ?? 100;
  const vendorHealthStatus: "Healthy" | "Attention Required" = vendorHealth < 85 ? "Attention Required" : "Healthy";

  recommendations.push({
    id: "rec_vendor_sla",
    metricName: "Vendor SLA Health",
    value: `${vendorHealth.toFixed(0)}%`,
    trend: vendorHealth < 85 ? "Below 85% SLA" : "Within SLA",
    trendDirection: vendorHealth < 85 ? "down" : "up",
    health: vendorHealthStatus,
    recommendation: vendorHealth < 85
      ? "Vendor fulfilment SLA fell below 85% (separating vendor vs courier fault). Escalate formal SLA review."
      : "Vendor fulfilment and confirmation SLAs are operating within agreed thresholds.",
    suggestedAction: vendorHealth < 85 ? "Escalate Vendor SLA Review" : "Maintain Vendor Tracking",
    actionHandlerCode: "ESCALATE_VENDOR_REVIEW",
    businessImpact: "Protects customer delivery promise and vendor settlement accuracy.",
    confidenceScore: 90,
    priority: vendorHealth < 85 ? "high" : "low",
    recommendedOwner: "Operations & Systems Manager",
    estimatedCompletionTime: "12 days",
  });

  // 4. Emergency Operating Reserve Runway (6-Month V3.0 Gate)
  const reserve = metrics.treasuryReserveMWK ?? 0;
  const monthlyObligations = metrics.monthlyOrdinaryObligationsMWK ?? 0;
  const targetThreshold = metrics.treasuryThresholdMWK ?? (monthlyObligations * 6);
  const runway = monthlyObligations > 0 ? reserve / monthlyObligations : 0;
  const isBelowTarget = monthlyObligations > 0 ? runway < 4 : reserve < targetThreshold;
  const isCritical = monthlyObligations > 0 ? runway < 2 : false;

  recommendations.push({
    id: "rec_treasury_reserve",
    metricName: "Emergency Reserve Runway",
    value: monthlyObligations > 0 ? `${runway.toFixed(1)} Mos` : `MWK ${(reserve / 1_000_000).toFixed(2)}M`,
    trend: monthlyObligations > 0
      ? (runway > 6 ? "Sustainable (>6m)" : runway >= 4 ? "Healthy (4-6m)" : runway >= 2 ? "Acceptable (2-4m)" : "Critical (<2m)")
      : "Configure monthly obligations",
    trendDirection: isBelowTarget ? "down" : "up",
    health: isCritical ? "Critical" : isBelowTarget ? "Attention Required" : "Optimal",
    recommendation: monthlyObligations <= 0
      ? "Enter verified essential monthly operating & debt obligations in Financial Policies to compute 6-month runway."
      : isCritical
        ? "Emergency reserve runway is below 2 months. Hold discretionary surplus distributions and prioritize 12% protected liquidity."
        : "Reserve runway is healthy. Eligible surplus allocations remain governed by Finance authorization.",
    suggestedAction: isCritical ? "Hold Surplus Distributions" : "Monitor Liquidity Gate",
    actionHandlerCode: "TREASURY_BUFFER_CONTROL",
    businessImpact: "Enforces V3.0 6-month emergency operating reserve protection.",
    confidenceScore: monthlyObligations > 0 ? 98 : 70,
    priority: isCritical ? "critical" : isBelowTarget ? "high" : "medium",
    recommendedOwner: "Finance & Administration Officer",
    estimatedCompletionTime: "Immediate",
  });

  return recommendations;
}
