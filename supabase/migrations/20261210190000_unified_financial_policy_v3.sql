-- ============================================================================
-- MIGRATION: Unified Financial Policy V3.0 (2 December 2026)
-- Supersedes legacy 33/20/20/15/12 split, MWK 5,000 unit operations charge,
-- 30% net-margin default, MWK 8.75M hardcoded target, and 2,500 delivery fallback.
-- Preserves historical order snapshots & extends existing tables/triggers.
-- ============================================================================

-- 1. Extend pricing_policies with V3.0 policy controls
ALTER TABLE public.pricing_policies
  ADD COLUMN IF NOT EXISTS policy_version TEXT NOT NULL DEFAULT '3.0',
  ADD COLUMN IF NOT EXISTS cac_rate NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  ADD COLUMN IF NOT EXISTS fsc_markup_rate NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  ADD COLUMN IF NOT EXISTS vat_pricing_rate NUMERIC(5,2) NOT NULL DEFAULT 17.50,
  ADD COLUMN IF NOT EXISTS vat_registered BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vat_effective_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS vat_turnover_threshold NUMERIC(15,2) NOT NULL DEFAULT 50000000.00,
  ADD COLUMN IF NOT EXISTS rounding_increment NUMERIC(10,2) NOT NULL DEFAULT 1.00,
  ADD COLUMN IF NOT EXISTS ordinary_allocation_rate NUMERIC(5,2) NOT NULL DEFAULT 80.00,
  ADD COLUMN IF NOT EXISTS liquidity_allocation_rate NUMERIC(5,2) NOT NULL DEFAULT 20.00,
  ADD COLUMN IF NOT EXISTS emergency_reserve_share NUMERIC(5,2) NOT NULL DEFAULT 60.00,
  ADD COLUMN IF NOT EXISTS working_capital_share NUMERIC(5,2) NOT NULL DEFAULT 25.00,
  ADD COLUMN IF NOT EXISTS debt_protection_share NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  ADD COLUMN IF NOT EXISTS surplus_infra_share NUMERIC(5,2) NOT NULL DEFAULT 35.00,
  ADD COLUMN IF NOT EXISTS surplus_reinvest_share NUMERIC(5,2) NOT NULL DEFAULT 35.00,
  ADD COLUMN IF NOT EXISTS surplus_owner_share NUMERIC(5,2) NOT NULL DEFAULT 20.00,
  ADD COLUMN IF NOT EXISTS surplus_bonus_share NUMERIC(5,2) NOT NULL DEFAULT 10.00,
  ADD COLUMN IF NOT EXISTS owner_payout_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bonus_payout_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS monthly_ordinary_obligations NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS monthly_contribution_target NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS selling_days_per_month INTEGER NOT NULL DEFAULT 22,
  ADD COLUMN IF NOT EXISTS clearance_days INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS agent_payout_day INTEGER NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS vendor_settlement_hour INTEGER NOT NULL DEFAULT 8;

-- Validate distribution totals = 100%
ALTER TABLE public.pricing_policies
  DROP CONSTRAINT IF EXISTS chk_v3_primary_split_100,
  ADD CONSTRAINT chk_v3_primary_split_100 CHECK (ordinary_allocation_rate + liquidity_allocation_rate = 100.00),
  DROP CONSTRAINT IF EXISTS chk_v3_liquidity_split_100,
  ADD CONSTRAINT chk_v3_liquidity_split_100 CHECK (emergency_reserve_share + working_capital_share + debt_protection_share = 100.00),
  DROP CONSTRAINT IF EXISTS chk_v3_surplus_split_100,
  ADD CONSTRAINT chk_v3_surplus_split_100 CHECK (surplus_infra_share + surplus_reinvest_share + surplus_owner_share + surplus_bonus_share = 100.00);

-- Deactivate legacy V7 active policy and activate V3.0 policy (historical rows preserved)
UPDATE public.pricing_policies
SET is_active = false, effective_to = now()
WHERE is_active = true AND policy_version <> '3.0';

INSERT INTO public.pricing_policies (
  name, version, policy_version,
  commission_rate, cac_rate, fsc_markup_rate, gateway_rate, marketing_rate,
  platform_rate, reserve_rate, tax_rate, vat_pricing_rate, vat_registered,
  vat_turnover_threshold, packaging_cost, delivery_cost, operations_cost, target_margin,
  rounding_increment, ordinary_allocation_rate, liquidity_allocation_rate,
  emergency_reserve_share, working_capital_share, debt_protection_share,
  surplus_infra_share, surplus_reinvest_share, surplus_owner_share, surplus_bonus_share,
  owner_payout_active, bonus_payout_active, is_active, notes
)
SELECT
  'FSC Unified Financial Policy V3.0', 3, '3.0',
  8.00, 15.00, 15.00, 3.00, 15.00,
  0.00, 0.00, 17.50, 17.50, false,
  50000000.00, 1000.00, 0.00, 0.00, 15.00,
  1.00, 80.00, 20.00,
  60.00, 25.00, 15.00,
  35.00, 35.00, 20.00, 10.00,
  false, false, true,
  'Unified Financial Policy V3.0 (2 Dec 2026) — authoritative baseline.'
