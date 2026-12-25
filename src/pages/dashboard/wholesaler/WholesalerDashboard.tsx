import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Boxes, ShoppingBag, Banknote, Clock, CheckCircle2, ArrowRight, ShieldCheck, Building2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

export function useWholesalerProfile() {
  return useQuery({
    queryKey: ["current-wholesaler-profile"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await (supabase as any)
        .from("wholesalers")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      return data;
    },
  });
}

export function useFscBankSettings() {
  return useQuery({
    queryKey: ["fsc-bank-settings"],
    queryFn: async () => {
      const { data } = await supabase
        .from("settings")
        .select("key, value")
        .in("key", [
          "fsc_bank_name",
          "fsc_bank_account_name",
          "fsc_bank_account_number",
          "fsc_bank_branch",
          "wholesale_sales_officer_name",
        ]);
      const map: Record<string, string> = {};
      for (const row of data || []) map[row.key] = row.value || "";
      return map;
    },
  });
}

export default function WholesalerDashboard() {
  const navigate = useNavigate();
  const { data: reseller, isLoading } = useWholesalerProfile();
  const { data: bankInfo = {} } = useFscBankSettings();

  const { data: orders = [] } = useQuery({
    queryKey: ["wholesaler-orders-summary", reseller?.id],
    enabled: !!reseller?.id,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("orders")
        .select("id, order_reference, total, status, payment_status, selling_unit, wholesale_quantity, wholesale_product_type, packing_released, created_at")
        .eq("order_type", "wholesale")
        .eq("wholesaler_id", reseller.id)
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  const { data: catalogCount = 0 } = useQuery({
    queryKey: ["wholesale-catalog-count"],
    queryFn: async () => {
      const { count } = await (supabase as any)
        .from("wholesale_products")
        .select("*", { count: "exact", head: true })
        .eq("status", "active");
      return count || 0;
    },
  });

  const pendingVerificationCount = orders.filter((o: any) => o.payment_status === "pending_verification").length;
  const activeOrdersCount = orders.filter((o: any) => o.status !== "cancelled" && o.status !== "delivered").length;
  const totalSpend = orders
    .filter((o: any) => o.status !== "cancelled" && o.payment_status === "paid")
    .reduce((sum: number, o: any) => sum + Number(o.total || 0), 0);

  return (
    <div className="space-y-6">
      {/* Reseller Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-[#2c1537] via-[#4a183f] to-[#682144] p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge className="bg-amber-400/20 text-amber-300 border border-amber-400/30 uppercase text-[10px] tracking-widest">
              Verified Reseller Channel
            </Badge>
            <Badge className={reseller?.status === "active" ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/30" : "bg-yellow-500/20 text-yellow-200"}>
              Status: {reseller?.status || (isLoading ? "Loading..." : "Setup Pending")}
            </Badge>
          </div>
          <h2 className="font-heading text-2xl sm:text-3xl font-black tracking-tight">
            {reseller?.business_name || "Wholesale & Reseller Dashboard"}
          </h2>
          <p className="text-sm text-white/75 font-body max-w-2xl">
            Dedicated bulk sourcing across brand-new lines &amp; sealed bales. Your Wholesale &amp; Reseller Sales Officer:{" "}
            <strong className="text-amber-300">
              {reseller?.assigned_officer_name || bankInfo.wholesale_sales_officer_name || "Business Development & Merchandising Desk"}
            </strong>.
          </p>
        </div>

        <div className="flex flex-wrap gap-3 shrink-0">
          <Button
            onClick={() => navigate("/dashboard/wholesaler/catalog")}
            className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold rounded-xl gap-2"
          >
            <Boxes className="w-4 h-4" /> Browse Wholesale Catalogue
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/dashboard/wholesaler/orders")}
            className="border-white/30 bg-white/10 hover:bg-white/20 text-white rounded-xl gap-2"
          >
            <ShoppingBag className="w-4 h-4" /> My Orders
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-border/60">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Active Catalogue</span>
              <Boxes className="w-4 h-4 text-primary" />
            </div>
            <p className="text-2xl font-heading font-black">{catalogCount}</p>
            <p className="text-xs text-muted-foreground mt-1">Wholesale lines &amp; sealed bales</p>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Active Orders</span>
              <ShoppingBag className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-heading font-black">{activeOrdersCount}</p>
            <p className="text-xs text-muted-foreground mt-1">Reserved &amp; in progress</p>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Awaiting Finance Check</span>
              <Clock className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-heading font-black">{pendingVerificationCount}</p>
            <p className="text-xs text-muted-foreground mt-1">Uploaded proofs under verification</p>
          </CardContent>
        </Card>
        <Card className="border-border/60">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Confirmed Spend</span>
              <Banknote className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-heading font-black">MWK {totalSpend.toLocaleString()}</p>
            <p className="text-xs text-muted-foreground mt-1">Paid wholesale volume</p>
          </CardContent>
        </Card>
      </div>

      {/* Bank Transfer Instructions & Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="border-amber-500/20 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="font-heading text-base flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-600" /> Direct Bank Transfer Details
            </CardTitle>
            <CardDescription className="text-xs">
              Recommended wholesale settlement method. Always include your exact Order Reference (e.g. WS-...).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between border-b border-border/50 pb-2">
              <span className="text-muted-foreground">Bank</span>
              <span className="font-bold">{bankInfo.fsc_bank_name || "National Bank of Malawi"}</span>
            </div>
            <div className="flex justify-between border-b border-border/50 pb-2">
              <span className="text-muted-foreground">Account Name</span>
              <span className="font-bold">{bankInfo.fsc_bank_account_name || "Forgiven Shopping Centre"}</span>
            </div>
            <div className="flex justify-between border-b border-border/50 pb-2">
              <span className="text-muted-foreground">Account Number</span>
              <span className="font-mono font-bold">{bankInfo.fsc_bank_account_number || "Confirm with Finance"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Branch</span>
              <span className="font-bold">{bankInfo.fsc_bank_branch || "Lilongwe / City Centre"}</span>
            </div>
            <div className="p-3 rounded-xl bg-background/80 border border-border/50 text-xs text-muted-foreground flex items-start gap-2 mt-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Uploaded proof remains pending until Finance independently confirms funds received and Operations confirms stock.
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="font-heading text-base">Recent Wholesale Orders</CardTitle>
              <CardDescription className="text-xs">Same authoritative record tracked across BD, Finance &amp; Fulfilment</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard/wholesaler/orders")} className="gap-1 text-xs">
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {orders.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-sm">
                No wholesale orders yet. Open the Wholesale Catalogue to place your first bulk order.
              </div>
            ) : (
              <div className="space-y-3">
                {orders.slice(0, 5).map((o: any) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-border/60 hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => navigate("/dashboard/wholesaler/orders")}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold">{o.order_reference}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {o.wholesale_product_type === "second_hand_bale" ? "Second-Hand Bale" : "Brand-New"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {o.wholesale_quantity} {o.selling_unit} · {new Date(o.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-sm">MWK {Number(o.total || 0).toLocaleString()}</p>
                      <div className="flex items-center justify-end gap-1.5 mt-1">
                        <Badge variant="outline" className="text-[10px] capitalize">
                          Pay: {(o.payment_status || "pending").replace("_", " ")}
                        </Badge>
                        {o.packing_released && (
                          <Badge className="text-[10px] bg-emerald-100 text-emerald-800 border-0">
                            <CheckCircle2 className="w-3 h-3 mr-1" /> Packing Released
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
