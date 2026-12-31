import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  PlayCircle,
  CheckCircle2,
  Lock,
  ArrowRight,
  ArrowLeft,
  Trophy,
  Star,
  BookOpen,
  Lightbulb,
  AlertCircle,
} from "lucide-react";
import { OnboardingState } from "../hooks/useOnboardingState";
import { AcademyLessonPlayer } from "../components/AcademyLessonPlayer";

interface Phase3TrainingProps {
  state: OnboardingState;
  update: (s: Partial<OnboardingState>) => void;
  onNext: () => void;
  onBack: () => void;
  addXp: (amount: number) => void;
}

interface LessonModule {
  id: string;
  title: string;
  type: "video" | "interactive";
  duration: string;
  xp: number;
  summary: string;
  keyPoints: string[];
  example?: string;
  videoUrl?: string;
  checkQuestion: {
    question: string;
    options: string[];
    correctIdx: number;
    explanation: string;
  };
}

export const ACADEMY_MODULES: LessonModule[] = [
  {
    id: "mod1",
    title: "The Forgiven OS Advantage",
    type: "video",
    duration: "3 min",
    xp: 50,
    summary:
      "How the Forgiven Shopping Centre (FSC) Sales Partner platform works, your role as a closing agent, and how you earn with zero upfront stock cost.",
    keyPoints: [
      "Zero upfront inventory risk: promote verified FSC-owned and marketplace products using official photos and links.",
      "Only the closing agent who verifies the sale earns the commission — always share your personal referral link/code or submit the order properly.",
      "Customers must always pay through official FSC payment channels (never send money to an agent's personal phone or bank account).",
      "FSC delivers across Lilongwe, Blantyre, Zomba, and Mzuzu via Impala Courier.",
    ],
    example:
      "Share your referral link (with your agent code) when posting a dress on WhatsApp Status so every order is attributed to you automatically.",
    checkQuestion: {
      question: "How should a customer pay for an FSC order you close?",
      options: [
        "Send cash or Airtel Money to your personal phone number.",
        "Pay directly through official FSC payment channels / secure payment link.",
        "Pay after wearing the item for 7 days.",
      ],
      correctIdx: 1,
      explanation: "Customers must always pay through official FSC channels. Agents must never collect customer payments personally.",
    },
  },
  {
    id: "mod2",
    title: "How to Find Winning Products",
    type: "interactive",
    duration: "5 min",
    xp: 100,
    summary:
      "Pick high-demand Essentials products from the Agent Portal and match them accurately to your audience's needs, sizes, and budgets.",
    keyPoints: [
      "Start with fast-moving Essentials items (everyday dresses, flats, sandals, handbags, two-piece sets) available in the Agent Products catalog.",
      "Always verify stock availability, available colours, size standard (UK, EU, US, China, SA), and fit type (Small Cut, Normal Cut, Big Cut) before confirming.",
      "Note: Luxury items are in-house only and do not appear in the Agent Portal.",
      "Keep customer details (name, phone, city) ready so you can follow up cleanly on repeat orders.",
    ],
    example:
      "If a customer usually wears UK 6 sneakers and the listing shows China sizing with Small Cut, advise them carefully before locking the order.",
    checkQuestion: {
      question: "What should you confirm before promising a product to a buyer?",
      options: [
        "Only the product title.",
        "Stock availability, colour, size standard, and fit type.",
        "Nothing — confirm the order first and check stock next week.",
      ],
      correctIdx: 1,
      explanation: "Checking stock, colour, size standard, and fit prevents order cancellations, returns, and dissatisfied customers.",
    },
  },
  {
    id: "mod3",
    title: "Pricing & Margins Explained",
    type: "video",
    duration: "4 min",
    xp: 50,
    summary:
      "Understand official FSC pricing, the difference between gross margin and markup, and how your commission tier is calculated.",
    keyPoints: [
      "Gross Margin % = (Selling Price − Cost) ÷ Selling Price × 100. Markup % = (Selling Price − Cost) ÷ Cost × 100.",
      "Worked example: If a product costs MWK 10,000 and sells for MWK 15,000, the profit is MWK 5,000. Gross margin is 5,000 ÷ 15,000 = 33.3% (while markup is 50%).",
      "Commission is calculated from your monthly tier rate (8%, 10%, 12%, or 15%) multiplied by each qualifying product's acquisition cost.",
      "Never invent unauthorised discounts or mark up prices on your own — always quote official FSC storefront prices.",
    ],
    example:
      "Cost = MWK 10,000, Selling Price = MWK 15,000 → Gross Margin = 5,000 / 15,000 = 33.3%.",
    checkQuestion: {
      question: "A product costs MWK 10,000 and sells for MWK 15,000. What is the gross margin?",
      options: ["33.3%", "50.0%", "25.0%"],
      correctIdx: 0,
      explanation: "Gross margin divides profit (MWK 5,000) by selling price (MWK 15,000): 5,000 ÷ 15,000 = 33.3%.",
    },
  },
  {
    id: "mod4",
    title: "Closing Your First Sale",
    type: "interactive",
    duration: "8 min",
    xp: 150,
    summary:
      "Follow a clean 5-step closing flow from greeting to confirmed order so shoppers feel confident buying quickly.",
    keyPoints: [
      "Greet warmly and capture the customer's full name early for clean CRM tracking.",
      "Share official product photos, exact price in MWK, and available sizes/colours.",
      "Collect complete order details: full name, phone number, city/landmark, product, size, and colour.",
      "Send the official FSC checkout/payment link and remind them delivery fee is paid separately to the courier upon delivery.",
    ],
    example:
      "\"Hi Mary! The Black Ballerina Flat is MWK 25,000 (sizes 37–42 in stock). Share your city, landmark, and phone number and I'll generate your secure payment link!\"",
    checkQuestion: {
      question: "Which customer details must you collect before submitting an order?",
      options: [
        "Only their first name.",
        "Customer's bank PIN and ID card photo.",
        "Full name, phone number, delivery city/landmark, and exact product/size/colour.",
      ],
      correctIdx: 2,
      explanation: "Complete contact, location, and product specifications let FSC verify payment and dispatch without delays.",
    },
  },
  {
    id: "mod5",
    title: "Handling Customer Objections",
    type: "video",
    duration: "5 min",
    xp: 50,
    summary:
      "Turn price, trust, and sizing concerns into completed sales without sacrificing margin or damaging the brand.",
    keyPoints: [
      "When a customer says the price is too high, lead with value first: quality, durability, official warranty/exchange policy, and convenience.",
      "Never offer huge unauthorised discounts (like 20% off). If an approved concession is available, offer a small 5% incentive only to close today.",
      "For trust objections, reassure buyers that payments run through official verified FSC channels and orders ship via Impala Courier with tracking.",
      "Stay polite, calm, and helpful even when a buyer decides not to purchase today — respectful follow-ups win repeat sales.",
    ],
    example:
      "\"I hear you! These boots use thick suede and a deep-tread sole built to last multiple seasons. If you're ready today, we can check if an approved 5% closing discount applies.\"",
    checkQuestion: {
      question: "A buyer says the sneakers feel expensive. What is the best response?",
      options: [
        "Immediately drop the price by 20%.",
        "Highlight quality and durability, and offer a small 5% approved discount if buying today.",
        "Tell them to go somewhere else.",
      ],
      correctIdx: 1,
      explanation: "Value-first selling protects margins while keeping customers engaged. Only small approved concessions (up to 5%) should be used.",
    },
  },
  {
    id: "mod6",
    title: "The Delivery Process",
    type: "interactive",
    duration: "4 min",
    xp: 100,
    summary:
      "Ensure smooth doorstep delivery across Malawi's 4 supported cities via Impala Courier.",
    keyPoints: [
      "FSC delivers exclusively to 4 cities via Impala Courier: Lilongwe, Blantyre, Zomba, and Mzuzu.",
      "Always verify the customer's exact city, area/landmark, and reachable phone number FIRST before dispatching.",
      "Delivery is NOT free — the courier fee is paid directly to the Impala Courier agent on delivery.",
      "Orders must be paid and confirmed before dispatch. Track delivery proof and note any customer issues promptly.",
    ],
    example:
      "Lilongwe example: \"Area 47, Sector 3, near total filling station — phone +265 99X XXX XXX.\"",
    checkQuestion: {
      question: "Which cities are supported by Impala Courier for FSC deliveries?",
      options: [
        "Every district and village in Malawi.",
        "Lilongwe, Blantyre, Zomba, and Mzuzu.",
        "Only Lilongwe.",
      ],
      correctIdx: 1,
      explanation: "Impala Courier currently serves Lilongwe, Blantyre, Zomba, and Mzuzu. Customers pay the delivery fee directly to the courier agent.",
    },
  },
  {
    id: "mod7",
    title: "Scaling to Tier 4",
    type: "video",
    duration: "6 min",
    xp: 100,
    summary:
      "Grow your monthly qualifying sales from Tier 1 (8%) all the way to Tier 4 (15%) with consistent payouts and repeat customers.",
    keyPoints: [
      "Monthly qualifying sales tiers (Africa/Blantyre calendar month): Tier 1 (< MWK 200k) = 8%, Tier 2 (MWK 200k–499,999) = 10%, Tier 3 (MWK 500k–999,999) = 12%, Tier 4 (MWK 1M+) = 15%.",
      "Retrospective tier upgrade: when you hit a higher tier at month-end, that higher rate applies to ALL qualifying products you sold that month!",
      "Clearance & payout rule: commission becomes payable after delivery/collection + 7 calendar days clearance (no unresolved return/dispute). Payouts are scheduled automatically on the 8th of each month.",
      "Focus on repeat customers and multi-item outfits to unlock Tier 3 and Tier 4 faster.",
    ],
    example:
      "Sell MWK 1,050,000 in one month and your entire month's qualifying items upgrade retrospectively to Tier 4 (15%)!",
    checkQuestion: {
      question: "When are cleared monthly agent commissions automatically scheduled for payout?",
      options: [
        "Every Friday via cash handout.",
        "On the 8th of each month, after month-end reconciliation and 7-day delivery clearance.",
        "Instantly when the customer clicks your link.",
      ],
      correctIdx: 1,
      explanation: "Under V3.0 policy, commissions clear 7 calendar days after delivery/collection and are scheduled for payout on the 8th of each month.",
    },
  },
];