WHERE NOT EXISTS (
  SELECT 1 FROM public.pricing_policies WHERE is_active = true AND policy_version = '3.0'
);

-- Update legacy operations_cost setting to 0 so unit pricing does not double-charge overhead
INSERT INTO public.settings (key, value, description)
VALUES ('operations_cost', '0', 'Unit operations surcharge (0 under V3.0; ordinary overhead funded from FSC contribution)')
ON CONFLICT (key) DO UPDATE SET value = '0', description = EXCLUDED.description, updated_at = now();

-- 2. Extend products & product_financial_profiles for VAT & category/ownership overrides
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS tax_classification TEXT NOT NULL DEFAULT 'standard'
    CHECK (tax_classification IN ('standard', 'zero_rated', 'exempt'));

ALTER TABLE public.product_financial_profiles
  ADD COLUMN IF NOT EXISTS category_name TEXT,
  ADD COLUMN IF NOT EXISTS ownership_type TEXT CHECK (ownership_type IN ('shared', 'exclusive', 'fsc_owned')),
  ADD COLUMN IF NOT EXISTS fsc_markup_rate_override NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS tax_classification_override TEXT CHECK (tax_classification_override IN ('standard', 'zero_rated', 'exempt')),
  ADD COLUMN IF NOT EXISTS effective_from TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- 3. Extend orders with immutable V3.0 snapshot columns (historical orders remain untouched)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS policy_version TEXT,
  ADD COLUMN IF NOT EXISTS vat_registered_snapshot BOOLEAN,
  ADD COLUMN IF NOT EXISTS payment_provision_total NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_equivalent_total NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS output_vat_liability NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS additional_ordinary_revenue NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rounding_residual_total NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_discount_total NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS clearance_eligible_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS actual_packaging_cost NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS actual_gateway_fee NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;

-- 4. Extend fund_allocations for independent revolving ledgers & idempotency
ALTER TABLE public.fund_allocations
  ADD COLUMN IF NOT EXISTS ledger_status TEXT NOT NULL DEFAULT 'allocated'
    CHECK (ledger_status IN ('expected', 'received', 'allocated', 'committed', 'available', 'transferred', 'reconciled')),
  ADD COLUMN IF NOT EXISTS entry_type TEXT NOT NULL DEFAULT 'allocation'
    CHECK (entry_type IN ('allocation', 'commitment', 'payment', 'reversal', 'adjustment')),
  ADD COLUMN IF NOT EXISTS cash_backed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS policy_version TEXT DEFAULT '3.0',
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.fund_allocations DROP CONSTRAINT IF EXISTS fund_allocations_fund_type_check;
ALTER TABLE public.fund_allocations
  ADD CONSTRAINT fund_allocations_fund_type_check CHECK (
    fund_type IN (
      'ordinary_operations',
      'emergency_reserve',
      'working_capital_protection',
      'debt_protection',
      'payment_fund',
      'packaging',
      'acquisition',
      'infrastructure',
      'reinvestment',
      'ownership_undistributed',
      'employee_bonus_pool',
      -- Legacy compatibility types
      'operations',
      'reserve'
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_fund_allocations_idempotency
  ON public.fund_allocations (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Extend commissions + non-destructive commission_adjustments ledger
ALTER TABLE public.commissions
  ADD COLUMN IF NOT EXISTS sales_month TEXT,
  ADD COLUMN IF NOT EXISTS tier_rate_applied NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS cost_basis_snapshot NUMERIC(15,2),
  ADD COLUMN IF NOT EXISTS selling_price_snapshot NUMERIC(15,2),
  ADD COLUMN IF NOT EXISTS clearance_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.commissions DROP CONSTRAINT IF EXISTS commissions_status_check;
ALTER TABLE public.commissions
  ADD CONSTRAINT commissions_status_check CHECK (
    status IN ('pending', 'confirmed', 'available', 'scheduled', 'transferred', 'reconciled', 'approved', 'paid', 'reversed')
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_commissions_order_idempotency
  ON public.commissions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.commission_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES public.agents(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  sales_month TEXT NOT NULL,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('tier_upgrade', 'refund_reversal', 'dispute_recovery', 'manual_adjustment')),
  amount NUMERIC(15,2) NOT NULL,
  old_rate NUMERIC(5,2),
  new_rate NUMERIC(5,2),
  notes TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.commission_adjustments ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'commission_adjustments' AND policyname = 'Admins and own agents view commission adjustments') THEN
    CREATE POLICY "Admins and own agents view commission adjustments" ON public.commission_adjustments
      FOR SELECT TO authenticated
      USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
        OR auth.uid() IN (SELECT user_id FROM public.agents WHERE id = agent_id)
      );
  END IF;
END $$;

-- 6. Extend customers for V3.0 cumulative lifetime loyalty tracking
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS lifetime_eligible_spend NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_tier_rate NUMERIC(5,2) NOT NULL DEFAULT 8.00,
  ADD COLUMN IF NOT EXISTS lifetime_contribution NUMERIC(15,2) NOT NULL DEFAULT 0;

-- 7. Packaging materials inventory & order consumption tracking (V3.0 Section 6)
CREATE TABLE IF NOT EXISTS public.packaging_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  unit_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  min_order_qty INTEGER NOT NULL DEFAULT 50000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_packaging_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  material_id UUID REFERENCES public.packaging_materials(id) ON DELETE SET NULL,
  quantity_used INTEGER NOT NULL CHECK (quantity_used >= 0),
  wastage_qty INTEGER NOT NULL DEFAULT 0 CHECK (wastage_qty >= 0),
  unit_cost_snapshot NUMERIC(15,2) NOT NULL,
  total_cost NUMERIC(15,2) GENERATED ALWAYS AS ((quantity_used + wastage_qty) * unit_cost_snapshot) STORED,
  packed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.packaging_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_packaging_logs ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'packaging_materials' AND policyname = 'Authenticated read packaging materials') THEN
    CREATE POLICY "Authenticated read packaging materials" ON public.packaging_materials FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'order_packaging_logs' AND policyname = 'Authenticated manage packaging logs') THEN
    CREATE POLICY "Authenticated manage packaging logs" ON public.order_packaging_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 8. Authoritative V3.0 Product Pricing Trigger
