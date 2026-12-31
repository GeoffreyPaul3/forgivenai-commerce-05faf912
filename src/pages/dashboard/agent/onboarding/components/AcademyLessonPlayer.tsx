import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Volume2,
  VolumeX,
  Subtitles,
  CheckCircle2,
  ShieldCheck,
  Share2,
  CreditCard,
  Coins,
  Truck,
  MapPin,
  AlertTriangle,
  Sparkles,
  TrendingUp,
  MessageCircle,
  Calendar,
  Ruler,
  PackageCheck,
  GraduationCap,
  Loader2,
} from "lucide-react";

export interface AcademyPlayerModule {
  id: string;
  title: string;
  duration: string;
  summary: string;
  keyPoints: string[];
  example?: string;
  videoUrl?: string;
}

interface LessonScene {
  label: string;
  headline: string;
  caption: string;
  /** Conversational, tutor-style spoken script read aloud with synced word highlighting. */
  tutorScript: string;
  /** Minimum fallback duration in ms when sound is muted or speech API is unavailable. */
  durationMs: number;
  kind: "intro" | "flow" | "interactive" | "example" | "summary";
}

// ─── Enterprise Tutor Scripts (written like a warm, encouraging FSC mentor) ──

const TUTOR_SCRIPTS_BY_MODULE: Record<string, string[]> = {
  mod1: [
    "Welcome! I'm Grace, your Forgiven Shopping Centre Sales Coach. In this quick lesson, let's see how you can build real income with zero upfront inventory cost.",
    "Here is the best part: you promote verified Forgiven products using our official photos and your personal referral link. Only the closing agent who secures the sale earns the commission — so always share your own link.",
    "Notice the safety shield right here. Customers never send cash, Airtel Money, or Mpamba to your personal phone. Every payment goes strictly through official Forgiven Shopping Centre payment channels.",
    "Picture this: you post a dress on WhatsApp Status with your referral code. A buyer pays directly through our link, we ship via Impala Courier across Lilongwe, Blantyre, Zomba, or Mzuzu, and your sale is credited automatically.",
    "You have got the Forgiven advantage down! Next, answer the quick knowledge check below to lock in your XP and unlock Module two.",
  ],
  mod2: [
    "Welcome back! Finding the right product makes selling feel effortless. Let's learn how to match winning pieces accurately to your customers.",
    "Focus first on fast-moving Essentials like dresses, flats, sandals, handbags, and two-piece sets. Remember, Luxury items stay in-house and will not show inside the Agent Portal.",
    "Try the Sizing Check Lab right on screen! Tap between UK and China sizing. A China size Large often fits like a Small Cut, so always confirm stock, colour, size standard, and fit type before promising anything.",
    "When a buyer usually wears UK six shoes and the listing reads China sizing with Small Cut, flag it kindly before confirming the order. That single habit prevents returns and builds lifelong trust.",
    "Brilliant work! Let's jump down to the quick check question to earn your XP and move on to Pricing and Margins.",
  ],
  mod3: [
    "Hey there! Let's make pricing and margins crystal clear — because this exact formula shows up in your Final Assessment.",
    "Remember the golden difference: Gross Margin divides profit by the selling price, while Markup divides profit by the cost. Always quote official Forgiven prices, and never invent your own discounts.",
    "Go ahead and play with the sliders right now! With a cost of ten thousand kwacha and a selling price of fifteen thousand, profit is five thousand. Dividing five thousand by fifteen thousand gives a thirty-three point three percent gross margin — even though markup is fifty percent.",
    "Your own commission comes from your monthly tier rate — eight, ten, twelve, or fifteen percent — multiplied by each qualifying product's acquisition cost.",
    "You just mastered the number-one question agents miss on the final exam. Answer the quick check below to claim your XP!",
  ],
  mod4: [
    "Let's walk through closing your very first sale smoothly, step by step, just like our top-performing partners do on WhatsApp.",
    "Start with warmth and always capture the shopper's full name early. That way our CRM remembers them and every follow-up feels personal.",
    "Watch this live chat simulation unfold. Notice how the agent sends exact prices in kwacha, asks for full name, city, landmark, phone number, size, and colour — then shares the official payment link.",
    "Always remind your customer politely that delivery is not free — the Impala Courier fee is paid separately directly to the courier agent when the parcel arrives.",
    "Smooth, simple, and professional! Pass the quick check below to collect your biggest XP boost yet.",
  ],
  mod5: [
    "Every great salesperson hears price or trust objections. Let's practice turning hesitation into confident orders without cutting your earnings.",
    "When a buyer says something feels expensive, never panic and slash the price by twenty percent. Lead with value first: fabric quality, durability, convenience, and official Forgiven service.",
    "Try tapping each response in the lab on screen! See how leading with quality — and only offering a small approved five percent incentive to close today — protects both customer trust and profit margin.",
    "For trust concerns, reassure shoppers calmly that payments go through verified Forgiven channels and orders travel via Impala Courier. Stay gracious even if someone buys later — kindness wins repeat customers.",
    "Fantastic instinct! Complete the quick check below and let's head into Delivery next.",
  ],
  mod6: [
    "Let's make sure every single parcel reaches your customer smoothly and on time across Malawi.",
    "Our official delivery partner is Impala Courier, serving exactly four cities: Lilongwe, Blantyre, Zomba, and Mzuzu. We never promise delivery to unsupported towns.",
    "Look at the route map lighting up. Before dispatching any order, always verify the customer's exact city, area or landmark, and a reachable phone number first.",
    "For example, in Lilongwe write: Area forty-seven, Sector three, near the filling station, plus their phone number. And remind them the courier fee is paid on delivery.",
    "Clean logistics means happy repeat shoppers! Answer the quick check below to unlock our final module.",
  ],
  mod7: [
    "You made it to the final lesson! Now let's look at how to climb from Tier one all the way to Tier four at fifteen percent commission.",
    "Tiers are calculated over each Africa Blantyre calendar month: below two hundred thousand earns eight percent; two hundred to five hundred thousand earns ten percent; five hundred thousand to one million earns twelve percent; and one million plus earns fifteen percent.",
    "Drag the monthly sales slider in the lab! Here is the exciting part: when you hit a higher tier at month-end, that higher rate upgrades retrospectively across every qualifying item you sold that month.",
    "Under policy version three, commission becomes payable after delivery or collection plus seven calendar days clearance with no open disputes. Payouts are scheduled automatically on the eighth of every month.",
    "Congratulations — you have completed all seven lessons of the Forgiven Sales Academy! Pass this final quick check to unlock your Final Assessment.",
  ],
};

