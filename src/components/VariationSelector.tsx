import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, Sparkles, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { extractProductColors } from "@/lib/qaHelpers";

function extractProductImageUrls(product: any): string[] {
  if (!product) return [];
  const raw: unknown[] = [
    ...(Array.isArray(product.images) ? product.images : typeof product.images === "string" ? [product.images] : []),
    ...(Array.isArray(product.variant_images) ? product.variant_images : []),
    product.image_url,
    product.product_image,
    product.url,
  ];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const cleaned = entry.trim();
    if (!/^https?:\/\/\S+/i.test(cleaned)) continue;
    const safeUrl = cleaned.replace(/ /g, "%20");
    if (!seen.has(safeUrl)) {
      seen.add(safeUrl);
      urls.push(safeUrl);
    }
  }
  return urls;
}

function normalizeDeclaredColors(productColors: unknown): string[] {
  const raw = Array.isArray(productColors)
    ? productColors
    : typeof productColors === "string"
      ? [productColors]
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    for (const part of entry.split(/[,/|&]+/)) {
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

function buildFallbackVariations(product: any, allImageUrls: string[]): any[] {
  const declaredColors = extractProductColors(product);
  const category = product?.category || "Product";
  if (allImageUrls.length > 1) {
    return allImageUrls.map((url, idx) => {
      const color = declaredColors[idx] || `Variation ${idx + 1}`;
      return {
        url,
        details: {
          variationId: idx + 1,
          name: `${color} ${category}`.trim(),
          primaryColor: color,
          garmentType: category,
          confidence: 85,
          view: "Front",
        },
      };
    });
  }
  if (allImageUrls.length === 1 && declaredColors.length > 1) {
    return declaredColors.map((color, idx) => ({
      url: allImageUrls[0],
      details: {
        variationId: idx + 1,
        name: `${color} ${category}`.trim(),
        primaryColor: color,
        targetColorOverride: idx > 0 ? color : undefined,
        garmentType: category,
        confidence: 88,
        view: "Front",
        isRecolorVariant: idx > 0,
      },
    }));
  }
  if (allImageUrls.length === 1) {
    const color = declaredColors[0] || product?.name || "Original";
    return [{
      url: allImageUrls[0],
      details: {
        variationId: 1,
        name: `${color} ${category}`.trim(),
        primaryColor: color,
        garmentType: category,
        confidence: 95,
        view: "Front",
      },
    }];
  }
  return [];
}

export function VariationSelector({
  product,
  onVariationsChange,
  generateAction: _generateAction,
  isGenerating = false,
}: {
  product: any;
  onVariationsChange: (variations: any[]) => void;
  generateAction?: () => void;
  isGenerating?: boolean;
}) {
  const [variations, setVariations] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [rescanNonce, setRescanNonce] = useState(0);
  const lastForceScanRef = useRef(false);

  const allImageUrls = extractProductImageUrls(product);
  const declaredColors = extractProductColors(product);
  const productSignature = `${product?.id || ""}__${allImageUrls.join("|")}__${declaredColors.join(",")}`;

  useEffect(() => {
    setVariations([]);
    setSelectedIds(new Set());
    onVariationsChange([]);

    if (!product || allImageUrls.length === 0) {
      return;
    }

    let isMounted = true;
    const forceRegenerate = lastForceScanRef.current;
    lastForceScanRef.current = false;

    const fetchVariations = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke("decompose-image", {
          body: {
            imageUrl: allImageUrls[0],
            imageUrls: allImageUrls,
            productId: product.id,
            productName: product.name,
            productCategory: product.category,
            productColors: declaredColors,
            forceRegenerate,
          },
        });

        if (error) throw error;
        const resolvedVariants =
          Array.isArray(data?.variants) && data.variants.length > 0
            ? data.variants
            : buildFallbackVariations(product, allImageUrls);

        if (isMounted) {
          // Select ALL detected/declared colour variations by default so none are silently skipped
          const allIds = new Set<number>(resolvedVariants.map((_: any, i: number) => i));
          setVariations(resolvedVariants);
          setSelectedIds(allIds);
          onVariationsChange(resolvedVariants);
        }
      } catch (err: any) {
        console.error("Failed to detect variations, using catalogue images/colours fallback:", err);
        if (isMounted) {
          const fallback = buildFallbackVariations(product, allImageUrls);
          const allIds = new Set<number>(fallback.map((_: any, i: number) => i));
          setVariations(fallback);
          setSelectedIds(allIds);
          onVariationsChange(fallback);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchVariations();
    return () => {
      isMounted = false;
    };
  }, [productSignature, rescanNonce]);

  const toggleSelection = (index: number) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(index)) newSet.delete(index);
    else newSet.add(index);
    setSelectedIds(newSet);
    onVariationsChange(variations.filter((_, i) => newSet.has(i)));
  };

  const selectAllVariations = () => {
    const allIds = new Set(variations.map((_, i) => i));
    setSelectedIds(allIds);
    onVariationsChange(variations);
  };

  const clearVariations = () => {
    setSelectedIds(new Set());
    onVariationsChange([]);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-muted/20 p-5 flex flex-col items-center justify-center mt-4 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-primary" />
        <p className="text-sm font-semibold font-heading text-foreground">
          Analyzing {allImageUrls.length > 1 ? `${allImageUrls.length} Product Photos` : "Product Image"}
        </p>
        <p className="text-xs text-muted-foreground">
          Detecting all garments and colour variations via Qwen Vision...
        </p>
      </div>
    );
  }

  if (variations.length < 1) return null;

  return (
    <div className="rounded-xl border border-primary/20 bg-card p-4 space-y-3 mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary shrink-0" />
          <h3 className="font-heading text-sm font-semibold">
            {variations.length > 1 ? "All Colour Variations Detected" : "Product Variation Locked"}
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          {variations.length > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={selectedIds.size === variations.length ? clearVariations : selectAllVariations}
                disabled={isGenerating}
              >
                {selectedIds.size === variations.length ? "Clear" : "Select All"}
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] gap-1"
            onClick={() => {
              lastForceScanRef.current = true;
              setRescanNonce((n) => n + 1);
            }}
            disabled={isGenerating}
            title="Re-scan product images for colour variants"
          >
            <RefreshCw className="w-3 h-3" />
            Re-scan
          </Button>
          <Badge variant="outline" className="text-[10px] shrink-0">
            {selectedIds.size}/{variations.length} selected
          </Badge>
        </div>
      </div>

      <p className="text-xs text-muted-foreground font-body">
        {variations.length > 1
          ? `Detected ${variations.length} colour variations across your product photos/specs. All selected colours will be generated:`
          : "Primary colour variation ready:"}
      </p>

      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
        {variations.map((v, i) => {
          const conf = v.details?.confidence;
          const isLowConf = conf !== undefined && conf < 90;
          const isSelected = selectedIds.has(i);
          const colorName = v.details?.primaryColor || v.details?.name || `Colour ${i + 1}`;
          const isRecolor = Boolean(v.details?.isRecolorVariant || v.details?.targetColorOverride);

          return (
            <button
              key={`${v.url}_${colorName}_${i}`}
              type="button"
              onClick={() => toggleSelection(i)}
              disabled={isGenerating}
              className={`group relative flex flex-col rounded-xl border-2 overflow-hidden transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isSelected
                  ? "border-primary shadow-md shadow-primary/10"
                  : "border-border hover:border-primary/40"
              }`}
            >
              <div className="relative w-full aspect-square bg-muted overflow-hidden">
                <img
                  src={v.url}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  alt={colorName}
                />
                <div className={`absolute inset-0 transition-colors ${isSelected ? "bg-primary/10" : "bg-transparent"}`} />
                {isRecolor && (
                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-semibold">
                    {colorName}
                  </span>
                )}
                <div className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center transition-all ${
                  isSelected
                    ? "bg-primary text-primary-foreground scale-100"
                    : "bg-background/70 border border-border scale-90 opacity-0 group-hover:opacity-100"
                }`}>
                  <CheckCircle2 className="w-3 h-3" />
                </div>
              </div>

              <div className="px-1.5 py-1.5 bg-card flex flex-col justify-center min-h-[44px]">
                <p className="text-[10px] font-bold font-heading text-foreground leading-tight line-clamp-1 text-left mb-0.5">
                  {colorName}
                </p>
                {isLowConf ? (
                  <div className="flex items-center gap-0.5 text-amber-600 w-full overflow-hidden">
                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                    <span className="text-[9px] font-semibold truncate">{isRecolor ? "Colour spec" : "Included"}</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-0.5 text-emerald-600 w-full overflow-hidden">
                    <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                    <span className="text-[9px] font-semibold truncate">
                      {isRecolor ? "Spec target" : `${conf ? `${conf}% ` : ""}Locked`}
                    </span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
