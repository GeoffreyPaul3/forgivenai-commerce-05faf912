import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import {
  ChevronDown, Check, Plus, Trash2, Sparkles, Layers, Palette, Ruler, FolderTree,
} from "lucide-react";
import {
  CategoryRecord,
  FIT_TYPES,
  GENDER_OPTIONS,
  MAIN_CATEGORY_TAXONOMY,
  MATERIAL_OPTIONS,
  ProductVariantRow,
  SIZE_STANDARDS,
  STANDARD_COLORS,
  SizingGroup,
  getRecommendedSizeOptions,
  isSizeMandatory,
  resolveSizingGroup,
} from "@/lib/productTaxonomy";

export function useProductCategories() {
  return useQuery({
    queryKey: ["product-categories-hierarchy"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_categories")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (error) {
        console.warn("Could not fetch product_categories, using static taxonomy:", error.message);
        return [] as CategoryRecord[];
      }
      return (data || []) as CategoryRecord[];
    },
    staleTime: 5 * 60 * 1000,
  });
}

export interface ProductTaxonomyFormSlice {
  category: string;
  subcategory: string;
  brand: string;
  gender: string;
  size_standard: string;
  fit_type: string;
  material: string;
  sizes: string[];
  colors: string[];
  variants: ProductVariantRow[];
  sku?: string;
  vendor_sku?: string;
  inventory_mode?: string;
  stock_quantity?: string;
}