function buildScenes(mod: AcademyPlayerModule): LessonScene[] {
  const shortPoints = mod.keyPoints;
  const scripts = TUTOR_SCRIPTS_BY_MODULE[mod.id] || [];
  return [
    {
      label: "Scene 1 · Welcome",
      headline: mod.title,
      caption: mod.summary,
      tutorScript: scripts[0] || `Welcome! Let's learn ${mod.title}. ${mod.summary}`,
      durationMs: 6500,
      kind: "intro",
    },
    {
      label: "Scene 2 · Key Rule",
      headline: "Core Principle to Remember",
      caption: shortPoints[0] || mod.summary,
      tutorScript: scripts[1] || shortPoints[0] || mod.summary,
      durationMs: 7500,
      kind: "flow",
    },
    {
      label: "Scene 3 · Interactive Lab",
      headline: "Try It With Your Tutor",
      caption: shortPoints[1] || mod.example || mod.summary,
      tutorScript: scripts[2] || shortPoints[1] || mod.summary,
      durationMs: 8500,
      kind: "interactive",
    },
    {
      label: "Scene 4 · Real Example",
      headline: "How This Works in Real Life",
      caption: mod.example || shortPoints[2] || mod.summary,
      tutorScript: scripts[3] || mod.example || shortPoints[2] || mod.summary,
      durationMs: 7500,
      kind: "example",
    },
    {
      label: "Scene 5 · Ready",
      headline: "Great Job — You're Ready!",
      caption: shortPoints[3] || shortPoints[2] || "Apply this on every FSC order.",
      tutorScript:
        scripts[4] ||
        `Well done! ${shortPoints[3] || shortPoints[2] || "You are ready for the quick check below."}`,
      durationMs: 6000,
      kind: "summary",
    },
  ];
}

// ─── Web Audio API Subtle Chimes (zero external MP3 assets, never 404s) ──────

let sharedAudioCtx: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(
  freq: number,
  durationSec: number,
  startOffsetSec = 0,
  volume = 0.045,
  type: OscillatorType = "sine"
) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore browsers blocking audio prior to user gesture
  }
}

function playTransitionChime(enabled: boolean) {
  if (!enabled) return;
  playTone(523.25, 0.22, 0, 0.035, "sine"); // C5
  playTone(659.25, 0.28, 0.07, 0.03, "sine"); // E5
}

function playCompletionChord(enabled: boolean) {
  if (!enabled) return;
  playTone(523.25, 0.35, 0, 0.04, "sine"); // C5
  playTone(659.25, 0.38, 0.09, 0.04, "sine"); // E5
  playTone(783.99, 0.48, 0.18, 0.045, "sine"); // G5
  playTone(1046.5, 0.6, 0.28, 0.035, "triangle"); // C6
}

function playTapSound(enabled: boolean) {
  if (!enabled) return;
  playTone(740, 0.08, 0, 0.02, "triangle");
}

// ─── Studio Neural Audio Cache (shared across lesson replays via UGC TTS) ────

interface StudioAudioEntry {
  audioUrl: string;
  provider: string;
  cached: boolean;
}

const sessionAudioCache = new Map<string, StudioAudioEntry>();
const inFlightAudioRequests = new Map<string, Promise<StudioAudioEntry | null>>();

function hashScript(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function buildTutorCacheKey(modId: string, sceneIdx: number, script: string): string {
  return `academy-tutor/${modId}-s${sceneIdx}-${hashScript(script)}`;
}

async function fetchStudioTutorAudio(
  modId: string,
  sceneIdx: number,
  script: string
): Promise<StudioAudioEntry | null> {
  const cacheKey = buildTutorCacheKey(modId, sceneIdx, script);
  const existing = sessionAudioCache.get(cacheKey);
  if (existing) return existing;

  const inflight = inFlightAudioRequests.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<StudioAudioEntry | null> => {
    try {
      const { data, error } = await supabase.functions.invoke("ugc-generate", {
        body: {
          action: "generate-tts",
          text: script,
          voice: "grace-tutor",
          cacheKey,
        },
      });
      if (error || !data?.success || !data?.audioUrl) {
        console.warn("[AcademyTutor] Studio TTS unavailable, using fallback:", error || data?.error);
        return null;
      }
      const entry: StudioAudioEntry = {
        audioUrl: data.audioUrl,
        provider: String(data.provider || "elevenlabs"),
        cached: Boolean(data.cached),
      };
      sessionAudioCache.set(cacheKey, entry);
      return entry;
    } catch (err) {
      console.warn("[AcademyTutor] Studio TTS request failed, using fallback:", err);
      return null;
    } finally {
      inFlightAudioRequests.delete(cacheKey);
    }
  })();

  inFlightAudioRequests.set(cacheKey, task);
  return task;
}

/**
 * Character- and punctuation-weighted word ranges so karaoke caption highlighting
 * stays locked to natural human breath pauses inside the real ElevenLabs MP3.
 */
function computeWordRanges(words: string[]): Array<{ start: number; end: number }> {
  const weights = words.map((w) => {
    let wt = Math.max(2, w.replace(/[^a-zA-Z0-9]/g, "").length);
    if (/[.!?]$/.test(w)) wt += 6;
    else if (/[,;:—–-]$/.test(w)) wt += 3.2;
    return wt;
  });
  const total = weights.reduce((sum, n) => sum + n, 0) || 1;
  let cursor = 0;
  return weights.map((wt) => {
    const start = cursor / total;
    cursor += wt;
    return { start, end: cursor / total };
  });
}

function wordIndexForRatio(ranges: Array<{ start: number; end: number }>, ratio: number): number {
  if (!ranges.length) return -1;
  const clamped = Math.max(0, Math.min(0.9999, ratio));
  for (let i = 0; i < ranges.length; i++) {
    if (clamped < ranges[i].end) return i;
  }
  return ranges.length - 1;
}

// ─── Best Natural Voice Picker (offline browser fallback only) ───────────────

function pickBestTutorVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const preferredKeywords = [
    "natural",
    "neural",
    "online",
    "aria",
    "libby",
    "sonia",
    "samantha",
    "serena",
    "karen",
    "moira",
    "google uk english female",
    "google us english",
  ];
  const englishVoices = voices.filter((v) => /^en(-|_|$)/i.test(v.lang));
  const pool = englishVoices.length > 0 ? englishVoices : voices;

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of pool) {
    const nameLow = v.name.toLowerCase();
    let score = 0;
    if (/en-(gb|za|ke|ng|mw)/i.test(v.lang)) score += 12;
    else if (/en-us/i.test(v.lang)) score += 8;
    for (let i = 0; i < preferredKeywords.length; i++) {
      if (nameLow.includes(preferredKeywords[i])) {
        score += 30 - i;
      }
    }
    if (v.localService) score += 2;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

// ─── Module-Specific Animated Visuals & Interactive Labs ─────────────────────

function Mod1EcosystemVisual({ soundOn }: { soundOn: boolean }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const steps = [
    { icon: Share2, title: "1. Share Link", sub: "Use your personal code", color: "bg-pink-500/20 text-pink-100 border-pink-300/35" },
    { icon: CreditCard, title: "2. Official Pay", sub: "Buyer pays FSC directly", color: "bg-amber-400/20 text-amber-100 border-amber-300/35" },
    { icon: Coins, title: "3. Earn 8–15%", sub: "Zero upfront stock cost", color: "bg-emerald-400/20 text-emerald-100 border-emerald-300/35" },
  ];
  return (
    <div className="w-full space-y-3">
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4 items-stretch">
        {steps.map((s, i) => (
          <motion.button
            type="button"
            key={s.title}
            onClick={() => {
              setActiveIdx(i);
              playTapSound(soundOn);
            }}
            initial={{ opacity: 0, y: 18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: activeIdx === i ? 1.04 : 1 }}
            transition={{ delay: i * 0.22, duration: 0.4 }}
            className={`rounded-2xl border p-3 sm:p-4 text-center backdrop-blur-sm flex flex-col items-center justify-center gap-1.5 transition-shadow ${s.color} ${activeIdx === i ? "ring-2 ring-amber-300/70 shadow-lg" : ""}`}
          >
            <motion.div
              animate={{ scale: activeIdx === i ? [1, 1.12, 1] : 1 }}
              transition={{ duration: 1.4, repeat: activeIdx === i ? Infinity : 0 }}
              className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center"
            >
              <s.icon className="w-5 h-5" />
            </motion.div>
            <p className="text-xs font-bold leading-tight">{s.title}</p>
            <p className="text-[10px] opacity-85 leading-tight">{s.sub}</p>
          </motion.button>
        ))}
      </div>
      <div className="mx-auto max-w-md rounded-xl border border-emerald-300/30 bg-emerald-500/15 px-3 py-2 flex items-center justify-center gap-2 text-[11px] text-emerald-100">
        <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
        <span>Safety rule: Agents never hold customer cash or personal transfers.</span>
      </div>
    </div>
  );
}

function Mod2ProductLab({ soundOn }: { soundOn: boolean }) {
  const [selectedStd, setSelectedStd] = useState<"UK" | "China">("China");
  return (
    <div className="w-full max-w-md mx-auto rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-4 space-y-3 text-left text-white">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <PackageCheck className="w-4 h-4 text-amber-300" />
          <span className="text-xs font-bold">Sizing Check Lab</span>
        </div>
        <div className="flex gap-1">
          {(["UK", "China"] as const).map((std) => (
            <button
              key={std}
              type="button"
              onClick={() => {
                setSelectedStd(std);
                playTapSound(soundOn);
              }}
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold transition-all ${
                selectedStd === std ? "bg-amber-400 text-[#3A062C]" : "bg-white/15 text-white/80 hover:bg-white/25"
              }`}
            >
              {std} Size
            </button>
          ))}
        </div>
      </div>
      <motion.div
        key={selectedStd}
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        className="rounded-xl bg-black/25 p-3 space-y-2 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="font-bold">Floral Summer Dress · Label &quot;L&quot;</span>
          <Badge className="bg-emerald-400/20 text-emerald-200 border-emerald-300/30 text-[9px]">Essentials</Badge>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg bg-white/10 p-2">
            <p className="text-white/60 text-[9px] uppercase">Standard</p>
            <p className="font-bold flex items-center gap-1"><Ruler className="w-3 h-3 text-amber-300" /> {selectedStd}</p>
          </div>
          <div className="rounded-lg bg-white/10 p-2">
            <p className="text-white/60 text-[9px] uppercase">Fit Type</p>
            <p className={`font-bold ${selectedStd === "China" ? "text-amber-300" : "text-emerald-300"}`}>
              {selectedStd === "China" ? "Small Cut (size up!)" : "Normal Cut"}
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function Mod3MarginCalculatorLab({ soundOn }: { soundOn: boolean }) {
  const [cost, setCost] = useState(10000);
  const [price, setPrice] = useState(15000);
  const profit = Math.max(0, price - cost);
  const grossMargin = price > 0 ? (profit / price) * 100 : 0;
  const markup = cost > 0 ? (profit / cost) * 100 : 0;

  return (
    <div className="w-full max-w-lg mx-auto rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-4 space-y-3 text-left text-white">
      <div className="flex items-center justify-between text-xs font-bold">
        <span>Interactive Margin vs Markup Lab</span>
        <span className="text-amber-300">Profit: MWK {profit.toLocaleString()}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 text-[11px]">
        <label className="space-y-1">
          <span className="text-white/75">Cost: <strong>MWK {cost.toLocaleString()}</strong></span>
          <input
            type="range"
            min={5000}
            max={25000}
            step={1000}
            value={cost}
            onChange={(e) => {
              const next = Number(e.target.value);
              setCost(next);
              if (price <= next) setPrice(next + 1000);
              playTapSound(soundOn);
            }}
            className="w-full accent-amber-400"
          />
        </label>
        <label className="space-y-1">
          <span className="text-white/75">Selling Price: <strong>MWK {price.toLocaleString()}</strong></span>
          <input
            type="range"
            min={Math.max(6000, cost + 1000)}
            max={40000}
            step={1000}
            value={price}
            onChange={(e) => {
              setPrice(Number(e.target.value));
              playTapSound(soundOn);
            }}
            className="w-full accent-pink-400"
          />
        </label>
      </div>
      <div className="space-y-2 pt-1">
        <div className="space-y-1">
          <div className="flex justify-between text-[11px]">
            <span>Gross Margin (Profit ÷ Selling Price)</span>
            <strong className="text-emerald-300">{grossMargin.toFixed(1)}%</strong>
          </div>
          <div className="h-2.5 rounded-full bg-white/15 overflow-hidden">
            <motion.div
              animate={{ width: `${Math.min(100, grossMargin)}%` }}
              className="h-full bg-emerald-400 rounded-full"
            />
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[11px]">
            <span>Markup (Profit ÷ Cost)</span>
            <strong className="text-amber-300">{markup.toFixed(1)}%</strong>
          </div>
          <div className="h-2.5 rounded-full bg-white/15 overflow-hidden">
            <motion.div
              animate={{ width: `${Math.min(100, markup)}%` }}
              className="h-full bg-amber-400 rounded-full"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function Mod4ChatSimVisual() {
  const messages = [
    { side: "buyer", text: "Hi, is the Black Ballerina Flat available?" },
    { side: "agent", text: "Hi! May I grab your name? Yes, MWK 25,000 (sizes 37–42 in stock) ✨" },
    { side: "buyer", text: "I'm Mary! Blantyre, Kanjedza, +265991234567, size 40." },
    { side: "agent", text: "Order summary locked, Mary! Tap your secure FSC payment link 🔐" },
  ];
  return (
    <div className="w-full max-w-md mx-auto rounded-2xl border border-white/20 bg-black/25 backdrop-blur-md p-3.5 space-y-2 text-left">
      <div className="flex items-center gap-1.5 text-[10px] text-emerald-300 font-bold pb-1 border-b border-white/10">
        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Closing Flow Simulation
      </div>
      {messages.map((m, idx) => (
        <motion.div
          key={idx}
          initial={{ opacity: 0, y: 10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: idx * 0.7, duration: 0.35 }}
          className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-[11px] leading-snug ${
            m.side === "buyer"
              ? "bg-white/15 text-white mr-auto rounded-bl-sm"
              : "bg-emerald-500/85 text-white ml-auto rounded-br-sm"
          }`}
        >
          {m.text}
        </motion.div>
      ))}
    </div>
  );
}