-- Formula: B = C + (C*a) + (C*m) + K + D; P = ceil(B / (1/(1+V) - G))
CREATE OR REPLACE FUNCTION public.calculate_product_price()
RETURNS TRIGGER AS $$
DECLARE
  v_policy RECORD;
  v_override RECORD;
  v_basis NUMERIC := 0;
  v_cac_pct NUMERIC := 15.00;
  v_markup_pct NUMERIC := 15.00;
  v_packaging NUMERIC := 1000.00;
  v_delivery NUMERIC := 0.00;
  v_gateway_dec NUMERIC := 0.03;
  v_vat_dec NUMERIC := 0.175;
  v_denom NUMERIC;
  v_subtotal NUMERIC;
  v_increment NUMERIC := 1.00;
  v_tax_class TEXT;
BEGIN
  SELECT * INTO v_policy FROM public.pricing_policies WHERE is_active = true LIMIT 1;
  SELECT * INTO v_override FROM public.product_financial_profiles WHERE product_id = NEW.id LIMIT 1;

  IF NEW.rights_type = 'fsc_owned' THEN
    v_basis := COALESCE(NEW.landed_cost, NEW.vendor_cost, 0);
  ELSE
    v_basis := COALESCE(NEW.vendor_cost, 0);
  END IF;

  IF v_basis <= 0 THEN
    RETURN NEW;
  END IF;

  v_cac_pct := COALESCE(v_override.marketing_rate_override, NEW.cac_allocation_pct, v_policy.cac_rate, 15.00);
  v_markup_pct := COALESCE(v_override.fsc_markup_rate_override, NEW.fsc_markup_pct, v_policy.fsc_markup_rate, 15.00);
  v_packaging := COALESCE(v_override.packaging_cost_override, NEW.packaging_allocation, v_policy.packaging_cost, 1000.00);
  v_delivery := COALESCE(v_override.delivery_cost_override, NEW.logistics_allocation, v_policy.delivery_cost, 0.00);
  v_gateway_dec := COALESCE(v_override.gateway_rate_override, v_policy.gateway_rate, 3.00) / 100.0;
  v_increment := GREATEST(COALESCE(v_policy.rounding_increment, 1.00), 0.01);

  v_tax_class := COALESCE(v_override.tax_classification_override, NEW.tax_classification, 'standard');
  IF v_tax_class IN ('zero_rated', 'exempt') THEN
    v_vat_dec := 0.0;
  ELSE
    v_vat_dec := COALESCE(v_policy.vat_pricing_rate, 17.50) / 100.0;
  END IF;

  v_denom := (1.0 / (1.0 + v_vat_dec)) - v_gateway_dec;
  IF v_denom <= 0 THEN
    RAISE EXCEPTION 'Invalid pricing denominator (% <= 0)', v_denom;
  END IF;

  v_subtotal := v_basis + (v_basis * (v_cac_pct / 100.0)) + (v_basis * (v_markup_pct / 100.0)) + v_packaging + v_delivery;
  NEW.price := CEIL((v_subtotal / v_denom) / v_increment) * v_increment;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trigger_calculate_product_price ON public.products;
CREATE TRIGGER trigger_calculate_product_price
BEFORE INSERT OR UPDATE OF vendor_cost, landed_cost, rights_type, cac_allocation_pct, fsc_markup_pct, packaging_allocation, logistics_allocation, tax_classification ON public.products
FOR EACH ROW EXECUTE FUNCTION public.calculate_product_price();

