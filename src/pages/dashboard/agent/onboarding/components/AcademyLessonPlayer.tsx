import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Volume2,
  VolumeX,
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
  narration: string;
  durationMs: number;
  kind: "intro" | "flow" | "interactive" | "example" | "summary";
}

function buildScenes(mod: AcademyPlayerModule): LessonScene[] {
  const shortPoints = mod.keyPoints;
  return [
    {
      label: "Scene 1 · Overview",
      headline: mod.title,
      caption: mod.summary,
      narration: `${mod.title}. ${mod.summary}`,
      durationMs: 5200,
      kind: "intro",
    },
    {
      label: "Scene 2 · How It Works",
      headline: "Core Rule to Remember",
      caption: shortPoints[0] || mod.summary,
      narration: shortPoints[0] || mod.summary,
      durationMs: 6000,
      kind: "flow",
    },
    {
      label: "Scene 3 · Interactive Lab",
      headline: "Try It Yourself",
      caption: shortPoints[1] || mod.example || mod.summary,
      narration: shortPoints[1] || mod.summary,
      durationMs: 7500,
      kind: "interactive",
    },
    {
      label: "Scene 4 · In Practice",
      headline: "Real FSC Scenario",
      caption: mod.example || shortPoints[2] || mod.summary,
      narration: mod.example || shortPoints[2] || mod.summary,
      durationMs: 6000,
      kind: "example",
    },
    {
      label: "Scene 5 · Takeaway",
      headline: "Ready for Quick Check",
      caption: shortPoints[3] || shortPoints[2] || "Apply this rule on every FSC order.",
      narration: `Great job! ${shortPoints[3] || shortPoints[2] || "You are ready for the quick knowledge check."}`,
      durationMs: 4800,
      kind: "summary",
    },
  ];
}

// ─── Module-Specific Animated Visuals & Interactive Labs ─────────────────────

function Mod1EcosystemVisual() {
  const steps = [
    { icon: Share2, title: "1. Share Link", sub: "Use your personal code", color: "bg-pink-500/20 text-pink-200 border-pink-300/30" },
    { icon: CreditCard, title: "2. Official Pay", sub: "Customer pays FSC directly", color: "bg-amber-400/20 text-amber-200 border-amber-300/30" },
    { icon: Coins, title: "3. Earn 8–15%", sub: "Zero upfront stock cost", color: "bg-emerald-400/20 text-emerald-200 border-emerald-300/30" },
  ];
  return (
    <div className="w-full space-y-4">
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4 items-stretch">
        {steps.map((s, i) => (
          <motion.div
            key={s.title}
            initial={{ opacity: 0, y: 18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: i * 0.28, duration: 0.45 }}
            className={`rounded-2xl border p-3 sm:p-4 text-center backdrop-blur-sm flex flex-col items-center justify-center gap-1.5 ${s.color}`}
          >
            <motion.div
              animate={{ scale: [1, 1.12, 1] }}
              transition={{ delay: i * 0.28 + 0.4, duration: 1.8, repeat: Infinity, repeatDelay: 1.5 }}
              className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center"
            >
              <s.icon className="w-5 h-5" />
            </motion.div>
            <p className="text-xs font-bold leading-tight">{s.title}</p>
            <p className="text-[10px] opacity-80 leading-tight">{s.sub}</p>
          </motion.div>
        ))}
      </div>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.9 }}
        className="mx-auto max-w-md rounded-xl border border-emerald-300/30 bg-emerald-500/15 px-3 py-2 flex items-center justify-center gap-2 text-[11px] text-emerald-100"
      >
        <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
        <span>Safety rule: Agents never hold customer cash or personal transfers.</span>
      </motion.div>
    </div>
  );
}

