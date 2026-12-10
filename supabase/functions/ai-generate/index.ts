import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import OpenAI from "npm:openai@4";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const DEFAULT_QWEN_BASE_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const MODEL_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// Ranked baseline candidates (newest rolling aliases & generations first)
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
  "embedding",
  "rerank",
  "audio",
  "tts",
  "asr",
  "ocr",
  "realtime",
  "live",
  "coder",
  "math",
  "image",
  "video",
  "wan",
  "mt-",
];

let cachedModelIds: string[] | null = null;
let cachedAt = 0;

/**
 * Extracts a comparable numeric score from versioned Qwen model IDs
 * (e.g., qwen4-plus > qwen3.8-max > qwen3.7-plus > qwen3-vl-plus > qwen-plus).
 */
function scoreModelRecency(id: string, isVision: boolean): number {
  const lower = id.toLowerCase();
  if (!lower.startsWith("qwen")) return -1;
  if (EXCLUDED_MODEL_KEYWORDS.some((kw) => lower.includes(kw))) return -1;

  const hasVl = lower.includes("-vl");
  if (isVision && !hasVl && !lower.includes("omni")) return -1;
  if (!isVision && hasVl) return -1;

  let score = 0;
  if (lower.endsWith("-latest")) score += 10_000;

  const verMatch = lower.match(/^qwen(\d+(?:\.\d+)?)/);
  if (verMatch) {
    score += parseFloat(verMatch[1]) * 1_000;
  }

  if (lower.includes("plus")) score += 300;
  else if (lower.includes("max")) score += 250;
  else if (lower.includes("flash")) score += 200;
  else if (lower.includes("turbo")) score += 150;

  // Prefer un-dated rolling aliases over date-pinned snapshots when tied
  if (!/\d{4}-\d{2}-\d{2}/.test(lower)) score += 50;

  return score;
}

async function getLiveModelIds(client: OpenAI, forceRefresh = false): Promise<string[]> {
  const now = Date.now();
  if (!forceRefresh && cachedModelIds && (now - cachedAt) < MODEL_CACHE_TTL_MS) {
    return cachedModelIds;
  }

  try {
    const list = await client.models.list();
    const ids: string[] = [];
    for (const item of list.data ?? []) {
      if (item?.id) ids.push(item.id);
    }
    if (ids.length > 0) {
      cachedModelIds = ids;
      cachedAt = now;
      return ids;
    }
  } catch (err) {
    console.warn("Could not list live models from DashScope; using curated fallbacks:", err);
  }
  return cachedModelIds ?? [];
}