-- 9. Authoritative V3.0 Order Allocation Snapshot (BEFORE INSERT)
CREATE OR REPLACE FUNCTION public.calculate_order_allocations()
RETURNS TRIGGER AS $$
DECLARE
  v_policy RECORD;
  v_item JSONB;
  v_prod RECORD;
  v_qty INT;
  v_basis NUMERIC;
  v_item_price NUMERIC;
  v_line_revenue NUMERIC;
  v_cac_pct NUMERIC;
  v_markup_pct NUMERIC;
  v_pkg_unit NUMERIC;
  v_deliv_unit NUMERIC;
  v_gateway_dec NUMERIC;
  v_vat_dec NUMERIC;
  v_line_pay NUMERIC;
  v_line_vat_eq NUMERIC;
  v_line_cac NUMERIC;
  v_line_pkg NUMERIC;
  v_line_deliv NUMERIC;
  v_line_markup NUMERIC;
  v_line_contrib NUMERIC;
  v_tax_class TEXT;
BEGIN
  -- Never mutate historical paid/completed orders when items aren't being inserted fresh
  IF TG_OP = 'UPDATE' AND OLD.status IN ('paid', 'confirmed', 'processing', 'shipped', 'delivered') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_policy FROM public.pricing_policies WHERE is_active = true LIMIT 1;

  NEW.policy_version := COALESCE(v_policy.policy_version, '3.0');
  NEW.vat_registered_snapshot := COALESCE(v_policy.vat_registered, false);
  NEW.total_vendor_cost := 0;
  NEW.fsc_markup_total := 0;
  NEW.cac_total := 0;
  NEW.packaging_total := 0;
  NEW.logistics_total := 0;
  NEW.payment_provision_total := 0;
  NEW.vat_equivalent_total := 0;
  NEW.output_vat_liability := 0;
  NEW.additional_ordinary_revenue := 0;
  NEW.rounding_residual_total := 0;
  NEW.net_fsc_contribution := 0;

  v_gateway_dec := COALESCE(v_policy.gateway_rate, 3.00) / 100.0;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb))
  LOOP
    v_qty := GREATEST(1, COALESCE((v_item->>'quantity')::int, 1));
    v_item_price := COALESCE((v_item->>'price')::numeric, 0);
    v_line_revenue := v_item_price * v_qty;

    SELECT id, vendor_cost, landed_cost, rights_type, cac_allocation_pct, packaging_allocation, logistics_allocation, fsc_markup_pct, tax_classification
    INTO v_prod
    FROM public.products
    WHERE id = NULLIF(v_item->>'product_id', '')::uuid;

    IF v_prod.rights_type = 'fsc_owned' THEN
      v_basis := COALESCE(v_prod.landed_cost, v_prod.vendor_cost, (v_item->>'vendor_cost')::numeric, 0);
    ELSE
      v_basis := COALESCE(v_prod.vendor_cost, (v_item->>'vendor_cost')::numeric, 0);
    END IF;

    v_cac_pct := COALESCE(v_prod.cac_allocation_pct, v_policy.cac_rate, 15.00);
    v_markup_pct := COALESCE(v_prod.fsc_markup_pct, v_policy.fsc_markup_rate, 15.00);
    v_pkg_unit := COALESCE(v_prod.packaging_allocation, v_policy.packaging_cost, 1000.00);
    v_deliv_unit := COALESCE(v_prod.logistics_allocation, v_policy.delivery_cost, 0.00);
    v_tax_class := COALESCE(v_prod.tax_classification, 'standard');

    IF v_tax_class IN ('zero_rated', 'exempt') THEN
      v_vat_dec := 0.0;
    ELSE
      v_vat_dec := COALESCE(v_policy.vat_pricing_rate, 17.50) / 100.0;
    END IF;

    v_line_pay := v_line_revenue * v_gateway_dec;
    v_line_vat_eq := CASE WHEN v_vat_dec > 0 THEN (v_line_revenue * v_vat_dec) / (1.0 + v_vat_dec) ELSE 0 END;
    v_line_cac := (v_basis * v_qty) * (v_cac_pct / 100.0);
    v_line_pkg := v_pkg_unit * v_qty;
    v_line_deliv := v_deliv_unit * v_qty;
    v_line_markup := (v_basis * v_qty) * (v_markup_pct / 100.0);

    -- Actual contribution retained = line revenue minus all protected provisions/costs
    v_line_contrib := v_line_revenue - (v_basis * v_qty) - v_line_cac - v_line_pkg - v_line_deliv - v_line_pay - v_line_vat_eq;

    NEW.total_vendor_cost := NEW.total_vendor_cost + (v_basis * v_qty);
    NEW.cac_total := NEW.cac_total + v_line_cac;
    NEW.packaging_total := NEW.packaging_total + v_line_pkg;
    NEW.logistics_total := NEW.logistics_total + v_line_deliv;
    NEW.payment_provision_total := NEW.payment_provision_total + v_line_pay;
    NEW.vat_equivalent_total := NEW.vat_equivalent_total + v_line_vat_eq;
    NEW.fsc_markup_total := NEW.fsc_markup_total + v_line_markup;
    NEW.net_fsc_contribution := NEW.net_fsc_contribution + v_line_contrib;
    NEW.rounding_residual_total := NEW.rounding_residual_total + (v_line_contrib - v_line_markup);
  END LOOP;

  IF NEW.vat_registered_snapshot THEN
    NEW.output_vat_liability := NEW.vat_equivalent_total;
    NEW.additional_ordinary_revenue := 0;
  ELSE
    NEW.output_vat_liability := 0;
    NEW.additional_ordinary_revenue := NEW.vat_equivalent_total;
  END IF;

  NEW.vendor_cost := NEW.total_vendor_cost;
  NEW.operations_cost := 0;
  NEW.gross_margin := COALESCE(NEW.total, 0) - NEW.payment_provision_total - NEW.vat_equivalent_total - NEW.total_vendor_cost;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trigger_calculate_order_allocations ON public.orders;
