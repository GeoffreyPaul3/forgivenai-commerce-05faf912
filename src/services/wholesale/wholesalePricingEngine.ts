/**
 * FSC WHOLESALE PRICING & OPERATING CONTROLS ENGINE (Brief Version 4.1 — 21 Dec 2026)
 *
 * Implements strictly separate wholesale pricing logic from retail V3.0:
 *   Final wholesale price = net landed/acquisition cost + FSC markup + applicable VAT
 *
 * Explicitly excludes from the wholesale price formula:
 *   - CAC allocation (0%)
 *   - Transport / delivery provision (0)
 *   - Payment gateway provision (0%)
 *   - Separate packaging charge (0; covered inside retained FSC markup)
 */

export type WholesaleProductType = "brand_new" | "second_hand_bale";
export type VatInputTreatment = "net" | "vat_inclusive_recoverable" | "vat_inclusive_nonrecoverable";
export type WholesaleTaxClassification = "standard" | "zero_rated" | "exempt";

export interface WholesalePolicyConfig {
  vatRegistered: boolean;
  vatRatePct: number; // e.g., 17.5
  defaultBrandNewMarkupPct: number; // 15% default
  defaultBaleMarkupMwk: number; // e.g., 100,000
  baleMarkupMinMwk: number; // 50,000
  baleMarkupMaxMwk: number; // 150,000
  roundingIncrement: number; // e.g., 100
}

export const DEFAULT_WHOLESALE_POLICY: WholesalePolicyConfig = {
  vatRegistered: false,
  vatRatePct: 17.5,
  defaultBrandNewMarkupPct: 15,
  defaultBaleMarkupMwk: 100_000,
  baleMarkupMinMwk: 50_000,
  baleMarkupMaxMwk: 150_000,
  roundingIncrement: 100,
};

export interface WholesalePricingInput {
  productType: WholesaleProductType;
  sellingUnit: string;
  acquisitionCostGross: number;
  vatInputTreatment: VatInputTreatment;
  hasValidSupplierTaxInvoice?: boolean;
  taxClassification: WholesaleTaxClassification;
  fscVatRegistered: boolean;
  vatRatePct?: number;
  brandNewMarkupPct?: number | null;
  baleFixedMarkupMwk?: number | null;
  roundingIncrement?: number | null;
  contentsPerUnit?: number | null;
  retailComparePricePerBaseUnit?: number | null;
  actualPackagingHandlingCost?: number | null;
  pricingExceptionNote?: string | null;
}

export interface WholesalePricingResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  productType: WholesaleProductType;
  sellingUnit: string;
  acquisitionCostGross: number;
  netAcquisitionCost: number;
  deductedInputVat: number;
  plannedFscMarkup: number;
  realizedFscMarkup: number;
  roundingResidual: number;
  subtotalExVat: number;
  vatApplicable: boolean;
  vatRatePct: number;
  outputVatAmount: number;
  rawFinalWholesalePrice: number;
  finalWholesalePrice: number;
  // Retail provisions strictly zero under Brief v4.1 Section 2
  cacProvision: 0;
  packagingProvision: 0;
  deliveryProvision: 0;
  paymentGatewayProvision: 0;
  // Operating controls (Brief v4.1 Section 7)
  actualPackagingHandlingCost: number;
  remainingContribution: number;
  wholesalePricePerBaseUnit: number | null;
  resellerEarningRoomPerBaseUnit: number | null;
  resellerEarningMarginPct: number | null;
}

export function cleanNumericPrecision(val: number): number {
  return Math.round(val * 1_000_000) / 1_000_000;
}

export function roundUpToIncrement(val: number, increment: number): number {
  const safeInc = increment > 0 ? increment : 1;
  const cleaned = cleanNumericPrecision(val);
  return Math.ceil(cleaned / safeInc) * safeInc;
}

