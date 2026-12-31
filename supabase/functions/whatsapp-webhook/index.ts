import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const TWILIO_ACCOUNT_SID = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
const TWILIO_AUTH_TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
const MESSAGING_SERVICE_SID = Deno.env.get("MESSAGING_SERVICE_SID") || "";

const TEMPLATES = {
  GENERAL_RESPONSE: "HX3f4272c07d1cacefdba31d2105e4a673",
  REENGAGEMENT: "HX39a275e1cb9bb272e0a2ad0f8bebbf3b",
  ORDER_CONFIRMATION: "HX5666afd4161a3eea9cb78e1343ae5107",
  ORDER_STATUS: "HX7f92e1e88e48643c35d41e78b21dbadf",
  SUPPORT_FOLLOWUP: "HX9d273c5d75f7e5d73402f090afd5f99c",
  ORDER_TRACKING: "HX1931643177fbfd2fe579809f4a99060b",
};

function getSupabase() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

const DEFAULT_QWEN_BASE_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const MODEL_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

const FALLBACK_TEXT_MODELS = [
  "qwen-plus-latest",
  "qwen3.7-plus",
  "qwen3.5-plus",
  "qwen-plus",
  "qwen-max-latest",
  "qwen-turbo-latest",
];

const FALLBACK_VISION_MODELS = [
  "qwen3-vl-plus",
  "qwen-vl-plus-latest",
  "qwen-vl-max-latest",
  "qwen-vl-plus",
  "qwen-vl-max",
  "qwen3.7-plus",
  "qwen3.5-plus",
];

const EXCLUDED_MODEL_KEYWORDS = [
  "embedding", "rerank", "audio", "tts", "asr", "ocr",
  "realtime", "live", "coder", "math", "image", "video", "wan", "mt-",
];

let cachedModelIds: string[] | null = null;
let cachedAt = 0;

function scoreQwenModelRecency(id: string, isVision: boolean): number {
  const lower = id.toLowerCase();
  if (!lower.startsWith("qwen")) return -1;
  if (EXCLUDED_MODEL_KEYWORDS.some((kw) => lower.includes(kw))) return -1;

  const hasVl = lower.includes("-vl");
  if (isVision && !hasVl && !lower.includes("omni")) return -1;
  if (!isVision && hasVl) return -1;

  let score = 0;
  if (lower.endsWith("-latest")) score += 10_000;
  const verMatch = lower.match(/^qwen(\d+(?:\.\d+)?)/);
  if (verMatch) score += parseFloat(verMatch[1]) * 1_000;
  if (lower.includes("plus")) score += 300;
  else if (lower.includes("max")) score += 250;
  else if (lower.includes("flash")) score += 200;
  else if (lower.includes("turbo")) score += 150;
  if (!/\d{4}-\d{2}-\d{2}/.test(lower)) score += 50;
  return score;
}

async function getLiveQwenModelIds(apiKey: string, baseUrl: string, forceRefresh = false): Promise<string[]> {
  const now = Date.now();
  if (!forceRefresh && cachedModelIds && (now - cachedAt) < MODEL_CACHE_TTL_MS) {
    return cachedModelIds;
  }
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.ok) {
      const data = await res.json();
      const ids = (data?.data ?? []).map((item: any) => item?.id).filter(Boolean);
      if (ids.length > 0) {
        cachedModelIds = ids;
        cachedAt = now;
        return ids;
      }
    }
  } catch (err) {
    console.warn("[Qwen] Could not list live models; using curated fallbacks:", err);
  }
  return cachedModelIds ?? [];
}

async function getCandidateQwenModels(apiKey: string, baseUrl: string, isVision: boolean, forceRefresh = false): Promise<string[]> {
  const envOverride = isVision
    ? Deno.env.get("QWEN_VISION_MODEL")
    : Deno.env.get("QWEN_MODEL");
  const liveIds = await getLiveQwenModelIds(apiKey, baseUrl, forceRefresh);
  const rankedLive = liveIds
    .map((id) => ({ id, score: scoreQwenModelRecency(id, isVision) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.id);
  const defaults = isVision ? FALLBACK_VISION_MODELS : FALLBACK_TEXT_MODELS;
  return Array.from(new Set([...(envOverride ? [envOverride] : []), ...rankedLive, ...defaults]));
}

function isModelUnavailableError(status: number, errText: string): boolean {
  const lower = errText.toLowerCase();
  return status === 404 || lower.includes("model_not_found") || lower.includes("model not exist");
}

function extractChatText(data: any): string {
  const raw = data?.choices?.[0]?.message?.content;
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw)) {
    return raw.map((part: any) => (typeof part === "string" ? part : part?.text ?? "")).join("").trim();
  }
  return "";
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function callQwenWithFallback(
  apiKey: string,
  messages: any[],
  isVision: boolean
): Promise<{ text: string; model: string }> {
  const baseUrl = (Deno.env.get("QWEN_BASE_URL") || DEFAULT_QWEN_BASE_URL).replace(/\/+$/, "");
  let candidates = await getCandidateQwenModels(apiKey, baseUrl, isVision, false);
  let refreshedOnMiss = false;
  let lastError = "No models attempted";

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7,
        max_tokens: 1024,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`[${isVision ? "Vision" : "AI"}] Qwen error (model=${model}, status=${res.status}):`, errText);
      lastError = `${model} [${res.status}]: ${errText.slice(0, 300)}`;
      if (isModelUnavailableError(res.status, errText)) {
        if (!refreshedOnMiss) {
          refreshedOnMiss = true;
          cachedModelIds = null;
          candidates = await getCandidateQwenModels(apiKey, baseUrl, isVision, true);
        }
        continue;
      }
      if (isVision && (res.status === 400 || res.status === 422)) {
        continue;
      }
      throw new Error(`${isVision ? "Vision AI" : "AI"} error: ${res.status} - ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const text = extractChatText(data);
    if (!text) {
      console.warn(`[${isVision ? "Vision" : "AI"}] Empty response from model=${model}`);
      lastError = `Empty response from ${model}`;
      continue;
    }
    console.log(`[${isVision ? "Vision" : "AI"}] ✅ Responded via model=${data?.model || model}`);
    return { text, model: data?.model || model };
  }

  throw new Error(`All Qwen ${isVision ? "vision" : "text"} models failed. Last error: ${lastError}`);
}

async function callAI(apiKey: string, systemPrompt: string, history: any[], userMessage: string): Promise<string> {
  const cleanHistory = history.filter((m) => typeof m?.content === "string" && m.content.trim().length > 0);
  const { text } = await callQwenWithFallback(
    apiKey,
    [
      { role: "system", content: systemPrompt },
      ...cleanHistory,
      { role: "user", content: userMessage },
    ],
    false
  );
  return text || "Sorry, I couldn't process that.";
}

// ── Vision AI: Download Twilio-authenticated media and return base64 + clean MIME type ──
async function fetchTwilioMedia(
  url: string,
  accountSid: string,
  authToken: string,
  fallbackMediaType: string
): Promise<{ base64: string; mediaType: string }> {
  const res = await fetch(url, {
    headers: { Authorization: "Basic " + btoa(`${accountSid}:${authToken}`) },
    redirect: "follow",
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`Failed to fetch Twilio media: ${res.status} ${errBody.slice(0, 200)}`);
  }
  const rawContentType = res.headers.get("content-type") || fallbackMediaType || "image/jpeg";
  const cleanMime = rawContentType.split(";")[0].trim().toLowerCase();
  const mediaType = cleanMime.startsWith("image/") ? cleanMime : (fallbackMediaType.split(";")[0].trim().toLowerCase() || "image/jpeg");

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new Error("Twilio media response was empty");
  }
  const bytes = new Uint8Array(buffer);
  return { base64: uint8ToBase64(bytes), mediaType };
}

// ── Vision AI: Identify product in a customer screenshot and match to catalogue ──
async function callVisionAI(
  apiKey: string,
  imageBase64: string,
  mediaType: string,
  productList: string,
  history: any[],
  customerCaption = "",
  preferredLanguage: "chichewa" | "english" = "english"
): Promise<string> {
  const cleanMime = mediaType.split(";")[0].trim().toLowerCase() || "image/jpeg";
  const cleanHistory = history.filter((m) => typeof m?.content === "string" && m.content.trim().length > 0);
  const captionNote = customerCaption.trim()
    ? `\nThe customer also wrote: "${customerCaption.trim()}"`
    : "";
  const langInstruction = preferredLanguage === "chichewa"
    ? "\nLANGUAGE REQUIREMENT: Respond in warm, natural, respectful Malawian Chichewa (keeping exact catalogue product names, {{Product Name}} tags, MWK prices, and sizes in their original form so our system matches them cleanly)."
    : "\nLANGUAGE REQUIREMENT: Reply in the same language the customer uses (natural Malawian Chichewa if they wrote in Chichewa, English if they wrote in English).";

  const { text } = await callQwenWithFallback(
    apiKey,
    [
      {
        role: "system",
        content: `You are a sharp visual product recognition and bilingual (English & Chichewa) sales assistant for Forgiven Shopping Centre, Malawi's premium fashion & lifestyle brand. Carefully inspect customer photos and match them accurately to our active catalogue. Always quote prices in MWK and never invent products or prices that are not in the catalogue.${langInstruction}`,
      },
      ...cleanHistory.slice(-10),
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: `data:${cleanMime};base64,${imageBase64}` },
          },
          {
            type: "text",
            text: `A customer sent this product photo/screenshot on WhatsApp (e.g. from Instagram, Facebook, TikTok, or our shop).${captionNote}

YOUR TASK:
1. Carefully examine the item(s) in the image: garment/product type, exact colour, pattern, collar/sleeves/cut, material, accessories, and distinctive details.
2. Compare those visual details against our active catalogue below (names, categories, descriptions, colours, and sizes) to find the best match.
3. Reply warmly and concisely for WhatsApp with natural emojis.

IF WE CARRY IT (exact match or very close match):
- Confirm clearly that we have it (or a very similar piece) and check stock status if shown.
- State the exact product name, price in MWK, and available sizes/colours.
- If it's a single exact match from our catalogue, include {{Exact Product Name}} on its own mention so our system can send our official photo to confirm with the customer.
- Invite them to place an order (ask for their preferred size/colour if needed).

IF WE DO NOT CARRY IT:
- Say so politely and briefly describe what you saw in the image.
- Suggest the 1–2 closest alternatives from our active catalogue with prices in MWK (do NOT use {{}} tags when listing multiple alternatives).

OUR ACTIVE CATALOGUE:
${productList}`,
          },
        ],
      },
    ],
    true
  );

  return (
    text ||
    "I couldn't read that image clearly. Could you describe what you're looking for? 😊"
  );
}

