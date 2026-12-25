import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PortfolioFinancialEngine, Order, Product, Vendor, PricingPolicy } from "@/services/PortfolioFinancialEngine";

const DEFAULT_V3_PORTFOLIO_POLICY: PricingPolicy = {
  policy_version: "3.0",
  commission_rate: 8,
  cac_rate: 15,
  fsc_markup_rate: 15,
  gateway_rate: 3,
  marketing_rate: 15,
  platform_rate: 0,
  reserve_rate: 0,
  tax_rate: 17.5,
  vat_pricing_rate: 17.5,
  vat_registered: false,
  vat_turnover_threshold: 50_000_000,
  packaging_cost: 1000,
  delivery_cost: 0,
  operations_cost: 0,
  ordinary_allocation_rate: 80,
  liquidity_allocation_rate: 20,
  emergency_reserve_share: 60,
  working_capital_share: 25,
  debt_protection_share: 15,
  surplus_infra_share: 35,
  surplus_reinvest_share: 35,
  surplus_owner_share: 20,
  surplus_bonus_share: 10,
  owner_payout_active: false,
  bonus_payout_active: false,
  monthly_ordinary_obligations: 0,
  monthly_contribution_target: 0,
  selling_days_per_month: 22,
};

export function usePortfolioIntelligence(timeRangeDays: number) {
  return useQuery({
    queryKey: ["portfolio-intelligence", timeRangeDays],
    queryFn: async () => {
      // 1. Fetch active pricing policy (V3.0)
      const { data: policyData, error: policyError } = await supabase
        .from("pricing_policies")
        .select("*")
        .eq("is_active", true)
        .maybeSingle();

      if (policyError && policyError.code !== "PGRST116") {
        console.error("Policy fetch error:", policyError);
      }

      const policy: PricingPolicy = policyData
        ? { ...DEFAULT_V3_PORTFOLIO_POLICY, ...(policyData as any) }
        : DEFAULT_V3_PORTFOLIO_POLICY;

      // 2. Fetch completed orders in time range + YTD turnover for VAT threshold tracking
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - timeRangeDays);
      const yearStart = new Date(cutoffDate.getFullYear(), 0, 1).toISOString();

      const { data: ordersData, error: ordersError } = await supabase
        .from("orders")
        .select(
          "id, total, status, created_at, items, customer_id, customer_phone, agent_id, attributed_agent_id, agent_commission_total, total_vendor_cost, fsc_markup_total, cac_total, packaging_total, logistics_total, payment_provision_total, vat_equivalent_total, output_vat_liability, additional_ordinary_revenue, net_fsc_contribution, loyalty_discount_total, actual_packaging_cost, actual_gateway_fee, is_demo, order_type"
        )
        .in("status", ["paid", "confirmed", "processing", "shipped", "delivered"])
        .neq("order_type", "wholesale")
        .gte("created_at", cutoffDate.toISOString());

      if (ordersError) throw ordersError;

      const { data: ytdOrders } = await supabase
        .from("orders")
        .select("total, status, is_demo")
        .in("status", ["paid", "confirmed", "processing", "shipped", "delivered"])
        .gte("created_at", yearStart);

      const annualQualifyingTurnover = (ytdOrders || [])
        .filter((o: any) => o.is_demo !== true)
        .reduce((s, o: any) => s + Number(o.total || 0), 0);

      // 3. Fetch products
      const { data: productsData, error: productsError } = await supabase
        .from("products")
        .select("id, name, vendor_cost, landed_cost, price, vendor_id, rights_type, stock_quantity, category, tax_classification");

      if (productsError) throw productsError;

      // 4. Fetch vendors
      const { data: vendorsData, error: vendorsError } = await supabase
        .from("vendors")
        .select("id, business_name, score");

      if (vendorsError) throw vendorsError;

      const mappedVendors = (vendorsData || []).map((v: any) => ({
        id: v.id,
        name: v.business_name || v.id,
        sla_score: v.score ?? null,
      }));

      // 5. Fetch cash-backed reserve balance if recorded
      const { data: settingsData } = await supabase
        .from("settings")
        .select("key, value")
        .in("key", ["reserve_fund_balance", "emergency_reserve_balance"]);
      const reserveBalanceStr =
        settingsData?.find((s) => s.key === "emergency_reserve_balance")?.value ||
        settingsData?.find((s) => s.key === "reserve_fund_balance")?.value;
      const reserveBalance = reserveBalanceStr ? Number(reserveBalanceStr) : 0;

      // 6. Initialize V3.0 Portfolio Engine
      const engine = new PortfolioFinancialEngine(
        (ordersData || []) as Order[],
        (productsData || []) as Product[],
        mappedVendors,
        policy
      );

      return {
        policy,
        kpis: engine.getExecutiveKPIs(),
        costs: engine.getCosts(),
        distribution: engine.getContributionDistribution(),
        products: engine.getProductAnalytics(),
        vendors: engine.getVendorAnalytics(),
        treasury: engine.getTreasuryAnalytics(reserveBalance),
        breakEven: engine.getBreakEvenIntelligence(),
        vatCompliance: engine.getVatCompliance(annualQualifyingTurnover),
        packagingEfficiency: engine.getPackagingEfficiency(),
        paymentEfficiency: engine.getPaymentEfficiency(),
        customerIntelligence: engine.getCustomerIntelligence(),
        rawOrders: ordersData || [],
      };
    },
    staleTime: 1000 * 60 * 5,
  });
}
