import { describe, it, expect } from "vitest";
import {
  MAIN_CATEGORY_TAXONOMY,
  SIZE_STANDARDS,
  FIT_TYPES,
  SHOE_SIZES_BY_STANDARD,
  CLOTHING_SIZE_GROUPS,
  resolveSizingGroup,
  getRecommendedSizeOptions,
  isSizeMandatory,
  normalizeLegacyCategoryPair,
  normalizeStringTagArray,
  deriveFromVariants,
} from "@/lib/productTaxonomy";

describe("Enterprise Product Categorisation & Attributes Structure", () => {
  it("defines all five main categories and required subcategories", () => {
    expect(Object.keys(MAIN_CATEGORY_TAXONOMY)).toEqual([
      "Clothing",
      "Shoes",
      "Accessories",
      "Bags",
      "Beauty",
    ]);
    expect(MAIN_CATEGORY_TAXONOMY.Clothing.subcategories).toContain("Dresses");
    expect(MAIN_CATEGORY_TAXONOMY.Clothing.subcategories).toContain("Pants/Trousers");
    expect(MAIN_CATEGORY_TAXONOMY.Shoes.subcategories).toEqual(
      expect.arrayContaining(["Sneakers", "Heels", "Sandals", "Flats", "Boots"])
    );
    expect(MAIN_CATEGORY_TAXONOMY.Accessories.subcategories).toContain("Watches");
    expect(MAIN_CATEGORY_TAXONOMY.Bags.subcategories).toContain("Tote Bags");
    expect(MAIN_CATEGORY_TAXONOMY.Beauty.subcategories).toContain("Perfumes");
  });

  it("supports all international sizing standards and fit classifications", () => {
    expect(SIZE_STANDARDS).toEqual([
      "UK",
      "US",
      "SA",
      "China",
      "EU",
      "International",
      "Other/Unknown",
    ]);
    expect(FIT_TYPES.map((f) => f.value)).toEqual([
      "Normal Cut",
      "Small Cut",
      "Big Cut",
      "Oversized",
      "Slim Fit",
      "Regular Fit",
    ]);
  });

  it("renders conditional sizing based on category and shoe standard", () => {
    expect(resolveSizingGroup("Clothing", "Dresses")).toBe("clothing");
    expect(resolveSizingGroup("Shoes", "Boots")).toBe("shoes");
    expect(resolveSizingGroup("Accessories", "Earrings")).toBe("accessories");
    expect(resolveSizingGroup("Bags", "Handbags")).toBe("bags");
    expect(resolveSizingGroup("Beauty", "Perfumes")).toBe("beauty");

    expect(isSizeMandatory("clothing")).toBe(true);
    expect(isSizeMandatory("shoes")).toBe(true);
    expect(isSizeMandatory("accessories")).toBe(false);
    expect(isSizeMandatory("bags")).toBe(false);
    expect(isSizeMandatory("beauty")).toBe(false);

    const clothingOpts = getRecommendedSizeOptions("clothing", "UK", "Dresses");
    expect(clothingOpts).toEqual(CLOTHING_SIZE_GROUPS);

    const ukShoeOpts = getRecommendedSizeOptions("shoes", "UK", "Sneakers");
    expect(ukShoeOpts[0].sizes).toEqual(SHOE_SIZES_BY_STANDARD.UK);

    const euShoeOpts = getRecommendedSizeOptions("shoes", "EU", "Boots");
    expect(euShoeOpts[0].sizes).toEqual(SHOE_SIZES_BY_STANDARD.EU);
  });

  it("normalizes legacy category names and comma-joined tag arrays", () => {
    expect(normalizeLegacyCategoryPair("shoe", "")).toEqual({ category: "Shoes", subcategory: "" });
    expect(normalizeLegacyCategoryPair("Ballerina Flats", "")).toEqual({ category: "Shoes", subcategory: "Flats" });
    expect(normalizeLegacyCategoryPair("Dress", "")).toEqual({ category: "Clothing", subcategory: "Dresses" });
    expect(normalizeLegacyCategoryPair("Trouser", "")).toEqual({ category: "Clothing", subcategory: "Pants/Trousers" });
    expect(normalizeLegacyCategoryPair("Watch", "")).toEqual({ category: "Accessories", subcategory: "Watches" });

    expect(normalizeStringTagArray(["39,40, 41, 37, 36"])).toEqual(["39", "40", "41", "37", "36"]);
    expect(normalizeStringTagArray(["Red, Blue", "red"])).toEqual(["Red", "Blue"]);
  });

  it("derives deduplicated sizes, colors, and total stock from variants matrix", () => {
    const summary = deriveFromVariants([
      { id: "1", size: "S", size_standard: "UK", fit_type: "Normal Cut", color: "Pink", quantity: 2 },
      { id: "2", size: "M", size_standard: "UK", fit_type: "Normal Cut", color: "Pink", quantity: 3 },
      { id: "3", size: "L", size_standard: "China", fit_type: "Small Cut", color: "Blue", quantity: 5 },
    ]);
    expect(summary.sizes).toEqual(["S", "M", "L"]);
    expect(summary.colors).toEqual(["Pink", "Blue"]);
    expect(summary.totalQuantity).toBe(10);
  });
});
