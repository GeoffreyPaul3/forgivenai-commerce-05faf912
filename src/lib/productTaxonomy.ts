export type SizingGroup = "clothing" | "shoes" | "accessories" | "bags" | "beauty";

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  sizing_group: SizingGroup;
  sort_order: number;
  is_active: boolean;
}

export interface ProductVariantRow {
  id: string;
  size: string;
  size_standard: string;
  fit_type: string;
  color: string;
  quantity: number;
  sku?: string;
  barcode?: string;
}

export const MAIN_CATEGORY_TAXONOMY: Record<
  string,
  { sizingGroup: SizingGroup; subcategories: string[] }
> = {
  Clothing: {
    sizingGroup: "clothing",
    subcategories: [
      "Dresses",
      "Pants/Trousers",
      "Jeans",
      "Shirts",
      "T-shirts",
      "Blouses",
      "Skirts",
      "Shorts",
      "Suits",
      "Two-Piece Sets",
      "Jackets",
      "Sweaters",
      "Jumpsuits",
      "Tops",
      "Leggings",
    ],
  },
  Shoes: {
    sizingGroup: "shoes",
    subcategories: [
      "Sneakers",
      "Heels",
      "Sandals",
      "Flats",
      "Boots",
      "Loafers",
      "Slippers",
      "Formal Shoes",
      "Sports Shoes",
    ],
  },
  Accessories: {
    sizingGroup: "accessories",
    subcategories: [
      "Earrings",
      "Necklaces",
      "Rings",
      "Bracelets",
      "Watches",
      "Hats",
      "Caps",
      "Sunglasses",
      "Belts",
      "Handbags",
      "Wallets",
    ],
  },
  Bags: {
    sizingGroup: "bags",
    subcategories: [
      "Handbags",
      "Backpacks",
      "Travel Bags",
      "Shoulder Bags",
      "Clutches",
      "Tote Bags",
    ],
  },
  Beauty: {
    sizingGroup: "beauty",
    subcategories: ["Perfumes", "Cosmetics", "Skincare", "Makeup"],
  },
};

export const SIZE_STANDARDS = [
  "UK",
  "US",
  "SA",
  "China",
  "EU",
  "International",
  "Other/Unknown",
] as const;

export const FIT_TYPES: ReadonlyArray<{
  value: string;
  label: string;
  description: string;
}> = [
  { value: "Normal Cut", label: "Normal Cut", description: "Fits according to standard sizing" },
  { value: "Small Cut", label: "Small Cut", description: "Runs smaller than standard sizing" },
  { value: "Big Cut", label: "Big Cut", description: "Runs larger than standard sizing" },
  { value: "Oversized", label: "Oversized", description: "Designed to have a loose fit" },
  { value: "Slim Fit", label: "Slim Fit", description: "Designed to fit closely to the body" },
  { value: "Regular Fit", label: "Regular Fit", description: "Standard fit" },
];

export const GENDER_OPTIONS = ["Women", "Men", "Unisex", "Kids"] as const;

export const MATERIAL_OPTIONS = [
  "Cotton",
  "Polyester",
  "Cotton Blend",
  "Denim",
  "Linen",
  "Satin",
  "Silk",
  "Chiffon",
  "Crepe",
  "Knit / Wool",
  "Leather",
  "Patent Leather",
  "Suede",
  "Faux Leather (PU)",
  "Canvas",
  "Stainless Steel",
  "Gold-Plated",
  "Silver / Sterling",
  "Glass / Perfume Oil",
  "Other",
] as const;

export const CLOTHING_SIZE_GROUPS: ReadonlyArray<{ label: string; sizes: string[] }> = [
  { label: "Letter Sizes", sizes: ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] },
  { label: "Numeric Sizes", sizes: ["6", "8", "10", "12", "14", "16", "18", "20"] },
  { label: "Other Sizes", sizes: ["Free Size", "One Size"] },
];

