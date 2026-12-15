import { useState } from "react";
import { usePricingEngine } from "./usePricingEngine";
import { ProductRightsType, TaxClassification } from "./engines/types";
import {
  Zap, BarChart2, AlertTriangle, CheckCircle, Info, ShieldCheck
} from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface PricingIntelligenceCardProps {
  vendorCost: number;
  operationsCost?: number;
  sellingPrice?: number;
  rightsType?: ProductRightsType;
  taxClassification?: TaxClassification;
  currency?: string;
}

export default function PricingIntelligenceCard({
  vendorCost,
  operationsCost = 0,
  sellingPrice,
  rightsType = "shared",
  taxClassification = "standard",
  currency = "MWK",
}: PricingIntelligenceCardProps) {
  const [targetMarginPct] = useState<number | null>(null);

  const p = usePricingEngine(vendorCost, operationsCost, {
    ...(targetMarginPct ? { targetMarginPct } : {}),
    ...(sellingPrice && sellingPrice > 0 ? { sellingPrice } : {}),
    rightsType,
    taxClassification,
  });

  const fmt = (n: number) => `${currency} ${Math.round(n).toLocaleString()}`;
  const fmtExact = (n: number) => `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <label className="text-[10px] font-black text-primary uppercase tracking-widest inline-flex items-center gap-1.5">
          <Zap className="w-3.5 h-3.5" /> FSC Financial Intelligence (V3.0)
        </label>
        {p.isValid && (
          <Badge className={`text-[9px] font-black uppercase border px-2 py-0.5 ${p.health.color.replace('text-', 'bg-').replace('500', '50').replace('600', '50')} ${p.health.color.replace('text-', 'border-').replace('500', '200').replace('600', '200')} ${p.health.color.replace('500', '700').replace('600', '700')}`}>
            <span className={`w-1.5 h-1.5 rounded-full mr-1 inline-block ${p.health.color.replace('text-', 'bg-')}`} />
            {p.health.tier} ({p.health.score})
          </Badge>
        )}
      </div>

      {!p.isValid ? (
        <div className="p-6 rounded-2xl border border-dashed border-border/40 bg-muted/10 flex flex-col items-center justify-center text-center min-h-[180px]">
          <BarChart2 className="w-8 h-8 text-muted-foreground/20 mb-3" />
          <p className="text-sm font-bold text-muted-foreground">Enter acquisition cost to activate</p>
          <p className="text-xs text-muted-foreground/50 mt-1">V3.0 VAT-ready pricing &amp; contribution model will appear here</p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 1. Executive KPI Strip */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Recommended Price", value: fmt(p.costs.recommendedPrice), variant: "accent" },
              { label: "FSC Contribution", value: fmtExact(p.profit.realisedContribution), variant: p.profit.isNegativeContribution ? "danger" : "emerald" },
              { label: "Contribution Margin", value: `${p.margins.contributionMarginPct.toFixed(1)}%`, variant: "neutral" },
              { label: rightsType === "fsc_owned" ? "Capital ROI" : "Contrib. Ratio", value: `${p.margins.roi.toFixed(1)}%`, variant: "neutral" },
              { label: "Break-Even Price", value: fmt(Math.ceil(p.margins.breakEvenPrice)), variant: "amber" },
              { label: "CAC-Safe / Max Disc", value: `${p.margins.maxCacDiscountPct.toFixed(1)}% / ${p.margins.maxSafeDiscountPct.toFixed(1)}%`, variant: "muted" },
            ].map((m) => (
              <div
                key={m.label}
                className={`rounded-xl p-3 border ${
                  m.variant === "accent" ? "bg-primary/5 border-primary/20" :
                  m.variant === "amber" ? "bg-amber-50 border-amber-200" :
                  m.variant === "emerald" ? "bg-emerald-50 border-emerald-200" :
                  m.variant === "danger" ? "bg-red-50 border-red-200" :
                  m.variant === "muted" ? "bg-muted/30 border-border/30" :
                  "bg-card border-border/40"
                }`}
              >
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground mb-0.5">{m.label}</p>
                <p className={`text-xs font-heading font-black truncate ${
                  m.variant === "accent" ? "text-primary" :
                  m.variant === "amber" ? "text-amber-700" :
                  m.variant === "emerald" ? "text-emerald-700" :
                  m.variant === "danger" ? "text-red-700" :
                  "text-foreground"
                }`}>{m.value}</p>
              </div>
            ))}
          </div>

          {/* 2. V3.0 Waterfall Identity Breakdown */}
          <div className="rounded-xl border border-border/50 bg-muted/20 p-3 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between text-[9px] font-black uppercase tracking-widest text-muted-foreground pb-1 border-b border-border/40">
              <span>V3.0 Allocation Identity</span>
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <ShieldCheck className="w-3 h-3" /> {p.inputs.vatRegistered ? "VAT Registered" : "VAT-Ready (Ord. Rev)"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Acquisition Cost (C)</span>
              <span className="font-mono font-bold">{fmtExact(p.costs.acquisitionCost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">CAC Pool ({p.inputs.cacRate ?? 15}%) — Comm {fmt(p.costs.commissionAmount)}</span>
              <span className="font-mono font-bold">{fmtExact(p.costs.marketingCost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Packaging (K) + Delivery (D)</span>
              <span className="font-mono font-bold">{fmtExact(p.costs.packagingCost + p.costs.deliveryCost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Payment Fund ({p.inputs.gatewayRate}%)</span>
              <span className="font-mono font-bold">{fmtExact(p.costs.gatewayFee)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {p.inputs.vatRegistered ? "Output VAT Liability" : "VAT-Ready Ord. Revenue"} ({taxClassification === "standard" ? `${p.inputs.taxRate}%` : "0%"})
              </span>
              <span className="font-mono font-bold">{fmtExact(p.costs.vatEquivalent)}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-border/40 text-emerald-700 font-bold">
              <span>FSC Contribution (80% Ops / 20% Liquidity)</span>
              <span className="font-mono">{fmtExact(p.profit.realisedContribution)}</span>
            </div>
          </div>

          {/* 3. Smart Alerts / Recommendations */}
          {p.recommendations.length > 0 && (
            <div className="space-y-2">
              {p.recommendations.slice(0, 2).map((rule) => {
                const Icon = rule.severity === 'critical' ? AlertTriangle : rule.severity === 'success' ? CheckCircle : Info;
                const colors =
                  rule.severity === 'critical' ? 'bg-red-50 border-red-200 text-red-700' :
                  rule.severity === 'warning' ? 'bg-amber-50 border-amber-200 text-amber-700' :
                  rule.severity === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' :
                  'bg-blue-50 border-blue-200 text-blue-700';

                return (
                  <div key={rule.id} className={`rounded-xl border p-3 flex gap-3 ${colors}`}>
                    <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest mb-0.5">{rule.title(p.inputs, p.margins, p.profit, p.costs)}</p>
                      <p className="text-[11px] leading-tight opacity-90">{rule.message(p.inputs, p.margins, p.profit, p.costs)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