CREATE TRIGGER trigger_calculate_order_allocations
BEFORE INSERT OR UPDATE OF items ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.calculate_order_allocations();

-- 10. Agent Tier Calculation (V3.0 Section 4 & 5: Africa/Blantyre calendar month, qualifying FINAL SELLING PRICES)
CREATE OR REPLACE FUNCTION public.get_monthly_delivered_sales(p_agent_id UUID, p_month TIMESTAMPTZ DEFAULT now())
RETURNS NUMERIC AS $$
DECLARE
  v_month_start TIMESTAMPTZ;
  v_month_end TIMESTAMPTZ;
BEGIN
  v_month_start := date_trunc('month', p_month AT TIME ZONE 'Africa/Blantyre') AT TIME ZONE 'Africa/Blantyre';
  v_month_end := v_month_start + INTERVAL '1 month';

  RETURN (
    SELECT COALESCE(SUM(total), 0)
    FROM public.orders
    WHERE COALESCE(attributed_agent_id, agent_id) = p_agent_id
      AND status IN ('paid', 'confirmed', 'processing', 'shipped', 'delivered')
      AND COALESCE(is_demo, false) = false
      AND created_at >= v_month_start
      AND created_at < v_month_end
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.resolve_tier_rate_from_sales(p_sales NUMERIC)
RETURNS NUMERIC AS $$
BEGIN
  IF p_sales >= 1000000 THEN
    RETURN 15.00;
  ELSIF p_sales >= 500000 THEN
    RETURN 12.00;
  ELSIF p_sales >= 200000 THEN
    RETURN 10.00;
  ELSE
    RETURN 8.00;
  END IF;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION public.update_agent_tier(p_agent_id UUID)
RETURNS VOID AS $$
DECLARE
  v_sales NUMERIC;
  v_new_rate NUMERIC;
BEGIN
  v_sales := public.get_monthly_delivered_sales(p_agent_id, now());
  v_new_rate := public.resolve_tier_rate_from_sales(v_sales);

  UPDATE public.agents
  SET commission_rate = v_new_rate
  WHERE id = p_agent_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 11. Authoritative V3.0 Commission & Fund Allocation Trigger (AFTER INSERT on orders)
-- - Credits ONLY single closing agent (COALESCE(attributed_agent_id, agent_id))
-- - Commission = tier_rate * total_vendor_cost (funded strictly within CAC, no markup top-up)
-- - Loyalty benefit fits strictly within remaining CAC after agent commission
-- - Inserts idempotent fund allocations (CAC, packaging, payment_fund, and 80/12/5/3 contribution split)
CREATE OR REPLACE FUNCTION public.create_pending_commission()
RETURNS TRIGGER AS $$
DECLARE
  v_policy RECORD;
  v_agent_id UUID;
  v_agent_rate NUMERIC := 8.00;
  v_agent_monthly_sales NUMERIC := 0;
  v_commission_amount NUMERIC := 0;
  v_loyalty_amount NUMERIC := 0;
  v_remaining_cac NUMERIC := 0;
  v_sales_month TEXT;
  v_ord_pct NUMERIC := 0.80;
  v_liq_pct NUMERIC := 0.20;
  v_emg_share NUMERIC := 0.60;
  v_wc_share NUMERIC := 0.25;
  v_debt_share NUMERIC := 0.15;
  v_pos_contrib NUMERIC := 0;
BEGIN
  SELECT * INTO v_policy FROM public.pricing_policies WHERE is_active = true LIMIT 1;
  v_ord_pct := COALESCE(v_policy.ordinary_allocation_rate, 80.00) / 100.0;
  v_liq_pct := COALESCE(v_policy.liquidity_allocation_rate, 20.00) / 100.0;
  v_emg_share := COALESCE(v_policy.emergency_reserve_share, 60.00) / 100.0;
  v_wc_share := COALESCE(v_policy.working_capital_share, 25.00) / 100.0;
  v_debt_share := COALESCE(v_policy.debt_protection_share, 15.00) / 100.0;

  v_sales_month := to_char(NEW.created_at AT TIME ZONE 'Africa/Blantyre', 'YYYY-MM');
  v_agent_id := COALESCE(NEW.attributed_agent_id, NEW.agent_id);

  IF v_agent_id IS NOT NULL THEN
    v_agent_monthly_sales := public.get_monthly_delivered_sales(v_agent_id, NEW.created_at);
    v_agent_rate := public.resolve_tier_rate_from_sales(v_agent_monthly_sales);

    UPDATE public.agents SET commission_rate = v_agent_rate WHERE id = v_agent_id;

    -- Commission on acquisition cost basis, capped within available CAC
    v_commission_amount := LEAST(
      COALESCE(NEW.cac_total, 0),
      COALESCE(NEW.total_vendor_cost, 0) * (v_agent_rate / 100.0)
    );
    v_remaining_cac := GREATEST(0, COALESCE(NEW.cac_total, 0) - v_commission_amount);
    v_loyalty_amount := LEAST(v_remaining_cac, COALESCE(NEW.loyalty_discount_total, 0));

    INSERT INTO public.commissions (
      agent_id, order_id, amount, status, sales_month,
      tier_rate_applied, cost_basis_snapshot, selling_price_snapshot, idempotency_key
    )
    VALUES (
      v_agent_id, NEW.id, v_commission_amount, 'pending', v_sales_month,
      v_agent_rate, COALESCE(NEW.total_vendor_cost, 0), COALESCE(NEW.total, 0),
      'comm:' || NEW.id::text
    )
    ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;

    UPDATE public.orders
    SET
      agent_commission_total = v_commission_amount,
      loyalty_discount_total = v_loyalty_amount,
      base_profit = COALESCE(NEW.net_fsc_contribution, 0),
      surplus_profit = COALESCE(NEW.net_fsc_contribution, 0),
      surplus_type = 'agent'
    WHERE id = NEW.id;
  ELSE
    v_loyalty_amount := LEAST(COALESCE(NEW.cac_total, 0), COALESCE(NEW.loyalty_discount_total, 0));
    UPDATE public.orders
    SET
      agent_commission_total = 0,
      loyalty_discount_total = v_loyalty_amount,
      base_profit = COALESCE(NEW.net_fsc_contribution, 0),
      surplus_profit = COALESCE(NEW.net_fsc_contribution, 0),
      surplus_type = 'direct'
    WHERE id = NEW.id;
  END IF;

  -- Independent revolving funds & Stage 1 contribution allocations (idempotent per order)
  INSERT INTO public.fund_allocations (order_id, fund_type, amount, ledger_status, policy_version, idempotency_key, notes)
  VALUES
    (NEW.id, 'acquisition', COALESCE(NEW.cac_total, 0), 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:acq:' || NEW.id::text, 'CAC pool allocation (15% of acquisition cost)'),
    (NEW.id, 'packaging', COALESCE(NEW.packaging_total, 0), 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:pkg:' || NEW.id::text, 'Independent revolving packaging fund'),
    (NEW.id, 'payment_fund', COALESCE(NEW.payment_provision_total, 0), 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:pay:' || NEW.id::text, 'Independent revolving payment provision (3%)')
  ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;

  v_pos_contrib := GREATEST(0, COALESCE(NEW.net_fsc_contribution, 0));
  IF v_pos_contrib > 0 THEN
    INSERT INTO public.fund_allocations (order_id, fund_type, amount, ledger_status, policy_version, idempotency_key, notes)
    VALUES
      (NEW.id, 'ordinary_operations', v_pos_contrib * v_ord_pct, 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:ord:' || NEW.id::text, '80% primary ordinary operating & debt funding'),
      (NEW.id, 'emergency_reserve', v_pos_contrib * v_liq_pct * v_emg_share, 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:emg:' || NEW.id::text, '12% emergency operating reserve (60% of 20% protected liquidity)'),
      (NEW.id, 'working_capital_protection', v_pos_contrib * v_liq_pct * v_wc_share, 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:wcp:' || NEW.id::text, '5% exceptional working capital protection'),
      (NEW.id, 'debt_protection', v_pos_contrib * v_liq_pct * v_debt_share, 'expected', COALESCE(NEW.policy_version, '3.0'), 'fa:dbt:' || NEW.id::text, '3% exceptional debt protection')
    ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trigger_create_pending_commission ON public.orders;
CREATE TRIGGER trigger_create_pending_commission
AFTER INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.create_pending_commission();

-- 12. Order Completion, Clearance (7-Day Hold), Loyalty & Refund Reversal Logic
CREATE OR REPLACE FUNCTION public.handle_order_completion_logic()
RETURNS TRIGGER AS $$
DECLARE
  v_total_spent NUMERIC;
  v_total_orders INTEGER;
  v_lifetime_spend NUMERIC;
  v_new_loyalty_rate NUMERIC;
  v_is_paid_transition BOOLEAN;
  v_is_reversal BOOLEAN;
  v_clearance_days INTEGER := 7;
  v_supabase_url TEXT := 'https://prweavmmpmoutdcsrseh.supabase.co';
  v_service_role_key TEXT;
BEGIN
  SELECT COALESCE(clearance_days, 7) INTO v_clearance_days FROM public.pricing_policies WHERE is_active = true LIMIT 1;

  v_is_paid_transition := (
    (OLD.status IS NULL OR OLD.status NOT IN ('paid', 'confirmed', 'processing', 'shipped', 'delivered'))
    AND NEW.status IN ('paid', 'confirmed', 'processing', 'shipped', 'delivered')
  );

  v_is_reversal := (
    OLD.status IN ('paid', 'confirmed', 'processing', 'shipped', 'delivered')
    AND NEW.status IN ('cancelled', 'refunded')
  );

  IF v_is_paid_transition THEN
    -- Move commission from pending -> confirmed (remains held until delivered + 7 calendar days clearance)
    UPDATE public.commissions
    SET status = 'confirmed'
    WHERE order_id = NEW.id AND status = 'pending';

    -- Mark fund allocations as received / cash-backed on verified payment
    UPDATE public.fund_allocations
    SET ledger_status = 'received', cash_backed = true
    WHERE order_id = NEW.id AND ledger_status = 'expected';

    -- Update customer lifetime eligible spending & loyalty tier (using V3.0 thresholds)
    UPDATE public.customers
    SET
      total_orders = total_orders + 1,
      total_spent = total_spent + COALESCE(NEW.total, 0),
      lifetime_eligible_spend = lifetime_eligible_spend + COALESCE(NEW.total, 0),
      lifetime_contribution = lifetime_contribution + COALESCE(NEW.net_fsc_contribution, 0),
      updated_at = now()
    WHERE id = NEW.customer_id
    RETURNING total_orders, total_spent, lifetime_eligible_spend
    INTO v_total_orders, v_total_spent, v_lifetime_spend;

    v_new_loyalty_rate := public.resolve_tier_rate_from_sales(COALESCE(v_lifetime_spend, 0));

    UPDATE public.customers
    SET
      loyalty_tier_rate = v_new_loyalty_rate,
      customer_status = CASE
        WHEN COALESCE(v_lifetime_spend, 0) > 500000 THEN 'high_value'
        WHEN COALESCE(v_total_orders, 0) > 1 THEN 'returning'
        ELSE 'new'
      END
    WHERE id = NEW.customer_id;
  END IF;

  -- Track delivery timestamp & 7-day clearance gate
  IF (OLD.status IS DISTINCT FROM NEW.status) AND NEW.status = 'delivered' THEN
    UPDATE public.orders
    SET
      delivered_at = COALESCE(delivered_at, now()),
      clearance_eligible_at = COALESCE(delivered_at, now()) + (v_clearance_days || ' days')::interval
    WHERE id = NEW.id;

    UPDATE public.commissions
    SET clearance_at = COALESCE(NEW.delivered_at, now()) + (v_clearance_days || ' days')::interval
    WHERE order_id = NEW.id AND status IN ('pending', 'confirmed');
  END IF;

  -- Refund / cancellation reversal
  IF v_is_reversal THEN
    UPDATE public.commissions
    SET status = 'reversed'
    WHERE order_id = NEW.id AND status IN ('pending', 'confirmed', 'available');

    -- If already scheduled/transferred/paid, record compensating recovery adjustment
    INSERT INTO public.commission_adjustments (agent_id, order_id, sales_month, adjustment_type, amount, notes, idempotency_key)
    SELECT c.agent_id, NEW.id, COALESCE(c.sales_month, to_char(now(), 'YYYY-MM')), 'refund_reversal', -ABS(c.amount),
           'Automatic recovery for refunded/cancelled order', 'rev:' || NEW.id::text
    FROM public.commissions c
    WHERE c.order_id = NEW.id AND c.status IN ('scheduled', 'transferred', 'reconciled', 'paid')
    ON CONFLICT (idempotency_key) DO NOTHING;

    UPDATE public.customers
    SET
      total_orders = GREATEST(0, total_orders - 1),
      total_spent = GREATEST(0, total_spent - COALESCE(NEW.total, 0)),
      lifetime_eligible_spend = GREATEST(0, lifetime_eligible_spend - COALESCE(NEW.total, 0)),
      lifetime_contribution = GREATEST(0, lifetime_contribution - COALESCE(NEW.net_fsc_contribution, 0)),
      loyalty_tier_rate = public.resolve_tier_rate_from_sales(GREATEST(0, lifetime_eligible_spend - COALESCE(NEW.total, 0))),
      updated_at = now()
    WHERE id = NEW.customer_id;
  END IF;

  -- Preserve WhatsApp order-automation hook
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    v_service_role_key := current_setting('custom.service_role_key', true);
    IF v_service_role_key IS NOT NULL AND v_service_role_key <> '' THEN
      BEGIN
        PERFORM net.http_post(
          url := COALESCE(NULLIF(current_setting('custom.supabase_url', true), ''), v_supabase_url) || '/functions/v1/order-automation',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || v_service_role_key
          ),
          body := jsonb_build_object(
            'type', 'UPDATE',
            'record', row_to_json(NEW),
            'old_record', row_to_json(OLD)
          )
        );
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'order-automation webhook failed: %', SQLERRM;
      END;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 13. Month-End Retrospective Agent Tier Reconciliation & 7-Day Clearance Release (Africa/Blantyre)
CREATE OR REPLACE FUNCTION public.reconcile_monthly_agent_commissions(p_sales_month TEXT DEFAULT NULL)
RETURNS INTEGER AS $$
DECLARE
  v_month TEXT;
  v_month_ts TIMESTAMPTZ;
  v_agent RECORD;
  v_sales NUMERIC;
  v_final_rate NUMERIC;
  v_comm RECORD;
  v_expected_amt NUMERIC;
  v_diff NUMERIC;
  v_updates INTEGER := 0;
BEGIN
  v_month := COALESCE(p_sales_month, to_char(now() AT TIME ZONE 'Africa/Blantyre', 'YYYY-MM'));
  v_month_ts := (v_month || '-01 12:00:00 Africa/Blantyre')::timestamptz;

  -- 1. Release commissions that passed 7-day post-delivery clearance without dispute/refund
  UPDATE public.commissions c
  SET status = 'available'
  FROM public.orders o
  WHERE c.order_id = o.id
    AND c.status = 'confirmed'
    AND o.status = 'delivered'
    AND o.clearance_eligible_at IS NOT NULL
    AND o.clearance_eligible_at <= now();

  -- 2. Retrospective tier upgrade adjustments (non-destructive append to commission_adjustments)
  FOR v_agent IN SELECT DISTINCT agent_id FROM public.commissions WHERE sales_month = v_month AND status NOT IN ('reversed')
  LOOP
    v_sales := public.get_monthly_delivered_sales(v_agent.agent_id, v_month_ts);
    v_final_rate := public.resolve_tier_rate_from_sales(v_sales);

    FOR v_comm IN
      SELECT c.*, o.cac_total
      FROM public.commissions c
      JOIN public.orders o ON o.id = c.order_id
      WHERE c.agent_id = v_agent.agent_id
        AND c.sales_month = v_month
        AND c.status IN ('confirmed', 'available', 'scheduled', 'transferred', 'reconciled', 'paid')
        AND COALESCE(c.tier_rate_applied, 8.00) < v_final_rate
    LOOP
      v_expected_amt := LEAST(COALESCE(v_comm.cac_total, 0), COALESCE(v_comm.cost_basis_snapshot, 0) * (v_final_rate / 100.0));
      v_diff := GREATEST(0, v_expected_amt - v_comm.amount);
      IF v_diff > 0 THEN
        INSERT INTO public.commission_adjustments (
          agent_id, order_id, sales_month, adjustment_type, amount, old_rate, new_rate, notes, idempotency_key
        )
        VALUES (
          v_agent.agent_id, v_comm.order_id, v_month, 'tier_upgrade', v_diff,
          v_comm.tier_rate_applied, v_final_rate,
          'Month-end retrospective tier upgrade adjustment',
          'tierupd:' || v_comm.order_id::text || ':' || v_final_rate::text
        )
        ON CONFLICT (idempotency_key) DO NOTHING;
        v_updates := v_updates + 1;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_updates;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 14. Authoritative Agent Payable Balance (separates provisional vs cleared available balance, never negative)
CREATE OR REPLACE FUNCTION public.get_agent_balance(p_agent_id UUID)
RETURNS NUMERIC AS $$
DECLARE
  v_cleared_commissions NUMERIC := 0;
  v_adjustments NUMERIC := 0;
  v_payouts NUMERIC := 0;
BEGIN
  SELECT COALESCE(SUM(amount), 0) INTO v_cleared_commissions
  FROM public.commissions
  WHERE agent_id = p_agent_id
    AND status IN ('available', 'scheduled', 'transferred', 'reconciled', 'approved', 'paid');

  SELECT COALESCE(SUM(amount), 0) INTO v_adjustments
  FROM public.commission_adjustments
  WHERE agent_id = p_agent_id;

  SELECT COALESCE(SUM(amount), 0) INTO v_payouts
  FROM public.agent_payouts
  WHERE agent_id = p_agent_id AND status != 'rejected';

  RETURN GREATEST(0, (v_cleared_commissions + v_adjustments) - v_payouts);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