const MODULES = ACADEMY_MODULES;

export default function Phase3Training({ state, update, onNext, onBack, addXp }: Phase3TrainingProps) {
  const [activeModId, setActiveModId] = useState<string | null>(null);
  const [watchedModIds, setWatchedModIds] = useState<Record<string, boolean>>({});
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [checkFeedback, setCheckFeedback] = useState<{ correct: boolean; message: string } | null>(null);

  // Initialize mod1 outside render cycle to avoid React setState-in-render warnings
  useEffect(() => {
    if (!state.trainingProgress || Object.keys(state.trainingProgress).length === 0) {
      update({ trainingProgress: { mod1: "watching" } });
    }
  }, [state.trainingProgress, update]);

  const activeModule = activeModId ? MODULES.find((m) => m.id === activeModId) || null : null;

  const openModule = (modId: string) => {
    setActiveModId(modId);
    setSelectedOption(null);
    setCheckFeedback(null);

    const prog = { ...state.trainingProgress };
    if (!prog[modId] || prog[modId] === "locked") {
      prog[modId] = "watching";
      update({ trainingProgress: prog });
    }
  };

  const closeModule = () => {
    setActiveModId(null);
    setSelectedOption(null);
    setCheckFeedback(null);
  };

  const handleCompleteModule = () => {
    if (!activeModule) return;
    const isAlreadyComplete = state.trainingProgress[activeModule.id] === "complete";

    if (!isAlreadyComplete) {
      const hasWatchedLesson = !!watchedModIds[activeModule.id];
      if (!hasWatchedLesson) {
        setCheckFeedback({
          correct: false,
          message: "Please play or step through the animated lesson to the final scene before completing it.",
        });
        return;
      }

      if (selectedOption === null) {
        setCheckFeedback({
          correct: false,
          message: "Please answer the quick check question before completing this module.",
        });
        return;
      }

      if (selectedOption !== activeModule.checkQuestion.correctIdx) {
        setCheckFeedback({
          correct: false,
          message: `Not quite yet — ${activeModule.checkQuestion.explanation}`,
        });
        return;
      }

      const prog = { ...state.trainingProgress };
      prog[activeModule.id] = "complete";

      // Auto-unlock the next module
      const currIdx = MODULES.findIndex((m) => m.id === activeModule.id);
      if (currIdx < MODULES.length - 1) {
        const nextId = MODULES[currIdx + 1].id;
        if (!prog[nextId] || prog[nextId] === "locked") {
          prog[nextId] = "watching";
        }
      }

      const nextQuizScores = {
        ...(state.quizScores || {}),
        [activeModule.id]: 100,
      };

      addXp(activeModule.xp);
      update({ trainingProgress: prog, quizScores: nextQuizScores });
    }

    closeModule();
  };

  const completedCount = MODULES.filter((m) => state.trainingProgress[m.id] === "complete").length;
  const isReady = completedCount === MODULES.length;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      className="max-w-4xl mx-auto space-y-8 pb-10"
    >
      <div className="flex flex-col md:flex-row items-center justify-between bg-card p-8 rounded-[2.5rem] border border-border shadow-sm gap-6">
        <div className="space-y-2">
          <h2 className="text-3xl font-heading font-black">Sales Academy</h2>
          <p className="text-muted-foreground text-sm font-body max-w-xl">
            Play each animated interactive video lesson, try the hands-on lab, and pass the quick check to unlock the next module and prepare for the Final Assessment.
          </p>
        </div>

        <div className="bg-amber-100 border border-amber-200 rounded-2xl p-4 flex items-center gap-4 shrink-0 shadow-inner">
          <div className="w-12 h-12 bg-amber-500 rounded-xl flex items-center justify-center shadow-lg">
            <Trophy className="w-6 h-6 text-white" />
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-amber-700/70">Total XP Earned</p>
            <p className="text-2xl font-heading font-black text-amber-700">{state.totalXp}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {MODULES.map((mod, i) => {
          const prevComplete = i === 0 || state.trainingProgress[MODULES[i - 1].id] === "complete";
          const storedStatus = state.trainingProgress[mod.id];
          const status = storedStatus || (prevComplete ? "watching" : "locked");
          const isComplete = status === "complete";
          const isLocked = status === "locked" && !prevComplete;
          const isActive = !isComplete && !isLocked;

          return (
            <motion.button
              type="button"
              key={mod.id}
              whileHover={!isLocked ? { scale: 1.02, y: -4 } : {}}
              onClick={() => !isLocked && openModule(mod.id)}
              disabled={isLocked}
              className={`relative p-5 rounded-3xl border text-left transition-all overflow-hidden ${
                isComplete
                  ? "bg-emerald-50 border-emerald-200 shadow-sm cursor-pointer"
                  : isActive
                    ? "bg-primary/5 border-primary shadow-md cursor-pointer"
                    : "bg-muted/30 border-border/50 opacity-70 cursor-not-allowed"
              }`}
            >
              {isComplete && (
                <div className="absolute -right-4 -top-4 w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 relative top-2 right-2" />
                </div>
              )}

              <div className="flex items-start justify-between mb-8">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    isComplete
                      ? "bg-emerald-100 text-emerald-600"
                      : isActive
                        ? "bg-primary text-white shadow-lg shadow-primary/30"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {isLocked ? (
                    <Lock className="w-4 h-4" />
                  ) : isComplete ? (
                    <BookOpen className="w-4 h-4" />
                  ) : (
                    <PlayCircle className="w-5 h-5 ml-0.5" />
                  )}
                </div>
                <div className="flex items-center gap-1 bg-white/50 px-2 py-1 rounded-lg backdrop-blur-sm">
                  <Star className="w-3 h-3 text-amber-500" />
                  <span className="text-[10px] font-black text-amber-700">+{mod.xp}</span>
                </div>
              </div>

              <div className="space-y-1 relative z-10">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  Module {i + 1}
                </p>
                <h4
                  className={`font-heading font-bold leading-tight ${
                    isComplete ? "text-emerald-900" : "text-foreground"
                  }`}
                >
                  {mod.title}
                </h4>
                <p className="text-xs text-muted-foreground pt-2 font-medium">
                  {mod.duration} • {isComplete ? "Completed — Tap to Review" : isLocked ? "Locked" : "Tap to Open Lesson"}
                </p>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Interactive Animated Video Lesson Dialog */}
      <Dialog open={!!activeModule} onOpenChange={(open) => !open && closeModule()}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl p-5 sm:p-7">
          {activeModule && (
            <div className="space-y-5">
              <DialogHeader className="space-y-2 text-left">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="text-[10px] uppercase tracking-widest font-bold">
                    Module {MODULES.findIndex((m) => m.id === activeModule.id) + 1} of {MODULES.length}
                  </Badge>
                  <Badge className="bg-amber-500/15 text-amber-700 border-amber-500/30 text-[10px] font-bold">
                    +{activeModule.xp} XP
                  </Badge>
                  {state.trainingProgress[activeModule.id] === "complete" && (
                    <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30 text-[10px] font-bold">
                      Completed
                    </Badge>
                  )}
                </div>
                <DialogTitle className="font-heading text-2xl font-black text-foreground">
                  {activeModule.title}
                </DialogTitle>
                <DialogDescription className="text-sm font-body text-muted-foreground">
                  {activeModule.summary}
                </DialogDescription>
              </DialogHeader>

              {/* Animated Interactive Explainer Player (or real MP4 if videoUrl is provided) */}
              <AcademyLessonPlayer
                module={activeModule}
                alreadyWatched={
                  state.trainingProgress[activeModule.id] === "complete" ||
                  !!watchedModIds[activeModule.id]
                }
                onWatchComplete={() => {
                  setWatchedModIds((prev) => ({ ...prev, [activeModule.id]: true }));
                }}
              />

              {/* Compact Summary Notes (Collapsible Reference) */}
              <details className="rounded-2xl border border-border bg-muted/20 p-4 group">
                <summary className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2 cursor-pointer select-none">
                  <BookOpen className="w-4 h-4" /> Quick Study Notes (Expand)
                </summary>
                <ul className="space-y-2 text-xs sm:text-sm font-body text-foreground/90 pt-3">
                  {activeModule.keyPoints.map((pt, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
                {activeModule.example && (
                  <div className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-3 flex items-start gap-2.5">
                    <Lightbulb className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <p className="text-xs font-body text-foreground/90 leading-relaxed">{activeModule.example}</p>
                  </div>
                )}
              </details>

              {/* Quick Check */}
              {state.trainingProgress[activeModule.id] !== "complete" && (
                <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    Quick Knowledge Check
                  </p>
                  <p className="font-body font-semibold text-sm text-foreground">
                    {activeModule.checkQuestion.question}
                  </p>
                  <div className="space-y-2">
                    {activeModule.checkQuestion.options.map((opt, idx) => {
                      const chosen = selectedOption === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setSelectedOption(idx);
                            setCheckFeedback(null);
                          }}
                          className={`w-full text-left px-4 py-3 rounded-xl border text-xs sm:text-sm transition-all ${
                            chosen
                              ? "border-primary bg-primary/10 text-primary font-semibold"
                              : "border-border bg-background hover:border-primary/40"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {checkFeedback && (
                    <div
                      className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                        checkFeedback.correct
                          ? "bg-emerald-500/10 text-emerald-700 border border-emerald-500/20"
                          : "bg-red-500/10 text-red-700 border border-red-500/20"
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{checkFeedback.message}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-border/50">
                <Button variant="outline" onClick={closeModule} className="rounded-xl">
                  Close
                </Button>
                <Button
                  onClick={handleCompleteModule}
                  disabled={state.trainingProgress[activeModule.id] !== "complete" && !watchedModIds[activeModule.id]}
                  className="rounded-xl gap-2 font-bold"
                >
                  {state.trainingProgress[activeModule.id] === "complete" ? (
                    "Done Reviewing"
                  ) : !watchedModIds[activeModule.id] ? (
                    "Watch Lesson to Final Scene"
                  ) : (
                    <>
                      Complete Lesson (+{activeModule.xp} XP)
                      <CheckCircle2 className="w-4 h-4" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <div className="flex justify-between items-center pt-8 border-t border-border/40">
        <Button variant="ghost" onClick={onBack} className="text-muted-foreground hover:bg-muted/50 rounded-xl">
          <ArrowLeft className="mr-2 w-4 h-4" /> Back to Profile
        </Button>
        <Button
          onClick={onNext}
          disabled={!isReady}
          className={`h-12 px-8 rounded-xl font-heading font-black transition-all ${
            isReady ? "bg-primary text-white shadow-lg shadow-primary/20 hover:scale-105" : "bg-muted text-muted-foreground"
          }`}
        >
          {isReady ? "Take Final Assessment" : `${completedCount} / ${MODULES.length} Modules`}
          <ArrowRight className="ml-2 w-4 h-4" />
        </Button>
      </div>
    </motion.div>
  );
}