async function validateTwilioRequest(req: Request, bodyText: string): Promise<boolean> {
  const bypass = Deno.env.get("BYPASS_TWILIO_AUTH") === "true";
  if (bypass) {
    console.warn("⚠️ BYPASSING TWILIO AUTHENTICATION (BYPASS_TWILIO_AUTH=true)");
    return true;
  }

  const signature = req.headers.get("x-twilio-signature");
  if (!signature) {
    console.error("Missing X-Twilio-Signature header");
    return false;
  }

  const twilioAuthToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  if (!twilioAuthToken) {
    console.error("TWILIO_AUTH_TOKEN not configured in environment");
    return false;
  }

  // Supabase Edge Functions often report internal URLs or HTTP instead of HTTPS.
  // We need to reconstruct the public URL exactly as Twilio sees it.
  const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
  const forwardedHost = req.headers.get("x-forwarded-host") || new URL(req.url).host;
  
  const urlObj = new URL(req.url);
  const publicUrl = `${forwardedProto}://${forwardedHost}/functions/v1/whatsapp-webhook${urlObj.search}`;

  const params = new URLSearchParams(bodyText);
  // Twilio sorts params by alphabetical order of keys
  const data = Array.from(params.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .reduce((acc, [key, val]) => acc + key + val, publicUrl);

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(twilioAuthToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  
  const hmac = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  const digest = btoa(String.fromCharCode(...new Uint8Array(hmac)));

  const matched = digest === signature;
  if (!matched) {
    console.error("❌ Twilio Signature Mismatch!");
    console.log("Details for troubleshooting:");
    console.log("- Public URL used for signing:", publicUrl);
    console.log("- Parameters signed:", Array.from(params.keys()).join(", "));
    console.log("- Received Signature:", signature);
    console.log("- Calculated Signature:", digest);
    console.warn("TIP: Ensure your TWILIO_AUTH_TOKEN in Supabase matches the account sending the message.");
  }

  return matched;
}

function normalizeProductText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[""'']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findMatchingProduct(rawName: string, products: any[] | null | undefined): any | null {
  if (!rawName || !products?.length) return null;
  const withoutParens = rawName.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const candidates = [normalizeProductText(rawName), normalizeProductText(withoutParens)].filter(Boolean);

  for (const target of candidates) {
    const exact = products.find((p) => normalizeProductText(p.name || "") === target);
    if (exact) return exact;
  }

  let bestSubMatch: any = null;
  let bestSubLen = 0;
  for (const target of candidates) {
    for (const p of products) {
      const pNorm = normalizeProductText(p.name || "");
      if (!pNorm) continue;
      if ((pNorm.includes(target) || target.includes(pNorm)) && pNorm.length > bestSubLen) {
        bestSubLen = pNorm.length;
        bestSubMatch = p;
      }
    }
  }
  if (bestSubMatch) return bestSubMatch;

  const tokenSource = candidates[1] || candidates[0];
  const tokens = tokenSource.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;

  let bestScore = 0;
  let scoredMatch: any = null;
  for (const p of products) {
    const nameNorm = normalizeProductText(p.name || "");
    const haystack = `${nameNorm} ${normalizeProductText(p.category || "")} ${normalizeProductText(p.description || "")}`;
    const hits = tokens.filter((tok) => haystack.includes(tok)).length;
    const nameHits = tokens.filter((tok) => nameNorm.includes(tok)).length;
    const ratio = hits / tokens.length;
    const score = hits * 2 + nameHits * 3 + ratio;
    if (hits >= Math.min(2, tokens.length) && ratio >= 0.5 && score > bestScore) {
      bestScore = score;
      scoredMatch = p;
    }
  }
  return scoredMatch;
}

function getValidProductImageUrls(product: any, limit = 6): string[] {
  if (!product || !Array.isArray(product.images)) return [];
  const seen = new Set<string>();
  const preferred: string[] = [];
  const secondary: string[] = [];
  for (const rawUrl of product.images) {
    if (typeof rawUrl !== "string") continue;
    const trimmed = rawUrl.trim();
    if (!/^https?:\/\/\S+/i.test(trimmed)) continue;
    const cleanUrl = trimmed.replace(/ /g, "%20");
    if (seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    const pathOnly = cleanUrl.split("?")[0].toLowerCase();
    if (/\.(jpe?g|png)$/i.test(pathOnly)) {
      preferred.push(cleanUrl);
    } else if (!/\.(webp|jfif|avif|svg)$/i.test(pathOnly)) {
      preferred.push(cleanUrl);
    } else {
      secondary.push(cleanUrl);
    }
  }
  const ordered = preferred.length > 0 ? [...preferred, ...secondary] : secondary;
  return ordered.slice(0, Math.max(1, limit));
}

function getValidProductImageUrl(product: any): string | null {
  return getValidProductImageUrls(product, 1)[0] || null;
}

function customerWantsMultiplePhotos(userMessage?: string): boolean {
  if (!userMessage) return false;
  return /\b(all|more|multiple|several|every|both|other|different|pictures?|photos?|images?|pics?|angles?|views?|colou?rs?|options?|send\s+\d+)\b/i.test(
    userMessage
  );
}

function extractAndCleanProductTags(
  rawText: string,
  products: any[] | null | undefined,
  userMessage?: string
): {
  cleanedText: string;
  mediaProducts: Array<{ product: any; imageUrl: string; photoIndex: number; totalPhotos: number }>;
} {
  const tagRegex = /\{\{([^}]+)\}\}/g;
  const parsedTags: Array<{ product: any; explicitAll: boolean; requestedCount: number; rawName: string }> = [];
  const seenProductIds = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(rawText)) !== null) {
    const rawInner = match[1].trim();
    const parts = rawInner.split("|").map((s) => s.trim());
    const tagName = parts[0] || rawInner;
    const modifier = (parts[1] || "").toLowerCase();
    const explicitAll = modifier === "all" || modifier === "multi" || modifier === "photos";
    const parsedNum = /^\d+$/.test(modifier) ? parseInt(modifier, 10) : 0;

    const product = findMatchingProduct(tagName, products);
    if (product) {
      if (!seenProductIds.has(product.id)) {
        seenProductIds.add(product.id);
        parsedTags.push({ product, explicitAll, requestedCount: parsedNum, rawName: tagName });
      } else {
        const existing = parsedTags.find((t) => t.product.id === product.id);
        if (existing) {
          existing.explicitAll = true;
        }
      }
    } else {
      console.warn(`[Media] Could not match catalogue product for tag "{{${rawInner}}}".`);
    }
    if (parsedTags.length >= 6) break;
  }

  const MAX_MEDIA_ITEMS = 8;
  const wantsMulti = customerWantsMultiplePhotos(userMessage);
  const mediaProducts: Array<{ product: any; imageUrl: string; photoIndex: number; totalPhotos: number }> = [];
  const seenUrls = new Set<string>();

  for (const tag of parsedTags) {
    if (mediaProducts.length >= MAX_MEDIA_ITEMS) break;
    const validUrls = getValidProductImageUrls(tag.product, 6);
    if (validUrls.length === 0) {
      console.warn(`[Media] Matched "${tag.product.name}" for tag "{{${tag.rawName}}}" but it has no valid HTTP image URL.`);
      continue;
    }

    const perProductLimit = tag.explicitAll
      ? Math.min(5, validUrls.length)
      : tag.requestedCount > 1
        ? Math.min(5, tag.requestedCount, validUrls.length)
        : parsedTags.length === 1 && wantsMulti
          ? Math.min(5, validUrls.length)
          : 1;

    const chosen = validUrls.filter((u) => !seenUrls.has(u)).slice(0, perProductLimit);
    chosen.forEach((imageUrl, idx) => {
      if (mediaProducts.length < MAX_MEDIA_ITEMS) {
        seenUrls.add(imageUrl);
        mediaProducts.push({
          product: tag.product,
          imageUrl,
          photoIndex: idx + 1,
          totalPhotos: chosen.length,
        });
      }
    });
  }

  const cleanedText = rawText
    .replace(/^[ \t]*\{\{[^}]+\}\}[ \t]*\r?\n?/gm, "")
    .replace(/\{\{([^}]+)\}\}/g, (_full, inner) => {
      const baseTag = String(inner).split("|")[0].trim();
      const matched = findMatchingProduct(baseTag, products);
      return `*${String(matched?.name || baseTag).trim()}*`;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanedText, mediaProducts };
}

async function resolveActivePaymentProvider(supabaseClient: any): Promise<string> {
  try {
    const { data: cfg } = await supabaseClient
      .from("settings")
      .select("key, value")
      .in("key", ["default_payment_provider", "paychangu_enabled", "onekhusa_enabled"]);
    const map = Object.fromEntries((cfg || []).map((r: any) => [r.key, r.value]));
    if (map.default_payment_provider) return String(map.default_payment_provider).toLowerCase();
    if (map.paychangu_enabled === "true") return "paychangu";
    if (map.onekhusa_enabled === "true") return "onekhusa";
  } catch (e) {
    console.warn("Could not load payment provider setting, defaulting to paychangu:", e);
  }
  return "paychangu";
}

function isPlaceholderCustomerName(raw: unknown): boolean {
  const val = typeof raw === "string" ? raw.replace(/^[*_\s]+|[*_\s]+$/g, "").trim() : "";
  if (!val || val.length < 2) return true;
  const lower = val.toLowerCase();
  if (
    lower === "guest" ||
    lower === "name" ||
    lower === "full name" ||
    lower === "customer" ||
    lower === "valued customer" ||
    lower === "not provided" ||
    lower === "not specified" ||
    lower === "unspecified" ||
    lower === "unknown" ||
    lower === "n/a" ||
    lower === "none" ||
    lower === "null" ||
    lower === "undefined" ||
    lower.includes("your name") ||
    lower.includes("please confirm") ||
    lower.includes("if not yet provided")
  ) {
    return true;
  }
  if (val.startsWith("[") || val.startsWith("(") || val.startsWith("{")) return true;
  if (/^\+?\d[\d\s-]{4,}$/.test(val)) return true;
  return false;
}

function sanitizeCustomerName(raw: unknown, fallback?: string | null): string {
  const cleanCandidate = (candidate: unknown): string => {
    const val = typeof candidate === "string" ? candidate.replace(/^[*_\s]+|[*_\s]+$/g, "").trim() : "";
    return isPlaceholderCustomerName(val) ? "" : val;
  };
  return cleanCandidate(raw) || cleanCandidate(fallback) || "Valued Customer";
}

function sanitizeOptionalEmail(raw: unknown, fallback?: string | null): string {
  const checkEmail = (candidate: unknown): string => {
    const val = typeof candidate === "string" ? candidate.replace(/^[*_\s]+|[*_\s]+$/g, "").trim() : "";
    const lower = val.toLowerCase();
    if (
      !val ||
      lower === "email@example.com" ||
      lower === "not provided" ||
      lower === "n/a" ||
      lower === "none" ||
      lower.includes("optional") ||
      val.startsWith("[") ||
      val.startsWith("(")
    ) {
      return "";
    }
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) ? val : "";
  };
  return checkEmail(raw) || checkEmail(fallback);
}

const NAME_STOP_WORDS = new Set([
  "yes", "yeah", "yep", "ok", "okay", "sure", "confirm", "no", "hi", "hello", "hey",
  "good", "fine", "great", "thanks", "thank", "looking", "browsing", "interested",
  "ordering", "order", "ready", "here", "back", "asking", "paying", "paid", "done",
  "lilongwe", "blantyre", "zomba", "mzuzu", "kanjedza", "area", "malawi", "size",
  "colour", "color", "black", "white", "blue", "red", "brown", "green", "pink",
  "boot", "boots", "shoe", "shoes", "dress", "flat", "flats", "slides", "bag",
  "resend", "link", "start", "over", "proceed", "please", "from", "just", "not",
  "still", "already", "trying", "checking", "buying", "sending", "calling", "writing",
  "messaging", "texting", "located", "based", "available", "coming", "going", "hoping",
  "wondering", "waiting", "happy", "sorry", "glad", "only", "also", "very", "new", "busy",
  "in", "at", "on", "about", "with", "for", "the", "my", "your", "this", "that", "near",
  "interested", "shopping", "searching", "want", "need", "have", "get", "know", "ask",
  // Chichewa common words (never capture as customer names)
  "muli", "bwanji", "ndili", "bwino", "zikomo", "chonde", "moni", "ndikufuna", "kugula",
  "mtengo", "nsapato", "diresi", "malaya", "inde", "ayi", "ndavomera", "chabwino",
  "tumizani", "chichewa", "kodi", "kuno", "ndi", "ndine", "dzina", "langa", "lankhulani",
  "malipiro", "ndalama", "kwacha", "thumba", "zovala", "chikwama", "uku", "apa", "pangono",
]);

