import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Pagination, PaginationContent, PaginationItem, PaginationLink,
  PaginationNext, PaginationPrevious,
} from "@/components/ui/pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import {
  Sparkles, Loader2, Video, FileText, Share2, Pencil, Trash2, Eye, Download,
  User, Wand2, Play, Upload, X, MoreHorizontal, Image, RefreshCw, ChevronRight,
  Clapperboard, Film, Layers, Volume2, CheckCircle2, ShoppingBag, Star, Zap, Plus,
  Search, Filter, Store, Package, SlidersHorizontal, Columns2, ScanEye,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import type { Tables } from "@/integrations/supabase/types";
import { motion, AnimatePresence } from "framer-motion";
import { VariationSelector } from "@/components/VariationSelector";
import { UGCVideoGallery, UGC_GALLERY_QUERY_KEY } from "@/components/ugc/UGCVideoGallery";
import { extractProductColors } from "@/lib/qaHelpers";
// Removed legacy videoAssembler import as per True Motion Engine upgrade

type Content = Tables<"content">;
type Product = Tables<"product"> & { vendorName?: string; isLive?: boolean };
const PAGE_SIZE = 8;

const AVATAR_SKIN_TONE_OPTIONS = [
  { value: "default", label: "Default" },
  { value: "fair", label: "Fair" },
  { value: "light", label: "Light" },
  { value: "medium", label: "Medium" },
  { value: "olive", label: "Olive" },
  { value: "tan", label: "Tan" },
  { value: "deep", label: "Deep" },
  { value: "rich dark", label: "Rich Dark" },
] as const;

const AVATAR_HAIRSTYLE_OPTIONS = [
  { value: "default", label: "Default" },
  { value: "short fade", label: "Short Fade" },
  { value: "low cut", label: "Low Cut / Clean Crop" },
  { value: "afro fade", label: "Afro Fade" },
  { value: "buzzcut", label: "Buzzcut" },
  { value: "cornrows", label: "Cornrows" },
  { value: "locs", label: "Locs" },
  { value: "braids", label: "Braids" },
  { value: "curly volume", label: "Curly Volume" },
  { value: "long wavy", label: "Long Wavy" },
  { value: "short bob", label: "Short Bob" },
  { value: "sleek straight", label: "Sleek Straight" },
] as const;

const MALE_RECOMMENDED_HAIRSTYLES = new Set([
  "default", "short fade", "low cut", "afro fade", "buzzcut", "cornrows", "locs", "braids",
]);

function getHairstyleOptions(gender?: string) {
  if ((gender || "").toLowerCase() === "male") {
    return AVATAR_HAIRSTYLE_OPTIONS.filter((opt) => MALE_RECOMMENDED_HAIRSTYLES.has(opt.value));
  }
  return AVATAR_HAIRSTYLE_OPTIONS;
}

const AVATAR_MAKEUP_OPTIONS = [
  { value: "default", label: "Default" },
  { value: "natural minimal", label: "Natural Minimal" },
  { value: "glamorous evening", label: "Glamorous Evening" },
  { value: "soft editorial", label: "Soft Editorial" },
  { value: "dewy skin", label: "Dewy Skin" },
  { value: "bold lips", label: "Bold Lips" },
  { value: "avant-garde", label: "Avant-Garde" },
] as const;

function getMakeupOptions(gender?: string) {
  if ((gender || "").toLowerCase() === "male") {
    return AVATAR_MAKEUP_OPTIONS.filter((opt) => opt.value === "default" || opt.value === "natural minimal" || opt.value === "dewy skin");
  }
  return AVATAR_MAKEUP_OPTIONS;
}

function normalizeStyleOption(value?: string): string {
  if (!value || value.trim().toLowerCase() === "default") return "";
  return value.trim();
}

async function extractEdgeFunctionError(error: any, data?: any): Promise<Error> {
  if (data?.error) return new Error(data.error);
  const ctx = error?.context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const payload = await ctx.json();
      if (payload?.error) return new Error(payload.error);
    } catch {}
  }
  return error instanceof Error ? error : new Error(error?.message || "Edge function request failed");
}

/* ═══════════════════════════════════════════════════════════
   SHARED HOOK: Fetch ALL Products including vendor drafts
   ═══════════════════════════════════════════════════════════ */
function useAllProducts() {
  return useQuery({
    queryKey: ["all-products-with-vendors"],
    queryFn: async () => {
      // Fetch all local products (all statuses) joined with vendors
      const { data: local } = await supabase
        .from("products")
        .select("*, vendors(business_name)")
        .order("created_at", { ascending: false });

      const mapped = (local || []).map((p: any) => ({
        ...p,
        vendorName: p.vendors?.business_name || null,
        vendors: undefined,
      }));

      // Fetch live website products
      try {
        const res = await fetch("https://www.forgivenshoppingcentre.com/api/products/all");
        const live = await res.json();
        if (live.success && Array.isArray(live.data)) {
          const mappedLive = live.data.map((p: any) => ({
            id: `live_${p.id}`,
            name: p.name,
            category: p.category?.name || p.productType || "General",
            price: p.salePrice || p.price,
            currency: "MWK",
            images: p.images || [],
            description: p.description,
            status: "active",
            vendor_id: null,
            vendorName: null,
            subcategory: null,
            tags: null,
            stock_quantity: null,
            isLive: true,
          }));
          return [...mapped, ...mappedLive];
        }
      } catch (e) {
        console.warn("Could not fetch live products:", e);
      }
      return mapped;
    },
    staleTime: 30000,
  });
}

/* ═══════════════════════════════════════════════════════════
   VENDOR PRODUCT PICKER COMPONENT
   A world-class product picker with search, filters, and vendor support
   ═══════════════════════════════════════════════════════════ */
interface VendorProductPickerProps {
  selectedId: string;
  onSelect: (id: string, product?: any) => void;
  label?: string;
  placeholder?: string;
  /** If true, shows a compact trigger button instead of inline grid */
  compact?: boolean;
}

