export type ProductRightsType = 'shared' | 'exclusive' | 'fsc_owned';
export type TaxClassification = 'standard' | 'zero_rated' | 'exempt';

export interface PricingInputs {
  /** Applicable acquisition cost per unit (vendorCost for marketplace, landedCost for fsc_owned). */
  vendorCost: number;
  /** Optional explicit landed cost (overrides vendorCost when rightsType === 'fsc_owned'). */
  landedCost?: number;
  /** Legacy ordinary overhead field — defaults to 0 under V3.0 (ordinary overhead is funded from 80% FSC contribution). */
  operationsCost: number;
  /** Actual or recommended selling price (MWK). */
  sellingPrice: number;
  /** Payment fund provision rate (% of final customer price, default 3.00%). */
  gatewayRate: number;
  /** CAC allocation rate (% of acquisition cost C, default 15.00%). */
  cacRate?: number;
  /** Legacy alias for cacRate (%). */
  marketingRate: number;
  /** FSC markup rate (% of acquisition cost C, default 15.00%). */
  markupRate?: number;
  /** Closing agent commission tier rate (% of acquisition cost C, default 8.00%). */
  commissionRate: number;
  /** Customer loyalty benefit rate (% of acquisition cost C, default 0% or tier rate 8-15%). */
  loyaltyRate?: number;
  /** Legacy field (default 0% under V3.0). */
  platformRate: number;
  /** Legacy field (default 0% under V3.0; reserve is 12% of FSC contribution). */
  reserveRate: number;
  /** VAT-ready pricing rate (% for standard-rated products, default 17.50%). */
  taxRate: number;
  /** Tax classification of the product. */
  taxClassification?: TaxClassification;
  /** Whether FSC is currently VAT-registered with MRA (false => VAT-equivalent is additional ordinary revenue). */
  vatRegistered?: boolean;
  /** Packaging fund provision per unit (default 1000 MWK). */
  packagingCost: number;
  /** FSC-funded delivery provision per unit (default 0 MWK). */
  deliveryCost: number;
  /** Target contribution / margin benchmark (%). */
  targetMarginPct: number;
  /** Product ownership/rights type. */
  rightsType?: ProductRightsType;
  /** Rounding increment for recommended price (default 1 MWK). */
  roundingIncrement?: number;
  /** Optional cost-basis CAC concession (X in MWK). */
  cacConcession?: number;
}

export interface CostBreakdown {
  /** Effective acquisition cost C. */
  acquisitionCost: number;
  vendorCost: number;
  operationsCost: number;
  /** Payment fund provision F = P * G. */
  gatewayFee: number;
  /** Original CAC entitlement A = C * a. */
  cacEntitlement: number;
  /** Remaining/effective CAC after concession or retail discount. */
  marketingCost: number;
  /** Target FSC markup M = C * m. */
  targetMarkup: number;
  /** Agent commission (tierRate% * C, funded inside CAC). */
  commissionAmount: number;
  /** Customer loyalty benefit (funded from remaining CAC after commission). */
  loyaltyBenefitAmount: number;
  /** Remaining unallocated CAC available for acquisition/retention fund. */
  remainingCacPool: number;
  /** Whether combined commission + loyalty exceeds available CAC (blocked by policy). */
  cacExceeded: boolean;
  /** VAT-equivalent component T = P * V / (1 + V). */
  vatEquivalent: number;
  /** Output VAT liability (T when vatRegistered && standard-rated, else 0). */
  taxAmount: number;
  /** Additional ordinary revenue while lawfully unregistered (T when !vatRegistered && standard-rated, else 0). */
  additionalOrdinaryRevenue: number;
  /** Rounding residual posted explicitly to FSC contribution. */
  roundingResidual: number;
  platformFee: number;
  reserveAmount: number;
  packagingCost: number;
  deliveryCost: number;
  /** Unrounded recommended price P_raw = B / (1/(1+V) - G). */
  unroundedRecommendedPrice: number;
  /** Recommended price rounded upward to configured currency increment. */
  recommendedPrice: number;
  /** Protected cost & fund subtotal B = C + A' + M + K + D. */
  protectedSubtotal: number;
  totalDirectCosts: number;
  totalSalesCosts: number;
  totalBusinessCosts: number;
  /** Total non-contribution deductions (C + A_eff + K + D + F + T + ops + platform + reserve). */
  totalCost: number;
}