function Mod5ObjectionLab({ soundOn }: { soundOn: boolean }) {
  const [choice, setChoice] = useState<number | null>(null);
  const options = [
    { label: "Drop 20% immediately", trust: 45, margin: 15, feedback: "Too deep! Unauthorised 20% discounts wipe out margins." },
    { label: "Lead with quality + small 5% offer today", trust: 96, margin: 92, feedback: "Spot on! Protects brand value and closes confidently." },
    { label: "Tell buyer to shop elsewhere", trust: 10, margin: 100, feedback: "Loses the customer and hurts repeat referrals." },
  ];
  const picked = choice !== null ? options[choice] : null;
  return (
    <div className="w-full max-w-lg mx-auto rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-4 space-y-3 text-left text-white">
      <div className="rounded-xl bg-black/25 px-3 py-2 text-xs">
        <span className="text-amber-300 font-bold">Customer:</span> &quot;These boots feel expensive…&quot;
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {options.map((opt, idx) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => {
              setChoice(idx);
              if (idx === 1) playCompletionChord(soundOn);
              else playTapSound(soundOn);
            }}
            className={`rounded-xl border px-2.5 py-2 text-[11px] font-semibold text-left transition-all ${
              choice === idx ? "bg-amber-400 text-[#3A062C] border-amber-300" : "bg-white/10 text-white border-white/20 hover:bg-white/20"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {picked && (
        <motion.div
          key={choice}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-xl bg-black/30 p-2.5 space-y-1.5 text-[11px]"
        >
          <p className={picked.trust >= 80 ? "text-emerald-300 font-bold" : "text-amber-200 font-bold"}>{picked.feedback}</p>
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div>Customer Trust: <strong>{picked.trust}%</strong></div>
            <div>Margin Protection: <strong>{picked.margin}%</strong></div>
          </div>
        </motion.div>
      )}
    </div>
  );
}

function Mod6DeliveryMapVisual() {
  const cities = [
    { name: "Mzuzu", x: 52, y: 18 },
    { name: "Lilongwe", x: 46, y: 48 },
    { name: "Zomba", x: 64, y: 68 },
    { name: "Blantyre", x: 58, y: 84 },
  ];
  return (
    <div className="w-full max-w-lg mx-auto rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-4 flex flex-col sm:flex-row items-center gap-4 text-white">
      <svg viewBox="0 0 120 100" className="w-36 h-28 shrink-0 rounded-xl bg-black/25 border border-white/15 p-1">
        <motion.path
          d="M 52 18 L 46 48 L 64 68 L 58 84"
          fill="none"
          stroke="#F3DA8A"
          strokeWidth="2.5"
          strokeDasharray="4 3"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 2, repeat: Infinity, repeatDelay: 1 }}
        />
        {cities.map((c, i) => (
          <g key={c.name}>
            <motion.circle
              cx={c.x}
              cy={c.y}
              r="5"
              fill="#10B981"
              initial={{ scale: 0 }}
              animate={{ scale: [0.9, 1.25, 1] }}
              transition={{ delay: i * 0.35, duration: 0.8, repeat: Infinity, repeatDelay: 2 }}
            />
            <text x={c.x + 8} y={c.y + 3} fill="#FFF8E7" fontSize="8" fontWeight="700">
              {c.name}
            </text>
          </g>
        ))}
      </svg>
      <div className="space-y-2 text-left text-xs">
        <p className="font-bold flex items-center gap-1.5 text-amber-300">
          <Truck className="w-4 h-4" /> Impala Courier — 4 Cities Only
        </p>
        <div className="flex flex-wrap gap-1.5">
          {cities.map((c) => (
            <span key={c.name} className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 border border-emerald-300/30 px-2 py-0.5 text-[10px] font-bold">
              <MapPin className="w-2.5 h-2.5" /> {c.name}
            </span>
          ))}
        </div>
        <p className="text-[11px] text-white/80 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
          Delivery fee is paid directly to the courier on delivery. Confirm landmark &amp; phone first!
        </p>
      </div>
    </div>
  );
}

function Mod7TierLadderLab({ soundOn }: { soundOn: boolean }) {
  const [monthlySales, setMonthlySales] = useState(550000);
  const tier =
    monthlySales >= 1_000_000 ? { name: "Tier 4", rate: 15 }
    : monthlySales >= 500_000 ? { name: "Tier 3", rate: 12 }
    : monthlySales >= 200_000 ? { name: "Tier 2", rate: 10 }
    : { name: "Tier 1", rate: 8 };
  const bars = [
    { name: "T1", rate: 8, active: tier.rate >= 8 },
    { name: "T2", rate: 10, active: tier.rate >= 10 },
    { name: "T3", rate: 12, active: tier.rate >= 12 },
    { name: "T4", rate: 15, active: tier.rate >= 15 },
  ];
  return (
    <div className="w-full max-w-lg mx-auto rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-4 space-y-3 text-left text-white">
      <div className="flex items-center justify-between text-xs font-bold">
        <span className="flex items-center gap-1.5"><TrendingUp className="w-4 h-4 text-amber-300" /> Monthly Tier Simulator</span>
        <span className="text-emerald-300">{tier.name} · {tier.rate}% Retrospective</span>
      </div>
      <div className="grid grid-cols-4 gap-2 items-end h-20 pt-2">
        {bars.map((b, idx) => (
          <motion.div
            key={b.name}
            animate={{ height: `${38 + idx * 18}%`, opacity: b.active ? 1 : 0.35 }}
            className={`rounded-t-xl flex flex-col items-center justify-center text-[10px] font-black border border-white/20 ${
              b.active ? "bg-gradient-to-t from-amber-500 to-yellow-300 text-[#3A062C]" : "bg-white/15 text-white"
            }`}
          >
            <span>{b.name}</span>
            <span>{b.rate}%</span>
          </motion.div>
        ))}
      </div>
      <label className="block space-y-1 text-[11px]">
        <span className="text-white/80">Simulated Monthly Sales: <strong>MWK {monthlySales.toLocaleString()}</strong></span>
        <input
          type="range"
          min={50000}
          max={1500000}
          step={50000}
          value={monthlySales}
          onChange={(e) => {
            setMonthlySales(Number(e.target.value));
            playTapSound(soundOn);
          }}
          className="w-full accent-amber-400"
        />
      </label>
      <p className="text-[10px] text-white/80 flex items-center gap-1.5">
        <Calendar className="w-3.5 h-3.5 text-amber-300" />
        7-day post-delivery clearance → automatic payout scheduled on the <strong>8th of each month</strong>.
      </p>
    </div>
  );
}

function renderInteractiveModuleVisual(modId: string, soundOn: boolean) {
  switch (modId) {
    case "mod1": return <Mod1EcosystemVisual soundOn={soundOn} />;
    case "mod2": return <Mod2ProductLab soundOn={soundOn} />;
    case "mod3": return <Mod3MarginCalculatorLab soundOn={soundOn} />;
    case "mod4": return <Mod4ChatSimVisual />;
    case "mod5": return <Mod5ObjectionLab soundOn={soundOn} />;
    case "mod6": return <Mod6DeliveryMapVisual />;
    case "mod7": return <Mod7TierLadderLab soundOn={soundOn} />;
    default: return <Mod1EcosystemVisual soundOn={soundOn} />;
  }
}

// ─── Animated Speaking Waveform Indicator ────────────────────────────────────

function SpeakingBars({ active }: { active: boolean }) {
  return (
    <span className="inline-flex items-end gap-[2px] h-3.5 px-1" aria-hidden="true">
      {[0.45, 0.9, 0.65, 1].map((h, i) => (
        <motion.span
          key={i}
          animate={
            active
              ? { height: [`${h * 40}%`, "100%", `${h * 35}%`] }
              : { height: "25%" }
          }
          transition={{
            duration: 0.55 + i * 0.1,
            repeat: active ? Infinity : 0,
            ease: "easeInOut",
          }}
          className={`w-[2.5px] rounded-full ${active ? "bg-amber-300" : "bg-white/40"}`}
        />
      ))}
    </span>
  );
}

// ─── Main Player Component ───────────────────────────────────────────────────

export function AcademyLessonPlayer({
  module,
  alreadyWatched,
  onWatchComplete,
}: {
  module: AcademyPlayerModule;
  alreadyWatched: boolean;
  onWatchComplete: () => void;
}) {
  const scenes = useMemo(() => buildScenes(module), [module]);
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 1.25 | 1.5>(1);
  // Tutor sound & live captions ON by default for a true coached experience
  const [soundOn, setSoundOn] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeWordIdx, setActiveWordIdx] = useState(-1);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [maxSceneReached, setMaxSceneReached] = useState(alreadyWatched ? scenes.length - 1 : 0);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [audioLoading, setAudioLoading] = useState(false);
  const [voiceMode, setVoiceMode] = useState<"studio" | "cached" | "fallback" | "silent">("studio");
  const [currentAudioUrl, setCurrentAudioUrl] = useState<string>("");

  const notifiedRef = useRef(alreadyWatched);
  const videoRef = useRef<HTMLVideoElement>(null);
  const studioAudioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const wordTimerRef = useRef<number | null>(null);
  const boundarySeenRef = useRef(false);
  const speechIdRef = useRef(0);

  const scene = scenes[sceneIdx];
  const scriptWords = useMemo(() => scene.tutorScript.split(/\s+/).filter(Boolean), [scene.tutorScript]);
  const wordRanges = useMemo(() => computeWordRanges(scriptWords), [scriptWords]);

  const stopAllSpeech = useCallback(() => {
    speechIdRef.current += 1;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (advanceTimerRef.current) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (wordTimerRef.current) {
      window.clearInterval(wordTimerRef.current);
      wordTimerRef.current = null;
    }
    if (studioAudioRef.current) {
      try {
        studioAudioRef.current.pause();
      } catch {
        // Ignore
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    setIsSpeaking(false);
    setAudioLoading(false);
  }, []);

  // Load browser voices lazily for offline fallback only
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const syncVoices = () => setAvailableVoices(window.speechSynthesis.getVoices());
    syncVoices();
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  // Preload current + next scene's studio neural audio for instant zero-gap playback
  useEffect(() => {
    if (module.videoUrl) return;
    const cur = scenes[sceneIdx];
    if (cur) {
      void fetchStudioTutorAudio(module.id, sceneIdx, cur.tutorScript);
    }
    const nxt = scenes[sceneIdx + 1];
    if (nxt) {
      void fetchStudioTutorAudio(module.id, sceneIdx + 1, nxt.tutorScript);
    }
  }, [module.id, module.videoUrl, sceneIdx, scenes]);

  // Keep real audio element playbackRate & mute in sync instantaneously
  useEffect(() => {
    if (studioAudioRef.current) {
      studioAudioRef.current.playbackRate = speed;
      studioAudioRef.current.muted = !soundOn;
    }
  }, [speed, soundOn]);

  // Reset when module changes
  useEffect(() => {
    stopAllSpeech();
    setSceneIdx(0);
    setPlaying(false);
    setSceneProgress(0);
    setActiveWordIdx(-1);
    setCurrentAudioUrl("");
    setVoiceMode("studio");
    setMaxSceneReached(alreadyWatched ? scenes.length - 1 : 0);
    notifiedRef.current = alreadyWatched;
  }, [module.id, alreadyWatched, scenes.length, stopAllSpeech]);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopAllSpeech();
  }, [stopAllSpeech]);

  // Notify watch completion when final scene is reached
  useEffect(() => {
    if (module.videoUrl) return;
    if (maxSceneReached >= scenes.length - 1 && !notifiedRef.current) {
      notifiedRef.current = true;
      playCompletionChord(soundOn);
      onWatchComplete();
    }
  }, [maxSceneReached, scenes.length, module.videoUrl, onWatchComplete, soundOn]);

  const advanceOrFinish = useCallback(
    (fromIdx: number) => {
      if (fromIdx < scenes.length - 1) {
        const next = fromIdx + 1;
        setSceneIdx(next);
        setSceneProgress(0);
        setActiveWordIdx(-1);
        setMaxSceneReached((m) => Math.max(m, next));
        playTransitionChime(soundOn);
      } else {
        setPlaying(false);
        setSceneProgress(100);
        setActiveWordIdx(scenes[fromIdx].tutorScript.split(/\s+/).length - 1);
        setMaxSceneReached(scenes.length - 1);
        if (!notifiedRef.current) {
          notifiedRef.current = true;
          playCompletionChord(soundOn);
          onWatchComplete();
        }
      }
    },
    [scenes, soundOn, onWatchComplete]
  );

  // Silent timed word-by-word reader (used when muted or if both cloud & browser audio fail)
  const startSilentReader = useCallback(
    (runId: number, activeSceneIdx: number, words: string[], ranges: Array<{ start: number; end: number }>) => {
      if (speechIdRef.current !== runId) return;
      setVoiceMode("silent");
      setIsSpeaking(false);
      setAudioLoading(false);
      const totalMs = Math.max(4200, (words.length * 360) / speed);
      const startedAt = Date.now();
      if (wordTimerRef.current) window.clearInterval(wordTimerRef.current);

      wordTimerRef.current = window.setInterval(() => {
        if (speechIdRef.current !== runId) return;
        const elapsed = Date.now() - startedAt;
        const ratio = Math.min(1, elapsed / totalMs);
        setSceneProgress(ratio * 100);
        setActiveWordIdx(wordIndexForRatio(ranges, ratio));
        if (ratio >= 1) {
          if (wordTimerRef.current) window.clearInterval(wordTimerRef.current);
          advanceOrFinish(activeSceneIdx);
        }
      }, 80);
    },
    [speed, advanceOrFinish]
  );

  // Offline browser SpeechSynthesis fallback (ONLY if cloud studio TTS fails)
  const startBrowserFallbackSpeech = useCallback(
    (runId: number, activeSceneIdx: number, text: string, words: string[], ranges: Array<{ start: number; end: number }>) => {
      if (speechIdRef.current !== runId) return;
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        startSilentReader(runId, activeSceneIdx, words, ranges);
        return;
      }
      setVoiceMode("fallback");
      setAudioLoading(false);

      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }

      const utter = new SpeechSynthesisUtterance(text);
      const bestVoice = pickBestTutorVoice(availableVoices);
      if (bestVoice) utter.voice = bestVoice;
      utter.lang = bestVoice?.lang || "en-GB";
      utter.rate = Math.min(1.6, Math.max(0.85, speed * 0.96));
      utter.pitch = 1.03;

      boundarySeenRef.current = false;
      const estimatedMs = Math.max(4500, (words.length * 390) / speed);
      const startedAt = Date.now();

      utter.onstart = () => {
        if (speechIdRef.current !== runId) return;
        setIsSpeaking(true);
        setActiveWordIdx(0);
      };

      utter.onboundary = (ev) => {
        if (speechIdRef.current !== runId) return;
        if (ev.name === "word" || typeof ev.charIndex === "number") {
          boundarySeenRef.current = true;
          const prefix = text.slice(0, ev.charIndex + 1);
          const idx = Math.max(0, prefix.trim().split(/\s+/).length - 1);
          setActiveWordIdx(Math.min(words.length - 1, idx));
          setSceneProgress(Math.min(98, ((idx + 1) / Math.max(1, words.length)) * 100));
        }
      };

      wordTimerRef.current = window.setInterval(() => {
        if (speechIdRef.current !== runId || boundarySeenRef.current) return;
        const elapsed = Date.now() - startedAt;
        const ratio = Math.min(0.97, elapsed / estimatedMs);
        setActiveWordIdx(wordIndexForRatio(ranges, ratio));
        setSceneProgress(Math.round(ratio * 100));
      }, 120);

      utter.onend = () => {
        if (speechIdRef.current !== runId) return;
        if (wordTimerRef.current) window.clearInterval(wordTimerRef.current);
        setIsSpeaking(false);
        setActiveWordIdx(words.length - 1);
        setSceneProgress(100);
        advanceTimerRef.current = window.setTimeout(() => {
          if (speechIdRef.current === runId) advanceOrFinish(activeSceneIdx);
        }, 700);
      };

      utter.onerror = (ev) => {
        if (speechIdRef.current !== runId) return;
        if (ev.error === "canceled" || ev.error === "interrupted") return;
        setIsSpeaking(false);
        if (wordTimerRef.current) window.clearInterval(wordTimerRef.current);
        startSilentReader(runId, activeSceneIdx, words, ranges);
      };

      window.speechSynthesis.speak(utter);
    },
    [availableVoices, speed, advanceOrFinish, startSilentReader]
  );

  // Studio Neural Audio (ElevenLabs / UGC TTS) + Frame-Synced Karaoke Caption Engine
  useEffect(() => {
    if (!playing || module.videoUrl) {
      stopAllSpeech();
      return;
    }

    const currentRunId = ++speechIdRef.current;
    const activeScene = scenes[sceneIdx];
    const words = activeScene.tutorScript.split(/\s+/).filter(Boolean);
    const ranges = computeWordRanges(words);

    if (!soundOn) {
      startSilentReader(currentRunId, sceneIdx, words, ranges);
      return () => stopAllSpeech();
    }

    const cacheKey = buildTutorCacheKey(module.id, sceneIdx, activeScene.tutorScript);
    const cachedEntry = sessionAudioCache.get(cacheKey);
    if (!cachedEntry) setAudioLoading(true);

    const startStudioPlayback = (entry: StudioAudioEntry) => {
      if (speechIdRef.current !== currentRunId) return;
      const el = studioAudioRef.current;
      if (!el) {
        startBrowserFallbackSpeech(currentRunId, sceneIdx, activeScene.tutorScript, words, ranges);
        return;
      }

      setVoiceMode(entry.cached ? "cached" : "studio");
      setAudioLoading(false);

      const syncFrame = () => {
        if (speechIdRef.current !== currentRunId || !studioAudioRef.current) return;
        const a = studioAudioRef.current;
        if (a.duration > 0 && Number.isFinite(a.duration)) {
          const ratio = Math.min(1, a.currentTime / a.duration);
          setSceneProgress(ratio * 100);
          setActiveWordIdx(wordIndexForRatio(ranges, ratio));
        }
        if (!a.paused && !a.ended) {
          rafRef.current = window.requestAnimationFrame(syncFrame);
        }
      };

      el.onplay = () => {
        if (speechIdRef.current !== currentRunId) return;
        setIsSpeaking(true);
        setAudioLoading(false);
        if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
        rafRef.current = window.requestAnimationFrame(syncFrame);
      };

      el.onended = () => {
        if (speechIdRef.current !== currentRunId) return;
        if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
        setIsSpeaking(false);
        setActiveWordIdx(words.length - 1);
        setSceneProgress(100);
        // Natural tutor breath before moving smoothly to next scene
        advanceTimerRef.current = window.setTimeout(() => {
          if (speechIdRef.current === currentRunId) advanceOrFinish(sceneIdx);
        }, 650);
      };

      el.onerror = () => {
        if (speechIdRef.current !== currentRunId) return;
        if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
        setIsSpeaking(false);
        console.warn("[AcademyTutor] Audio element playback failed, falling back.");
        startBrowserFallbackSpeech(currentRunId, sceneIdx, activeScene.tutorScript, words, ranges);
      };

      if (el.src !== entry.audioUrl) {
        el.src = entry.audioUrl;
        el.currentTime = 0;
      } else if (el.ended || el.currentTime >= (el.duration || 0) - 0.1) {
        el.currentTime = 0;
      }
      el.playbackRate = speed;
      el.muted = !soundOn;
      setCurrentAudioUrl(entry.audioUrl);

      el.play().catch((playErr) => {
        if (speechIdRef.current !== currentRunId) return;
        console.warn("[AcademyTutor] Autoplay prevented or audio failed:", playErr);
        startBrowserFallbackSpeech(currentRunId, sceneIdx, activeScene.tutorScript, words, ranges);
      });
    };

    if (cachedEntry) {
      startStudioPlayback(cachedEntry);
    } else {
      fetchStudioTutorAudio(module.id, sceneIdx, activeScene.tutorScript).then((entry) => {
        if (speechIdRef.current !== currentRunId) return;
        if (entry) startStudioPlayback(entry);
        else startBrowserFallbackSpeech(currentRunId, sceneIdx, activeScene.tutorScript, words, ranges);
      });
    }

    return () => {
      stopAllSpeech();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sceneIdx, soundOn, module.id, module.videoUrl]);

  const goToScene = (idx: number) => {
    const clamped = Math.max(0, Math.min(scenes.length - 1, idx));
    stopAllSpeech();
    if (studioAudioRef.current) {
      studioAudioRef.current.currentTime = 0;
    }
    setSceneIdx(clamped);
    setSceneProgress(0);
    setActiveWordIdx(-1);
    setMaxSceneReached((m) => Math.max(m, clamped));
    playTransitionChime(soundOn);
  };

  const handleTogglePlay = () => {
    // Prime Web Audio context & kick off studio audio fetch immediately on user gesture
    getAudioContext();
    if (!playing && sceneIdx === scenes.length - 1 && sceneProgress >= 99) {
      goToScene(0);
      setPlaying(true);
      return;
    }
    setPlaying((p) => {
      if (p) stopAllSpeech();
      else playTapSound(soundOn);
      return !p;
    });
  };

  const handleSeekScene = (targetIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
    if (targetIdx !== sceneIdx) {
      goToScene(targetIdx);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const el = studioAudioRef.current;
    if (el && currentAudioUrl && el.duration > 0 && Number.isFinite(el.duration)) {
      el.currentTime = ratio * el.duration;
      setSceneProgress(ratio * 100);
      setActiveWordIdx(wordIndexForRatio(wordRanges, ratio));
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    if (!next) stopAllSpeech();
    setSoundOn(next);
  };

  // Native MP4 video support when module.videoUrl is attached
  if (module.videoUrl) {
    return (
      <div className="space-y-3">
        <div className="rounded-2xl overflow-hidden bg-black border border-border shadow-lg">
          <video
            ref={videoRef}
            src={module.videoUrl}
            controls
            playsInline
            onEnded={() => {
              if (!notifiedRef.current) {
                notifiedRef.current = true;
                playCompletionChord(soundOn);
                onWatchComplete();
              }
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0 && v.currentTime / v.duration >= 0.9 && !notifiedRef.current) {
                notifiedRef.current = true;
                playCompletionChord(soundOn);
                onWatchComplete();
              }
            }}
            className="w-full max-h-[360px] object-contain"
          />
        </div>
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3">
          {renderInteractiveModuleVisual(module.id, soundOn)}
        </div>
      </div>
    );
  }

  const overallPct = Math.round(((sceneIdx + sceneProgress / 100) / scenes.length) * 100);
  const completedViewing = maxSceneReached >= scenes.length - 1 || alreadyWatched;

  const tutorStatusLabel = audioLoading
    ? "Preparing studio voice…"
    : !playing
      ? "Tap Play to hear Grace teach"
      : !soundOn || voiceMode === "silent"
        ? "Reading silently…"
        : voiceMode === "fallback"
          ? "Speaking (offline voice)…"
          : voiceMode === "cached"
            ? "Speaking · Studio HD"
            : "Speaking · Studio Voice";

  return (
    <div className="rounded-3xl overflow-hidden border border-primary/30 shadow-2xl bg-[#24041C]">
      {/* Persistent Studio Neural Audio Element (ElevenLabs / UGC TTS pipeline) */}
      <audio ref={studioAudioRef} preload="auto" playsInline className="hidden" />

      {/* Animated Stage Screen */}
      <div
        className="relative min-h-[290px] sm:min-h-[325px] p-5 sm:p-7 flex flex-col justify-between text-center text-white overflow-hidden"
        style={{
          background: "radial-gradient(circle at 20% 15%, #A21D7F 0%, #5C0C47 45%, #24041C 100%)",
        }}
      >
        {/* Ambient motion glow */}
        <motion.div
          animate={{ x: [0, 35, 0], y: [0, -20, 0] }}
          transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-amber-400/20 blur-3xl"
        />

        {/* Top HUD */}
        <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Badge className="bg-white/15 hover:bg-white/15 text-amber-200 border-amber-300/30 text-[10px] font-bold">
              <Sparkles className="w-3 h-3 mr-1" /> {scene.label}
            </Badge>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/30 border border-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white/90">
              <GraduationCap className="w-3 h-3 text-amber-300" />
              Grace · {voiceMode === "fallback" ? "Offline" : "Studio Voice"}
              <SpeakingBars active={isSpeaking} />
            </span>
          </div>
          {completedViewing ? (
            <Badge className="bg-emerald-500/30 text-emerald-100 border-emerald-300/40 text-[10px] font-bold">
              <CheckCircle2 className="w-3 h-3 mr-1" /> Lesson Watched
            </Badge>
          ) : (
            <Badge className="bg-black/30 text-white/80 border-white/15 text-[10px]">
              {sceneIdx + 1} / {scenes.length}
            </Badge>
          )}
        </div>

        {/* Animated Visual Stage */}
        <div className="relative z-10 my-4 flex-1 flex flex-col items-center justify-center">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${module.id}-${sceneIdx}`}
              initial={{ opacity: 0, y: 14, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.985 }}
              transition={{ duration: 0.35 }}
              className="w-full space-y-4"
            >
              <div className="space-y-1 max-w-xl mx-auto">
                <h4 className="font-heading text-xl sm:text-2xl font-black text-white leading-tight">
                  {scene.headline}
                </h4>
                <p className="text-xs sm:text-sm font-body text-white/80 leading-relaxed">
                  {scene.caption}
                </p>
              </div>

              {(scene.kind === "interactive" || scene.kind === "flow" || scene.kind === "example") && (
                <div className="pt-1">
                  {renderInteractiveModuleVisual(module.id, soundOn)}
                </div>
              )}

              {scene.kind === "summary" && (
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="inline-flex items-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/20 px-5 py-3 text-emerald-100 text-xs sm:text-sm font-bold"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-300" />
                  Lesson complete! Answer the Quick Knowledge Check below to earn your XP.
                </motion.div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Scene Step Indicators */}
        <div className="relative z-10 flex items-center justify-center gap-1.5">
          {scenes.map((s, i) => (
            <button
              key={s.label}
              type="button"
              onClick={() => goToScene(i)}
              title={s.label}
              className={`h-1.5 rounded-full transition-all ${
                i === sceneIdx ? "w-8 bg-amber-300" : i <= maxSceneReached ? "w-4 bg-emerald-400" : "w-3 bg-white/30"
              }`}
            />
          ))}
        </div>
      </div>

      {/* Synchronized Tutor Closed Captions Band (Karaoke Word Highlighting) */}
      {captionsOn && (
        <div className="bg-[#150210] border-t border-amber-400/25 px-4 sm:px-6 py-3 flex items-start gap-3 text-left">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#A21D7F] to-amber-400 flex items-center justify-center text-white text-xs font-black shrink-0 mt-0.5 shadow-md">
            G
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                Grace · FSC Tutor
              </span>
              <span className="text-[10px] text-white/45">
                {tutorStatusLabel}
              </span>
            </div>
            <p className="text-xs sm:text-[13px] font-body leading-relaxed text-white/90">
              {scriptWords.map((word, idx) => {
                const isCurrent = idx === activeWordIdx;
                const isSpoken = activeWordIdx >= 0 && idx < activeWordIdx;
                return (
                  <span
                    key={`${sceneIdx}-${idx}`}
                    className={`transition-colors duration-100 rounded px-[1px] ${
                      isCurrent
                        ? "bg-amber-300/30 text-amber-200 font-bold"
                        : isSpoken
                          ? "text-white"
                          : "text-white/65"
                    }`}
                  >
                    {word}{" "}
                  </span>
                );
              })}
            </p>
          </div>
        </div>
      )}

      {/* Video-Style Control Bar */}
      <div className="bg-[#1C0315] px-4 py-3 space-y-2 border-t border-white/10 text-white">
        <div className="flex items-center gap-1" aria-label={`Lesson progress ${overallPct}%`}>
          {scenes.map((s, idx) => {
            const fillPct =
              idx < sceneIdx ? 100 : idx === sceneIdx ? Math.min(100, sceneProgress) : 0;
            return (
              <div
                key={s.label}
                onClick={(e) => handleSeekScene(idx, e)}
                title={idx === sceneIdx && currentAudioUrl ? `Scrub ${s.label}` : `Jump to ${s.label}`}
                className="h-1.5 flex-1 rounded-full bg-white/15 overflow-hidden cursor-pointer hover:h-2 transition-all"
              >
                <div
                  className={`h-full transition-all duration-100 ${
                    idx < sceneIdx
                      ? "bg-emerald-400"
                      : "bg-gradient-to-r from-[#A21D7F] via-amber-400 to-emerald-400"
                  }`}
                  style={{ width: `${fillPct}%` }}
                />
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => goToScene(sceneIdx - 1)}
              disabled={sceneIdx === 0}
              className="h-8 w-8 text-white hover:bg-white/15"
              title="Previous scene"
            >
              <SkipBack className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleTogglePlay}
              className="h-8 px-3.5 rounded-full bg-amber-400 hover:bg-amber-300 text-[#2D0422] font-bold gap-1.5 text-xs shadow-md"
            >
              {audioLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : playing ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              {audioLoading
                ? "Loading voice…"
                : playing
                  ? "Pause Tutor"
                  : sceneIdx === 0 && sceneProgress === 0
                    ? "Play with Tutor"
                    : "Resume Tutor"}
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => goToScene(sceneIdx + 1)}
              disabled={sceneIdx === scenes.length - 1}
              className="h-8 w-8 text-white hover:bg-white/15"
              title="Next scene"
            >
              <SkipForward className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => {
                setPlaying(false);
                goToScene(0);
              }}
              className="h-8 w-8 text-white/80 hover:bg-white/15"
              title="Restart lesson"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSpeed((s) => (s === 1 ? 1.25 : s === 1.25 ? 1.5 : 1))}
              className="h-7 px-2 text-[11px] font-mono text-white/90 hover:bg-white/15"
              title="Tutor playback speed"
            >
              {speed}×
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setCaptionsOn((c) => !c)}
              className={`h-7 px-2 text-[11px] gap-1 hover:bg-white/15 ${captionsOn ? "text-amber-300" : "text-white/60"}`}
              title="Toggle live captions"
            >
              <Subtitles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">CC</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={toggleSound}
              className={`h-7 px-2 text-[11px] gap-1 hover:bg-white/15 ${soundOn ? "text-emerald-300" : "text-white/60"}`}
              title="Toggle tutor voice & chimes"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundOn ? "Sound On" : "Muted"}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
