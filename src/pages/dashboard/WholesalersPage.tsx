import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useEnterpriseRBAC } from "@/hooks/useEnterpriseRBAC";
import { WholesaleProductFormDialog } from "@/components/wholesale/WholesaleProductFormDialog";
import { buildWholesaleMeasurementReport } from "@/services/wholesale/wholesalePricingEngine";
import {
  Boxes, Plus, Search, ShieldCheck, Banknote, PackageCheck,
  AlertTriangle, BarChart3, CheckCircle2, XCircle, Building2, UserCheck, Clock, FileText, Pencil,
} from "lucide-react";

export default function WholesalersPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { hasPermission, isAdmin } = useEnterpriseRBAC();

  const canManageCatalog = isAdmin || hasPermission("all.manage") || hasPermission("wholesale.manage");
  const canApproveResellers = isAdmin || hasPermission("all.manage") || hasPermission("wholesale.approve_reseller") || hasPermission("vendors.approve");
  const canVerifyFinance = isAdmin || hasPermission("all.manage") || hasPermission("wholesale.verify_payment") || hasPermission("payments.approve");
  const canConfirmStock = isAdmin || hasPermission("all.manage") || hasPermission("wholesale.manage_stock") || hasPermission("inventory.edit");
  const canApproveClaims = isAdmin || hasPermission("all.manage") || hasPermission("wholesale.approve_claims");

  const [activeTab, setActiveTab] = useState("resellers");
  const [search, setSearch] = useState("");
  const [showAddReseller, setShowAddReseller] = useState(false);
  const [showProductDialog, setShowProductDialog] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any>(null);
  const [verifyTarget, setVerifyTarget] = useState<any>(null);
  const [verifyAmount, setVerifyAmount] = useState("");
  const [verifyNotes, setVerifyNotes] = useState("");
  const [releaseOrder, setReleaseOrder] = useState<any>(null);
  const [handlingCostInput, setHandlingCostInput] = useState("0");
  const [resolveClaim, setResolveClaim] = useState<any>(null);
  const [claimRemedy, setClaimRemedy] = useState("credit_note");
  const [claimCnNum, setClaimCnNum] = useState("");
  const [claimCnAmt, setClaimCnAmt] = useState("");
  const [claimInspected, setClaimInspected] = useState(false);
  const [claimResaleOk, setClaimResaleOk] = useState(false);
  const [claimNotes, setClaimNotes] = useState("");
  const [matchReceipt, setMatchReceipt] = useState<any>(null);
  const [matchOrderId, setMatchOrderId] = useState<string>("");
  const [showUnmatchedModal, setShowUnmatchedModal] = useState(false);
  const [unmatchedRef, setUnmatchedRef] = useState("");
  const [unmatchedBank, setUnmatchedBank] = useState("National Bank of Malawi");
  const [unmatchedAmt, setUnmatchedAmt] = useState("");
  const [unmatchedNotes, setUnmatchedNotes] = useState("");
  const [editReseller, setEditReseller] = useState<any>(null);

  // New Reseller creation form
  const [resellerForm, setResellerForm] = useState({
    business_name: "",
    contact_person: "",
    email: "",
    password: "",
    phone: "",
    address: "",
    reseller_type: "reseller",
    assigned_officer_name: "Wholesale & Reseller Sales Officer",
  });

  const { data: wholesalers = [], isLoading: loadingResellers } = useQuery({
    queryKey: ["admin-wholesalers-list"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("wholesalers")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: products = [], isLoading: loadingProducts } = useQuery({
    queryKey: ["admin-wholesale-products"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("wholesale_products")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: wholesaleOrders = [] } = useQuery({
    queryKey: ["admin-wholesale-orders"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("orders")
        .select("*")
        .eq("order_type", "wholesale")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: bankReceipts = [] } = useQuery({
    queryKey: ["admin-wholesale-receipts"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("wholesale_bank_receipts")
        .select("*, orders(order_reference, reseller_name, total), wholesalers(business_name)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: claims = [] } = useQuery({
    queryKey: ["admin-wholesale-claims"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("wholesale_claims")
        .select("*, orders(order_reference, reseller_name, total)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ["admin-wholesale-audit-logs"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("wholesale_cost_audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(30);
      return data || [];
    },
  });

  const { data: bankSettings, refetch: refetchBankSettings } = useQuery({
    queryKey: ["admin-fsc-bank-settings"],
    queryFn: async () => {
      const { data } = await supabase
        .from("settings")
        .select("key, value")
        .in("key", [
          "fsc_bank_name",
          "fsc_bank_account_name",
          "fsc_bank_account_number",
          "fsc_bank_branch",
        ]);
      const obj: Record<string, string> = {
        fsc_bank_name: "National Bank of Malawi",
        fsc_bank_account_name: "Forgiven Shopping Centre",
        fsc_bank_account_number: "",
        fsc_bank_branch: "",
      };
      for (const r of data || []) obj[r.key] = r.value || "";
      return obj;
    },
  });

  const [bankDraft, setBankDraft] = useState<Record<string, string> | null>(null);
  const currentBank = bankDraft ?? bankSettings ?? {};

  const createReseller = useMutation({
    mutationFn: async (e: React.FormEvent) => {
      e.preventDefault();
      if (!resellerForm.business_name || !resellerForm.phone || !resellerForm.email || !resellerForm.password) {
        throw new Error("Business name, phone, email, and password are required.");
      }
      const { data, error } = await supabase.functions.invoke("admin-create-user", {
        body: {
          email: resellerForm.email,
          password: resellerForm.password,
          full_name: resellerForm.contact_person || resellerForm.business_name,
          role: "wholesaler",
          business_name: resellerForm.business_name,
          phone: resellerForm.phone,
          address: resellerForm.address,
          category: resellerForm.reseller_type,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.user?.id) {
        await (supabase as any)
          .from("wholesalers")
          .update({
            reseller_type: resellerForm.reseller_type,
            assigned_officer_name: resellerForm.assigned_officer_name,
          })
          .eq("user_id", data.user.id);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesalers-list"] });
      setShowAddReseller(false);
      setResellerForm({
        business_name: "",
        contact_person: "",
        email: "",
        password: "",
        phone: "",
        address: "",
        reseller_type: "reseller",
        assigned_officer_name: "Wholesale & Reseller Sales Officer",
      });
      toast({ title: "Wholesaler / Reseller account created" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Creation failed", description: err.message }),
  });

  const updateResellerStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await (supabase as any)
        .from("wholesalers")
        .update({ status, approved_by: user?.id || null, approved_at: status === "active" ? new Date().toISOString() : null })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesalers-list"] });
      toast({ title: "Reseller status updated" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Update failed", description: err.message }),
  });

  const runBankVerification = useMutation({
    mutationFn: async (decision: "verified" | "underpaid" | "overpaid" | "unmatched" | "rejected") => {
      if (!verifyTarget) throw new Error("No receipt selected");
      const { error } = await (supabase as any).rpc("verify_wholesale_bank_receipt", {
        p_receipt_id: verifyTarget.id,
        p_decision: decision,
        p_verified_amount: verifyAmount ? Number(verifyAmount) : null,
        p_notes: verifyNotes || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-receipts"] });
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-orders"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      setVerifyTarget(null);
      toast({ title: "Bank receipt verification recorded" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Verification failed", description: err.message }),
  });

  const releaseToPacking = useMutation({
    mutationFn: async () => {
      if (!releaseOrder) throw new Error("No order selected");
      const { error } = await (supabase as any).rpc("confirm_wholesale_stock_and_release", {
        p_order_id: releaseOrder.id,
        p_confirm_stock: true,
        p_release_packing: releaseOrder.payment_status === "paid",
        p_actual_handling_cost: Number(handlingCostInput || 0),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-products"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      setReleaseOrder(null);
      toast({ title: "Stock confirmed & order updated" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Stock / Packing Action Blocked", description: err.message }),
  });

  const cancelExpiredOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await (supabase as any).rpc("resolve_late_expired_wholesale_order", {
        p_order_id: orderId,
        p_action: "cancel_and_restore",
        p_note: "Expired unpaid quote cancelled & reserved stock restored",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-products"] });
      toast({ title: "Reservation cancelled & stock restored" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Failed to cancel reservation", description: err.message }),
  });

  const confirmSupply = useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await (supabase as any).rpc("confirm_wholesale_supply_and_request_payment", {
        p_order_id: orderId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-orders"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast({ title: "Supply confirmed & Bank Transfer requested" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Supply check failed", description: err.message }),
  });

  const extendExpiredOrder = useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await (supabase as any).rpc("resolve_late_expired_wholesale_order", {
        p_order_id: orderId,
        p_action: "extend_and_reconfirm",
        p_note: "Extended 48h after staff supply re-verification",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-orders"] });
      toast({ title: "Reservation extended 48 hours" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Extension failed", description: err.message }),
  });

  const logUnmatchedTransfer = useMutation({
    mutationFn: async () => {
      if (!unmatchedRef.trim() || Number(unmatchedAmt) <= 0) {
        throw new Error("Bank reference and positive amount are required.");
      }
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await (supabase as any).from("wholesale_bank_receipts").insert({
        bank_reference: unmatchedRef.trim(),
        bank_name: unmatchedBank.trim() || "Bank Transfer",
        transfer_date: new Date().toISOString().slice(0, 10),
        amount_expected: 0,
        amount_submitted: Number(unmatchedAmt),
        amount_verified: Number(unmatchedAmt),
        receipt_classification: "unmatched",
        status: "unmatched",
        submitted_by: user?.id || null,
        finance_notes: unmatchedNotes.trim() || "Logged from bank statement for matching",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-receipts"] });
      setShowUnmatchedModal(false);
      setUnmatchedRef("");
      setUnmatchedAmt("");
      setUnmatchedNotes("");
      toast({ title: "Unmatched bank transfer recorded for Finance reconciliation" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Failed to log transfer", description: err.message }),
  });

  const matchReceiptToOrder = useMutation({
    mutationFn: async () => {
      if (!matchReceipt || !matchOrderId) throw new Error("Select a wholesale order to match.");
      const { error } = await (supabase as any).rpc("match_wholesale_bank_receipt", {
        p_receipt_id: matchReceipt.id,
        p_order_id: matchOrderId,
        p_decision: "verified",
        p_verified_amount: Number(matchReceipt.amount_verified || matchReceipt.amount_submitted),
        p_notes: "Matched & verified by Finance",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-receipts"] });
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-orders"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      setMatchReceipt(null);
      setMatchOrderId("");
      toast({ title: "Bank receipt matched & payment confirmed" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Matching failed", description: err.message }),
  });

  const updateResellerProfile = useMutation({
    mutationFn: async () => {
      if (!editReseller) return;
      const { error } = await (supabase as any)
        .from("wholesalers")
        .update({
          business_name: editReseller.business_name,
          contact_person: editReseller.contact_person,
          phone: editReseller.phone,
          address: editReseller.address,
          reseller_type: editReseller.reseller_type,
          tin_number: editReseller.tin_number,
          assigned_officer_name: editReseller.assigned_officer_name,
          notes: editReseller.notes,
        })
        .eq("id", editReseller.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesalers-list"] });
      setEditReseller(null);
      toast({ title: "Reseller details saved" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Update failed", description: err.message }),
  });

  const saveBankSettings = useMutation({
    mutationFn: async () => {
      const updates = Object.entries(currentBank).map(([key, value]) => ({ key, value: String(value || "") }));
      const { error } = await supabase.from("settings").upsert(updates, { onConflict: "key" });
      if (error) throw error;
      const { data: { user } } = await supabase.auth.getUser();
      await (supabase as any).from("wholesale_cost_audit_logs").insert({
        entity_type: "bank_setting",
        action: "fsc_bank_details_updated",
        old_values: bankSettings,
        new_values: currentBank,
        actor_id: user?.id || null,
        notes: "Updated FSC direct bank transfer details",
      });
    },
    onSuccess: () => {
      setBankDraft(null);
      refetchBankSettings();
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-audit-logs"] });
      toast({ title: "FSC Bank Transfer details saved & audited" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Failed to update bank details", description: err.message }),
  });

  const submitClaimResolution = useMutation({
    mutationFn: async () => {
      if (!resolveClaim) return;
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await (supabase as any)
        .from("wholesale_claims")
        .update({
          remedy_type: claimRemedy,
          credit_note_number: claimCnNum.trim() || null,
          credit_note_amount: claimCnAmt ? Number(claimCnAmt) : 0,
          returned_stock_inspected: claimInspected,
          resale_approved: claimInspected ? claimResaleOk : false,
          status: claimRemedy === "rejected" ? "rejected" : "settled",
          approved_by: user?.id || null,
          approved_at: new Date().toISOString(),
          resolution_notes: claimNotes || null,
        })
        .eq("id", resolveClaim.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-wholesale-claims"] });
      setResolveClaim(null);
      toast({ title: "Wholesale claim updated" });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Claim update failed", description: err.message }),
  });

  const measurementReport = useMemo(
    () => buildWholesaleMeasurementReport(wholesaleOrders, claims),
    [wholesaleOrders, claims]
  );

  const filteredResellers = useMemo(() => {
    const t = search.trim().toLowerCase();
    if (!t) return wholesalers;
    return wholesalers.filter((w: any) =>
      [w.business_name, w.contact_person, w.phone, w.email, w.reseller_type].filter(Boolean).join(" ").toLowerCase().includes(t)
    );
  }, [wholesalers, search]);

  const pendingReceiptsCount = bankReceipts.filter((r: any) => ["pending_verification", "underpaid", "overpaid", "unmatched"].includes(r.status)).length;
  const openClaimsCount = claims.filter((c: any) => c.status === "open" || c.status === "investigating").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-3xl font-bold tracking-tight flex items-center gap-2.5">
            <Boxes className="w-7 h-7 text-amber-600" /> Wholesale &amp; Reseller Operations
          </h2>
          <p className="text-muted-foreground text-sm font-body">
            FSC Wholesale Business Development ownership, Selling Units, Finance Bank Verification, Shared Sales Orders &amp; Separate B2B Reporting.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageCatalog && (
            <Button variant="outline" onClick={() => { setEditingProduct(null); setShowProductDialog(true); }} className="gap-2">
              <Plus className="w-4 h-4" /> Add Wholesale Product
            </Button>
          )}
          {canApproveResellers && (
            <Button onClick={() => setShowAddReseller(true)} className="gap-2">
              <UserCheck className="w-4 h-4" /> Add Reseller
            </Button>
          )}
        </div>
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Active Resellers</p>
            <p className="text-2xl font-heading font-black mt-1">{wholesalers.filter((w: any) => w.status === "active").length}</p>
            <p className="text-xs text-muted-foreground">{wholesalers.filter((w: any) => w.status === "pending").length} pending approval</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Wholesale Catalogue</p>
            <p className="text-2xl font-heading font-black mt-1">{products.filter((p: any) => p.status === "active").length}</p>
            <p className="text-xs text-muted-foreground">{products.length} total configured lines</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Finance Bank Queue</p>
            <p className="text-2xl font-heading font-black mt-1 text-amber-600">{pendingReceiptsCount}</p>
            <p className="text-xs text-muted-foreground">Receipts &amp; payment exceptions</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[10px] uppercase font-bold text-muted-foreground">Open Claims / Returns</p>
            <p className="text-2xl font-heading font-black mt-1">{openClaimsCount}</p>
            <p className="text-xs text-muted-foreground">Credit notes &amp; inspections</p>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <TabsList className="flex flex-wrap h-auto">
            <TabsTrigger value="resellers">Resellers ({wholesalers.length})</TabsTrigger>
            <TabsTrigger value="catalog">Wholesale Catalogue ({products.length})</TabsTrigger>
            <TabsTrigger value="orders">Orders &amp; Stock Release ({wholesaleOrders.length})</TabsTrigger>
            <TabsTrigger value="finance">
              Finance Verification
              {pendingReceiptsCount > 0 && <Badge variant="destructive" className="ml-1.5 h-4 px-1.5 text-[10px]">{pendingReceiptsCount}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="claims">Claims ({claims.length})</TabsTrigger>
            <TabsTrigger value="reports">Brand-New vs Bales P&amp;L</TabsTrigger>
          </TabsList>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search resellers..." className="pl-9" />
          </div>
        </div>

        {/* 1. RESELLERS */}
        <TabsContent value="resellers">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reseller Business</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Sales Officer</TableHead>
                  <TableHead>Orders / Spend</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Controls</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingResellers ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Loading resellers...</TableCell></TableRow>
                ) : filteredResellers.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No wholesaler/reseller accounts yet.</TableCell></TableRow>
                ) : (
                  filteredResellers.map((w: any) => (
                    <TableRow key={w.id}>
                      <TableCell>
                        <p className="font-semibold">{w.business_name}</p>
                        <p className="text-xs text-muted-foreground">{w.address || w.location || "Malawi"}</p>
                      </TableCell>
                      <TableCell><Badge variant="outline" className="capitalize">{(w.reseller_type || "reseller").replace("_", " ")}</Badge></TableCell>
                      <TableCell>
                        <p className="text-sm">{w.contact_person || "—"}</p>
                        <p className="text-xs text-muted-foreground">{w.phone}</p>
                      </TableCell>
                      <TableCell className="text-xs">{w.assigned_officer_name || "Wholesale Officer"}</TableCell>
                      <TableCell className="text-xs">
                        <strong>{w.total_orders || 0}</strong> orders<br />
                        MWK {Number(w.total_spent || 0).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <Badge className={
                          w.status === "active" ? "bg-emerald-500/15 text-emerald-700 border-0" :
                          w.status === "pending" ? "bg-amber-500/15 text-amber-700 border-0" :
                          "bg-red-500/15 text-red-700 border-0"
                        }>{w.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        {canManageCatalog && (
                          <Button size="sm" variant="ghost" onClick={() => setEditReseller({ ...w })}>
                            Edit
                          </Button>
                        )}
                        {canApproveResellers && w.status !== "active" && (
                          <Button size="sm" variant="outline" onClick={() => updateResellerStatus.mutate({ id: w.id, status: "active" })}>
                            Approve
                          </Button>
                        )}
                        {canApproveResellers && w.status === "active" && (
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => updateResellerStatus.mutate({ id: w.id, status: "suspended" })}>
                            Suspend
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* 2. WHOLESALE CATALOGUE */}
        <TabsContent value="catalog">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product &amp; Type</TableHead>
                  <TableHead>Selling Unit</TableHead>
                  <TableHead>Net Cost</TableHead>
                  <TableHead>Wholesale Price</TableHead>
                  <TableHead>MOQ / Inc</TableHead>
                  <TableHead>Supply (Avail / Res)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Edit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingProducts ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-8">Loading catalogue...</TableCell></TableRow>
                ) : products.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-10 text-muted-foreground">Click "Add Wholesale Product" to add Brand-new stock or Second-hand bales.</TableCell></TableRow>
                ) : (
                  products.map((p: any) => {
                    const available = Math.max(0, Number(p.stock_quantity || 0) - Number(p.reserved_quantity || 0));
                    return (
                      <TableRow key={p.id}>
                        <TableCell>
                          <p className="font-semibold">{p.name}</p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <Badge variant="outline" className="text-[10px]">
                              {p.product_type === "second_hand_bale" ? "Second-Hand Bale" : "Brand-New"}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{p.category}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{p.selling_unit}</Badge>
                          {p.contents_per_unit && <p className="text-[10px] text-muted-foreground mt-0.5">{p.contents_per_unit} / unit</p>}
                        </TableCell>
                        <TableCell className="text-xs font-mono">MWK {Number(p.net_acquisition_cost || 0).toLocaleString()}</TableCell>
                        <TableCell>
                          <p className="font-bold">MWK {Number(p.wholesale_price || 0).toLocaleString()}</p>
                          <p className="text-[10px] text-muted-foreground">Markup: MWK {Number(p.realized_markup || 0).toLocaleString()}</p>
                        </TableCell>
                        <TableCell className="text-xs">{p.min_order_qty} / +{p.qty_increment}</TableCell>
                        <TableCell className="text-xs">
                          <span className="font-bold">{available}</span> avail ({p.reserved_quantity || 0} res.)
                        </TableCell>
                        <TableCell><Badge variant="outline" className="capitalize">{p.status}</Badge></TableCell>
                        <TableCell className="text-right">
                          {canManageCatalog && (
                            <Button size="sm" variant="ghost" onClick={() => { setEditingProduct(p); setShowProductDialog(true); }}>
                              <Pencil className="w-4 h-4" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* 3. ORDERS & STOCK RELEASE */}
        <TabsContent value="orders">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reference &amp; Reseller</TableHead>
                  <TableHead>Stream &amp; Qty</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Stock / Packing</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {wholesaleOrders.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">No wholesale orders yet.</TableCell></TableRow>
                ) : (
                  wholesaleOrders.map((o: any) => {
                    const expired = o.quote_expires_at && new Date(o.quote_expires_at) < new Date() && o.payment_status !== "paid";
                    return (
                      <TableRow key={o.id}>
                        <TableCell>
                          <p className="font-mono font-bold text-xs">{o.order_reference}</p>
                          <p className="text-sm font-medium">{o.reseller_name || o.customer_name}</p>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline" className="mb-1">
                            {o.wholesale_product_type === "second_hand_bale" ? "Second-Hand Bale" : "Brand-New"}
                          </Badge>
                          <p>{o.wholesale_quantity} {o.selling_unit}</p>
                        </TableCell>
                        <TableCell className="font-bold">MWK {Number(o.total || 0).toLocaleString()}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="capitalize">{(o.payment_status || "pending").replace("_", " ")}</Badge>
                          {expired && <p className="text-[10px] text-red-600 mt-0.5 flex items-center gap-1"><Clock className="w-3 h-3" /> Quote Expired</p>}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p>Supply: <strong>{o.supply_confirmed ? "Confirmed" : "Pending Check"}</strong></p>
                          <p>Packing: <strong>{o.packing_released ? "Released" : "Held"}</strong></p>
                        </TableCell>
                        <TableCell className="text-xs">{o.assigned_staff_name || "Wholesale Officer"}</TableCell>
                        <TableCell className="text-right space-x-1">
                          {canConfirmStock && !o.supply_confirmed && o.status !== "cancelled" && (
                            <Button
                              size="sm"
                              onClick={() => confirmSupply.mutate(o.id)}
                              disabled={confirmSupply.isPending}
                            >
                              Confirm Supply &amp; Request Pay
                            </Button>
                          )}
                          {canConfirmStock && o.supply_confirmed && !o.packing_released && o.status !== "cancelled" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => { setReleaseOrder(o); setHandlingCostInput(String(o.wholesale_actual_handling_cost || 0)); }}
                            >
                              <PackageCheck className="w-3.5 h-3.5 mr-1" /> Release Packing
                            </Button>
                          )}
                          {expired && o.status !== "cancelled" && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => extendExpiredOrder.mutate(o.id)}>
                                Re-Confirm 48h
                              </Button>
                              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => cancelExpiredOrder.mutate(o.id)}>
                                Expire &amp; Restore
                              </Button>
                            </>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* 4. FINANCE VERIFICATION & FSC BANK SETTINGS */}
        <TabsContent value="finance" className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="font-heading text-base flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-primary" /> Bank Transfer Receipts Verification Queue
                </CardTitle>
                <CardDescription className="text-xs">
                  Independent Finance confirmation required before packing release. Duplicate bank references are automatically blocked.
                </CardDescription>
              </div>
              {canVerifyFinance && (
                <Button size="sm" variant="outline" onClick={() => setShowUnmatchedModal(true)} className="shrink-0">
                  + Log Unmatched Transfer
                </Button>
              )}
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bank Reference</TableHead>
                  <TableHead>Order &amp; Reseller</TableHead>
                  <TableHead>Expected vs Submitted</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Verify</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bankReceipts.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No wholesale bank transfer proofs uploaded yet.</TableCell></TableRow>
                ) : (
                  bankReceipts.map((r: any) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <p className="font-mono font-bold text-xs">{r.bank_reference}</p>
                        <p className="text-xs text-muted-foreground">{r.bank_name} · {r.transfer_date || "—"}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <p className="font-semibold">{r.orders?.order_reference || "Unmatched"}</p>
                        <p className="text-muted-foreground">{r.wholesalers?.business_name || r.orders?.reseller_name}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <p>Exp: MWK {Number(r.amount_expected || 0).toLocaleString()}</p>
                        <p className="font-bold">Sub: MWK {Number(r.amount_submitted || 0).toLocaleString()}</p>
                      </TableCell>
                      <TableCell><Badge variant="outline" className="capitalize">{r.status.replace("_", " ")}</Badge></TableCell>
                      <TableCell className="text-right space-x-2">
                        {r.proof_url && (
                          <Button size="sm" variant="ghost" onClick={() => window.open(r.proof_url, "_blank")}>View Slip</Button>
                        )}
                        {canVerifyFinance && ["pending_verification", "underpaid", "overpaid"].includes(r.status) && (
                          <Button
                            size="sm"
                            variant={r.status === "pending_verification" ? "default" : "outline"}
                            onClick={() => { setVerifyTarget(r); setVerifyAmount(String(r.amount_submitted)); setVerifyNotes(r.finance_notes || ""); }}
                          >
                            {r.status === "pending_verification" ? "Review & Confirm" : "Resolve Exception"}
                          </Button>
                        )}
                        {canVerifyFinance && r.status === "unmatched" && (
                          <Button size="sm" variant="outline" onClick={() => { setMatchReceipt(r); setMatchOrderId(""); }}>
                            Match to Order
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>

          {/* Editable FSC Bank Account Details with Audit Trail */}
          <Card>
            <CardHeader>
              <CardTitle className="font-heading text-base flex items-center gap-2">
                <Building2 className="w-4 h-4 text-amber-600" /> FSC Bank Transfer Account Details
              </CardTitle>
              <CardDescription className="text-xs">
                Displayed to approved resellers on wholesale invoices and orders. Every update is logged in the audit trail.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Input
                placeholder="Bank Name"
                value={currentBank.fsc_bank_name || ""}
                onChange={(e) => setBankDraft({ ...currentBank, fsc_bank_name: e.target.value })}
              />
              <Input
                placeholder="Account Name"
                value={currentBank.fsc_bank_account_name || ""}
                onChange={(e) => setBankDraft({ ...currentBank, fsc_bank_account_name: e.target.value })}
              />
              <Input
                placeholder="Account Number"
                value={currentBank.fsc_bank_account_number || ""}
                onChange={(e) => setBankDraft({ ...currentBank, fsc_bank_account_number: e.target.value })}
              />
              <div className="flex gap-2">
                <Input
                  placeholder="Branch"
                  value={currentBank.fsc_bank_branch || ""}
                  onChange={(e) => setBankDraft({ ...currentBank, fsc_bank_branch: e.target.value })}
                />
                {canVerifyFinance && (
                  <Button onClick={() => saveBankSettings.mutate()} disabled={saveBankSettings.isPending}>Save</Button>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. CLAIMS & CREDIT NOTES */}
        <TabsContent value="claims">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order &amp; Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Claimed</TableHead>
                  <TableHead>Inspection &amp; Remedy</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Resolve</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {claims.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No wholesale claims submitted.</TableCell></TableRow>
                ) : (
                  claims.map((c: any) => (
                    <TableRow key={c.id}>
                      <TableCell className="text-xs">
                        <p className="font-mono font-bold">{c.orders?.order_reference}</p>
                        <Badge variant="outline" className="capitalize mt-0.5">{c.claim_type.replace("_", " ")}</Badge>
                      </TableCell>
                      <TableCell className="text-xs max-w-xs">{c.description}</TableCell>
                      <TableCell className="text-xs">
                        {c.claimed_qty} units · MWK {Number(c.claimed_amount || 0).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-xs">
                        {c.credit_note_number ? `CN ${c.credit_note_number} (MWK ${Number(c.credit_note_amount || 0).toLocaleString()})` : c.remedy_type || "Pending"}
                        <p className="text-[10px] text-muted-foreground">
                          Inspected: {c.returned_stock_inspected ? "Yes" : "No"} · Resale OK: {c.resale_approved ? "Yes" : "No"}
                        </p>
                      </TableCell>
                      <TableCell><Badge variant="outline" className="capitalize">{c.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {canApproveClaims && c.status !== "settled" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setResolveClaim(c);
                              setClaimRemedy(c.remedy_type || "credit_note");
                              setClaimCnNum(c.credit_note_number || `CN-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`);
                              setClaimCnAmt(String(c.claimed_amount || 0));
                              setClaimInspected(Boolean(c.returned_stock_inspected));
                              setClaimResaleOk(Boolean(c.resale_approved));
                              setClaimNotes(c.resolution_notes || "");
                            }}
                          >
                            Resolve
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* 6. SEPARATE BRAND-NEW vs SECOND-HAND BALES REPORTING & AUDIT */}
        <TabsContent value="reports" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {measurementReport.map((line) => (
              <Card key={line.productType} className="border-border/60">
                <CardHeader>
                  <CardTitle className="font-heading text-lg flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-primary" /> {line.label}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Reported separately from retail and separated by wholesale product stream. Supplier principal &amp; VAT are not FSC earnings.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between"><span>Paid / Active Orders</span><strong>{line.orderCount} ({line.totalUnits} units)</strong></div>
                  <div className="flex justify-between"><span>Revenue Excl. VAT</span><strong>MWK {line.revenueExVat.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span>Acquisition Cost (Supplier Payable)</span><strong>MWK {line.acquisitionCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span>FSC Gross Markup</span><strong>MWK {line.fscMarkup.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span>Actual Packaging &amp; Handling Expenses</span><strong>MWK {line.actualPackagingHandling.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span>Settled Claims / Credit Notes</span><strong>- MWK {line.creditNoteAdjustments.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between border-t pt-2 text-base">
                    <span className="font-bold">Remaining FSC Contribution</span>
                    <strong className="text-emerald-600">MWK {line.remainingContribution.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Output VAT Liability Tracked</span>
                    <span>MWK {line.outputVatLiability.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="font-heading text-base flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary" /> Cost, Price &amp; Bank Details Audit Trail
              </CardTitle>
            </CardHeader>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditLogs.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-6 text-muted-foreground">No audit entries yet.</TableCell></TableRow>
                ) : (
                  auditLogs.map((a: any) => (
                    <TableRow key={a.id}>
                      <TableCell className="text-xs font-mono">{new Date(a.created_at).toLocaleString()}</TableCell>
                      <TableCell className="text-xs capitalize">{a.entity_type.replace("_", " ")}</TableCell>
                      <TableCell className="text-xs font-medium">{a.action}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{a.notes || JSON.stringify(a.new_values)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <WholesaleProductFormDialog
        open={showProductDialog}
        onOpenChange={setShowProductDialog}
        editingProduct={editingProduct}
      />

      <Dialog open={showAddReseller} onOpenChange={setShowAddReseller}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading">Add Wholesaler / Reseller Account</DialogTitle>
            <DialogDescription>Creates an approved portal login synced directly to the Wholesalers registry.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => createReseller.mutate(e)} className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Input required placeholder="Business Name *" value={resellerForm.business_name} onChange={(e) => setResellerForm({ ...resellerForm, business_name: e.target.value })} />
              <Input placeholder="Contact Person" value={resellerForm.contact_person} onChange={(e) => setResellerForm({ ...resellerForm, contact_person: e.target.value })} />
              <Input required type="email" placeholder="Login Email *" value={resellerForm.email} onChange={(e) => setResellerForm({ ...resellerForm, email: e.target.value })} />
              <Input required placeholder="Temp Password *" value={resellerForm.password} onChange={(e) => setResellerForm({ ...resellerForm, password: e.target.value })} />
              <Input required placeholder="Phone (+265...) *" value={resellerForm.phone} onChange={(e) => setResellerForm({ ...resellerForm, phone: e.target.value })} />
              <Select value={resellerForm.reseller_type} onValueChange={(v) => setResellerForm({ ...resellerForm, reseller_type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="reseller">Approved Reseller</SelectItem>
                  <SelectItem value="sub_distributor">Sub-Distributor</SelectItem>
                  <SelectItem value="bulk_buyer">Bulk Buyer</SelectItem>
                  <SelectItem value="institutional">Institutional Buyer</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Input placeholder="Business Location / Address" value={resellerForm.address} onChange={(e) => setResellerForm({ ...resellerForm, address: e.target.value })} />
            <Input placeholder="Assigned Sales Officer" value={resellerForm.assigned_officer_name} onChange={(e) => setResellerForm({ ...resellerForm, assigned_officer_name: e.target.value })} />
            <Button type="submit" className="w-full" disabled={createReseller.isPending}>
              {createReseller.isPending ? "Creating..." : "Create Approved Reseller"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Finance Verification Dialog */}
      <Dialog open={!!verifyTarget} onOpenChange={(o) => !o && setVerifyTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Finance Bank Receipt Verification</DialogTitle>
            <DialogDescription>
              Ref: <strong>{verifyTarget?.bank_reference}</strong> · Expected: <strong>MWK {Number(verifyTarget?.amount_expected || 0).toLocaleString()}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <label className="text-xs font-semibold">Confirmed Bank Statement Amount (MWK)</label>
              <Input type="number" value={verifyAmount} onChange={(e) => setVerifyAmount(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold">Finance Reconciliation Notes</label>
              <Input value={verifyNotes} onChange={(e) => setVerifyNotes(e.target.value)} placeholder="Bank statement match ref / variance note" />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button onClick={() => runBankVerification.mutate("verified")} disabled={runBankVerification.isPending} className="gap-1 bg-emerald-600 hover:bg-emerald-700">
                <CheckCircle2 className="w-4 h-4" /> Confirm Paid
              </Button>
              <Button variant="outline" onClick={() => runBankVerification.mutate("underpaid")} disabled={runBankVerification.isPending}>
                Flag Underpaid
              </Button>
              <Button variant="outline" onClick={() => runBankVerification.mutate("overpaid")} disabled={runBankVerification.isPending}>
                Flag Overpaid
              </Button>
              <Button variant="destructive" onClick={() => runBankVerification.mutate("rejected")} disabled={runBankVerification.isPending} className="gap-1">
                <XCircle className="w-4 h-4" /> Reject Proof
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Stock Confirmation & Packing Release Dialog */}
      <Dialog open={!!releaseOrder} onOpenChange={(o) => !o && setReleaseOrder(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Confirm Stock &amp; Release Packing</DialogTitle>
            <DialogDescription>
              Order: <strong>{releaseOrder?.order_reference}</strong> · Payment Status:{" "}
              <strong className="uppercase">{releaseOrder?.payment_status}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            {releaseOrder?.payment_status !== "paid" && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Packing release is blocked until Finance independently verifies full payment.</span>
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-semibold">Actual Packaging &amp; Handling Expenses (MWK)</label>
              <Input type="number" min="0" value={handlingCostInput} onChange={(e) => setHandlingCostInput(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Deducted from retained FSC markup for true wholesale contribution reporting (never billed separately to reseller).</p>
            </div>
            <Button className="w-full" disabled={releaseToPacking.isPending || releaseOrder?.payment_status !== "paid"} onClick={() => releaseToPacking.mutate()}>
              {releaseToPacking.isPending ? "Releasing..." : "Confirm Stock Deducted & Release Packing"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Claim Resolution Dialog */}
      <Dialog open={!!resolveClaim} onOpenChange={(o) => !o && setResolveClaim(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Resolve Wholesale Claim</DialogTitle>
            <DialogDescription>Link remedy &amp; credit note to order {resolveClaim?.orders?.order_reference}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <Select value={claimRemedy} onValueChange={setClaimRemedy}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="credit_note">Issue Credit Note</SelectItem>
                <SelectItem value="replacement">Replacement Stock</SelectItem>
                <SelectItem value="partial_refund">Approved Partial Refund</SelectItem>
                <SelectItem value="rejected">Decline Claim</SelectItem>
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Credit Note #" value={claimCnNum} onChange={(e) => setClaimCnNum(e.target.value)} />
              <Input type="number" placeholder="Credit Amount" value={claimCnAmt} onChange={(e) => setClaimCnAmt(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <Checkbox checked={claimInspected} onCheckedChange={(c) => setClaimInspected(Boolean(c))} />
              <span>Returned stock physically inspected before disposition</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <Checkbox checked={claimResaleOk} disabled={!claimInspected} onCheckedChange={(c) => setClaimResaleOk(Boolean(c))} />
              <span>Approved as fit for resale after inspection</span>
            </label>
            <Input placeholder="Resolution notes..." value={claimNotes} onChange={(e) => setClaimNotes(e.target.value)} />
            <Button className="w-full" disabled={submitClaimResolution.isPending} onClick={() => submitClaimResolution.mutate()}>
              Save Claim Resolution
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Reseller Profile Dialog */}
      <Dialog open={!!editReseller} onOpenChange={(o) => !o && setEditReseller(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading">Edit Reseller Commercial Profile</DialogTitle>
            <DialogDescription>Business Development commercial settings &amp; assigned officer.</DialogDescription>
          </DialogHeader>
          {editReseller && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Business Name" value={editReseller.business_name || ""} onChange={(e) => setEditReseller({ ...editReseller, business_name: e.target.value })} />
                <Input placeholder="Contact Person" value={editReseller.contact_person || ""} onChange={(e) => setEditReseller({ ...editReseller, contact_person: e.target.value })} />
                <Input placeholder="Phone" value={editReseller.phone || ""} onChange={(e) => setEditReseller({ ...editReseller, phone: e.target.value })} />
                <Input placeholder="TIN Number" value={editReseller.tin_number || ""} onChange={(e) => setEditReseller({ ...editReseller, tin_number: e.target.value })} />
              </div>
              <Select value={editReseller.reseller_type || "reseller"} onValueChange={(v) => setEditReseller({ ...editReseller, reseller_type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="reseller">Approved Reseller</SelectItem>
                  <SelectItem value="sub_distributor">Sub-Distributor</SelectItem>
                  <SelectItem value="bulk_buyer">Bulk Buyer</SelectItem>
                  <SelectItem value="institutional">Institutional Buyer</SelectItem>
                </SelectContent>
              </Select>
              <Input placeholder="Address" value={editReseller.address || ""} onChange={(e) => setEditReseller({ ...editReseller, address: e.target.value })} />
              <Input placeholder="Assigned Sales Officer" value={editReseller.assigned_officer_name || ""} onChange={(e) => setEditReseller({ ...editReseller, assigned_officer_name: e.target.value })} />
              <Button className="w-full" disabled={updateResellerProfile.isPending} onClick={() => updateResellerProfile.mutate()}>
                Save Reseller Profile
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Log Unmatched Bank Transfer Modal */}
      <Dialog open={showUnmatchedModal} onOpenChange={setShowUnmatchedModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Log Unmatched Bank Transfer</DialogTitle>
            <DialogDescription>Record an incoming transfer found on bank statements lacking a clear order reference.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <Input placeholder="Bank Statement Reference *" value={unmatchedRef} onChange={(e) => setUnmatchedRef(e.target.value)} />
            <Input placeholder="Bank Name" value={unmatchedBank} onChange={(e) => setUnmatchedBank(e.target.value)} />
            <Input type="number" placeholder="Amount Received (MWK) *" value={unmatchedAmt} onChange={(e) => setUnmatchedAmt(e.target.value)} />
            <Input placeholder="Sender Name / Narrative Notes" value={unmatchedNotes} onChange={(e) => setUnmatchedNotes(e.target.value)} />
            <Button className="w-full" disabled={logUnmatchedTransfer.isPending} onClick={() => logUnmatchedTransfer.mutate()}>
              Save Unmatched Transfer
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Match Unmatched Transfer to Order Modal */}
      <Dialog open={!!matchReceipt} onOpenChange={(o) => !o && setMatchReceipt(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Match Unmatched Transfer to Order</DialogTitle>
            <DialogDescription>
              Ref: <strong>{matchReceipt?.bank_reference}</strong> · Amount: <strong>MWK {Number(matchReceipt?.amount_submitted || 0).toLocaleString()}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <Select value={matchOrderId} onValueChange={setMatchOrderId}>
              <SelectTrigger><SelectValue placeholder="Select Wholesale Order..." /></SelectTrigger>
              <SelectContent>
                {wholesaleOrders
                  .filter((o: any) => o.payment_status !== "paid" && o.status !== "cancelled")
                  .map((o: any) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.order_reference} — {o.reseller_name || o.customer_name} (MWK {Number(o.total).toLocaleString()})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Button className="w-full" disabled={matchReceiptToOrder.isPending || !matchOrderId} onClick={() => matchReceiptToOrder.mutate()}>
              Match &amp; Confirm Payment
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