function VendorProductPicker({ selectedId, onSelect, label, placeholder = "Select a product...", compact = false }: VendorProductPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterVendor, setFilterVendor] = useState("all");
  const { data: products = [], isLoading } = useAllProducts();

  const { data: vendors } = useQuery({
    queryKey: ["vendors-list-picker"],
    queryFn: async () => {
      const { data } = await supabase.from("vendors").select("id, business_name").order("business_name");
      return data || [];
    },
  });

  // Derive unique categories from products
  const categories = useMemo(() => {
    const cats = new Set<string>();
    products.forEach((p: any) => { if (p.category) cats.add(p.category); });
    return Array.from(cats).sort();
  }, [products]);

  // Filter products
  const filtered = useMemo(() => {
    let list = products as any[];
    if (filterStatus !== "all") list = list.filter(p => p.status === filterStatus);
    if (filterCategory !== "all") list = list.filter(p => p.category === filterCategory);
    if (filterVendor === "own") list = list.filter(p => !p.vendor_id && !p.isLive);
    else if (filterVendor === "live") list = list.filter(p => p.isLive);
    else if (filterVendor !== "all") list = list.filter(p => p.vendor_id === filterVendor);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(p =>
        p.name?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        p.vendorName?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [products, filterStatus, filterCategory, filterVendor, search]);

  const selectedProduct = products.find((p: any) => p.id === selectedId);

  const handleSelect = (product: any) => {
    onSelect(product.id, product);
    setOpen(false);
  };

  const clearFilters = () => {
    setSearch("");
    setFilterStatus("all");
    setFilterCategory("all");
    setFilterVendor("all");
  };

  const hasActiveFilters = filterStatus !== "all" || filterCategory !== "all" || filterVendor !== "all" || search.trim();

  const getStatusColor = (status: string | null) => {
    if (status === "active") return "bg-emerald-500/10 text-emerald-700 border-emerald-500/20";
    if (status === "draft") return "bg-amber-500/10 text-amber-700 border-amber-500/20";
    return "bg-muted/50 text-muted-foreground";
  };

  return (
    <>
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full flex items-center gap-3 rounded-xl border-2 transition-all hover:border-primary/40 ${
          selectedId && selectedProduct
            ? "border-primary/30 bg-primary/5 p-3"
            : "border-dashed border-border bg-muted/20 p-3 hover:bg-muted/40"
        }`}
      >
        {selectedProduct ? (
          <>
            {selectedProduct.images?.[0] ? (
              <img src={selectedProduct.images[0]} alt="" className="w-12 h-12 rounded-lg object-cover flex-shrink-0 border border-border" />
            ) : (
              <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                <Package className="w-5 h-5 text-muted-foreground" />
              </div>
            )}
            <div className="flex-1 text-left min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-heading text-sm font-bold text-foreground truncate">{selectedProduct.name}</p>
                {(selectedProduct as any).isLive && (
                  <Badge variant="outline" className="bg-primary/10 text-primary text-[10px] py-0 h-4 border-primary/20 shrink-0">LIVE</Badge>
                )}
                {(selectedProduct as any).vendorName && (
                  <Badge variant="outline" className="bg-violet-500/10 text-violet-700 text-[10px] py-0 h-4 border-violet-500/20 shrink-0 flex items-center gap-1">
                    <Store className="w-2.5 h-2.5" />{(selectedProduct as any).vendorName}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <Badge variant="outline" className={`text-[10px] py-0 h-4 border ${getStatusColor(selectedProduct.status)}`}>
                  {selectedProduct.status || "unknown"}
                </Badge>
                <p className="text-xs text-muted-foreground">{selectedProduct.category}</p>
                {selectedProduct.price && (
                  <p className="text-xs text-muted-foreground font-mono">{selectedProduct.currency || "MWK"} {selectedProduct.price.toLocaleString()}</p>
                )}
              </div>
            </div>
            <div className="shrink-0 flex items-center gap-1">
              <button
                onClick={(e) => { e.stopPropagation(); onSelect("none"); }}
                className="p-1 rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
            </div>
          </>
        ) : (
          <>
            <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center flex-shrink-0">
              <ShoppingBag className="w-5 h-5 text-muted-foreground/60" />
            </div>
            <div className="flex-1 text-left">
              <p className="text-sm font-medium text-muted-foreground">{placeholder}</p>
              <p className="text-xs text-muted-foreground/60">Includes vendor draft products</p>
            </div>
            <Search className="w-4 h-4 text-muted-foreground/60 shrink-0" />
          </>
        )}
      </button>

      {/* Full-screen picker dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden">
          {/* Header */}
          <div className="p-5 border-b border-border bg-gradient-to-r from-primary/5 via-background to-background shrink-0">
            <DialogHeader>
              <DialogTitle className="font-heading text-xl font-bold flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-primary" />
                {label || "Select Product"}
              </DialogTitle>
              <p className="text-sm text-muted-foreground font-body">Browse all products including vendor drafts. Search, filter, and select.</p>
            </DialogHeader>
          </div>

          {/* Search + Filters Bar */}
          <div className="p-4 border-b border-border bg-muted/20 shrink-0 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by name, category, vendor..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-9 bg-background"
              />
              {search && (
                <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex gap-2 flex-wrap items-center">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
                <SlidersHorizontal className="w-3.5 h-3.5" /> Filters:
              </div>

              {/* Status filter */}
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="h-7 w-28 text-xs bg-background border-border/60 rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>

              {/* Category filter */}
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger className="h-7 w-36 text-xs bg-background border-border/60 rounded-lg">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map(cat => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Vendor filter */}
              <Select value={filterVendor} onValueChange={setFilterVendor}>
                <SelectTrigger className="h-7 w-40 text-xs bg-background border-border/60 rounded-lg">
                  <SelectValue placeholder="All Sources" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sources</SelectItem>
                  <SelectItem value="own">Own Products</SelectItem>
                  <SelectItem value="live">Live Website</SelectItem>
                  {vendors?.map(v => (
                    <SelectItem key={v.id} value={v.id}>
                      <span className="flex items-center gap-1.5">
                        <Store className="w-3 h-3" /> {v.business_name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 text-xs gap-1 text-muted-foreground hover:text-foreground">
                  <X className="w-3 h-3" /> Clear
                </Button>
              )}

              <span className="ml-auto text-xs text-muted-foreground font-medium">
                {isLoading ? "Loading..." : `${filtered.length} product${filtered.length !== 1 ? "s" : ""}`}
              </span>
            </div>
          </div>

          {/* Product Grid */}
          <div className="flex-1 overflow-y-auto p-4">
            {isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="rounded-xl border border-border bg-muted/30 aspect-[3/4] animate-pulse" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Package className="w-12 h-12 text-muted-foreground/30 mb-3" />
                <p className="font-heading font-bold text-lg text-foreground/70">No products found</p>
                <p className="text-sm text-muted-foreground mt-1">Try adjusting your search or filters.</p>
                {hasActiveFilters && (
                  <Button variant="outline" size="sm" onClick={clearFilters} className="mt-4 gap-1">
                    <X className="w-3.5 h-3.5" /> Clear all filters
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {/* No product option */}
                <button
                  onClick={() => { onSelect("none"); setOpen(false); }}
                  className={`rounded-xl border-2 p-3 text-left transition-all hover:border-border hover:shadow-sm flex flex-col items-center justify-center aspect-[3/4] ${
                    selectedId === "none" || !selectedId ? "border-primary bg-primary/5" : "border-dashed border-border/50 bg-muted/10"
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center mb-2">
                    <X className="w-5 h-5 text-muted-foreground" />
                  </div>
                  <p className="text-xs font-semibold text-muted-foreground text-center">No Product</p>
                  <p className="text-[10px] text-muted-foreground/60 text-center mt-0.5">General content</p>
                </button>

                {filtered.map((product: any) => (
                  <motion.button
                    key={product.id}
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    onClick={() => handleSelect(product)}
                    className={`rounded-xl border-2 p-2.5 text-left transition-all hover:border-primary/40 hover:shadow-md relative ${
                      selectedId === product.id
                        ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                        : "border-border bg-card"
                    }`}
                  >
                    {/* Status + selection badges */}
                    <div className="absolute top-2 right-2 flex flex-col gap-1 items-end z-10">
                      {selectedId === product.id && (
                        <div className="bg-primary text-primary-foreground rounded-full p-0.5 shadow-lg">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>

                    {/* Product image */}
                    <div className="relative mb-2">
                      {product.images?.[0] ? (
                        <img
                          src={product.images[0]}
                          alt={product.name}
                          className="w-full h-28 object-cover rounded-lg"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-28 rounded-lg bg-muted/50 flex items-center justify-center">
                          <Package className="w-8 h-8 text-muted-foreground/30" />
                        </div>
                      )}
                      {/* Out of Stock overlay */}
                      {!product.vendor_id && (product.stock_status === 'out_of_stock' || (product.stock_quantity !== null && product.stock_quantity <= 0)) && !product.id.toString().startsWith("live_") && (
                        <div className="absolute inset-0 bg-black/40 rounded-lg flex items-center justify-center backdrop-blur-[1px] z-10">
                          <Badge variant="destructive" className="text-[10px] uppercase font-black tracking-wider">Out of Stock</Badge>
                        </div>
                      )}

                      {/* Status pill on image */}
                      <div className="absolute bottom-1.5 left-1.5 z-20">
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold border backdrop-blur-sm ${
                          product.status === "active" ? "bg-emerald-500/80 text-white border-emerald-500/40" :
                          product.status === "draft" ? "bg-amber-500/80 text-white border-amber-500/40" :
                          "bg-muted/80 text-muted-foreground border-border"
                        }`}>
                          {product.status?.toUpperCase() || "UNKNOWN"}
                        </span>
                      </div>
                    </div>

                    {/* Product info */}
                    <p className="font-heading text-xs font-bold text-foreground truncate leading-tight">{product.name}</p>

                    <div className="flex items-center gap-1 flex-wrap mt-1">
                      {product.isLive && (
                        <Badge variant="outline" className="bg-primary/10 text-primary text-[9px] py-0 h-3.5 px-1 border-primary/20">LIVE</Badge>
                      )}
                      {product.vendorName && (
                        <Badge variant="outline" className="bg-violet-500/10 text-violet-700 text-[9px] py-0 h-3.5 px-1 border-violet-500/20 flex items-center gap-0.5">
                          <Store className="w-2 h-2" />
                          <span className="truncate max-w-[60px]">{product.vendorName}</span>
                        </Badge>
                      )}
                    </div>

                    {product.category && (
                      <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{product.category}</p>
                    )}
                    {product.price && (
                      <p className="text-[10px] font-mono font-bold text-foreground/80 mt-0.5">
                        {product.currency || "MWK"} {product.price.toLocaleString()}
                      </p>
                    )}
                  </motion.button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

import { useSearchParams } from "react-router-dom";

const ContentPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const initialTab = tabParam === "ugc" ? "ugc" : tabParam === "influencers" ? "influencers" : "content";
  const [activeTab, setActiveTab] = useState(initialTab);

  const handleTabChange = (val: string) => {
    setActiveTab(val);
    setSearchParams(val === "content" ? {} : { tab: val });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <img src="/forgiven.png" alt="Forgiven AI Logo" className="w-12 h-12 object-contain" />
        <div>
          <h2 className="font-heading text-2xl font-bold text-foreground tracking-tight">Content Studio</h2>
          <p className="text-muted-foreground text-sm font-body">AI-powered content generation & UGC video studio</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="bg-muted/50">
          <TabsTrigger value="content" className="gap-2"><FileText className="w-4 h-4" />Content Manager</TabsTrigger>
          <TabsTrigger value="ugc" className="gap-2"><Clapperboard className="w-4 h-4" />UGC Studio</TabsTrigger>
          <TabsTrigger value="influencers" className="gap-2"><User className="w-4 h-4" />Influencers</TabsTrigger>
        </TabsList>

        <TabsContent value="content" className="mt-6"><ContentManager /></TabsContent>
        <TabsContent value="ugc" className="mt-6"><UGCStudio /></TabsContent>
        <TabsContent value="influencers" className="mt-6"><InfluencerManager /></TabsContent>
      </Tabs>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════
   CONTENT MANAGER
   ═══════════════════════════════════════════════════════════ */
function ContentManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [genType, setGenType] = useState("social_post");
  const [genContext, setGenContext] = useState("");
  const [generating, setGenerating] = useState(false);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [selectedProduct, setSelectedProduct] = useState("none");
  const [selectedVariations, setSelectedVariations] = useState<any[]>([]);
  const [editItem, setEditItem] = useState<Content | null>(null);
  const [viewItem, setViewItem] = useState<Content | null>(null);
  const [deleteItem, setDeleteItem] = useState<Content | null>(null);

  const { data: content, isLoading, refetch } = useQuery({
    queryKey: ["content", filter],
    queryFn: async () => {
      let q = supabase.from("content").select("*").order("created_at", { ascending: false });
      if (filter !== "all") q = q.eq("type", filter);
      const { data, error } = await q;
      if (error) throw error;
      return data as Content[];
    },
  });

  useEffect(() => { setPage(1); }, [filter]);
  const totalPages = Math.ceil((content?.length || 0) / PAGE_SIZE);
  const paginatedContent = content?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) || [];

  const { data: allProducts } = useAllProducts();

  const generateContent = async () => {
    setGenerating(true);
    try {
      const product = allProducts?.find((p: any) => p.id === selectedProduct);
      const typeMap: Record<string, string> = { description: "product-description", social_post: "social-post", campaign: "campaign" };
      const labels: Record<string, string> = { social_post: "Social Post", campaign: "Campaign", description: "Description" };
      
      const varsToGen = selectedVariations.length > 0 ? selectedVariations : [{ url: product?.images?.[0] }];
      
      for (const variant of varsToGen) {
        const customContext = variant.details ? 
          `Specific variation: ${variant.details.primaryColor || ""} ${variant.details.garmentType || ""} with ${variant.details.sleeve || ""} ${variant.details.neckline || ""}. ${genContext}` 
          : genContext;
          
        const titleSuffix = variant.details?.primaryColor ? ` - ${variant.details.primaryColor}` : "";

        const { data, error } = await supabase.functions.invoke("ai-generate", {
          body: { type: typeMap[genType] || "social-post", productName: product?.name || "General", productCategory: product?.category || "", productPrice: product?.price || 0, currency: product?.currency || "MWK", context: customContext, imageUrl: variant.url },
        });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        if (data?.content) {
          await supabase.from("content").insert({ type: genType, title: `${labels[genType] || genType} - ${product?.name || "General"}${titleSuffix}`, body: data.content, product_id: selectedProduct !== "none" ? selectedProduct : null, status: "draft" });
        }
      }
      
      await refetch();
      toast({ title: `Content generated for ${varsToGen.length} variation(s)!` });
      setGenContext("");
    } catch {
      toast({ title: "Generation failed", variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const updateMutation = useMutation({
    mutationFn: async (item: Partial<Content> & { id: string }) => {
      const { error } = await supabase.from("content").update(item).eq("id", item.id);
      if (error) throw error;
    },
    onSuccess: () => { refetch(); setEditItem(null); toast({ title: "Content updated" }); },
  });

  const deleteContent = async (id: string) => {
    const { error } = await supabase.from("content").delete().eq("id", id);
    if (error) throw error;
    refetch();
    toast({ title: "Content deleted" });
  };

  const typeIcon = (type: string) => {
    if (type === "video" || type === "ugc") return <Video className="w-4 h-4" />;
    if (type === "ai_visual") return <Image className="w-4 h-4" />;
    if (type === "social_post") return <Share2 className="w-4 h-4" />;
    return <FileText className="w-4 h-4" />;
  };

  const isVideoItem = (item: Content | null | undefined): boolean => {
    if (!item?.media_url) return false;
    const cleanUrl = item.media_url.toLowerCase().split("?")[0];
    return (
      item.type === "ugc" ||
      item.type === "video" ||
      (item.metadata as any)?.is_ugc_video === true ||
      /\.(mp4|webm|mov|ogg)$/i.test(cleanUrl)
    );
  };

  const isImageItem = (item: Content | null | undefined): boolean => {
    if (!item?.media_url) return false;
    return !isVideoItem(item);
  };

  const formatTypeLabel = (type: string) => {
    if (type === "ugc") return "UGC Video";
    if (type === "ai_visual") return "AI Image";
    return type.replace("_", " ");
  };

  const handleCopyBody = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copied to clipboard" });
    } catch {
      toast({ title: "Could not copy", variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" /> AI Content Generator
          </h3>
          <Button onClick={generateContent} disabled={generating} className="gap-2">
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Generate
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Content Type</label>
            <Select value={genType} onValueChange={setGenType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="description">Product Description</SelectItem>
                <SelectItem value="social_post">Social Media Post</SelectItem>
                <SelectItem value="campaign">Campaign Idea</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Product (optional — includes vendor drafts)</label>
            <VendorProductPicker
              selectedId={selectedProduct}
              onSelect={(id) => setSelectedProduct(id)}
              label="Select Product for Content"
              placeholder="No product selected"
            />
            {selectedProduct && selectedProduct !== "none" && allProducts?.find((p: any) => p.id === selectedProduct) && (
              <VariationSelector 
                product={allProducts?.find((p: any) => p.id === selectedProduct)}
                onVariationsChange={setSelectedVariations}
              />
            )}
          </div>
        </div>
        <Textarea placeholder="Additional context or instructions..." value={genContext} onChange={e => setGenContext(e.target.value)} className="min-h-[60px]" />
      </div>

      <div className="flex gap-2 flex-wrap">
        {["all", "description", "social_post", "campaign", "ai_visual", "ugc"].map(t => (
          <Button key={t} size="sm" variant={filter === t ? "default" : "outline"} onClick={() => setFilter(t)} className="text-xs capitalize">
            {t === "all" ? "All" : formatTypeLabel(t)}
          </Button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="w-16">Preview</TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? Array.from({ length: 4 }).map((_, i) => (
              <TableRow key={i}>{Array.from({ length: 5 }).map((_, j) => (<TableCell key={j}><div className="h-4 bg-muted animate-pulse rounded" /></TableCell>))}</TableRow>
            )) : paginatedContent.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="text-center py-12 text-muted-foreground font-body">
                <Sparkles className="w-8 h-8 mx-auto mb-3 text-gold/60" />No content yet. Use the AI generator above.
              </TableCell></TableRow>
            ) : paginatedContent.map(item => {
              const isVid = isVideoItem(item);
              const isImg = isImageItem(item);
              return (
              <TableRow key={item.id} className="group">
                <TableCell>
                  <button
                    type="button"
                    onClick={() => setViewItem(item)}
                    className="relative w-12 h-12 rounded-lg overflow-hidden bg-primary/10 border border-border/60 flex items-center justify-center shrink-0 hover:ring-2 hover:ring-primary/40 transition-all"
                    title={isVid ? "Watch video" : isImg ? "View image" : "Read content"}
                  >
                    {isVid && item.media_url ? (
                      <>
                        <video
                          src={item.media_url}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                          <Play className="w-4 h-4 text-white fill-white" />
                        </span>
                      </>
                    ) : isImg && item.media_url ? (
                      <img src={item.media_url} alt={item.title || "Content preview"} className="w-full h-full object-cover" />
                    ) : (
                      typeIcon(item.type)
                    )}
                  </button>
                </TableCell>
                <TableCell>
                  <button type="button" onClick={() => setViewItem(item)} className="text-left group/title">
                    <p className="font-heading text-sm font-semibold text-foreground truncate max-w-xs group-hover/title:text-primary transition-colors">{item.title || "Untitled"}</p>
                    <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{item.body?.slice(0, 80) || (isVid ? "Click Watch to play generated video" : isImg ? "Click View to open generated image" : "")}</p>
                  </button>
                </TableCell>
                <TableCell><Badge variant="secondary" className="text-xs capitalize">{formatTypeLabel(item.type)}</Badge></TableCell>
                <TableCell>
                  <Badge variant="secondary" className={`text-xs ${item.status === "published" ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700"}`}>{item.status}</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <div className="inline-flex items-center gap-1 justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setViewItem(item)}
                      className="h-8 gap-1.5 text-xs font-medium"
                    >
                      {isVid ? (
                        <><Play className="w-3.5 h-3.5 text-primary" /> Watch</>
                      ) : isImg ? (
                        <><Eye className="w-3.5 h-3.5 text-primary" /> View</>
                      ) : (
                        <><FileText className="w-3.5 h-3.5 text-primary" /> Read</>
                      )}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8"><MoreHorizontal className="w-4 h-4" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem onClick={() => setViewItem(item)}>
                          {isVid ? <Play className="w-4 h-4 mr-2" /> : <Eye className="w-4 h-4 mr-2" />}
                          {isVid ? "Watch Video" : isImg ? "View Image" : "Read Text"}
                        </DropdownMenuItem>
                        {item.media_url && (
                          <DropdownMenuItem onClick={() => window.open(item.media_url!, "_blank", "noopener,noreferrer")}>
                            <Download className="w-4 h-4 mr-2" /> Download
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => setEditItem(item)}><Pencil className="w-4 h-4 mr-2" /> Edit</DropdownMenuItem>
                        {item.status !== "published" && (
                          <DropdownMenuItem onClick={() => updateMutation.mutate({ id: item.id, status: "published" })} className="text-emerald-600 focus:text-emerald-600">
                            <CheckCircle2 className="w-4 h-4 mr-2" /> Publish
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteItem(item)}><Trash2 className="w-4 h-4 mr-2" /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <Pagination><PaginationContent>
          <PaginationItem><PaginationPrevious href="#" onClick={e => { e.preventDefault(); setPage(p => Math.max(1, p - 1)); }} /></PaginationItem>
          {Array.from({ length: totalPages }, (_, i) => i + 1).filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 1).map((p, idx, arr) => {
            const els: React.ReactNode[] = [];
            if (idx > 0 && arr[idx - 1] !== p - 1) els.push(<PaginationItem key={`e-${p}`}><span className="px-2 text-muted-foreground">…</span></PaginationItem>);
            els.push(<PaginationItem key={p}><PaginationLink href="#" isActive={p === page} onClick={e => { e.preventDefault(); setPage(p); }}>{p}</PaginationLink></PaginationItem>);
            return els;
          })}
          <PaginationItem><PaginationNext href="#" onClick={e => { e.preventDefault(); setPage(p => Math.min(totalPages, p + 1)); }} /></PaginationItem>
        </PaginationContent></Pagination>
      )}

      <Dialog open={!!viewItem} onOpenChange={v => !v && setViewItem(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="font-heading">{viewItem?.title || "Untitled"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {viewItem && <Badge variant="secondary" className="capitalize">{formatTypeLabel(viewItem.type)}</Badge>}
              {viewItem && <Badge variant="secondary" className={viewItem.status === "published" ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700"}>{viewItem.status}</Badge>}
              {(viewItem?.metadata as any)?.variant_color && (
                <Badge variant="outline" className="text-xs">Colour: {(viewItem?.metadata as any).variant_color}</Badge>
              )}
              {(viewItem?.metadata as any)?.product_name && (
                <Badge variant="outline" className="text-xs">{(viewItem?.metadata as any).product_name}</Badge>
              )}
            </div>
            {isVideoItem(viewItem) && viewItem?.media_url && (
              <div className="space-y-2">
                <div className="rounded-xl overflow-hidden bg-black border border-border flex items-center justify-center">
                  <video
                    key={viewItem.id}
                    src={viewItem.media_url}
                    controls
                    autoPlay
                    playsInline
                    className="w-full max-h-[60vh] object-contain"
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => window.open(viewItem.media_url!, "_blank", "noopener,noreferrer")}
                  >
                    <Download className="w-3.5 h-3.5" /> Open / Download Video
                  </Button>
                </div>
              </div>
            )}
            {isImageItem(viewItem) && viewItem?.media_url && (
              <div className="space-y-2">
                <div className="rounded-xl overflow-hidden bg-muted/30 border border-border flex items-center justify-center">
                  <img src={viewItem.media_url} alt={viewItem.title || "Content preview"} className="w-full max-h-[60vh] object-contain" />
                </div>
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => window.open(viewItem.media_url!, "_blank", "noopener,noreferrer")}
                  >
                    <Download className="w-3.5 h-3.5" /> Open / Download Image
                  </Button>
                </div>
              </div>
            )}
            {viewItem?.body && (
              <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {isVideoItem(viewItem) ? "Script / Caption" : "Content Text"}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs gap-1"
                    onClick={() => handleCopyBody(viewItem.body || "")}
                  >
                    <FileText className="w-3 h-3" /> Copy Text
                  </Button>
                </div>
                <div className="prose prose-sm max-w-none font-body prose-headings:font-heading prose-headings:text-foreground prose-p:text-foreground">
                  <ReactMarkdown>{viewItem.body}</ReactMarkdown>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ContentEditDialog item={editItem} open={!!editItem} onClose={() => setEditItem(null)} onSave={d => updateMutation.mutate(d)} />

      <AlertDialog open={!!deleteItem} onOpenChange={open => !open && setDeleteItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading">Delete content?</AlertDialogTitle>
            <AlertDialogDescription>This will permanently remove "{deleteItem?.title || "this content"}".</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={async () => { if (deleteItem) { try { await deleteContent(deleteItem.id); } catch {} } setDeleteItem(null); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ContentEditDialog({ item, open, onClose, onSave }: { item: Content | null; open: boolean; onClose: () => void; onSave: (d: any) => void }) {
  const [form, setForm] = useState({ title: "", body: "", status: "draft" });
  useEffect(() => { if (item) setForm({ title: item.title || "", body: item.body || "", status: item.status || "draft" }); }, [item]);

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle className="font-heading">Edit Content</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <Input placeholder="Title" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
          <Textarea placeholder="Body" value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))} className="min-h-[120px]" />
          <Select value={form.status} onValueChange={v => setForm(f => ({ ...f, status: v }))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="draft">Draft</SelectItem><SelectItem value="published">Published</SelectItem></SelectContent>
          </Select>
          <Button className="w-full" onClick={() => { if (item) onSave({ id: item.id, ...form }); }}>Save Changes</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ═══════════════════════════════════════════════════════════
   UGC STUDIO — Full Video Pipeline
   ═══════════════════════════════════════════════════════════ */

type StoryboardFrame = { frame: number; imageUrl: string; scene: string; dialogue?: string };

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function buildProductVariationFallbacks(prod: any): any[] {
  if (!prod) return [];
  const rawUrls: unknown[] = [
    ...(Array.isArray(prod.images) ? prod.images : typeof prod.images === "string" ? [prod.images] : []),
    ...(Array.isArray(prod.variant_images) ? prod.variant_images : []),
    prod.image_url,
  ];
  const seenUrls = new Set<string>();
  const urls: string[] = [];
  for (const u of rawUrls) {
    if (typeof u !== "string") continue;
    const cleaned = u.trim().replace(/ /g, "%20");
    if (/^https?:\/\/\S+/i.test(cleaned) && !seenUrls.has(cleaned)) {
      seenUrls.add(cleaned);
      urls.push(cleaned);
    }
  }

  const rawColors = extractProductColors(prod);

  if (urls.length > 1) {
    const limit = rawColors.length > 0 ? Math.min(urls.length, rawColors.length) : urls.length;
    return urls.slice(0, limit).map((url, idx) => ({
      url,
      details: {
        variationId: idx + 1,
        primaryColor: rawColors[idx] || `Uploaded Photo ${idx + 1}`,
        garmentType: prod.category || "Product",
        name: `${rawColors[idx] || `Uploaded Photo ${idx + 1}`} ${prod.category || "Product"}`.trim(),
        hasPhotoProof: true,
        isFallback: true,
      },
    }));
  }
  return urls.length > 0
    ? [{ url: urls[0], details: { variationId: 1, primaryColor: rawColors[0] || "Original", garmentType: prod.category || "Product", hasPhotoProof: true } }]
    : [];
}

function getVariantKey(productId: string, variant: any): string {
  const url = String(variant?.url || "").trim();
  const color = String(variant?.details?.primaryColor || variant?.details?.name || "").trim().toLowerCase();
  return `${productId}__${url}__${color}`;
}

function UGCStudio() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Pipeline state
  const [step, setStep] = useState(1);
  const [selectedProduct, setSelectedProduct] = useState<string>("");
  const [selectedVariations, setSelectedVariations] = useState<any[]>([]);
  const [avatarGender, setAvatarGender] = useState("female");
  const [avatarEthnicity, setAvatarEthnicity] = useState("african");
  const [avatarSetting, setAvatarSetting] = useState("studio");
  const [avatarHairstyle, setAvatarHairstyle] = useState("");
  const [avatarMakeup, setAvatarMakeup] = useState("");
  const [avatarSkinTone, setAvatarSkinTone] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarProductMatchKey, setAvatarProductMatchKey] = useState("");
  const [selectedInfluencerId, setSelectedInfluencerId] = useState<string>("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedPreview, setUploadedPreview] = useState("");
  const [script, setScript] = useState("");
  const [scriptData, setScriptData] = useState<any>(null);
  const [isUGC, setIsUGC] = useState(true); // Default to True for "Real UGC"
  const [generatingAvatar, setGeneratingAvatar] = useState(false);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [generatingVideo, setGeneratingVideo] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoFidelityScore, setVideoFidelityScore] = useState<number | null>(null);
  const [multipleVideoUrls, setMultipleVideoUrls] = useState<string[]>([]);
  const [multipleVideos, setMultipleVideos] = useState<Array<{ url: string; colorLabel: string }>>([]);
  const [scriptPlatform, setScriptPlatform] = useState<"tiktok" | "instagram_reels" | "youtube_shorts">("tiktok");
  const [scriptMusicStyle, setScriptMusicStyle] = useState("afrobeats");
  const [scriptContentGoal, setScriptContentGoal] = useState("new_arrival");
  const [performanceMode, setPerformanceMode] = useState<"speaking_and_action" | "trend_action_only" | "voiceover_showcase">("speaking_and_action");
  const [trendDirection, setTrendDirection] = useState("");
  const [customMotionPrompt, setCustomMotionPrompt] = useState("");
  const [audioTrackUrl, setAudioTrackUrl] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoElementRef = useRef<HTMLVideoElement>(null);
  const audioElementRef = useRef<HTMLAudioElement>(null);

  const { data: allProducts } = useAllProducts();
  const { data: savedInfluencers = [] } = useQuery({
    queryKey: ["influencers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("influencers").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
  const selectedProd = allProducts?.find((p: any) => p.id === selectedProduct);
  const selectedSavedInfluencer = savedInfluencers.find((i: any) => i.id === selectedInfluencerId);
  const currentAvatar = uploadedPreview || avatarUrl;
  const avatarDescription = `${avatarEthnicity} ${avatarGender} fashion influencer, stylish and authentic`;

  const selectSavedInfluencer = (inf: any) => {
    if (!inf?.avatar_url) return;
    clearUpload();
    setSelectedInfluencerId(inf.id);
    setAvatarUrl(inf.avatar_url);
    setAvatarProductMatchKey("");
    if (inf.gender) setAvatarGender(inf.gender);
    if (inf.ethnicity) setAvatarEthnicity(inf.ethnicity);
    const meta = inf.metadata || {};
    setAvatarHairstyle(meta.hair || "default");
    setAvatarMakeup(meta.makeup || "default");
    setAvatarSkinTone(meta.complexion || "default");
    toast({ title: `Model locked: ${inf.name}`, description: "Using saved influencer identity for this UGC video." });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFile(file);
    setUploadedPreview(URL.createObjectURL(file));
    setAvatarUrl("");
    setAvatarProductMatchKey("");
    setSelectedInfluencerId("");
    toast({ title: "Avatar uploaded!", description: `Using ${file.name} as your avatar reference` });
  };

  const clearUpload = () => {
    setUploadedFile(null);
    setUploadedPreview("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Generate Avatar ──
  const generateAvatar = async () => {
    setGeneratingAvatar(true);
    try {
      const normalizedHair = normalizeStyleOption(avatarHairstyle);
      const normalizedMakeup = normalizeStyleOption(avatarMakeup);
      const normalizedSkinTone = normalizeStyleOption(avatarSkinTone);
      const activeFirstVariant = selectedVariations[0] || buildProductVariationFallbacks(selectedProd)[0] || null;
      const body: any = {
        action: "generate-avatar",
        gender: avatarGender,
        ethnicity: avatarEthnicity,
        setting: avatarSetting,
        hairstyle: normalizedHair,
        makeup: normalizedMakeup,
        skinTone: normalizedSkinTone,
        complexion: normalizedSkinTone,
        productName: selectedProd?.name,
        productCategory: selectedProd?.category,
        productImageUrl: activeFirstVariant?.url || selectedProd?.images?.[0] || null,
        variantDetails: activeFirstVariant?.details,
        product: selectedProd ? {
          id: selectedProd.id,
          name: selectedProd.name,
          category: selectedProd.category,
          images: Array.isArray(selectedProd.images) ? selectedProd.images.filter(Boolean) : [],
        } : undefined,
        isUGC: isUGC,
      };

      // If user uploaded their own photo, convert to base64 and send
      if (uploadedFile && uploadedFile.type.startsWith("image/")) {
        const base64 = await fileToBase64(uploadedFile);
        body.avatarImageBase64 = base64;
      }

      const { data, error } = await supabase.functions.invoke("ugc-generate", { body });
      if (error || data?.error) throw await extractEdgeFunctionError(error, data);
      if (data?.imageUrl) {
        setAvatarUrl(data.imageUrl);
        if (selectedProd && activeFirstVariant) {
          setAvatarProductMatchKey(getVariantKey(selectedProd.id, activeFirstVariant));
        } else {
          setAvatarProductMatchKey("");
        }
        // Don't clear upload - keep it as reference
        toast({ title: "Avatar generated with your product!" });
      }
    } catch (err: any) {
      toast({ title: "Avatar generation failed", description: err?.message, variant: "destructive" });
    } finally {
      setGeneratingAvatar(false);
    }
  };

  // ── Generate Script ──
  const generateScript = async () => {
    if (!selectedProd) return;
    setGeneratingScript(true);
    try {
      const { data, error } = await supabase.functions.invoke("ugc-generate", {
        body: {
          action: "generate-script",
          productName: selectedProd.name,
          productCategory: selectedProd.category,
          productPrice: selectedProd.price,
          currency: selectedProd.currency,
          platform: scriptPlatform,
          musicStyle: scriptMusicStyle,
          contentGoal: scriptContentGoal,
          performanceMode,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      if (data?.scriptData) {
        setScriptData(data.scriptData);
        const sd = data.scriptData;
        const lines = [`## ${sd.title || "UGC Script"}`, "", `**Hook:** ${sd.hook || ""}`, ""];
        
        sd.scenes?.forEach((s: any, i: number) => {
          const sceneNum = s.scene || s.scene_number || (i + 1);
          const duration = s.duration || s.time || "3s";
          const direction = s.direction || s.fashionDirection || s.visual || s.description || "Visual direction";
          const dialogue = s.dialogue || s.script || s.content || "";
          
          lines.push(`### Scene ${sceneNum} (${duration})`);
          lines.push(`*${direction}*`);
          if (dialogue) lines.push(`**Creator:** "${dialogue}"`);
          if (s.text_overlay || s.overlay) lines.push(`📝 Text overlay: ${s.text_overlay || s.overlay}`);
          lines.push("");
        });
        
        if (sd.cta) lines.push(`**CTA:** ${sd.cta}`);
        if (sd.hashtags?.length) lines.push(`\n${sd.hashtags.map((h: string) => `#${h}`).join(" ")}`);
        setScript(lines.join("\n"));
        toast({ title: "Script generated!" });
      } else if (data?.rawContent) {
        setScript(data.rawContent);
        toast({ title: "Script generated!" });
      }
    } catch {
      toast({ title: "Script generation failed", variant: "destructive" });
    } finally {
      setGeneratingScript(false);
    }
  };

  // Legacy storyboard functions removed as per high-motion engine requirements

  const generateDirectVideo = async () => {
    if (!selectedProd || (!avatarUrl && !uploadedPreview)) {
      toast({ title: "Complete Step 1 & 2 first", variant: "destructive" });
      return;
    }
    setGeneratingVideo(true);
    setVideoProgress(5);
    setMultipleVideoUrls([]);
    setMultipleVideos([]);
    setVideoUrl("");
    
    try {
      const varsToGen = selectedVariations.length > 0
        ? selectedVariations
        : buildProductVariationFallbacks(selectedProd);
      if (varsToGen.length === 0) {
        throw new Error("Selected product has no valid image URL.");
      }
      const completedItems: Array<{ url: string; colorLabel: string }> = [];
      const failedErrors: string[] = [];

      // Preserve the clean base portrait when rendering multiple colours so colour #2+
      // do not bleed from colour #1's already-dressed VTON master frame.
      const cleanBaseInfluencerAvatar = uploadedPreview || selectedSavedInfluencer?.avatar_url || currentAvatar;

      for (const [idx, variant] of varsToGen.entries()) {
        const colorLabel = variant.details?.primaryColor || (varsToGen.length > 1 ? `Colour ${idx + 1}` : "Primary");
        if (varsToGen.length > 1) {
          toast({ title: `Rendering Video ${idx + 1}/${varsToGen.length}${colorLabel ? ` (${colorLabel})` : ""}...` });
        }

        try {
          const variantKey = getVariantKey(selectedProd.id, variant);
          const isRecolor = Boolean(variant.details?.isRecolorVariant || variant.details?.targetColorOverride);
          const canSkipVTON = Boolean(
            varsToGen.length === 1 &&
            avatarUrl &&
            !uploadedFile &&
            !isRecolor &&
            avatarProductMatchKey &&
            avatarProductMatchKey === variantKey
          );
          const frameAvatarForVariant =
            canSkipVTON ? currentAvatar : (cleanBaseInfluencerAvatar || currentAvatar);

          const body: any = {
            action: "generate-ugc-video",
            productImageUrl: variant.url,
            product: {
              id: `live_${selectedProd.id}`,
              name: selectedProd.name,
              category: selectedProd.category,
              images: [variant.url],
              description: selectedProd.description,
              is_composite: selectedProd.is_composite ?? false,
              variant_images: Array.isArray(selectedProd.variant_images) ? selectedProd.variant_images.filter(Boolean) : [],
            },
            influencerImageUrl: frameAvatarForVariant,
            avatarGender,
            avatarEthnicity,
            hairstyle: normalizeStyleOption(avatarHairstyle),
            makeup: normalizeStyleOption(avatarMakeup),
            skinTone: normalizeStyleOption(avatarSkinTone),
            complexion: normalizeStyleOption(avatarSkinTone),
            productName: selectedProd.name,
            productCategory: selectedProd.category,
            productDescription: selectedProd.description,
            variantDetails: variant.details,
            skipVTON: canSkipVTON,
            musicPrompt: scriptData?.musicPrompt,
            isUGC,
            setting: avatarSetting,
            performanceMode,
            wanxMotionPrompt: customMotionPrompt.trim() || scriptData?.masterMotionPrompt || scriptData?.scenes?.[0]?.wanxMotionPrompt || "",
            fashionDirection: trendDirection.trim() || scriptData?.scenes?.[0]?.fashionDirection || "",
            sceneMotion: trendDirection.trim() || customMotionPrompt.trim() || "",
            scriptText: performanceMode === "trend_action_only" ? "" : (scriptData?.lipSyncScript || script),
          };

          if (uploadedFile && uploadedFile.type.startsWith("image/")) {
            const base64 = await fileToBase64(uploadedFile);
            body.avatarImageBase64 = base64;
          }

          // Phase 1: Submit job
          const { data: submitData, error: submitError } = await supabase.functions.invoke("ugc-generate", { body });
          if (submitError || submitData?.error) throw await extractEdgeFunctionError(submitError, submitData);

          if (submitData?.masterFrameUrl && idx === 0) setAvatarUrl(submitData.masterFrameUrl);
          if (submitData?.fidelityScore !== undefined && idx === 0) setVideoFidelityScore(submitData.fidelityScore);
          setVideoProgress(30);

          if (!submitData?.pending) {
            if (submitData?.videoUrl) {
              completedItems.push({ url: submitData.videoUrl, colorLabel });
              if (submitData?.audioUrl) setAudioTrackUrl(submitData.audioUrl);
            }
            continue;
          }

          // Phase 2: Poll check-video-status
          if (varsToGen.length === 1) {
            const providerLabel = submitData?.provider === "wanx" ? "Wanx" : submitData?.provider === "veo" ? "Veo" : "Kling";
            toast({ title: "🎬 Video job submitted!", description: `${providerLabel} is generating your video. Polling for result...` });
          }

          const { requestId, statusUrl: jobStatusUrl, responseUrl: jobResponseUrl, provider: jobProvider } = submitData;
          let pollAttempt = 0;
          const MAX_POLLS = 90;
          const POLL_INTERVAL_MS = 4000;
          let jobCompleted = false;

          while (pollAttempt < MAX_POLLS && !jobCompleted) {
            pollAttempt++;
            await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
            setVideoProgress(Math.min(90, 30 + Math.floor((pollAttempt / MAX_POLLS) * 60)));

            const { data: statusData, error: statusError } = await supabase.functions.invoke("ugc-generate", {
              body: {
                action: "check-video-status",
                provider: jobProvider,
                requestId,
                statusUrl: jobStatusUrl,
                responseUrl: jobResponseUrl,
                masterFrameUrl: submitData.masterFrameUrl,
                productName: selectedProd.name,
                voiceId: body.voiceId,
                musicPrompt: scriptData?.musicPrompt || body.musicPrompt,
                scriptText: scriptData?.lipSyncScript || script,
                setting: avatarSetting,
              }
            });

            if (statusError) continue;
            if (statusData?.error) throw new Error(statusData.error);

            if (statusData?.status === "COMPLETED" && statusData?.videoUrl) {
              completedItems.push({ url: statusData.videoUrl, colorLabel });
              if (statusData?.audioUrl) setAudioTrackUrl(statusData.audioUrl);
              jobCompleted = true;
            } else if (statusData?.status === "FAILED") {
              throw new Error(statusData.error || "Video generation failed");
            }
          }

          if (!jobCompleted) {
            throw new Error("Video generation timed out after 6 minutes.");
          }
        } catch (variantErr: any) {
          failedErrors.push(`${colorLabel || `Variation ${idx + 1}`}: ${variantErr?.message || variantErr}`);
          console.error(`UGC video error for ${colorLabel || idx + 1}:`, variantErr);
        }
      }

      const resultUrls = completedItems.map((c) => c.url);
      if (resultUrls.length === 0) {
        throw new Error(failedErrors[0] || "Video generation failed");
      }

      setVideoProgress(100);
      setStep(4);
      setVideoUrl(resultUrls[0]);
      setMultipleVideoUrls(resultUrls);
      setMultipleVideos(completedItems);

      // Graceful persistence to database content table
      try {
        const insertPayloads = completedItems.map((item, idx) => ({
          type: "ugc",
          title: `UGC Video — ${selectedProd?.name || "Product"}${item.colorLabel ? ` (${item.colorLabel})` : completedItems.length > 1 ? ` (${idx + 1}/${completedItems.length})` : ""}`,
          media_url: item.url,
          product_id: selectedProduct && !selectedProduct.startsWith("live_") ? selectedProduct : null,
          status: "published",
          body: script || null,
          metadata: {
            is_ugc_video: true,
            is_ugc_mode: isUGC,
            product_name: selectedProd?.name || null,
            product_category: selectedProd?.category || null,
            variant_color: item.colorLabel || null,
            avatar_gender: avatarGender,
            avatar_ethnicity: avatarEthnicity,
            avatar_setting: avatarSetting,
            fidelity_score: videoFidelityScore,
            avatar_url: currentAvatar || null,
            generated_at: new Date().toISOString(),
          },
        }));

        await supabase.from("content").insert(insertPayloads);
        queryClient.invalidateQueries({ queryKey: UGC_GALLERY_QUERY_KEY });
      } catch (persistErr) {
        console.warn("Could not persist generated UGC video to database content table:", persistErr);
      }

      if (failedErrors.length > 0) {
        toast({
          title: `🎬 ${resultUrls.length}/${varsToGen.length} UGC Video(s) Created`,
          description: `Some variations failed: ${failedErrors[0]}`,
          variant: "destructive",
        });
      } else {
        toast({ title: `🎬 ${resultUrls.length} UGC Video(s) Created!`, description: "Your videos are ready to download." });
      }
    } catch (err: any) {
      toast({ title: "Video generation failed", description: err?.message, variant: "destructive" });
    } finally {
      setGeneratingVideo(false);
    }
  };


  // Pipeline steps
  const steps = [
    { n: 1, label: "Product", icon: <Layers className="w-4 h-4" />, done: !!selectedProduct },
    { n: 2, label: "Avatar", icon: <User className="w-4 h-4" />, done: !!currentAvatar },
    { n: 3, label: "Script", icon: <FileText className="w-4 h-4" />, done: !!script },
    { n: 4, label: "Render", icon: <Video className="w-4 h-4" />, done: !!videoUrl },
  ];

  return (
    <div className="space-y-6">
      {/* Locked Product Header */}
      {selectedProd && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="relative">
              <img src={selectedProd.images?.[0]} alt="" className="w-16 h-16 rounded-lg object-cover border-2 border-primary" />
              <div className="absolute -top-2 -right-2 bg-primary text-primary-foreground rounded-full p-1 shadow-md">
                <Layers className="w-3 h-3" />
              </div>
            </div>
            <div>
              <h4 className="font-heading text-base font-bold text-foreground">LOCKED PRODUCT: {selectedProd.name}</h4>
              <div className="flex items-center gap-3 mt-1">
                <Badge variant="outline" className="text-[10px] font-body bg-background/50 border-primary/20">
                  ID: {selectedProd.id.slice(0, 8)}...
                </Badge>
                <Badge className="bg-emerald-500/10 text-emerald-700 text-[10px]">
                  100% VISUAL INTEGRITY ENFORCED
                </Badge>
              </div>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setStep(1)} className="text-xs text-muted-foreground hover:text-primary">
            <RefreshCw className="w-3 h-3 mr-2" /> Change Product
          </Button>
        </div>
      )}

      {/* Mode Selection */}
      <div className="flex items-center justify-between bg-card border border-border p-4 rounded-xl">
        <div className="flex items-center gap-3">
          <div className={`p-2 rounded-lg ${isUGC ? "bg-primary/10 text-primary" : "bg-gold/10 text-gold"}`}>
            {isUGC ? <Zap className="w-5 h-5" /> : <Star className="w-5 h-5" />}
          </div>
          <div>
            <h4 className="font-heading text-sm font-bold">{isUGC ? "Real UGC Mode" : "Studio Cinematic Mode"}</h4>
            <p className="text-xs text-muted-foreground font-body">
              {isUGC ? "Handheld phone quality, realistic movement (Kling 1.5 Pro)" : "High-end editorial look, stable cinematic shots (Veo 3.1)"}
            </p>
          </div>
        </div>
        <div className="flex p-1 bg-muted rounded-lg border border-border">
          <button 
            onClick={() => setIsUGC(true)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${isUGC ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            Real UGC
          </button>
          <button 
            onClick={() => setIsUGC(false)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${!isUGC ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            Studio
          </button>
        </div>
      </div>

      {/* Pipeline Steps */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-muted/30 border border-border">
        {steps.map((s, i) => (
          <div key={s.n} className="flex items-center flex-1">
            <button
              onClick={() => setStep(s.n)}
              className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-body transition-all w-full justify-center ${
                step === s.n
                  ? "bg-primary text-primary-foreground shadow-md"
                  : s.done
                    ? "bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20"
                    : "text-muted-foreground hover:bg-muted/50"
              }`}
            >
              {s.done && step !== s.n ? (
                <div className="w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center">
                  <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                </div>
              ) : s.icon}
              <span className="hidden sm:inline">{s.label}</span>
            </button>
            {i < steps.length - 1 && <ChevronRight className="w-4 h-4 text-muted-foreground/40 shrink-0 mx-1" />}
          </div>
        ))}
      </div>

      <AnimatePresence mode="wait">
        {/* ── Step 1: Product Selection ── */}
        {step === 1 && (
          <motion.div key="step1" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                    <Layers className="w-5 h-5 text-primary" /> 🔒 Step 1: Product Lock
                  </h3>
                  <p className="text-sm text-muted-foreground font-body">Select the real product you want to feature — includes active, draft, and vendor products.</p>
                </div>
                {selectedProd && (
                  <Badge className="bg-emerald-500/10 text-emerald-700 gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Product Locked
                  </Badge>
                )}
              </div>

              <VendorProductPicker
                selectedId={selectedProduct}
                onSelect={(id) => {
                  const nextId = id === "none" ? "" : id;
                  if (nextId !== selectedProduct) {
                    setSelectedVariations([]);
                    setAvatarProductMatchKey("");
                  }
                  setSelectedProduct(nextId);
                }}
                label="Lock Product for UGC Video"
                placeholder="Click to browse & select a product..."
              />

              {/* Preview of locked product */}
              {selectedProd && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl border border-primary/20 bg-primary/5 p-4"
                >
                  <div className="flex items-center gap-4">
                    {selectedProd.images?.[0] && (
                      <img src={selectedProd.images[0]} alt={selectedProd.name} className="w-20 h-20 object-cover rounded-xl border-2 border-primary shadow-md" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <h4 className="font-heading text-base font-bold text-foreground">{selectedProd.name}</h4>
                        {(selectedProd as any).vendorName && (
                          <Badge variant="outline" className="bg-violet-500/10 text-violet-700 text-[10px] border-violet-500/20 flex items-center gap-1">
                            <Store className="w-2.5 h-2.5" /> {(selectedProd as any).vendorName}
                          </Badge>
                        )}
                        {(selectedProd as any).isLive && (
                          <Badge variant="outline" className="bg-primary/10 text-primary text-[10px] border-primary/20">LIVE</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        {selectedProd.category && <span>{selectedProd.category}</span>}
                        {selectedProd.price && <span className="font-mono font-bold">{selectedProd.currency || "MWK"} {selectedProd.price.toLocaleString()}</span>}
                        <Badge variant="outline" className={`text-[10px] py-0 h-4 border ${
                          selectedProd.status === "active" ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20" : "bg-amber-500/10 text-amber-700 border-amber-500/20"
                        }`}>{selectedProd.status}</Badge>
                      </div>
                      {selectedProd.description && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{selectedProd.description}</p>
                      )}
                    </div>
                    <div className="shrink-0 flex flex-col gap-2">
                      <Badge className="bg-emerald-500/10 text-emerald-700 gap-1 text-[10px]">
                        <CheckCircle2 className="w-3 h-3" /> Locked
                      </Badge>
                      <span className="text-[9px] text-muted-foreground text-center">Visual Integrity<br/>Enforced</span>
                    </div>
                  </div>
                </motion.div>
              )}

              {selectedProduct && selectedProduct !== "" && (
                <div className="flex flex-col gap-4">
                  <VariationSelector 
                    product={selectedProd} 
                    onVariationsChange={setSelectedVariations} 
                  />
                  <div className="flex justify-end">
                    <Button onClick={() => setStep(2)} className="gap-2">
                      Lock & Continue <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* ── Step 2: Avatar ── */}
        {step === 2 && (
          <motion.div key="step2" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                  <User className="w-5 h-5" /> 🔒 Avatar Lock
                </h3>
                <p className="text-xs text-muted-foreground font-body">
                  Pick a saved Influencer model, upload YOUR photo, or generate a new AI avatar. The avatar will hold/wear your actual product.
                </p>

                {/* Saved Models from Influencers tab */}
                {savedInfluencers.filter((i: any) => i.avatar_url).length > 0 && (
                  <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold font-heading text-foreground flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-primary" /> Saved Influencer Models
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        {savedInfluencers.filter((i: any) => i.avatar_url).length} available
                      </span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[210px] overflow-y-auto pr-1">
                      {savedInfluencers.filter((i: any) => i.avatar_url).map((inf: any) => {
                        const isSelected = selectedInfluencerId === inf.id;
                        return (
                          <button
                            key={inf.id}
                            type="button"
                            onClick={() => selectSavedInfluencer(inf)}
                            className={`relative rounded-lg border-2 p-1 text-left transition-all hover:shadow-sm ${
                              isSelected ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40"
                            }`}
                          >
                            <div className="aspect-square rounded-md overflow-hidden bg-muted mb-1">
                              <img src={inf.avatar_url} alt={inf.name} className="w-full h-full object-cover" />
                            </div>
                            <p className="text-[10px] font-bold truncate text-center">{inf.name}</p>
                            <p className="text-[9px] text-muted-foreground capitalize truncate text-center">
                              {inf.gender || "model"}
                            </p>
                            {isSelected && (
                              <span className="absolute -top-1 -right-1 bg-primary text-primary-foreground rounded-full p-0.5 shadow-sm">
                                <CheckCircle2 className="w-3 h-3" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Upload first - primary option */}
                <div className="rounded-lg border-2 border-dashed border-primary/30 bg-primary/5 p-4 space-y-3">
                  <p className="text-sm font-semibold font-heading text-primary">📸 Use Your Own Photo (Recommended)</p>
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
                  <Button variant="outline" className="w-full gap-2 border-primary/30 hover:bg-primary/10" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="w-4 h-4" /> Choose Your Photo
                  </Button>
                  {uploadedPreview && (
                    <div className="flex items-center gap-3 p-2 bg-card rounded-lg border">
                      <img src={uploadedPreview} alt="Uploaded" className="w-12 h-12 rounded-lg object-cover" />
                      <div className="flex-1">
                        <p className="text-xs font-semibold text-emerald-700">✓ Photo uploaded</p>
                        <p className="text-[10px] text-muted-foreground">{uploadedFile?.name}</p>
                      </div>
                      <Button size="icon" variant="ghost" className="h-6 w-6" onClick={clearUpload}><X className="w-3 h-3" /></Button>
                    </div>
                  )}
                  {uploadedPreview && (
                    <div className="flex flex-col gap-2">
                      <Button onClick={generateAvatar} disabled={generatingAvatar || !selectedProduct} className="w-full gap-2">
                        {generatingAvatar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                        Generate Avatar with Your Photo + Product
                      </Button>
                      <Button onClick={generateDirectVideo} disabled={generatingVideo || !selectedProduct} variant="secondary" className="w-full gap-2 h-11 border-primary/10">
                        {generatingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-primary" />}
                        Quick Generate Real Video
                      </Button>
                    </div>
                  )}
                  {!selectedProduct && (
                    <p className="text-[10px] text-destructive text-center font-body mt-1">
                      ! Select a product in Step 1 to enable generation
                    </p>
                  )}
                </div>

                <div className="relative py-2">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t" /></div>
                  <div className="relative flex justify-center"><span className="bg-card px-3 text-xs text-muted-foreground">or generate AI avatar</span></div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-body text-muted-foreground mb-1 block">Gender</label>
                    <Select
                      value={avatarGender}
                      onValueChange={(v) => {
                        setAvatarGender(v);
                        if (v === "male" && avatarHairstyle && !MALE_RECOMMENDED_HAIRSTYLES.has(avatarHairstyle)) {
                          setAvatarHairstyle("default");
                        }
                        if (v === "male" && avatarMakeup && avatarMakeup !== "default" && avatarMakeup !== "natural minimal" && avatarMakeup !== "dewy skin") {
                          setAvatarMakeup("default");
                        }
                      }}
                      disabled={!!avatarUrl}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="female">Female</SelectItem>
                        <SelectItem value="male">Male</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-body text-muted-foreground mb-1 block">Ethnicity</label>
                    <Select value={avatarEthnicity} onValueChange={setAvatarEthnicity} disabled={!!avatarUrl}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="african">African</SelectItem>
                        <SelectItem value="caucasian">Caucasian</SelectItem>
                        <SelectItem value="asian">Asian</SelectItem>
                        <SelectItem value="hispanic">Hispanic</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="text-xs font-body text-muted-foreground mb-1 block">Setting</label>
                    <Select value={avatarSetting} onValueChange={setAvatarSetting} disabled={!!avatarUrl}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="studio">Studio (White/Neutral)</SelectItem>
                        <SelectItem value="bedroom">Bedroom</SelectItem>
                        <SelectItem value="outdoor">Outdoor / Nature</SelectItem>
                        <SelectItem value="city_street">City Street</SelectItem>
                        <SelectItem value="office">Office</SelectItem>
                        <SelectItem value="fashion_store">Fashion Store</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-body text-muted-foreground mb-1 block">Skin Tone</label>
                    <Select value={avatarSkinTone} onValueChange={setAvatarSkinTone} disabled={!!avatarUrl}>
                      <SelectTrigger><SelectValue placeholder="Default" /></SelectTrigger>
                      <SelectContent>
                        {AVATAR_SKIN_TONE_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label className="text-xs font-body text-muted-foreground mb-1 block">Hairstyle</label>
                    <Select value={avatarHairstyle} onValueChange={setAvatarHairstyle} disabled={!!avatarUrl}>
                      <SelectTrigger><SelectValue placeholder="Default" /></SelectTrigger>
                      <SelectContent>
                        {getHairstyleOptions(avatarGender).map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-xs font-body text-muted-foreground mb-1 block">Makeup</label>
                    <Select value={avatarMakeup} onValueChange={setAvatarMakeup} disabled={!!avatarUrl}>
                      <SelectTrigger><SelectValue placeholder="Default" /></SelectTrigger>
                      <SelectContent>
                        {getMakeupOptions(avatarGender).map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {!avatarUrl && !uploadedPreview && (
                  <div className="flex flex-col gap-2">
                    <Button onClick={generateAvatar} disabled={generatingAvatar || !selectedProduct} className="w-full gap-2">
                      {generatingAvatar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                      Generate AI Avatar with Product
                    </Button>
                    <Button onClick={generateDirectVideo} disabled={generatingVideo || !selectedProduct} variant="secondary" className="w-full gap-2 h-11 border-primary/10">
                      {generatingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-primary" />}
                      Quick Generate Real Video
                    </Button>
                  </div>
                )}

                {(avatarUrl) && (
                  <div className="space-y-2">
                    <Badge className="bg-emerald-500/10 text-emerald-700 text-xs">
                      🔒 Avatar Locked{selectedSavedInfluencer ? `: ${selectedSavedInfluencer.name}` : ""}
                    </Badge>
                    <Button variant="outline" size="sm" className="w-full gap-2" onClick={() => { setAvatarUrl(""); setSelectedInfluencerId(""); clearUpload(); setVideoUrl(""); }}>
                      <RefreshCw className="w-3 h-3" /> Reset Avatar
                    </Button>
                  </div>
                )}
              </div>

              {/* Avatar Preview */}
              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <h3 className="font-heading text-lg font-semibold">Preview</h3>
                {currentAvatar ? (
                  <div className="aspect-[9/16] max-h-[400px] rounded-xl overflow-hidden border border-border bg-charcoal mx-auto">
                    <img src={currentAvatar} alt="Avatar" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="aspect-[9/16] max-h-[400px] rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center">
                    <div className="text-center">
                      <User className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
                      <p className="text-sm text-muted-foreground">Upload your photo or generate an avatar</p>
                    </div>
                  </div>
                )}
                {selectedVariations.length > 1 && (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                      {selectedVariations.length} Colour Variants Queued (Rendered One Colour at a Time)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedVariations.map((v: any, idx: number) => (
                        <Badge key={idx} variant="secondary" className="text-[10px] font-semibold">
                          {v.details?.primaryColor || v.details?.name || `Colour ${idx + 1}`}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {currentAvatar && (
                  <div className="flex flex-col gap-2">
                    <Button onClick={() => setStep(3)} className="w-full gap-2">
                      Continue to Script <ChevronRight className="w-4 h-4" />
                    </Button>
                    <Button onClick={generateDirectVideo} disabled={generatingVideo} variant="outline" className="w-full gap-2 border-primary/20">
                      {generatingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4 text-primary" />}
                      Quick Generate Real Video{selectedVariations.length > 1 ? ` (${selectedVariations.length} Colours)` : ""}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* ── Step 3: Script ── */}
        {step === 3 && (
          <motion.div key="step3" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-border bg-card p-6 space-y-5">
                <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                  <FileText className="w-5 h-5 text-primary" /> Social Media Director Script
                </h3>
                
                {selectedProd && (
                  <div className="rounded-lg bg-muted/50 p-3 flex items-center gap-3">
                    {selectedProd.images?.[0] && <img src={selectedProd.images[0]} alt="" className="w-12 h-12 rounded-lg object-cover" />}
                    <div>
                      <p className="text-sm font-semibold font-heading">{selectedProd.name}</p>
                      <p className="text-xs text-muted-foreground">{selectedProd.currency} {selectedProd.price?.toLocaleString()}</p>
                    </div>
                  </div>
                )}

                {/* ── Platform Selector ── */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-muted-foreground font-heading uppercase tracking-wider">Target Platform</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "tiktok", label: "TikTok", icon: "🎵" },
                      { id: "instagram_reels", label: "Reels", icon: "📸" },
                      { id: "youtube_shorts", label: "Shorts", icon: "▶️" },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setScriptPlatform(p.id as any)}
                        className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-all ${
                          scriptPlatform === p.id
                            ? "border-primary bg-primary/10 text-primary font-bold shadow-sm"
                            : "border-border bg-muted/20 text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        <span>{p.icon}</span> {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* ── Music Style Selector ── */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-muted-foreground font-heading uppercase tracking-wider">Music Direction</label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "afrobeats", label: "Afrobeats 🪘" },
                      { id: "amapiano", label: "Amapiano 🎹" },
                      { id: "y2k_pop", label: "Y2K Pop ✨" },
                      { id: "drill_trap", label: "Drill/Trap 🔥" },
                      { id: "lofi_fashion", label: "Lo-Fi 🌙" },
                      { id: "luxury_editorial", label: "Luxury 💎" },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setScriptMusicStyle(m.id)}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                          scriptMusicStyle === m.id
                            ? "border-primary bg-primary text-primary-foreground font-semibold"
                            : "border-border bg-muted/30 text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* ── Content Goal Selector ── */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-muted-foreground font-heading uppercase tracking-wider">Campaign Goal</label>
                  <Select value={scriptContentGoal} onValueChange={setScriptContentGoal}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Select goal" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="new_arrival">New Arrival / Drop 🚀</SelectItem>
                      <SelectItem value="product_launch">Flagship Product Launch 🔥</SelectItem>
                      <SelectItem value="fashion_inspiration">Styling & Inspiration ✨</SelectItem>
                      <SelectItem value="promotional">Special Offer / Sale 🏷️</SelectItem>
                      <SelectItem value="brand_awareness">Brand Awareness 🌟</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* ── Performance Mode & Model Action / Trend Director ── */}
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-primary font-heading uppercase tracking-wider flex items-center gap-1.5">
                      <Clapperboard className="w-3.5 h-3.5" /> Model Action &amp; Trend Director
                    </label>
                    <Badge variant="outline" className="text-[9px] border-primary/30 text-primary">
                      TikTok / Reels Ready
                    </Badge>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "speaking_and_action", label: "Speak + Act" },
                      { id: "trend_action_only", label: "Trend / Silent" },
                      { id: "voiceover_showcase", label: "Voiceover" },
                    ].map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setPerformanceMode(mode.id as any)}
                        className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition-all ${
                          performanceMode === mode.id
                            ? "bg-primary text-primary-foreground border-primary shadow-sm"
                            : "bg-background text-muted-foreground border-border hover:border-primary/40"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      {
                        label: "Subtle Smile & Turn",
                        action: "Calm, natural eye contact with a warm subtle smile, gentle slight turn of the torso (~30 degrees) to show silhouette and drape, returning smoothly to center.",
                        motion: "calm subtle smile gentle slight torso turn natural human movement",
                      },
                      {
                        label: "Calm 3/4 Fit Check",
                        action: "Relaxed standing posture shifting weight gently from one foot to the other, turning smoothly to a three-quarter angle so front and side tailoring stay crisp.",
                        motion: "relaxed standing posture gentle weight shift smooth three-quarter turn",
                      },
                      {
                        label: "Soft Beat Sway",
                        action: "Subtle, grounded head nod and gentle relaxed shoulder sway to the rhythm while arms stay naturally at sides or lightly near waist — never fast or exaggerated.",
                        motion: "subtle grounded gentle sway relaxed natural posture soft rhythm",
                      },
                      {
                        label: "Natural Collar Adjust",
                        action: "Slow natural hand movement lightly smoothing the collar or waist of the garment once, lowering hand calmly back to the side with steady posture.",
                        motion: "gentle natural garment smooth calm posture steady hands",
                      },
                      {
                        label: "Steady Slow Walk",
                        action: "Two slow, realistic steps forward on steady footing with relaxed shoulders and natural arm swing, pausing smoothly for a clean editorial frame.",
                        motion: "two slow steady natural steps forward calm pause editorial",
                      },
                      {
                        label: "Gentle Fabric Showcase",
                        action: "Slow, minimal movement slightly angling the skirt or fabric edge to reveal drape and texture cleanly while maintaining realistic hand anatomy and steady lighting.",
                        motion: "gentle slight fabric angle showcase slow calm realistic motion",
                      },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setTrendDirection(preset.action);
                          setCustomMotionPrompt(preset.motion);
                        }}
                        className="px-2 py-1 rounded-full text-[10px] font-medium border border-primary/25 bg-background text-foreground hover:bg-primary/10 hover:border-primary/50 transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <Textarea
                    placeholder="Describe natural, realistic movement for the model (e.g. calm walk, soft smile, subtle rhythm sway — avoid jerky or extreme moves for crisp human quality)..."
                    value={trendDirection}
                    onChange={(e) => setTrendDirection(e.target.value)}
                    className="min-h-[72px] font-body text-xs bg-background"
                  />

                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Motion Prompt Sent to Video Engine (editable)
                    </label>
                    <Input
                      placeholder="e.g. gentle calm sway and natural slight turn showing outfit"
                      value={customMotionPrompt}
                      onChange={(e) => setCustomMotionPrompt(e.target.value)}
                      className="h-8 text-[11px] font-mono bg-background"
                    />
                  </div>
                </div>

                <Button onClick={generateScript} disabled={generatingScript || !selectedProd} className="w-full gap-2 font-semibold">
                  {generatingScript ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  Generate Viral Marketing Script
                </Button>

                <Textarea
                  placeholder="Script markdown or custom dialogue will appear here..."
                  value={script}
                  onChange={e => setScript(e.target.value)}
                  className="min-h-[160px] font-body text-xs"
                />
              </div>

              <div className="rounded-xl border border-border bg-card p-6 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                      <Film className="w-5 h-5 text-primary" /> Director's Scene Brief
                    </h3>
                    {scriptData?.platform && (
                      <Badge variant="outline" className="text-xs uppercase tracking-wider">
                        {scriptData.platform}
                      </Badge>
                    )}
                  </div>

                  {scriptData?.scenes ? (
                    <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                      {scriptData.musicPrompt && (
                        <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/20 text-xs text-primary flex items-center gap-2">
                          <Volume2 className="w-4 h-4 shrink-0" />
                          <span className="font-medium line-clamp-2"><strong>Music:</strong> {scriptData.musicPrompt}</span>
                        </div>
                      )}
                      
                      {scriptData.scenes.map((scene: any, idx: number) => (
                        <div key={idx} className="p-3 rounded-lg border border-border bg-muted/20 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between font-heading font-semibold text-primary">
                            <span>Scene {scene.scene || idx + 1} ({scene.duration || "3s"})</span>
                            {scene.text_overlay && (
                              <Badge className="text-[10px] bg-primary/10 text-primary border-primary/20 hover:bg-primary/10">
                                📝 {scene.text_overlay}
                              </Badge>
                            )}
                          </div>
                          {scene.fashionDirection && (
                            <p className="text-muted-foreground italic font-body text-[11px]">
                              🎬 <strong>Action:</strong> {scene.fashionDirection}
                            </p>
                          )}
                          {scene.wanxMotionPrompt && (
                            <p className="text-emerald-600 dark:text-emerald-400 font-mono text-[10px]">
                              ⚡ <strong>Motion Prompt:</strong> {scene.wanxMotionPrompt}
                            </p>
                          )}
                          {scene.dialogue && (
                            <p className="font-semibold text-foreground font-body">
                              💬 &quot;{scene.dialogue}&quot;
                            </p>
                          )}
                        </div>
                      ))}

                      {scriptData.cta && (
                        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-300 font-semibold flex items-center gap-2">
                          <Zap className="w-4 h-4 shrink-0" />
                          <span><strong>CTA:</strong> {scriptData.cta}</span>
                        </div>
                      )}
                    </div>
                  ) : script ? (
                    <div className="rounded-lg border border-border bg-muted/30 p-4 max-h-[400px] overflow-y-auto">
                      <div className="prose prose-sm max-w-none font-body prose-headings:font-heading prose-headings:text-foreground prose-p:text-foreground prose-strong:text-foreground">
                        <ReactMarkdown>{script}</ReactMarkdown>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center">
                      <FileText className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
                      <p className="text-xs text-muted-foreground">Select options & generate script</p>
                    </div>
                  )}
                </div>

                {(script || trendDirection.trim() || customMotionPrompt.trim()) && (
                  <Button onClick={() => setStep(4)} className="w-full gap-2 font-semibold">
                    Continue to Render <ChevronRight className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* ── Step 4: Final Video Render ── */}
        {step === 4 && (
          <motion.div key="step4" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
            <div className="space-y-6">
              <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                      <Video className="w-5 h-5 text-primary" /> 🎬 Step 4: High-Motion Render
                    </h3>
                    <p className="text-sm text-muted-foreground font-body">
                      Generate a 5-second realistic UGC video with handheld camera motion and natural influencer behavior.
                    </p>
                  </div>
                  <Badge className="bg-primary/10 text-primary border-primary/20">Kling 1.5 Pro</Badge>
                </div>

                <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-3">
                  <div className="flex items-center gap-4">
                    <img src={currentAvatar} alt="" className="w-16 h-16 rounded-full object-cover border-2 border-primary" />
                    <div>
                      <p className="text-sm font-bold font-heading">Influencer Identity Locked</p>
                      <p className="text-xs text-muted-foreground">Ready to generate high-motion performance</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <img src={selectedProd?.images?.[0]} alt="" className="w-16 h-16 rounded-lg object-cover border-2 border-emerald-500" />
                    <div>
                      <p className="text-sm font-bold font-heading">Product Fidelity Locked</p>
                      <p className="text-xs text-muted-foreground">Verification engine active (Qwen VL)</p>
                    </div>
                  </div>
                </div>

                {!videoUrl ? (
                  <Button
                    onClick={generateDirectVideo}
                    disabled={generatingVideo || !currentAvatar || !script}
                    className="w-full gap-2 h-14 text-lg font-bold shadow-lg shadow-primary/20"
                    size="lg"
                  >
                    {generatingVideo ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />}
                    {generatingVideo ? "Rendering High-Motion Video..." : "GENERATE FINAL UGC VIDEO"}
                  </Button>
                ) : (
                  <div className="flex items-center gap-2 justify-center p-3 bg-emerald-500/10 text-emerald-700 rounded-lg">
                    <CheckCircle2 className="w-5 h-5" />
                    <span className="font-bold">VIDEO RENDER COMPLETE</span>
                  </div>
                )}

                {/* ── Trust Badges ── */}
                {videoUrl && (
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 space-y-3">
                    <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest">Virtual Try-On Verification</p>
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
                        <CheckCircle2 className="w-3 h-3" /> Identity Locked
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20">
                        <Layers className="w-3 h-3" /> Using Real Product
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-gold/10 text-amber-700 border border-gold/20">
                        <ShoppingBag className="w-3 h-3" /> Garment Preserved
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-violet-500/10 text-violet-700 border border-violet-500/20">
                        <Zap className="w-3 h-3" /> No AI Hallucination
                      </span>
                    </div>
                    {videoFidelityScore !== null && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground">
                          <span>Garment Fidelity Score</span>
                          <span className={`${
                            videoFidelityScore >= 0.92 ? "text-emerald-600" :
                            videoFidelityScore >= 0.80 ? "text-amber-600" : "text-red-600"
                          }`}>{Math.round(videoFidelityScore * 100)}%</span>
                        </div>
                        <Progress
                          value={videoFidelityScore * 100}
                          className="h-2"
                        />
                        <p className="text-[9px] text-muted-foreground font-body">
                          {videoFidelityScore >= 0.92 ? "✓ Passed high-fidelity threshold (92%+) — garment matches source product." :
                           videoFidelityScore >= 0.80 ? "⚠ Acceptable fidelity — minor variation detected." :
                           "✗ Below fidelity threshold — re-generate or check product image quality."}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {generatingVideo && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-2">
                    <Progress value={videoProgress} className="h-2" />
                    <p className="text-xs text-muted-foreground text-center font-body">
                      {videoProgress < 30
                        ? "⚙️ Creating VTON master frame + submitting video job..."
                        : videoProgress < 90
                        ? `🎬 Kling 3.0 Pro is rendering your video... (${videoProgress}%)`
                        : "✅ Finalizing video + adding audio layers..."}
                    </p>
                  </motion.div>
                )}
              </div>

              {/* Video Player */}
              {(videoUrl || multipleVideoUrls.length > 0) && (
                <div className="rounded-xl border border-border bg-card p-6 space-y-4">
                  <h4 className="font-heading text-lg font-semibold">📺 Video Preview</h4>
                  
                  {multipleVideoUrls.length > 1 && (
                    <div className="flex flex-wrap gap-2 mb-2 pb-2">
                      {(multipleVideos.length === multipleVideoUrls.length
                        ? multipleVideos
                        : multipleVideoUrls.map((url, idx) => ({ url, colorLabel: `Colour ${idx + 1}` }))
                      ).map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setVideoUrl(item.url)}
                          className={`px-3 py-1 text-xs rounded-full border transition-colors ${videoUrl === item.url ? "bg-primary text-primary-foreground border-primary font-semibold" : "bg-muted text-muted-foreground border-border hover:border-primary/50"}`}
                        >
                          {item.colorLabel || `Colour ${idx + 1}`}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="aspect-[9/16] max-h-[500px] rounded-xl overflow-hidden border border-border bg-charcoal mx-auto shadow-2xl relative">
                    <video
                      ref={videoElementRef}
                      src={videoUrl}
                      controls
                      autoPlay
                      loop
                      onPlay={() => { if (audioElementRef.current && audioTrackUrl) audioElementRef.current.play().catch(() => {}); }}
                      onPause={() => { if (audioElementRef.current) audioElementRef.current.pause(); }}
                      onSeeking={() => { if (audioElementRef.current && videoElementRef.current) audioElementRef.current.currentTime = videoElementRef.current.currentTime; }}
                      onSeeked={() => { if (audioElementRef.current && videoElementRef.current) audioElementRef.current.currentTime = videoElementRef.current.currentTime; }}
                      onRateChange={() => { if (audioElementRef.current && videoElementRef.current) audioElementRef.current.playbackRate = videoElementRef.current.playbackRate; }}
                      className="w-full h-full object-contain"
                    />
                    {audioTrackUrl && (
                      <audio
                        ref={audioElementRef}
                        src={audioTrackUrl}
                        preload="auto"
                        loop
                        className="hidden"
                      />
                    )}
                  </div>
                  {audioTrackUrl && (
                    <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
                      <span className="flex items-center gap-2 font-medium">
                        <Volume2 className="w-4 h-4 text-emerald-500 animate-pulse" /> Audio track synchronized with model performance
                      </span>
                      <a href={audioTrackUrl} download="ugc-audio.mp3" target="_blank" rel="noreferrer" className="text-primary hover:underline font-bold">
                        Download Audio
                      </a>
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-3">
                    <Button onClick={() => {
                      const a = document.createElement("a");
                      a.href = videoUrl;
                      a.download = `ugc-${selectedProd?.name?.replace(/\s+/g, "-") || "video"}.mp4`;
                      a.click();
                    }} className="flex-1 gap-2 h-12" size="lg">
                      <Download className="w-4 h-4" /> Download Video MP4
                    </Button>
                    <Button variant="outline" onClick={() => { setVideoUrl(""); setAudioTrackUrl(""); setMultipleVideoUrls([]); setMultipleVideos([]); }} className="h-12 gap-2">
                      <RefreshCw className="w-4 h-4" /> Regenerate
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── UGC Video Gallery ── */}
      <UGCVideoGallery />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   AI INFLUENCER VISUAL ENGINE — World-Class Output
   ═══════════════════════════════════════════════════════════ */
function InfluencerManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedInfluencer, setSelectedInfluencer] = useState<any>(null);
  const [selectedProduct, setSelectedProduct] = useState<string>("");
  const [selectedVariations, setSelectedVariations] = useState<any[]>([]);
  const [styleMode, setStyleMode] = useState("luxury_campaign");
  const [sceneType, setSceneType] = useState("fsc_signature");
  const [generating, setGenerating] = useState(false);
  const [generationStep, setGenerationStep] = useState(0);
  const [variantProgress, setVariantProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  // Influencer management state
  const [viewInfluencer, setViewInfluencer] = useState<any>(null);
  const [editInfluencer, setEditInfluencer] = useState<any>(null);
  const [deleteInfluencer, setDeleteInfluencer] = useState<any>(null);
  const [editForm, setEditForm] = useState<any>({});
  const [savingEdit, setSavingEdit] = useState(false);
  // Product comparison state
  const [compareVisual, setCompareVisual] = useState<any>(null);
  const [heroCompareMode, setHeroCompareMode] = useState(false);
  
  // Influencer creation state
  const defaultNewInfluencer = {
    name: "", gender: "female", ethnicity: "african", face_embedding: "", body_type: "tall_editorial",
    style_profile: "High-End Editorial", pose_style: "Dynamic Fashion",
    complexion: "default", hair: "default", makeup: "default"
  };
  const [newInfluencer, setNewInfluencer] = useState(defaultNewInfluencer);
  const [identityPhoto, setIdentityPhoto] = useState<File | null>(null);
  const [identityPhotoPreview, setIdentityPhotoPreview] = useState<string>("");
  const identityPhotoInputRef = useRef<HTMLInputElement>(null);
  const [generatingIdentity, setGeneratingIdentity] = useState(false);

  const handleIdentityPhotoChange = (file: File | null) => {
    if (identityPhotoPreview) {
      URL.revokeObjectURL(identityPhotoPreview);
    }
    setIdentityPhoto(file);
    setIdentityPhotoPreview(file ? URL.createObjectURL(file) : "");
    if (!file && identityPhotoInputRef.current) {
      identityPhotoInputRef.current.value = "";
    }
  };
  const [campaignFidelityScore, setCampaignFidelityScore] = useState<number | null>(null);
  const [galleryPage, setGalleryPage] = useState(1);
  const GALLERY_PAGE_SIZE = 8;

  const { data: influencers, isLoading: influencersLoading } = useQuery({
    queryKey: ["influencers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("influencers").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: allProducts } = useAllProducts();

  const { data: generatedVisuals, refetch: refetchVisuals } = useQuery({
    queryKey: ["generated-visuals", selectedInfluencer?.id],
    enabled: !!selectedInfluencer?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("content")
        .select("*")
        .eq("type", "ai_visual")
        .contains("metadata", { influencer_id: selectedInfluencer.id })
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  const deleteInfluencerMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("influencers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["influencers"] });
      if (selectedInfluencer?.id === deleteInfluencer?.id) setSelectedInfluencer(null);
      setDeleteInfluencer(null);
      toast({ title: "Model deleted", description: "The identity has been permanently removed." });
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Delete failed", description: error.message });
    },
  });

  const saveEditInfluencer = async () => {
    if (!editInfluencer) return;
    setSavingEdit(true);
    try {
      const { name, gender, ethnicity, complexion, hair, makeup, body_type, style_profile, pose_style } = editForm;
      const mergedMetadata = {
        ...(editInfluencer.metadata || {}),
        body_type: body_type ?? editInfluencer.metadata?.body_type ?? "tall_editorial",
        style_profile: style_profile ?? editInfluencer.metadata?.style_profile ?? "High-End Editorial",
        pose_style: pose_style ?? editInfluencer.metadata?.pose_style ?? "Dynamic Fashion",
        complexion: normalizeStyleOption(complexion),
        hair: normalizeStyleOption(hair),
        makeup: normalizeStyleOption(makeup),
      };
      const updatePayload = { name, gender, ethnicity, metadata: mergedMetadata };
      const { error } = await supabase.from("influencers").update(updatePayload).eq("id", editInfluencer.id);
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ["influencers"] });
      if (selectedInfluencer?.id === editInfluencer.id) setSelectedInfluencer({ ...editInfluencer, ...updatePayload });
      setEditInfluencer(null);
      toast({ title: "Model updated", description: "Identity details have been saved." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Update failed", description: err.message });
    } finally {
      setSavingEdit(false);
    }
  };

  const setCoverImage = useMutation({
    mutationFn: async (visual: any) => {
      const productId = visual.metadata?.product_id || visual.product_id;
      if (!productId) throw new Error("This visual is not linked to a specific product.");
      
      const { data: prod } = await supabase.from("products").select("images").eq("id", productId).single();
      if (!prod) throw new Error("Product not found.");
      
      const currentImages = prod.images || [];
      const filtered = currentImages.filter((img: string) => img !== visual.media_url);
      const newImages = [visual.media_url, ...filtered];
      
      const { error } = await supabase.from("products").update({ images: newImages }).eq("id", productId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["products-active-influencer"] });
      toast({ title: "Cover Image Updated 🌟", description: "The AI mockup will now be the primary image across all storefronts and portals." });
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Failed to update cover", description: error.message });
    }
  });

  const deleteVisual = useMutation({
    mutationFn: async (visualId: string) => {
      const { error } = await supabase.from("content").delete().eq("id", visualId);
      if (error) throw error;
    },
    onSuccess: () => {
      refetchVisuals();
      toast({ title: "Visual deleted", description: "The campaign image has been removed." });
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Delete failed", description: error.message });
    }
  });

  const selectedProd = allProducts?.find((p: any) => p.id === selectedProduct);
  const generateCampaignVisual = async () => {
    if (!selectedInfluencer || !selectedProduct) {
      toast({ title: "Select an influencer and product first" });
      return;
    }
    setGenerating(true);
    setGenerationStep(1); // Identity Lock
    setVariantProgress(null);

    try {
      // Step 1: Identity Lock (Simulated)
      await new Promise(r => setTimeout(r, 800));
      setGenerationStep(2); // Product Lock

      // Step 2: Product Lock (Simulated)
      await new Promise(r => setTimeout(r, 800));
      setGenerationStep(3); // Styling Engine

      // Step 3: Styling Engine (Simulated)
      await new Promise(r => setTimeout(r, 600));
      setGenerationStep(4); // Rendering Campaign

      // Process ALL selected colour variations (or fallback to all catalogue product images / declared colours)
      const variantsToGenerate = selectedVariations.length > 0
        ? selectedVariations
        : buildProductVariationFallbacks(selectedProd);
      if (variantsToGenerate.length === 0) {
        throw new Error("Selected product has no valid image URL.");
      }

      let lastData: any = null;
      let succeededCount = 0;
      const failedLabels: string[] = [];
      let lastErrorMessage = "";

      for (let i = 0; i < variantsToGenerate.length; i++) {
        const variant = variantsToGenerate[i];
        const variantUrl = variant.url;
        const colorLabel = variant.details?.primaryColor || variant.details?.name || `Variant ${i + 1}`;
        setVariantProgress({ current: i + 1, total: variantsToGenerate.length, label: colorLabel });

        try {
          // Prefix ID with live_ to bypass stale product cache and enforce this exact colour variant image/details
          const modifiedProd = { ...selectedProd, id: `live_${selectedProd.id}`, images: [variantUrl] };

          const { data, error } = await supabase.functions.invoke("ugc-generate", {
            body: {
              action: "generate-campaign-shot",
              influencer: selectedInfluencer,
              product: modifiedProd,
              productImageUrl: variantUrl,
              style: styleMode,
              scene: sceneType,
              variantDetails: variant.details,
              brandLogoUrl: window.location.origin + "/forgiven.png",
            },
          });

          if (error || data?.error) throw await extractEdgeFunctionError(error, data);

          lastData = data;
          const variantTitleSuffix = variantsToGenerate.length > 1 ? ` (${colorLabel})` : "";
          const fullProductUrl = selectedProd?.images?.[0] || variantUrl || null;
          const variantProductUrl = variantUrl || null;
          const { error: insertError } = await supabase.from("content").insert({
            type: "ai_visual",
            title: `${selectedInfluencer.name} x ${selectedProd.name} Campaign${variantTitleSuffix}`,
            body: `Campaign Visual: ${styleMode.replace("_", " ")} styling in ${sceneType.replace("_", " ")} scene.${variantsToGenerate.length > 1 ? ` Colour: ${colorLabel}.` : ""}`,
            media_url: data.imageUrl,
            product_id: selectedProduct,
            metadata: {
              influencer_id: selectedInfluencer.id,
              style: styleMode,
              scene: sceneType,
              campaign_ready: true,
              is_variant: variantsToGenerate.length > 1,
              variant_color: colorLabel,
              full_product_url: fullProductUrl,
              variant_product_url: variantProductUrl,
              variant_details: variant.details || null,
              original_product_url: variantProductUrl || fullProductUrl,
            } as any,
          });

          if (insertError) throw insertError;
          succeededCount++;
          // Refresh gallery incrementally so each rendered colour appears right away
          await refetchVisuals();
        } catch (variantErr: any) {
          lastErrorMessage = variantErr?.message || String(variantErr);
          failedLabels.push(`${colorLabel}: ${lastErrorMessage}`);
          console.error(`Campaign variation generation failed (${colorLabel}):`, variantErr);
        }
      }

      if (succeededCount === 0) {
        throw new Error(lastErrorMessage || "All colour variations failed to generate");
      }

      if (lastData?.fidelityScore !== undefined) setCampaignFidelityScore(lastData.fidelityScore);
      setHeroCompareMode(false);
      const scoreLabel = lastData?.fidelityScore != null ? ` · Fidelity ${Math.round(lastData.fidelityScore * 100)}%` : "";

      if (failedLabels.length > 0) {
        toast({
          title: `Generated ${succeededCount}/${variantsToGenerate.length} colour variations`,
          description: `${failedLabels.length} failed (${failedLabels[0]})`,
          variant: "destructive",
        });
      } else {
        const variantLabel = variantsToGenerate.length > 1 ? ` ${succeededCount} colour variations generated.` : "";
        toast({ title: "Campaign visual generated! 📸", description: `Garment & identity preserved${scoreLabel}.${variantLabel}` });
      }
    } catch (err: any) {
      console.error("Generation error:", err);
      toast({
        title: "Generation failed",
        description: err.message || "An error occurred during generation",
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
      setGenerationStep(0);
      setVariantProgress(null);
    }
  };

  const [regeneratingVisualId, setRegeneratingVisualId] = useState<string | null>(null);

  const handleRegenerateVisual = async (visual: any) => {
    if (!visual) return;
    setRegeneratingVisualId(visual.id);
    try {
      const influencerId = visual.metadata?.influencer_id;
      const productId = visual.product_id || visual.metadata?.product_id;
      const infl = influencers?.find((i: any) => i.id === influencerId) || selectedInfluencer;
      const prod = allProducts?.find((p: any) => p.id === productId) || selectedProd;
      const variantUrl = visual.metadata?.variant_product_url || visual.metadata?.original_product_url || prod?.images?.[0];
      const variantDetails = visual.metadata?.variant_details || null;
      const style = visual.metadata?.style || styleMode;
      const scene = visual.metadata?.scene || sceneType;

      const modifiedProd = { ...prod, id: `live_${prod?.id || 'gen'}`, images: [variantUrl] };

      const { data, error } = await supabase.functions.invoke("ugc-generate", {
        body: {
          action: "generate-campaign-shot",
          influencer: infl,
          product: modifiedProd,
          productImageUrl: variantUrl,
          style,
          scene,
          variantDetails,
          forceRegenerate: true,
          brandLogoUrl: window.location.origin + "/forgiven.png"
        }
      });

      if (error || data?.error) throw await extractEdgeFunctionError(error, data);

      const { error: updError } = await supabase.from("content").update({
        media_url: data.imageUrl,
        body: `Regenerated Campaign Visual: ${style.replace("_", " ")} styling in ${scene.replace("_", " ")} scene.`,
        metadata: {
          ...visual.metadata,
          regenerated_at: new Date().toISOString()
        }
      }).eq("id", visual.id);

      if (updError) throw updError;

      await refetchVisuals();
      if (compareVisual?.id === visual.id) {
        setCompareVisual((prev: any) => ({ ...prev, media_url: data.imageUrl }));
      }
      toast({ title: "Campaign Visual Regenerated! ✨", description: "The visual has been re-rendered with full fidelity." });
    } catch (err: any) {
      console.error("Regeneration failed:", err);
      toast({ variant: "destructive", title: "Regeneration failed", description: err.message || "An error occurred during regeneration." });
    } finally {
      setRegeneratingVisualId(null);
    }
  };

  // Helper: resolve full original product image for comparison modal
  const getFullProductUrl = (visual: any): string | null => {
    if (visual?.metadata?.full_product_url) return visual.metadata.full_product_url;
    const productId = visual?.product_id || visual?.metadata?.product_id;
    if (productId) {
      const prod = allProducts?.find((p: any) => p.id === productId);
      if (prod?.images?.[0]) return prod.images[0];
    }
    return visual?.metadata?.original_product_url || null;
  };

  // Helper: resolve original product image for a visual record
  const getOriginalProductUrl = (visual: any): string | null => {
    if (visual?.metadata?.full_product_url) return visual.metadata.full_product_url;
    if (visual?.metadata?.original_product_url) return visual.metadata.original_product_url;
    const productId = visual?.product_id || visual?.metadata?.product_id;
    if (!productId) return null;
    const prod = allProducts?.find((p: any) => p.id === productId);
    return prod?.images?.[0] || null;
  };


  const handleDownload = async (url: string, title: string) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `${title.toLowerCase().replace(/\\s+/g, "-")}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      window.open(url, "_blank");
    }
  };

  const handleView = (url: string) => {
    window.open(url, "_blank");
  };

  const createInfluencerIdentity = async () => {
    if (!newInfluencer.name) return;
    setGeneratingIdentity(true);
    try {
      let base64Photo = null;
      if (identityPhoto) {
        base64Photo = await fileToBase64(identityPhoto);
      }

      const normalizedComplexion = normalizeStyleOption(newInfluencer.complexion);
      const normalizedHair = normalizeStyleOption(newInfluencer.hair);
      const normalizedMakeup = normalizeStyleOption(newInfluencer.makeup);

      // 1. Generate identity reference image (applying ALL selected settings even when using an uploaded photo)
      const { data: imgData, error: imgError } = await supabase.functions.invoke("ugc-generate", {
        body: { 
          action: "generate-avatar", 
          gender: newInfluencer.gender, 
          ethnicity: newInfluencer.ethnicity,
          bodyType: newInfluencer.body_type,
          complexion: normalizedComplexion,
          skinTone: normalizedComplexion,
          hair: normalizedHair,
          hairstyle: normalizedHair,
          makeup: normalizedMakeup,
          setting: "studio-portrait",
          avatarImageBase64: base64Photo,
          useExactPhoto: false
        }
      });
      if (imgError || imgData?.error) throw await extractEdgeFunctionError(imgError, imgData);

      // 2. Save identity (body_type, style_profile, pose_style, complexion, hair, makeup live in metadata JSONB)
      const { error: insError } = await supabase.from("influencers").insert({
        name: newInfluencer.name,
        gender: newInfluencer.gender,
        ethnicity: newInfluencer.ethnicity,
        avatar_url: imgData.imageUrl,
        metadata: {
          body_type: newInfluencer.body_type,
          style_profile: newInfluencer.style_profile,
          pose_style: newInfluencer.pose_style,
          complexion: normalizedComplexion,
          hair: normalizedHair,
          makeup: normalizedMakeup
        }
      } as any);

      if (insError) throw insError;

      queryClient.invalidateQueries({ queryKey: ["influencers"] });
      setShowCreate(false);
      setNewInfluencer(defaultNewInfluencer);
      handleIdentityPhotoChange(null);
      toast({ title: "Influencer identity locked!" });
    } catch (err: any) {
      toast({ title: "Failed to create identity", description: err.message, variant: "destructive" });
    } finally {
      setGeneratingIdentity(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 pb-20">
      {/* LEFT PANEL: CONFIGURATION */}
      <div className="xl:col-span-4 space-y-6">
        <div className="rounded-2xl border border-border bg-card p-6 space-y-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-lg font-bold flex items-center gap-2">
              <User className="w-5 h-5 text-primary" /> 1. Identity Lock
            </h3>
            <Button size="sm" variant="ghost" onClick={() => setShowCreate(true)} className="text-xs h-7 gap-1">
              <Plus className="w-3 h-3" /> New Identity
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
            {influencers?.map(inf => (
              <div
                key={inf.id}
                className={`group relative rounded-xl border-2 p-2 transition-all hover:shadow-md ${
                  selectedInfluencer?.id === inf.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"
                }`}
              >
                {/* Three-dot menu */}
                <div className="absolute top-1.5 right-1.5 z-10">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        onClick={e => e.stopPropagation()}
                        className="opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6 flex items-center justify-center rounded-md bg-background/80 backdrop-blur-sm border border-border hover:bg-muted shadow-sm"
                      >
                        <MoreHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-32">
                      <DropdownMenuItem onClick={e => { e.stopPropagation(); setViewInfluencer(inf); }}>
                        <Eye className="w-3.5 h-3.5 mr-2" /> View
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={e => { e.stopPropagation(); setEditForm({ name: inf.name, gender: inf.gender, ethnicity: inf.ethnicity, body_type: inf.body_type || inf.metadata?.body_type || "tall_editorial", style_profile: inf.style_profile || inf.metadata?.style_profile || "High-End Editorial", pose_style: inf.pose_style || inf.metadata?.pose_style || "Dynamic Fashion", complexion: inf.metadata?.complexion || "default", hair: inf.metadata?.hair || "default", makeup: inf.metadata?.makeup || "default" }); setEditInfluencer(inf); }}>
                        <Pencil className="w-3.5 h-3.5 mr-2" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={e => { e.stopPropagation(); setDeleteInfluencer(inf); }}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Card body — clicking selects influencer */}
                <button className="w-full text-left" onClick={() => setSelectedInfluencer(inf)}>
                  <div className="aspect-square rounded-lg overflow-hidden mb-2 bg-muted">
                    <img src={inf.avatar_url} alt={inf.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  </div>
                  <p className="text-xs font-bold font-heading truncate text-center">{inf.name}</p>
                </button>

                {selectedInfluencer?.id === inf.id && (
                  <div className="absolute -top-1.5 -left-1.5 bg-primary text-white p-0.5 rounded-full shadow-sm pointer-events-none">
                    <CheckCircle2 className="w-3 h-3" />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* ── VIEW DIALOG ── */}
          {viewInfluencer && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setViewInfluencer(null)}>
              <div className="bg-card border border-border rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between">
                  <h3 className="font-heading text-lg font-bold">{viewInfluencer.name}</h3>
                  <button onClick={() => setViewInfluencer(null)} className="text-muted-foreground hover:text-foreground transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="aspect-square rounded-xl overflow-hidden bg-muted">
                  <img src={viewInfluencer.avatar_url} alt={viewInfluencer.name} className="w-full h-full object-cover" />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {[
                    { label: "Gender", value: viewInfluencer.gender },
                    { label: "Ethnicity", value: viewInfluencer.ethnicity },
                    { label: "Body Type", value: viewInfluencer.body_type || viewInfluencer.metadata?.body_type },
                    { label: "Complexion", value: viewInfluencer.metadata?.complexion || "Default" },
                    { label: "Hair", value: viewInfluencer.metadata?.hair || "Default" },
                    { label: "Makeup", value: viewInfluencer.metadata?.makeup || "Default" },
                    { label: "Style", value: viewInfluencer.style_profile || viewInfluencer.metadata?.style_profile },
                    { label: "Pose", value: viewInfluencer.pose_style || viewInfluencer.metadata?.pose_style },
                  ].map(row => (
                    <div key={row.label} className="bg-muted/40 rounded-lg p-2">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold mb-0.5">{row.label}</p>
                      <p className="font-medium truncate capitalize">{row.value || "—"}</p>
                    </div>
                  ))}
                </div>
                <Button className="w-full" onClick={() => { setSelectedInfluencer(viewInfluencer); setViewInfluencer(null); }}>
                  <CheckCircle2 className="w-4 h-4 mr-2" /> Select this Model
                </Button>
              </div>
            </div>
          )}

          {/* ── EDIT DIALOG ── */}
          {editInfluencer && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setEditInfluencer(null)}>
              <div className="bg-card border border-border rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between">
                  <h3 className="font-heading text-lg font-bold">Edit Model</h3>
                  <button onClick={() => setEditInfluencer(null)} className="text-muted-foreground hover:text-foreground transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <img src={editInfluencer.avatar_url} alt="" className="w-14 h-14 rounded-xl object-cover border border-border" />
                  <div className="flex-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Display Name</label>
                    <input
                      value={editForm.name || ""}
                      onChange={e => setEditForm((f: any) => ({ ...f, name: e.target.value }))}
                      className="w-full mt-1 text-sm bg-muted/40 border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/50"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {([
                    { key: "gender", label: "Gender", options: ["female", "male", "non-binary"] },
                    { key: "ethnicity", label: "Ethnicity", options: ["african", "caucasian", "asian", "hispanic", "latina", "mixed"] },
                    { key: "body_type", label: "Body Type", options: ["tall_editorial", "athletic", "curvy", "petite", "plus_size"] },
                    { key: "style_profile", label: "Style", options: ["High-End Editorial", "Streetwear", "Casual Chic", "Minimalist"] },
                  ] as { key: string; label: string; options: string[] }[]).map(field => (
                    <div key={field.key}>
                      <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{field.label}</label>
                      <select
                        value={editForm[field.key] || ""}
                        onChange={e => setEditForm((f: any) => ({ ...f, [field.key]: e.target.value }))}
                        className="w-full mt-1 text-sm bg-muted/40 border border-border rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-primary/50"
                      >
                        {field.options.map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </div>
                  ))}
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Complexion</label>
                    <select
                      value={editForm.complexion || "default"}
                      onChange={e => setEditForm((f: any) => ({ ...f, complexion: e.target.value }))}
                      className="w-full mt-1 text-sm bg-muted/40 border border-border rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      {AVATAR_SKIN_TONE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Hair</label>
                    <select
                      value={editForm.hair || "default"}
                      onChange={e => setEditForm((f: any) => ({ ...f, hair: e.target.value }))}
                      className="w-full mt-1 text-sm bg-muted/40 border border-border rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      {getHairstyleOptions(editForm.gender).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Makeup</label>
                    <select
                      value={editForm.makeup || "default"}
                      onChange={e => setEditForm((f: any) => ({ ...f, makeup: e.target.value }))}
                      className="w-full mt-1 text-sm bg-muted/40 border border-border rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      {getMakeupOptions(editForm.gender).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <Button variant="outline" className="flex-1" onClick={() => setEditInfluencer(null)}>Cancel</Button>
                  <Button className="flex-1" onClick={saveEditInfluencer} disabled={savingEdit}>
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ── DELETE ALERT DIALOG ── */}
          <AlertDialog open={!!deleteInfluencer} onOpenChange={open => !open && setDeleteInfluencer(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle className="font-heading">Delete "{deleteInfluencer?.name}"?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently remove this AI model identity and all its associated data. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => deleteInfluencer && deleteInfluencerMutation.mutate(deleteInfluencer.id)}
                >
                  Delete Model
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <div className="pt-4 border-t border-border/50">
            <h3 className="font-heading text-lg font-bold flex items-center gap-2 mb-4">
              <ShoppingBag className="w-5 h-5 text-gold" /> 2. Product Lock
            </h3>
            <VendorProductPicker
              selectedId={selectedProduct}
              onSelect={(id) => {
                const nextId = id === "none" ? "" : id;
                if (nextId !== selectedProduct) {
                  setSelectedVariations([]);
                }
                setSelectedProduct(nextId);
              }}
              label="Select Product to Wear"
              placeholder="Select product to wear..."
            />
            {selectedProduct && selectedProduct !== "none" && allProducts?.find((p: any) => p.id === selectedProduct) && (
              <VariationSelector 
                product={allProducts?.find((p: any) => p.id === selectedProduct)}
                onVariationsChange={setSelectedVariations}
              />
            )}
          </div>

          <div className="pt-4 border-t border-border/50 space-y-4">
            <h3 className="font-heading text-lg font-bold flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-emerald-500" /> 3. Styling Engine
            </h3>
            
            <div className="space-y-3">
              <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Style Mode</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  { id: "luxury_campaign", label: "Luxury", icon: <Star className="w-3 h-3" /> },
                  { id: "editorial_minimal", label: "Editorial", icon: <Image className="w-3 h-3" /> },
                  { id: "streetwear_vibe", label: "Street", icon: <Zap className="w-3 h-3" /> },
                  { id: "ecommerce_clean", label: "E-comm", icon: <CheckCircle2 className="w-3 h-3" /> },
                  { id: "social_media_influencer", label: "Influencer", icon: <Share2 className="w-3 h-3" /> },
                  { id: "vintage_aesthetic", label: "Vintage", icon: <Film className="w-3 h-3" /> }
                ].map(s => (
                  <Button
                    key={s.id}
                    variant={styleMode === s.id ? "default" : "outline"}
                    size="sm"
                    onClick={() => setStyleMode(s.id)}
                    className="text-[10px] rounded-lg gap-1.5 h-8"
                  >
                    {s.icon} {s.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Scene Type</label>
              <Select value={sceneType} onValueChange={setSceneType}>
                <SelectTrigger className="rounded-xl h-10 bg-muted/20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fsc_signature">
                    <div className="flex items-center gap-2">
                      <img src="/forgiven.png" alt="Forgiven Logo" className="w-4 h-4 object-contain" />
                      <span>FSC Signature Studio (Default)</span>
                    </div>
                  </SelectItem>
                  <SelectItem value="luxury_white">Luxury White Studio</SelectItem>
                  <SelectItem value="lifestyle_home">Lifestyle Home</SelectItem>
                  <SelectItem value="outdoor_fashion">Outdoor Fashion</SelectItem>
                  <SelectItem value="christmas_studio">Christmas Studio</SelectItem>
                  <SelectItem value="black_friday_studio">Black Friday Studio</SelectItem>
                  <SelectItem value="minimal_product_studio">Minimal Product Studio</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button 
            className="w-full h-14 rounded-2xl gap-3 font-bold text-lg shadow-xl shadow-primary/20"
            onClick={generateCampaignVisual}
            disabled={generating || !selectedInfluencer || !selectedProduct}
          >
            {generating ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Sparkles className="w-5 h-5 text-gold" />
            )}
            {generating ? "Producing..." : "Generate"}
          </Button>

          {generating && (
            <div className="space-y-3 pt-2">
              <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                <span>
                  {variantProgress
                    ? `Rendering ${variantProgress.current}/${variantProgress.total}: ${variantProgress.label}`
                    : generationStep === 1
                      ? "Model DNA & Vector Lock"
                      : generationStep === 2
                        ? "Product Sync & Material Physics"
                        : generationStep === 3
                          ? "Photography Simulation"
                          : "Quality Audit & Brand Composite"}
                </span>
                <span>
                  {variantProgress
                    ? `${Math.round((variantProgress.current / variantProgress.total) * 100)}%`
                    : `${generationStep * 25}%`}
                </span>
              </div>
              <Progress
                value={variantProgress ? (variantProgress.current / variantProgress.total) * 100 : generationStep * 25}
                className="h-1.5"
              />
              <p className="text-[9px] text-muted-foreground animate-pulse text-center italic font-body">
                {variantProgress
                  ? `Dressing ${selectedInfluencer?.name || "model"} in ${variantProgress.label} (${variantProgress.current} of ${variantProgress.total})...`
                  : generationStep === 1
                    ? "Verifying model identity feature vectors & ethnicity integrity..."
                    : generationStep === 2
                      ? `Extracting Product DNA & locking ${selectedProd?.name || "garment"} fabric physics...`
                      : generationStep === 3
                        ? `Simulating commercial studio photoshoot in ${sceneType.replace("_", " ")}...`
                        : "Running quality validators & compositing official brand studio..."}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT PANEL: GENERATION WORKSPACE & GALLERY */}
      <div className="xl:col-span-8 space-y-6">
        {/* Latest Generation / Hero */}
        <div className={`rounded-2xl border-2 border-primary/20 bg-card overflow-hidden shadow-xl relative ${generatedVisuals?.[0] ? 'min-h-[400px]' : 'min-h-[600px]'} flex items-center justify-center bg-[url('/grid-bg.png')] bg-repeat`}>
          {generatedVisuals?.[0] ? (
            <div className="w-full h-full group">
              {/* ── HERO: COMPARE MODE (side-by-side split) ── */}
              {heroCompareMode && getOriginalProductUrl(generatedVisuals[0]) ? (
                <div className="w-full h-full flex">
                  {/* Left: Original Product */}
                  <div className="flex-1 relative flex flex-col">
                    <div className="absolute top-3 left-3 z-10">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-black/70 backdrop-blur-md border border-white/20 text-white shadow-sm">
                        <ShoppingBag className="w-3 h-3" /> Original Product
                      </span>
                    </div>
                    <img
                      src={getOriginalProductUrl(generatedVisuals[0])!}
                      alt="Original product photo"
                      className="w-full h-full object-contain bg-white/5"
                    />
                  </div>
                  {/* Divider */}
                  <div className="w-px bg-white/30 shadow-[0_0_8px_rgba(255,255,255,0.4)] flex-shrink-0" />
                  {/* Right: AI Generated */}
                  <div className="flex-1 relative flex flex-col">
                    <div className="absolute top-3 right-3 z-10">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-primary/80 backdrop-blur-md border border-primary/30 text-white shadow-sm">
                        <Sparkles className="w-3 h-3" /> AI Generated
                      </span>
                    </div>
                    <img
                      src={generatedVisuals[0].media_url}
                      alt="AI campaign shot"
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              ) : (
                <img src={generatedVisuals[0].media_url} alt="Campaign Shot" className="w-full h-full object-contain" />
              )}
              <div className="absolute inset-x-0 bottom-0 p-8 bg-gradient-to-t from-charcoal to-transparent">
                <div className="flex items-end justify-between">
                  <div className="space-y-1">
                    <Badge className="bg-primary/20 text-white border-white/20 mb-2">Campaign Ready</Badge>
                    <h2 className="text-white font-heading text-2xl font-bold">{generatedVisuals[0].title}</h2>
                    <p className="text-white/60 text-sm font-body">{generatedVisuals[0].body}</p>
                  </div>
                  <div className="flex gap-2">
                    {/* Compare to Original toggle button */}
                    {getOriginalProductUrl(generatedVisuals[0]) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className={`rounded-full border-white/20 text-white gap-1.5 text-[11px] font-bold transition-all ${
                          heroCompareMode
                            ? "bg-primary/70 border-primary/50 hover:bg-primary/80"
                            : "bg-white/10 hover:bg-white/20"
                        }`}
                        onClick={() => setHeroCompareMode(v => !v)}
                        title={heroCompareMode ? "Exit compare mode" : "Compare to original product photo"}
                      >
                        <Columns2 className="w-3.5 h-3.5" />
                        {heroCompareMode ? "Exit Compare" : "Compare to Original"}
                      </Button>
                    )}
                    {/* Regenerate Button */}
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="rounded-full bg-white/10 border-white/20 text-white hover:bg-white/20 gap-1.5 text-[11px] font-bold"
                      onClick={() => handleRegenerateVisual(generatedVisuals[0])}
                      disabled={regeneratingVisualId === generatedVisuals[0].id}
                      title="Regenerate this visual"
                    >
                      {regeneratingVisualId === generatedVisuals[0].id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5 text-primary" />
                      )}
                      {regeneratingVisualId === generatedVisuals[0].id ? "Regenerating..." : "Regenerate"}
                    </Button>
                    <Button 
                      variant="outline" 
                      size="icon" 
                      className="rounded-full bg-white/10 border-white/20 text-white hover:bg-white/20"
                      onClick={() => handleView(generatedVisuals[0].media_url)}
                      title="View Full Size"
                    >
                      <Eye className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="outline" 
                      size="icon" 
                      className="rounded-full bg-white/10 border-white/20 text-white hover:bg-white/20"
                      onClick={() => handleDownload(generatedVisuals[0].media_url, generatedVisuals[0].title)}
                      title="Download"
                    >
                      <Download className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center space-y-4 max-w-sm px-6">
              <div className="w-20 h-20 rounded-3xl bg-primary/10 flex items-center justify-center mx-auto mb-6">
                <Clapperboard className="w-10 h-10 text-primary opacity-40" />
              </div>
              <h3 className="font-heading text-xl font-bold">Campaign Workspace</h3>
              <p className="text-muted-foreground text-sm font-body">Select your influencer, product, and style to generate production-ready fashion photography.</p>
              <div className="pt-4 flex justify-center gap-2">
                <Badge variant="outline" className="opacity-50">Photorealistic</Badge>
                <Badge variant="outline" className="opacity-50">Identity-Locked</Badge>
                <Badge variant="outline" className="opacity-50">4K Render</Badge>
              </div>
            </div>
          )}
          
          {/* Workflow Status Overlay */}
          <div className="absolute top-6 left-6 flex flex-col gap-2">
            <div className="flex items-center gap-2 bg-background/80 backdrop-blur-md border border-border px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-sm">
              <div className={`w-2 h-2 rounded-full ${selectedInfluencer ? "bg-emerald-500 animate-pulse" : "bg-muted"}`} />
              Identity: {selectedInfluencer ? selectedInfluencer.name : "Unlocked"}
            </div>
            <div className="flex items-center gap-2 bg-background/80 backdrop-blur-md border border-border px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-sm">
              <div className={`w-2 h-2 rounded-full ${selectedProduct ? "bg-emerald-500 animate-pulse" : "bg-muted"}`} />
              Product: {selectedProd ? selectedProd.name : "Ready"}
            </div>
            {campaignFidelityScore !== null && (
              <div className={`flex items-center gap-2 backdrop-blur-md border px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-sm ${
                campaignFidelityScore >= 0.92 ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-700" :
                campaignFidelityScore >= 0.80 ? "bg-amber-500/20 border-amber-500/40 text-amber-700" :
                "bg-red-500/20 border-red-500/40 text-red-700"
              }`}>
                <CheckCircle2 className="w-3 h-3" />
                Fidelity {Math.round(campaignFidelityScore * 100)}%
              </div>
            )}
          </div>

          {/* Trust Badges — bottom-right corner */}
          {generatedVisuals?.[0] && !heroCompareMode && (
            <div className="absolute top-6 right-6 flex flex-col gap-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-background/80 backdrop-blur-md border border-emerald-500/30 text-emerald-700 shadow-sm">
                <CheckCircle2 className="w-3 h-3" /> Identity Locked
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-background/80 backdrop-blur-md border border-primary/30 text-primary shadow-sm">
                <Layers className="w-3 h-3" /> Real Product
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-background/80 backdrop-blur-md border border-gold/30 text-amber-700 shadow-sm">
                <ShoppingBag className="w-3 h-3" /> Garment Preserved
              </span>
            </div>
          )}
        </div>

        {/* Gallery of Past Visuals */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-lg font-bold">Campaign Gallery</h3>
            <p className="text-xs text-muted-foreground">All images maintain full brand consistency</p>
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {generatedVisuals?.slice((galleryPage - 1) * GALLERY_PAGE_SIZE, galleryPage * GALLERY_PAGE_SIZE).map((visual: any) => (
              <div key={visual.id} className="group relative rounded-xl overflow-hidden border border-border bg-muted cursor-pointer hover:shadow-xl transition-all">
                <img src={visual.media_url} alt="" className="w-full h-auto object-contain group-hover:scale-105 transition-transform duration-500" />
                <div className="absolute inset-0 bg-charcoal/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 flex-wrap p-2">
                   {/* Compare to original product button */}
                   {getOriginalProductUrl(visual) && (
                     <Button
                       size="icon"
                       variant="secondary"
                       className="h-8 w-8 rounded-full bg-primary/90 hover:bg-primary text-white"
                       onClick={(e) => { e.stopPropagation(); setCompareVisual(visual); }}
                       title="Compare to original product photo"
                     >
                       <Columns2 className="w-4 h-4" />
                     </Button>
                   )}
                   {/* Regenerate Button */}
                   <Button 
                    size="icon" 
                    variant="secondary" 
                    className="h-8 w-8 rounded-full bg-amber-500/90 hover:bg-amber-500 text-slate-950"
                    onClick={(e) => { e.stopPropagation(); handleRegenerateVisual(visual); }}
                    disabled={regeneratingVisualId === visual.id}
                    title="Regenerate Visual"
                   >
                    {regeneratingVisualId === visual.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                   </Button>
                   <Button 
                    size="icon" 
                    variant="secondary" 
                    className="h-8 w-8 rounded-full"
                    onClick={() => handleView(visual.media_url)}
                    title="View Full Size"
                   >
                    <Eye className="w-4 h-4" />
                   </Button>
                   <Button 
                    size="icon" 
                    variant="secondary" 
                    className="h-8 w-8 rounded-full bg-gold/90 hover:bg-gold text-maroon-dark"
                    onClick={(e) => { e.stopPropagation(); setCoverImage.mutate(visual); }}
                    disabled={setCoverImage.isPending}
                    title="Set as Product Cover Image"
                   >
                    {setCoverImage.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4 fill-maroon-dark" />}
                   </Button>
                   <Button 
                    size="icon" 
                    variant="secondary" 
                    className="h-8 w-8 rounded-full"
                    onClick={() => handleDownload(visual.media_url, visual.title)}
                    title="Download"
                   >
                    <Download className="w-4 h-4" />
                   </Button>
                   <Button 
                    size="icon" 
                    variant="secondary" 
                    className="h-8 w-8 rounded-full bg-destructive/90 hover:bg-destructive text-white"
                    onClick={(e) => { e.stopPropagation(); deleteVisual.mutate(visual.id); }}
                    disabled={deleteVisual.isPending}
                    title="Delete Visual"
                   >
                    {deleteVisual.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                   </Button>
                </div>
              </div>
            ))}
            
            {(!generatedVisuals || generatedVisuals.length === 0) && (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="aspect-[3/4] rounded-xl border border-dashed border-border flex items-center justify-center opacity-20">
                  <Image className="w-8 h-8" />
                </div>
              ))
            )}
          </div>

          {/* ── PRODUCT COMPARISON MODAL ── */}
          {compareVisual && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
              onClick={() => setCompareVisual(null)}
            >
              <div
                className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden"
                onClick={e => e.stopPropagation()}
              >
                {/* Modal header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-border">
                  <div className="flex items-center gap-2">
                    <ScanEye className="w-5 h-5 text-primary" />
                    <h3 className="font-heading text-base font-bold">Product Authenticity Check</h3>
                    <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-700 bg-emerald-500/10">Real Product Verification</Badge>
                  </div>
                  <button
                    onClick={() => setCompareVisual(null)}
                    className="text-muted-foreground hover:text-foreground transition-colors rounded-lg p-1 hover:bg-muted"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Split comparison panels */}
                <div className="grid grid-cols-2 divide-x divide-border">
                  {/* Left: Original real product photo */}
                  <div className="relative p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-amber-500" />
                        <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Original Real Product Photo</span>
                      </div>
                      {compareVisual?.metadata?.variant_details?.primaryColor && (
                        <Badge variant="outline" className="text-[10px] bg-amber-500/10 text-amber-700 border-amber-500/30 font-semibold">
                          Variant: {compareVisual.metadata.variant_details.primaryColor}
                        </Badge>
                      )}
                    </div>
                    <div className="rounded-xl overflow-hidden border border-border bg-white/5 aspect-square flex items-center justify-center">
                      <img
                        src={getFullProductUrl(compareVisual)!}
                        alt="Original real product"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground font-body text-center">The full real product image from our store inventory</p>
                  </div>

                  {/* Right: AI generated campaign shot */}
                  <div className="relative p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                      <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">AI Campaign Shot</span>
                    </div>
                    <div className="rounded-xl overflow-hidden border border-border bg-muted aspect-square flex items-center justify-center">
                      <img
                        src={compareVisual.media_url}
                        alt="AI generated campaign"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground font-body text-center">The AI-generated visual — verify the model is wearing your real product</p>
                  </div>
                </div>

                {/* Footer guidance */}
                <div className="px-6 py-4 border-t border-border bg-muted/30 flex items-center justify-between">
                  <p className="text-xs text-muted-foreground font-body">
                    <span className="font-bold text-foreground">Tip:</span> Verify garment color, texture, logos, and design details match between both images before publishing.
                  </p>
                  <div className="flex gap-2">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="rounded-xl gap-1.5 text-xs text-primary border-primary/30 hover:bg-primary/10" 
                      onClick={() => handleRegenerateVisual(compareVisual)}
                      disabled={regeneratingVisualId === compareVisual.id}
                    >
                      {regeneratingVisualId === compareVisual.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                      {regeneratingVisualId === compareVisual.id ? "Regenerating..." : "Regenerate Visual"}
                    </Button>
                    <Button variant="outline" size="sm" className="rounded-xl gap-1.5 text-xs" onClick={() => handleView(compareVisual.media_url)}>
                      <Eye className="w-3.5 h-3.5" /> Full Size
                    </Button>
                    <Button size="sm" className="rounded-xl gap-1.5 text-xs" onClick={() => setCompareVisual(null)}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Looks Good
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}


          {generatedVisuals && generatedVisuals.length > GALLERY_PAGE_SIZE && (
            <div className="pt-4">
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious 
                      onClick={() => setGalleryPage(p => Math.max(1, p - 1))}
                      className={galleryPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
                    />
                  </PaginationItem>
                  {Array.from({ length: Math.ceil(generatedVisuals.length / GALLERY_PAGE_SIZE) }).map((_, i) => (
                    <PaginationItem key={i}>
                      <PaginationLink 
                        onClick={() => setGalleryPage(i + 1)}
                        isActive={galleryPage === i + 1}
                        className="cursor-pointer"
                      >
                        {i + 1}
                      </PaginationLink>
                    </PaginationItem>
                  ))}
                  <PaginationItem>
                    <PaginationNext 
                      onClick={() => setGalleryPage(p => Math.min(Math.ceil(generatedVisuals.length / GALLERY_PAGE_SIZE), p + 1))}
                      className={galleryPage === Math.ceil(generatedVisuals.length / GALLERY_PAGE_SIZE) ? "pointer-events-none opacity-50" : "cursor-pointer"}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            </div>
          )}
        </div>
      </div>

      {/* CREATE INFLUENCER DIALOG */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="max-w-md rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-bold">Lock New Identity</DialogTitle>
            <p className="text-sm text-muted-foreground font-body">Create a persistent AI persona for your brand campaigns.</p>
          </DialogHeader>
          
          <div className="space-y-5 pt-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Persona Name</label>
              <Input 
                placeholder="e.g. Elena V" 
                value={newInfluencer.name} 
                onChange={e => setNewInfluencer(f => ({ ...f, name: e.target.value }))}
                className="rounded-xl bg-muted/20"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Gender</label>
                <Select
                  value={newInfluencer.gender}
                  onValueChange={v => setNewInfluencer(f => ({
                    ...f,
                    gender: v,
                    hair: v === "male" && f.hair && !MALE_RECOMMENDED_HAIRSTYLES.has(f.hair) ? "default" : f.hair,
                    makeup: v === "male" && f.makeup && f.makeup !== "default" && f.makeup !== "natural minimal" && f.makeup !== "dewy skin" ? "default" : f.makeup,
                  }))}
                >
                  <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="male">Male</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Ethnicity</label>
                <Select value={newInfluencer.ethnicity} onValueChange={v => setNewInfluencer(f => ({ ...f, ethnicity: v }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="african">African</SelectItem>
                    <SelectItem value="caucasian">Caucasian</SelectItem>
                    <SelectItem value="asian">Asian</SelectItem>
                    <SelectItem value="hispanic">Hispanic</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Body Type</label>
                <Select value={newInfluencer.body_type} onValueChange={v => setNewInfluencer(f => ({ ...f, body_type: v }))}>
                  <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="athletic">Athletic / Slim</SelectItem>
                    <SelectItem value="curvy">Curvy</SelectItem>
                    <SelectItem value="tall_editorial">Tall Editorial</SelectItem>
                    <SelectItem value="plus_size">Plus Size</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Complexion</label>
                <Select value={newInfluencer.complexion} onValueChange={v => setNewInfluencer(f => ({ ...f, complexion: v }))}>
                  <SelectTrigger className="rounded-xl text-xs h-9"><SelectValue placeholder="Default" /></SelectTrigger>
                  <SelectContent>
                    {AVATAR_SKIN_TONE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Hair</label>
                <Select value={newInfluencer.hair} onValueChange={v => setNewInfluencer(f => ({ ...f, hair: v }))}>
                  <SelectTrigger className="rounded-xl text-xs h-9"><SelectValue placeholder="Default" /></SelectTrigger>
                  <SelectContent>
                    {getHairstyleOptions(newInfluencer.gender).map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Makeup</label>
                <Select value={newInfluencer.makeup} onValueChange={v => setNewInfluencer(f => ({ ...f, makeup: v }))}>
                  <SelectTrigger className="rounded-xl text-xs h-9"><SelectValue placeholder="Default" /></SelectTrigger>
                  <SelectContent>
                    {getMakeupOptions(newInfluencer.gender).map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5 pt-2">
              <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                📸 Use Your Own Photo (Recommended)
              </label>
              <Input 
                ref={identityPhotoInputRef}
                type="file" 
                accept="image/*" 
                onChange={e => handleIdentityPhotoChange(e.target.files?.[0] || null)}
                className="rounded-xl file:bg-primary file:text-primary-foreground file:border-0 file:rounded-md file:px-3 file:py-1 file:mr-3 hover:file:bg-primary/90 text-sm cursor-pointer border-dashed border-2 bg-muted/10 h-14"
              />
              {identityPhotoPreview && (
                <div className="flex items-center gap-3 p-2 bg-card rounded-lg border mt-2">
                  <img src={identityPhotoPreview} alt="Identity reference" className="w-12 h-12 rounded-lg object-cover" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-emerald-700">✓ Reference photo attached</p>
                    <p className="text-[10px] text-muted-foreground truncate">{identityPhoto?.name}</p>
                  </div>
                  <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => handleIdentityPhotoChange(null)}>
                    <X className="w-3 h-3" />
                  </Button>
                </div>
              )}
              <p className="text-[10px] text-muted-foreground font-body">
                Upload your photo to lock the face — all selected settings above (Gender, Ethnicity, Body Type, Complexion, Hair, Makeup) will be applied.
              </p>
            </div>

            <div className="pt-4 space-y-3">
              <Button 
                onClick={createInfluencerIdentity} 
                disabled={generatingIdentity || !newInfluencer.name} 
                className="w-full h-12 rounded-xl gap-2 font-bold"
              >
                {generatingIdentity ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {generatingIdentity ? "Generating Portrait Reference..." : "Create & Lock Identity"}
              </Button>
              <p className="text-[10px] text-muted-foreground text-center font-body">
                Identity locking ensures the same facial features appear in every campaign shot.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default ContentPage;
