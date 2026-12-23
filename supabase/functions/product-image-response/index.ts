import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const TWILIO_ACCOUNT_SID = Deno.env.get("TWILIO_ACCOUNT_SID")!;
  const TWILIO_AUTH_TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN")!;
  const MESSAGING_SERVICE_SID = Deno.env.get("MESSAGING_SERVICE_SID") || "";
  const TWILIO_WHATSAPP_NUMBER = Deno.env.get("TWILIO_WHATSAPP_NUMBER") || "";

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    const payload = await req.json();
    console.log("Webhook payload received:", JSON.stringify(payload));

    const { record, type } = payload;

    // Only process new messages from the AI
    if (type !== "INSERT") {
      return new Response("Skipping non-INSERT event", { status: 200 });
    }

    if (record.role !== "ai") {
      return new Response("Skipping non-AI message", { status: 200 });
    }

    const { content: message, conversation_id } = record;

    if (!message || !conversation_id) {
      return new Response("Missing message or conversation ID", { status: 200 });
    }

    // --- 1. Fetch conversation to get phone number ---
    const { data: convo, error: convoError } = await supabase
      .from("conversations")
      .select("customer_phone")
      .eq("id", conversation_id)
      .single();

    if (convoError || !convo?.customer_phone) {
      console.error("Error fetching conversation:", convoError);
      return new Response("Could not find conversation", { status: 200 });
    }

    const phone_number = convo.customer_phone;

    // --- 2. Fetch available products with images ---
    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("id, name, category, price, currency, description, images")
      .eq("status", "active");

    if (productsError) throw productsError;
    if (!products || products.length === 0) {
      return new Response("No products found", { status: 200 });
    }

    const normalizeText = (value: string) =>
      value.toLowerCase().replace(/[""'']/g, "").replace(/\s+/g, " ").trim();

    const findMatchingProduct = (rawName: string) => {
      const stripCategory = rawName.replace(/\s*\([^)]*\)\s*$/, "").trim();
      const candidates = [normalizeText(rawName), normalizeText(stripCategory)].filter(Boolean);

      for (const target of candidates) {
        const exact = products.find((p: any) => normalizeText(p.name || "") === target);
        if (exact) return exact;
      }

      let bestMatch: any = null;
      let bestLen = 0;
      for (const target of candidates) {
        for (const p of products) {
          const pNorm = normalizeText(p.name || "");
          if (pNorm && (pNorm.includes(target) || target.includes(pNorm)) && pNorm.length > bestLen) {
            bestLen = pNorm.length;
            bestMatch = p;
          }
        }
      }
      if (bestMatch) return bestMatch;

      const tokens = (candidates[1] || candidates[0] || "").split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
      if (tokens.length === 0) return null;

      let bestScore = 0;
      let scored: any = null;
      for (const p of products) {
        const nameNorm = normalizeText(p.name || "");
        const haystack = `${nameNorm} ${normalizeText(p.category || "")} ${normalizeText(p.description || "")}`;
        const hits = tokens.filter((t) => haystack.includes(t)).length;
        const nameHits = tokens.filter((t) => nameNorm.includes(t)).length;
        const ratio = hits / tokens.length;
        const score = hits * 2 + nameHits * 3 + ratio;
        if (hits >= Math.min(2, tokens.length) && ratio >= 0.5 && score > bestScore) {
          bestScore = score;
          scored = p;
        }
      }
      return scored;
    };

    // --- 3. Detect requested images using {{Product Name}} or {{Product Name|all}} tags ---
    const imageTagRegex = /\{\{([^}]+)\}\}/g;
    const requestedTags: Array<{ name: string; explicitAll: boolean }> = [];
    let match;
    while ((match = imageTagRegex.exec(message)) !== null) {
      const parts = match[1].trim().split("|").map((s) => s.trim());
      const modifier = (parts[1] || "").toLowerCase();
      requestedTags.push({
        name: parts[0] || match[1].trim(),
        explicitAll: modifier === "all" || modifier === "multi" || modifier === "photos",
      });
    }

    if (requestedTags.length === 0) {
      console.log("No {{Product Name}} tags detected in message.");
      return new Response("No image tags detected", { status: 200 });
    }

    const detectedEntries: Array<{ product: any; explicitAll: boolean }> = [];
    const seenIds = new Set<string>();
    for (const tag of requestedTags) {
      const product = findMatchingProduct(tag.name);
      if (product) {
        if (!seenIds.has(product.id)) {
          seenIds.add(product.id);
          detectedEntries.push({ product, explicitAll: tag.explicitAll });
        } else {
          const existing = detectedEntries.find((e) => e.product.id === product.id);
          if (existing) existing.explicitAll = true;
        }
      } else {
        console.warn(`AI requested image for "${tag.name}" but it was not found in active products.`);
      }
      if (detectedEntries.length >= 6) break;
    }

    if (detectedEntries.length === 0) {
      console.log("No valid products found for requested tags.");
      return new Response("No valid products found", { status: 200 });
    }

    console.log(`Detected ${detectedEntries.length} products: ${detectedEntries.map(p => p.product.name).join(", ")}`);

    if (!MESSAGING_SERVICE_SID && !TWILIO_WHATSAPP_NUMBER) {
      throw new Error("Twilio sender missing: set MESSAGING_SERVICE_SID or TWILIO_WHATSAPP_NUMBER.");
    }

    const getOrderedImageUrls = (product: any, maxCount: number): string[] => {
      if (!Array.isArray(product.images)) return [];
      const seen = new Set<string>();
      const preferred: string[] = [];
      const secondary: string[] = [];
      for (const raw of product.images) {
        if (typeof raw !== "string") continue;
        const trimmed = raw.trim();
        if (!/^https?:\/\/\S+/i.test(trimmed)) continue;
        const clean = trimmed.replace(/ /g, "%20");
        if (seen.has(clean)) continue;
        seen.add(clean);
        const pathOnly = clean.split("?")[0].toLowerCase();
        if (/\.(jpe?g|png)$/i.test(pathOnly) || !/\.(webp|jfif|avif|svg)$/i.test(pathOnly)) {
          preferred.push(clean);
        } else {
          secondary.push(clean);
        }
      }
      return (preferred.length > 0 ? [...preferred, ...secondary] : secondary).slice(0, maxCount);
    };

    const mediaItems: Array<{ product: any; imageUrl: string; photoIndex: number; totalPhotos: number }> = [];
    for (const entry of detectedEntries) {
      const limit = entry.explicitAll ? 5 : 1;
      const urls = getOrderedImageUrls(entry.product, limit);
      urls.forEach((imageUrl, idx) => {
        if (mediaItems.length < 8) {
          mediaItems.push({ product: entry.product, imageUrl, photoIndex: idx + 1, totalPhotos: urls.length });
        }
      });
    }

    // --- 4. Send WhatsApp Media Messages via Twilio ---
    let sentCount = 0;
    for (const { product, imageUrl, photoIndex, totalPhotos } of mediaItems) {
      const photoTag = totalPhotos > 1 ? ` (Photo ${photoIndex}/${totalPhotos})` : "";
      console.log(`Sending image${photoTag} for ${product.name} to ${phone_number}. URL: ${imageUrl}`);
      
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;
      const params = new URLSearchParams();
      params.append("To", phone_number.startsWith("whatsapp:") ? phone_number : `whatsapp:${phone_number}`);
      if (MESSAGING_SERVICE_SID) {
        params.append("MessagingServiceSid", MESSAGING_SERVICE_SID);
      } else {
        params.append("From", TWILIO_WHATSAPP_NUMBER.startsWith("whatsapp:") ? TWILIO_WHATSAPP_NUMBER : `whatsapp:${TWILIO_WHATSAPP_NUMBER}`);
      }
      params.append("Body", `✨ *${String(product.name).trim()}*${photoTag} — ${product.currency || "MWK"} ${Number(product.price || 0).toLocaleString()}`);
      params.append("MediaUrl", imageUrl);

      try {
        const response = await fetch(twilioUrl, {
          method: "POST",
          headers: {
            "Authorization": "Basic " + btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params,
        });

        const resultText = await response.text();
        if (!response.ok) {
          console.error(`Twilio Error for ${product.name}: ${resultText}`);
        } else {
          sentCount++;
          console.log(`Successfully sent image${photoTag} for ${product.name}.`);
        }
      } catch (twilioErr: any) {
        console.error(`Fetch error calling Twilio for ${product.name}:`, twilioErr.message);
      }

      if (mediaItems.length > 1) {
        await new Promise(resolve => setTimeout(resolve, 600));
      }
    }

    return new Response(JSON.stringify({ success: true, count: sentCount }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error: any) {
    console.error("Critical error in product-image-response:", error.message);
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