export function ProductCategoryFields({
  category,
  subcategory,
  brand,
  gender,
  material,
  onChange,
  canManageCategories = false,
}: {
  category: string;
  subcategory: string;
  brand: string;
  gender: string;
  material: string;
  onChange: (patch: Partial<ProductTaxonomyFormSlice>) => void;
  canManageCategories?: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: dbCategories = [] } = useProductCategories();
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newSubName, setNewSubName] = useState("");
  const [newCatGroup, setNewCatGroup] = useState<SizingGroup>("clothing");

  const mainCategories = useMemo(() => {
    const dbMains = dbCategories.filter((c) => !c.parent_id).map((c) => c.name);
    const merged = Array.from(new Set([...Object.keys(MAIN_CATEGORY_TAXONOMY), ...dbMains]));
    return merged;
  }, [dbCategories]);

  const subcategoriesForMain = useMemo(() => {
    if (!category) return [];
    const mainRow = dbCategories.find(
      (c) => !c.parent_id && c.name.toLowerCase() === category.toLowerCase()
    );
    const dbSubs = mainRow
      ? dbCategories.filter((c) => c.parent_id === mainRow.id).map((c) => c.name)
      : [];
    const staticSubs = MAIN_CATEGORY_TAXONOMY[category]?.subcategories || [];
    return Array.from(new Set([...staticSubs, ...dbSubs]));
  }, [category, dbCategories]);

  const addCategoryMutation = useMutation({
    mutationFn: async () => {
      const cleanMain = (newCatName.trim() || category).trim();
      if (!cleanMain) throw new Error("Enter a main category name.");

      let parentRow = dbCategories.find(
        (c) => !c.parent_id && c.name.toLowerCase() === cleanMain.toLowerCase()
      );
      if (!parentRow) {
        const slug = cleanMain.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const { data: insertedMain, error: mainErr } = await supabase
          .from("product_categories")
          .insert({
            name: cleanMain,
            slug,
            parent_id: null,
            sizing_group: newCatGroup,
            sort_order: mainCategories.length + 1,
          })
          .select("*")
          .single();
        if (mainErr) throw mainErr;
        parentRow = insertedMain as CategoryRecord;
      }

      if (newSubName.trim()) {
        const cleanSub = newSubName.trim();
        const subSlug = `${parentRow.slug}-${cleanSub.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
        const { error: subErr } = await supabase.from("product_categories").insert({
          name: cleanSub,
          slug: subSlug,
          parent_id: parentRow.id,
          sizing_group: parentRow.sizing_group,
          sort_order: 99,
        });
        if (subErr && !subErr.message.includes("duplicate")) throw subErr;
      }

      return { main: cleanMain, sub: newSubName.trim() };
    },
    onSuccess: ({ main, sub }) => {
      queryClient.invalidateQueries({ queryKey: ["product-categories-hierarchy"] });
      onChange({
        category: main,
        ...(sub ? { subcategory: sub } : {}),
      });
      setNewCatName("");
      setNewSubName("");
      setShowAddCat(false);
      toast({ title: "Category saved", description: sub ? `${main} → ${sub}` : main });
    },
    onError: (err: any) => {
      toast({ title: "Failed to save category", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
          <FolderTree className="w-3 h-3 text-primary" /> Classification & Attributes
        </span>
        {canManageCategories && (
          <button
            type="button"
            onClick={() => setShowAddCat((v) => !v)}
            className="text-[10px] font-bold text-primary hover:underline flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> {showAddCat ? "Close" : "Add Category / Subcategory"}
          </button>
        )}
      </div>

      {showAddCat && canManageCategories && (
        <div className="p-3 rounded-xl border border-primary/20 bg-primary/5 space-y-2.5 animate-in fade-in">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Input
              placeholder={`Main Category (blank = ${category || "new"})`}
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="h-9 text-xs bg-background"
            />
            <Input
              placeholder="New Subcategory (e.g. Jumpsuits)"
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              className="h-9 text-xs bg-background"
            />
          </div>
          <div className="flex items-center gap-2">
            <Select value={newCatGroup} onValueChange={(v) => setNewCatGroup(v as SizingGroup)}>
              <SelectTrigger className="h-9 text-xs bg-background flex-1">
                <SelectValue placeholder="Sizing System" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="clothing">Clothing Sizing System</SelectItem>
                <SelectItem value="shoes">Shoe Sizing System</SelectItem>
                <SelectItem value="accessories">Accessories (Optional Size)</SelectItem>
                <SelectItem value="bags">Bags (Optional Size)</SelectItem>
                <SelectItem value="beauty">Beauty / Perfume</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              className="h-9 px-4 text-xs font-bold"
              onClick={() => addCategoryMutation.mutate()}
              disabled={addCategoryMutation.isPending}
            >
              Save
            </Button>
          </div>
        </div>
      )}

      {/* Main Category -> Subcategory */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground/80 uppercase tracking-widest px-0.5">
            Main Category *
          </span>
          <Select
            value={category || ""}
            onValueChange={(val) => {
              const nextSubs = MAIN_CATEGORY_TAXONOMY[val]?.subcategories || [];
              const nextGroup = resolveSizingGroup(val, "", dbCategories);
              const nextStandard = nextGroup === "shoes" ? "EU" : nextGroup === "clothing" ? "UK" : "";
              onChange({
                category: val,
                subcategory: nextSubs.includes(subcategory) ? subcategory : "",
                size_standard: nextStandard,
              });
            }}
          >
            <SelectTrigger className="font-body h-11 rounded-xl bg-muted/20 border-border/50 text-left">
              <SelectValue placeholder="Select Main Category" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {mainCategories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground/80 uppercase tracking-widest px-0.5">
            Subcategory
          </span>
          <Select
            value={subcategory || ""}
            onValueChange={(val) => onChange({ subcategory: val })}
            disabled={!category || subcategoriesForMain.length === 0}
          >
            <SelectTrigger className="font-body h-11 rounded-xl bg-muted/20 border-border/50 text-left">
              <SelectValue placeholder={category ? "Select Subcategory" : "Pick Main Category first"} />
            </SelectTrigger>
            <SelectContent className="rounded-xl max-h-64">
              {subcategoriesForMain.map((sub) => (
                <SelectItem key={sub} value={sub}>
                  {sub}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Gender, Brand, Material */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground/80 uppercase tracking-widest px-0.5">
            Gender
          </span>
          <Select value={gender || ""} onValueChange={(v) => onChange({ gender: v })}>
            <SelectTrigger className="h-10 rounded-xl bg-muted/20 border-border/50 text-xs">
              <SelectValue placeholder="Select Gender" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {GENDER_OPTIONS.map((g) => (
                <SelectItem key={g} value={g}>
                  {g}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground/80 uppercase tracking-widest px-0.5">
            Brand
          </span>
          <Input
            placeholder="e.g. Zara, FSC"
            value={brand}
            onChange={(e) => onChange({ brand: e.target.value })}
            className="h-10 rounded-xl bg-muted/20 border-border/50 text-xs"
          />
        </div>

        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground/80 uppercase tracking-widest px-0.5">
            Material
          </span>
          <Select
            value={MATERIAL_OPTIONS.includes(material as any) ? material : material ? "Other" : ""}
            onValueChange={(v) => onChange({ material: v === "Other" ? "" : v })}
          >
            <SelectTrigger className="h-10 rounded-xl bg-muted/20 border-border/50 text-xs">
              <SelectValue placeholder="Select Material" />
            </SelectTrigger>
            <SelectContent className="rounded-xl max-h-60">
              {MATERIAL_OPTIONS.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}

export function ProductSpecificationsFields({
  form,
  onChange,
}: {
  form: ProductTaxonomyFormSlice;
  onChange: (patch: Partial<ProductTaxonomyFormSlice>) => void;
}) {
  const { data: dbCategories = [] } = useProductCategories();
  const sizingGroup = resolveSizingGroup(form.category, form.subcategory, dbCategories);
  const sizeMandatory = isSizeMandatory(sizingGroup);

  const recommendedSizeGroups = useMemo(
    () => getRecommendedSizeOptions(sizingGroup, form.size_standard || (sizingGroup === "shoes" ? "EU" : "UK"), form.subcategory),
    [sizingGroup, form.size_standard, form.subcategory]
  );

  const [sizeMenuOpen, setSizeMenuOpen] = useState(false);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [customSize, setCustomSize] = useState("");
  const [customColor, setCustomColor] = useState("");
  const [variantQtyInput, setVariantQtyInput] = useState("1");

  const toggleSize = (size: string) => {
    const exists = form.sizes.some((s) => s.toLowerCase() === size.toLowerCase());
    const nextSizes = exists
      ? form.sizes.filter((s) => s.toLowerCase() !== size.toLowerCase())
      : [...form.sizes, size];
    onChange({ sizes: nextSizes });
  };

  const toggleColor = (colorName: string) => {
    const exists = form.colors.some((c) => c.toLowerCase() === colorName.toLowerCase());
    const nextColors = exists
      ? form.colors.filter((c) => c.toLowerCase() !== colorName.toLowerCase())
      : [...form.colors, colorName];
    onChange({ colors: nextColors });
  };

  const addCustomSize = () => {
    const val = customSize.trim();
    if (!val) return;
    if (!form.sizes.some((s) => s.toLowerCase() === val.toLowerCase())) {
      onChange({ sizes: [...form.sizes, val] });
    }
    setCustomSize("");
  };

  const addCustomColor = () => {
    const val = customColor.trim();
    if (!val) return;
    if (!form.colors.some((c) => c.toLowerCase() === val.toLowerCase())) {
      onChange({ colors: [...form.colors, val] });
    }
    setCustomColor("");
  };

  const generateMatrixRows = () => {
    const sizes = form.sizes.length > 0 ? form.sizes : [""];
    const colors = form.colors.length > 0 ? form.colors : [""];
    if (sizes[0] === "" && colors[0] === "") return;

    const perVariantQty = Math.max(0, parseInt(variantQtyInput || "1", 10) || 1);
    const std = form.size_standard || (sizingGroup === "shoes" ? "EU" : sizeMandatory ? "UK" : "");
    const fit = form.fit_type || (sizeMandatory ? "Normal Cut" : "");
    const baseSku = (form.vendor_sku || form.sku || "FSC").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 10) || "VAR";

    const nextRows: ProductVariantRow[] = [...form.variants];
    for (const s of sizes) {
      for (const c of colors) {
        const already = nextRows.some(
          (r) =>
            r.size.toLowerCase() === s.toLowerCase() &&
            r.color.toLowerCase() === c.toLowerCase() &&
            r.size_standard === std &&
            r.fit_type === fit
        );
        if (!already) {
          const code = [s, c.slice(0, 3).toUpperCase()].filter(Boolean).join("-");
          nextRows.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            size: s,
            size_standard: std,
            fit_type: fit,
            color: c,
            quantity: perVariantQty,
            sku: code ? `${baseSku}-${code}`.toUpperCase() : undefined,
          });
        }
      }
    }

    const totalQty = nextRows.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
    onChange({
      variants: nextRows,
      ...(form.inventory_mode === "fixed" ? { stock_quantity: String(totalQty) } : {}),
    });
  };

  const updateVariantRow = (id: string, patch: Partial<ProductVariantRow>) => {
    const nextRows = form.variants.map((r) => (r.id === id ? { ...r, ...patch } : r));
    const totalQty = nextRows.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
    onChange({
      variants: nextRows,
      ...(form.inventory_mode === "fixed" ? { stock_quantity: String(totalQty) } : {}),
    });
  };

  const removeVariantRow = (id: string) => {
    const nextRows = form.variants.filter((r) => r.id !== id);
    const totalQty = nextRows.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
    onChange({
      variants: nextRows,
      ...(form.inventory_mode === "fixed" && nextRows.length > 0 ? { stock_quantity: String(totalQty) } : {}),
    });
  };

  return (
    <div className="space-y-4">
      {/* Conditional Sizing Standard & Fit Classification */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider px-0.5 flex items-center gap-1">
            <Ruler className="w-3 h-3" /> Size Standard {!sizeMandatory && "(Optional)"}
          </span>
          <Select
            value={form.size_standard || ""}
            onValueChange={(v) => onChange({ size_standard: v === "__none__" ? "" : v })}
          >
            <SelectTrigger className="h-10 rounded-xl bg-background border-border/50 text-xs">
              <SelectValue placeholder={sizeMandatory ? "Select Standard (UK/EU/China...)" : "Optional Standard"} />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {!sizeMandatory && <SelectItem value="__none__">Not Applicable / One Size</SelectItem>}
              {SIZE_STANDARDS.map((std) => (
                <SelectItem key={std} value={std}>
                  {std === "SA" ? "SA (South African)" : std}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
            Fit / Cut Type {!sizeMandatory && "(Optional)"}
          </span>
          <Select
            value={form.fit_type || ""}
            onValueChange={(v) => onChange({ fit_type: v === "__none__" ? "" : v })}
          >
            <SelectTrigger className="h-10 rounded-xl bg-background border-border/50 text-xs">
              <SelectValue placeholder={sizeMandatory ? "Select Fit Type" : "Optional Fit"} />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {!sizeMandatory && <SelectItem value="__none__">Not Applicable</SelectItem>}
              {FIT_TYPES.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  <span className="font-semibold">{f.label}</span>
                  <span className="text-[10px] text-muted-foreground ml-1.5">— {f.description}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Size Variants Multi-Select Dropdown */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">
            Size Variants {sizingGroup === "shoes" ? "(Shoe Sizes)" : sizingGroup === "clothing" ? "(Clothing Sizes)" : "(Optional)"}
          </label>
          <span className="text-[9px] font-semibold text-primary">
            {form.sizes.length} selected
          </span>
        </div>

        <Popover open={sizeMenuOpen} onOpenChange={setSizeMenuOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="w-full h-11 justify-between rounded-xl bg-background border-border/60 font-body text-xs"
            >
              <span className="truncate text-left">
                {form.sizes.length > 0
                  ? form.sizes.join(", ")
                  : sizingGroup === "shoes"
                    ? `Select ${form.size_standard || "EU"} shoe sizes...`
                    : sizingGroup === "clothing"
                      ? "Select clothing sizes (XS-XXXL / 6-20 / Free Size)..."
                      : "Optional size specification (not compulsory)..."}
              </span>
              <ChevronDown className="w-4 h-4 opacity-50 shrink-0 ml-2" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-3 rounded-2xl space-y-3" align="start">
            <div className="flex gap-1.5">
              <Input
                value={customSize}
                onChange={(e) => setCustomSize(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomSize();
                  }
                }}
                placeholder="Custom size (e.g. 42, 100ml)..."
                className="h-8 text-xs"
              />
              <Button type="button" size="sm" onClick={addCustomSize} className="h-8 px-2.5">
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2.5 pr-1 custom-scrollbar">
              {recommendedSizeGroups.map((group) => (
                <div key={group.label} className="space-y-1">
                  <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {group.sizes.map((s) => {
                      const active = form.sizes.some((x) => x.toLowerCase() === s.toLowerCase());
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => toggleSize(s)}
                          className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
                            active
                              ? "bg-primary text-white border-primary"
                              : "bg-muted/20 hover:bg-muted/40 border-border/50 text-foreground"
                          }`}
                        >
                          <span className="truncate">{s}</span>
                          {active && <Check className="w-3 h-3 shrink-0 ml-1" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        {form.sizes.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {form.sizes.map((s, i) => (
              <Badge
                key={`${s}-${i}`}
                variant="secondary"
                className="gap-1.5 text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-background border border-border/50"
              >
                {s}
                <Trash2
                  className="w-3 h-3 cursor-pointer text-destructive/70 hover:text-destructive"
                  onClick={() => toggleSize(s)}
                />
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* Colour Variants Multi-Select Dropdown */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            <Palette className="w-3 h-3" /> Colour Variants
          </label>
          <span className="text-[9px] font-semibold text-primary">
            {form.colors.length} selected
          </span>
        </div>

        <Popover open={colorMenuOpen} onOpenChange={setColorMenuOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="w-full h-11 justify-between rounded-xl bg-background border-border/60 font-body text-xs"
            >
              <span className="truncate text-left">
                {form.colors.length > 0 ? form.colors.join(", ") : "Select product colours..."}
              </span>
              <ChevronDown className="w-4 h-4 opacity-50 shrink-0 ml-2" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-3 rounded-2xl space-y-3" align="start">
            <div className="flex gap-1.5">
              <Input
                value={customColor}
                onChange={(e) => setCustomColor(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomColor();
                  }
                }}
                placeholder="Custom colour (e.g. Champagne)..."
                className="h-8 text-xs"
              />
              <Button type="button" size="sm" onClick={addCustomColor} className="h-8 px-2.5">
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>

            <div className="max-h-60 overflow-y-auto grid grid-cols-2 gap-1.5 pr-1 custom-scrollbar">
              {STANDARD_COLORS.map((color) => {
                const active = form.colors.some((c) => c.toLowerCase() === color.name.toLowerCase());
                return (
                  <button
                    key={color.name}
                    type="button"
                    onClick={() => toggleColor(color.name)}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
                      active
                        ? "bg-primary text-white border-primary"
                        : "bg-muted/20 hover:bg-muted/40 border-border/50 text-foreground"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                        style={{ backgroundColor: color.hex }}
                      />
                      <span className="truncate">{color.name}</span>
                    </span>
                    {active && <Check className="w-3 h-3 shrink-0 ml-1" />}
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>

        {form.colors.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {form.colors.map((c, i) => {
              const swatch = STANDARD_COLORS.find((sc) => sc.name.toLowerCase() === c.toLowerCase());
              return (
                <Badge
                  key={`${c}-${i}`}
                  variant="secondary"
                  className="gap-1.5 text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-background border border-border/50"
                >
                  {swatch && (
                    <span
                      className="w-2 h-2 rounded-full border border-black/15"
                      style={{ backgroundColor: swatch.hex }}
                    />
                  )}
                  {c}
                  <Trash2
                    className="w-3 h-3 cursor-pointer text-destructive/70 hover:text-destructive"
                    onClick={() => toggleColor(c)}
                  />
                </Badge>
              );
            })}
          </div>
        )}
      </div>

      {/* Per-Variant Stock & SKU Matrix (Size × Colour × Standard × Fit × Qty) */}
      {(form.sizes.length > 0 || form.colors.length > 0 || form.variants.length > 0) && (
        <div className="p-3.5 rounded-2xl border border-border/60 bg-background/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-primary" /> Variation Stock &amp; SKU Matrix
            </span>
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                min={0}
                value={variantQtyInput}
                onChange={(e) => setVariantQtyInput(e.target.value)}
                className="h-7 w-14 text-[10px] font-mono text-center"
                title="Default qty per variant"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 px-2.5 text-[10px] font-bold gap-1"
                onClick={generateMatrixRows}
                disabled={form.sizes.length === 0 && form.colors.length === 0}
              >
                <Sparkles className="w-3 h-3" /> Generate Matrix
              </Button>
            </div>
          </div>

          {form.variants.length === 0 ? (
            <p className="text-[10px] text-muted-foreground leading-relaxed">
              Click <strong>Generate Matrix</strong> to track individual stock quantities and SKUs per Size / Standard / Fit / Colour combination.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
              {form.variants.map((v) => (
                <div
                  key={v.id}
                  className="grid grid-cols-12 gap-1.5 items-center bg-muted/20 rounded-xl p-1.5 border border-border/40 text-[10px]"
                >
                  <div className="col-span-4 font-semibold truncate px-1">
                    {[v.size || "—", v.color || "—"].join(" · ")}
                    <span className="block text-[8px] text-muted-foreground truncate">
                      {[v.size_standard, v.fit_type].filter(Boolean).join(" · ") || "Standard"}
                    </span>
                  </div>
                  <div className="col-span-4">
                    <Input
                      value={v.sku || ""}
                      onChange={(e) => updateVariantRow(v.id, { sku: e.target.value })}
                      placeholder="Variant SKU"
                      className="h-7 text-[10px] font-mono px-1.5 bg-background"
                    />
                  </div>
                  <div className="col-span-3">
                    <Input
                      type="number"
                      min={0}
                      value={v.quantity}
                      onChange={(e) => updateVariantRow(v.id, { quantity: Math.max(0, parseInt(e.target.value || "0", 10) || 0) })}
                      placeholder="Qty"
                      className="h-7 text-[10px] font-mono text-center px-1 bg-background"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeVariantRow(v.id)}
                      className="text-destructive/70 hover:text-destructive p-1"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
