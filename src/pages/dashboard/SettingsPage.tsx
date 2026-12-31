import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Settings, RefreshCw, Loader2, Store, Globe, Phone, Banknote, Users, Check, X, Shield, UserCog, Ban, MoreHorizontal, Eye, TrendingUp, UserPlus, BarChart2, Zap } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import StaffPositionsManagement from "@/pages/dashboard/settings/StaffPositionsManagement";

// ─── Financial Policies Panel (Unified Policy V3.0) ─────────────────────────
const DEFAULT_POLICY = {
  commission_rate: 8,
  cac_rate: 15,
  fsc_markup_rate: 15,
  gateway_rate: 3,
  vat_pricing_rate: 17.5,
  vat_turnover_threshold: 50000000,
  packaging_cost: 1000,
  delivery_cost: 0,
  monthly_ordinary_obligations: 0,
  monthly_contribution_target: 0,
  selling_days_per_month: 22,
  wholesale_brand_new_markup_pct: 15,
  wholesale_bale_default_markup: 100000,
  wholesale_bale_markup_min: 50000,
  wholesale_bale_markup_max: 150000,
  wholesale_rounding_increment: 100,
  wholesale_quote_expiry_hours: 48,
};

function FinancialPoliciesPanel() {
  const { toast } = useToast();
  const [policy, setPolicy] = useState<Record<string, number>>(DEFAULT_POLICY);
  const [vatRegistered, setVatRegistered] = useState(false);
  const [policyId, setPolicyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    (async () => {
      setFetching(true);
      const { data } = await supabase
        .from("pricing_policies")
        .select("*")
        .eq("is_active", true)
        .maybeSingle();
      if (data) {
        const d: any = data;
        setPolicyId(d.id);
        setVatRegistered(!!d.vat_registered);
        setPolicy({
          commission_rate: d.commission_rate ?? DEFAULT_POLICY.commission_rate,
          cac_rate: d.cac_rate ?? d.marketing_rate ?? DEFAULT_POLICY.cac_rate,
          fsc_markup_rate: d.fsc_markup_rate ?? DEFAULT_POLICY.fsc_markup_rate,
          gateway_rate: d.gateway_rate ?? DEFAULT_POLICY.gateway_rate,
          vat_pricing_rate: d.vat_pricing_rate ?? d.tax_rate ?? DEFAULT_POLICY.vat_pricing_rate,
          vat_turnover_threshold: d.vat_turnover_threshold ?? DEFAULT_POLICY.vat_turnover_threshold,
          packaging_cost: d.packaging_cost ?? DEFAULT_POLICY.packaging_cost,
          delivery_cost: d.delivery_cost ?? DEFAULT_POLICY.delivery_cost,
          monthly_ordinary_obligations: d.monthly_ordinary_obligations ?? DEFAULT_POLICY.monthly_ordinary_obligations,
          monthly_contribution_target: d.monthly_contribution_target ?? DEFAULT_POLICY.monthly_contribution_target,
          selling_days_per_month: d.selling_days_per_month ?? DEFAULT_POLICY.selling_days_per_month,
          wholesale_brand_new_markup_pct: d.wholesale_brand_new_markup_pct ?? DEFAULT_POLICY.wholesale_brand_new_markup_pct,
          wholesale_bale_default_markup: d.wholesale_bale_default_markup ?? DEFAULT_POLICY.wholesale_bale_default_markup,
          wholesale_bale_markup_min: d.wholesale_bale_markup_min ?? DEFAULT_POLICY.wholesale_bale_markup_min,
          wholesale_bale_markup_max: d.wholesale_bale_markup_max ?? DEFAULT_POLICY.wholesale_bale_markup_max,
          wholesale_rounding_increment: d.wholesale_rounding_increment ?? DEFAULT_POLICY.wholesale_rounding_increment,
          wholesale_quote_expiry_hours: d.wholesale_quote_expiry_hours ?? DEFAULT_POLICY.wholesale_quote_expiry_hours,
        });
      }
      setFetching(false);
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        ...policy,
        policy_version: "3.0",
        marketing_rate: policy.cac_rate,
        tax_rate: policy.vat_pricing_rate,
        vat_registered: vatRegistered,
        operations_cost: 0,
        platform_rate: 0,
        reserve_rate: 0,
        updated_at: new Date().toISOString(),
      };
      if (policyId) {
        const { error } = await supabase
          .from("pricing_policies")
          .update(payload as any)
          .eq("id", policyId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("pricing_policies")
          .insert({ ...payload, name: "FSC Unified Financial Policy V3.0", is_active: true } as any)
          .select()
          .single();
        if (error) throw error;
        if (data) setPolicyId(data.id);
      }
      toast({ title: "Financial policies saved (V3.0)", description: "Unified pricing & allocation rules updated." });
    } catch (e: any) {
      toast({ title: "Save failed", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const fields = [
    { key: "cac_rate",                    label: "CAC Allocation (a)",          unit: "%",   description: "% of acquisition cost ring-fenced for CAC & commissions" },
    { key: "fsc_markup_rate",             label: "FSC Markup (m)",              unit: "%",   description: "% of acquisition cost for FSC contribution (default 15%)" },
    { key: "commission_rate",             label: "Entry Agent Tier (Tier 1)",   unit: "%",   description: "Base tier rate on acquisition cost (8% / 10% / 12% / 15%)" },
    { key: "gateway_rate",                label: "Payment Fund Provision (G)",  unit: "%",   description: "% of final selling price allocated to revolving payment fund" },
    { key: "vat_pricing_rate",            label: "VAT-Ready Allowance (V)",     unit: "%",   description: "17.5% standard-rated pricing allowance (ordinary revenue until registered)" },
    { key: "vat_turnover_threshold",      label: "VAT Turnover Threshold",      unit: "MWK", description: "Annual taxable turnover alert threshold (MWK 50,000,000)" },
    { key: "packaging_cost",              label: "Packaging Fund (K)",          unit: "MWK", description: "Revolving packaging allocation per item (default MWK 1,000)" },
    { key: "delivery_cost",               label: "FSC Delivery Provision (D)",  unit: "MWK", description: "FSC-funded delivery provision per item (default MWK 0)" },
    { key: "monthly_ordinary_obligations",   label: "Monthly Ordinary Obligations", unit: "MWK",  description: "Verified essential monthly operating & debt budget (6x reserve target)" },
    { key: "monthly_contribution_target",    label: "Monthly Contribution Target",  unit: "MWK",  description: "Optional override (0 = auto-derived as obligations ÷ 80%)" },
    { key: "selling_days_per_month",         label: "Selling Days / Month",         unit: "days", description: "Working days used for daily contribution velocity targets" },
    { key: "wholesale_brand_new_markup_pct", label: "Wholesale Brand-New Markup",   unit: "%",    description: "Wholesale Brief v4.1 default FSC markup on brand-new stock (default 15%)" },
    { key: "wholesale_bale_default_markup",  label: "Wholesale Bale Fixed Markup",  unit: "MWK",  description: "Default fixed markup per second-hand bale (e.g. MWK 100,000)" },
    { key: "wholesale_bale_markup_min",      label: "Bale Markup Range Min",        unit: "MWK",  description: "Policy lower bound per bale before exception approval (MWK 50,000)" },
    { key: "wholesale_bale_markup_max",      label: "Bale Markup Range Max",        unit: "MWK",  description: "Policy upper bound per bale before exception approval (MWK 150,000)" },
    { key: "wholesale_rounding_increment",   label: "Wholesale Price Rounding",     unit: "MWK",  description: "Upward wholesale unit rounding increment (default MWK 100)" },
    { key: "wholesale_quote_expiry_hours",   label: "Wholesale Quote Expiry",       unit: "hrs",  description: "Hours before unpaid stock reservation expires (default 48 hrs)" },
  ];

  return (
    <div className="rounded-xl border border-border bg-card p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-gold" /> Unified Financial Policy (V3.0)
          </h3>
          <p className="text-sm text-muted-foreground font-body mt-0.5">
            Live server-authoritative rules read from <code className="text-xs bg-muted px-1 py-0.5 rounded">pricing_policies</code>.
            Stage 1 split: <strong>80% Ordinary / 20% Liquidity (12% Reserve / 5% WC / 3% Debt)</strong>. Stage 2 surplus: <strong>35% Infra / 35% Reinv / 20% Owner / 10% Bonus</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setVatRegistered(v => !v)}
            className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
              vatRegistered
                ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                : "bg-amber-500/10 text-amber-600 border-amber-500/30"
            }`}
          >
            {vatRegistered ? "MRA VAT Registered: ON" : "VAT Unregistered (Ord. Revenue Mode)"}
          </button>
          {policyId ? (
            <Badge variant="outline" className="text-emerald-500 border-emerald-500/30 bg-emerald-500/5 text-xs">Active Policy Loaded</Badge>
          ) : (
            <Badge variant="outline" className="text-amber-500 border-amber-500/30 bg-amber-500/5 text-xs">Using V3.0 Defaults</Badge>
          )}
        </div>
      </div>

      {fetching ? (
        <div className="flex items-center gap-3 text-muted-foreground py-8 justify-center">
          <Loader2 className="w-5 h-5 animate-spin" /> Loading policy from database…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {fields.map(f => (
              <div key={f.key} className="space-y-1.5">
                <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest px-1 flex items-center gap-1">
                  {f.label} <span className="text-primary/60 font-mono">({f.unit})</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step={f.unit === "%" ? "0.1" : f.unit === "days" ? "1" : "100"}
                    min={0}
                    value={policy[f.key]}
                    onChange={e => setPolicy(p => ({ ...p, [f.key]: parseFloat(e.target.value) || 0 }))}
                    className="w-full h-11 rounded-xl bg-background border border-border/60 font-mono font-bold text-sm px-3 pr-14 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40 transition-all"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black text-muted-foreground/50 pointer-events-none">{f.unit}</span>
                </div>
                <p className="text-[10px] text-muted-foreground/60 px-1">{f.description}</p>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border/50">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Zap className="w-3.5 h-3.5 text-primary" />
              Historical paid orders preserve their original policy snapshot
            </div>
            <Button onClick={handleSave} disabled={saving} className="gap-2 h-10 px-5 rounded-xl font-bold text-sm">
              {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</> : <><Check className="w-4 h-4" /> Save V3.0 Policy</>}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

const SettingsPage = () => {

  const { toast } = useToast();
  const [crawlUrl, setCrawlUrl] = useState("https://www.forgivenshoppingcentre.com/");
  const [crawling, setCrawling] = useState(false);
  const [syncLogs, setSyncLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [pendingUsers, setPendingUsers] = useState<any[]>([]);
  const [activeUsers, setActiveUsers] = useState<any[]>([]);
  const [viewingUser, setViewingUser] = useState<any | null>(null);
  const [userStats, setUserStats] = useState<any>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [showAddUser, setShowAddUser] = useState(false);
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [addUserForm, setAddUserForm] = useState({
    email: '',
    full_name: '',
    password: '',
    role: 'vendor'
  });
  const [activePage, setActivePage] = useState(1);
  const itemsPerPage = 8;
  const [brandForm, setBrandForm] = useState({
    name: "Forgiven Shopping Centre",
    currency: "MWK",
    whatsapp: "+265997128899",
    website: "https://www.forgivenshoppingcentre.com",
  });
  
  const [paymentSettings, setPaymentSettings] = useState({
    default_payment_provider: "paychangu",
    paychangu_enabled: "true",
    onekhusa_enabled: "false"
  });
  const [savingPayments, setSavingPayments] = useState(false);

  useEffect(() => {
    fetchUserData();
    fetchPaymentSettings();
  }, []);

  useEffect(() => {
    if (viewingUser) {
      const fetchStats = async () => {
        setLoadingStats(true);
        setUserStats(null);
        if (viewingUser.role === 'agent') {
           const { data } = await supabase.from('agents').select('total_sales, total_commission, commission_rate, referral_code').eq('user_id', viewingUser.id).maybeSingle();
           if (data) setUserStats(data);
        } else if (viewingUser.role === 'vendor') {
           const { data } = await supabase.from('vendors').select('id, score, business_name').eq('user_id', viewingUser.id).maybeSingle();
           if (data) {
             const { count } = await supabase.from('products').select('*', { count: 'exact', head: true }).eq('vendor_id', data.id);
             setUserStats({ ...data, product_count: count || 0 });
           }
        } else if (viewingUser.role === 'wholesaler') {
           const { data } = await (supabase as any).from('wholesalers').select('business_name, reseller_type, total_orders, total_spent, assigned_officer_name').eq('user_id', viewingUser.id).maybeSingle();
           if (data) setUserStats(data);
        }
        setLoadingStats(false);
      };
      fetchStats();
    }
  }, [viewingUser]);

  const fetchUserData = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setCurrentUserId(user.id);
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .single();

        const isUserAdmin = profile?.role === "admin";
        setIsAdmin(isUserAdmin);
        if (isUserAdmin) fetchTeamUsers();
        fetchSyncLogs();
      }
    } catch (error) {
      console.error("Error fetching user data:", error);
    } finally {
      setLoading(false);
    }
  };

  
  const fetchPaymentSettings = async () => {
    const { data } = await supabase.from('settings').select('*').in('key', ['default_payment_provider', 'paychangu_enabled', 'onekhusa_enabled']);
    if (data) {
       const settingsObj: any = { ...paymentSettings };
       data.forEach(item => { settingsObj[item.key] = item.value; });
       setPaymentSettings(settingsObj);
    }
  };

  const handleSavePaymentSettings = async () => {
    setSavingPayments(true);
    const updates = Object.entries(paymentSettings).map(([key, value]) => ({ key, value }));
    const { error } = await supabase.from('settings').upsert(updates, { onConflict: 'key' });
    setSavingPayments(false);
    if (error) {
      toast({ title: "Failed to save settings", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Payment Settings Saved", description: "Your payment routing has been updated." });
    }
  };

  const fetchSyncLogs = async () => {
    const { data } = await supabase.from("sync_logs").select("*").order("created_at", { ascending: false }).limit(5);
    if (data) setSyncLogs(data);
  };

  const fetchTeamUsers = async () => {

    const { data: pendingData, error: pendingError } = await supabase
      .from("profiles")
      .select("*")
      .eq("status", "pending")
      .neq("role", "admin")
      .order("created_at", { ascending: false });

    const { data: activeData, error: activeError } = await supabase
      .from("profiles")
      .select("*")
      .or("status.neq.pending,role.eq.admin")
      .order("created_at", { ascending: false });

    if (pendingError || activeError) {
      toast({ title: "Error", description: "Failed to fetch team data", variant: "destructive" });
    } else {
      setPendingUsers(pendingData || []);
      setActiveUsers(activeData || []);
    }
  };


  const handleApprove = async (userId: string, role: "vendor" | "agent" | "wholesaler") => {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles").update({ status: "approved", role: role as any }).eq("id", userId);
    if (error) {
      toast({ title: "Approval failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "User approved", description: `User has been approved as a ${role}.` });
      fetchTeamUsers();
    }
  };

  const handleReject = async (userId: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles").update({ status: "rejected" }).eq("id", userId);
    if (error) {
      toast({ title: "Rejection failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "User rejected", description: "The user's request has been declined." });
      fetchTeamUsers();
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAddingUser(true);
    
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      const response = await fetch(`${supabase['supabaseUrl']}/functions/v1/admin-create-user`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify(addUserForm)
      });
      
      const result = await response.json();
      
      if (!response.ok) throw new Error(result.error || 'Failed to create user');
      
      toast({ title: "Team Member Added", description: `${addUserForm.full_name} has been set up securely.` });
      setShowAddUser(false);
      setAddUserForm({ email: '', full_name: '', password: '', role: 'vendor' });
      
      const { data: { user } } = await supabase.auth.getUser();
      fetchTeamUsers();
    } catch (err: any) {
      toast({ title: "Error creating member", description: err.message, variant: "destructive" });
    } finally {
      setIsAddingUser(false);
    }
  };

  const handleToggleSuspend = async (userId: string, currentStatus: string) => {
    const newStatus = currentStatus === "approved" ? "rejected" : "approved";
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles").update({ status: newStatus }).eq("id", userId);
    if (error) {
      toast({ title: "Update failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: `User ${newStatus === "approved" ? "unsuspended" : "suspended"}` });
      fetchTeamUsers();
    }
  };

  const handleChangeRole = async (userId: string, newRole: "vendor" | "agent" | "wholesaler") => {
    const { error } = await supabase.from("profiles").update({ role: newRole as any }).eq("id", userId);
    if (error) {
      toast({ title: "Role update failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Role updated", description: `User is now a ${newRole}.` });
      fetchTeamUsers();
    }
  };

  const handleCrawl = async () => {
    if (!crawlUrl) return;
    setCrawling(true);
    toast({ title: "Crawl initiated", description: "This may take a minute as we discover and extract product data..." });

    try {
      const { data, error } = await supabase.functions.invoke("sync-catalog", {
        body: { }
      });

      if (error) throw error;
      if (!data.success) throw new Error(data.error || "Sync failed");

      toast({ 
        title: "Crawl complete", 
        description: `Successfully imported/updated ${data.imported} products from your website.` 
      });
      fetchSyncLogs();
    } catch (err: any) {
      console.error("Sync error:", err);
      toast({ 
        title: "Sync failed", 
        description: err.message || "An unexpected error occurred during sync.", 
        variant: "destructive" 
      });
    } finally {
      setCrawling(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 text-gold animate-spin" />
      </div>
    );
  }

  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "general";

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h2 className="font-heading text-2xl font-bold text-foreground tracking-tight">Settings</h2>
        <p className="text-muted-foreground text-sm font-body">Manage your store configuration, staff positions, and RBAC policies.</p>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(val) => {
          const next = new URLSearchParams(searchParams);
          next.set("tab", val);
          setSearchParams(next, { replace: true });
        }}
        className="w-full"
      >
        <TabsList className="w-full mb-8 flex flex-wrap">
              <TabsTrigger value="general" className="flex-1 gap-2">
                <Settings className="w-4 h-4" /> General
              </TabsTrigger>
              <TabsTrigger value="payments" className="flex-1 gap-2">
                <Banknote className="w-4 h-4" /> Payments
              </TabsTrigger>
              <TabsTrigger value="team" className="flex-1 gap-2">
                <Users className="w-4 h-4" /> Team Management
                {isAdmin && pendingUsers.length > 0 && (
                  <Badge variant="destructive" className="ml-1 h-5 w-5 flex items-center justify-center p-0 text-[10px]">
                    {pendingUsers.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="rbac" className="flex-1 gap-2">
                <Shield className="w-4 h-4 text-primary" /> Staff Positions & RBAC
              </TabsTrigger>
              <TabsTrigger value="financial" className="flex-1 gap-2">
                <BarChart2 className="w-4 h-4" /> Financial Policies
              </TabsTrigger>
            </TabsList>

            <TabsContent value="rbac" className="space-y-6">
              <StaffPositionsManagement />
            </TabsContent>

        <TabsContent value="general" className="space-y-6">
          {/* Website Sync */}
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                  <RefreshCw className="w-5 h-5 text-gold" /> Real-Time Inventory Sync
                </h3>
                <p className="text-sm text-muted-foreground font-body">Pulls live stock quantities, variants, and product updates via API.</p>
              </div>
              <Badge variant="outline" className="text-emerald-500 border-emerald-500/20 bg-emerald-500/10 gap-1.5 py-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Auto-sync active: every 5 min
              </Badge>
            </div>
            
            <div className="flex gap-2">
              <Input value={crawlUrl} onChange={e => setCrawlUrl(e.target.value)} className="flex-1" />
              <Button onClick={handleCrawl} disabled={crawling} className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90">
                {crawling ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                Force Sync Now
              </Button>
            </div>

            {syncLogs.length > 0 && (
              <div className="mt-4 border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Products</TableHead>
                      <TableHead>Duration</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {syncLogs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="text-sm">
                          {new Date(log.created_at).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          <Badge variant={log.status === 'success' ? 'default' : 'destructive'} className={log.status === 'success' ? 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20' : ''}>
                            {log.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          {log.products_synced || 0} synced ({log.new_products_count || 0} new, {log.updated_products_count || 0} updated)
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {log.duration_ms ? `${(log.duration_ms / 1000).toFixed(1)}s` : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          {/* Brand Settings */}
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
              <Store className="w-5 h-5 text-gold" /> Brand Information
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground font-body flex items-center gap-1.5">
                  <Store className="w-3 h-3" /> Brand Name
                </label>
                <Input value={brandForm.name} onChange={e => setBrandForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground font-body flex items-center gap-1.5">
                  <Banknote className="w-3 h-3" /> Currency
                </label>
                <Input value={brandForm.currency} onChange={e => setBrandForm(f => ({ ...f, currency: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground font-body flex items-center gap-1.5">
                  <Phone className="w-3 h-3" /> WhatsApp Number
                </label>
                <Input value={brandForm.whatsapp} onChange={e => setBrandForm(f => ({ ...f, whatsapp: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground font-body flex items-center gap-1.5">
                  <Globe className="w-3 h-3" /> Website
                </label>
                <Input value={brandForm.website} onChange={e => setBrandForm(f => ({ ...f, website: e.target.value }))} />
              </div>
            </div>
            <Button onClick={() => toast({ title: "Settings saved" })}>Save Settings</Button>
          </div>
        </TabsContent>

        <TabsContent value="payments" className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-6 space-y-6">
            <div>
              <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                <Banknote className="w-5 h-5 text-gold" /> Payment Gateways
              </h3>
              <p className="text-sm text-muted-foreground font-body">Configure payment routing and providers.</p>
            </div>

            <div className="space-y-4">
              <div className="grid gap-4">
                <div className="flex items-center justify-between p-4 border border-border rounded-lg bg-surface">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Default Provider</p>
                    <p className="text-xs text-muted-foreground">Select which gateway to use for new checkout sessions.</p>
                  </div>
                  <select 
                    className="p-2 border border-border rounded-md bg-background text-sm"
                    value={paymentSettings.default_payment_provider}
                    onChange={e => setPaymentSettings({...paymentSettings, default_payment_provider: e.target.value})}
                  >
                    <option value="paychangu">PayChangu</option>
                    <option value="onekhusa">OneKhusa</option>
                  </select>
                </div>

                <div className="flex items-center justify-between p-4 border border-border rounded-lg bg-surface">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Enable PayChangu</p>
                    <p className="text-xs text-muted-foreground">Allow payments via PayChangu.</p>
                  </div>
                  <select 
                    className="p-2 border border-border rounded-md bg-background text-sm"
                    value={paymentSettings.paychangu_enabled}
                    onChange={e => setPaymentSettings({...paymentSettings, paychangu_enabled: e.target.value})}
                  >
                    <option value="true">Enabled</option>
                    <option value="false">Disabled</option>
                  </select>
                </div>

                <div className="flex items-center justify-between p-4 border border-border rounded-lg bg-surface">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Enable OneKhusa</p>
                    <p className="text-xs text-muted-foreground">Allow payments via OneKhusa (Enterprise).</p>
                  </div>
                  <select 
                    className="p-2 border border-border rounded-md bg-background text-sm"
                    value={paymentSettings.onekhusa_enabled}
                    onChange={e => setPaymentSettings({...paymentSettings, onekhusa_enabled: e.target.value})}
                  >
                    <option value="true">Enabled</option>
                    <option value="false">Disabled</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 flex justify-end">
                <Button onClick={handleSavePaymentSettings} disabled={savingPayments} className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90">
                  {savingPayments ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Save Payment Settings
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="team" className="space-y-6">
          {!isAdmin ? (
            <div className="text-center py-16 bg-muted/20 rounded-xl border border-dashed border-border">
              <Shield className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
              <p className="text-muted-foreground font-body font-semibold">Admin access required</p>
              <p className="text-sm text-muted-foreground/60 mt-1">Only administrators can manage team members.</p>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card p-6 space-y-6">
              <div>
                <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                  <Shield className="w-5 h-5 text-gold" /> Pending Approvals
                </h3>
                <p className="text-sm text-muted-foreground font-body">Review new user requests and assign their platform roles.</p>
              </div>

              <div className="space-y-4">
                {pendingUsers.length === 0 ? (
                  <div className="text-center py-12 bg-muted/20 rounded-xl border border-dashed border-border">
                    <Users className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
                    <p className="text-muted-foreground font-body">No pending requests at the moment.</p>
                  </div>
                ) : (
                  pendingUsers.map((user) => (
                    <div key={user.id} className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 space-y-3">
                      {/* Header row */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm uppercase shrink-0">
                            {user.full_name?.[0] || user.email?.[0] || "?"}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold font-heading">{user.full_name || "New User"}</p>
                              <Badge variant="outline" className="text-[10px] uppercase font-bold bg-amber-500/10 text-amber-600 border-amber-500/30 px-2 py-0">
                                {user.role || "unassigned"} · pending
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">{user.email || "No email"}</p>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground shrink-0">{new Date(user.created_at).toLocaleDateString()}</p>
                      </div>

                      {/* Extra details */}
                      {(user.phone || user.business_name) && (
                        <div className="flex flex-wrap gap-4 px-1 text-xs text-muted-foreground">
                          {user.phone && (
                            <span>📞 {user.phone}</span>
                          )}
                          {user.business_name && (
                            <span>🏪 {user.business_name}</span>
                          )}
                        </div>
                      )}

                      {/* Action buttons */}
                      <div className="flex gap-2 flex-wrap">
                        <Button
                          onClick={() => handleApprove(user.id, user.role === "agent" ? "agent" : user.role === "wholesaler" ? "wholesaler" : "vendor")}
                          variant="outline"
                          size="sm"
                          className="flex-1 gap-1.5 border-emerald-500/30 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
                        >
                          <Check className="w-3 h-3" />
                          Approve as {user.role === "agent" ? "Agent" : user.role === "wholesaler" ? "Wholesaler" : "Vendor"}
                        </Button>
                        {user.role !== "agent" && (
                          <Button
                            onClick={() => handleApprove(user.id, "agent")}
                            variant="outline"
                            size="sm"
                            className="flex-1 gap-1.5 border-blue-500/30 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                          >
                            <Check className="w-3 h-3" />
                            Approve as Agent
                          </Button>
                        )}
                        {user.role !== "vendor" && (
                          <Button
                            onClick={() => handleApprove(user.id, "vendor")}
                            variant="outline"
                            size="sm"
                            className="flex-1 gap-1.5 border-emerald-500/30 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
                          >
                            <Check className="w-3 h-3" />
                            Approve as Vendor
                          </Button>
                        )}
                        {user.role !== "wholesaler" && (
                          <Button
                            onClick={() => handleApprove(user.id, "wholesaler")}
                            variant="outline"
                            size="sm"
                            className="flex-1 gap-1.5 border-amber-500/30 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                          >
                            <Check className="w-3 h-3" />
                            Approve as Wholesaler
                          </Button>
                        )}
                        <Button
                          onClick={() => handleReject(user.id)}
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:bg-destructive/10 gap-1.5"
                        >
                          <X className="w-3 h-3" /> Decline
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Active Users Section */}
              <div className="mt-8 pt-8 border-t border-border">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <div>
                    <h3 className="font-heading text-lg font-semibold flex items-center gap-2">
                      <Users className="w-5 h-5 text-gold" /> Active Team Members
                    </h3>
                    <p className="text-sm text-muted-foreground font-body">Manage roles and access for existing platform users.</p>
                  </div>
                  <Button 
                    onClick={() => setShowAddUser(true)}
                    className="gap-2 bg-primary text-primary-foreground hover:bg-gold/90 transition-colors shadow-premium sm:w-auto w-full"
                  >
                    <UserPlus className="w-4 h-4" /> Add Team Member
                  </Button>
                </div>
                
                <div className="rounded-md border border-border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>User</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead className="w-[80px] text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeUsers.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="h-32 text-center">
                            <div className="flex flex-col items-center justify-center text-muted-foreground">
                              <UserCog className="w-8 h-8 mb-2 opacity-20" />
                              <p className="font-body text-sm">No team members found.</p>
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : (
                        activeUsers.slice((activePage - 1) * itemsPerPage, activePage * itemsPerPage).map((user) => (
                          <TableRow key={user.id}>
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs uppercase">
                                  {user.full_name?.[0] || user.id[0]}
                                </div>
                                <div className="flex flex-col">
                                  <span className="font-heading text-sm text-foreground">{user.full_name || "New User"}</span>
                                  <span className="text-[10px] text-muted-foreground">{user.email || "No email"}</span>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px] uppercase font-bold tracking-wider bg-transparent border-gold/30 text-gold hover:bg-gold/10 transition-colors">
                                {user.role}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge 
                                variant={user.status === "approved" ? "default" : "destructive"} 
                                className={`text-[10px] uppercase font-bold tracking-wider ${user.status === "approved" ? "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20" : ""}`}
                              >
                                {user.status === "approved" ? "Active" : "Suspended"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground text-xs font-body">
                              {new Date(user.created_at).toLocaleDateString()}
                            </TableCell>
                            <TableCell>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" className="h-8 w-8 p-0 hover:bg-muted focus-visible:ring-1 focus-visible:ring-gold">
                                    <span className="sr-only">Open menu</span>
                                    <MoreHorizontal className="w-4 h-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-[200px] border-border bg-card">
                                  <DropdownMenuItem 
                                    onClick={() => setViewingUser(user)}
                                    className="cursor-pointer font-body text-sm flex items-center py-2"
                                  >
                                    <Eye className="w-4 h-4 mr-2 text-primary" />
                                    View Profile
                                  </DropdownMenuItem>
                                  {user.role !== "vendor" && (
                                    <DropdownMenuItem
                                      onClick={() => handleChangeRole(user.id, "vendor")}
                                      className="cursor-pointer font-body text-sm flex items-center py-2"
                                    >
                                      <UserCog className="w-4 h-4 mr-2 text-gold" />
                                      Switch to Vendor
                                    </DropdownMenuItem>
                                  )}
                                  {user.role !== "agent" && (
                                    <DropdownMenuItem
                                      onClick={() => handleChangeRole(user.id, "agent")}
                                      className="cursor-pointer font-body text-sm flex items-center py-2"
                                    >
                                      <UserCog className="w-4 h-4 mr-2 text-primary" />
                                      Switch to Agent
                                    </DropdownMenuItem>
                                  )}
                                  {user.role !== "wholesaler" && (
                                    <DropdownMenuItem
                                      onClick={() => handleChangeRole(user.id, "wholesaler")}
                                      className="cursor-pointer font-body text-sm flex items-center py-2"
                                    >
                                      <UserCog className="w-4 h-4 mr-2 text-amber-600" />
                                      Switch to Wholesaler
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator className="bg-border" />
                                  <DropdownMenuItem 
                                    onClick={() => handleToggleSuspend(user.id, user.status)}
                                    className={`cursor-pointer font-body text-sm flex items-center py-2 ${
                                      user.status === "approved" 
                                        ? "text-destructive focus:bg-destructive/10 focus:text-destructive" 
                                        : "text-emerald-500 focus:bg-emerald-500/10 focus:text-emerald-500"
                                    }`}
                                  >
                                    <Ban className="w-4 h-4 mr-2" />
                                    {user.status === "approved" ? "Suspend Access" : "Restore Access"}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination Controls */}
                {activeUsers.length > itemsPerPage && (
                  <div className="flex items-center justify-between mt-4 px-2">
                    <div className="text-xs text-muted-foreground font-body">
                      Showing {Math.min(activeUsers.length, (activePage - 1) * itemsPerPage + 1)} to {Math.min(activeUsers.length, activePage * itemsPerPage)} of {activeUsers.length} members
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setActivePage(p => Math.max(1, p - 1))}
                        disabled={activePage === 1}
                        className="h-8 px-3 border-border"
                      >
                        Previous
                      </Button>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: Math.ceil(activeUsers.length / itemsPerPage) }, (_, i) => i + 1).map((page) => (
                          <Button
                            key={page}
                            variant={activePage === page ? "default" : "outline"}
                            size="sm"
                            onClick={() => setActivePage(page)}
                            className={`h-8 w-8 p-0 ${activePage === page ? 'bg-gold hover:bg-gold/90' : 'border-border text-muted-foreground'}`}
                          >
                            {page}
                          </Button>
                        ))}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setActivePage(p => Math.min(Math.ceil(activeUsers.length / itemsPerPage), p + 1))}
                        disabled={activePage >= Math.ceil(activeUsers.length / itemsPerPage)}
                        className="h-8 px-3 border-border"
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="financial" className="space-y-6">
          <FinancialPoliciesPanel />
        </TabsContent>
      </Tabs>

      {/* User Profile View Dialog */}
      <Dialog open={!!viewingUser} onOpenChange={(open) => !open && setViewingUser(null)}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl flex items-center gap-2">
              <UserCog className="w-5 h-5 text-gold" /> User Profile
            </DialogTitle>
            <DialogDescription className="font-body">
              Detailed view of the team member's account.
            </DialogDescription>
          </DialogHeader>
          
          {viewingUser && (
            <div className="space-y-6 py-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xl uppercase border-2 border-gold/20">
                  {viewingUser.full_name?.[0] || viewingUser.id[0]}
                </div>
                <div>
                  <h4 className="font-heading text-lg text-foreground font-semibold">
                    {viewingUser.full_name || "Unknown User"}
                  </h4>
                  <p className="text-sm text-muted-foreground">{viewingUser.email || "No email provided"}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1 p-3 rounded-lg border border-border bg-muted/20">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">System Role</p>
                  <Badge variant="outline" className="bg-transparent border-gold/30 text-gold capitalize tracking-wide text-xs">
                    {viewingUser.role || "N/A"}
                  </Badge>
                </div>
                <div className="space-y-1 p-3 rounded-lg border border-border bg-muted/20">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Account Status</p>
                  <Badge 
                    variant={viewingUser.status === "approved" ? "default" : viewingUser.status === "rejected" ? "destructive" : "secondary"} 
                    className={`capitalize tracking-wide text-xs ${viewingUser.status === "approved" ? "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20" : ""}`}
                  >
                    {viewingUser.status}
                  </Badge>
                </div>
              </div>

              {/* Stats Block */}
              {(viewingUser.role === 'agent' || viewingUser.role === 'vendor' || viewingUser.role === 'wholesaler') && (
                <div className="space-y-3 pt-2">
                  <h5 className="text-sm font-semibold font-heading flex items-center gap-2 text-foreground">
                    <TrendingUp className="w-4 h-4 text-gold" /> Performance Stats
                  </h5>
                  {loadingStats ? (
                    <div className="p-4 border border-border bg-muted/10 rounded-lg flex justify-center items-center">
                      <Loader2 className="w-5 h-5 text-gold animate-spin" />
                    </div>
                  ) : userStats ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {viewingUser.role === 'vendor' && (
                        <>
                           <div className="p-3 bg-muted/20 rounded-lg border border-border shadow-sm">
                             <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Products Sync'd</p>
                             <p className="text-xl font-heading text-foreground">{userStats.product_count}</p>
                           </div>
                           <div className="p-3 bg-muted/20 rounded-lg border border-border shadow-sm">
                             <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Trust Score</p>
                             <p className="text-xl font-heading text-foreground">{userStats.score}%</p>
                           </div>
                        </>
                      )}
                      {viewingUser.role === 'agent' && (
                        <>
                           <div className="p-3 bg-muted/20 rounded-lg border border-border shadow-sm">
                             <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Total Sales</p>
                             <p className="text-xl font-heading text-foreground">MWK {userStats.total_sales?.toLocaleString() || 0}</p>
                           </div>
                           <div className="p-3 bg-muted/20 rounded-lg border border-border shadow-sm">
                             <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Commissions</p>
                             <p className="text-xl font-heading text-emerald-500">MWK {userStats.total_commission?.toLocaleString() || 0}</p>
                           </div>
                        </>
                      )}
                      {viewingUser.role === 'wholesaler' && (
                        <>
                           <div className="p-3 bg-muted/20 rounded-lg border border-border shadow-sm">
                             <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Wholesale Orders</p>
                             <p className="text-xl font-heading text-foreground">{userStats.total_orders || 0}</p>
                           </div>
                           <div className="p-3 bg-muted/20 rounded-lg border border-border shadow-sm">
                             <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">Confirmed Spend</p>
                             <p className="text-xl font-heading text-amber-600">MWK {Number(userStats.total_spent || 0).toLocaleString()}</p>
                           </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="p-4 border border-border bg-muted/10 rounded-lg flex flex-col items-center justify-center text-center">
                      <p className="text-xs text-muted-foreground font-body">Profile setup incomplete. No metrics available yet.</p>
                    </div>
                  )}
                </div>
              )}
              
              <div className="space-y-1 p-3 rounded-lg border border-border bg-muted/20">
                 <p className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Account Creation</p>
                 <p className="text-sm font-body text-foreground">
                    {new Date(viewingUser.created_at).toLocaleString(undefined, {
                       year: 'numeric', month: 'long', day: 'numeric',
                       hour: '2-digit', minute: '2-digit'
                    })}
                 </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      
      {/* Create Team Member Dialog */}
      <Dialog open={showAddUser} onOpenChange={setShowAddUser}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-gold" /> Add Team Member
            </DialogTitle>
            <DialogDescription className="font-body">
              Create a new vendor or agent and share credentials with them. System tables will automatically sync.
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={handleCreateUser} className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm font-medium font-heading">Full Name</label>
              <Input 
                value={addUserForm.full_name}
                onChange={e => setAddUserForm({...addUserForm, full_name: e.target.value})}
                placeholder="e.g. John Doe"
                required
                className="bg-surface border-border"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium font-heading">Email Address</label>
              <Input 
                type="email"
                value={addUserForm.email}
                onChange={e => setAddUserForm({...addUserForm, email: e.target.value})}
                placeholder="agent@example.com"
                required
                className="bg-surface border-border"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium font-heading">Temporary Password</label>
              <Input 
                type="text"
                value={addUserForm.password}
                onChange={e => setAddUserForm({...addUserForm, password: e.target.value})}
                placeholder="Secure password..."
                required
                minLength={6}
                className="bg-surface border-border"
              />
              <p className="text-xs text-muted-foreground">They can change this password later from their profile.</p>
            </div>
            <div className="space-y-2 pb-2">
              <label className="text-sm font-medium font-heading">Assign Role</label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={addUserForm.role === 'vendor' ? "default" : "outline"}
                  onClick={() => setAddUserForm({...addUserForm, role: 'vendor'})}
                  className={`flex-1 ${addUserForm.role === 'vendor' ? 'bg-gold/10 text-gold border-gold/50' : 'border-border text-muted-foreground'}`}
                >
                  Vendor
                </Button>
                <Button
                  type="button"
                  variant={addUserForm.role === 'agent' ? "default" : "outline"}
                  onClick={() => setAddUserForm({...addUserForm, role: 'agent'})}
                  className={`flex-1 ${addUserForm.role === 'agent' ? 'bg-primary/10 text-primary border-primary/50' : 'border-border text-muted-foreground'}`}
                >
                  Agent
                </Button>
                <Button
                  type="button"
                  variant={addUserForm.role === 'wholesaler' ? "default" : "outline"}
                  onClick={() => setAddUserForm({...addUserForm, role: 'wholesaler'})}
                  className={`flex-1 ${addUserForm.role === 'wholesaler' ? 'bg-amber-500/15 text-amber-600 border-amber-500/50' : 'border-border text-muted-foreground'}`}
                >
                  Wholesaler
                </Button>
              </div>
            </div>
            
            <div className="flex gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddUser(false)} className="flex-1 border-border">
                Cancel
              </Button>
              <Button type="submit" disabled={isAddingUser} className="flex-1 bg-gold text-white hover:bg-gold/90">
                {isAddingUser ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}
                Add Member
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SettingsPage;
