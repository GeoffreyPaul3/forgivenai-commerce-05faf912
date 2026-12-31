import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Upload, Banknote, AlertTriangle, CheckCircle2, Clock, FileCheck, Loader2, FileText, Printer, ShieldCheck } from "lucide-react";
import { useWholesalerProfile, useFscBankSettings } from "./WholesalerDashboard";

export default function WholesalerOrdersPage({ defaultTab = "orders" }: { defaultTab?: "orders" | "claims" }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: reseller } = useWholesalerProfile();
  const { data: bankInfo = {} } = useFscBankSettings();

  const [tab, setTab] = useState<string>(defaultTab);
  const [proofOrder, setProofOrder] = useState<any>(null);
  const [claimOrder, setClaimOrder] = useState<any>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<any>(null);

  const [bankRef, setBankRef] = useState("");
  const [bankName, setBankName] = useState("");
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [amountSubmitted, setAmountSubmitted] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);

  const [claimType, setClaimType] = useState<string>("shortage");
  const [claimQty, setClaimQty] = useState<string>("1");
  const [claimAmt, setClaimAmt] = useState<string>("0");
  const [claimDesc, setClaimDesc] = useState("");
  const [claimEvidenceUrl, setClaimEvidenceUrl] = useState("");

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["wholesaler-orders-list", reseller?.id],
    enabled: !!reseller?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("orders")
        .select("*")
        .eq("order_type", "wholesale")
        .eq("wholesaler_id", reseller.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: receipts = [] } = useQuery({
    queryKey: ["wholesaler-my-receipts", reseller?.id],
    enabled: !!reseller?.id,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("wholesale_bank_receipts")
        .select("*")
        .eq("wholesaler_id", reseller.id)
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  const { data: claims = [] } = useQuery({
    queryKey: ["wholesaler-my-claims", reseller?.id],
    enabled: !!reseller?.id,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("wholesale_claims")
        .select("*")
        .eq("wholesaler_id", reseller.id)
        .order("created_at", { ascending: false });
      return data || [];
    },
  });

  const uploadProofFile = async (file: File, folder: string, setter: (url: string) => void) => {
    try {
      setUploading(true);
      const ext = file.name.split(".").pop() || "png";
      const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from("wholesale-proofs").upload(path, file);
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from("wholesale-proofs").getPublicUrl(path);
      setter(publicUrl);
      toast({ title: "Proof file uploaded" });
    } catch (e: any) {
      toast({ variant: "destructive", title: "Upload failed", description: e.message });
    } finally {
      setUploading(false);
    }
  };

  const submitBankProof = useMutation({
    mutationFn: async () => {
      if (!proofOrder || !reseller) throw new Error("Missing order");
      if (!bankRef.trim()) throw new Error("Bank transfer reference number is required.");
      const amt = Number(amountSubmitted);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error("Submitted transfer amount must be greater than zero.");

      const { data: { user } } = await supabase.auth.getUser();
      const { error: recErr } = await (supabase as any).from("wholesale_bank_receipts").insert({
        order_id: proofOrder.id,
        wholesaler_id: reseller.id,
        bank_reference: bankRef.trim(),
        bank_name: bankName.trim() || bankInfo.fsc_bank_name || "Bank Transfer",
        transfer_date: transferDate,
        amount_expected: Number(proofOrder.total || 0),
        amount_submitted: amt,
        proof_url: proofUrl || null,
        status: "pending_verification",
        submitted_by: user?.id || null,
      });
      if (recErr) {
        if (recErr.code === "23505") {
          throw new Error("Duplicate bank receipt reference detected. This transfer reference has already been submitted.");
        }
        throw recErr;
      }

      const { error: ordErr } = await (supabase as any)
        .from("orders")
        .update({ payment_status: "pending_verification", payment_reference: bankRef.trim() })
        .eq("id", proofOrder.id);
      if (ordErr) throw ordErr;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["wholesaler-orders-list"] });
      queryClient.invalidateQueries({ queryKey: ["wholesaler-my-receipts"] });
      setProofOrder(null);
      setBankRef("");
      setProofUrl("");
      toast({
        title: "Bank proof submitted",
        description: "Status is Pending Verification until Finance independently confirms funds received.",
      });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Proof rejected", description: e.message }),
  });

  const submitClaim = useMutation({
    mutationFn: async () => {
      if (!claimOrder || !reseller) throw new Error("Missing order");
      if (!claimDesc.trim()) throw new Error("Please describe the shortage, defect, or seal issue.");
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await (supabase as any).from("wholesale_claims").insert({
        order_id: claimOrder.id,
        wholesaler_id: reseller.id,
        claim_type: claimType,
        description: claimDesc.trim(),
        claimed_qty: Number(claimQty || 0),
        claimed_amount: Number(claimAmt || 0),
        evidence_url: claimEvidenceUrl || null,
        created_by: user?.id || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["wholesaler-my-claims"] });
      setClaimOrder(null);
      setClaimDesc("");
      setClaimEvidenceUrl("");
      toast({ title: "Claim submitted", description: "Business Development & Operations will inspect and respond." });
    },
    onError: (e: any) => toast({ variant: "destructive", title: "Claim failed", description: e.message }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-2xl font-bold">My Wholesale Orders &amp; Bank Proofs</h2>
        <p className="text-sm text-muted-foreground font-body">
          Upload direct bank transfer proof and track independent Finance confirmation &amp; warehouse packing release.
        </p>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <TabsList>
          <TabsTrigger value="orders">Wholesale Orders ({orders.length})</TabsTrigger>
          <TabsTrigger value="claims">Claims &amp; Credit Notes ({claims.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="orders" className="space-y-4">
          {isLoading ? (
            <div className="h-32 rounded-xl border bg-card animate-pulse" />
          ) : orders.length === 0 ? (
            <Card className="p-10 text-center text-muted-foreground">No wholesale orders placed yet.</Card>
          ) : (
            orders.map((o: any) => {
              const orderReceipts = receipts.filter((r: any) => r.order_id === o.id);
              const expired = o.quote_expires_at && new Date(o.quote_expires_at) < new Date() && o.payment_status !== "paid";
              return (
                <Card key={o.id} className="border-border/60">
                  <CardContent className="p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-sm text-primary">{o.order_reference}</span>
                          <Badge variant="outline">Wholesale / Reseller</Badge>
                          <Badge variant="secondary">
                            {o.wholesale_product_type === "second_hand_bale" ? "Second-Hand Bale" : "Brand-New Stock"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {o.wholesale_quantity} {o.selling_unit} · Assigned: {o.assigned_staff_name || "Wholesale Desk"} ·{" "}
                          {new Date(o.created_at).toLocaleString()}
                        </p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-lg font-heading font-black">MWK {Number(o.total || 0).toLocaleString()}</p>
                        <div className="flex flex-wrap gap-1.5 sm:justify-end mt-1">
                          <Badge
                            variant="outline"
                            className={
                              o.payment_status === "paid"
                                ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                                : o.payment_status === "pending_verification"
                                ? "bg-blue-500/10 text-blue-700 border-blue-500/20"
                                : o.payment_status === "underpaid" || o.payment_status === "unmatched"
                                ? "bg-red-500/10 text-red-700 border-red-500/20"
                                : "bg-amber-500/10 text-amber-700 border-amber-500/20"
                            }
                          >
                            Payment: {(o.payment_status || "pending").replace("_", " ")}
                          </Badge>
                          <Badge variant="outline" className="capitalize">
                            Fulfilment: {o.packing_released ? "Packing Released" : o.status}
                          </Badge>
                        </div>
                      </div>
                    </div>

                    {expired && (
                      <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-700 flex items-center gap-2">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>Quote reservation expired. Contact your Wholesale &amp; Reseller Sales Officer before transferring funds.</span>
                      </div>
                    )}

                    {!o.supply_confirmed && o.status !== "cancelled" && (
                      <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-xs text-blue-800 dark:text-blue-300 flex items-center gap-2">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>Awaiting Operations / Sales Desk confirmation of stock supply before payment transfer is requested.</span>
                      </div>
                    )}

                    {Array.isArray(o.items) && o.items.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {o.items.map((it: any, idx: number) => (
                          <div key={idx} className="p-2 rounded-lg bg-muted/20 border border-border/40 flex justify-between">
                            <span>{it.name} ({it.quantity} {it.selling_unit})</span>
                            <span className="font-semibold">MWK {(Number(it.price || 0) * Number(it.quantity || 0)).toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {orderReceipts.length > 0 && (
                      <div className="p-3 rounded-xl bg-muted/40 border text-xs space-y-1">
                        <p className="font-bold flex items-center gap-1.5">
                          <FileCheck className="w-3.5 h-3.5 text-primary" /> Submitted Bank Proof
                        </p>
                        {orderReceipts.map((r: any) => (
                          <div key={r.id} className="flex flex-wrap justify-between gap-2 text-muted-foreground">
                            <span>Ref: <strong className="text-foreground font-mono">{r.bank_reference}</strong> ({r.bank_name})</span>
                            <span>Amount: <strong>MWK {Number(r.amount_submitted).toLocaleString()}</strong> · Status: <strong className="capitalize">{r.status.replace("_", " ")}</strong></span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="sm" variant="outline" onClick={() => setInvoiceOrder(o)} className="gap-1.5">
                        <FileText className="w-4 h-4" /> View Summary / Invoice
                      </Button>
                      {o.supply_confirmed && o.payment_status !== "paid" && o.status !== "cancelled" && !expired && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setProofOrder(o);
                            setAmountSubmitted(String(o.total || ""));
                            setBankName(bankInfo.fsc_bank_name || "");
                          }}
                          className="gap-1.5"
                        >
                          <Banknote className="w-4 h-4" /> Upload Bank Proof
                        </Button>
                      )}
                      {["paid", "processing", "shipped", "delivered"].includes(o.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setClaimOrder(o);
                            setClaimQty("1");
                            setClaimAmt("0");
                          }}
                          className="gap-1.5"
                        >
                          <AlertTriangle className="w-4 h-4" /> Submit Claim / Return
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="claims" className="space-y-4">
          {claims.length === 0 ? (
            <Card className="p-10 text-center text-muted-foreground">
              No wholesale claims, shortages, or damaged seal reports recorded.
            </Card>
          ) : (
            claims.map((c: any) => (
              <Card key={c.id} className="border-border/60">
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="capitalize">{c.claim_type.replace("_", " ")}</Badge>
                      <Badge className="capitalize">{c.status}</Badge>
                      {c.credit_note_number && (
                        <Badge className="bg-emerald-500/10 text-emerald-700 border-emerald-500/20">
                          CN: {c.credit_note_number} (MWK {Number(c.credit_note_amount || 0).toLocaleString()})
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium">{c.description}</p>
                    {c.resolution_notes && <p className="text-xs text-muted-foreground">Resolution: {c.resolution_notes}</p>}
                  </div>
                  <div className="text-xs text-muted-foreground shrink-0">
                    {new Date(c.created_at).toLocaleDateString()}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>
      </Tabs>

      {/* Bank Transfer Proof Dialog */}
      <Dialog open={!!proofOrder} onOpenChange={(o) => !o && setProofOrder(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Upload Bank Transfer Proof</DialogTitle>
            <DialogDescription>
              Order Ref: <strong>{proofOrder?.order_reference}</strong> · Expected: <strong>MWK {Number(proofOrder?.total || 0).toLocaleString()}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Bank Transaction Reference *</label>
              <Input value={bankRef} onChange={(e) => setBankRef(e.target.value)} placeholder="e.g. NBM-20261225-9941" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Bank Name</label>
                <Input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="National Bank / Standard Bank" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Transfer Date</label>
                <Input type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Amount Transferred (MWK) *</label>
              <Input type="number" value={amountSubmitted} onChange={(e) => setAmountSubmitted(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Upload Receipt Screenshot / Slip</label>
              <label className="flex items-center justify-center gap-2 border-2 border-dashed rounded-xl p-4 cursor-pointer hover:bg-muted/30 text-xs">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{proofUrl ? "Proof uploaded ✓ (click to replace)" : "Select image or PDF slip"}</span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && proofOrder) uploadProofFile(f, `receipts/${proofOrder.id}`, setProofUrl);
                  }}
                />
              </label>
            </div>
            <Button className="w-full" disabled={submitBankProof.isPending || uploading} onClick={() => submitBankProof.mutate()}>
              {submitBankProof.isPending ? "Submitting..." : "Submit for Finance Verification"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Claim Dialog */}
      <Dialog open={!!claimOrder} onOpenChange={(o) => !o && setClaimOrder(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Submit Wholesale Claim / Return</DialogTitle>
            <DialogDescription>Order Reference: {claimOrder?.order_reference}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Issue Type</label>
              <Select value={claimType} onValueChange={setClaimType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="shortage">Quantity Shortage</SelectItem>
                  <SelectItem value="wrong_goods">Wrong Goods Delivered</SelectItem>
                  <SelectItem value="damaged_seal">Damaged Bale / Package Seal</SelectItem>
                  <SelectItem value="supplier_defect">Supplier Defect</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Affected Qty</label>
                <Input type="number" step="0.1" value={claimQty} onChange={(e) => setClaimQty(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Claimed Value (MWK)</label>
                <Input type="number" value={claimAmt} onChange={(e) => setClaimAmt(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Description &amp; Evidence Details *</label>
              <Textarea value={claimDesc} onChange={(e) => setClaimDesc(e.target.value)} rows={3} placeholder="Explain the discrepancy or seal damage..." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Photo Evidence (Optional)</label>
              <label className="flex items-center justify-center gap-2 border-2 border-dashed rounded-xl p-3 cursor-pointer hover:bg-muted/30 text-xs">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{claimEvidenceUrl ? "Evidence uploaded ✓" : "Upload photo evidence"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && claimOrder) uploadProofFile(f, `claims/${claimOrder.id}`, setClaimEvidenceUrl);
                  }}
                />
              </label>
            </div>
            <Button className="w-full" disabled={submitClaim.isPending || uploading} onClick={() => submitClaim.mutate()}>
              {submitClaim.isPending ? "Submitting..." : "Submit Wholesale Claim"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Compliant Commercial Summary / Invoice Modal (VAT-01 Unregistered Safe) */}
      <Dialog open={!!invoiceOrder} onOpenChange={(o) => !o && setInvoiceOrder(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading flex items-center justify-between">
              <span>{invoiceOrder?.vat_registered_snapshot && Number(invoiceOrder?.output_vat_liability || 0) > 0 ? "Tax Invoice / Summary" : "Wholesale Commercial Summary"}</span>
            </DialogTitle>
            <DialogDescription>
              Ref: <strong>{invoiceOrder?.order_reference}</strong> · Reseller: <strong>{invoiceOrder?.reseller_name || invoiceOrder?.customer_name}</strong>
            </DialogDescription>
          </DialogHeader>
          {invoiceOrder && (
            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-xl border bg-muted/20 space-y-1.5">
                {(Array.isArray(invoiceOrder.items) ? invoiceOrder.items : []).map((it: any, i: number) => (
                  <div key={i} className="flex justify-between">
                    <span>{it.name} — {it.quantity} {it.selling_unit} × MWK {Number(it.price || 0).toLocaleString()}</span>
                    <span className="font-bold">MWK {(Number(it.quantity || 0) * Number(it.price || 0)).toLocaleString()}</span>
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-xl border space-y-1">
                {invoiceOrder.vat_registered_snapshot && Number(invoiceOrder.output_vat_liability || 0) > 0 ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Subtotal (Excl. VAT)</span>
                      <span>MWK {Math.max(0, Number(invoiceOrder.total || 0) - Number(invoiceOrder.output_vat_liability || 0)).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Output VAT</span>
                      <span>MWK {Number(invoiceOrder.output_vat_liability || 0).toLocaleString()}</span>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pb-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Supplier VAT Unregistered / Non-VAT Invoice — no output VAT presented or charged.
                  </p>
                )}
                <div className="flex justify-between text-sm font-black border-t pt-1.5">
                  <span>Total Payable</span>
                  <span>MWK {Number(invoiceOrder.total || 0).toLocaleString()}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-1">
                <p className="font-bold">Direct Bank Transfer Instructions</p>
                <p>{bankInfo.fsc_bank_name} · Acct: <strong>{bankInfo.fsc_bank_account_name}</strong></p>
                <p>Account #: <strong className="font-mono">{bankInfo.fsc_bank_account_number}</strong> · Branch: {bankInfo.fsc_bank_branch}</p>
              </div>

              <Button variant="outline" className="w-full gap-2" onClick={() => window.print()}>
                <Printer className="w-4 h-4" /> Print Wholesale Summary
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