export interface ProfitResult {
  /** Gross profit = P - F - T - C - ops. */
  grossProfit: number;
  /** Realised FSC economic contribution (markup retained + rounding residual, less any shortfall). */
  realisedContribution: number;
  /** Alias for realisedContribution for backward compatibility. */
  netProfit: number;
  /** First-stage distribution (80% ordinary obligations, 20% protected liquidity = 12/5/3). */
  ordinaryObligationsAllocation: number;
  protectedLiquidityAllocation: number;
  emergencyReserveAllocation: number;
  workingCapitalProtectionAllocation: number;
  debtProtectionAllocation: number;
  /** True if realisedContribution < 0 (blocked unless manual exception). */
  isNegativeContribution: boolean;
}

export interface MarginResult {
  grossMarginPct: number;
  /** Contribution margin = realisedContribution / actualReceipts * 100. */
  netMarginPct: number;
  contributionMarginPct: number;
  /** Cost-based markup = realisedContribution / acquisitionCost * 100. */
  markupPct: number;
  /** Contribution ratio (marketplace: contribution / vendorCost * 100; owned: contribution / totalCost * 100). */
  roi: number;
  contributionRatioPct: number;
  costRatio: number;
  profitMultiple: number;
  vendorShare: number;
  fscShare: number;
  agentShare: number;
  /** Break-even price (cost + protected fund recovery with M = 0, recalculating F & T). */
  breakEvenPrice: number;
  /** Minimum price preserving full target FSC markup (absorbs CAC only). */
  minCacProtectedPrice: number;
  /** Max discount % from sellingPrice before negative contribution (recalculating variable F & T). */
  maxSafeDiscountPct: number;
  /** Max discount % preserving full target markup M (funded from CAC). */
  maxCacDiscountPct: number;
}

export interface PricingRule {
  id: string;
  condition: (inputs: PricingInputs, margin: MarginResult, profit: ProfitResult, costs?: CostBreakdown) => boolean;
  severity: 'critical' | 'warning' | 'info' | 'success';
  priority: number;
  title: (inputs: PricingInputs, margin: MarginResult, profit?: ProfitResult, costs?: CostBreakdown) => string;
  message: (inputs: PricingInputs, margin: MarginResult, profit: ProfitResult, costs?: CostBreakdown) => string;
}

export interface HealthResult {
  score: number;
  tier: 'Excellent' | 'Healthy' | 'Needs Review' | 'Low Margin' | 'Unprofitable';
  color: string;
}

export interface SensitivityFactor {
  key: string;
  label: string;
  currentValue: number;
  impactOnProfit: number;
  impactPct: number;
  direction: 'positive' | 'negative';
  perturbationLabel: string;
}

export interface ScenarioResult {
  label: string;
  netProfit: number;
  netMarginPct: number;
  roi: number;
  delta: number;
  sellingPrice: number;
  healthTier: HealthResult['tier'];
}

export interface ForecastResult {
  /** Velocity basis used (explicit or 0 when unconfigured — never treats demo baseline as demand). */
  dailyVelocityUsed: number;
  day: { revenue: number; profit: number };
  week: { revenue: number; profit: number };
  month: { revenue: number; profit: number };
  quarter: { revenue: number; profit: number };
  year: { revenue: number; profit: number };
  projections: Array<{ label: string; sales: number; revenue: number; profit: number }>;
}

export interface FullPricingResult {
  inputs: PricingInputs;
  isValid: boolean;
  costs: CostBreakdown;
  profit: ProfitResult;
  margins: MarginResult;
  health: HealthResult;
  recommendations: PricingRule[];
  sensitivity: SensitivityFactor[];
  scenarios: ScenarioResult[];
  forecast: ForecastResult;

  // Legacy aliases preserved for backward compatibility
  sellingPrice: number;
  grossProfit: number;
  grossMarginPct: number;
  markupPct: number;
  breakEvenPrice: number;
  maxDiscountPct: number;
  minProfitablePrice: number;
  confidenceScore: number;
  confidenceLabel: string;
  executiveInsight: string;
  vendorCostPct: number;
  operationsPct: number;
  fscProfitPct: number;
  priceForMargin: (targetPct: number) => number;
  discountedPrice: (pct: number) => number;
  discountedProfit: (pct: number) => number;
  discountedMargin: (pct: number) => number;
}

export const fmt = (num: number) => Math.round(num).toLocaleString('en-US');
export const fmtDec = (num: number) =>
  num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
