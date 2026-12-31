import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { MAIN_CATEGORY_TAXONOMY } from "@/lib/productTaxonomy";
import {
  STANDARD_WHOLESALE_UNITS,
  WholesaleUnitDefinition,
  filterRelevantWholesaleUnits,
  findWholesaleUnit,
  isMeasuredUnit,
  validateWholesaleQuantity,
} from "@/lib/wholesaleUnits";
import {
  computeWholesalePricing,
  DEFAULT_WHOLESALE_POLICY,
  VatInputTreatment,
  WholesaleProductType,
  WholesaleTaxClassification,
} from "@/services/wholesale/wholesalePricingEngine";
import { AlertTriangle, CheckCircle2, Plus, Calculator, ShieldCheck, Loader2, Upload, X, ImageIcon } from "lucide-react";

interface WholesaleProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct?: any | null;
}

export function WholesaleProductFormDialog({
  open,
  onOpenChange,
  editingProduct,
}: WholesaleProductFormDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: policy } = useQuery({
    queryKey: ["wholesale-active-policy"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("pricing_policies")
        .select("*")
        .eq("is_active", true)
        .maybeSingle();
      return data as any;
    },
  });

  const { data: dbUnits = [] } = useQuery({
    queryKey: ["wholesale-units-list"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("wholesale_units")
        .select("*")
        .eq("is_active", true)
        .order("is_custom", { ascending: true })
        .order("label", { ascending: true });
      return (data || []).map((u: any) => ({
        code: u.code,
        label: u.label,
        isFractional: Boolean(u.is_fractional),
        defaultConversionQty: u.default_conversion_qty ? Number(u.default_conversion_qty) : null,
        conversionBaseLabel: u.conversion_base_label,
        applicableCategories: Array.isArray(u.applicable_categories) ? u.applicable_categories : ["all"],
        isCustom: Boolean(u.is_custom),
        isActive: Boolean(u.is_active),
      })) as WholesaleUnitDefinition[];
    },
  });

  const { data: sharedProducts = [] } = useQuery({
    queryKey: ["shared-retail-products-for-wholesale"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("products")
        .select("id, name, category, price, stock_quantity, vendor_sku, images, description")
        .order("name", { ascending: true });
      return (data || []) as any[];
    },
  });

  const mergedUnits = useMemo(() => {
    const map = new Map<string, WholesaleUnitDefinition>();
    for (const u of STANDARD_WHOLESALE_UNITS) map.set(u.code, u);
    for (const u of dbUnits) map.set(u.code, u);
    return Array.from(map.values());
  }, [dbUnits]);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sku, setSku] = useState("");
  const [productId, setProductId] = useState<string>("none");
  const [category, setCategory] = useState("Clothing");
  const [subcategory, setSubcategory] = useState("");
  const [productType, setProductType] = useState<WholesaleProductType>("brand_new");
  const [supplierSource, setSupplierSource] = useState("");
  const [sellingUnit, setSellingUnit] = useState<string>("dozen");
  const [showAllUnits, setShowAllUnits] = useState(false);
  const [costUnitLabel, setCostUnitLabel] = useState("dozen");
  const [contentsPerUnit, setContentsPerUnit] = useState<string>("12");
  const [contentsDescription, setContentsDescription] = useState("");
  const [landedCostGross, setLandedCostGross] = useState<string>("");
  const [vatInputTreatment, setVatInputTreatment] = useState<VatInputTreatment>("net");
  const [hasValidTaxInvoice, setHasValidTaxInvoice] = useState(false);
  const [taxClassification, setTaxClassification] = useState<WholesaleTaxClassification>("standard");
  const [markupPct, setMarkupPct] = useState<string>("15");
  const [fixedMarkupMwk, setFixedMarkupMwk] = useState<string>("100000");
  const [minOrderQty, setMinOrderQty] = useState<string>("1");
  const [qtyIncrement, setQtyIncrement] = useState<string>("1");
  const [stockQuantity, setStockQuantity] = useState<string>("10");
  const [quoteExpiryHours, setQuoteExpiryHours] = useState<string>("48");
  const [retailComparePrice, setRetailComparePrice] = useState<string>("");
  const [actualHandlingCost, setActualHandlingCost] = useState<string>("0");
  const [exceptionNote, setExceptionNote] = useState("");
  const [status, setStatus] = useState<"active" | "draft" | "archived">("active");

  // Inline custom unit creation
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [newUnitCode, setNewUnitCode] = useState("");
  const [newUnitLabel, setNewUnitLabel] = useState("");
  const [newUnitFractional, setNewUnitFractional] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setName(editingProduct.name || "");
      setDescription(editingProduct.description || "");
      setImages(Array.isArray(editingProduct.images) ? editingProduct.images : []);
      setSku(editingProduct.sku || "");
      setProductId(editingProduct.product_id || "none");
      setCategory(editingProduct.category || "Clothing");
      setSubcategory(editingProduct.subcategory || "");
      setProductType(editingProduct.product_type === "second_hand_bale" ? "second_hand_bale" : "brand_new");
      setSupplierSource(editingProduct.supplier_source || "");
      setSellingUnit(editingProduct.selling_unit || "unit/piece");
      setCostUnitLabel(editingProduct.cost_unit_label || editingProduct.selling_unit || "unit/piece");
      setContentsPerUnit(editingProduct.contents_per_unit ? String(editingProduct.contents_per_unit) : "");
      setContentsDescription(editingProduct.contents_description || "");
      setLandedCostGross(editingProduct.landed_cost_gross ? String(editingProduct.landed_cost_gross) : "");
      setVatInputTreatment(editingProduct.vat_input_treatment || "net");
      setHasValidTaxInvoice(Boolean(editingProduct.has_valid_supplier_tax_invoice));
      setTaxClassification(editingProduct.tax_classification || "standard");
      setMarkupPct(String(editingProduct.markup_pct ?? 15));
      setFixedMarkupMwk(String(editingProduct.fixed_markup_amount ?? 100000));
      setMinOrderQty(String(editingProduct.min_order_qty ?? 1));
      setQtyIncrement(String(editingProduct.qty_increment ?? 1));
      setStockQuantity(String(editingProduct.stock_quantity ?? 0));
      setQuoteExpiryHours(String(editingProduct.quote_expiry_hours ?? 48));
      setRetailComparePrice(editingProduct.retail_compare_price ? String(editingProduct.retail_compare_price) : "");
      setExceptionNote(editingProduct.pricing_exception_note || "");
      setStatus(editingProduct.status || "active");
    } else {
      setName("");
      setDescription("");
      setImages([]);
      setSku("");
      setProductId("none");
      setCategory("Clothing");
      setSubcategory("");
      setProductType("brand_new");
      setSupplierSource("");
      setSellingUnit("dozen");
      setCostUnitLabel("dozen");
      setContentsPerUnit("12");
      setContentsDescription("");
      setLandedCostGross("");
      setVatInputTreatment("net");
      setHasValidTaxInvoice(false);
      setTaxClassification("standard");
      setMarkupPct(String(policy?.wholesale_brand_new_markup_pct ?? 15));
      setFixedMarkupMwk(String(policy?.wholesale_bale_default_markup ?? 100000));
      setMinOrderQty("1");
      setQtyIncrement("1");
      setStockQuantity("10");
      setQuoteExpiryHours(String(policy?.wholesale_quote_expiry_hours ?? 48));
      setRetailComparePrice("");
      setActualHandlingCost("0");
      setExceptionNote("");
      setStatus("active");
    }
  }, [open, editingProduct, policy]);

  const relevantUnits = useMemo(
    () => filterRelevantWholesaleUnits(mergedUnits, category, showAllUnits),
    [mergedUnits, category, showAllUnits]
  );

  // Ensure the currently selected unit stays selectable even if filtered
  const displayedUnits = useMemo(() => {
    if (!sellingUnit || relevantUnits.some((u) => u.code === sellingUnit)) return relevantUnits;
    const found = findWholesaleUnit(sellingUnit, dbUnits);
    return found ? [found, ...relevantUnits] : relevantUnits;
  }, [relevantUnits, sellingUnit, dbUnits]);

  const handleSellingUnitChange = (code: string) => {
    setSellingUnit(code);
    setCostUnitLabel(code);
    const def = findWholesaleUnit(code, dbUnits);
    if (code === "bale" && productType === "second_hand_bale") {
      // Brief v4.1 Section 1: Do not invent item counts for sealed bales
      setContentsPerUnit("");
    } else if (def?.defaultConversionQty) {
      setContentsPerUnit(String(def.defaultConversionQty));
    }
  };

  const handleSharedProductSelect = (pid: string) => {
    setProductId(pid);
    if (pid === "none") return;
    const p = sharedProducts.find((item: any) => item.id === pid);
    if (p) {
      if (!name.trim()) setName(`${p.name} (Wholesale)`);
      if (p.category) setCategory(p.category);
      const baseSku = p.sku || p.vendor_sku;
      if (baseSku && !sku.trim()) setSku(`WS-${baseSku}`);
      if (p.price && !retailComparePrice) setRetailComparePrice(String(p.price));
      if (p.description && !description.trim()) setDescription(p.description);
      if (images.length === 0 && Array.isArray(p.images) && p.images.length > 0) {
        setImages(p.images.slice(0, 4));
      }
    }
  };

  const handleImageUpload = async (file: File) => {
    try {
      setUploadingImage(true);
      const ext = file.name.split(".").pop() || "jpg";
      const filePath = `wholesale_images/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from("vendor-products").upload(filePath, file);
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from("vendor-products").getPublicUrl(filePath);
      setImages((prev) => [...prev, publicUrl].slice(0, 5));
      toast({ title: "Product image uploaded" });
    } catch (e: any) {
      toast({ variant: "destructive", title: "Image upload failed", description: e.message });
    } finally {
      setUploadingImage(false);
    }
  };

  const pricingPreview = useMemo(() => {
    return computeWholesalePricing({
      productType,
      sellingUnit,
      acquisitionCostGross: Number(landedCostGross || 0),
      vatInputTreatment,
      hasValidSupplierTaxInvoice: hasValidTaxInvoice,
      taxClassification,
      fscVatRegistered: Boolean(policy?.vat_registered),
      vatRatePct: Number(policy?.vat_pricing_rate ?? 17.5),
      brandNewMarkupPct: Number(markupPct || DEFAULT_WHOLESALE_POLICY.defaultBrandNewMarkupPct),
      baleFixedMarkupMwk: Number(fixedMarkupMwk || DEFAULT_WHOLESALE_POLICY.defaultBaleMarkupMwk),
      roundingIncrement: Number(policy?.wholesale_rounding_increment ?? 100),
      contentsPerUnit: contentsPerUnit ? Number(contentsPerUnit) : null,
      retailComparePricePerBaseUnit: retailComparePrice ? Number(retailComparePrice) : null,
      actualPackagingHandlingCost: actualHandlingCost ? Number(actualHandlingCost) : 0,
      pricingExceptionNote: exceptionNote,
    });
  }, [
    productType,
    sellingUnit,
    landedCostGross,
    vatInputTreatment,
    hasValidTaxInvoice,
    taxClassification,
    policy,
    markupPct,
    fixedMarkupMwk,
    contentsPerUnit,
    retailComparePrice,
    actualHandlingCost,
    exceptionNote,
  ]);

  const addCustomUnit = useMutation({
    mutationFn: async () => {
      const code = newUnitCode.trim().toLowerCase().replace(/\s+/g, "-");
      const label = newUnitLabel.trim();
      if (!code || !label) throw new Error("Unit code and display label are required.");
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await (supabase as any).from("wholesale_units").insert({
        code,
        label,
        is_fractional: newUnitFractional,
        applicable_categories: ["all"],
        is_custom: true,
        is_active: true,
        created_by: user?.id || null,
      });
      if (error) throw error;
      return code;
    },
    onSuccess: (code) => {
      queryClient.invalidateQueries({ queryKey: ["wholesale-units-list"] });
      setSellingUnit(code);
      setCostUnitLabel(code);
      setShowAddUnit(false);
      setNewUnitCode("");
      setNewUnitLabel("");
      toast({ title: "Custom trading unit added" });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Failed to add unit", description: e.message }),
  });

  const saveProduct = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Product name is required.");
      if (!pricingPreview.valid) {
        throw new Error(pricingPreview.errors.join(" "));
      }
      if (status === "active") {
        const minBale = Number(policy?.wholesale_bale_markup_min ?? 50000);
        const maxBale = Number(policy?.wholesale_bale_markup_max ?? 150000);
        if (
          productType === "second_hand_bale" &&
          (pricingPreview.plannedFscMarkup < minBale || pricingPreview.plannedFscMarkup > maxBale) &&
          !exceptionNote.trim()
        ) {
          throw new Error(`Second-hand bale markup outside MWK ${minBale.toLocaleString()}–${maxBale.toLocaleString()} requires an approved pricing exception note before publishing.`);
        }
        if (
          pricingPreview.resellerEarningRoomPerBaseUnit !== null &&
          pricingPreview.resellerEarningRoomPerBaseUnit <= 0 &&
          !exceptionNote.trim()
        ) {
          throw new Error("Reseller earning room vs FSC retail price is zero or negative. Record an approved pricing exception note before publishing.");
        }
      }
      const fractional = isMeasuredUnit(sellingUnit, dbUnits);
      const qtyCheck = validateWholesaleQuantity(
        Number(minOrderQty),
        Number(minOrderQty),
        Number(qtyIncrement),
        fractional
      );
      if (!qtyCheck.valid) throw new Error(qtyCheck.error);

      const { data: { user } } = await supabase.auth.getUser();
      const payload: any = {
        name: name.trim(),
        description: description.trim() || null,
        images,
        sku: sku.trim() || null,
        product_id: productId === "none" ? null : productId,
        category,
        subcategory: subcategory.trim() || null,
        product_type: productType,
        supplier_source: supplierSource.trim() || null,
        selling_unit: sellingUnit,
        cost_unit_label: costUnitLabel.trim() || sellingUnit,
        contents_per_unit: contentsPerUnit ? Number(contentsPerUnit) : null,
        contents_description: contentsDescription.trim() || null,
        landed_cost_gross: Number(landedCostGross),
        vat_input_treatment: vatInputTreatment,
        has_valid_supplier_tax_invoice: hasValidTaxInvoice,
        tax_classification: taxClassification,
        markup_pct: Number(markupPct || 15),
        fixed_markup_amount: Number(fixedMarkupMwk || 100000),
        min_order_qty: Number(minOrderQty || 1),
        qty_increment: Number(qtyIncrement || 1),
        stock_quantity: Number(stockQuantity || 0),
        quote_expiry_hours: Number(quoteExpiryHours || 48),
        retail_compare_price: retailComparePrice ? Number(retailComparePrice) : null,
        pricing_exception_note: exceptionNote.trim() || null,
        status,
        is_published: status === "active",
        updated_by: user?.id || null,
      };

      if (editingProduct?.id) {
        const { error } = await (supabase as any)
          .from("wholesale_products")
          .update(payload)
          .eq("id", editingProduct.id);
        if (error) throw error;
      } else {
        payload.created_by = user?.id || null;
        const { error } = await (supabase as any)
          .from("wholesale_products")
          .insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-products"] });
      queryClient.invalidateQueries({ queryKey: ["wholesale-catalogue-active"] });
      onOpenChange(false);
      toast({
        title: editingProduct ? "Wholesale product updated" : "Wholesale product saved",
        description: `Server price computed at MWK ${pricingPreview.finalWholesalePrice.toLocaleString()} per ${sellingUnit}.`,
      });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Validation / Save Error", description: e.message }),
  });

  const mainCategories = Object.keys(MAIN_CATEGORY_TAXONOMY);
  const subcategoryOptions = MAIN_CATEGORY_TAXONOMY[category]?.subcategories || [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] lg:max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl">
            {editingProduct ? "Edit Wholesale Product & Pricing" : "Wholesale Product Entry (Brief v4.1)"}
          </DialogTitle>
          <DialogDescription>
            Required Selling Unit dropdown, separate Brand-New Stock vs Second-Hand Bales markup policy, and VAT-01 compliance.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 py-2">
          {/* Left Form */}
          <div className="lg:col-span-7 space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold">Wholesale Product Name *</label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Women's Patent Flats (12-Pair Carton) or Grade-A Ladies Tops Bale" />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold">Catalogue Description &amp; Seal / Grade Notes</label>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Assortment notes, sealed bale origin, sizing mix, or packing details..." />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-muted-foreground" /> Wholesale Product Images (Up to 5)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {images.map((url, idx) => (
                    <div key={idx} className="relative w-14 h-14 rounded-lg overflow-hidden border bg-muted">
                      <img src={url} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                  {images.length < 5 && (
                    <label className="w-14 h-14 rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer hover:bg-muted/40 text-[10px] text-muted-foreground">
                      {uploadingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingImage}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleImageUpload(f);
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Product Type (Governs Markup Policy) *</label>
                <Select value={productType} onValueChange={(v) => setProductType(v as WholesaleProductType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="brand_new">Brand-new stock (Default 15% markup)</SelectItem>
                    <SelectItem value="second_hand_bale">Second-hand bales (Fixed MWK 50k–150k/bale)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold">Selling unit *</label>
                  <div className="flex items-center gap-2 text-[10px]">
                    <button type="button" onClick={() => setShowAllUnits((s) => !s)} className="text-primary hover:underline">
                      {showAllUnits ? "Category units" : "Show all units"}
                    </button>
                    <button type="button" onClick={() => setShowAddUnit(true)} className="text-amber-600 hover:underline font-semibold flex items-center gap-0.5">
                      <Plus className="w-3 h-3" /> Add Unit
                    </button>
                  </div>
                </div>
                <Select value={sellingUnit} onValueChange={handleSellingUnitChange}>
                  <SelectTrigger><SelectValue placeholder="Select Selling unit..." /></SelectTrigger>
                  <SelectContent>
                    {displayedUnits.map((u) => (
                      <SelectItem key={u.code} value={u.code}>
                        {u.label} ({u.isFractional ? "decimal ok" : "whole qty"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Category</label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {mainCategories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    <SelectItem value="Second-hand">Second-hand</SelectItem>
                    <SelectItem value="Fabrics & Materials">Fabrics &amp; Materials</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Subcategory</label>
                {subcategoryOptions.length > 0 ? (
                  <Select value={subcategory || "none"} onValueChange={(v) => setSubcategory(v === "none" ? "" : v)}>
                    <SelectTrigger><SelectValue placeholder="Optional subcategory" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Unspecified</SelectItem>
                      {subcategoryOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input value={subcategory} onChange={(e) => setSubcategory(e.target.value)} placeholder="Subcategory" />
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Supplier / Import Source</label>
                <Input value={supplierSource} onChange={(e) => setSupplierSource(e.target.value)} placeholder="e.g. Guangzhou Import / Johannesburg Depot" />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Link to Shared Inventory Stock (Optional)</label>
                <Select value={productId} onValueChange={handleSharedProductSelect}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Standalone wholesale lot (e.g. sealed bale)</SelectItem>
                    {sharedProducts.map((sp: any) => (
                      <SelectItem key={sp.id} value={sp.id}>
                        {sp.name} (Stock: {sp.stock_quantity ?? 0})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">
                  Required Acquisition / Landed Cost per {costUnitLabel || sellingUnit} (MWK) *
                </label>
                <Input
                  type="number"
                  min="1"
                  step="0.01"
                  value={landedCostGross}
                  onChange={(e) => setLandedCostGross(e.target.value)}
                  placeholder="Must be > 0 (e.g. 12500 or 700000)"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Known Contents / Base Unit Conversion</label>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    value={contentsPerUnit}
                    onChange={(e) => setContentsPerUnit(e.target.value)}
                    placeholder={productType === "second_hand_bale" ? "Leave blank if sealed" : "e.g. 12"}
                  />
                  <Input
                    value={contentsDescription}
                    onChange={(e) => setContentsDescription(e.target.value)}
                    placeholder="e.g. pairs, pcs, 45kg sealed"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Supplier Cost VAT Treatment (VAT-01)</label>
                <Select value={vatInputTreatment} onValueChange={(v) => setVatInputTreatment(v as VatInputTreatment)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="net">Net Cost (Excl. VAT)</SelectItem>
                    <SelectItem value="vat_inclusive_recoverable">VAT-Inclusive (Legally Deductible Input Credit)</SelectItem>
                    <SelectItem value="vat_inclusive_nonrecoverable">VAT-Inclusive (Non-Recoverable — Retain in Cost)</SelectItem>
                  </SelectContent>
                </Select>
                {vatInputTreatment === "vat_inclusive_recoverable" && (
                  <label className="flex items-center gap-2 text-xs pt-1 cursor-pointer">
                    <Checkbox checked={hasValidTaxInvoice} onCheckedChange={(c) => setHasValidTaxInvoice(Boolean(c))} />
                    <span>Verified Valid Supplier Tax Invoice held by Finance</span>
                  </label>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Product Output Tax Classification</label>
                <Select value={taxClassification} onValueChange={(v) => setTaxClassification(v as WholesaleTaxClassification)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard">Standard-Rated ({policy?.vat_pricing_rate ?? 17.5}% when registered)</SelectItem>
                    <SelectItem value="zero_rated">Zero-Rated (0% VAT)</SelectItem>
                    <SelectItem value="exempt">VAT Exempt</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {productType === "second_hand_bale" ? (
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Fixed Markup per Bale (MWK 50,000–150,000)</label>
                  <Input type="number" step="1000" value={fixedMarkupMwk} onChange={(e) => setFixedMarkupMwk(e.target.value)} />
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-xs font-semibold">FSC Markup % on Net Cost (Default 15%)</label>
                  <Input type="number" step="0.5" value={markupPct} onChange={(e) => setMarkupPct(e.target.value)} />
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold">SKU &amp; Publishing Status</label>
                <div className="grid grid-cols-2 gap-2">
                  <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU (Optional)" />
                  <Select value={status} onValueChange={(v) => setStatus(v as any)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active (Catalogue Live)</SelectItem>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="archived">Archived</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">MOQ ({sellingUnit})</label>
                  <Input
                    type="number"
                    step={isMeasuredUnit(sellingUnit, dbUnits) ? "0.01" : "1"}
                    value={minOrderQty}
                    onChange={(e) => setMinOrderQty(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Increment</label>
                  <Input
                    type="number"
                    step={isMeasuredUnit(sellingUnit, dbUnits) ? "0.01" : "1"}
                    value={qtyIncrement}
                    onChange={(e) => setQtyIncrement(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Available Supply</label>
                  <Input
                    type="number"
                    step={isMeasuredUnit(sellingUnit, dbUnits) ? "0.01" : "1"}
                    value={stockQuantity}
                    onChange={(e) => setStockQuantity(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">FSC Routinely Available Retail Price / Base Unit (Check Only)</label>
                <Input
                  type="number"
                  value={retailComparePrice}
                  onChange={(e) => setRetailComparePrice(e.target.value)}
                  placeholder="Optional check for reseller margin room"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Est. Packaging/Handling / Unit (Reporting Control)</label>
                <Input
                  type="number"
                  value={actualHandlingCost}
                  onChange={(e) => setActualHandlingCost(e.target.value)}
                  placeholder="Covered inside markup; adds 0 to price"
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold">Approved Pricing Exception / Variance Note</label>
                <Input
                  value={exceptionNote}
                  onChange={(e) => setExceptionNote(e.target.value)}
                  placeholder="Required if bale markup outside MWK 50k–150k or tight reseller room"
                />
              </div>
            </div>
          </div>

          {/* Right Live Calculation Preview (Brief v4.1 Section 2-4 & 7) */}
          <div className="lg:col-span-5 space-y-4">
            <div className="p-5 rounded-2xl border border-primary/20 bg-primary/5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-heading font-bold text-sm flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-primary" /> Wholesale v4.1 Price Engine
                </h4>
                <Badge variant={policy?.vat_registered ? "default" : "secondary"} className="text-[10px]">
                  {policy?.vat_registered ? "FSC VAT Registered: ON" : "VAT Unregistered Mode"}
                </Badge>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Net Acquisition Cost</span>
                  <span className="font-semibold">MWK {pricingPreview.netAcquisitionCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                </div>
                {pricingPreview.deductedInputVat > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Deducted Input VAT Credit</span>
                    <span>- MWK {pricingPreview.deductedInputVat.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    FSC Markup ({productType === "second_hand_bale" ? "Fixed/Bale" : `${markupPct || 15}%`})
                  </span>
                  <span className="font-semibold">MWK {pricingPreview.plannedFscMarkup.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="text-muted-foreground">Subtotal (Ex-VAT)</span>
                  <span className="font-semibold">MWK {pricingPreview.subtotalExVat.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Applicable Output VAT</span>
                  <span className="font-semibold">MWK {pricingPreview.outputVatAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-muted-foreground text-[11px]">
                  <span>CAC / Delivery / Gateway / Sep. Pkg</span>
                  <span className="font-mono">MWK 0 (Excluded)</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-background border border-primary/20">
                <p className="text-[10px] uppercase font-bold text-muted-foreground">
                  Recommended Final Price / {sellingUnit} (Rounded Up MWK {policy?.wholesale_rounding_increment ?? 100})
                </p>
                <p className="text-2xl font-heading font-black text-primary">
                  MWK {pricingPreview.finalWholesalePrice.toLocaleString()}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Remaining Contribution after handling: <strong>MWK {pricingPreview.remainingContribution.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                </p>
              </div>

              {pricingPreview.resellerEarningRoomPerBaseUnit !== null && (
                <div className="p-3 rounded-xl bg-background border text-xs flex items-center justify-between">
                  <span>Reseller Room vs Retail:</span>
                  <span className={`font-bold ${pricingPreview.resellerEarningRoomPerBaseUnit > 0 ? "text-emerald-600" : "text-red-600"}`}>
                    MWK {pricingPreview.resellerEarningRoomPerBaseUnit.toLocaleString(undefined, { maximumFractionDigits: 0 })} / base ({pricingPreview.resellerEarningMarginPct?.toFixed(1)}%)
                  </span>
                </div>
              )}

              {pricingPreview.errors.length > 0 && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 space-y-1">
                  {pricingPreview.errors.map((e, i) => <p key={i}>• {e}</p>)}
                </div>
              )}

              {pricingPreview.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 space-y-1">
                  <p className="font-bold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Policy Controls Check</p>
                  {pricingPreview.warnings.map((w, i) => <p key={i}>• {w}</p>)}
                </div>
              )}

              {pricingPreview.valid && pricingPreview.warnings.length === 0 && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" /> Compliant with FSC Wholesale Brief v4.1
                </div>
              )}
            </div>

            {showAddUnit && (
              <div className="p-4 rounded-2xl border bg-muted/30 space-y-2 text-xs">
                <p className="font-bold">Add Custom Trading Unit</p>
                <div className="grid grid-cols-2 gap-2">
                  <Input placeholder="Code (e.g. pallet)" value={newUnitCode} onChange={(e) => setNewUnitCode(e.target.value)} />
                  <Input placeholder="Label (e.g. Pallet)" value={newUnitLabel} onChange={(e) => setNewUnitLabel(e.target.value)} />
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox checked={newUnitFractional} onCheckedChange={(c) => setNewUnitFractional(Boolean(c))} />
                  <span>Measured unit (allow decimal quantities)</span>
                </label>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setShowAddUnit(false)}>Cancel</Button>
                  <Button size="sm" onClick={() => addCustomUnit.mutate()} disabled={addCustomUnit.isPending}>Save Unit</Button>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button
                className="flex-1 gap-2"
                disabled={saveProduct.isPending || !pricingPreview.valid}
                onClick={() => saveProduct.mutate()}
              >
                {saveProduct.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {editingProduct ? "Update Product" : "Save Wholesale Product"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