function Mod2ProductLab() {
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
              onClick={() => setSelectedStd(std)}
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
          <span className="font-bold">Floral Summer Dress · Label "L"</span>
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

function Mod3MarginCalculatorLab() {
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
            onChange={(e) => setPrice(Number(e.target.value))}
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
          transition={{ delay: idx * 0.65, duration: 0.35 }}
          className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-[11px] leading-snug ${
            m.side === "buyer"
              ? "bg-white/15 text-white mr-auto rounded-bl-sm"
              : "bg-emerald-500/80 text-white ml-auto rounded-br-sm"
          }`}
        >
          {m.text}
        </motion.div>
      ))}
    </div>
  );
}

function Mod5ObjectionLab() {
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
            onClick={() => setChoice(idx)}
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

function Mod7TierLadderLab() {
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
          onChange={(e) => setMonthlySales(Number(e.target.value))}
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

function renderInteractiveModuleVisual(modId: string) {
  switch (modId) {
    case "mod1": return <Mod1EcosystemVisual />;
    case "mod2": return <Mod2ProductLab />;
    case "mod3": return <Mod3MarginCalculatorLab />;
    case "mod4": return <Mod4ChatSimVisual />;
    case "mod5": return <Mod5ObjectionLab />;
    case "mod6": return <Mod6DeliveryMapVisual />;
    case "mod7": return <Mod7TierLadderLab />;
    default: return <Mod1EcosystemVisual />;
  }
}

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
  const [voiceOn, setVoiceOn] = useState(false);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [maxSceneReached, setMaxSceneReached] = useState(alreadyWatched ? scenes.length - 1 : 0);
  const notifiedRef = useRef(alreadyWatched);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Reset when module changes
  useEffect(() => {
    setSceneIdx(0);
    setPlaying(false);
    setSceneProgress(0);
    setMaxSceneReached(alreadyWatched ? scenes.length - 1 : 0);
    notifiedRef.current = alreadyWatched;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [module.id, alreadyWatched, scenes.length]);

  // Stop speech when unmounting
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Speak current scene narration when Voice is enabled & playing
  useEffect(() => {
    if (!voiceOn || !playing || module.videoUrl) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(scenes[sceneIdx].narration);
    utter.rate = speed;
    window.speechSynthesis.speak(utter);
  }, [voiceOn, playing, sceneIdx, speed, scenes, module.videoUrl]);

  // Smooth playback timer for animated scenes
  useEffect(() => {
    if (!playing || module.videoUrl) return;
    const duration = scenes[sceneIdx].durationMs / speed;
    const startedAt = Date.now() - (sceneProgress / 100) * duration;

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.min(100, (elapsed / duration) * 100);
      setSceneProgress(pct);
      if (pct >= 100) {
        if (sceneIdx < scenes.length - 1) {
          const next = sceneIdx + 1;
          setSceneIdx(next);
          setSceneProgress(0);
          setMaxSceneReached((m) => Math.max(m, next));
        } else {
          setPlaying(false);
          setMaxSceneReached(scenes.length - 1);
          if (!notifiedRef.current) {
            notifiedRef.current = true;
            onWatchComplete();
          }
        }
      }
    }, 80);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sceneIdx, speed, scenes, module.videoUrl]);

  // Mark watched whenever user navigates to the final scene manually
  useEffect(() => {
    if (module.videoUrl) return;
    if (maxSceneReached >= scenes.length - 1 && !notifiedRef.current) {
      notifiedRef.current = true;
      onWatchComplete();
    }
  }, [maxSceneReached, scenes.length, module.videoUrl, onWatchComplete]);

  const goToScene = (idx: number) => {
    const clamped = Math.max(0, Math.min(scenes.length - 1, idx));
    setSceneIdx(clamped);
    setSceneProgress(0);
    setMaxSceneReached((m) => Math.max(m, clamped));
  };

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  // If a real uploaded MP4 video URL exists for this module, play it natively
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
                onWatchComplete();
              }
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0 && v.currentTime / v.duration >= 0.9 && !notifiedRef.current) {
                notifiedRef.current = true;
                onWatchComplete();
              }
            }}
            className="w-full max-h-[360px] object-contain"
          />
        </div>
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3">
          {renderInteractiveModuleVisual(module.id)}
        </div>
      </div>
    );
  }

  const scene = scenes[sceneIdx];
  const overallPct = Math.round(((sceneIdx + sceneProgress / 100) / scenes.length) * 100);
  const completedViewing = maxSceneReached >= scenes.length - 1 || alreadyWatched;

  return (
    <div className="rounded-3xl overflow-hidden border border-primary/30 shadow-xl bg-[#2A0520]">
      {/* Animated Stage Screen */}
      <div
        className="relative min-h-[290px] sm:min-h-[320px] p-5 sm:p-7 flex flex-col justify-between text-center text-white overflow-hidden"
        style={{
          background: "radial-gradient(circle at 20% 20%, #A21D7F 0%, #5C0C47 45%, #2D0422 100%)",
        }}
      >
        {/* Ambient motion glow */}
        <motion.div
          animate={{ x: [0, 35, 0], y: [0, -20, 0] }}
          transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-amber-400/20 blur-3xl"
        />

        {/* Top HUD */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <Badge className="bg-white/15 hover:bg-white/15 text-amber-200 border-amber-300/30 text-[10px] font-bold">
            <Sparkles className="w-3 h-3 mr-1" /> {scene.label}
          </Badge>
          <div className="flex items-center gap-1.5">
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
        </div>

        {/* Animated Scene Content */}
        <div className="relative z-10 my-4 flex-1 flex flex-col items-center justify-center">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${module.id}-${sceneIdx}`}
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.98 }}
              transition={{ duration: 0.35 }}
              className="w-full space-y-4"
            >
              <div className="space-y-1.5 max-w-xl mx-auto">
                <h4 className="font-heading text-xl sm:text-2xl font-black text-white leading-tight">
                  {scene.headline}
                </h4>
                <p className="text-xs sm:text-sm font-body text-white/85 leading-relaxed">
                  {scene.caption}
                </p>
              </div>

              {(scene.kind === "interactive" || scene.kind === "flow" || scene.kind === "example") && (
                <div className="pt-1">
                  {renderInteractiveModuleVisual(module.id)}
                </div>
              )}

              {scene.kind === "summary" && (
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="inline-flex items-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/20 px-5 py-3 text-emerald-100 text-xs sm:text-sm font-bold"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-300" />
                  Animated lesson complete! Answer the quick check below to earn your XP.
                </motion.div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Progress Dots */}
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

      {/* Video-Style Control Bar */}
      <div className="bg-[#1D0316] px-4 py-3 space-y-2 border-t border-white/10 text-white">
        {/* Timeline Scrub Bar */}
        <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#A21D7F] via-amber-400 to-emerald-400 transition-all duration-100"
            style={{ width: `${Math.min(100, overallPct)}%` }}
          />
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
              onClick={() => {
                if (sceneIdx === scenes.length - 1 && !playing && sceneProgress >= 99) {
                  goToScene(0);
                  setPlaying(true);
                } else {
                  setPlaying((p) => !p);
                }
              }}
              className="h-8 px-3 rounded-full bg-amber-400 hover:bg-amber-300 text-[#2D0422] font-bold gap-1.5 text-xs"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {playing ? "Pause" : sceneIdx === 0 && sceneProgress === 0 ? "Play Lesson" : "Resume"}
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

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSpeed((s) => (s === 1 ? 1.25 : s === 1.25 ? 1.5 : 1))}
              className="h-7 px-2 text-[11px] font-mono text-white/90 hover:bg-white/15"
              title="Playback speed"
            >
              {speed}×
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={toggleVoice}
              className={`h-7 px-2 text-[11px] gap-1 hover:bg-white/15 ${voiceOn ? "text-amber-300" : "text-white/75"}`}
              title="Toggle voice narration"
            >
              {voiceOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{voiceOn ? "Voice On" : "Voice Off"}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
