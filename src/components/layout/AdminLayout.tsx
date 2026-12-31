import { supabase } from "@/integrations/supabase/client";
import { useNavigate, useLocation } from "react-router-dom";
import {
  ShoppingBag, LayoutDashboard, MessageSquare, CreditCard,
  Users, BarChart3, Video, Settings, Bot, ShieldCheck,
  User, LogOut, ChevronDown, Store, Bell, Truck, ShieldAlert
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
  SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";

import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NavLink } from "@/components/NavLink";
import { useState, useEffect } from "react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useEnterpriseRBAC } from "@/hooks/useEnterpriseRBAC";
import { NAVIGATION_GROUPS } from "@/services/registries/navigationGroupRegistry";
import type { MenuItem } from "@/services/navigation/dynamicNavigationService";

function AdminSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { dynamicMenuItems, positions } = useEnterpriseRBAC();
  const primaryPos = positions[0]?.name || "Executive Staff";

  // Build ordered groups — only include groups that have visible items
  const groupedNav = NAVIGATION_GROUPS
    .map((group) => ({
      group,
      items: dynamicMenuItems.filter((item) => item.navigationGroup === group.code),
    }))
    .filter(({ items }) => items.length > 0)
    .sort((a, b) => a.group.priority - b.group.priority);

  const renderNavItem = (item: MenuItem) => (
    <SidebarMenuItem key={item.code}>
      <SidebarMenuButton
        asChild
        isActive={location.pathname === item.url.split("?")[0]}
      >
        <NavLink
          to={item.url}
          end
          className="hover:bg-sidebar-accent/50"
          activeClassName="bg-sidebar-accent text-sidebar-primary font-medium"
        >
          <item.icon className="mr-2 h-4 w-4 shrink-0" />
          {!collapsed && <span className="truncate">{item.title}</span>}
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  return (
    <Sidebar collapsible="icon">
      <SidebarContent>
        {/* Logo + Position Badge */}
        <div className="px-4 py-4 flex items-center gap-2">
          <div className="rounded-lg bg-white/80 flex items-center justify-center shrink-0">
            <img src="/forgiven.png" alt="Forgiven Shop Logo" width={40} height={40} />
          </div>
          {!collapsed && (
            <div className="flex flex-col min-w-0">
              <span className="font-heading text-lg font-bold text-sidebar-foreground truncate">
                Forgiven Admin
              </span>
              <span className="text-[10px] text-gold font-body font-semibold truncate">
                {primaryPos}
              </span>
            </div>
          )}
        </div>

        {/* Registry-driven navigation groups */}
        {groupedNav.map(({ group, items }) => (
          <SidebarGroup key={group.code}>
            <SidebarGroupLabel className="text-sidebar-foreground/40">
              {group.title}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {items.map(renderNavItem)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}

export default function AdminLayout({ children, title }: { children: React.ReactNode, title: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const { positions } = useEnterpriseRBAC();

  useEffect(() => {
    document.title = "Enterprise Commerce OS | Forgiven";
    const metaDescription = document.querySelector('meta[name="description"]');
    if (metaDescription) {
      metaDescription.setAttribute("content", "Enterprise RBAC & Decision Intelligence Platform");
    }
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate("/");
  };

  const { data: pendingApprovals = [] } = useQuery({
    queryKey: ["admin-pending-approval-requests-bell"],
    queryFn: async () => {
      const { data } = await supabase
        .from("approval_requests")
        .select("id, title, workflow_type, created_at")
        .eq("status", "pending")
        .order("created_at", { ascending: false });
      return data || [];
    },
    refetchInterval: 30000,
  });

  const { data: pendingSignups = [] } = useQuery({
    queryKey: ["admin-pending-partner-signups-bell"],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("profiles")
        .select("id, full_name, email, role, status, created_at")
        .eq("status", "pending")
        .in("role", ["agent", "vendor", "wholesaler"])
        .order("created_at", { ascending: false });
      return (data || []) as Array<{
        id: string;
        full_name: string | null;
        email: string | null;
        role: string | null;
        status: string | null;
        created_at: string;
      }>;
    },
    refetchInterval: 30000,
  });

  // Real-time in-app notifications for new agent/vendor/wholesaler signups & approval requests
  useEffect(() => {
    const channel = supabase
      .channel("admin-realtime-notifications")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "profiles" },
        (payload: any) => {
          const row = payload?.new;
          if (!row) return;
          const role = String(row.role || "").toLowerCase();
          if (["agent", "vendor", "wholesaler"].includes(role) && row.status === "pending") {
            queryClient.invalidateQueries({ queryKey: ["admin-pending-partner-signups-bell"] });
            const roleLabel =
              role === "vendor" ? "Vendor" : role === "wholesaler" ? "Wholesaler" : "Sales Agent";
            toast({
              title: `New ${roleLabel} Signup!`,
              description: `${row.full_name || row.email || "A new partner"} is awaiting approval in Team Management.`,
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles" },
        () => {
          queryClient.invalidateQueries({ queryKey: ["admin-pending-partner-signups-bell"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "approval_requests" },
        (payload: any) => {
          queryClient.invalidateQueries({ queryKey: ["admin-pending-approval-requests-bell"] });
          if (payload?.eventType === "INSERT" && payload?.new?.status === "pending") {
            toast({
              title: "New Approval Request",
              description: payload.new.title || "A new high-risk approval requires review.",
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient, toast]);

  const totalNotifications = pendingApprovals.length + pendingSignups.length;

  const initials = user?.user_metadata?.full_name
    ? user.user_metadata.full_name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() || "A";

  const primaryPositionName = positions[0]?.name || "Managing Director";

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full">
        <AdminSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 flex items-center border-b border-border px-4 shrink-0 min-w-0 w-full bg-background/95 backdrop-blur">
            <SidebarTrigger className="mr-4 shrink-0" />
            <div className="flex-1 flex items-center gap-3 min-w-0 pr-4">
              <h1 className="font-heading text-xl font-semibold text-foreground truncate">{title}</h1>
              <span className="hidden md:inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary border border-primary/20 shrink-0">
                {primaryPositionName}
              </span>
            </div>

            {/* Notification Bell for Real-Time Partner Signups & High-Risk Approvals */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="relative p-2 text-muted-foreground hover:text-foreground hover:bg-accent rounded-full transition-colors mr-2">
                  <Bell className="w-5 h-5" />
                  {totalNotifications > 0 && (
                    <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-slate-950 animate-pulse">
                      {totalNotifications > 9 ? "9+" : totalNotifications}
                    </span>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-2">
                <div className="px-3 py-2 border-b border-border/50 flex items-center justify-between">
                  <p className="text-sm font-semibold text-foreground">Notifications</p>
                  {totalNotifications > 0 && (
                    <span className="text-[10px] bg-amber-500/10 text-amber-600 px-2 py-0.5 rounded font-bold">
                      {totalNotifications} Pending
                    </span>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto mt-1 space-y-1">
                  {totalNotifications === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-muted-foreground">No pending signups or approvals 🎉</div>
                  ) : (
                    <>
                      {pendingSignups.length > 0 && (
                        <>
                          <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            New Partner Signups ({pendingSignups.length})
                          </p>
                          {pendingSignups.map((p) => {
                            const roleLabel =
                              p.role === "vendor" ? "Vendor" : p.role === "wholesaler" ? "Wholesaler" : "Agent";
                            return (
                              <DropdownMenuItem
                                key={`signup-${p.id}`}
                                onClick={() => navigate("/dashboard/settings?tab=team")}
                                className="flex flex-col items-start gap-1 p-3 cursor-pointer hover:bg-accent rounded-lg"
                              >
                                <div className="flex items-center justify-between w-full">
                                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                                    New {roleLabel}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground">
                                    {new Date(p.created_at).toLocaleDateString()}
                                  </span>
                                </div>
                                <p className="text-xs text-foreground font-medium truncate w-full">
                                  {p.full_name || p.email || "Pending Partner"}
                                </p>
                                {p.email && p.full_name && (
                                  <p className="text-[10px] text-muted-foreground truncate w-full">{p.email}</p>
                                )}
                              </DropdownMenuItem>
                            );
                          })}
                        </>
                      )}

                      {pendingApprovals.length > 0 && (
                        <>
                          <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            High-Risk Approvals ({pendingApprovals.length})
                          </p>
                          {pendingApprovals.map((req: any) => (
                            <DropdownMenuItem
                              key={req.id}
                              onClick={() => navigate("/dashboard/workspace/executive?tab=approvals")}
                              className="flex flex-col items-start gap-1 p-3 cursor-pointer hover:bg-accent rounded-lg"
                            >
                              <div className="flex items-center justify-between w-full">
                                <span className="text-xs font-bold text-amber-600">{req.workflow_type}</span>
                                <span className="text-[10px] text-muted-foreground">{new Date(req.created_at).toLocaleDateString()}</span>
                              </div>
                              <p className="text-xs text-foreground font-medium">{req.title}</p>
                            </DropdownMenuItem>
                          ))}
                        </>
                      )}
                    </>
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-full pl-2 pr-3 py-1.5 hover:bg-accent transition-colors">
                  {user?.user_metadata?.avatar_url ? (
                    <img src={user.user_metadata.avatar_url} alt="avatar" className="w-8 h-8 rounded-full object-cover shrink-0 border border-border" />
                  ) : (
                    <div className="w-8 h-8 rounded-full flex items-center justify-center font-heading font-bold text-sm shrink-0 bg-primary text-primary-foreground">
                      {initials}
                    </div>
                  )}
                  <div className="hidden sm:flex flex-col items-start max-w-[120px]">
                    <span className="text-xs font-bold text-foreground font-body truncate w-full">
                      {user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Admin"}
                    </span>
                    <span className="text-[10px] text-muted-foreground truncate w-full">{primaryPositionName}</span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2">
                  <p className="text-sm font-semibold text-foreground truncate">{user?.user_metadata?.full_name || "Admin"}</p>
                  <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                  <p className="text-[10px] text-gold font-semibold mt-1">Position: {primaryPositionName}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate("/dashboard/profile")} className="gap-2 cursor-pointer">
                  <User className="w-4 h-4" /> Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/dashboard/settings?tab=rbac")} className="gap-2 cursor-pointer">
                  <ShieldCheck className="w-4 h-4 text-primary" /> Staff Positions & RBAC
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleSignOut} className="gap-2 cursor-pointer text-destructive focus:text-destructive">
                  <LogOut className="w-4 h-4" /> Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </header>
          <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