async function getCandidateModels(client: OpenAI, isVision: boolean, forceRefresh = false): Promise<string[]> {
  const envOverride = isVision
    ? Deno.env.get("QWEN_VISION_MODEL")
    : Deno.env.get("QWEN_MODEL");

  const liveIds = await getLiveModelIds(client, forceRefresh);
  const rankedLive = liveIds
    .map((id) => ({ id, score: scoreModelRecency(id, isVision) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.id);

  const defaults = isVision ? FALLBACK_VISION_MODELS : FALLBACK_TEXT_MODELS;
  const combined = [
    ...(envOverride ? [envOverride] : []),
    ...rankedLive,
    ...defaults,
  ];

  // Preserve priority order while deduplicating
  return Array.from(new Set(combined));
}

function isModelNotFoundError(err: any): boolean {
  const status = err?.status ?? err?.code;
  const code = err?.error?.code ?? err?.code;
  const msg = String(err?.message ?? err?.error?.message ?? "").toLowerCase();
  return status === 404 || code === "model_not_found" || msg.includes("model not exist") || msg.includes("model_not_found");
}

function extractMessageText(completion: OpenAI.Chat.ChatCompletion): string {
  const raw = completion?.choices?.[0]?.message?.content as unknown;
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((part: any) => (typeof part === "string" ? part : part?.text ?? ""))
      .join("")
      .trim();
  }
  return "";
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const { type, productName, productCategory, productPrice, currency, context, productImage, imageUrl } = await req.json();
    const QWEN_API_KEY = Deno.env.get("QWEN_API_KEY") || Deno.env.get("DASHSCOPE_API_KEY");
    if (!QWEN_API_KEY) throw new Error("QWEN_API_KEY is not configured");

    const client = new OpenAI({
      apiKey: QWEN_API_KEY,
      baseURL: Deno.env.get("QWEN_BASE_URL") || DEFAULT_QWEN_BASE_URL,
    });

    const resolvedProductImage = productImage || imageUrl;
    let systemPrompt = "";
    let userPrompt = "";
    let isVisionTask = false;
    let messagesPayload: OpenAI.Chat.ChatCompletionMessageParam[] = [];

    switch (type) {
      case "product-description":
        if (resolvedProductImage) {
          isVisionTask = true;
          systemPrompt = "You are a luxury fashion copywriter for Forgiven Shopping Centre, a premium fashion & lifestyle brand in Malawi. Write a compelling, elegant product description based on the provided product name and image. Observe the product design, color, material, and style in the image, and write 2-3 sophisticated sentences describing the product. Do NOT include any social media pitch, tags, emojis, or hashtags.";
          messagesPayload = [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: `Write an elegant product description for: "${productName}" in category "${productCategory}", priced at ${currency} ${productPrice}.` },
                { type: "image_url", image_url: { url: resolvedProductImage } }
              ]
            }
          ];
        } else {
          systemPrompt = "You are a luxury fashion copywriter for Forgiven Shopping Centre, a premium fashion & lifestyle brand in Malawi. Write a compelling, elegant product description based on the product name and category. Highlight its quality, style, design, and value in 2-3 sophisticated sentences. Do NOT include any social media pitch, tags, emojis, or hashtags.";
          userPrompt = `Write a compelling product description for: "${productName}" in category "${productCategory}", priced at ${currency} ${productPrice}. ${context || ""}`;
        }
        break;
      case "social-post":
        systemPrompt = "You are a social media manager for Forgiven Shopping Centre. Create engaging, trendy social media posts with emojis and hashtags. Keep posts concise and attention-grabbing.";
        userPrompt = `Create a social media post for: "${productName}" (${productCategory}) at ${currency} ${productPrice}. ${context || ""}`;
        break;
      case "campaign":
        systemPrompt = "You are a marketing strategist for Forgiven Shopping Centre. Create campaign ideas with catchy headlines, target audience, and key messages.";
        userPrompt = `Create a marketing campaign concept for: ${context || productName}`;
        break;
      case "business-insight":
        systemPrompt = "You are an AI business analyst for Forgiven Shopping Centre, a fashion brand in Malawi. Provide actionable insights, recommendations, and strategies based on the data provided. Be specific and data-driven.";
        userPrompt = context || "Provide general business insights and recommendations.";
        break;
      case "chat":
        systemPrompt = "You are the AI business assistant for Forgiven Shopping Centre, a fashion & lifestyle brand in Malawi. You help with business strategy, product recommendations, marketing ideas, inventory management, and customer engagement. Be concise, professional, and actionable.";
        userPrompt = context || "Hello";
        break;
      case "profit-insights":
        systemPrompt = "You are a senior AI business strategist for Forgiven Shopping Centre in Malawi. Analyze the provided profit metrics (Revenue, Base Profit, Surplus) in MWK currency and provide exactly 2 distinct, highly strategic business insights. Format all currency figures using 'MWK' (e.g., MWK 183,281.08) and never use '$' or 'USD'. Each insight must be a JSON object in this format: { \"title\": \"...\", \"content\": \"...\", \"type\": \"positive\" | \"warning\" }. Return ONLY a JSON array containing these 2 objects.";
        userPrompt = `Metrics Analysis Request: ${context}`;
        break;
      default:
        throw new Error(`Unknown content type: ${type}`);
    }

    if (messagesPayload.length === 0) {
      messagesPayload = [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ];
    }

    let candidates = await getCandidateModels(client, isVisionTask, false);
    let refreshedOnMiss = false;
    let completion: OpenAI.Chat.ChatCompletion | null = null;
    let content = "";
    let usedModel = "";
    let lastError: unknown = null;

    for (let i = 0; i < candidates.length; i++) {
      const modelToUse = candidates[i];
      try {
        const res = await client.chat.completions.create({
          model: modelToUse,
          messages: messagesPayload,
          temperature: 0.7,
          max_tokens: 1024,
        });
        const extracted = extractMessageText(res);
        if (!extracted) {
          console.warn(`Empty completion from model=${modelToUse}:`, JSON.stringify(res).slice(0, 400));
          lastError = new Error(`Empty response from ${modelToUse}`);
          continue;
        }
        completion = res;
        content = extracted;
        usedModel = res.model || modelToUse;
        break;
      } catch (err: any) {
        lastError = err;
        const status = err?.status;
        console.error(`Qwen SDK error (model=${modelToUse}, status=${status}):`, err?.message || err);

        if (status === 429) {
          return new Response(JSON.stringify({ error: "Rate limited. Please try again shortly." }), {
            status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (status === 402) {
          return new Response(JSON.stringify({ error: "AI credits exhausted. Please add funds to your Qwen account.", fallback: true }), {
            status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        if (isModelNotFoundError(err)) {
          if (!refreshedOnMiss) {
            refreshedOnMiss = true;
            cachedModelIds = null;
            candidates = await getCandidateModels(client, isVisionTask, true);
          }
          continue;
        }

        // For vision tasks, if a model rejects image format or unsupported parameter, try next candidate
        if (isVisionTask && status === 400) {
          continue;
        }

        throw new Error("AI generation failed");
      }
    }

    if (!completion || !content) {
      console.error("All Qwen candidate models failed:", lastError);
      throw new Error("AI generation failed");
    }

    return new Response(
      JSON.stringify({ success: true, content, model: usedModel }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("Error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
