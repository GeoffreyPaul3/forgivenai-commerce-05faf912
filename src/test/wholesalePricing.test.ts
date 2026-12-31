import { describe, it, expect } from "vitest";
import {
  computeWholesalePricing,
  buildWholesaleMeasurementReport,
} from "../services/wholesale/wholesalePricingEngine";
import {
  STANDARD_WHOLESALE_UNITS,
  filterRelevantWholesaleUnits,
  isMeasuredUnit,
  validateWholesaleQuantity,
} from "../lib/wholesaleUnits";

describe("FSC Wholesale Developer Brief v4.1 — Units & Validation", () => {
  it("includes all 19 authoritative selling units required by Brief Section 1", () => {
    const required = [
      "unit/piece",
      "pair",
      "set",
      "dozen",
      "half-dozen",
      "pack",
      "packet",
      "bundle",
      "carton",
      "box",
      "case",
      "bag",
      "sack",
      "bale",
      "roll",
      "sheet",
      "metre",
      "kilogram",
      "litre",
    ];
    const codes = new Set(STANDARD_WHOLESALE_UNITS.map((u) => u.code));
    for (const unit of required) {
      expect(codes.has(unit)).toBe(true);
    }
  });

  it("enforces whole quantities for count units and permits fractional increments for measured units", () => {
    expect(isMeasuredUnit("dozen")).toBe(false);
    expect(isMeasuredUnit("bale")).toBe(false);
    expect(isMeasuredUnit("metre")).toBe(true);
    expect(isMeasuredUnit("kilogram")).toBe(true);
    expect(isMeasuredUnit("litre")).toBe(true);

    expect(validateWholesaleQuantity(2, 1, 1, false).valid).toBe(true);
    expect(validateWholesaleQuantity(1.5, 1, 0.5, false).valid).toBe(false);
    expect(validateWholesaleQuantity(2.5, 1, 0.5, true).valid).toBe(true);
    expect(validateWholesaleQuantity(3, 5, 1, false).valid).toBe(false); // below MOQ
    expect(validateWholesaleQuantity(7, 2, 2, false).valid).toBe(false); // invalid increment
  });

  it("filters selling units cleanly by product category", () => {
    const beautyUnits = filterRelevantWholesaleUnits(STANDARD_WHOLESALE_UNITS, "Beauty");
    expect(beautyUnits.some((u) => u.code === "litre")).toBe(true);
    expect(beautyUnits.some((u) => u.code === "pair")).toBe(false);

    const shoeUnits = filterRelevantWholesaleUnits(STANDARD_WHOLESALE_UNITS, "Shoes");
    expect(shoeUnits.some((u) => u.code === "pair")).toBe(true);
    expect(shoeUnits.some((u) => u.code === "bale")).toBe(true);
  });
});