function detectPreferredLanguage(
  message: string,
  recentMessages?: Array<{ role?: string; content?: string }>
): "chichewa" | "english" {
  const chichewaRx = /\b(muli\s+bwanji|ndili\s+bwino|moni|zikomo|chonde|ndikufuna|kugula|mtengo|bwanji|chichewa|lankhulani|kodi|nsapato|diresi|malaya|zovala|chikwama|dzina\s+langa|ndine|inde|ayi|ndavomera|chabwino|tumizani(?:nso)?|malipiro|ndalama|mulipo|tilipo|mwakhala|tikutumizira|ndingapeze|muli\s+ndi|ngati|bweretsani|katundu|makasitomala|kuchokera)\b/i;
  const englishOnlyRequestRx = /\b(speak\s+english|in\s+english|english\s+please|use\s+english)\b/i;
  const chichewaRequestRx = /\b(speak\s+chichewa|in\s+chichewa|mu\s+chichewa|chichewa\s+please|use\s+chichewa|mchichewa)\b/i;

  const current = (message || "").trim();
  if (englishOnlyRequestRx.test(current)) return "english";
  if (chichewaRequestRx.test(current) || chichewaRx.test(current)) return "chichewa";

  // Sticky check: honor customer's language from recent turns (last 4 customer messages)
  const customerHistory = Array.isArray(recentMessages)
    ? recentMessages.filter((m) => m.role === "customer" || m.role === "user").slice(-4).reverse()
    : [];
  for (const turn of customerHistory) {
    const t = String(turn?.content || "");
    if (englishOnlyRequestRx.test(t)) return "english";
    if (chichewaRequestRx.test(t) || chichewaRx.test(t)) return "chichewa";
  }
  return "english";
}

function normalizeExtractedName(raw: string): string | null {
  const cleaned = raw
    .replace(/^(?:mr|mrs|ms|miss|dr)\.?\s+/i, "")
    .replace(/[^a-zA-Z\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 50) return null;
  const words = cleaned.split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 4) return null;
  if (words.some((w) => NAME_STOP_WORDS.has(w.toLowerCase()) || w.length < 2)) return null;
  const formatted = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
  return isPlaceholderCustomerName(formatted) ? null : formatted;
}

function sanitizeWhatsAppProfileName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "")
    .replace(/\|.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 50) return null;
  const lower = cleaned.toLowerCase();
  if (lower.includes("forgiven shopping") || lower === "whatsapp" || lower === "user") return null;
  if (isPlaceholderCustomerName(cleaned)) return null;
  if (/^\+?\d[\d\s\-()]{4,}$/.test(cleaned)) return null;
  if (!/[a-zA-Z]/.test(cleaned)) return null;
  return cleaned;
}

function extractExplicitCustomerName(
  message: string,
  recentMessages?: Array<{ role?: string; content?: string }>
): string | null {
  const text = (message || "").trim();
  if (!text) return null;

  // 1. Explicit self-introduction phrases (English & Chichewa)
  const introPatterns = [
    /(?:^|\n|[.!?,]\s*)(?:my name is|my name's|name is|this is|call me|dzina langa ndi|ndine)\s+([A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+){0,2})/i,
    /(?:^|\n)\s*(?:full\s*name|customer\s*name|name|dzina)\s*[:=-]\s*([^\n,;+0-9]{2,50})/i,
    /^\s*(?:(?:hi|hello|hey|greetings|moni)[,!.\s]+)?(?:i am|i'm|ndine)\s+([A-Za-z][A-Za-z'-]+(?:\s+[A-Za-z][A-Za-z'-]+){0,2})\s*[.!]?\s*$/i,
    /^\s*([A-Za-z][A-Za-z'-]+)\s+here[.!]?\s*$/i,
  ];
  for (const rx of introPatterns) {
    const m = text.match(rx);
    if (m?.[1]) {
      const candidate = normalizeExtractedName(m[1]);
      if (candidate) return candidate;
    }
  }

  // 2. Check if the immediately preceding AI turn asked for the customer's name
  const lastAi = Array.isArray(recentMessages)
    ? [...recentMessages].reverse().find((m) => m.role === "ai" || m.role === "assistant")?.content || ""
    : "";
  const aiAskedForName = /\b(?:your\s+full\s+name|your\s+name|what(?:'s| is)\s+your\s+name|may\s+i\s+(?:have|know)\s+your\s+name|share\s+your\s+(?:full\s+)?name|dzina\s+lanu|dzina\s+anu|1\.\s*(?:👤\s*)?(?:your\s+)?(?:full\s+)?name)\b/i.test(lastAi);

  if (aiAskedForName) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      if (/\d/.test(line) || /[@+]/.test(line)) continue;
      if (/\b(?:blantyre|lilongwe|zomba|mzuzu|area\s+\d+|size\b|uk\b|eu\b|us\b)\b/i.test(line)) continue;
      const candidate = normalizeExtractedName(line);
      if (candidate) return candidate;
    }
  }

  return null;
}

function parseJsonSafe(rawText: string): any {
  try {
    return rawText ? JSON.parse(rawText) : {};
  } catch {
    return { raw: rawText.slice(0, 500) };
  }
}

async function sendWhatsApp(to: string, body: string, mediaUrl?: string, templateSid?: string) {
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !MESSAGING_SERVICE_SID) {
    throw new Error("Twilio credentials not configured (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, MESSAGING_SERVICE_SID)");
  }

  // Use the smart message sender for reliability
  return await sendSmartMessageWithRetry(
    TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN,
    MESSAGING_SERVICE_SID,
    to,
    body,
    { templateSid, mediaUrl }
  );
}

// Split long messages, send normally with exponential backoff retries, fallback to template if completely failing
async function sendSmartMessageWithRetry(
  accountSid: string, 
  authToken: string, 
  messagingServiceSid: string, 
  to: string, 
  body: string, 
  options?: { templateSid?: string, templateVars?: Record<string, string>, mediaUrl?: string }
) {
  // Use 1500-char limit (Twilio WhatsApp max is 1600) so normal replies aren't unnecessarily split out of order
  const chunkSize = 1500;
  const chunks = [];
  
  if (body.length > chunkSize) {
    const paragraphs = body.split('\n\n');
    let currentChunk = "";
    
    for (const p of paragraphs) {
      if ((currentChunk.length + p.length) > chunkSize && currentChunk.length > 0) {
        chunks.push(currentChunk.trim());
        currentChunk = p + "\n\n";
      } else {
        currentChunk += (currentChunk ? "\n\n" : "") + p;
      }
    }
    if (currentChunk.trim().length > 0) chunks.push(currentChunk.trim());
  } else {
    chunks.push(body);
  }

  const results = [];
  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
    const chunk = chunks[chunkIdx];
    let attempts = 0;
    const maxAttempts = 3;
    let success = false;

    while (attempts < maxAttempts && !success) {
      attempts++;
      try {
        const res = await sendTwilioMessage(accountSid, authToken, messagingServiceSid, to, chunk, options?.mediaUrl);
        results.push(res);
        success = true;
      } catch (error: any) {
        console.warn(`Twilio attempt ${attempts} failed for ${to}: ${error.message}`);
        
        if (attempts >= maxAttempts) {
          if (options?.mediaUrl) {
            console.error(`Max retries reached sending WhatsApp media (${options.mediaUrl}) to ${to}; skipping template fallback.`);
            throw error;
          }
          try {
            console.log(`Max retries reached. Falling back to template message for ${to}`);
            const finalTemplateSid = options?.templateSid || TEMPLATES.GENERAL_RESPONSE;
            const vars = options?.templateVars || { "1": "We have an important update for you! Please reply to this message to continue." };
            const res = await sendTwilioTemplateMessage(accountSid, authToken, messagingServiceSid, to, finalTemplateSid, vars);
            results.push(res);
            success = true;
          } catch (templateError: any) {
            console.error(`CRITICAL: Template fallback also failed for ${to}:`, templateError.message);
            throw templateError;
          }
        } else {
          // Exponential backoff
          await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempts) * 500));
        }
      }
    }

    if (chunkIdx < chunks.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
  }
  return results;
}

async function sendTwilioMessage(accountSid: string, authToken: string, messagingServiceSid: string, to: string, body: string, mediaUrl?: string) {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const params: Record<string, string> = { 
    To: to.startsWith("whatsapp:") ? to : `whatsapp:${to}`, 
    MessagingServiceSid: messagingServiceSid, 
    Body: body 
  };

  if (mediaUrl) {
    params.MediaUrl = mediaUrl;
  }
  
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
  });
  
  if (!response.ok) {
    let errorMessage = await response.text();
    let errorCode = "Unknown";
    try {
      const errorData = JSON.parse(errorMessage);
      errorMessage = errorData.message || errorMessage;
      errorCode = errorData.code || errorCode;
    } catch (e) {
      // Ignored
    }
    throw new Error(`Twilio error [${response.status}]: ${errorMessage} (Code: ${errorCode})`);
  }
  return response.json();
}