export const SHOE_SIZES_BY_STANDARD: Record<string, string[]> = {
  UK: ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
  EU: ["35", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"],
  US: ["5", "6", "7", "8", "9", "10", "11", "12", "13"],
  China: ["35", "36", "37", "38", "39", "40", "41", "42", "43", "44"],
  SA: ["3", "4", "5", "6", "7", "8", "9", "10", "11"],
  International: ["36", "37", "38", "39", "40", "41", "42", "43", "44"],
  "Other/Unknown": ["36", "37", "38", "39", "40", "41", "42", "One Size"],
};

export function getOptionalAccessorySizes(subcategory: string = ""): string[] {
  const s = subcategory.toLowerCase();
  if (s.includes("ring")) return ["5", "6", "7", "8", "9", "10", "11", "Adjustable"];
  if (s.includes("necklace")) return ['16"', '18"', '20"', '22"', '24"', "One Size"];
  if (s.includes("belt")) return ["S (85cm)", "M (95cm)", "L (105cm)", "XL (115cm)", "Free Size"];
  if (s.includes("hat") || s.includes("cap")) return ["S", "M", "L", "XL", "One Size", "Adjustable"];
  if (s.includes("perfume") || s.includes("beauty") || s.includes("cosmetic") || s.includes("skincare")) {
    return ["15ml", "30ml", "50ml", "100ml", "150ml", "200ml", "Standard"];
  }
  if (s.includes("bag") || s.includes("clutch") || s.includes("tote") || s.includes("backpack")) {
    return ["Mini", "Small", "Medium", "Large", "Standard"];
  }
  return ["One Size", "Free Size", "Small", "Medium", "Large"];
}

export const STANDARD_COLORS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: "Black", hex: "#000000" },
  { name: "White", hex: "#ffffff" },
  { name: "Grey", hex: "#808080" },
  { name: "Charcoal", hex: "#36454f" },
  { name: "Navy", hex: "#000080" },
  { name: "Blue", hex: "#3b82f6" },
  { name: "Light Blue", hex: "#93c5fd" },
  { name: "Royal Blue", hex: "#4169e1" },
  { name: "Green", hex: "#22c55e" },
  { name: "Forest Green", hex: "#228b22" },
  { name: "Olive", hex: "#808000" },
  { name: "Red", hex: "#ef4444" },
  { name: "Burgundy", hex: "#800020" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Dusty Pink", hex: "#dcae96" },
  { name: "Purple", hex: "#8b5cf6" },
  { name: "Orange", hex: "#f97316" },
  { name: "Yellow", hex: "#eab308" },
  { name: "Brown", hex: "#78350f" },
  { name: "Camel", hex: "#c19a6b" },
  { name: "Tan", hex: "#d2b48c" },
  { name: "Beige", hex: "#f5f5dc" },
  { name: "Cream", hex: "#fffdd0" },
  { name: "Gold", hex: "#ffd700" },
  { name: "Silver", hex: "#c0c0c0" },
  { name: "Rose Gold", hex: "#b76e79" },
];

export function resolveSizingGroup(
  mainCategory: string = "",
  subcategory: string = "",
  dbCategories?: CategoryRecord[]
): SizingGroup {
  const mainNorm = mainCategory.trim().toLowerCase();
  const subNorm = subcategory.trim().toLowerCase();

  if (dbCategories && dbCategories.length > 0) {
    const matchedMain = dbCategories.find(
      (c) => !c.parent_id && c.name.toLowerCase() === mainNorm
    );
    if (matchedMain) {
      if (matchedMain.sizing_group === "accessories" && subNorm.includes("shoe")) return "shoes";
      return matchedMain.sizing_group;
    }
  }

  if (
    subNorm.includes("handbag") ||
    subNorm.includes("backpack") ||
    subNorm.includes("clutch") ||
    subNorm.includes("tote") ||
    subNorm.includes("wallet")
  ) {
    return "bags";
  }

  if (mainNorm === "shoes" || mainNorm.includes("shoe") || mainNorm.includes("foot") || mainNorm.includes("flat")) {
    return "shoes";
  }
  if (mainNorm === "bags" || mainNorm.includes("bag")) return "bags";
  if (mainNorm === "beauty" || mainNorm.includes("perfume") || mainNorm.includes("cosmetic")) return "beauty";
  if (
    mainNorm === "accessories" ||
    mainNorm.includes("accessor") ||
    mainNorm.includes("jewel") ||
    mainNorm.includes("watch") ||
    mainNorm.includes("hat") ||
    mainNorm.includes("sunglass")
  ) {
    return "accessories";
  }
  return "clothing";
}