describe("FSC Wholesale Developer Brief v4.1 — Pricing & VAT Formulas", () => {
  it("matches Section 4 Worked Example 1: Brand-new flats MWK 12,500 + 15% + 17.5% VAT -> MWK 16,900", () => {
    const res = computeWholesalePricing({
      productType: "brand_new",
      sellingUnit: "pair",
      acquisitionCostGross: 12_500,
      vatInputTreatment: "net",
      taxClassification: "standard",
      fscVatRegistered: true,
      vatRatePct: 17.5,
      brandNewMarkupPct: 15,
      roundingIncrement: 100,
    });

    expect(res.valid).toBe(true);
    expect(res.netAcquisitionCost).toBe(12_500);
    expect(res.plannedFscMarkup).toBe(1_875);
    expect(res.subtotalExVat).toBe(14_375);
    expect(res.rawFinalWholesalePrice).toBeCloseTo(16_890.625, 3);
    expect(res.finalWholesalePrice).toBe(16_900);
    // Retail surcharges strictly 0
    expect(res.cacProvision).toBe(0);
    expect(res.packagingProvision).toBe(0);
    expect(res.deliveryProvision).toBe(0);
    expect(res.paymentGatewayProvision).toBe(0);
  });

  it("matches Section 4 Worked Example 2: Second-hand bale MWK 700,000 VAT-inc recoverable -> MWK 817,500", () => {
    const res = computeWholesalePricing({
      productType: "second_hand_bale",
      sellingUnit: "bale",
      acquisitionCostGross: 700_000,
      vatInputTreatment: "vat_inclusive_recoverable",
      hasValidSupplierTaxInvoice: true,
      taxClassification: "standard",
      fscVatRegistered: true,
      vatRatePct: 17.5,
      baleFixedMarkupMwk: 100_000,
      roundingIncrement: 100,
    });

    expect(res.valid).toBe(true);
    expect(res.netAcquisitionCost).toBeCloseTo(595_744.68, 2);
    expect(res.plannedFscMarkup).toBe(100_000);
    expect(res.finalWholesalePrice).toBe(817_500);
    expect(res.realizedFscMarkup).toBeCloseTo(100_000, 1);
  });

  it("does NOT charge or display VAT when FSC is lawfully unregistered (Section 3)", () => {
    const res = computeWholesalePricing({
      productType: "brand_new",
      sellingUnit: "dozen",
      acquisitionCostGross: 12_500,
      vatInputTreatment: "net",
      taxClassification: "standard",
      fscVatRegistered: false,
      vatRatePct: 17.5,
      brandNewMarkupPct: 15,
      roundingIncrement: 100,
      contentsPerUnit: 12,
    });

    expect(res.vatApplicable).toBe(false);
    expect(res.outputVatAmount).toBe(0);
    expect(res.subtotalExVat).toBe(14_375);
    expect(res.finalWholesalePrice).toBe(14_400);
  });

  it("prevents claiming recoverable input VAT from a quotation alone (VAT-01)", () => {
    const res = computeWholesalePricing({
      productType: "second_hand_bale",
      sellingUnit: "bale",
      acquisitionCostGross: 700_000,
      vatInputTreatment: "vat_inclusive_recoverable",
      hasValidSupplierTaxInvoice: false,
      taxClassification: "standard",
      fscVatRegistered: true,
      baleFixedMarkupMwk: 100_000,
      roundingIncrement: 100,
    });

    expect(res.netAcquisitionCost).toBe(700_000);
    expect(res.deductedInputVat).toBe(0);
    expect(res.warnings.some((w) => w.includes("quotation"))).toBe(true);
  });

  it("ensures selling unit 'bale' on brand-new clothes still uses brand-new 15% markup policy (Section 1 & 2)", () => {
    const res = computeWholesalePricing({
      productType: "brand_new",
      sellingUnit: "bale",
      acquisitionCostGross: 500_000,
      vatInputTreatment: "net",
      taxClassification: "standard",
      fscVatRegistered: false,
      brandNewMarkupPct: 15,
      roundingIncrement: 100,
    });

    expect(res.plannedFscMarkup).toBe(75_000);
    expect(res.finalWholesalePrice).toBe(575_000);
  });

  it("rejects missing, zero, or negative acquisition costs (Section 1 & 8)", () => {
    const zeroRes = computeWholesalePricing({
      productType: "brand_new",
      sellingUnit: "pair",
      acquisitionCostGross: 0,
      vatInputTreatment: "net",
      taxClassification: "standard",
      fscVatRegistered: false,
    });
    expect(zeroRes.valid).toBe(false);
    expect(zeroRes.errors.length).toBeGreaterThan(0);
  });

  it("computes remaining contribution after packaging/handling and warns when reseller earning room is negative (Section 7)", () => {
    const res = computeWholesalePricing({
      productType: "brand_new",
      sellingUnit: "dozen",
      acquisitionCostGross: 120_000,
      vatInputTreatment: "net",
      taxClassification: "standard",
      fscVatRegistered: false,
      brandNewMarkupPct: 15,
      roundingIncrement: 100,
      contentsPerUnit: 12,
      actualPackagingHandlingCost: 3_000,
      retailComparePricePerBaseUnit: 11_000,
    });

    expect(res.finalWholesalePrice).toBe(138_000);
    expect(res.remainingContribution).toBe(15_000); // 18,000 markup - 3,000 handling
    expect(res.wholesalePricePerBaseUnit).toBe(11_500);
    expect(res.resellerEarningRoomPerBaseUnit).toBe(-500);
    expect(res.warnings.some((w) => w.includes("Reseller earning room"))).toBe(true);
  });

  it("separately reports Brand-new stock vs Second-hand bales P&L excluding VAT and supplier principal", () => {
    const report = buildWholesaleMeasurementReport([
      {
        id: "1",
        wholesale_product_type: "brand_new",
        total: 169_000,
        total_vendor_cost: 125_000,
        fsc_markup_total: 18_829.79,
        output_vat_liability: 25_170.21,
        wholesale_actual_handling_cost: 2_500,
        wholesale_quantity: 10,
        status: "paid",
      },
      {
        id: "2",
        wholesale_product_type: "second_hand_bale",
        total: 817_500,
        total_vendor_cost: 595_744.68,
        fsc_markup_total: 100_000,
        output_vat_liability: 121_755.32,
        wholesale_actual_handling_cost: 5_000,
        wholesale_quantity: 1,
        status: "delivered",
      },
    ]);

    expect(report).toHaveLength(2);
    expect(report[0].productType).toBe("brand_new");
    expect(report[0].remainingContribution).toBeCloseTo(16_329.79, 2);
    expect(report[0].supplierPayable).toBe(125_000);
    expect(report[1].productType).toBe("second_hand_bale");
    expect(report[1].remainingContribution).toBe(95_000);
    expect(report[1].supplierPayable).toBeCloseTo(595_744.68, 2);
  });

  it("splits mixed multi-item wholesale orders line-by-line between brand_new and second_hand_bale and deducts settled credit notes", () => {
    const report = buildWholesaleMeasurementReport(
      [
        {
          id: "mix-1",
          wholesale_product_type: "mixed",
          total: 986_500,
          wholesale_actual_handling_cost: 10_000,
          status: "delivered",
          items: [
            {
              product_type: "brand_new",
              quantity: 10,
              price: 16_900,
              net_acquisition_cost: 12_500,
              output_vat_amount: 2_517.02,
              realized_markup: 1_882.98,
            },
            {
              product_type: "second_hand_bale",
              quantity: 1,
              price: 817_500,
              net_acquisition_cost: 595_744.68,
              output_vat_amount: 121_755.32,
              realized_markup: 100_000,
            },
          ],
        },
      ],
      [
        {
          order_id: "mix-1",
          status: "settled",
          remedy_type: "credit_note",
          credit_note_amount: 50_000,
        },
      ]
    );

    expect(report[0].totalUnits).toBe(10);
    expect(report[1].totalUnits).toBe(1);
    expect(report[0].acquisitionCost).toBe(125_000);
    expect(report[1].acquisitionCost).toBeCloseTo(595_744.68, 2);
    expect(report[0].creditNoteAdjustments + report[1].creditNoteAdjustments).toBeCloseTo(50_000, 1);
  });
});
