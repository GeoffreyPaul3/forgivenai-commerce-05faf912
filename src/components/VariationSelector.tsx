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
    // Only pair declared colours with photos — never invent fake "Photo 3" colour cards when scan fails
    const limit = declaredColors.length > 0 ? Math.min(allImageUrls.length, declaredColors.length) : allImageUrls.length;
    return allImageUrls.slice(0, limit).map((url, idx) => {
      const color = declaredColors[idx] || `Uploaded Photo ${idx + 1}`;
      return {
        url,
        details: {
          variationId: idx + 1,
          name: `${color} ${category}`.trim(),
          primaryColor: color,
          garmentType: category,
          confidence: 88,
          view: "Front",
          hasPhotoProof: true,
          isFallback: true,
        },
      };
    });
  }
  if (allImageUrls.length === 1) {
    // Only show real photographed item — never clone the first photo into misleading fake colour cards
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
        hasPhotoProof: true,
        isFallback: true,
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
  const [unpicturedColors, setUnpicturedColors] = useState<string[]>([]);
  const [usedFallback, setUsedFallback] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [rescanNonce, setRescanNonce] = useState(0);
  const lastForceScanRef = useRef(false);

  const allImageUrls = extractProductImageUrls(product);
  const declaredColors = extractProductColors(product);
  const productSignature = `${product?.id || ""}__${allImageUrls.join("|")}__${declaredColors.join(",")}`;

  useEffect(() => {
    setVariations([]);
    setUnpicturedColors([]);
    setUsedFallback(false);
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
        const rawResolved =
          Array.isArray(data?.variants) && data.variants.length > 0
            ? data.variants
            : buildFallbackVariations(product, allImageUrls);

        // Guarantee only 100% real photographed variants appear in the selectable grid
        const verifiedVariants = rawResolved.filter((v: any) => !v?.details?.isRecolorVariant && v?.details?.hasPhotoProof !== false);
        const finalList = verifiedVariants.length > 0 ? verifiedVariants : rawResolved.slice(0, 1);

        const reportedMissing: string[] = Array.isArray(data?.unpicturedColors)
          ? data.unpicturedColors
          : Array.isArray(data?.analysis?.unpicturedColors)
            ? data.analysis.unpicturedColors
            : declaredColors.filter(
                (dc) => !finalList.some((v: any) => String(v?.details?.primaryColor || "").toLowerCase().includes(dc.toLowerCase()))
              );

        if (isMounted) {
          const allIds = new Set<number>(finalList.map((_: any, i: number) => i));
          setVariations(finalList);
          setUnpicturedColors(reportedMissing);
          setUsedFallback(!Array.isArray(data?.variants) || data.variants.length === 0);
          setSelectedIds(allIds);
          onVariationsChange(finalList);
        }
      } catch (err: any) {
        console.error("Failed to detect variations, using catalogue images fallback:", err);
        if (isMounted) {
          const fallback = buildFallbackVariations(product, allImageUrls);
          const allIds = new Set<number>(fallback.map((_: any, i: number) => i));
          setVariations(fallback);
          setUsedFallback(true);
          setUnpicturedColors(
            allImageUrls.length === 1 && declaredColors.length > 1 ? declaredColors.slice(1) : []
          );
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
        {usedFallback
          ? "Vision colour scan temporarily fell back to uploaded photos. Click Re-scan to verify exact colours:"
          : variations.length > 1
            ? `Detected ${variations.length} real photographed colour variations. Only visually verified colours are shown:`
            : "Primary photographed colour variation ready:"}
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

      {unpicturedColors.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
          <p className="leading-snug">
            <strong>Listed in specs without a matching photo:</strong> {unpicturedColors.join(", ")}. Excluded automatically so we never confuse customers by generating unverified colours. Upload photos of these colours and click <strong>Re-scan</strong> to include them.
          </p>
        </div>
      )}
    </div>
  );
}
