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
import { Boxes, Search, ShoppingCart, ShieldAlert, CheckCircle2, Info, Clock, Building2, Plus, Trash2 } from "lucide-react";
import { useWholesalerProfile, useFscBankSettings } from "./WholesalerDashboard";
import { isMeasuredUnit, validateWholesaleQuantity } from "@/lib/wholesaleUnits";

interface BasketItem {
  product: any;
  quantity: number;
}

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
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [showBasket, setShowBasket] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<any>(null);

  const { data: customUnits = [] } = useQuery({
    queryKey: ["wholesale-units-list"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("wholesale_units").select("*");
      return data || [];
    },
  });

  // Read strictly from wholesale_catalogue_public so supplier costs & FSC markup are never exposed to resellers
  const { data: products = [], isLoading } = useQuery({
    queryKey: ["wholesale-catalogue-public"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("wholesale_catalogue_public")
        .select("*")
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
        const hay = `${p.name} ${p.sku || ""} ${p.category || ""} ${p.selling_unit} ${p.contents_description || ""} ${p.description || ""}`.toLowerCase();
        if (!hay.includes(search.toLowerCase().trim())) return false;
      }
      return true;
    });
  }, [products, typeFilter, categoryFilter, search]);

  const validateLine = (item: any, qtyNum: number) => {
    if (!reseller?.id) {
      throw new Error("Approved wholesale reseller profile is required to place wholesale orders.");
    }
    if (reseller.status !== "active") {
      throw new Error(`Your reseller account is currently ${reseller.status}. Contact Business Development for activation.`);
    }
    const fractional = isMeasuredUnit(item.selling_unit, customUnits);
    const check = validateWholesaleQuantity(
      qtyNum,
      Number(item.min_order_qty || 1),
      Number(item.qty_increment || 1),
      fractional
    );
    if (!check.valid) throw new Error(check.error);

    const available = Number(item.available_quantity ?? Math.max(0, Number(item.stock_quantity || 0) - Number(item.reserved_quantity || 0)));
    if (qtyNum > available) {
      throw new Error(`Only ${available} ${item.selling_unit}(s) available right now for ${item.name}.`);
    }
  };

  const addToBasket = () => {
    try {
      const qtyNum = Number(orderQty);
      validateLine(selectedItem, qtyNum);
      setBasket((prev) => {
        const existingIdx = prev.findIndex((b) => b.product.id === selectedItem.id);
        if (existingIdx >= 0) {
          const next = [...prev];
          next[existingIdx] = { product: selectedItem, quantity: qtyNum };
          return next;
        }
        return [...prev, { product: selectedItem, quantity: qtyNum }];
      });
      toast({ title: "Added to Wholesale Order Basket", description: `${qtyNum} ${selectedItem.selling_unit} of ${selectedItem.name}` });
      setSelectedItem(null);
    } catch (e: any) {
      toast({ variant: "destructive", title: "Quantity Check", description: e.message });
    }
  };

  const submitWholesaleOrder = useMutation({
    mutationFn: async (lines: BasketItem[]) => {
      if (!reseller?.id) throw new Error("Approved wholesale reseller profile is required.");
      if (lines.length === 0) throw new Error("Your wholesale basket is empty.");
      for (const line of lines) {
        validateLine(line.product, line.quantity);
      }

      const payloadItems = lines.map((l) => ({
        wholesale_product_id: l.product.id,
        quantity: l.quantity,
      }));

      const { data, error } = await (supabase as any).rpc("place_wholesale_basket_order", {
        p_wholesaler_id: reseller.id,
        p_items: payloadItems,
        p_notes: orderNotes || null,
        p_assigned_staff_name: reseller.assigned_officer_name || "Wholesale & Reseller Sales Officer",
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ["wholesale-catalogue-public"] });
      queryClient.invalidateQueries({ queryKey: ["wholesaler-orders-summary"] });
      queryClient.invalidateQueries({ queryKey: ["wholesaler-orders-list"] });
      setPlacedOrder(order);
      setSelectedItem(null);
      setShowBasket(false);
      setBasket([]);
      setOrderNotes("");
      toast({
        title: "Wholesale Quote / Order Reserved",
        description: `Reference ${order.order_reference} created. Awaiting Operations supply confirmation before bank transfer.`,
      });
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Unable to place order", description: err.message });
    },
  });

  const openOrderDialog = (item: any) => {
    const existing = basket.find((b) => b.product.id === item.id);
    setSelectedItem(item);
    setOrderQty(String(existing?.quantity || item.min_order_qty || 1));
    setOrderNotes("");
  };

  const basketTotal = useMemo(
    () => basket.reduce((sum, b) => sum + Number(b.product.wholesale_price || 0) * b.quantity, 0),
    [basket]
  );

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
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {reseller && (
            <Badge variant={reseller.status === "active" ? "default" : "secondary"}>
              {reseller.business_name} · {reseller.status}
            </Badge>
          )}
          <Button
            variant={basket.length > 0 ? "default" : "outline"}
            onClick={() => setShowBasket(true)}
            className="gap-2"
          >
            <ShoppingCart className="w-4 h-4" />
            Order Basket ({basket.length})
          </Button>
        </div>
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
            const available = Number(item.available_quantity ?? Math.max(0, Number(item.stock_quantity || 0) - Number(item.reserved_quantity || 0)));
            const isBale = item.product_type === "second_hand_bale";
            const inBasket = basket.find((b) => b.product.id === item.id);
            return (
              <Card key={item.id} className="overflow-hidden border-border/60 flex flex-col justify-between hover:border-amber-500/40 transition-colors">
                <div>
                  {item.images?.[0] && (
                    <div className="h-44 w-full bg-muted overflow-hidden">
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
                    {item.description && <p className="text-xs text-muted-foreground line-clamp-2 pt-1">{item.description}</p>}
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <div className="p-3 rounded-xl bg-muted/40 border border-border/50">
                      <p className="text-[10px] uppercase font-bold text-muted-foreground">Price per {item.selling_unit}</p>
                      <p className="text-2xl font-heading font-black text-foreground">
                        MWK {Number(item.wholesale_price || 0).toLocaleString()}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {item.fsc_vat_registered && item.tax_classification === "standard"
                          ? `Incl. ${item.vat_rate_pct ?? 17.5}% VAT (MWK ${Number(item.output_vat_amount || 0).toLocaleString()})`
                          : "Direct wholesale price (No VAT charged)"}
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
                    {reseller?.status !== "active"
                      ? "Approved Resellers Only"
                      : available <= 0
                      ? "Out of Stock"
                      : inBasket
                      ? `Update Qty (${inBasket.quantity} in basket)`
                      : `Order / Add ${item.selling_unit}`}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Single Item Qty / Add to Basket / Quick Order Dialog */}
      <Dialog open={!!selectedItem} onOpenChange={(o) => !o && setSelectedItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Select Wholesale Quantity</DialogTitle>
            <DialogDescription>
              Quantity 1 = 1 <strong>{selectedItem?.selling_unit}</strong>. Stock is reserved on submission while Operations confirms supply before requesting transfer.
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
                <span className="text-xs font-semibold">Line Subtotal</span>
                <span className="text-lg font-heading font-black">
                  MWK {(Number(orderQty || 0) * Number(selectedItem.wholesale_price || 0)).toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={addToBasket} className="gap-1.5">
                  <Plus className="w-4 h-4" /> Add to Basket
                </Button>
                <Button
                  disabled={submitWholesaleOrder.isPending}
                  onClick={() => submitWholesaleOrder.mutate([{ product: selectedItem, quantity: Number(orderQty) }])}
                >
                  {submitWholesaleOrder.isPending ? "Submitting..." : "Submit Single Order"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Multi-Item Basket Dialog */}
      <Dialog open={showBasket} onOpenChange={setShowBasket}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading">Wholesale Order Basket</DialogTitle>
            <DialogDescription>
              Combine multiple brand-new lines and sealed bales under one unified Wholesale Order Reference.
            </DialogDescription>
          </DialogHeader>
          {basket.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No items added yet.</p>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {basket.map((b) => (
                  <div key={b.product.id} className="flex items-center justify-between p-3 rounded-xl border bg-muted/20 text-xs">
                    <div>
                      <p className="font-bold text-sm">{b.product.name}</p>
                      <p className="text-muted-foreground">
                        {b.quantity} {b.product.selling_unit} × MWK {Number(b.product.wholesale_price).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">MWK {(b.quantity * Number(b.product.wholesale_price)).toLocaleString()}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        onClick={() => setBasket((prev) => prev.filter((item) => item.product.id !== b.product.id))}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <Input
                placeholder="Order notes / depot pickup or courier instructions..."
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
              />
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-between">
                <span className="text-xs font-bold">Total Wholesale Quote</span>
                <span className="text-xl font-heading font-black">MWK {basketTotal.toLocaleString()}</span>
              </div>
              <Button
                className="w-full"
                disabled={submitWholesaleOrder.isPending}
                onClick={() => submitWholesaleOrder.mutate(basket)}
              >
                {submitWholesaleOrder.isPending ? "Submitting Consolidated Order..." : "Submit Wholesale Quote / Order"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Order Reserved / Supply Confirmation Notice Dialog */}
      <Dialog open={!!placedOrder} onOpenChange={(o) => !o && setPlacedOrder(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading flex items-center gap-2 text-emerald-600">
              <CheckCircle2 className="w-5 h-5" /> Wholesale Order Reserved
            </DialogTitle>
            <DialogDescription>
              Stock is reserved. Operations will verify physical/supplier availability before requesting your bank transfer to protect your funds.
            </DialogDescription>
          </DialogHeader>
          {placedOrder && (
            <div className="space-y-4 text-sm">
              <div className="p-4 rounded-xl bg-muted/50 border space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Order Reference</span>
                  <span className="font-mono font-black text-primary">{placedOrder.order_reference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Quoted Total</span>
                  <span className="font-black">MWK {Number(placedOrder.total).toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Supply Status</span>
                  <Badge variant="secondary">
                    {placedOrder.supply_confirmed ? "Confirmed — Ready for Transfer" : "Pending Operations Supply Check"}
                  </Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Quote Expiry</span>
                  <span>{placedOrder.quote_expires_at ? new Date(placedOrder.quote_expires_at).toLocaleString() : "48h"}</span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <Building2 className="w-4 h-4" /> FSC Bank Transfer Reference Guide
                </p>
                <p>Bank: <strong>{bankInfo.fsc_bank_name || "National Bank of Malawi"}</strong></p>
                <p>Account Name: <strong>{bankInfo.fsc_bank_account_name || "Forgiven Shopping Centre"}</strong></p>
                <p>Account Number: <strong className="font-mono">{bankInfo.fsc_bank_account_number || "Confirm with Finance"}</strong></p>
                <p>Branch: <strong>{bankInfo.fsc_bank_branch || "Lilongwe / City Centre"}</strong></p>
              </div>

              <div className="text-xs text-muted-foreground flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Visit <strong>My Wholesale Orders</strong> once Operations confirms supply to submit your bank transfer proof. Finance must confirm receipt before packing begins.
                </span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