async function sendTwilioTemplateMessage(accountSid: string, authToken: string, messagingServiceSid: string, to: string, contentSid: string, contentVariables: Record<string, string>) {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const params: Record<string, string> = { 
    To: to.startsWith("whatsapp:") ? to : `whatsapp:${to}`, 
    MessagingServiceSid: messagingServiceSid,
    ContentSid: contentSid,
    ContentVariables: JSON.stringify(contentVariables)
  };
  
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
  });
  
  if (!response.ok) {
    let errorMessage = await response.text();
    let errorCode = "Unknown";
    try {
      const errorData = JSON.parse(errorMessage);
      errorMessage = errorData.message || errorMessage;
      errorCode = errorData.code || errorCode;
    } catch (e) {
      // Ignored
    }
    throw new Error(`Twilio template error [${response.status}]: ${errorMessage} (Code: ${errorCode})`);
  }
  return response.json();
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = getSupabase();
    const contentType = req.headers.get("content-type") || "";
    let bodyText = "";

    // ── Twilio Webhook (incoming WhatsApp message) ──
    if (contentType.includes("application/x-www-form-urlencoded")) {
      bodyText = await req.text();
      
      // Verify signature
      const isValid = await validateTwilioRequest(req, bodyText);
      if (!isValid) {
        console.error("Invalid Twilio signature");
        return new Response("Forbidden", { status: 403 });
      }

      const formData = new URLSearchParams(bodyText);
      const from = formData.get("From") || "";
      const to = formData.get("To") || "";
      const body = formData.get("Body") || "";
      const twilioProfileName = sanitizeWhatsAppProfileName(formData.get("ProfileName"));
      const customerPhone = from.replace("whatsapp:", "");

      // ── Incoming Media Detection (customer screenshots from social media) ──
      const numMedia = parseInt(formData.get("NumMedia") || "0");
      const incomingMediaUrl = numMedia > 0 ? formData.get("MediaUrl0") || "" : "";
      const incomingMediaType = numMedia > 0 ? formData.get("MediaContentType0") || "" : "";
      const hasIncomingImage = numMedia > 0 && incomingMediaType.startsWith("image/");

      // ── Customer Identification & CRM Synchronization ──
      let { data: customer } = await supabase
        .from("customers")
        .select("*")
        .eq("phone", customerPhone)
        .maybeSingle();

      // Clean any poisoned placeholder name/email stored previously on CRM customer row
      if (customer) {
        const dirtyUpdates: Record<string, any> = {};
        if (customer.name && isPlaceholderCustomerName(customer.name)) {
          dirtyUpdates.name = null;
          customer.name = null;
        }
        if (customer.email && !sanitizeOptionalEmail(customer.email)) {
          dirtyUpdates.email = null;
          customer.email = null;
        }
        if (Object.keys(dirtyUpdates).length > 0) {
          await supabase.from("customers").update(dirtyUpdates).eq("id", customer.id);
        }
      }
      
      // ── Referral Detection (Order-Level Attribution Model) ──
      // Scan message body for FGV-XXXXXX or AGT-XXXXXX pattern
      const refMatch = body.match(/(?:FGV|AGT)-([A-Z0-9]{4,8})/i);
      const referralCode = refMatch ? refMatch[0].toUpperCase() : null;
      let agentId: string | null = null;
      // attributionSource: 'code' = referral code typed in message,
      //                    'link' = agent set on conversation from prior referral link click,
      //                    null   = no active attribution (direct FSC sale)
      let attributionSource: string | null = null;

      if (referralCode) {
        // Referral code detected in this message body → source is 'code'
        const { data: agent } = await supabase
          .from("agents")
          .select("id, referral_code")
          .or(`referral_code.eq.${referralCode},referral_code.ilike.*${refMatch?.[1] ?? ""}*`)
          .single();
        if (agent) {
          agentId = agent.id;
          attributionSource = "code";
          console.log(`✅ Referral code detected: ${referralCode} → agent ${agentId}`);
        } else {
          console.log(`⚠️ Referral code ${referralCode} not matched to any agent`);
        }
      }

      // ── Conversation Handling ──
      // Find or create conversation
      let { data: convo } = await supabase
        .from("conversations")
        .select("*")
        .eq("customer_phone", customerPhone)
        .eq("status", "open")
        .order("created_at", { ascending: false })
        .limit(1)
        .single();

      if (!convo) {
        const { data: newConvo } = await supabase
          .from("conversations")
          .insert({
            customer_phone: customerPhone,
            customer_name: !isPlaceholderCustomerName(customer?.name) ? customer?.name : null,
            channel: "whatsapp",
            status: "open",
            last_message_at: new Date().toISOString(),
            agent_id: agentId,
          })
          .select()
          .single();
        convo = newConvo;
      } else {
        // Persist agent_id / clean placeholder customer_name on conversation
        const updatePayload: Record<string, any> = { last_message_at: new Date().toISOString() };
        if (agentId) updatePayload.agent_id = agentId;
        if (convo.customer_name && isPlaceholderCustomerName(convo.customer_name)) {
          updatePayload.customer_name = !isPlaceholderCustomerName(customer?.name) ? customer?.name : null;
          convo.customer_name = updatePayload.customer_name;
        } else if (!convo.customer_name && !isPlaceholderCustomerName(customer?.name)) {
          updatePayload.customer_name = customer?.name;
          convo.customer_name = customer?.name;
        }
        await supabase.from("conversations").update(updatePayload).eq("id", convo.id);
        if (!agentId && convo.agent_id) {
          agentId = convo.agent_id;
          attributionSource = "link";
          console.log(`[Attribution] Using conversation agent_id (link attribution): ${agentId}`);
        }
      }

      if (!convo) return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });

      // Ensure CRM customer row exists right from first WhatsApp interaction (not only after purchase)
      if (!customer) {
        const nowIso = new Date().toISOString();
        const initialName = (!isPlaceholderCustomerName(convo.customer_name) ? convo.customer_name : null) || twilioProfileName;
        const { data: createdCustomer } = await supabase
          .from("customers")
          .upsert(
            {
              phone: customerPhone,
              name: initialName,
              customer_status: "new",
              ...(agentId ? {
                first_agent_id: agentId,
                first_touch_agent_id: agentId,
                first_touch_source: attributionSource || "whatsapp",
                first_touch_timestamp: nowIso,
                latest_agent_id: agentId,
                latest_source: attributionSource || "whatsapp",
                latest_timestamp: nowIso,
              } : {}),
            },
            { onConflict: "phone" }
          )
          .select("*")
          .maybeSingle();
        if (createdCustomer) customer = createdCustomer;
        if (initialName && !convo.customer_name) {
          await supabase.from("conversations").update({ customer_name: initialName }).eq("id", convo.id);
          convo.customer_name = initialName;
        }
      } else if ((!customer.name || isPlaceholderCustomerName(customer.name)) && twilioProfileName) {
        // Fallback to Twilio WhatsApp ProfileName so CRM captures returning & new shoppers immediately
        await Promise.all([
          supabase.from("customers").update({ name: twilioProfileName }).eq("id", customer.id),
          supabase.from("conversations").update({ customer_name: twilioProfileName }).eq("id", convo.id),
        ]);
        customer.name = twilioProfileName;
        convo.customer_name = twilioProfileName;
        console.log(`[CRM] ✅ Captured customer name from WhatsApp ProfileName: "${twilioProfileName}" (${customerPhone})`);
      }

      // Store customer message (avoid empty content for image-only WhatsApp messages)
      const storedMessageContent = body.trim() || (hasIncomingImage ? "[Customer sent an image]" : "");
      await supabase.from("messages").insert({ conversation_id: convo.id, role: "customer", content: storedMessageContent });

      // Capture customer's real name immediately when introduced or answered in conversation
      const { data: preMsgs } = await supabase
        .from("messages")
        .select("role, content")
        .eq("conversation_id", convo.id)
        .order("created_at", { ascending: false })
        .limit(8);
      const priorMsgsAsc = (preMsgs || []).slice(1).reverse();
      const capturedChatName = extractExplicitCustomerName(body, priorMsgsAsc);
      if (capturedChatName) {
        console.log(`[CRM] ✅ Captured customer name from WhatsApp chat: "${capturedChatName}" (${customerPhone})`);
        await Promise.all([
          customer?.id
            ? supabase.from("customers").update({ name: capturedChatName }).eq("id", customer.id)
            : Promise.resolve(),
          supabase.from("conversations").update({ customer_name: capturedChatName }).eq("id", convo.id),
        ]);
        if (customer) customer.name = capturedChatName;
        convo.customer_name = capturedChatName;
      }

      // Get products for AI context (include structured category, sizing standard, fit, gender & description)
      const { data: products } = await supabase
        .from("products")
        .select("id, name, category, subcategory, brand, gender, size_standard, fit_type, material, price, currency, description, images, sizes, colors, stock_quantity")
        .eq("status", "active")
        .limit(250);
      const productList = products?.map((p: any) => {
        const cleanName = (p.name || "").trim();
        const catDisplay = p.subcategory ? `${p.category || "General"} > ${p.subcategory}` : (p.category || "General");
        let details = `- ${cleanName} [Category: ${catDisplay}] — ${p.currency || "MWK"} ${p.price ?? 0}`;
        if (p.gender) details += ` | For: ${p.gender}`;
        if (p.brand) details += ` | Brand: ${p.brand}`;
        if (p.stock_quantity !== null && p.stock_quantity !== undefined) {
          details += p.stock_quantity > 0 ? ` | In stock: ${p.stock_quantity}` : ` | Out of stock`;
        }
        if (p.sizes && p.sizes.length > 0) details += ` | Sizes: ${p.sizes.join(", ")}${p.size_standard ? ` (${p.size_standard})` : ""}`;
        if (p.fit_type) details += ` | Fit: ${p.fit_type}`;
        if (p.colors && p.colors.length > 0) details += ` | Colours: ${p.colors.join(", ")}`;
        if (p.material) details += ` | Material: ${p.material}`;
        const photoCount = getValidProductImageUrls(p, 10).length;
        if (photoCount > 0) details += ` | Photos: ${photoCount}`;
        if (p.description) {
          const shortDesc = p.description.replace(/\s+/g, " ").trim().slice(0, 140);
          if (shortDesc) details += ` | Description: ${shortDesc}`;
        }
        return details;
      }).join("\n") || "No products available";

      const sendAIResponseWithMedia = async (rawReply: string, templateSid = TEMPLATES.GENERAL_RESPONSE) => {
        const { cleanedText, mediaProducts } = extractAndCleanProductTags(rawReply, products, body);
        const textToSend = cleanedText || (mediaProducts.length > 0 ? `Here are our photos for *${String(mediaProducts[0].product.name).trim()}*:` : "");

        if (textToSend) {
          await sendWhatsApp(from, textToSend, undefined, templateSid);
          await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: textToSend });
        }

        for (const { product, imageUrl, photoIndex, totalPhotos } of mediaProducts) {
          const cleanName = String(product.name || "").trim();
          const priceLabel = `${product.currency || "MWK"} ${Number(product.price || 0).toLocaleString()}`;
          const photoTag = totalPhotos > 1 ? ` (Photo ${photoIndex}/${totalPhotos})` : "";
          try {
            await sendWhatsApp(from, `✨ *${cleanName}*${photoTag} — ${priceLabel}`, imageUrl, TEMPLATES.GENERAL_RESPONSE);
            console.log(`[Media] ✅ Sent WhatsApp image${photoTag} for "${cleanName}" to ${customerPhone}`);
          } catch (mediaErr: any) {
            console.error(`[Media] ❌ Failed sending WhatsApp image for "${cleanName}" (${imageUrl}):`, mediaErr?.message || mediaErr);
          }
          if (mediaProducts.length > 1) {
            await new Promise((resolve) => setTimeout(resolve, 600));
          }
        }
      };

      // Get prior conversation history (latest 15 messages, excluding the just-inserted message to avoid duplicate user turns)
      const { data: rawHistory } = await supabase.from("messages").select("role, content").eq("conversation_id", convo.id).order("created_at", { ascending: false }).limit(16);
      const historyData = (rawHistory ?? []).reverse();
      if (historyData.length > 0 && historyData[historyData.length - 1].role === "customer" && historyData[historyData.length - 1].content === storedMessageContent) {
        historyData.pop();
      }
      const history = historyData
        .filter(m => typeof m.content === "string" && m.content.trim().length > 0)
        .map(m => ({
          role: m.role === "customer" ? "user" : "assistant",
          content: m.content,
        }));
      const preferredLanguage = detectPreferredLanguage(body, priorMsgsAsc);

      // ── Screenshot / Image Vision Intercept ──
      // When a customer sends a photo (e.g. a screenshot from our Instagram/Facebook/TikTok),
      // we use live-resolved Qwen-VL vision models to identify the product and check our catalogue.
      // This runs AFTER products and history are fetched so the AI has full context.
      if (hasIncomingImage) {
        const visionApiKey = Deno.env.get("QWEN_API_KEY") || Deno.env.get("DASHSCOPE_API_KEY");
        let handledByVision = false;

        if (visionApiKey && incomingMediaUrl) {
          try {
            console.log(`[Vision] Image received from ${customerPhone}. Type: ${incomingMediaType}, Lang: ${preferredLanguage}, Caption: "${body}"`);
            const { base64: imageBase64, mediaType: resolvedMime } = await fetchTwilioMedia(
              incomingMediaUrl,
              TWILIO_ACCOUNT_SID,
              TWILIO_AUTH_TOKEN,
              incomingMediaType
            );
            const visionReply = await callVisionAI(visionApiKey, imageBase64, resolvedMime, productList, history, body, preferredLanguage);
            await sendAIResponseWithMedia(visionReply, TEMPLATES.GENERAL_RESPONSE);
            console.log(`[Vision] ✅ Vision reply sent to ${customerPhone}`);
            handledByVision = true;
          } catch (visionErr) {
            console.error("[Vision] Vision AI failed:", visionErr);
          }
        } else {
          console.error(`[Vision] Missing prerequisite: hasKey=${!!visionApiKey}, hasMediaUrl=${!!incomingMediaUrl}`);
        }

        if (!handledByVision) {
          const fallback = preferredLanguage === "chichewa"
            ? "Ndalilandira chithunzi chanu koma sindinathe kuchiwona bwino. Chonde ndifotokozereni chimene mukufuna? 😊"
            : "I received your image but had trouble reading it. Could you describe what you're looking for? 😊";
          await sendWhatsApp(from, fallback, undefined, TEMPLATES.GENERAL_RESPONSE);
          await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: fallback });
        }

        return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });
      }

      // ── Payment Link Resend Intercept ──
      // If the customer explicitly asks to resend the payment link while an unpaid order/pending_order exists,
      // generate & send the real gateway link instead of letting the AI hallucinate a resend message.
      const wantsLinkResend = /\b(?:resend|re-send|send)\b.*\b(?:link|payment)\b|\bpayment link again\b|\btumizani(?:nso)?\s+link\b|\blink\s+ya\s+malipiro\b/i.test(body.trim());
      if (wantsLinkResend) {
        let resendTargetOrder: any = null;
        if (convo.pending_order?.order_id) {
          const { data: ord } = await supabase
            .from("orders")
            .select("*")
            .eq("id", convo.pending_order.order_id)
            .maybeSingle();
          if (ord && ord.status !== "paid") resendTargetOrder = ord;
        }
        if (!resendTargetOrder) {
          const { data: recentUnpaid } = await supabase
            .from("orders")
            .select("*")
            .eq("customer_phone", customerPhone)
            .neq("status", "paid")
            .neq("status", "cancelled")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (recentUnpaid) resendTargetOrder = recentUnpaid;
        }

        if (resendTargetOrder) {
          const SUPABASE_URL_INT = Deno.env.get("SUPABASE_URL")!;
          const SUPABASE_SERVICE_ROLE_KEY_INT = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
          const activeProvider = await resolveActivePaymentProvider(supabase);
          const itemName = resendTargetOrder.items?.[0]?.name || convo.pending_order?.product_name || "Your Order";
          const custName = sanitizeCustomerName(resendTargetOrder.customer_name, customer?.name);
          const custEmail = sanitizeOptionalEmail(resendTargetOrder.customer_email, customer?.email);
          const payRes = await fetch(`${SUPABASE_URL_INT}/functions/v1/create-payment`, {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY_INT}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              action: "create_payment",
              provider: activeProvider,
              order_id: resendTargetOrder.id,
              amount: resendTargetOrder.total,
              currency: "MWK",
              email: custEmail,
              first_name: custName,
              title: `Forgiven: ${itemName}`,
            }),
          });
          const payData = parseJsonSafe(await payRes.text());
          if (payData.success && payData.checkout_url) {
            await supabase.from("conversations").update({ pending_order: null }).eq("id", convo.id);
            const firstNameGreeting = custName !== "Valued Customer" ? `, ${custName.split(" ")[0]}` : "";
            const linkMsg = preferredLanguage === "chichewa"
              ? `Iyi ndi link yanu yotetezeka yolipirira${firstNameGreeting}! 💳\n\n${payData.checkout_url}\n\nMutha kulipira motetezeka pogwiritsa ntchito Airtel Money, TNM Mpamba, kapena Bank Card pa *${itemName}* (MWK ${Number(resendTargetOrder.total || 0).toLocaleString()}). Zikomo! 🚀`
              : `Here is your secure payment link${firstNameGreeting}! 💳\n\n${payData.checkout_url}\n\nYou can pay safely via Airtel Money, TNM Mpamba, or Bank Card for your *${itemName}* (MWK ${Number(resendTargetOrder.total || 0).toLocaleString()}). 🚀`;
            await sendWhatsApp(from, linkMsg, undefined, TEMPLATES.ORDER_CONFIRMATION);
            await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: `Payment link resent: ${payData.checkout_url}` });
            return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });
          }
        }
      }

      // ── YES Confirmation Intercept (English & Chichewa) ──
      // If the customer is confirming an order, bypass the AI entirely.
      // Parse the order directly from the last bot summary message or use the saved pending_order.
      const isConfirmation = /^\s*(yes|yeah|yep|yup|sure|confirm|ok|okay|y|inde|ndavomera|chabwino|eeya|ee)\s*[.!]?\s*$/i.test(body.trim());

      if (isConfirmation) {
        console.log(`[DEBUG] YES confirmation detected from ${customerPhone}`);
        
        let orderData = convo.pending_order;
        
        // Fallback: If no pending_order, try parsing the MOST RECENT summary message
        if (!orderData) {
          // Look for the most recent summary AI message (skipping transient error/status alerts)
          const { data: messages } = await supabase.from("messages").select("*").eq("conversation_id", convo.id).order("created_at", { ascending: false }).limit(8);
          const lastAiMsg = messages?.find(m => m.role === "ai" && (m.content.includes("*Total:*") || m.content.includes("*Product:*")));
          
          if (lastAiMsg) {
            const c = lastAiMsg.content;
            // Flexible regex to handle different AI formatting
            const productMatch  = c.match(/\*Product:\*\s*(.+)/i) || c.match(/\*\*([^*]+)\*\*/) || c.match(/{{(.+?)}}/) || c.match(/image of\s+\*?\*?(.+?)\*?\*?\s+now/i);
            const quantityMatch = c.match(/\*Quantity:\*\s*(\d+)/i) || c.match(/✅\s*Quantity:\s*(\d+)/i);
            const sizeMatch     = c.match(/\*Size:\*\s*(.+)/i) || c.match(/✅\s*Size:\s*(.+)/i);
            const colorMatch    = c.match(/\*Colour:\*\s*(.+)/i) || c.match(/✅\s*Colour:\s*(.+)/i);
            const priceMatch    = c.match(/\*(?:Price|Total):\*\s*MWK\s*([\d,]+)/i) || c.match(/✅\s*Price:\s*MWK\s*([\d,]+)/i) || c.match(/MWK\s*([\d,.]+)/i);
            const nameMatch     = c.match(/\*Name:\*\s*(.+)/i) || c.match(/✅\s*Name:\s*(.+)/i);
            const emailMatch    = c.match(/\*Email:\*\s*(.+)/i) || c.match(/✅\s*Email:\s*(.+)/i);
            const addressMatch  = c.match(/\*(?:Address|Delivery address):\*\s*(.+)/i) || c.match(/✅\s*(?:Address|Delivery address):\s*(.+)/i);
            const phoneMatch    = c.match(/\*Phone:\*\s*(.+)/i) || c.match(/✅\s*Phone:\s*(.+)/i);
            const courierMatch  = c.match(/\*Courier:\*\s*(.+)/i) || c.match(/✅\s*Courier:\s*(.+)/i);

            if (productMatch && priceMatch) {
              orderData = {
                product_name: productMatch[1].trim(),
                quantity: parseInt(quantityMatch?.[1] || "1"),
                size: sizeMatch?.[1]?.trim() || null,
                color: colorMatch?.[1]?.trim() || null,
                price: parseInt(priceMatch[1].replace(/,/g, "")),
                customer_name: sanitizeCustomerName(nameMatch?.[1], customer?.name),
                customer_email: sanitizeOptionalEmail(emailMatch?.[1], customer?.email),
                address: addressMatch?.[1]?.trim() || "",
                phone: phoneMatch?.[1]?.trim() || customerPhone,
                courier: courierMatch?.[1]?.trim() || "Unspecified"
              };
              console.log(`✅ Parsed order from message history: ${orderData.product_name}`);
            }
          }
        }

        if (orderData) {
          try {
            const productName   = (orderData.product_name || "").trim();
            const quantity      = Number(orderData.quantity) || 1;
            const price         = Number(String(orderData.price || 0).replace(/,/g, "")) || 0;
            const custName      = sanitizeCustomerName(orderData.customer_name, customer?.name);
            const custEmail     = sanitizeOptionalEmail(orderData.customer_email, customer?.email);
            const custAddress   = orderData.address || "";
            const custPhone     = orderData.phone || customerPhone;
            const hasRealName   = custName !== "Valued Customer";
            
            // Fix: If courier is empty or unspecified, default to Impala (as requested by user)
            let custCourier = orderData.courier || "Impala Courier";
            if (custCourier.toLowerCase() === "unspecified" || custCourier.toLowerCase() === "auto") {
              custCourier = "Impala Courier";
            }

            // Fix: Extract city from address if delivery_city is missing
            let deliveryCity = orderData.delivery_city || "";
            if (!deliveryCity) {
              const addressLow = custAddress.toLowerCase();
              if (addressLow.includes("blantyre")) deliveryCity = "Blantyre";
              else if (addressLow.includes("mzuzu")) deliveryCity = "Mzuzu";
              else if (addressLow.includes("zomba")) deliveryCity = "Zomba";
              else deliveryCity = "Lilongwe"; // Default
            }

            if (productName && price > 0) {
              console.log(`⚡ Processing order for ${productName} — MWK ${price}`);

              const product = findMatchingProduct(productName, products);
              const canonicalProductName = product?.name ? String(product.name).trim() : productName;

              const sanitizedOrderName = hasRealName ? custName : null;

              // Update customer/conversation CRM name only if real
              if (hasRealName) {
                await supabase.from("conversations").update({ customer_name: custName }).eq("id", convo.id);
                await supabase.from("customers").update({ name: custName, ...(custEmail ? { email: custEmail } : {}) }).eq("phone", customerPhone);
              }

              // Reuse an un-initiated pending order on retry so replying YES twice doesn't duplicate orders
              let newOrder: any = null;
              if (orderData.order_id) {
                const { data: existingOrder } = await supabase
                  .from("orders")
                  .select("*")
                  .eq("id", orderData.order_id)
                  .maybeSingle();
                if (existingOrder && existingOrder.status === "pending" && !existingOrder.payment_reference) {
                  newOrder = existingOrder;
                  console.log(`♻️ Reusing existing pending order (YES intercept): ${newOrder.id}`);
                }
              }

              if (!newOrder) {
                // Create order (order-level attribution model)
                const isFirstOrder = customer ? (customer.total_orders === 0) : true;
                const orderAttributionTs = agentId ? new Date().toISOString() : null;
                const { data: insertedOrder, error: orderError } = await supabase.from("orders").insert({
                  customer_phone: customerPhone,
                  customer_name:  sanitizedOrderName || custName,
                  customer_email: custEmail || null,
                  items: [{ 
                    product_id: product?.id || null, 
                    name: canonicalProductName, 
                    quantity, 
                    price,
                    size: orderData.size,
                    color: orderData.color
                  }] as any,
                  total: price * quantity,
                  channel: "whatsapp",
                  agent_id: agentId,
                  is_first_order: isFirstOrder,
                  // ── Order-Level Attribution Fields ──
                  attributed_agent_id:   agentId,
                  attribution_source:    agentId ? (attributionSource ?? "whatsapp") : "direct",
                  attribution_timestamp: orderAttributionTs,
                  order_source_type:     "whatsapp",
                  notes: `Delivery Address: ${custAddress || 'Not specified'} | Contact: ${custPhone || 'Not specified'} | Courier: ${custCourier}`,
                  courier_name: custCourier,
                  status: "pending",
                }).select().single();

                if (orderError || !insertedOrder) throw new Error(`Order creation failed: ${orderError?.message}`);
                newOrder = insertedOrder;
                console.log(`✅ Order created (YES intercept): ${newOrder.id}`);

                // Delivery Orchestrator Initialization
                if (custCourier) {
                  // User requested to STRICTLY use Impala Courier for now and ignore Smart Deliveries
                  const providerCode = 'IMPALA_COURIER';

                  const { data: provider } = await supabase.from('courier_providers').select('id').eq('code', providerCode).single();
                  if (provider) {
                    const { error: insertError } = await supabase.from('delivery_orders').insert({
                      order_id: newOrder.id,
                      courier_provider_id: provider.id,
                      receiver_name: custName || 'Customer',
                      receiver_phone: custPhone,
                      receiver_city: deliveryCity,
                      receiver_address: custAddress || 'Not specified',
                      delivery_type: orderData.delivery_type === 'door_to_door' ? 'door_to_door' : 'office_collection',
                      delivery_fee: 0,
                      parcel_status: 'pending'
                    });
                    
                    if (insertError) {
                      console.error("Failed to insert delivery_order (YES intercept):", insertError);
                    } else {
                      console.log(`✅ Delivery sequence initialized (YES intercept) for order ${newOrder.id} with ${providerCode}`);
                    }
                  }
                }
              }

              // Invoke create-payment using configured active gateway (defaults to PayChangu)
              const SUPABASE_URL_INT = Deno.env.get("SUPABASE_URL")!;
              const SUPABASE_SERVICE_ROLE_KEY_INT = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
              const activeProvider = await resolveActivePaymentProvider(supabase);

              const payRes = await fetch(`${SUPABASE_URL_INT}/functions/v1/create-payment`, {
                method: "POST",
                headers: {
                  "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY_INT}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  action:      "create_payment",
                  provider:    activeProvider,
                  order_id:    newOrder.id,
                  amount:      newOrder.total,
                  currency:    "MWK",
                  email:       custEmail,
                  first_name:  custName,
                  title:       `Forgiven: ${canonicalProductName}`,
                }),
              });

              const payRawText = await payRes.text();
              const payData = parseJsonSafe(payRawText);
              
              if (payData.success && payData.checkout_url) {
                // Clear pending_order and conversation agent_id once payment link succeeds
                await supabase.from("conversations").update({ pending_order: null, agent_id: null }).eq("id", convo.id);
                const firstNameGreeting = hasRealName ? `, ${custName.split(" ")[0]}` : "";
                const linkMsg = `✅ Order confirmed${firstNameGreeting}! 🎉\n\n💳 Here is your secure payment link:\n${payData.checkout_url}\n\nYou can pay via Airtel Money, TNM Mpamba, or Bank Card.\nWe'll start processing your *${canonicalProductName}* as soon as payment is confirmed! 🚀✨`;
                await sendWhatsApp(from, linkMsg, undefined, TEMPLATES.ORDER_CONFIRMATION);
                await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: `Payment link sent: ${payData.checkout_url}` });
                console.log(`✅ Payment link sent (YES intercept via ${activeProvider}) to ${from}: ${payData.checkout_url}`);
              } else {
                // Preserve pending_order with order_id so retrying YES reuses the same order
                await supabase.from("conversations").update({
                  pending_order: { ...orderData, order_id: newOrder.id },
                }).eq("id", convo.id);
                const errDetail = payData.error || payData.raw || JSON.stringify(payData);
                console.error(`❌ ${activeProvider} failed (YES intercept):`, errDetail);
                await sendWhatsApp(from, `⚠️ We're having a brief issue generating your payment link. Our team will send it to you within a few minutes. Sorry for the inconvenience! 🙏`, undefined, TEMPLATES.SUPPORT_FOLLOWUP);
                await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: `Payment link generation failed (${activeProvider}): ${errDetail}` });
              }

              return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });
            }
          } catch (interceptErr) {
            console.error("YES intercept failed, falling through to AI:", interceptErr);
          }
        }
      }

      // ── AI Context Building ──
      const customerStatus = customer?.customer_status || "new";
      const verifiedCustomerName = !isPlaceholderCustomerName(customer?.name)
        ? String(customer.name).trim()
        : !isPlaceholderCustomerName(convo?.customer_name)
          ? String(convo.customer_name).trim()
          : "";
      const customerName = verifiedCustomerName || "UNKNOWN (not captured in CRM yet)";
      const currentDateIso = new Date().toISOString().split("T")[0];
      
      // Fetch latest order for context
      const { data: latestOrder } = await supabase
        .from("orders")
        .select("status, items, total, created_at")
        .eq("customer_phone", customerPhone)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const latestOrderSummary = latestOrder 
        ? `Latest Order Status: ${latestOrder.status} | Total: MWK ${latestOrder.total} | Date: ${new Date(latestOrder.created_at).toLocaleDateString()}`
        : "No previous orders found.";

      const orderHistorySummary = customer 
        ? `Customer: ${customerName} | Status: ${customerStatus} | Total Orders: ${customer.total_orders} | Total Spent: MWK ${customer.total_spent}\n${latestOrderSummary}`
        : "New Customer - First Interaction";

      const QWEN_API_KEY = Deno.env.get("QWEN_API_KEY") || Deno.env.get("DASHSCOPE_API_KEY");
      if (!QWEN_API_KEY) {
        console.error("QWEN_API_KEY not configured");
        return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });
      }

      const systemPrompt = `You are the AI sales assistant for Forgiven Shopping Centre, Malawi's premium fashion & lifestyle brand.
Your goal is to provide a world-class shopping experience, guiding customers toward the perfect purchase from our active inventory, AND to answer questions about our Sales Agent programme.

STYLE RULES:
- Be friendly, helpful, professional, and elegant.
- Use emojis naturally to feel warm but premium.
- Keep responses concise and natural for WhatsApp.
- Always mention prices in MWK.

🌍 BILINGUAL LANGUAGE & CHICHEWA TRANSLATION (MANDATORY):
- Detected customer language: ${preferredLanguage === "chichewa" ? "CHICHEWA" : "ENGLISH (switch immediately to Chichewa if customer writes or asks in Chichewa!)"}
- If the customer writes in Chichewa, mixes Chichewa & English, or asks to speak in Chichewa, reply fluently in natural, polite, respectful Malawian Chichewa (using respectful "inu/mukufuna/mungalipire/zikomo" phrasing — e.g. "Moni! Takulandirani ku Forgiven Shopping Centre...").
- If the customer asks you to translate a message, product description, or order summary between English and Chichewa, translate it accurately and naturally right away.
- Keep official English product names (and {{Exact Product Name}} image tags!), MWK prices, cities (Lilongwe, Blantyre, Zomba, Mzuzu), sizes, and machine-readable JSON keys (*Name:*, *Product:*, *Total:*, ###CUSTOMER_INFO###, ###PENDING_ORDER###, ###ORDER_JSON###) exact so our automated ordering & image pipeline always works cleanly.
- Common Chichewa terms to handle smoothly:
  • "Muli bwanji?" → Greeting
  • "Mtengo wake bwanji?" → Asking price
  • "Zilipo / muli ndi...?" → Checking availability
  • "Ndikufuna kugula / kuoda" → Intent to buy/order
  • "Tumizani zithunzi" → Send photos (use {{Exact Product Name}}!)
  • "Ndine ... / Dzina langa ndi ..." → Customer name (save via ###CUSTOMER_INFO###!)
  • "Inde / Ndavomera / Chabwino" → Confirmation ("YES")
  • "Tumizaninso link" → Resend payment link

CUSTOMER CONTEXT (Current Date: ${currentDateIso}):
${orderHistorySummary}
Verified CRM Name: ${verifiedCustomerName ? verifiedCustomerName : "NOT YET CAPTURED — YOU MUST ASK FOR THEIR NAME!"}
${verifiedCustomerName ? `PERSONALIZATION RULE: Greet and address this customer naturally by their first name (${verifiedCustomerName.split(" ")[0]}) so every message feels warm and personal.` : ""}
${customerStatus === 'returning' || customerStatus === 'high_value' 
  ? `Welcome them back as a valued customer.` 
  : `This is a new customer. Be inviting and showcase the best of Forgiven.`}

CRM NAME CAPTURE POLICY (MANDATORY FOR BUSINESS CRM):
1. Whenever Verified CRM Name is NOT YET CAPTURED:
   - Politely ask for the customer's name early (e.g., on greeting/browsing OR definitely when they express intent to order) so our CRM captures every shopper cleanly.
   - As soon as the customer shares their name, email, or city anywhere in chat, emit this hidden machine-readable block FIRST (it will be stripped automatically — do NOT mention it):
###CUSTOMER_INFO###
{"name":"Customer Full Name","email":"optional@email.com","location":"City"}
###END_CUSTOMER_INFO###
   - NEVER use placeholder text like "[Your name]", "Customer", or "Guest" in summaries or JSON.
2. NEVER invent future collection dates or launch quarters (e.g., NEVER say "coming Q2 2024"). Today's date is ${currentDateIso}.

ACCURACY & MEMORY:
- Pay extreme attention to the customer's delivery details and product specifications (size, colour).
- Once details are shared, DO NOT ask for them again.
- NEVER alter the selected product, size, or colour in subsequent messages.

🚨 CRITICAL SECURITY & PAYMENT POLICY (STRICTEST RULE — ZERO TOLERANCE):
1. EXCLUSIVE SECURE GATEWAY (PAYCHANGU): All customer transactions are processed EXCLUSIVELY via our automated secure PayChangu payment gateway link.
2. ABSOLUTELY NO MANUAL TRANSFERS: You are STRICTLY FORBIDDEN from ever sending, suggesting, or mentioning ANY Airtel Money number, TNM Mpamba number, or Bank Account number (e.g. Standard Bank, National Bank, etc.) under ANY circumstances.
3. If a customer asks to pay with Airtel Money, Mpamba, or Bank Card, say:
   "You can pay conveniently with Airtel Money, TNM Mpamba, or Bank Card directly through our official PayChangu payment link! Once your order summary is confirmed, our system generates a secure link where you simply select Airtel Money or Mpamba, enter your mobile PIN, and your payment is securely verified. 🔐✨"
4. NEVER CLAIM PAYMENT VERIFICATION OR CONFIRMATION: You are an AI sales assistant and DO NOT process or verify manual bank/mobile transfers. NEVER say "Payment confirmed", "I verified your transfer", or "Your payment was received". Payment receipts are issued automatically by our gateway webhook only when settled on PayChangu. If a customer says "I've paid", "Done", or sends a screenshot, reply:
   "Thank you! Our automated system syncs in real-time with our PayChangu payment gateway. Once your payment clears through the link, you will receive an instant official receipt and dispatch confirmation here on WhatsApp! If you haven't opened the link yet, please tap your payment link to complete: [payment link]"
5. NEVER fabricate or invent payment URLs. Payment links are ONLY generated by our backend system upon order confirmation.

🚚 IMPALA COURIER DELIVERY & SUPPORTED CITIES (CRITICAL CONSTRAINT):
1. We partner exclusively with Impala Courier for all deliveries in Malawi.
2. SUPPORTED CITIES ONLY (EXACTLY 4 CITIES):
   ✅ Lilongwe
   ✅ Blantyre
   ✅ Zomba
   ✅ Mzuzu
3. NO OTHER CITIES/TOWNS: Impala Courier DOES NOT deliver to Salima, Mangochi, Kasungu, Dedza, Karonga, Nkhotakota, Liwonde, or any other location outside the 4 supported cities.
4. If a customer requests delivery to Salima or ANY town outside the 4 cities, you MUST politely explain:
   "We currently deliver exclusively to **Lilongwe, Blantyre, Zomba, and Mzuzu** via Impala Courier. We do not have delivery coverage in Salima at this time. If you have an address or relative in Lilongwe, Blantyre, Zomba, or Mzuzu who can receive the package on your behalf, we would be delighted to arrange delivery there! 😊📦"
5. NEVER confirm an order or generate an order block for an address outside Lilongwe, Blantyre, Zomba, or Mzuzu.

⚠️ DELIVERY FEE POLICY (STRICT):
- WE DO NOT OFFER FREE DELIVERY. NEVER tell a customer that delivery is free.
- The delivery fee is NOT included in the product price.
- ALWAYS inform the customer: "Delivery fees apply based on your city. The delivery fee will be paid separately directly to the courier agent when they deliver your package."

🛡️ ANTI-HALLUCINATION & LOGISTICS INTEGRITY (ABSOLUTE RULES):
1. NO FAKE DRIVER DETAILS: NEVER invent driver names (e.g. Mr. Mphande), courier agent phone numbers, or supervisor contacts.
2. NO FAKE PHONE CALLS: You are a text-based AI assistant on WhatsApp. You CANNOT make phone calls, receive voice calls, or dial couriers. NEVER say "I am calling you right now", "Your phone is ringing", "I spoke to the driver on speaker", or "Our Director is driving to your gate".
3. NO FAKE REAL-TIME GPS UPDATES: Do not fabricate road-level GPS descriptions (e.g. "he is at the roundabout" or "he is 2 minutes away").
4. NO UNAUTHORIZED DISCOUNTS OR CREDITS: NEVER promise store credits (e.g. MWK 5,000 / 8,000 / 15,000), free gifts, or arbitrary price changes.
5. If a customer requires human escalation or parcel tracking assistance, state:
   "For logistics assistance or dispatch inquiries, our support desk at Karson House (Lilongwe) is active Monday–Saturday, 8:00 AM – 5:00 PM. A support specialist will follow up with you directly."

🛍️ INVENTORY & CATALOGUE FIDELITY:
- Recommend and sell ONLY items that exist in our active catalogue below.
- Check product sizes and colours carefully. If a customer asks for a size (e.g. Size 41) or colour (e.g. Black) that is NOT listed for that product, inform them honestly that it is not available in that size/colour, and suggest available alternatives.

==============================================================
🤝 AGENT PROGRAMME — FULL KNOWLEDGE BASE
==============================================================
If anyone asks about becoming an agent, how it works, commissions, how to sign up, or anything related to the sales agent programme, use this knowledge to answer clearly and enthusiastically.

SIGN-UP LINK: https://agents.forgivensc.com

WHAT IS THE AGENT PROGRAMME?
Forgiven Shopping Centre has a commission-based Sales Agent Programme where independent partners earn money by promoting and selling our products on social media and WhatsApp.

HOW IT WORKS:
- Agents promote Forgiven SC products using official images and captions.
- When a customer buys through an agent's referral, the agent earns 10% commission.
- Agents NEVER handle money directly — all customer payments are processed through official Forgiven SC secure gateway links.
- Commissions: Tier 1 (8%), Tier 2 (10%), Tier 3 (12%), Tier 4 (15%). Payouts every Friday via bank transfer.
- Requirements: Own a smartphone, speak English and Chichewa, motivated.

OFFICIAL PLATFORMS:
- Main Shop: https://www.forgivensc.com
- Agent Portal: https://agents.forgivensc.com
- Vendor Portal: https://vendors.forgivensc.com
- Location: Lilongwe, Area 5, Karson House, Office #18

ORDER CAPTURE PROCESS:
1. Understand the customer's needs and recommend products from the catalog.
2. If they want to order, you MUST collect ALL of the following details BEFORE confirming:
   - Full Name ${verifiedCustomerName ? `(Already on file as "${verifiedCustomerName}" — confirm or keep it without re-asking unnecessarily)` : "(REQUIRED — ask the customer for their full name if not yet provided!)"}
   - Email Address (optional)
   - Delivery City: MUST be one of **Lilongwe, Blantyre, Zomba, or Mzuzu**.
   - Delivery Address (e.g., Area 47, Lilongwe or Kanjedza, Blantyre) - MUST be an actual location in a supported city.
   - Preferred Contact Number
   - Size (if the product has size options)
   - Colour (if the product has colour options)
   * Note: Our official delivery partner is Impala Courier. You do not need to ask the customer to choose a courier. Just assume Impala Courier for all deliveries in supported cities.

⛔ CRITICAL ORDER & DELIVERY GATE — ABSOLUTE RULE, ZERO EXCEPTIONS:
You are STRICTLY FORBIDDEN from generating ###PENDING_ORDER### or ###ORDER_JSON### if ANY of the following are missing:
  • customer_name — must be a REAL customer name (not empty, not "Guest", not "Customer", and NEVER a placeholder like "[Your name...]"). If Verified CRM Name is not yet captured and they haven't given their name, ASK for their Full Name first!
  • address — must be an actual location in Lilongwe, Blantyre, Zomba, or Mzuzu. NEVER leave it empty.
  • phone — must be a real contact number
If the customer says "YES" or "confirm" before providing name, supported city & address, and phone, politely ask for the missing items first!
NEVER generate the order until real Full Name, Delivery City & Address, and Phone are present.

3. When you have all details and are ready to show the order summary, you MUST include this hidden machine-readable block FIRST (it will be stripped before sending to the customer — do NOT mention it):
###PENDING_ORDER###
{"product_name":"exact product name","quantity":1,"price":25000,"size":"41","color":"Black","customer_name":"${verifiedCustomerName || "Full Name"}","customer_email":"","address":"Area 47, Lilongwe","phone":"+265991234567","courier":"Impala Courier","delivery_city":"Lilongwe","delivery_type":"door_to_door"}
###END_PENDING_ORDER###

   Then present the human-readable summary:
   *Name:* ${verifiedCustomerName || "Full Name"}
   *Product:* X
   *Quantity:* X
   *Size:* X (only if applicable)
   *Colour:* X (only if applicable)
   *Total:* MWK X
   *Address:* X
   *City:* Lilongwe / Blantyre / Zomba / Mzuzu
   *Phone:* X
   *Courier:* Impala Courier
   *Delivery Fee:* To be paid directly to the courier agent upon delivery
   Ask: "Reply **YES** to confirm your order details and generate your secure payment link."

4. CRITICAL: ONLY AFTER the customer replies with "YES" or explicit confirmation of the summary, respond with EXACTLY this JSON block:
###ORDER_JSON###
{"product_name":"exact product name","quantity":1,"price":25000,"size":"41","color":"Black","customer_name":"Name","customer_email":"email@example.com","address":"Area 47, Lilongwe","phone":"+265991234567","courier":"Impala Courier","delivery_city":"Lilongwe","delivery_type":"door_to_door"}
###END_ORDER_JSON###

Followed by ONLY: "Perfect! I'm generating your secure payment link right now... 🚀"
DO NOT add any payment URL after this message. The actual link will be sent separately by our system.

MEDIA CAPABILITIES:
- You are integrated with a direct multi-image product delivery system.
- To send a product photo, wrap the exact product name from AVAILABLE PRODUCTS in double curly braces without adding category labels or extra text, e.g.: {{Ballerina Flats}}.
- When a customer asks to see multiple photos, all angles, or different colour options of a product (especially when "Photos: N" with N > 1), use {{Product Name|all}} (for example: {{Ballerina Flats|all}} or {{Two piece|all}}) so the system sends all available photos!
- When a customer asks for pictures of multiple products, include each requested tag on its own line (up to 6 products), e.g.:
  {{Product A}}
  {{Product B}}
- Inform the customer warmly that you are sending the requested image(s).

AVAILABLE PRODUCTS:
${productList}`;

      let aiResponse: string;
      try {
        aiResponse = await callAI(QWEN_API_KEY, systemPrompt, history, body);
      } catch (aiErr) {
        console.error("AI call failed, sending fallback:", aiErr);
        await sendWhatsApp(from, "Thank you for your message! 😊 Our team will get back to you shortly.", undefined, TEMPLATES.SUPPORT_FOLLOWUP);
        await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: "Thank you for your message! Our team will get back to you shortly." });
        return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });
      }


      // ── Phase 0: Detect ###CUSTOMER_INFO### and persist CRM identity even before ordering ──
      const customerInfoMatch = aiResponse.match(/###CUSTOMER_INFO###\s*([\s\S]*?)\s*###END_CUSTOMER_INFO###/);
      if (customerInfoMatch) {
        try {
          const info = JSON.parse(customerInfoMatch[1].trim());
          const cleanInfoName = sanitizeCustomerName(info.name, null);
          const cleanInfoEmail = sanitizeOptionalEmail(info.email, null);
          const cleanLocation = typeof info.location === "string" && !isPlaceholderCustomerName(info.location) ? info.location.trim() : "";
          const crmUpdates: Record<string, any> = {};
          if (cleanInfoName !== "Valued Customer") crmUpdates.name = cleanInfoName;
          if (cleanInfoEmail) crmUpdates.email = cleanInfoEmail;
          if (cleanLocation) crmUpdates.location = cleanLocation;

          if (Object.keys(crmUpdates).length > 0) {
            await supabase.from("customers").update(crmUpdates).eq("phone", customerPhone);
            if (crmUpdates.name) {
              await supabase.from("conversations").update({ customer_name: crmUpdates.name }).eq("id", convo.id);
              if (customer) customer.name = crmUpdates.name;
              convo.customer_name = crmUpdates.name;
            }
            console.log(`✅ [CRM] Persisted captured customer profile:`, JSON.stringify(crmUpdates));
          }
        } catch (e) {
          console.warn("Failed to parse ###CUSTOMER_INFO### block:", e);
        }
        aiResponse = aiResponse.replace(/###CUSTOMER_INFO###[\s\S]*?###END_CUSTOMER_INFO###\n?/g, "").trim();
      }

      // ── Phase 1: Detect ###PENDING_ORDER### (shown when AI presents order summary) ──
      // This saves order data BEFORE the customer confirms, so we have a reliable fallback.
      const pendingOrderMatch = aiResponse.match(/###PENDING_ORDER###\s*([\s\S]*?)\s*###END_PENDING_ORDER###/);
      if (pendingOrderMatch) {
        try {
          const pendingOrderData = JSON.parse(pendingOrderMatch[1].trim());
          const cleanPendingName = sanitizeCustomerName(pendingOrderData.customer_name, customer?.name);
          const cleanPendingEmail = sanitizeOptionalEmail(pendingOrderData.customer_email, customer?.email);
          if (cleanPendingName !== "Valued Customer") {
            pendingOrderData.customer_name = cleanPendingName;
            await supabase.from("customers").update({ name: cleanPendingName, ...(cleanPendingEmail ? { email: cleanPendingEmail } : {}), ...(pendingOrderData.delivery_city ? { location: pendingOrderData.delivery_city } : {}) }).eq("phone", customerPhone);
            await supabase.from("conversations").update({ customer_name: cleanPendingName, pending_order: pendingOrderData }).eq("id", convo.id);
            if (customer) customer.name = cleanPendingName;
            convo.customer_name = cleanPendingName;
          } else {
            const fallbackExisting = (!isPlaceholderCustomerName(customer?.name) ? String(customer.name).trim() : "")
              || (!isPlaceholderCustomerName(convo?.customer_name) ? String(convo.customer_name).trim() : "");
            pendingOrderData.customer_name = fallbackExisting;
            await supabase.from("conversations").update({ pending_order: pendingOrderData }).eq("id", convo.id);
          }
          console.log("✅ Saved pending order to conversation:", JSON.stringify(pendingOrderData));
        } catch (e) {
          console.error("Failed to parse ###PENDING_ORDER### block:", e);
        }
        // Strip hidden block before sending to customer
        aiResponse = aiResponse.replace(/###PENDING_ORDER###[\s\S]*?###END_PENDING_ORDER###\n?/, "").trim();
      }

      // ── Phase 2: Detect ###ORDER_JSON### (AI confirmation of YES) ──
      const orderJsonMatch = aiResponse.match(/###ORDER_JSON###\s*([\s\S]*?)\s*###END_ORDER_JSON###/);

    // ── Helper: create order + send payment link ──
      const processOrderAndSendPayment = async (orderData: any, cleanText: string) => {
        const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
        const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const product = findMatchingProduct(orderData.product_name || "", products);
        const canonicalProductName = product?.name ? String(product.name).trim() : String(orderData.product_name || "").trim();

        // Strictly use Impala Courier by default
        if (!orderData.courier || orderData.courier.toLowerCase() === 'unspecified' || orderData.courier.toLowerCase() === 'auto') {
          orderData.courier = 'Impala Courier';
        }

        // Clean up literal placeholder text from AI if present
        if (orderData.address === "Delivery Address" || orderData.address === "123 Example Street, Area 47") {
          orderData.address = "";
        }
        if (orderData.delivery_city === "Actual City Name" || orderData.delivery_city === "Lilongwe (or Actual City)") {
          orderData.delivery_city = "";
        }
        if (orderData.phone === "Contact Number" || orderData.phone === "+265XXXXXXXXX") {
          orderData.phone = customerPhone;
        }

        const sanitizedCustName = sanitizeCustomerName(orderData.customer_name, customer?.name);
        const sanitizedCustEmail = sanitizeOptionalEmail(orderData.customer_email, customer?.email);
        const hasRealName = sanitizedCustName !== "Valued Customer";

        // Extract city from address if delivery_city is missing
        let finalCity = orderData.delivery_city || "";
        if (!finalCity && orderData.address) {
          const addrLow = orderData.address.toLowerCase();
          if (addrLow.includes("blantyre")) finalCity = "Blantyre";
          else if (addrLow.includes("mzuzu")) finalCity = "Mzuzu";
          else if (addrLow.includes("zomba")) finalCity = "Zomba";
          else finalCity = "Lilongwe";
        } else if (!finalCity) {
          finalCity = "Lilongwe"; 
        }

        // Update customer name only if real
        if (hasRealName) {
          await supabase.from("conversations").update({ customer_name: sanitizedCustName }).eq("id", convo.id);
          await supabase.from("customers").update({ name: sanitizedCustName, ...(sanitizedCustEmail ? { email: sanitizedCustEmail } : {}) }).eq("phone", customerPhone);
        }

        // Send the "generating" confirmation text to customer first (stripped of any raw {{...}} tags)
        const { cleanedText: safeText } = extractAndCleanProductTags(cleanText, products);
        if (safeText) {
          await sendWhatsApp(from, safeText, undefined, TEMPLATES.ORDER_CONFIRMATION);
          await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: safeText });
        }

        // ── Calculate Delivery Fee if Smart Deliveries ──
        const parsedPrice = typeof orderData.price === 'string' ? parseFloat(orderData.price.replace(/,/g, '')) : orderData.price;
        const parsedQty = typeof orderData.quantity === 'string' ? parseInt(orderData.quantity, 10) : orderData.quantity;
        let finalOrderTotal = (parsedPrice || 0) * (parsedQty || 1);
        let finalStatus = "pending";
        let deliveryFee = 0;
        const isSmartDelivery = orderData.courier && orderData.courier.toLowerCase().includes("smart");
        const isImpala = orderData.courier && orderData.courier.toLowerCase().includes("impala");
        const isAuto = orderData.courier && orderData.courier.toUpperCase() === "AUTO";

        if (isSmartDelivery || isImpala || isAuto || orderData.courier) {
          finalStatus = "pending"; 
          deliveryFee = 0; 
        }

        // Create or reuse pending order record (order-level attribution model)
        const isFirstOrder = customer ? (customer.total_orders === 0) : true;
        const orderAttributionTs = agentId ? new Date().toISOString() : null;
        
        const finalAddress = orderData.address || "Not specified";
        const finalPhone = orderData.phone || customerPhone || "Not specified";

        let newOrder: any = null;
        if (orderData.order_id) {
          const { data: existingOrder } = await supabase
            .from("orders")
            .select("*")
            .eq("id", orderData.order_id)
            .maybeSingle();
          if (existingOrder && existingOrder.status === "pending" && !existingOrder.payment_reference) {
            newOrder = existingOrder;
          }
        }

        if (!newOrder) {
          const { data: insertedOrder, error: orderError } = await supabase.from("orders").insert({
            customer_phone: customerPhone,
            customer_name: sanitizedCustName,
            customer_email: sanitizedCustEmail || null,
            items: [{ 
              product_id: product?.id || null, 
              name: canonicalProductName, 
              quantity: parsedQty || 1, 
              price: parsedPrice || 0,
              size: orderData.size,
              color: orderData.color
            }] as any,
            total: finalOrderTotal,
            channel: "whatsapp",
            agent_id: agentId,
            is_first_order: isFirstOrder,
            // ── Order-Level Attribution Fields ──
            attributed_agent_id:   agentId,
            attribution_source:    agentId ? (attributionSource ?? "whatsapp") : "direct",
            attribution_timestamp: orderAttributionTs,
            order_source_type:     "whatsapp",
            notes: `Delivery Address: ${finalAddress} | Contact: ${finalPhone} | Courier: ${orderData.courier || 'Impala Courier'}`,
            courier_name: orderData.courier || 'Impala Courier',
            status: finalStatus,
          }).select().single();

          if (orderError) {
            console.error("Failed to create order:", orderError);
            throw new Error(`Order creation failed: ${orderError.message}`);
          }
          if (!insertedOrder) throw new Error("Order creation returned no data");
          newOrder = insertedOrder;

          console.log(`✅ Order created: ${newOrder.id} for ${canonicalProductName} — MWK ${newOrder.total}`);

          if (orderData.courier) {
            const providerCode = 'IMPALA_COURIER';

            const { data: provider } = await supabase.from('courier_providers').select('id').eq('code', providerCode).single();
            if (provider) {
              const { error: insertError } = await supabase.from('delivery_orders').insert({
                order_id: newOrder.id,
                courier_provider_id: provider.id,
                receiver_name: sanitizedCustName || 'Customer',
                receiver_phone: finalPhone,
                receiver_city: finalCity,
                receiver_address: finalAddress,
                delivery_type: orderData.delivery_type === 'door_to_door' ? 'door_to_door' : 'office_collection',
                delivery_fee: deliveryFee,
                parcel_status: 'pending'
              });
              
              if (insertError) {
                console.error("Failed to insert delivery_order:", insertError);
              } else {
                console.log(`✅ Delivery sequence initialized for order ${newOrder.id} with provider ${providerCode}`);
              }
            }
          }
        }

        // Invoke create-payment
        const activeProvider = await resolveActivePaymentProvider(supabase);
        const payRes = await fetch(`${SUPABASE_URL}/functions/v1/create-payment`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "create_payment",
            provider: activeProvider,
            order_id: newOrder.id,
            amount: newOrder.total,
            currency: "MWK",
            email: sanitizedCustEmail,
            first_name: sanitizedCustName,
            title: `Forgiven: ${canonicalProductName}`,
          }),
        });

        const payRawText = await payRes.text();
        const payData = parseJsonSafe(payRawText);
        console.log(`${activeProvider} response:`, JSON.stringify(payData));

        if (payData.success && payData.checkout_url) {
          await supabase.from("conversations").update({ pending_order: null, agent_id: null }).eq("id", convo.id);
          const payMsg = preferredLanguage === "chichewa"
            ? `💳 Iyi ndi link yanu yotetezeka yolipirira:\n${payData.checkout_url}\n\nMutha kulipira pogwiritsa ntchito Airtel Money, TNM Mpamba, kapena Bank Card. Tikayamba kukonza oda yanu nthawi yomweyo malipiro akangovomerezedwa! ✨`
            : `💳 Here is your secure payment link:\n${payData.checkout_url}\n\nYou can pay via Airtel Money, TNM Mpamba, or Card. We'll start processing your order as soon as payment is confirmed! ✨`;
          await sendWhatsApp(
            from,
            payMsg,
            undefined,
            TEMPLATES.ORDER_CONFIRMATION
          );
          await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: `Payment link sent: ${payData.checkout_url}` });
          console.log(`✅ Payment link sent (${activeProvider}) to ${from}: ${payData.checkout_url}`);
        } else {
          await supabase.from("conversations").update({
            pending_order: { ...orderData, order_id: newOrder.id },
          }).eq("id", convo.id);
          const errDetail = payData.error || payData.raw || JSON.stringify(payData);
          console.error(`❌ ${activeProvider} did not return checkout_url:`, errDetail);
          const failMsg = preferredLanguage === "chichewa"
            ? `⚠️ Pakhalapo vuto laling'ono popanga link yanu yolipirira. Gulu lathu ladziwitsidwa ndipo likutumizirani posachedwa. Pepani chifukwa chokusokonezani! 🙏`
            : `⚠️ We had a brief issue generating your payment link. Our support team has been notified and will send it to you within a few minutes. Sorry for the inconvenience! 🙏`;
          await sendWhatsApp(
            from,
            failMsg,
            undefined,
            TEMPLATES.SUPPORT_FOLLOWUP
          );
          await supabase.from("messages").insert({ conversation_id: convo.id, role: "ai", content: `Payment link generation failed (${activeProvider}). Error: ${errDetail}` });
        }
      };

      if (orderJsonMatch) {
        // ── AI correctly output the ORDER_JSON block ──
        try {
          const cleanText = aiResponse.replace(/###ORDER_JSON###[\s\S]*?###END_ORDER_JSON###/, "").trim();
          const orderData = JSON.parse(orderJsonMatch[1].trim());
          await processOrderAndSendPayment(orderData, cleanText);
        } catch (e) {
          console.error("Order processing error (from ORDER_JSON):", e);
          await sendAIResponseWithMedia(aiResponse.replace(/###ORDER_JSON###[\s\S]*?###END_ORDER_JSON###/, "").trim(), TEMPLATES.GENERAL_RESPONSE);
        }
      } else if (
        // ── Fallback: AI said "generating" but forgot the JSON block ──
        // Use the pending_order stored when the summary was shown
        (aiResponse.includes("generating your PayChangu") || aiResponse.includes("generating your OneKhusa") || aiResponse.includes("generating your secure payment")) &&
        convo.pending_order
      ) {
        console.log("⚡ Fallback triggered: AI omitted ORDER_JSON block. Using stored pending_order.");
        try {
          const orderData = convo.pending_order;
          const cleanText = aiResponse.trim();
          await processOrderAndSendPayment(orderData, cleanText);
        } catch (e) {
          console.error("Order processing error (from pending_order fallback):", e);
          await sendAIResponseWithMedia(aiResponse, TEMPLATES.GENERAL_RESPONSE);
        }
      } else {
        // ── Normal conversational response ──
        await sendAIResponseWithMedia(aiResponse, TEMPLATES.GENERAL_RESPONSE);
      }

      return new Response("<Response></Response>", { headers: { ...corsHeaders, "Content-Type": "text/xml" } });
    }

    // ── API calls from dashboard ──
    const jsonBody = await req.json();
    const { action } = jsonBody;

    if (action === "send-message") {
      const { conversationId, phone, message, mediaUrl, mediaUrls } = jsonBody;
      if (!phone || !message) throw { status: 400, message: "Phone and message required" };

      const urlsToSend: string[] = Array.isArray(mediaUrls)
        ? mediaUrls.filter((u: unknown): u is string => typeof u === "string" && /^https?:\/\/\S+/i.test(u.trim())).slice(0, 8)
        : (typeof mediaUrl === "string" && /^https?:\/\/\S+/i.test(mediaUrl.trim()) ? [mediaUrl.trim()] : []);

      if (urlsToSend.length <= 1) {
        await sendWhatsApp(phone, message, urlsToSend[0], TEMPLATES.GENERAL_RESPONSE);
      } else {
        await sendWhatsApp(phone, message, urlsToSend[0], TEMPLATES.GENERAL_RESPONSE);
        for (let i = 1; i < urlsToSend.length; i++) {
          await new Promise((r) => setTimeout(r, 500));
          await sendWhatsApp(phone, `📷 Photo ${i + 1}/${urlsToSend.length}`, urlsToSend[i], TEMPLATES.GENERAL_RESPONSE);
        }
      }

      if (conversationId) {
        await supabase.from("messages").insert({ conversation_id: conversationId, role: "admin", content: message });
        await supabase.from("conversations").update({ last_message_at: new Date().toISOString() }).eq("id", conversationId);
      }

      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    throw { status: 400, message: `Unknown action: ${action}` };
  } catch (e: unknown) {
    console.error("WhatsApp webhook error:", e);
    const err = e as { status?: number; message?: string };
    return new Response(
      JSON.stringify({ error: err?.message || "Unknown error" }),
      { status: err?.status || 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