export function computeWholesalePricing(input: WholesalePricingInput): WholesalePricingResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.sellingUnit || !input.sellingUnit.trim()) {
    errors.push("Selling unit is required.");
  }

  const grossCost = Number(input.acquisitionCostGross);
  if (!Number.isFinite(grossCost) || grossCost <= 0) {
    errors.push("Required acquisition/landed cost must be greater than zero.");
  }

  const vatRatePct = Number.isFinite(Number(input.vatRatePct)) ? Math.max(0, Number(input.vatRatePct)) : 17.5;
  const vatDec = vatRatePct / 100;
  const roundingIncrement =
    input.roundingIncrement && input.roundingIncrement > 0 ? Number(input.roundingIncrement) : 100;

  // Brief v4.1 Section 1: "Do not invent item counts for sealed bales."
  if (input.productType === "second_hand_bale" && input.sellingUnit === "bale" && input.contentsPerUnit && input.contentsPerUnit > 0) {
    warnings.push("Sealed bales should normally leave internal item counts blank rather than inventing an unverified count.");
  }

  // VAT-01 Input tax deduction check
  let netAcquisitionCost = Math.max(0, Number.isFinite(grossCost) ? grossCost : 0);
  let deductedInputVat = 0;

  if (input.vatInputTreatment === "vat_inclusive_recoverable") {
    if (input.hasValidSupplierTaxInvoice === false) {
      warnings.push("Input VAT credit cannot be deducted from a quotation alone without a valid supplier tax invoice; retaining gross cost.");
    } else if (vatDec > 0) {
      netAcquisitionCost = cleanNumericPrecision(grossCost / (1 + vatDec));
      deductedInputVat = cleanNumericPrecision(grossCost - netAcquisitionCost);
    }
  }

  // Markup strictly governed by product_type (NEVER by sellingUnit)
  let plannedFscMarkup = 0;
  if (input.productType === "second_hand_bale") {
    const fixed = input.baleFixedMarkupMwk ?? DEFAULT_WHOLESALE_POLICY.defaultBaleMarkupMwk;
    if (!Number.isFinite(fixed) || fixed < 0) {
      errors.push("Fixed markup for second-hand bales must be zero or positive.");
    } else {
      plannedFscMarkup = Number(fixed);
      if (
        (plannedFscMarkup < DEFAULT_WHOLESALE_POLICY.baleMarkupMinMwk ||
          plannedFscMarkup > DEFAULT_WHOLESALE_POLICY.baleMarkupMaxMwk) &&
        !input.pricingExceptionNote?.trim()
      ) {
        warnings.push(
          `Second-hand bale markup MWK ${plannedFscMarkup.toLocaleString()} is outside standard MWK 50,000–150,000 policy range; record an approved exception note.`
        );
      }
    }
  } else {
    const pct = input.brandNewMarkupPct ?? DEFAULT_WHOLESALE_POLICY.defaultBrandNewMarkupPct;
    if (!Number.isFinite(pct) || pct < 0) {
      errors.push("FSC markup percentage for brand-new stock must be zero or positive.");
    } else {
      plannedFscMarkup = cleanNumericPrecision(netAcquisitionCost * (Number(pct) / 100));
    }
  }

  const subtotalExVat = cleanNumericPrecision(netAcquisitionCost + plannedFscMarkup);
  const vatApplicable = Boolean(input.fscVatRegistered) && input.taxClassification === "standard" && vatDec > 0;

  if (!input.fscVatRegistered && input.vatInputTreatment === "vat_inclusive_recoverable") {
    warnings.push("Lawfully unregistered FSC cannot present output VAT or deduct recoverable input VAT; verify with Finance before publishing.");
  }

  const rawFinalWholesalePrice = vatApplicable
    ? cleanNumericPrecision(subtotalExVat * (1 + vatDec))
    : subtotalExVat;

  const finalWholesalePrice =
    errors.length === 0 ? roundUpToIncrement(rawFinalWholesalePrice, roundingIncrement) : 0;

  const netRevenueExVat = vatApplicable
    ? cleanNumericPrecision(finalWholesalePrice / (1 + vatDec))
    : finalWholesalePrice;

  const outputVatAmount = vatApplicable
    ? cleanNumericPrecision(finalWholesalePrice - netRevenueExVat)
    : 0;

  const realizedFscMarkup = errors.length === 0 ? cleanNumericPrecision(netRevenueExVat - netAcquisitionCost) : 0;
  const roundingResidual = errors.length === 0 ? cleanNumericPrecision(realizedFscMarkup - plannedFscMarkup) : 0;

  const actualHandling = Math.max(0, Number(input.actualPackagingHandlingCost || 0));
  const remainingContribution = cleanNumericPrecision(realizedFscMarkup - actualHandling);

  // Brief Section 7 Profitability / Reseller Earning Room pre-publication check
  const contents = input.contentsPerUnit && input.contentsPerUnit > 0 ? Number(input.contentsPerUnit) : null;
  const wholesalePricePerBaseUnit =
    finalWholesalePrice > 0
      ? cleanNumericPrecision(contents ? finalWholesalePrice / contents : finalWholesalePrice)
      : null;

  let resellerEarningRoomPerBaseUnit: number | null = null;
  let resellerEarningMarginPct: number | null = null;

  if (
    input.retailComparePricePerBaseUnit &&
    input.retailComparePricePerBaseUnit > 0 &&
    wholesalePricePerBaseUnit !== null
  ) {
    resellerEarningRoomPerBaseUnit = cleanNumericPrecision(
      input.retailComparePricePerBaseUnit - wholesalePricePerBaseUnit
    );
    resellerEarningMarginPct = cleanNumericPrecision(
      (resellerEarningRoomPerBaseUnit / input.retailComparePricePerBaseUnit) * 100
    );
    if (resellerEarningRoomPerBaseUnit <= 0 && !input.pricingExceptionNote?.trim()) {
      warnings.push(
        "Reseller earning room vs FSC routinely available retail price is zero or negative. Record an approved pricing exception or adjust markup/cost."
      );
    } else if (resellerEarningMarginPct < 10 && !input.pricingExceptionNote?.trim()) {
      warnings.push(
        `Low reseller margin (${resellerEarningMarginPct.toFixed(1)}% vs retail MWK ${Number(
          input.retailComparePricePerBaseUnit
        ).toLocaleString()}). Verify commercial viability.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    productType: input.productType,
    sellingUnit: input.sellingUnit,
    acquisitionCostGross: Number.isFinite(grossCost) ? grossCost : 0,
    netAcquisitionCost,
    deductedInputVat,
    plannedFscMarkup,
    realizedFscMarkup,
    roundingResidual,
    subtotalExVat,
    vatApplicable,
    vatRatePct,
    outputVatAmount,
    rawFinalWholesalePrice,
    finalWholesalePrice,
    cacProvision: 0,
    packagingProvision: 0,
    deliveryProvision: 0,
    paymentGatewayProvision: 0,
    actualPackagingHandlingCost: actualHandling,
    remainingContribution,
    wholesalePricePerBaseUnit,
    resellerEarningRoomPerBaseUnit,
    resellerEarningMarginPct,
  };
}

export interface WholesaleOrderMeasurementRow {
  id: string;
  wholesale_product_type?: string | null;
  total: number;
  total_vendor_cost?: number | null;
  fsc_markup_total?: number | null;
  vat_equivalent_total?: number | null;
  output_vat_liability?: number | null;
  wholesale_actual_handling_cost?: number | null;
  wholesale_quantity?: number | null;
  payment_status?: string | null;
  status?: string | null;
  is_demo?: boolean | null;
  items?: Array<{
    product_type?: string | null;
    quantity?: number | null;
    price?: number | null;
    net_acquisition_cost?: number | null;
    output_vat_amount?: number | null;
    realized_markup?: number | null;
  }> | null;
}

export interface WholesaleClaimAdjustmentRow {
  order_id: string;
  status?: string | null;
  remedy_type?: string | null;
  credit_note_amount?: number | null;
}

export interface WholesaleProductLineReport {
  productType: WholesaleProductType | "mixed";
  label: string;
  orderCount: number;
  totalUnits: number;
  grossBilled: number;
  revenueExVat: number;
  acquisitionCost: number;
  fscMarkup: number;
  actualPackagingHandling: number;
  creditNoteAdjustments: number;
  remainingContribution: number;
  supplierPayable: number;
  outputVatLiability: number;
}

/**
 * Brief v4.1 Section 7 Measurement:
 * "Report brand-new stock and second-hand bales separately, showing revenue excluding VAT,
 * acquisition cost, FSC markup, actual packaging/handling expenses, remaining contribution and supplier amounts payable."
 * Handles mixed multi-item wholesale orders line-by-line and deducts settled credit notes.
 */
export function buildWholesaleMeasurementReport(
  orders: WholesaleOrderMeasurementRow[],
  claims: WholesaleClaimAdjustmentRow[] = []
): WholesaleProductLineReport[] {
  const validOrders = orders.filter(
    (o) =>
      o.is_demo !== true &&
      o.status !== "cancelled" &&
      o.status !== "refunded" &&
      ["paid", "confirmed", "processing", "shipped", "delivered"].includes(o.status || "")
  );

  const settledClaimByOrder = new Map<string, number>();
  for (const c of claims) {
    if (
      c.status === "settled" &&
      (c.remedy_type === "credit_note" || c.remedy_type === "partial_refund") &&
      Number(c.credit_note_amount || 0) > 0
    ) {
      settledClaimByOrder.set(
        c.order_id,
        (settledClaimByOrder.get(c.order_id) || 0) + Number(c.credit_note_amount || 0)
      );
    }
  }

  const buckets: Record<"brand_new" | "second_hand_bale", WholesaleProductLineReport> = {
    brand_new: {
      productType: "brand_new",
      label: "Brand-New Wholesale Stock",
      orderCount: 0,
      totalUnits: 0,
      grossBilled: 0,
      revenueExVat: 0,
      acquisitionCost: 0,
      fscMarkup: 0,
      actualPackagingHandling: 0,
      creditNoteAdjustments: 0,
      remainingContribution: 0,
      supplierPayable: 0,
      outputVatLiability: 0,
    },
    second_hand_bale: {
      productType: "second_hand_bale",
      label: "Second-Hand Bales",
      orderCount: 0,
      totalUnits: 0,
      grossBilled: 0,
      revenueExVat: 0,
      acquisitionCost: 0,
      fscMarkup: 0,
      actualPackagingHandling: 0,
      creditNoteAdjustments: 0,
      remainingContribution: 0,
      supplierPayable: 0,
      outputVatLiability: 0,
    },
  };

  for (const o of validOrders) {
    const handling = Number(o.wholesale_actual_handling_cost || 0);
    const claimAdj = settledClaimByOrder.get(o.id) || 0;
    const orderItems = Array.isArray(o.items) ? o.items : [];

    // Line-by-line allocation when item snapshots are present (handles mixed wholesale baskets accurately)
    if (orderItems.length > 0 && orderItems.some((it) => it.product_type)) {
      const seenBuckets = new Set<"brand_new" | "second_hand_bale">();
      const orderGross = Math.max(1, Number(o.total || 0));

      for (const item of orderItems) {
        const key: "brand_new" | "second_hand_bale" =
          item.product_type === "second_hand_bale" ? "second_hand_bale" : "brand_new";
        const b = buckets[key];
        const qty = Number(item.quantity || 0);
        const lineGross = Number(item.price || 0) * qty;
        const share = lineGross / orderGross;
        const lineVat = Number(item.output_vat_amount || 0) * qty;
        const lineAcq = Number(item.net_acquisition_cost || 0) * qty;
        const lineRevExVat = Math.max(0, lineGross - lineVat);
        const lineMarkup =
          item.realized_markup !== undefined && item.realized_markup !== null
            ? Number(item.realized_markup) * qty
            : Math.max(0, lineRevExVat - lineAcq);
        const lineHandling = handling * share;
        const lineClaim = claimAdj * share;

        if (!seenBuckets.has(key)) {
          b.orderCount += 1;
          seenBuckets.add(key);
        }
        b.totalUnits += qty;
        b.grossBilled += lineGross;
        b.revenueExVat += lineRevExVat;
        b.acquisitionCost += lineAcq;
        b.fscMarkup += lineMarkup;
        b.actualPackagingHandling += lineHandling;
        b.creditNoteAdjustments += lineClaim;
        b.remainingContribution += lineMarkup - lineHandling - lineClaim;
        b.supplierPayable += lineAcq;
        b.outputVatLiability += lineVat;
      }
      continue;
    }

    const key: "brand_new" | "second_hand_bale" =
      o.wholesale_product_type === "second_hand_bale" ? "second_hand_bale" : "brand_new";
    const b = buckets[key];
    const vat = Number(o.output_vat_liability ?? o.vat_equivalent_total ?? 0);
    const gross = Number(o.total || 0);
    const acq = Number(o.total_vendor_cost || 0);
    const markup = Number(o.fsc_markup_total || 0);

    b.orderCount += 1;
    b.totalUnits += Number(o.wholesale_quantity || 0);
    b.grossBilled += gross;
    b.revenueExVat += Math.max(0, gross - vat);
    b.acquisitionCost += acq;
    b.fscMarkup += markup;
    b.actualPackagingHandling += handling;
    b.creditNoteAdjustments += claimAdj;
    b.remainingContribution += markup - handling - claimAdj;
    b.supplierPayable += acq;
    b.outputVatLiability += vat;
  }

  return [buckets.brand_new, buckets.second_hand_bale];
}
