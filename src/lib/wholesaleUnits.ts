export interface WholesaleUnitDefinition {
  code: string;
  label: string;
  isFractional: boolean;
  defaultConversionQty: number | null;
  conversionBaseLabel: string | null;
  applicableCategories: string[];
  isCustom?: boolean;
  isActive?: boolean;
}

/**
 * Authoritative Selling Units for FSC Wholesale Product Entry (Brief v4.1 Section 1).
 * Note: Selling unit NEVER determines markup policy; Product Type (brand_new vs second_hand_bale) does.
 */
export const STANDARD_WHOLESALE_UNITS: WholesaleUnitDefinition[] = [
  { code: "unit/piece", label: "Unit / Piece", isFractional: false, defaultConversionQty: 1, conversionBaseLabel: "piece", applicableCategories: ["all"] },
  { code: "pair", label: "Pair", isFractional: false, defaultConversionQty: 1, conversionBaseLabel: "pair", applicableCategories: ["Shoes", "Clothing", "Accessories"] },
  { code: "set", label: "Set", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "pieces", applicableCategories: ["Clothing", "Accessories", "Beauty", "Bags"] },
  { code: "dozen", label: "Dozen (12)", isFractional: false, defaultConversionQty: 12, conversionBaseLabel: "base units", applicableCategories: ["all"] },
  { code: "half-dozen", label: "Half-Dozen (6)", isFractional: false, defaultConversionQty: 6, conversionBaseLabel: "base units", applicableCategories: ["all"] },
  { code: "pack", label: "Pack", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "items", applicableCategories: ["all"] },
  { code: "packet", label: "Packet", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "items", applicableCategories: ["all"] },
  { code: "bundle", label: "Bundle", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "items", applicableCategories: ["Clothing", "Accessories", "Bags", "Beauty", "Shoes"] },
  { code: "carton", label: "Carton", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "units", applicableCategories: ["all"] },
  { code: "box", label: "Box", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "units", applicableCategories: ["all"] },
  { code: "case", label: "Case", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "units", applicableCategories: ["all"] },
  { code: "bag", label: "Bag", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "items", applicableCategories: ["all"] },
  { code: "sack", label: "Sack", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "items", applicableCategories: ["Clothing", "Shoes", "Bags", "Second-hand"] },
  { code: "bale", label: "Bale", isFractional: false, defaultConversionQty: null, conversionBaseLabel: "sealed bale", applicableCategories: ["Clothing", "Shoes", "Bags", "Accessories", "Second-hand"] },
  { code: "roll", label: "Roll", isFractional: true, defaultConversionQty: null, conversionBaseLabel: "metres", applicableCategories: ["Clothing", "Accessories", "Fabrics & Materials"] },
  { code: "sheet", label: "Sheet", isFractional: true, defaultConversionQty: null, conversionBaseLabel: "sheets", applicableCategories: ["Accessories", "Packaging & Stationery"] },
  { code: "metre", label: "Metre (m)", isFractional: true, defaultConversionQty: 1, conversionBaseLabel: "metre", applicableCategories: ["Clothing", "Fabrics & Materials", "Accessories"] },
  { code: "kilogram", label: "Kilogram (kg)", isFractional: true, defaultConversionQty: 1, conversionBaseLabel: "kg", applicableCategories: ["Clothing", "Shoes", "Beauty", "Second-hand"] },
  { code: "litre", label: "Litre (L)", isFractional: true, defaultConversionQty: 1, conversionBaseLabel: "litre", applicableCategories: ["Beauty", "Liquids & Care"] },
];

export const MEASURED_FRACTIONAL_UNIT_CODES = new Set(["roll", "sheet", "metre", "kilogram", "litre"]);

export function findWholesaleUnit(
  unitCode: string | null | undefined,
  customUnits: WholesaleUnitDefinition[] = []
): WholesaleUnitDefinition | undefined {
  if (!unitCode) return undefined;
  const normalized = unitCode.trim().toLowerCase();
  return [...STANDARD_WHOLESALE_UNITS, ...customUnits].find(
    (u) => u.code.toLowerCase() === normalized || u.label.toLowerCase() === normalized
  );
}

export function isMeasuredUnit(
  unitCode: string | null | undefined,
  customUnits: WholesaleUnitDefinition[] = []
): boolean {
  const def = findWholesaleUnit(unitCode, customUnits);
  if (def) return def.isFractional;
  return unitCode ? MEASURED_FRACTIONAL_UNIT_CODES.has(unitCode.trim().toLowerCase()) : false;
}

/**
 * Filter selling units relevant to a product category (Brief v4.1 Section 1: "Show only relevant options for the product"),
 * while allowing authorised staff to see/add custom trading units.
 */
export function filterRelevantWholesaleUnits(
  allUnits: WholesaleUnitDefinition[],
  category?: string | null,
  showAll = false
): WholesaleUnitDefinition[] {
  const active = allUnits.filter((u) => u.isActive !== false);
  if (showAll || !category || !category.trim()) return active;
  const target = category.trim().toLowerCase();
  return active.filter((u) => {
    if (!u.applicableCategories || u.applicableCategories.length === 0) return true;
    return u.applicableCategories.some((c) => {
      const low = c.toLowerCase();
      return low === "all" || low === target || target.includes(low) || low.includes(target);
    });
  });
}

export interface WholesaleQuantityValidation {
  valid: boolean;
  error?: string;
}

/**
 * Brief v4.1 Section 1:
 * "Counts use whole quantities; measured units allow appropriate decimal increments."
 * Also checks Minimum Order Quantity (MOQ) and quantity increment rules.
 */
export function validateWholesaleQuantity(
  quantity: number,
  minOrderQty: number,
  qtyIncrement: number,
  isFractional: boolean
): WholesaleQuantityValidation {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { valid: false, error: "Quantity must be greater than zero." };
  }
  if (!Number.isFinite(minOrderQty) || minOrderQty <= 0) {
    return { valid: false, error: "Minimum order quantity must be positive." };
  }
  if (!Number.isFinite(qtyIncrement) || qtyIncrement <= 0) {
    return { valid: false, error: "Quantity increment must be positive." };
  }

  if (!isFractional) {
    if (Math.abs(quantity - Math.round(quantity)) > 1e-6) {
      return { valid: false, error: "Count-based selling units require whole-number quantities." };
    }
    if (Math.abs(minOrderQty - Math.round(minOrderQty)) > 1e-6) {
      return { valid: false, error: "Minimum order quantity must be a whole number for count units." };
    }
  }

  if (quantity + 1e-6 < minOrderQty) {
    return { valid: false, error: `Quantity (${quantity}) is below minimum order quantity (${minOrderQty}).` };
  }

  const diffFromMoq = quantity - minOrderQty;
  const steps = diffFromMoq / qtyIncrement;
  if (Math.abs(steps - Math.round(steps)) > 1e-4) {
    return {
      valid: false,
      error: `Quantity must match increments of ${qtyIncrement} starting from MOQ ${minOrderQty}.`,
    };
  }

  return { valid: true };
}
