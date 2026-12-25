import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Boxes, Search, ShoppingCart, ShieldAlert, CheckCircle2, Info, Clock, Building2 } from "lucide-react";
import { useWholesalerProfile, useFscBankSettings } from "./WholesalerDashboard";
import { isMeasuredUnit, validateWholesaleQuantity } from "@/lib/wholesaleUnits";

export default function WholesaleCatalogPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: reseller } = useWholesalerProfile();
  const { data: bankInfo = {} } = useFscBankSettings();

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [orderQty, setOrderQty] = useState<string>("1");
  const [orderNotes, setOrderNotes] = useState<string>("");
  const [placedOrder, setPlacedOrder] = useState<any>(null);

  const { data: policy } = useQuery({
    queryKey: ["active-policy-vat-flag"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("pricing_policies")
        .select("vat_registered, vat_pricing_rate, wholesale_quote_expiry_hours")
        .eq("is_active", true)
        .maybeSingle();
      return data as any;
    },
  });

  const { data: customUnits = [] } = useQuery({
    queryKey: ["wholesale-units-list"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("wholesale_units").select("*");
      return data || [];
    },
  });

  const { data: products = [], isLoading } = useQuery({
    queryKey: ["wholesale-catalogue-active"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("wholesale_products")
        .select("*")
        .eq("status", "active")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p: any) => p.category && set.add(p.category));
    return Array.from(set).sort();
  }, [products]);

  const filtered = useMemo(() => {
    return products.filter((p: any) => {
      if (typeFilter !== "all" && p.product_type !== typeFilter) return false;
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
      if (search.trim()) {
        const hay = `${p.name} ${p.sku || ""} ${p.category || ""} ${p.selling_unit} ${p.contents_description || ""}`.toLowerCase();
        if (!hay.includes(search.toLowerCase().trim())) return false;
      }
      return true;
    });
  }, [products, typeFilter, categoryFilter, search]);

  const placeOrder = useMutation({
    mutationFn: async () => {
      if (!reseller?.id) {
        throw new Error("Approved wholesale reseller profile is required to place wholesale orders.");
      }
      if (reseller.status !== "active") {
        throw new Error(`Your reseller account is currently ${reseller.status}. Contact Business Development for activation.`);
      }
      const qtyNum = Number(orderQty);
      const fractional = isMeasuredUnit(selectedItem.selling_unit, customUnits);
      const check = validateWholesaleQuantity(
        qtyNum,
        Number(selectedItem.min_order_qty || 1),
        Number(selectedItem.qty_increment || 1),
        fractional
      );
      if (!check.valid) throw new Error(check.error);

      const available = Math.max(0, Number(selectedItem.stock_quantity || 0) - Number(selectedItem.reserved_quantity || 0));
      if (qtyNum > available) {
        throw new Error(`Only ${available} ${selectedItem.selling_unit}(s) available right now.`);
      }

      const { data, error } = await (supabase as any).rpc("place_wholesale_order", {
        p_wholesaler_id: reseller.id,
        p_wholesale_product_id: selectedItem.id,
        p_quantity: qtyNum,
        p_notes: orderNotes || null,
        p_assigned_staff_name: reseller.assigned_officer_name || "Wholesale & Reseller Sales Officer",
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ["wholesale-catalogue-active"] });
      queryClient.invalidateQueries({ queryKey: ["wholesaler-orders-summary"] });
      queryClient.invalidateQueries({ queryKey: ["wholesaler-orders-list"] });
      setPlacedOrder(order);
      setSelectedItem(null);
      toast({
        title: "Wholesale order reserved",
        description: `Reference ${order.order_reference} created. Complete bank transfer and upload proof to release stock.`,
      });
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Unable to place order", description: err.message });
    },
  });

  const openOrderDialog = (item: any) => {
    setSelectedItem(item);
    setOrderQty(String(item.min_order_qty || 1));
    setOrderNotes("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-bold text-foreground flex items-center gap-2">
            <Boxes className="w-6 h-6 text-amber-600" /> Dedicated Wholesale Catalogue
          </h2>
          <p className="text-sm text-muted-foreground font-body">
            Quantity 1 = 1 stated selling unit. Separate pricing for Brand-New Stock and Second-Hand Bales under Wholesale Policy v4.1.
          </p>
        </div>
        {reseller && (
          <Badge variant={reseller.status === "active" ? "default" : "secondary"} className="self-start sm:self-auto">
            {reseller.business_name} · {reseller.status}
          </Badge>
        )}
      </div>

      {!reseller && (
        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-sm flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>Approved Reseller Access Required for Ordering:</strong> Only approved wholesaler/reseller accounts can submit wholesale orders. Retail baskets do not automatically qualify for wholesale pricing.
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search wholesale products, units, SKU..."
            className="pl-9"
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger><SelectValue placeholder="Product Type" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Product Types</SelectItem>
            <SelectItem value="brand_new">Brand-New Stock</SelectItem>
            <SelectItem value="second_hand_bale">Second-Hand Bales</SelectItem>
          </SelectContent>
        </Select>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Catalogue Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => <div key={i} className="h-64 rounded-2xl border bg-card animate-pulse" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground">
          No active wholesale products match your filter.
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item: any) => {
            const available = Math.max(0, Number(item.stock_quantity || 0) - Number(item.reserved_quantity || 0));
            const isBale = item.product_type === "second_hand_bale";
            return (
              <Card key={item.id} className="overflow-hidden border-border/60 flex flex-col justify-between hover:border-amber-500/40 transition-colors">
                <div>
                  {item.images?.[0] && (
                    <div className="h-40 w-full bg-muted overflow-hidden">
                      <img src={item.images[0]} alt={item.name} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <Badge variant="outline" className={isBale ? "bg-purple-500/10 text-purple-700 border-purple-500/20" : "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"}>
                        {isBale ? "Second-Hand Bale" : "Brand-New Stock"}
                      </Badge>
                      <Badge variant="secondary" className="uppercase text-[10px] font-bold">
                        Unit: {item.selling_unit}
                      </Badge>
                    </div>
                    <CardTitle className="font-heading text-lg leading-snug">{item.name}</CardTitle>
                    <CardDescription className="text-xs">
                      {item.category}{item.subcategory ? ` → ${item.subcategory}` : ""}{item.sku ? ` · SKU: ${item.sku}` : ""}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <div className="p-3 rounded-xl bg-muted/40 border border-border/50">
                      <p className="text-[10px] uppercase font-bold text-muted-foreground">Price per {item.selling_unit}</p>
                      <p className="text-2xl font-heading font-black text-foreground">
                        MWK {Number(item.wholesale_price || 0).toLocaleString()}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {policy?.vat_registered && item.tax_classification === "standard"
                          ? `Incl. ${policy?.vat_pricing_rate ?? 17.5}% VAT (MWK ${Number(item.output_vat_amount || 0).toLocaleString()})`
                          : "Direct wholesale price (VAT not charged while unregistered / tax-exempt)"}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-2 rounded-lg bg-background border border-border/50">
                        <span className="text-[10px] text-muted-foreground block">Minimum Qty</span>
                        <span className="font-bold">{item.min_order_qty} {item.selling_unit}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-background border border-border/50">
                        <span className="text-[10px] text-muted-foreground block">Increment</span>
                        <span className="font-bold">{item.qty_increment} {item.selling_unit}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-muted-foreground">Known Contents:</span>
                      <span className="font-medium text-foreground">
                        {item.contents_per_unit
                          ? `${item.contents_per_unit} ${item.contents_description || "base units"} / ${item.selling_unit}`
                          : item.contents_description || (isBale ? "Sealed bale (unopened)" : "1 stated selling unit")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Available Supply:</span>
                      <span className={`font-bold ${available > 0 ? "text-emerald-600" : "text-red-600"}`}>
                        {available > 0 ? `${available} ${item.selling_unit}(s) ready` : "Out of Stock"}
                      </span>
                    </div>
                  </CardContent>
                </div>

                <div className="p-4 pt-0">
                  <Button
                    className="w-full gap-2 rounded-xl"
                    disabled={available <= 0 || reseller?.status !== "active"}
                    onClick={() => openOrderDialog(item)}
                  >
                    <ShoppingCart className="w-4 h-4" />
                    {reseller?.status !== "active" ? "Approved Resellers Only" : available <= 0 ? "Out of Stock" : "Order by " + item.selling_unit}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Order Placement Dialog */}
      <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Place Wholesale Order</DialogTitle>
            <DialogDescription>
              A quantity of 1 = 1 <strong>{selectedItem?.selling_unit}</strong>. Quote reservations expire automatically after{" "}
              {selectedItem?.quote_expiry_hours || 48} hours if unpaid.
            </DialogDescription>
          </DialogHeader>
          {selectedItem && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-muted/40 border text-sm space-y-1">
                <p className="font-bold">{selectedItem.name}</p>
                <p className="text-xs text-muted-foreground">
                  MWK {Number(selectedItem.wholesale_price).toLocaleString()} per {selectedItem.selling_unit} · MOQ {selectedItem.min_order_qty} · Step {selectedItem.qty_increment}
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  Quantity ({selectedItem.selling_unit})
                </label>
                <Input
                  type="number"
                  step={isMeasuredUnit(selectedItem.selling_unit, customUnits) ? "0.01" : "1"}
                  min={selectedItem.min_order_qty}
                  value={orderQty}
                  onChange={(e) => setOrderQty(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Delivery / Handling Instructions (Optional)</label>
                <Input
                  placeholder="Preferred depot, collection time, or contact note..."
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                />
              </div>
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-between">
                <span className="text-xs font-semibold">Accepted Wholesale Total</span>
                <span className="text-lg font-heading font-black">
                  MWK {(Number(orderQty || 0) * Number(selectedItem.wholesale_price || 0)).toLocaleString()}
                </span>
              </div>
              <Button
                className="w-full"
                disabled={placeOrder.isPending}
                onClick={() => placeOrder.mutate()}
              >
                {placeOrder.isPending ? "Reserving Stock..." : "Confirm Order & Get Bank Transfer Ref"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Bank Transfer Confirmation Dialog */}
      <Dialog open={!!placedOrder} onOpenChange={(o) => !o && setPlacedOrder(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading flex items-center gap-2 text-emerald-600">
              <CheckCircle2 className="w-5 h-5" /> Wholesale Order Reserved
            </DialogTitle>
            <DialogDescription>
              Direct bank transfer is our recommended settlement method. Transfer the exact total using your Order Reference, then upload your proof in My Wholesale Orders.
            </DialogDescription>
          </DialogHeader>
          {placedOrder && (
            <div className="space-y-4 text-sm">
              <div className="p-4 rounded-xl bg-muted/50 border space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Order Reference (USE ON TRANSFER)</span>
                  <span className="font-mono font-black text-primary">{placedOrder.order_reference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Payable</span>
                  <span className="font-black">MWK {Number(placedOrder.total).toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Quote Expiry</span>
                  <span>{placedOrder.quote_expires_at ? new Date(placedOrder.quote_expires_at).toLocaleString() : "48h"}</span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <Building2 className="w-4 h-4" /> FSC Bank Account Details
                </p>
                <p>Bank: <strong>{bankInfo.fsc_bank_name || "National Bank of Malawi"}</strong></p>
                <p>Account Name: <strong>{bankInfo.fsc_bank_account_name || "Forgiven Shopping Centre"}</strong></p>
                <p>Account Number: <strong className="font-mono">{bankInfo.fsc_bank_account_number || "Confirm with Finance"}</strong></p>
                <p>Branch: <strong>{bankInfo.fsc_bank_branch || "Lilongwe / City Centre"}</strong></p>
              </div>

              <div className="text-xs text-muted-foreground flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Stock is reserved pending Finance receipt verification. Packing releases automatically after Finance confirms received funds and Operations confirms stock.</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