export function getRecommendedSizeOptions(
  sizingGroup: SizingGroup,
  sizeStandard: string = "UK",
  subcategory: string = ""
): Array<{ label: string; sizes: string[] }> {
  if (sizingGroup === "shoes") {
    const stdKey = Object.keys(SHOE_SIZES_BY_STANDARD).find(
      (k) => k.toLowerCase() === (sizeStandard || "EU").toLowerCase()
    );
    const list = SHOE_SIZES_BY_STANDARD[stdKey || "EU"] || SHOE_SIZES_BY_STANDARD.EU;
    return [{ label: `${stdKey || sizeStandard || "EU"} Shoe Sizes`, sizes: list }];
  }
  if (sizingGroup === "accessories" || sizingGroup === "bags" || sizingGroup === "beauty") {
    return [{ label: "Optional Specifications (Not Compulsory)", sizes: getOptionalAccessorySizes(subcategory) }];
  }
  return [...CLOTHING_SIZE_GROUPS];
}

export function isSizeMandatory(sizingGroup: SizingGroup): boolean {
  return sizingGroup === "clothing" || sizingGroup === "shoes";
}

/** Normalizes legacy category strings (e.g. "shoe", "Dress", "Watch") into Main Category + Subcategory */
export function normalizeLegacyCategoryPair(
  rawCategory: string | null | undefined,
  rawSubcategory: string | null | undefined
): { category: string; subcategory: string } {
  const cat = (rawCategory || "").trim();
  const sub = (rawSubcategory || "").trim();
  if (!cat) return { category: "", subcategory: sub };

  const lower = cat.toLowerCase();
  if (MAIN_CATEGORY_TAXONOMY[cat]) {
    return { category: cat, subcategory: sub };
  }

  if (lower === "dress" || lower === "dresses") return { category: "Clothing", subcategory: sub || "Dresses" };
  if (lower === "trouser" || lower === "trousers" || lower === "pants") return { category: "Clothing", subcategory: sub || "Pants/Trousers" };
  if (lower === "suit" || lower === "suits") return { category: "Clothing", subcategory: sub || "Suits" };
  if (lower === "clothing" || lower === "apparel") return { category: "Clothing", subcategory: sub };
  if (lower === "ballerina flats" || lower === "flats") return { category: "Shoes", subcategory: sub || "Flats" };
  if (lower === "shoe" || lower === "shoes") return { category: "Shoes", subcategory: sub };
  if (lower === "watch" || lower === "watches") return { category: "Accessories", subcategory: sub || "Watches" };
  if (lower === "hat" || lower === "hats") return { category: "Accessories", subcategory: sub || "Hats" };
  if (lower === "sunglass" || lower === "sunglasses") return { category: "Accessories", subcategory: sub || "Sunglasses" };
  if (lower === "jewelry" || lower === "jewellery") return { category: "Accessories", subcategory: sub || "Earrings" };
  if (lower === "bags" || lower === "bag" || lower === "handbag") return { category: "Bags", subcategory: sub || "Handbags" };
  if (lower === "perfume" || lower === "perfumes" || lower === "beauty") return { category: "Beauty", subcategory: sub || "Perfumes" };

  return { category: cat, subcategory: sub };
}

/** Splits accidentally comma-concatenated arrays like ["39,40, 41"] cleanly */
export function normalizeStringTagArray(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== "string") continue;
    for (const part of item.split(",")) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(cleaned);
      }
    }
  }
  return out;
}

export function deriveFromVariants(variants: ProductVariantRow[]): {
  sizes: string[];
  colors: string[];
  totalQuantity: number;
} {
  const sizes: string[] = [];
  const colors: string[] = [];
  const seenSizes = new Set<string>();
  const seenColors = new Set<string>();
  let totalQuantity = 0;

  for (const v of variants) {
    if (v.size?.trim()) {
      const s = v.size.trim();
      if (!seenSizes.has(s.toLowerCase())) {
        seenSizes.add(s.toLowerCase());
        sizes.push(s);
      }
    }
    if (v.color?.trim()) {
      const c = v.color.trim();
      if (!seenColors.has(c.toLowerCase())) {
        seenColors.add(c.toLowerCase());
        colors.push(c);
      }
    }
    totalQuantity += Math.max(0, Number(v.quantity) || 0);
  }

  return { sizes, colors, totalQuantity };
}
