import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  Package, Search, ShoppingBag, Plus, Pencil, Trash2, Check, X, AlertCircle, ImageOff, TrendingUp, Sparkles, Loader2
} from "lucide-react";
import { useVendorProfile } from "./VendorDashboard";
import PricingIntelligenceCard from "@/components/dashboard/pricing/PricingIntelligenceCard";
import { computeRecommendedPrice } from "@/components/dashboard/pricing/engines/costEngine";
import { DEFAULT_POLICY_V3 } from "@/components/dashboard/pricing/usePricingEngine";
import {
  ProductCategoryFields,
  ProductSpecificationsFields,
  ProductTaxonomyFormSlice,
} from "@/components/products/ProductTaxonomyFields";
import {
  MAIN_CATEGORY_TAXONOMY,
  ProductVariantRow,
  deriveFromVariants,
  normalizeLegacyCategoryPair,
  normalizeStringTagArray,
} from "@/lib/productTaxonomy";

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });
};

export default function VendorProductsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [editProduct, setEditProduct] = useState<any | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  useQuery({
    queryKey: ["session-vendor-products"],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      return data.session;
    },
  });

  const { data: vendor } = useVendorProfile(session?.user?.id);

  // Fetch Operations Cost from Settings
  const { data: operationsCostStr } = useQuery({
    queryKey: ["settings", "operations_cost"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "operations_cost")
        .single();
      if (error && error.code !== 'PGRST116') throw error;
      return data?.value || "0";
    },
  });
  const operationsCost = Number(operationsCostStr || "0");

  const { data: activePolicy } = useQuery({
    queryKey: ["activePricingPolicy"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("pricing_policies").select("*").eq("is_active", true).maybeSingle();
      return data || DEFAULT_POLICY_V3;
    },
    staleTime: 10 * 60 * 1000,
  });

  // Fetch only this vendor's products
  const { data: products, isLoading } = useQuery({
    queryKey: ["vendor-products", vendor?.id],
    enabled: !!vendor?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("products")
        .select("*")
        .eq("vendor_id", vendor.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const categories = useMemo(() => {
    const cats = new Set<string>(Object.keys(MAIN_CATEGORY_TAXONOMY));
    (products || []).forEach((p: any) => p.category && cats.add(normalizeLegacyCategoryPair(p.category, p.subcategory).category));
    return ["all", ...Array.from(cats)];
  }, [products]);

  const duplicateSKUs = useMemo(() => {
    if (!products) return new Set<string>();
    const skusCount = new Map<string, number>();
    products.forEach((p: any) => {
      const adminSku = p.metadata?.sku;
      const vendorSku = p.metadata?.vendor_sku;
      if (adminSku) {
        const cleanAdmin = adminSku.toLowerCase().trim();
        skusCount.set(cleanAdmin, (skusCount.get(cleanAdmin) || 0) + 1);
      }
      if (vendorSku) {
        const cleanVendor = vendorSku.toLowerCase().trim();
        skusCount.set(cleanVendor, (skusCount.get(cleanVendor) || 0) + 1);
      }
    });
    const duplicates = new Set<string>();
    skusCount.forEach((count, sku) => {
      if (count > 1) duplicates.add(sku);
    });
    return duplicates;
  }, [products]);

  const filtered = useMemo(() => {
    const searchLower = search.toLowerCase().trim();
    return (products || []).filter((p: any) => {
      const normalized = normalizeLegacyCategoryPair(p.category, p.subcategory);
      const matchSearch = !search || 
        p.name.toLowerCase().includes(searchLower) || 
        p.category?.toLowerCase().includes(searchLower) ||
        p.subcategory?.toLowerCase().includes(searchLower) ||
        normalized.category.toLowerCase().includes(searchLower) ||
        p.metadata?.sku?.toLowerCase().includes(searchLower) ||
        p.metadata?.vendor_sku?.toLowerCase().includes(searchLower);
      const matchCat = categoryFilter === "all" || p.category === categoryFilter || normalized.category === categoryFilter;
      return matchSearch && matchCat;
    });
  }, [products, search, categoryFilter]);

  const insertMutation = useMutation({
    mutationFn: async (product: any) => {
      if (!vendor?.id) throw new Error("Vendor profile is still loading or not linked to your account.");
      const { error } = await (supabase as any).from("products").insert({
        ...product,
        vendor_id: vendor.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["vendor-products"] });
      setShowAdd(false);
      toast({ title: "Product added to catalogue" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Error", description: err.message }),
  });

  const updateMutation = useMutation({
    mutationFn: async (product: any) => {
      const { error } = await (supabase as any)
        .from("products")
        .update(product)
        .eq("id", product.id)
        .eq("vendor_id", vendor.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["vendor-products"] });
      setEditProduct(null);
      toast({ title: "Product updated!" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Error", description: err.message }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("products").delete().eq("id", id).eq("vendor_id", vendor.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["vendor-products"] });
      toast({ title: "Product deleted" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Error", description: err.message }),
  });

  const updateStockStatus = useMutation({
    mutationFn: async ({ productId, stock_status }: { productId: string; stock_status: string }) => {
      const { error } = await (supabase as any)
        .from("products")
        .update({ stock_status })
        .eq("id", productId)
        .eq("vendor_id", vendor?.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["vendor-products"] });
      toast({ title: "Inventory status updated!" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Error", description: err.message }),
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-foreground to-foreground/60">
            My Product Catalogue
          </h2>
          <p className="text-muted-foreground font-body mt-1">
            Manage your inventory, pricing, and stock availability.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="border-primary/20 text-primary bg-primary/5 font-black px-4 py-2 rounded-xl">
            <Package className="w-4 h-4 mr-2" /> {products?.length || 0} Listed Items
          </Badge>
          <Button onClick={() => setShowAdd(true)} className="gap-2 bg-primary hover:bg-primary/90 rounded-xl px-6">
            <Plus className="w-4 h-4" /> Add Product
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search your products..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-10 bg-card border-border/50 rounded-xl h-12 focus:ring-primary/20"
          />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {categories.slice(0, 6).map(cat => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                categoryFilter === cat
                  ? "bg-primary text-white border-primary shadow-lg shadow-primary/20"
                  : "bg-card text-muted-foreground border-border/50 hover:border-primary/30"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Notice: Core Principle */}
      <div className="p-4 rounded-2xl border border-primary/20 bg-primary/5 flex items-start gap-4">
        <AlertCircle className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-sm font-black text-primary uppercase tracking-tighter">Forgiven Pricing Engine</p>
          <p className="text-xs text-muted-foreground font-body leading-relaxed">
            As an FSC Vendor, you set the <strong className="text-foreground">Vendor Cost</strong> for your items. You are responsible for ensuring your <strong className="text-foreground">Stock Status</strong> is accurate to prevent unfulfillable orders.
          </p>
        </div>
      </div>

      {/* Product Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="rounded-3xl border border-border/50 bg-card overflow-hidden animate-pulse">
              <div className="h-48 bg-muted" />
              <div className="p-5 space-y-3">
                <div className="h-4 bg-muted rounded-full w-3/4" />
                <div className="h-3 bg-muted rounded-full w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-20 h-20 rounded-3xl bg-muted/30 flex items-center justify-center mb-6">
             <ShoppingBag className="w-10 h-10 text-muted-foreground/30" />
          </div>
          <p className="font-heading font-black text-xl text-foreground tracking-tight">Your catalogue is empty</p>
          <p className="text-muted-foreground text-sm mt-2 max-w-xs mx-auto">Click "Add Product" to start supplying inventory to the platform.</p>
          <Button onClick={() => setShowAdd(true)} className="mt-6 gap-2 bg-primary hover:bg-primary/90 rounded-xl">
            <Plus className="w-4 h-4" /> Add Your First Product
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          <AnimatePresence>
            {filtered.map((product: any, i: number) => {
              const displayPrice = product.price; // Read-only FSC price
              const stockStatus = product.stock_status || "available";
              const isDuplicateSku = product.metadata?.sku && duplicateSKUs.has(product.metadata.sku.toLowerCase().trim());
              const isDuplicateVendorSku = product.metadata?.vendor_sku && duplicateSKUs.has(product.metadata.vendor_sku.toLowerCase().trim());
              const hasDuplicate = isDuplicateSku || isDuplicateVendorSku;

              return (
                <motion.div
                  key={product.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.02 }}
                  className="rounded-[2rem] border border-primary/20 ring-1 ring-primary/5 shadow-xl shadow-primary/5 overflow-hidden bg-card transition-all group"
                >
                  {/* Image */}
                  <div className="relative h-48 bg-muted overflow-hidden">
                    {product.images?.[0] ? (
                      <img
                        src={product.images[0]}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageOff className="w-10 h-10 text-muted-foreground/20" />
                      </div>
                    )}
                    
                    <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                       <button
                         onClick={() => setEditProduct(product)}
                         className="w-8 h-8 rounded-xl bg-white/90 text-primary hover:bg-white flex items-center justify-center shadow-lg backdrop-blur-md transition-transform hover:scale-110"
                       >
                         <Pencil className="w-4 h-4" />
                       </button>
                       <button
                         onClick={() => deleteMutation.mutate(product.id)}
                         className="w-8 h-8 rounded-xl bg-white/90 text-destructive hover:bg-white flex items-center justify-center shadow-lg backdrop-blur-md transition-transform hover:scale-110"
                       >
                         <Trash2 className="w-4 h-4" />
                       </button>
                    </div>

                    <div className="absolute top-4 left-4">
                      <Badge className="bg-primary text-white border-0 font-black text-[9px] uppercase tracking-widest px-3 py-1 shadow-lg">
                        {product.status || 'draft'}
                      </Badge>
                    </div>
                  </div>

                  {/* Info */}
                  <div className="p-6 space-y-4">
                    <div>
                      <p className="font-heading font-black text-sm truncate tracking-tight">{product.name}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="text-[10px] text-muted-foreground font-black uppercase tracking-widest mr-1">
                          {product.category || 'Uncategorized'}{product.subcategory ? ` → ${product.subcategory}` : ""}
                        </span>
                        {product.size_standard && (
                          <Badge variant="outline" className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-muted/20">
                            {product.size_standard}{product.fit_type ? ` · ${product.fit_type}` : ""}
                          </Badge>
                        )}
                        {product.metadata?.sku && (
                          <Badge variant="outline" className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded bg-muted/30 border-muted-foreground/15 text-muted-foreground">
                            {product.metadata.sku}
                          </Badge>
                        )}
                        {product.metadata?.vendor_sku && (
                          <Badge variant="outline" className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/5 border-primary/20 text-primary">
                            POS: {product.metadata.vendor_sku}
                          </Badge>
                        )}
                        {hasDuplicate && (
                          <Badge variant="destructive" className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-red-500 text-white">
                            ⚠️ Duplicate SKU
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-border/50">
                       <p className="text-lg font-heading font-black text-foreground">
                         {product.currency || "MWK"} {(product.vendor_cost || 0).toLocaleString()}
                       </p>
                       <Badge variant="outline" className="text-[9px] font-black uppercase tracking-tighter border-border/50 text-muted-foreground">
                         Your Cost
                       </Badge>
                    </div>

                    {product.inventory_mode === 'flexible' && (
                      <div className="pt-2">
                        <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest">Inventory Status</p>
                        <div className="flex gap-1.5">
                           {['available', 'low_stock', 'unavailable'].map((status) => (
                              <button
                                key={status}
                                onClick={() => updateStockStatus.mutate({ productId: product.id, stock_status: status })}
                                className={`flex-1 py-2 rounded-xl text-[9px] font-black uppercase tracking-tighter transition-all border ${
                                   stockStatus === status 
                                   ? (status === 'available' ? 'bg-emerald-500 text-white border-emerald-500' : status === 'low_stock' ? 'bg-amber-500 text-white border-amber-500' : 'bg-red-500 text-white border-red-500')
                                   : 'bg-muted/30 text-muted-foreground border-transparent hover:border-border'
                                }`}
                              >
                                {status.replace('_', ' ')}
                              </button>
                           ))}
                        </div>
                      </div>
                    )}
                    
                    {product.inventory_mode === 'fixed' && (
                      <div className="pt-2">
                        <p className="text-[9px] font-black uppercase text-muted-foreground mb-2 tracking-widest">Inventory Status</p>
                        <div className="flex items-center justify-between bg-muted/30 p-2 rounded-xl border border-border/50">
                          <span className="text-[10px] font-black uppercase text-muted-foreground">Fixed Stock:</span>
                          <span className="text-sm font-bold">{product.stock_quantity || 0}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      <VendorProductDialog 
        product={editProduct} 
        open={!!editProduct} 
        onClose={() => setEditProduct(null)} 
        onSave={(p) => updateMutation.mutate(p)} 
        isNew={false}
        operationsCost={operationsCost}
        activePolicy={activePolicy}
      />
      
      <VendorProductDialog 
        product={null} 
        open={showAdd} 
        onClose={() => setShowAdd(false)} 
        onSave={(p) => insertMutation.mutate(p)} 
        isNew={true}
        operationsCost={operationsCost}
        activePolicy={activePolicy}
      />
    </div>
  );
}

function parseCostInput(raw: string): number {
  const cleaned = String(raw || "").replace(/,/g, "").trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function VendorProductDialog({ product, open, onClose, onSave, isNew, operationsCost, activePolicy }: {
  product: any | null; open: boolean; onClose: () => void; onSave: (p: any) => void; isNew?: boolean; operationsCost: number; activePolicy?: any;
}) {
  const { toast } = useToast();
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [form, setForm] = useState({
    name: "",
    category: "",
    subcategory: "",
    brand: "",
    gender: "",
    size_standard: "",
    fit_type: "",
    material: "",
    description: "",
    status: "draft",
    vendor_cost: "",
    price: "",
    inventory_mode: "flexible",
    stock_quantity: "0",
    stock_status: "available",
    sizes: [] as string[],
    colors: [] as string[],
    variants: [] as ProductVariantRow[],
    vendor_sku: "",
  });

  useEffect(() => {
    if (product) {
      const normalizedCats = normalizeLegacyCategoryPair(product.category, product.subcategory);
      setForm({
        name: product.name,
        category: normalizedCats.category,
        subcategory: normalizedCats.subcategory,
        brand: product.brand || "",
        gender: product.gender || "",
        size_standard: product.size_standard || "",
        fit_type: product.fit_type || "",
        material: product.material || "",
        description: product.description || "",
        status: product.status || "draft",
        vendor_cost: product.vendor_cost ? String(product.vendor_cost) : "",
        price: product.price ? String(product.price) : "",
        inventory_mode: product.inventory_mode || "flexible",
        stock_quantity: product.stock_quantity?.toString() || "0",
        stock_status: product.stock_status || "available",
        sizes: normalizeStringTagArray(product.sizes),
        colors: normalizeStringTagArray(product.colors),
        variants: Array.isArray(product.variants) ? product.variants : [],
        vendor_sku: product.metadata?.vendor_sku || "",
      });
      setPreviewUrls(product.images || []);
      setImageFiles([]);
    } else {
      setForm({
        name: "",
        category: "",
        subcategory: "",
        brand: "",
        gender: "",
        size_standard: "",
        fit_type: "",
        material: "",
        description: "",
        status: "draft",
        vendor_cost: "",
        price: "",
        inventory_mode: "flexible",
        stock_quantity: "0",
        stock_status: "available",
        sizes: [],
        colors: [],
        variants: [],
        vendor_sku: "",
      });
      setPreviewUrls([]);
      setImageFiles([]);
    }
  }, [product, open]);

  const patchTaxonomyForm = (patch: Partial<ProductTaxonomyFormSlice>) => {
    setForm((f) => ({ ...f, ...patch }));
  };

  const generateAiDescription = async () => {
    if (!form.name.trim()) {
      toast({ title: "Product name required", description: "Please enter a name first.", variant: "destructive" });
      return;
    }
    setIsGenerating(true);
    try {
      let productImage: string | null = null;
      if (imageFiles && imageFiles.length > 0) {
        productImage = await fileToBase64(imageFiles[0]);
      } else if (previewUrls && previewUrls.length > 0 && !previewUrls[0].startsWith("blob:")) {
        productImage = previewUrls[0];
      }

      const { data, error } = await supabase.functions.invoke("ai-generate", {
        body: {
          type: "product-description",
          productName: form.name,
          productCategory: form.category,
          productPrice: form.vendor_cost ? form.vendor_cost.replace(/,/g, '') : "0",
          currency: "MWK",
          productImage: productImage,
        },
      });
      if (error) throw error;
      if (data?.content) {
        setForm(f => ({ ...f, description: data.content }));
        toast({ title: "AI description generated!" });
      }
    } catch (e: any) {
      console.error(e);
      toast({ title: "Failed to generate description", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      const totalFiles = previewUrls.length + files.length;
      if (totalFiles > 5) {
        toast({ title: "Maximum 5 images allowed", variant: "destructive" });
        return;
      }
      const newFiles = [...imageFiles, ...files].slice(0, 5);
      setImageFiles(newFiles);
      
      const newPreviews = [...previewUrls, ...files.map(f => URL.createObjectURL(f))].slice(0, 5);
      setPreviewUrls(newPreviews);
    }
  };

  const removeImage = (idx: number) => {
    const urlToRemove = previewUrls[idx];
    
    if (urlToRemove.startsWith("blob:")) {
      const existingCount = previewUrls.filter(u => !u.startsWith("blob:")).length;
      const fileIndex = idx - existingCount;
      if (fileIndex >= 0) {
        const newFiles = [...imageFiles];
        newFiles.splice(fileIndex, 1);
        setImageFiles(newFiles);
      }
    }
    
    const newPreviews = [...previewUrls];
    newPreviews.splice(idx, 1);
    setPreviewUrls(newPreviews);
  };

  const handleSave = async () => {
    const cost = parseCostInput(form.vendor_cost);
    if (!form.name.trim()) {
      toast({ title: "Product name is required", variant: "destructive" });
      return;
    }
    if (!cost || cost <= 0) {
      toast({ title: "Supply Cost is required", description: "Please enter a valid Supply Cost greater than 0 MWK.", variant: "destructive" });
      return;
    }
    if (!form.category) {
      toast({ title: "Main Category is required", description: "Please select a Main Category.", variant: "destructive" });
      return;
    }
    
    setIsUploading(true);
    try {
      // Check vendor SKU uniqueness
      const cleanVendorSku = form.vendor_sku.trim();
      if (cleanVendorSku) {
        let query = supabase.from("products").select("id").eq("metadata->>vendor_sku", cleanVendorSku);
        if (product) query = query.neq("id", product.id);
        const { data: duplicateVendorSku, error: vendorSkuErr } = await query;
        if (vendorSkuErr) throw vendorSkuErr;
        if (duplicateVendorSku && duplicateVendorSku.length > 0) {
          toast({
            title: "Duplicate Vendor SKU Error ⚠️",
            description: `A product with Vendor SKU "${cleanVendorSku}" already exists in your catalog.`,
            variant: "destructive",
          });
          setIsUploading(false);
          return;
        }
      }

      const uploadedUrls: string[] = [];
      
      for (const file of imageFiles) {
        const fileExt = file.name.split('.').pop();
        const fileName = `${Math.random()}.${fileExt}`;
        const filePath = `product_images/${fileName}`;
        
        const { error: uploadError } = await supabase.storage
          .from('vendor-products')
          .upload(filePath, file);
          
        if (uploadError) throw uploadError;
        
        const { data: { publicUrl } } = supabase.storage
          .from('vendor-products')
          .getPublicUrl(filePath);
          
        uploadedUrls.push(publicUrl);
      }

      const existingUrls = previewUrls.filter(url => !url.startsWith('blob:'));
      const finalImages = [...existingUrls, ...uploadedUrls].slice(0, 5);

      const pol: any = activePolicy || DEFAULT_POLICY_V3;
      const calculatedPrice = computeRecommendedPrice({
        vendorCost: cost,
        operationsCost,
        sellingPrice: 0,
        gatewayRate: pol.gateway_rate ?? 3,
        cacRate: pol.cac_rate ?? pol.marketing_rate ?? 15,
        marketingRate: pol.cac_rate ?? pol.marketing_rate ?? 15,
        markupRate: pol.fsc_markup_rate ?? 15,
        commissionRate: pol.commission_rate ?? 8,
        platformRate: 0,
        reserveRate: 0,
        taxRate: pol.vat_pricing_rate ?? pol.tax_rate ?? 17.5,
        vatRegistered: pol.vat_registered ?? false,
        rightsType: (product?.rights_type || "shared") as any,
        packagingCost: pol.packaging_cost ?? 1000,
        deliveryCost: pol.delivery_cost ?? 0,
        targetMarginPct: pol.target_margin ?? 15,
        roundingIncrement: pol.rounding_increment ?? 1,
      }).roundedPrice;
      
      let metadata = (product?.metadata as any) || {};
      if (!product) {
        metadata.sku = `FSC-VEN-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
      }
      if (cleanVendorSku) {
        metadata.vendor_sku = cleanVendorSku;
      } else {
        delete metadata.vendor_sku;
      }

      const variantSummary = form.variants.length > 0 ? deriveFromVariants(form.variants) : null;
      const finalSizes = Array.from(new Set([...form.sizes, ...(variantSummary?.sizes || [])]));
      const finalColors = Array.from(new Set([...form.colors, ...(variantSummary?.colors || [])]));
      const resolvedQty =
        form.variants.length > 0 && form.inventory_mode === "fixed"
          ? variantSummary!.totalQuantity
          : (parseInt(form.stock_quantity, 10) || 0);

      const data: any = {
        name: form.name.trim(),
        category: form.category || null,
        subcategory: form.subcategory || null,
        brand: form.brand.trim() || null,
        gender: form.gender || null,
        size_standard: form.size_standard || null,
        fit_type: form.fit_type || null,
        material: form.material.trim() || null,
        description: form.description || null,
        status: form.status,
        vendor_cost: cost,
        price: calculatedPrice,
        rights_type: product?.rights_type || "shared",
        images: finalImages,
        inventory_mode: form.inventory_mode,
        stock_quantity: resolvedQty,
        stock_status: form.stock_status,
        sizes: finalSizes,
        colors: finalColors,
        variants: form.variants,
        metadata: Object.keys(metadata).length > 0 ? metadata : null,
      };
      if (product) {
        data.id = product.id;
        
        // Fire-and-forget pricing event audit (V7)
        if (product.price !== data.price || product.vendor_cost !== data.vendor_cost) {
          (supabase as any).from("pricing_events").insert({
            product_id: product.id,
            event_type: "price_set",
            old_selling_price: product.price,
            new_selling_price: data.price,
            old_vendor_cost: product.vendor_cost,
            new_vendor_cost: data.vendor_cost,
            reason: "Vendor updated product pricing"
          }).then(); // Fire and forget
        }
      }
      
      onSave(data);
    } catch (err: any) {
      toast({ title: "Failed to save product", description: err.message, variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-4xl overflow-y-auto max-h-[85vh] rounded-3xl p-0 border-0 shadow-2xl custom-scrollbar">
        <div className="bg-gradient-to-br from-primary/10 via-background to-background p-5 sm:p-8 pb-4 sm:pb-6 border-b border-border/50">
           <DialogTitle className="font-heading text-2xl font-black tracking-tight">
             {isNew ? "Supply New Product" : "Edit Supply Item"}
           </DialogTitle>
           <p className="text-muted-foreground text-sm font-body mt-1">Upload inventory directly to the Forgiven Shopping Centre platform.</p>
        </div>
        
        <div className="p-5 sm:p-8 space-y-6 sm:space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-10">
            {/* Column 1: Basic Identity */}
            <div className="space-y-6">
              <div className="space-y-3">
                 <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest px-1">Product Identity</label>
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-[9px] font-bold text-muted-foreground/75 uppercase tracking-widest px-0.5">Admin SKU (Auto)</span>
                      <Input 
                        placeholder="SKU (Auto)" 
                        value={product ? ((product as any).metadata?.sku || "") : ""} 
                        disabled 
                        className="font-body h-11 rounded-xl bg-muted/50 border-border/50 text-muted-foreground font-mono disabled:opacity-70 text-xs" 
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] font-bold text-muted-foreground/75 uppercase tracking-widest px-0.5">Your POS SKU</span>
                      <Input 
                        placeholder="e.g. POS-SKU-123" 
                        value={form.vendor_sku} 
                        onChange={e => setForm(f => ({ ...f, vendor_sku: e.target.value }))} 
                        className="font-body h-11 rounded-xl bg-muted/20 border-border/50 focus:bg-background transition-all text-xs font-mono" 
                      />
                    </div>
                  </div>
                  <Input placeholder="Product name *" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="font-body h-12 rounded-xl bg-muted/20 border-border/50 focus:bg-background transition-all" />
                  <ProductCategoryFields
                    category={form.category}
                    subcategory={form.subcategory}
                    brand={form.brand}
                    gender={form.gender}
                    material={form.material}
                    onChange={patchTaxonomyForm}
                    canManageCategories={false}
                  />
                  <div className="relative group/desc">
                    <Textarea 
                      placeholder="Full description..." 
                      value={form.description} 
                      onChange={e => setForm(f => ({ ...f, description: e.target.value }))} 
                      className="font-body min-h-[140px] rounded-xl bg-muted/20 border-border/50 p-4 focus:bg-background transition-all pr-12" 
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="absolute right-3 top-3 h-8 w-8 text-primary hover:bg-primary/10 transition-colors"
                      onClick={generateAiDescription}
                      disabled={isGenerating}
                      title="Generate AI Description"
                    >
                      {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    </Button>
                  </div>
                </div>
              </div>
              <div className="space-y-4">
                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest px-1">Product Images (Max 5)</label>
                <div className="flex flex-wrap gap-4">
                  {previewUrls.map((url, idx) => (
                    <div key={idx} className="relative w-24 h-24 group">
                      <div className="w-full h-full rounded-xl border border-border/50 overflow-hidden bg-muted/20 shadow-inner relative">
                        <img src={url} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover group-hover:opacity-40 transition-opacity" />
                        <button
                          onClick={() => removeImage(idx)}
                          className="absolute inset-0 m-auto w-8 h-8 bg-destructive text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:scale-110 shadow-lg"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      
                      {/* Floating full-size preview on hover */}
                      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 w-64 h-64 rounded-2xl border border-border bg-popover shadow-2xl p-1.5 pointer-events-none opacity-0 scale-95 translate-y-2 group-hover:opacity-100 group-hover:scale-100 group-hover:translate-y-0 transition-all duration-200 z-50 overflow-hidden">
                        <img src={url} alt={`Full Preview ${idx + 1}`} className="w-full h-full object-contain rounded-xl bg-background" />
                      </div>
                    </div>
                  ))}
                  
                  {previewUrls.length < 5 && (
                    <label className="w-24 h-24 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border/50 bg-muted/10 cursor-pointer hover:bg-muted/20 hover:border-primary/50 transition-all group">
                      <div className="w-8 h-8 rounded-full bg-background shadow-sm flex items-center justify-center group-hover:scale-110 transition-transform">
                        <Plus className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
                      </div>
                      <span className="text-[9px] font-black uppercase text-muted-foreground group-hover:text-primary">Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={handleImageChange}
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Column 2: Pricing Intelligence */}
            <div className="space-y-4">
              {/* Vendor Supply Cost Input */}
              <div className="p-4 rounded-2xl bg-primary/5 border border-primary/10 space-y-3">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-muted-foreground uppercase px-1">Your Supply Cost (MWK) *</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 15000"
                    value={form.vendor_cost ? (() => {
                      const [int, dec] = form.vendor_cost.replace(/,/g, "").split(".");
                      return (int ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "") + (dec !== undefined ? "." + dec : "");
                    })() : ""}
                    onChange={e => {
                      const rawCost = e.target.value.replace(/,/g, "");
                      if (!/^\d*\.?\d*$/.test(rawCost)) return;
                      if (!rawCost) {
                        setForm(f => ({ ...f, vendor_cost: "", price: "" }));
                        return;
                      }
                      const costNum = parseFloat(rawCost);
                      const pol: any = activePolicy || DEFAULT_POLICY_V3;
                      const suggestedNum = !isNaN(costNum) && costNum > 0
                        ? computeRecommendedPrice({
                            vendorCost: costNum,
                            operationsCost,
                            sellingPrice: 0,
                            gatewayRate: pol.gateway_rate ?? 3,
                            cacRate: pol.cac_rate ?? pol.marketing_rate ?? 15,
                            marketingRate: pol.cac_rate ?? pol.marketing_rate ?? 15,
                            markupRate: pol.fsc_markup_rate ?? 15,
                            commissionRate: pol.commission_rate ?? 8,
                            platformRate: 0,
                            reserveRate: 0,
                            taxRate: pol.vat_pricing_rate ?? pol.tax_rate ?? 17.5,
                            vatRegistered: pol.vat_registered ?? false,
                            rightsType: (product?.rights_type || "shared") as any,
                            packagingCost: pol.packaging_cost ?? 1000,
                            deliveryCost: pol.delivery_cost ?? 0,
                            targetMarginPct: pol.target_margin ?? 15,
                            roundingIncrement: pol.rounding_increment ?? 1,
                          }).roundedPrice
                        : 0;
                      setForm(f => ({
                        ...f,
                        vendor_cost: rawCost,
                        price: suggestedNum > 0 ? suggestedNum.toString() : "",
                      }));
                    }}
                    className="h-12 rounded-xl bg-background border-border/50 font-mono font-bold"
                  />
                </div>
                {form.price && parseCostInput(form.price) > 0 && (
                  <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-background/80 border border-primary/15 text-xs">
                    <span className="text-[10px] font-bold uppercase text-muted-foreground">FSC Storefront Price</span>
                    <span className="font-mono font-black text-primary">
                      MWK {Math.round(parseCostInput(form.price)).toLocaleString()}
                    </span>
                  </div>
                )}
              </div>

              {/* Live Pricing Intelligence Dashboard */}
              <PricingIntelligenceCard
                vendorCost={parseCostInput(form.vendor_cost)}
                operationsCost={operationsCost}
                currency="MWK"
              />
            </div>

            {/* Column 3: Inventory & Specifications */}
            <div className="space-y-6">
              <div className="space-y-4 p-6 rounded-[2rem] border border-border/50 bg-muted/10 shadow-inner">
                 <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest px-1">Inventory Mode</label>
                 <div className="flex gap-6 items-center">
                   <div className="flex items-center gap-2">
                     <input type="radio" checked={form.inventory_mode === "flexible"} onChange={() => setForm(f => ({ ...f, inventory_mode: "flexible" }))} id="vendor-flexible" className="w-4 h-4 accent-primary" />
                     <label htmlFor="vendor-flexible" className="text-xs font-black cursor-pointer uppercase tracking-tighter">Flexible</label>
                   </div>
                   <div className="flex items-center gap-2">
                     <input type="radio" checked={form.inventory_mode === "fixed"} onChange={() => setForm(f => ({ ...f, inventory_mode: "fixed" }))} id="vendor-fixed" className="w-4 h-4 accent-primary" />
                     <label htmlFor="vendor-fixed" className="text-xs font-black cursor-pointer uppercase tracking-tighter">Fixed Stock</label>
                   </div>
                 </div>
                 
                 {form.inventory_mode === "fixed" ? (
                   <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                     <label className="text-[9px] font-black uppercase text-muted-foreground">Available Quantity</label>
                     <Input type="number" min={0} value={form.stock_quantity} onChange={e => setForm(f => ({ ...f, stock_quantity: e.target.value }))} className="h-12 rounded-xl bg-background border-border/50" />
                   </div>
                 ) : (
                   <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                     <label className="text-[9px] font-black uppercase text-muted-foreground">Supply Status</label>
                     <Select value={form.stock_status} onValueChange={v => setForm(f => ({ ...f, stock_status: v }))}>
                       <SelectTrigger className="h-12 rounded-xl bg-background border-border/50"><SelectValue /></SelectTrigger>
                       <SelectContent className="rounded-xl">
                         <SelectItem value="available">Available</SelectItem>
                         <SelectItem value="low_stock">Low Stock</SelectItem>
                         <SelectItem value="unavailable">Unavailable</SelectItem>
                       </SelectContent>
                     </Select>
                   </div>
                 )}
              </div>

              <ProductSpecificationsFields
                form={form}
                onChange={patchTaxonomyForm}
              />
            </div>
          </div>
          
          <Button disabled={isUploading} onClick={handleSave} className="w-full bg-primary text-white hover:bg-primary/90 font-heading font-black h-14 sm:h-20 text-lg sm:text-2xl rounded-2xl sm:rounded-[2rem] shadow-2xl shadow-primary/30 transition-all hover:scale-[1.005] active:scale-[0.995] flex items-center justify-center gap-3">
            {isUploading ? (
              <>
                <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                Uploading...
              </>
            ) : (
              <>
                <Package className="w-6 h-6" /> Save Product & Upload to Platform
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

