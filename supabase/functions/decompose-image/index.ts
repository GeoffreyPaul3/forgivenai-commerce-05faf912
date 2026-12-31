import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

function normalizeDeclaredColors(productColors: unknown): string[] {
  const rawList = Array.isArray(productColors)
    ? productColors
    : typeof productColors === "string"
      ? [productColors]
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of rawList) {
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

function normalizeImageUrls(imageUrl?: string, imageUrls?: unknown): string[] {
  const candidates: string[] = [];
  if (Array.isArray(imageUrls)) {
    for (const u of imageUrls) {
      if (typeof u === "string" && /^https?:\/\/\S+/i.test(u.trim())) {
        candidates.push(u.trim().replace(/ /g, "%20"));
      }
    }
  }
  if (typeof imageUrl === "string" && /^https?:\/\/\S+/i.test(imageUrl.trim())) {
    const primary = imageUrl.trim().replace(/ /g, "%20");
    if (!candidates.includes(primary)) candidates.unshift(primary);
  }
  return Array.from(new Set(candidates)).slice(0, 8);
}

function canonicalColorKey(colorName: string): string {
  return String(colorName || "")
    .toLowerCase()
    .replace(/\b(jet|deep|dark|light|bright|soft|pale|rich|classic|warm|cool|vibrant|pastel|solid)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function colorMatches(a: string, b: string): boolean {
  const na = String(a || "").toLowerCase().trim();
  const nb = String(b || "").toLowerCase().trim();
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const ca = canonicalColorKey(na);
  const cb = canonicalColorKey(nb);
  return Boolean(ca && cb && (ca === cb || ca.includes(cb) || cb.includes(ca)));
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json();
    const {
      imageUrl,
      imageUrls,
      productId,
      productName = "",
      productCategory = "",
      productColors = [],
      forceRegenerate = false,
    } = body;

    const allImageUrls = normalizeImageUrls(imageUrl, imageUrls);
    if (allImageUrls.length === 0) throw { status: 400, message: "imageUrl or imageUrls is required" };

    const declaredColors = normalizeDeclaredColors(productColors);

    const QWEN_API_KEY = Deno.env.get("QWEN_API_KEY") || "";
    if (!QWEN_API_KEY) throw { status: 500, message: "Missing QWEN_API_KEY" };

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") || "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""
    );

    const hashData = new TextEncoder().encode(
      `v5_${productId || 'no-id'}_${allImageUrls.join('|')}_${declaredColors.join(',')}`
    );
    const hashBuffer = await crypto.subtle.digest("SHA-256", hashData);
    const cacheKey = "decompose_v5_" + Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, '0')).join('');

    console.log(`[decompose-image] Starting v5 for ${allImageUrls.length} image(s), declaredColors=${JSON.stringify(declaredColors)}. Cache key: ${cacheKey}`);

    if (!forceRegenerate) {
      const { data: cached } = await supabase.from("ugc_cache").select("metadata").eq("cache_key", cacheKey).maybeSingle();
      if (cached && cached.metadata && Array.isArray(cached.metadata.variants) && cached.metadata.variants.length > 0) {
        console.log("[decompose-image] Cache hit!");
        return new Response(JSON.stringify({
          success: true,
          analysis: cached.metadata.analysis,
          variants: cached.metadata.variants,
          unpicturedColors: Array.isArray(cached.metadata.unpicturedColors) ? cached.metadata.unpicturedColors : [],
          cached: true,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const envVisionModel = Deno.env.get("QWEN_VISION_MODEL");
    const visionCandidates = Array.from(new Set([
      ...(envVisionModel ? [envVisionModel] : []),
      "qwen3-vl-plus",
      "qwen-vl-plus-latest",
      "qwen-vl-max-latest",
      "qwen-vl-plus",
      "qwen-vl-max",
    ]));

    async function callQwenVision(targetUrl: string, isSubRegion = false): Promise<any> {
      const regionNote = isSubRegion
        ? "This image is a zoomed section of a larger fashion collage containing additional colour variants on mannequins, hangers, or flat-lays. Detect EVERY SINGLE garment/item visible in this section."
        : "CRITICAL: Many product photos are COLLAGES combining a large main model on one side AND a grid of smaller colour-variant garments/dresses/shoes on mannequins or white background on the other side! Scan the ENTIRE image — left, center, right, top row, middle row, bottom row — and return EVERY SINGLE distinct physical garment/colour visible (even smaller grid thumbnails!).";

      const colorHint = declaredColors.length > 0
        ? `Catalog product "${productName || productCategory || 'Item'}" (reference specs only — do NOT invent colours that are not visually present in the photo; only label colours you ACTUALLY see): ${declaredColors.join(", ")}.`
        : `Catalog product: "${productName || productCategory || 'Item'}".`;

      const prompt = `You are an elite fashion catalog analyst. Detect ALL physical garment/product colour variations visually present in this image.
${regionNote}
${colorHint}

YOUR GOAL: Return every distinct physical garment, outfit (top + bottom together), or shoe item ACTUALLY VISIBLE in the photo, with its exact visual colour name, garment type, view ("front", "back", or "side"), and TIGHT normalized 2D bounding box [ymin, xmin, ymax, xmax] (0 to 1000 scale).

CRITICAL RULES:
- NEVER stop after the hero/largest model if there are smaller colour-variant thumbnails beside or below it! List ALL of them (e.g. if there are 1 hero + 6 smaller dresses = 7 items total!).
- Keep EVERY box_2d TIGHT to that single garment/mannequin so neighboring dresses in a collage do NOT bleed into the crop edge!
- For a full dress or two-piece outfit, cover from collar/shoulders down to hem.
- Only report colours you 100% visually SEE in this image. Never fabricate unpictured colours.
- Use specific real colour names: "Burgundy Wine", "Jet Black", "Forest Green", "Olive Green", "Emerald Green", "Ivory White", "Cream Beige", "Dusty Pink", "Navy Blue", "Royal Blue", "Sky Blue", "Charcoal Grey", "Mustard Yellow", "Rust Brown", "Camel Brown", etc.
- Order items LEFT to RIGHT, TOP to BOTTOM.
- If the layout is a hero + grid, use "arrangement": "collage_grid". Otherwise use "single", "horizontal_N", "vertical_N", or "grid_RxC".

Return ONLY valid JSON (no markdown, no explanation):
{
  "totalPhysicalCount": 7,
  "arrangement": "collage_grid",
  "items": [
    { "position": 1, "name": "Burgundy Wine", "garmentType": "Dress", "view": "front", "box_2d": [40, 15, 960, 395], "confidence": 97 },
    { "position": 2, "name": "Forest Green", "garmentType": "Dress", "view": "front", "box_2d": [40, 410, 490, 595], "confidence": 94 }
  ]
}`;

      let res: Response | null = null;
      let lastErrText = "";
      for (const model of visionCandidates) {
        try {
          const attemptRes = await fetch("https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation", {
            method: "POST",
            headers: { "Authorization": `Bearer ${QWEN_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              input: {
                messages: [{
                  role: "user",
                  content: [{ image: targetUrl }, { text: prompt }]
                }]
              }
            }),
            signal: AbortSignal.timeout(25000),
          });
          if (attemptRes.ok) {
            res = attemptRes;
            break;
          }
          lastErrText = await attemptRes.text();
          if (attemptRes.status === 404 || lastErrText.toLowerCase().includes("model_not_found") || lastErrText.toLowerCase().includes("model not exist")) {
            continue;
          }
          break;
        } catch (err: any) {
          lastErrText = err?.message || String(err);
        }
      }

      if (!res) throw new Error(`Qwen VL error: ${lastErrText}`);
      const data = await res.json();
      const rawContent = data.output?.choices?.[0]?.message?.content?.[0]?.text || "{}";
      const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
      try {
        return JSON.parse(jsonMatch ? jsonMatch[0] : "{}");
      } catch {
        return { totalPhysicalCount: 1, items: [], arrangement: "single" };
      }
    }

    type CropBox = { x: number; y: number; w: number; h: number };
    function getCropSections(arr: string, count: number, w: number, h: number): CropBox[] {
      const n = Math.max(1, count);
      if (arr.startsWith("horizontal_") || arr === "horizontal") {
        const colW = Math.floor(w / n);
        return Array.from({ length: n }, (_, i) => ({ x: i * colW, y: 0, w: i === n - 1 ? w - i * colW : colW, h }));
      }
      if (arr.startsWith("vertical_") || arr === "vertical") {
        const rowH = Math.floor(h / n);
        return Array.from({ length: n }, (_, i) => ({ x: 0, y: i * rowH, w, h: i === n - 1 ? h - i * rowH : rowH }));
      }
      if (arr.startsWith("grid_")) {
        const parts = (arr.split('_')[1] || "2x2").split('x');
        const rows = parseInt(parts[0]) || 2;
        const cols = parseInt(parts[1]) || 2;
        const rowH = Math.floor(h / rows);
        const colW = Math.floor(w / cols);
        const grids: CropBox[] = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            grids.push({
              x: c * colW,
              y: r * rowH,
              w: c === cols - 1 ? w - c * colW : colW,
              h: r === rows - 1 ? h - r * rowH : rowH,
            });
          }
        }
        return grids.slice(0, n);
      }
      return [{ x: 0, y: 0, w, h }];
    }

    const { Image } = await import("https://deno.land/x/imagescript@1.2.15/mod.ts");
    const variants: any[] = [];
    const analyses: any[] = [];

    for (let imgIdx = 0; imgIdx < allImageUrls.length; imgIdx++) {
      const srcUrl = allImageUrls[imgIdx];
      let analysisResult: any = { totalPhysicalCount: 1, items: [], arrangement: "single" };
      try {
        analysisResult = await callQwenVision(srcUrl);
      } catch (visErr) {
        console.warn(`[decompose-image] Vision failed on image ${imgIdx + 1} (${srcUrl}):`, visErr);
        const fallbackColor = declaredColors[imgIdx] || productName || `Variation ${imgIdx + 1}`;
        variants.push({
          url: srcUrl,
          details: {
            variationId: variants.length + 1,
            name: `${fallbackColor} ${productCategory || "Product"}`.trim(),
            primaryColor: fallbackColor,
            sourceImageColor: fallbackColor,
            garmentType: productCategory || "Product",
            confidence: 88,
            view: "Front",
            sourceImageIndex: imgIdx,
            sourceImageItemCount: 1,
            isVisionFallback: true,
            hasPhotoProof: true,
          }
        });
        continue;
      }

      analyses.push(analysisResult);
      const rawItems: any[] = Array.isArray(analysisResult.items) ? analysisResult.items : [];
      const arrangement: string = String(analysisResult.arrangement || "single");
      const physicalCount = Math.max(1, Number(analysisResult.totalPhysicalCount || rawItems.length || 1));

      // Filter out duplicate/back views only when a front view of the same colour is present in the batch
      const hasAnyFront = rawItems.some((it) => String(it?.view || "front").toLowerCase() === "front");
      const validItems = rawItems.filter((it) => {
        const view = String(it?.view || "front").toLowerCase();
        if (hasAnyFront && view === "back" && rawItems.length > 1) return false;
        if (Array.isArray(it?.box_2d) && it.box_2d.length === 4 && rawItems.length > 1) {
          const [ymin, xmin, ymax, xmax] = it.box_2d.map(Number);
          const boxW = xmax - xmin;
          const boxH = ymax - ymin;
          // Allow smaller grid thumbnails inside 3-5 column collages while still rejecting tiny noise slivers
          if (!Number.isFinite(boxW) || !Number.isFinite(boxH) || boxW < 70 || boxH < 110) {
            console.warn(`[decompose-image] Skipping sliver box_2d for "${it.name}": [${it.box_2d.join(',')}]`);
            return false;
          }
        }
        return true;
      });

      const effectiveItems = validItems.length > 0 ? validItems : (rawItems.slice(0, 1).length > 0 ? rawItems.slice(0, 1) : [{
        name: declaredColors[imgIdx] || productCategory || "Primary",
        garmentType: productCategory || "Product",
        confidence: 92,
        view: "front",
      }]);

      // Helper to upload a decoded crop region temporarily for a focused second-pass collage sweep
      async function runSubRegionSweepIfUnderDetected(
        decoded: any,
        W: number,
        H: number,
        currentItems: any[]
      ): Promise<any[]> {
        if (currentItems.length !== 1 || !Array.isArray(currentItems[0]?.box_2d) || currentItems[0].box_2d.length !== 4) {
          return currentItems;
        }
        const [ymin, xmin, ymax, xmax] = currentItems[0].box_2d.map(Number);
        const rightGap = 1000 - xmax;
        const leftGap = xmin;
        const bottomGap = 1000 - ymax;

        let subBox: { x: number; y: number; w: number; h: number } | null = null;
        if (rightGap >= 300) {
          const startX = Math.max(0, Math.round((xmax / 1000) * W) - Math.round(W * 0.02));
          subBox = { x: startX, y: 0, w: W - startX, h: H };
        } else if (leftGap >= 300) {
          const endX = Math.min(W, Math.round((xmin / 1000) * W) + Math.round(W * 0.02));
          subBox = { x: 0, y: 0, w: endX, h: H };
        } else if (bottomGap >= 300) {
          const startY = Math.max(0, Math.round((ymax / 1000) * H) - Math.round(H * 0.02));
          subBox = { x: 0, y: startY, w: W, h: H - startY };
        }
        if (!subBox || subBox.w < 100 || subBox.h < 100) return currentItems;

        try {
          console.log(`[decompose-image] Under-detected collage (${currentItems.length} item). Running second-pass sweep on unscanned region...`);
          const subCrop = decoded.clone().crop(subBox.x, subBox.y, subBox.w, subBox.h);
          const subPng = await subCrop.encode(1);
          const subFile = `decomposed/tmp_${cacheKey}_img${imgIdx + 1}_sweep.png`;
          const { error: subUpErr } = await supabase.storage
            .from("ugc-assets")
            .upload(subFile, subPng, { contentType: "image/png", upsert: true });
          if (subUpErr) return currentItems;

          const subUrl = supabase.storage.from("ugc-assets").getPublicUrl(subFile).data.publicUrl;
          const subResult = await callQwenVision(subUrl, true);
          const subItems: any[] = Array.isArray(subResult?.items) ? subResult.items : [];
          if (subItems.length === 0) return currentItems;

          const mappedSub = subItems
            .filter((it) => Array.isArray(it?.box_2d) && it.box_2d.length === 4)
            .map((it) => {
              const [sy1, sx1, sy2, sx2] = it.box_2d.map(Number);
              const absX1 = subBox!.x + (sx1 / 1000) * subBox!.w;
              const absY1 = subBox!.y + (sy1 / 1000) * subBox!.h;
              const absX2 = subBox!.x + (sx2 / 1000) * subBox!.w;
              const absY2 = subBox!.y + (sy2 / 1000) * subBox!.h;
              return {
                ...it,
                box_2d: [
                  Math.round((absY1 / H) * 1000),
                  Math.round((absX1 / W) * 1000),
                  Math.round((absY2 / H) * 1000),
                  Math.round((absX2 / W) * 1000),
                ],
              };
            })
            .filter((it) => {
              const [y1, x1, y2, x2] = it.box_2d;
              if (x2 - x1 < 70 || y2 - y1 < 110) return false;
              // Skip if center overlaps hero box from pass 1 (avoid duplicate hero crop)
              const cx = (x1 + x2) / 2;
              const cy = (y1 + y2) / 2;
              if (cx >= xmin && cx <= xmax && cy >= ymin && cy <= ymax) return false;
              return true;
            });

          // Clean up temporary sweep image best-effort
          supabase.storage.from("ugc-assets").remove([subFile]).catch(() => {});

          if (mappedSub.length > 0) {
            console.log(`[decompose-image] Second-pass sweep recovered ${mappedSub.length} additional colour variant(s)!`);
            return [...currentItems, ...mappedSub];
          }
        } catch (sweepErr) {
          console.warn("[decompose-image] Second-pass sweep failed:", sweepErr);
        }
        return currentItems;
      }

      const singleBoxLeavesLargeRegion = (() => {
        if (effectiveItems.length !== 1) return false;
        const b = effectiveItems[0]?.box_2d;
        if (!Array.isArray(b) || b.length !== 4) return false;
        const [ymin, xmin, ymax, xmax] = b.map(Number);
        return (1000 - xmax >= 300) || (xmin >= 300) || (1000 - ymax >= 300);
      })();

      // Single item filling the whole photo: use clean original URL directly (no crop needed)
      if (effectiveItems.length === 1 && !singleBoxLeavesLargeRegion && (physicalCount <= 1 || arrangement === "single")) {
        const item = effectiveItems[0];
        const colorName = String(item.name || declaredColors[imgIdx] || "Default").trim();
        const garmentType = String(item.garmentType || productCategory || "Product").trim();
        variants.push({
          url: srcUrl,
          details: {
            variationId: variants.length + 1,
            name: `${colorName} ${garmentType}`.trim(),
            primaryColor: colorName,
            sourceImageColor: colorName,
            garmentType,
            confidence: Number(item.confidence) || 94,
            view: "Front",
            sourceImageIndex: imgIdx,
            sourceImageItemCount: 1,
            hasPhotoProof: true,
          }
        });
        continue;
      }

      // Composite collage inside this image: decode, optionally sweep unscanned grid, & tightly crop each real item
      try {
        const imgRes = await fetch(srcUrl, { signal: AbortSignal.timeout(15000) });
        if (!imgRes.ok) throw new Error(`HTTP ${imgRes.status} fetching ${srcUrl}`);
        const imgBuffer = new Uint8Array(await imgRes.arrayBuffer());
        const decodedImage = await Image.decode(imgBuffer);
        const W = decodedImage.width;
        const H = decodedImage.height;

        const sweptItems = singleBoxLeavesLargeRegion
          ? await runSubRegionSweepIfUnderDetected(decodedImage, W, H, effectiveItems)
          : effectiveItems;

        const fallbackSections = getCropSections(arrangement, sweptItems.length, W, H);

        for (let i = 0; i < sweptItems.length; i++) {
          const itemMeta = sweptItems[i];
          let section: CropBox;
          if (Array.isArray(itemMeta.box_2d) && itemMeta.box_2d.length === 4) {
            const [ymin, xmin, ymax, xmax] = itemMeta.box_2d.map(Number);
            const x = Math.max(0, Math.min(W - 1, Math.round((xmin / 1000) * W)));
            const y = Math.max(0, Math.min(H - 1, Math.round((ymin / 1000) * H)));
            const w = Math.max(40, Math.min(W - x, Math.round(((xmax - xmin) / 1000) * W)));
            const h = Math.max(60, Math.min(H - y, Math.round(((ymax - ymin) / 1000) * H)));
            section = { x, y, w, h };
          } else {
            section = fallbackSections[i] || fallbackSections[0] || { x: 0, y: 0, w: W, h: H };
          }

          let croppedUrl = srcUrl;
          try {
            const cropX = Math.max(0, Math.min(W - 1, section.x));
            const cropY = Math.max(0, Math.min(H - 1, section.y));
            const cropW = Math.max(1, Math.min(W - cropX, section.w));
            const cropH = Math.max(1, Math.min(H - cropY, section.h));
            const cropped = decodedImage.clone().crop(cropX, cropY, cropW, cropH);

            if (cropped.width < 256 || cropped.height < 256) {
              const scale = Math.max(256 / cropped.width, 256 / cropped.height);
              cropped.resize(Math.max(256, Math.round(cropped.width * scale)), Math.max(256, Math.round(cropped.height * scale)));
            }

            const pngBuffer = await cropped.encode(1);
            const fileName = `decomposed/${cacheKey}_img${imgIdx + 1}_v${i + 1}.png`;
            const { error: uploadError } = await supabase.storage
              .from("ugc-assets")
              .upload(fileName, pngBuffer, { contentType: "image/png", upsert: true });

            if (!uploadError) {
              croppedUrl = supabase.storage.from("ugc-assets").getPublicUrl(fileName).data.publicUrl;
            }
          } catch (cropErr) {
            console.warn(`[decompose-image] Crop failed for img ${imgIdx + 1} item ${i + 1}:`, cropErr);
          }

          const colorName = String(itemMeta.name || `Color ${variants.length + 1}`).trim();
          const garmentType = String(itemMeta.garmentType || productCategory || "Garment").trim();
          variants.push({
            url: croppedUrl,
            details: {
              variationId: variants.length + 1,
              name: `${colorName} ${garmentType}`.trim(),
              primaryColor: colorName,
              sourceImageColor: colorName,
              garmentType,
              confidence: Number(itemMeta.confidence) || 94,
              view: "Front",
              sourceImageIndex: imgIdx,
              sourceImageItemCount: sweptItems.length,
              isCroppedFromGroup: sweptItems.length > 1,
              hasPhotoProof: true,
              section,
            }
          });
        }
      } catch (decodeErr) {
        // E.g. WebP or unreadable collage format: preserve the detected colour metadata on the original image URL
        console.warn(`[decompose-image] Image decode fallback for ${srcUrl}:`, decodeErr);
        for (const itemMeta of effectiveItems) {
          const colorName = String(itemMeta.name || declaredColors[imgIdx] || `Color ${variants.length + 1}`).trim();
          const garmentType = String(itemMeta.garmentType || productCategory || "Garment").trim();
          variants.push({
            url: srcUrl,
            details: {
              variationId: variants.length + 1,
              name: `${colorName} ${garmentType}`.trim(),
              primaryColor: colorName,
              sourceImageColor: colorName,
              garmentType,
              confidence: Number(itemMeta.confidence) || 90,
              view: "Front",
              sourceImageIndex: imgIdx,
              sourceImageItemCount: effectiveItems.length,
              hasPhotoProof: true,
            }
          });
        }
      }
    }

    // Smart Deduplication:
    // 1. Prefer clean SOLO photos (sourceImageItemCount === 1) over crops or multi-garment group shots.
    // 2. If a product has both a group photo (e.g. 2 dresses side-by-side) AND solo photos for those colours,
    //    keep ONLY the clean solo shot per unique colour so a 2-dress product shows 2 cards, never 3!
    const dedupedByColor = new Map<string, any>();
    const uncoloredVariants: any[] = [];
    for (const v of variants) {
      const cKey = canonicalColorKey(v.details?.primaryColor || "");
      const isSolo = (Number(v.details?.sourceImageItemCount) || 1) === 1 && !v.details?.isCroppedFromGroup;
      if (!cKey) {
        uncoloredVariants.push(v);
        continue;
      }
      if (!dedupedByColor.has(cKey)) {
        dedupedByColor.set(cKey, v);
      } else {
        const existing = dedupedByColor.get(cKey)!;
        const existingIsSolo = (Number(existing.details?.sourceImageItemCount) || 1) === 1 && !existing.details?.isCroppedFromGroup;
        if (isSolo && !existingIsSolo) {
          console.log(`[decompose-image] Replacing group crop with cleaner solo shot for colour "${v.details?.primaryColor}"`);
          dedupedByColor.set(cKey, v);
        } else {
          console.log(`[decompose-image] Deduplicating extra photo/angle for colour "${v.details?.primaryColor}"`);
        }
      }
    }
    let dedupedVariants: any[] = [
      ...Array.from(dedupedByColor.values()),
      ...uncoloredVariants,
    ];
    // Drop any multi-colour label (e.g. "Green and Pink") when individual solo colours already exist
    if (dedupedVariants.length > 1) {
      const singleKeys = Array.from(dedupedByColor.keys()).filter((k) => !/\b(and|with)\b|[,/|&]/.test(k));
      dedupedVariants = dedupedVariants.filter((v) => {
        const rawLabel = String(v.details?.primaryColor || "").toLowerCase();
        const isMultiLabel = /\b(and|with)\b|[,/|&]/.test(rawLabel);
        if (!isMultiLabel) return true;
        const matchedSingles = singleKeys.filter((sk) => rawLabel.includes(sk));
        return matchedSingles.length < 2;
      });
    }

    let finalVariants = dedupedVariants.length > 0 ? dedupedVariants : [{
      url: allImageUrls[0],
      details: {
        variationId: 1,
        name: productName || productCategory || "Primary Variation",
        primaryColor: declaredColors[0] || "Original",
        sourceImageColor: declaredColors[0] || "Original",
        garmentType: productCategory || "Product",
        confidence: 90,
        view: "Front",
      }
    }];

    // Strict 100% photo accuracy: NEVER clone the first colour's photo to fabricate unpictured spec variants!
    // Instead, track any declared DB colours that were not visually found in any uploaded photo separately
    // so the UI warns the team rather than showing misleading duplicate thumbnails to customers.
    const unpicturedColors: string[] = [];
    if (declaredColors.length > 0) {
      for (const declColor of declaredColors) {
        const covered = finalVariants.some((v) =>
          colorMatches(v.details?.primaryColor || "", declColor)
        );
        if (!covered) {
          unpicturedColors.push(declColor);
        }
      }
    }

    finalVariants = finalVariants.map((v, idx) => ({
      ...v,
      details: { ...v.details, variationId: idx + 1, hasPhotoProof: true },
    }));

    const summaryAnalysis = {
      ...(analyses[0] || {}),
      sourceImageCount: allImageUrls.length,
      distinctColorCount: finalVariants.length,
      unpicturedColors,
      garments: finalVariants.map((v) => v.details),
    };

    await supabase.from("ugc_cache").upsert({
      cache_key: cacheKey,
      metadata: {
        analysis: summaryAnalysis,
        variants: finalVariants,
        unpicturedColors,
        timestamp: new Date().toISOString(),
      }
    });

    return new Response(JSON.stringify({
      success: true,
      analysis: summaryAnalysis,
      variants: finalVariants,
      unpicturedColors,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (error: any) {
    console.error("Decomposition error:", error);
    return new Response(JSON.stringify({
      error: error.message || "Failed to decompose image",
      status: error.status || 500,
    }), {
      status: error.status || 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
