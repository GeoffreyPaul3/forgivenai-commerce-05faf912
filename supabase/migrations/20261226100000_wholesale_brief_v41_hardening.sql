-- ============================================================================
-- MIGRATION: FSC Wholesale v4.1 Hardening, RLS Protection, Supply Gate,
-- Multi-Item Basket Orders, Fulfilment Condition Checks & Audit Integrity
-- ============================================================================

-- 1. Helper: Authorised FSC Wholesale Staff Check (Admin or RBAC wholesale/finance/ops/bizdev permissions)
CREATE OR REPLACE FUNCTION public.has_wholesale_staff_access(p_perm_codes TEXT[] DEFAULT ARRAY['all.manage','wholesale.view','wholesale.manage'])
RETURNS BOOLEAN AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'admin' AND status = 'approved') THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_positions up
    JOIN public.position_permissions pp ON pp.position_id = up.position_id
    JOIN public.permissions perm ON perm.id = pp.permission_id
    WHERE up.user_id = v_uid
      AND (perm.code = 'all.manage' OR perm.code = ANY(p_perm_codes))
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

-- 2. Extend public.orders for Supply Confirmation Gate & Fulfilment Condition Check
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS supply_confirmed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS supply_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS supply_confirmed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS condition_checked BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS condition_checked_by TEXT,
  ADD COLUMN IF NOT EXISTS condition_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS packing_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS packing_material_notes TEXT,
  ADD COLUMN IF NOT EXISTS handover_notes TEXT,
  ADD COLUMN IF NOT EXISTS late_payment_resolution_note TEXT;

-- Backfill supply_confirmed for any existing wholesale orders that already confirmed stock or paid
UPDATE public.orders
SET supply_confirmed = true,
    supply_confirmed_at = COALESCE(supply_confirmed_at, created_at),
    payment_requested_at = COALESCE(payment_requested_at, created_at)
WHERE order_type = 'wholesale'
  AND (stock_confirmed = true OR payment_status IN ('paid', 'pending_verification', 'underpaid', 'overpaid'));

-- 3. Restrict Sensitive Acquisition Costs & Margins via Safe Public Catalogue View + Strict RLS
DROP VIEW IF EXISTS public.wholesale_catalogue_public;
CREATE VIEW public.wholesale_catalogue_public AS
SELECT
  wp.id,
  wp.product_id,
  wp.sku,
  wp.name,
  wp.description,
  wp.category,
  wp.subcategory,
  wp.product_type,
  wp.selling_unit,
  wp.contents_per_unit,
  wp.contents_description,
  wp.tax_classification,
  wp.output_vat_amount,
  wp.wholesale_price,
  wp.min_order_qty,
  wp.qty_increment,
  wp.stock_quantity,
  wp.reserved_quantity,
  GREATEST(0, wp.stock_quantity - wp.reserved_quantity) AS available_quantity,
  wp.quote_expiry_hours,
  wp.images,
  wp.is_published,
  wp.status,
  wp.created_at,
  wp.updated_at,
  COALESCE(pp.vat_registered, false) AS fsc_vat_registered,
  COALESCE(pp.vat_pricing_rate, pp.tax_rate, 17.50) AS vat_rate_pct
FROM public.wholesale_products wp
LEFT JOIN LATERAL (
  SELECT vat_registered, vat_pricing_rate, tax_rate
  FROM public.pricing_policies
  WHERE is_active = true
  LIMIT 1
) pp ON true
WHERE wp.status = 'active';

GRANT SELECT ON public.wholesale_catalogue_public TO authenticated;

-- Tighten RLS on sensitive wholesale tables
DROP POLICY IF EXISTS "Wholesale products viewable by authenticated" ON public.wholesale_products;
DROP POLICY IF EXISTS "Wholesale products manageable by staff" ON public.wholesale_products;
CREATE POLICY "Wholesale staff view raw products with costs"
  ON public.wholesale_products FOR SELECT TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['wholesale.view','wholesale.manage','finance.view','vendors.view','orders.view']));
CREATE POLICY "Wholesale staff manage products"
  ON public.wholesale_products FOR ALL TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['wholesale.manage','products.create','products.edit']))
  WITH CHECK (public.has_wholesale_staff_access(ARRAY['wholesale.manage','products.create','products.edit']));

DROP POLICY IF EXISTS "Authenticated read wholesale audit logs" ON public.wholesale_cost_audit_logs;
DROP POLICY IF EXISTS "Authenticated insert wholesale audit logs" ON public.wholesale_cost_audit_logs;
CREATE POLICY "Staff view wholesale audit logs"
  ON public.wholesale_cost_audit_logs FOR SELECT TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['audit.view','finance.view','wholesale.view','wholesale.manage']));
CREATE POLICY "Staff insert wholesale audit logs"
  ON public.wholesale_cost_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.verify_payment','payments.approve','wholesale.approve_claims']));

DROP POLICY IF EXISTS "Wholesale units readable by authenticated" ON public.wholesale_units;
DROP POLICY IF EXISTS "Wholesale units manageable by authenticated staff" ON public.wholesale_units;
CREATE POLICY "Wholesale units readable by authenticated"
  ON public.wholesale_units FOR SELECT TO authenticated USING (true);
CREATE POLICY "Wholesale units manageable by authorised staff"
  ON public.wholesale_units FOR ALL TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['wholesale.manage','products.create','products.edit']))
  WITH CHECK (public.has_wholesale_staff_access(ARRAY['wholesale.manage','products.create','products.edit']));

DROP POLICY IF EXISTS "Authenticated view wholesalers" ON public.wholesalers;
DROP POLICY IF EXISTS "Authenticated manage wholesalers" ON public.wholesalers;
CREATE POLICY "View own or staff view wholesalers"
  ON public.wholesalers FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_wholesale_staff_access(ARRAY['wholesale.view','wholesale.manage','wholesale.approve_reseller','vendors.view','bizdev.view','orders.view','finance.view']));
CREATE POLICY "Staff manage wholesalers"
  ON public.wholesalers FOR ALL TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.approve_reseller','vendors.approve']))
  WITH CHECK (public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.approve_reseller','vendors.approve']));

DROP POLICY IF EXISTS "Authenticated manage bank receipts" ON public.wholesale_bank_receipts;
CREATE POLICY "Resellers view own or staff view receipts"
  ON public.wholesale_bank_receipts FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.wholesalers w WHERE w.id = wholesaler_id AND w.user_id = auth.uid())
    OR public.has_wholesale_staff_access(ARRAY['wholesale.view','wholesale.verify_payment','payments.approve','finance.view','orders.view'])
  );
CREATE POLICY "Resellers submit own bank receipts"
  ON public.wholesale_bank_receipts FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending_verification' AND (
      EXISTS (SELECT 1 FROM public.wholesalers w WHERE w.id = wholesaler_id AND w.user_id = auth.uid() AND w.status = 'active')
      OR public.has_wholesale_staff_access(ARRAY['wholesale.verify_payment','payments.approve','wholesale.manage'])
    )
  );
CREATE POLICY "Finance manage bank receipts"
  ON public.wholesale_bank_receipts FOR UPDATE TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['wholesale.verify_payment','payments.approve']))
  WITH CHECK (public.has_wholesale_staff_access(ARRAY['wholesale.verify_payment','payments.approve']));

DROP POLICY IF EXISTS "Authenticated manage wholesale claims" ON public.wholesale_claims;
CREATE POLICY "Resellers view own or staff view claims"
  ON public.wholesale_claims FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.wholesalers w WHERE w.id = wholesaler_id AND w.user_id = auth.uid())
    OR public.has_wholesale_staff_access(ARRAY['wholesale.view','wholesale.approve_claims','orders.view','finance.view'])
  );
CREATE POLICY "Resellers submit own claims"
  ON public.wholesale_claims FOR INSERT TO authenticated
  WITH CHECK (
    status IN ('open', 'investigating') AND (
      EXISTS (SELECT 1 FROM public.wholesalers w WHERE w.id = wholesaler_id AND w.user_id = auth.uid())
      OR public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.approve_claims'])
    )
  );
CREATE POLICY "Staff resolve claims"
  ON public.wholesale_claims FOR UPDATE TO authenticated
  USING (public.has_wholesale_staff_access(ARRAY['wholesale.approve_claims','wholesale.manage','finance.view','payments.approve']))
  WITH CHECK (public.has_wholesale_staff_access(ARRAY['wholesale.approve_claims','wholesale.manage','finance.view','payments.approve']));

-- 4. Strengthen Product Entry Pricing Trigger (Enforce Exception Note on Bale Range / Negative Earning Room before Publishing)
CREATE OR REPLACE FUNCTION public.calculate_wholesale_product_price()
RETURNS TRIGGER AS $$
DECLARE
  v_policy RECORD;
  v_vat_dec NUMERIC := 0.175;
  v_vat_registered BOOLEAN := false;
  v_round_inc NUMERIC := 100.0;
  v_min_bale NUMERIC := 50000.0;
  v_max_bale NUMERIC := 150000.0;
  v_net_cost NUMERIC;
  v_planned_markup NUMERIC;
  v_subtotal NUMERIC;
  v_vat_applicable BOOLEAN;
  v_raw_final NUMERIC;
  v_final NUMERIC;
  v_net_rev NUMERIC;
  v_unit RECORD;
  v_base_wholesale NUMERIC;
BEGIN
  IF NEW.landed_cost_gross IS NULL OR NEW.landed_cost_gross <= 0 THEN
    RAISE EXCEPTION 'Required wholesale landed/acquisition cost must be greater than zero.';
  END IF;

  IF NEW.selling_unit IS NULL OR btrim(NEW.selling_unit) = '' THEN
    RAISE EXCEPTION 'Selling unit is required for wholesale products.';
  END IF;

  SELECT * INTO v_unit FROM public.wholesale_units WHERE code = NEW.selling_unit LIMIT 1;
  IF v_unit.code IS NOT NULL AND NOT v_unit.is_fractional THEN
    IF NEW.min_order_qty <> floor(NEW.min_order_qty) OR NEW.qty_increment <> floor(NEW.qty_increment) THEN
      RAISE EXCEPTION 'Count-based selling unit (%) requires whole-number MOQ and quantity increments.', NEW.selling_unit;
    END IF;
  END IF;

  SELECT * INTO v_policy FROM public.pricing_policies WHERE is_active = true LIMIT 1;
  v_vat_dec := COALESCE(v_policy.vat_pricing_rate, v_policy.tax_rate, 17.50) / 100.0;
  v_vat_registered := COALESCE(v_policy.vat_registered, false);
  v_round_inc := GREATEST(1, COALESCE(v_policy.wholesale_rounding_increment, 100.00));
  v_min_bale := COALESCE(v_policy.wholesale_bale_markup_min, 50000.00);
  v_max_bale := COALESCE(v_policy.wholesale_bale_markup_max, 150000.00);

  IF NEW.vat_input_treatment = 'vat_inclusive_recoverable' AND NEW.has_valid_supplier_tax_invoice AND v_vat_dec > 0 THEN
    v_net_cost := ROUND((NEW.landed_cost_gross / (1.0 + v_vat_dec))::numeric, 6);
  ELSE
    v_net_cost := ROUND(NEW.landed_cost_gross::numeric, 6);
  END IF;

  IF NEW.product_type = 'second_hand_bale' THEN
    v_planned_markup := COALESCE(NEW.fixed_markup_amount, v_policy.wholesale_bale_default_markup, 100000.00);
    IF NEW.status = 'active'
       AND (v_planned_markup < v_min_bale OR v_planned_markup > v_max_bale)
       AND COALESCE(btrim(NEW.pricing_exception_note), '') = '' THEN
      RAISE EXCEPTION 'Second-hand bale markup MWK % is outside configured MWK %–% policy range. Record an approved pricing exception note before publishing.',
        v_planned_markup, v_min_bale, v_max_bale;
    END IF;
  ELSE
    v_planned_markup := ROUND((v_net_cost * (COALESCE(NEW.markup_pct, v_policy.wholesale_brand_new_markup_pct, 15.00) / 100.0))::numeric, 6);
  END IF;

  v_subtotal := v_net_cost + v_planned_markup;
  v_vat_applicable := v_vat_registered AND NEW.tax_classification = 'standard' AND v_vat_dec > 0;

  IF v_vat_applicable THEN
    v_raw_final := ROUND((v_subtotal * (1.0 + v_vat_dec))::numeric, 6);
  ELSE
    v_raw_final := ROUND(v_subtotal::numeric, 6);
  END IF;

  v_final := CEIL(v_raw_final / v_round_inc) * v_round_inc;

  -- Reseller earning room profitability check before publishing (Brief v4.1 Section 7)
  IF NEW.status = 'active' AND NEW.retail_compare_price IS NOT NULL AND NEW.retail_compare_price > 0 THEN
    v_base_wholesale := v_final / COALESCE(NULLIF(NEW.contents_per_unit, 0), 1);
    IF (NEW.retail_compare_price - v_base_wholesale) <= 0 AND COALESCE(btrim(NEW.pricing_exception_note), '') = '' THEN
      RAISE EXCEPTION 'Reseller earning room vs FSC retail price (MWK % vs retail MWK %) is zero or negative. Record an approved pricing exception note before publishing.',
        ROUND(v_base_wholesale, 2), NEW.retail_compare_price;
    END IF;
  END IF;

  IF v_vat_applicable THEN
    v_net_rev := ROUND((v_final / (1.0 + v_vat_dec))::numeric, 2);
    NEW.output_vat_amount := ROUND((v_final - v_net_rev)::numeric, 2);
  ELSE
    v_net_rev := v_final;
    NEW.output_vat_amount := 0;
  END IF;

  NEW.net_acquisition_cost := ROUND(v_net_cost, 2);
  NEW.planned_markup := ROUND(v_planned_markup, 2);
  NEW.realized_markup := ROUND(v_net_rev - NEW.net_acquisition_cost, 2);
  NEW.wholesale_price := v_final;
  NEW.cost_unit_label := COALESCE(NULLIF(btrim(NEW.cost_unit_label), ''), NEW.selling_unit);
  NEW.updated_at := now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 5. Sync extra reseller registration metadata (reseller_type, tin_number) on approval
CREATE OR REPLACE FUNCTION public.handle_profile_approval()
RETURNS TRIGGER AS $$
DECLARE
  v_reseller_type TEXT := 'reseller';
  v_tin TEXT := NULL;
BEGIN
  IF (NEW.status = 'approved') AND (TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status)) THEN
     IF NEW.role = 'vendor' THEN
        IF NOT EXISTS (SELECT 1 FROM public.vendors WHERE user_id = NEW.id) THEN
            INSERT INTO public.vendors (user_id, business_name, phone, address, category, payment_details)
            VALUES (
                NEW.id,
                COALESCE(NEW.business_name, COALESCE(NEW.full_name, 'New Vendor') || '''s Store'),
                COALESCE(NEW.phone, 'Pending Setup'),
                NEW.address,
                NEW.category,
                NEW.payment_details
            );
        END IF;

     ELSIF NEW.role = 'agent' THEN
        IF NOT EXISTS (SELECT 1 FROM public.agents WHERE user_id = NEW.id) THEN
            INSERT INTO public.agents (user_id, name, email, phone, referral_code, commission_rate)
            VALUES (
                NEW.id,
                COALESCE(NEW.full_name, 'New Agent'),
                NEW.email,
                NEW.phone,
                'AGT-' || UPPER(SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 6)),
                8.00
            )
            ON CONFLICT (referral_code) DO NOTHING;
        END IF;

     ELSIF NEW.role = 'wholesaler' THEN
        IF NEW.category IN ('reseller', 'sub_distributor', 'bulk_buyer', 'institutional') THEN
          v_reseller_type := NEW.category;
        END IF;
        IF NEW.payment_details IS NOT NULL AND (NEW.payment_details ? 'tin_number') THEN
          v_tin := NULLIF(btrim(NEW.payment_details->>'tin_number'), '');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.wholesalers WHERE user_id = NEW.id) THEN
            INSERT INTO public.wholesalers (
              user_id, business_name, contact_person, email, phone,
              address, category, reseller_type, tin_number, payment_details, status, approved_at
            )
            VALUES (
              NEW.id,
              COALESCE(NEW.business_name, COALESCE(NEW.full_name, 'New Reseller') || ' Wholesale'),
              NEW.full_name,
              NEW.email,
              COALESCE(NEW.phone, 'Pending Setup'),
              NEW.address,
              NEW.category,
              v_reseller_type,
              v_tin,
              COALESCE(NEW.payment_details, '{}'::jsonb),
              'active',
              now()
            );
        END IF;
     END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. Wholesale Multi-Item Basket RPC + Server Increment Check + Supply Gate Before Requesting Payment
CREATE OR REPLACE FUNCTION public.place_wholesale_basket_order(
  p_wholesaler_id UUID,
  p_items JSONB, -- [{ wholesale_product_id, quantity }]
  p_notes TEXT DEFAULT NULL,
  p_assigned_staff_name TEXT DEFAULT 'Wholesale & Reseller Sales Officer'
)
RETURNS public.orders AS $$
DECLARE
  v_reseller RECORD;
  v_entry JSONB;
  v_wprod RECORD;
  v_unit RECORD;
  v_qty NUMERIC;
  v_available NUMERIC;
  v_steps NUMERIC;
  v_items_snapshot JSONB := '[]'::jsonb;
  v_order_ref TEXT;
  v_total NUMERIC := 0;
  v_total_qty NUMERIC := 0;
  v_max_expiry_hours INTEGER := 48;
  v_types TEXT[] := ARRAY[]::TEXT[];
  v_units TEXT[] := ARRAY[]::TEXT[];
  v_prod_type TEXT := 'brand_new';
  v_selling_unit TEXT := 'unit/piece';
  v_expires TIMESTAMPTZ;
  v_order public.orders;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one wholesale product line is required.';
  END IF;

  SELECT * INTO v_reseller FROM public.wholesalers WHERE id = p_wholesaler_id;
  IF v_reseller.id IS NULL THEN
    RAISE EXCEPTION 'Wholesale reseller account not found.';
  END IF;
  IF v_reseller.status <> 'active' THEN
    RAISE EXCEPTION 'Approved wholesale reseller access is required (current status: %).', v_reseller.status;
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_entry->>'quantity')::numeric, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Order quantity must be positive.';
    END IF;

    SELECT * INTO v_wprod
    FROM public.wholesale_products
    WHERE id = NULLIF(v_entry->>'wholesale_product_id', '')::uuid
    FOR UPDATE;

    IF v_wprod.id IS NULL OR v_wprod.status <> 'active' THEN
      RAISE EXCEPTION 'Selected wholesale product is unavailable or inactive.';
    END IF;

    SELECT * INTO v_unit FROM public.wholesale_units WHERE code = v_wprod.selling_unit;
    IF NOT COALESCE(v_unit.is_fractional, false) AND v_qty <> floor(v_qty) THEN
      RAISE EXCEPTION 'Count-based unit (%) for % requires a whole-number quantity.', v_wprod.selling_unit, v_wprod.name;
    END IF;

    IF v_qty < v_wprod.min_order_qty THEN
      RAISE EXCEPTION 'Quantity (%) for % is below MOQ (%).', v_qty, v_wprod.name, v_wprod.min_order_qty;
    END IF;

    IF COALESCE(v_wprod.qty_increment, 1) > 0 THEN
      v_steps := (v_qty - v_wprod.min_order_qty) / v_wprod.qty_increment;
      IF ABS(v_steps - ROUND(v_steps)) > 0.0001 THEN
        RAISE EXCEPTION 'Quantity (%) for % must step by increment % starting from MOQ %.',
          v_qty, v_wprod.name, v_wprod.qty_increment, v_wprod.min_order_qty;
      END IF;
    END IF;

    v_available := GREATEST(0, v_wprod.stock_quantity - v_wprod.reserved_quantity);
    IF v_qty > v_available THEN
      RAISE EXCEPTION 'Insufficient wholesale available stock for % (% available vs % requested).',
        v_wprod.name, v_available, v_qty;
    END IF;

    UPDATE public.wholesale_products
    SET reserved_quantity = reserved_quantity + v_qty, updated_at = now()
    WHERE id = v_wprod.id;

    v_total := v_total + ROUND((v_wprod.wholesale_price * v_qty)::numeric, 2);
    v_total_qty := v_total_qty + v_qty;
    v_max_expiry_hours := GREATEST(v_max_expiry_hours, COALESCE(v_wprod.quote_expiry_hours, 48));
    v_types := array_append(v_types, v_wprod.product_type);
    v_units := array_append(v_units, v_wprod.selling_unit);

    v_items_snapshot := v_items_snapshot || jsonb_build_array(
      jsonb_build_object(
        'wholesale_product_id', v_wprod.id,
        'product_id', v_wprod.product_id,
        'name', v_wprod.name,
        'product_type', v_wprod.product_type,
        'selling_unit', v_wprod.selling_unit,
        'contents_per_unit', v_wprod.contents_per_unit,
        'quantity', v_qty,
        'price', v_wprod.wholesale_price,
        'net_acquisition_cost', v_wprod.net_acquisition_cost,
        'planned_markup', v_wprod.planned_markup,
        'realized_markup', v_wprod.realized_markup,
        'output_vat_amount', v_wprod.output_vat_amount
      )
    );
  END LOOP;

  IF array_length(ARRAY(SELECT DISTINCT x FROM unnest(v_types) x), 1) > 1 THEN
    v_prod_type := 'mixed';
  ELSE
    v_prod_type := COALESCE(v_types[1], 'brand_new');
  END IF;

  IF array_length(ARRAY(SELECT DISTINCT x FROM unnest(v_units) x), 1) > 1 THEN
    v_selling_unit := 'mixed units';
  ELSE
    v_selling_unit := COALESCE(v_units[1], 'unit/piece');
  END IF;

  v_order_ref := 'WS-' || to_char(now() AT TIME ZONE 'Africa/Blantyre', 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 5));
  v_expires := now() + (v_max_expiry_hours || ' hours')::interval;

  INSERT INTO public.orders (
    customer_name, customer_phone, customer_email, items, total, currency,
    status, channel, order_source_type, order_type, order_reference,
    wholesaler_id, reseller_name, wholesale_product_type, selling_unit,
    wholesale_quantity, payment_method, payment_status,
    supply_confirmed, stock_confirmed, stock_deducted, packing_released,
    assigned_staff_name, quote_expires_at, notes
  )
  VALUES (
    v_reseller.business_name,
    v_reseller.phone,
    v_reseller.email,
    v_items_snapshot,
    v_total,
    'MWK',
    'pending',
    'wholesale',
    'wholesale',
    'wholesale',
    v_order_ref,
    v_reseller.id,
    v_reseller.business_name,
    v_prod_type,
    v_selling_unit,
    v_total_qty,
    'bank_transfer',
    'pending',
    false, -- Supply must be confirmed by Operations/BD before payment request
    false,
    false,
    false,
    COALESCE(NULLIF(p_assigned_staff_name, ''), v_reseller.assigned_officer_name, 'Wholesale & Reseller Sales Officer'),
    v_expires,
    p_notes
  )
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Keep single-item RPC signature backwards compatible by delegating to basket RPC
CREATE OR REPLACE FUNCTION public.place_wholesale_order(
  p_wholesaler_id UUID,
  p_wholesale_product_id UUID,
  p_quantity NUMERIC,
  p_notes TEXT DEFAULT NULL,
  p_assigned_staff_name TEXT DEFAULT 'Wholesale & Reseller Sales Officer'
)
RETURNS public.orders AS $$
BEGIN
  RETURN public.place_wholesale_basket_order(
    p_wholesaler_id,
    jsonb_build_array(jsonb_build_object('wholesale_product_id', p_wholesale_product_id, 'quantity', p_quantity)),
    p_notes,
    p_assigned_staff_name
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 7. Step 2 RPC: Operations / BD Confirms Supply Availability BEFORE Requesting Bank Payment
CREATE OR REPLACE FUNCTION public.confirm_wholesale_supply_and_request_payment(
  p_order_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.orders AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders;
  v_item JSONB;
  v_wprod RECORD;
  v_qty NUMERIC;
  v_expiry_hours INTEGER := 48;
BEGIN
  IF NOT public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.manage_stock','inventory.edit','orders.edit']) THEN
    RAISE EXCEPTION 'Forbidden: Only Operations or authorised Wholesale staff may confirm supply availability.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL OR v_order.order_type <> 'wholesale' THEN
    RAISE EXCEPTION 'Wholesale order not found.';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
    SELECT * INTO v_wprod
    FROM public.wholesale_products
    WHERE id = NULLIF(v_item->>'wholesale_product_id', '')::uuid;

    IF v_wprod.id IS NOT NULL THEN
      IF v_wprod.stock_quantity < v_qty THEN
        RAISE EXCEPTION 'Insufficient physical supply on hand for % (need %, have %).', v_wprod.name, v_qty, v_wprod.stock_quantity;
      END IF;
      v_expiry_hours := GREATEST(v_expiry_hours, COALESCE(v_wprod.quote_expiry_hours, 48));
    END IF;
  END LOOP;

  UPDATE public.orders
  SET
    supply_confirmed = true,
    supply_confirmed_at = COALESCE(supply_confirmed_at, now()),
    supply_confirmed_by = COALESCE(supply_confirmed_by, v_uid),
    stock_confirmed = true,
    payment_requested_at = COALESCE(payment_requested_at, now()),
    quote_expires_at = now() + (v_expiry_hours || ' hours')::interval,
    notes = CASE WHEN COALESCE(btrim(p_notes), '') <> '' THEN COALESCE(notes || ' | Supply Note: ', 'Supply Note: ') || p_notes ELSE notes END
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 8. Late Expired Quote Resolution RPC (Brief Section 7: "Late payment after stock expires requires staff resolution.")
CREATE OR REPLACE FUNCTION public.resolve_late_expired_wholesale_order(
  p_order_id UUID,
  p_action TEXT, -- 'extend_and_reconfirm' | 'cancel_and_restore'
  p_note TEXT DEFAULT NULL
)
RETURNS public.orders AS $$
DECLARE
  v_order public.orders;
  v_item JSONB;
  v_qty NUMERIC;
BEGIN
  IF NOT public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.manage_stock','wholesale.verify_payment','payments.approve']) THEN
    RAISE EXCEPTION 'Forbidden: Authorised Wholesale/Operations/Finance staff required.';
  END IF;

  IF p_action = 'cancel_and_restore' THEN
    UPDATE public.orders
    SET late_payment_resolution_note = COALESCE(p_note, 'Expired unpaid reservation cancelled by staff')
    WHERE id = p_order_id;
    RETURN public.cancel_expired_wholesale_order(p_order_id);
  ELSIF p_action = 'extend_and_reconfirm' THEN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF v_order.id IS NULL OR v_order.order_type <> 'wholesale' THEN
      RAISE EXCEPTION 'Wholesale order not found.';
    END IF;
    -- Ensure reserved stock still has physical backing
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
    LOOP
      v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
      IF EXISTS (
        SELECT 1 FROM public.wholesale_products
        WHERE id = NULLIF(v_item->>'wholesale_product_id', '')::uuid
          AND stock_quantity < v_qty
      ) THEN
        RAISE EXCEPTION 'Cannot re-confirm expired order: physical wholesale stock is no longer sufficient.';
      END IF;
    END LOOP;

    UPDATE public.orders
    SET
      supply_confirmed = true,
      stock_confirmed = true,
      quote_expires_at = now() + INTERVAL '48 hours',
      late_payment_resolution_note = COALESCE(p_note, 'Quote reservation extended 48h after staff supply verification')
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    RETURN v_order;
  ELSE
    RAISE EXCEPTION 'Invalid late resolution action: %', p_action;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 9. Update Stock Confirmation & Fulfilment Packing Release (includes Condition Check & Material Notes)
CREATE OR REPLACE FUNCTION public.confirm_wholesale_stock_and_release(
  p_order_id UUID,
  p_confirm_stock BOOLEAN DEFAULT true,
  p_release_packing BOOLEAN DEFAULT true,
  p_actual_handling_cost NUMERIC DEFAULT NULL
)
RETURNS public.orders AS $$
DECLARE
  v_order public.orders;
  v_item JSONB;
  v_wprod RECORD;
  v_qty NUMERIC;
  v_base_qty INTEGER;
  v_next_status TEXT;
BEGIN
  IF NOT public.has_wholesale_staff_access(ARRAY['wholesale.manage','wholesale.manage_stock','fulfillment.manage','orders.edit','inventory.edit']) THEN
    RAISE EXCEPTION 'Forbidden: Only authorised FSC Operations or Fulfilment staff may confirm stock and release packing.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL OR v_order.order_type <> 'wholesale' THEN
    RAISE EXCEPTION 'Wholesale order not found.';
  END IF;

  IF p_release_packing AND v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Cannot release wholesale order to packing until Finance independently confirms received bank payment.';
  END IF;

  IF v_order.quote_expires_at IS NOT NULL AND now() > v_order.quote_expires_at AND v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Wholesale quote reservation expired at %. Staff must resolve quote expiry before release.', v_order.quote_expires_at;
  END IF;

  IF p_confirm_stock AND NOT v_order.stock_deducted THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
    LOOP
      v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
      SELECT * INTO v_wprod
      FROM public.wholesale_products
      WHERE id = NULLIF(v_item->>'wholesale_product_id', '')::uuid
      FOR UPDATE;

      IF v_wprod.id IS NOT NULL THEN
        IF v_wprod.stock_quantity < v_qty THEN
          RAISE EXCEPTION 'Insufficient wholesale stock on hand for % (need %, have %).', v_wprod.name, v_qty, v_wprod.stock_quantity;
        END IF;

        UPDATE public.wholesale_products
        SET
          stock_quantity = GREATEST(0, stock_quantity - v_qty),
          reserved_quantity = GREATEST(0, reserved_quantity - v_qty),
          updated_at = now()
        WHERE id = v_wprod.id;

        IF v_wprod.product_id IS NOT NULL THEN
          v_base_qty := ROUND(v_qty * COALESCE(v_wprod.contents_per_unit, 1))::integer;
          UPDATE public.products
          SET stock_quantity = GREATEST(0, stock_quantity - v_base_qty)
          WHERE id = v_wprod.product_id;
        END IF;
      END IF;
    END LOOP;
  END IF;

  v_next_status := CASE
    WHEN p_release_packing AND v_order.payment_status = 'paid' AND (p_confirm_stock OR v_order.stock_confirmed) THEN 'processing'
    ELSE v_order.status
  END;

  UPDATE public.orders
  SET
    supply_confirmed = true,
    stock_confirmed = COALESCE(p_confirm_stock, v_order.stock_confirmed),
    stock_deducted = CASE WHEN p_confirm_stock THEN true ELSE v_order.stock_deducted END,
    packing_released = CASE WHEN p_release_packing AND v_order.payment_status = 'paid' THEN true ELSE v_order.packing_released END,
    wholesale_actual_handling_cost = COALESCE(p_actual_handling_cost, v_order.wholesale_actual_handling_cost),
    net_fsc_contribution = GREATEST(0, COALESCE(v_order.fsc_markup_total, 0) - COALESCE(p_actual_handling_cost, v_order.wholesale_actual_handling_cost, 0)),
    status = v_next_status
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Allow Finance to also match/assign unmatched receipts to an order later
CREATE OR REPLACE FUNCTION public.match_wholesale_bank_receipt(
  p_receipt_id UUID,
  p_order_id UUID,
  p_decision TEXT DEFAULT 'verified',
  p_verified_amount NUMERIC DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.wholesale_bank_receipts AS $$
DECLARE
  v_order RECORD;
  v_receipt public.wholesale_bank_receipts;
BEGIN
  IF NOT public.has_wholesale_staff_access(ARRAY['wholesale.verify_payment','payments.approve']) THEN
    RAISE EXCEPTION 'Forbidden: Finance confirmation permission required.';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND order_type = 'wholesale';
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Wholesale order not found.';
  END IF;

  UPDATE public.wholesale_bank_receipts
  SET
    order_id = p_order_id,
    wholesaler_id = v_order.wholesaler_id,
    amount_expected = v_order.total
  WHERE id = p_receipt_id;

  SELECT * INTO v_receipt FROM public.verify_wholesale_bank_receipt(p_receipt_id, p_decision, p_verified_amount, p_notes);
  RETURN v_receipt;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 10. Hard DB Gate: Prevent Direct Status Jumps to Processing/Shipped/Delivered on Wholesale Orders Before Payment & Stock Confirmation
CREATE OR REPLACE FUNCTION public.enforce_wholesale_order_gates()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.order_type = 'wholesale' AND (OLD.status IS DISTINCT FROM NEW.status) THEN
    IF NEW.status IN ('processing', 'shipped', 'delivered') THEN
      IF NEW.payment_status <> 'paid' THEN
        RAISE EXCEPTION 'Wholesale packing & dispatch blocked: Finance payment verification has not confirmed funds received.';
      END IF;
      IF NOT COALESCE(NEW.stock_confirmed, false) THEN
        RAISE EXCEPTION 'Wholesale packing & dispatch blocked: Operations stock availability has not been confirmed.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trigger_enforce_wholesale_order_gates ON public.orders;
CREATE TRIGGER trigger_enforce_wholesale_order_gates
BEFORE UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_wholesale_order_gates();

-- Prevent duplicate refunds on wholesale claims & cap credit note to order total
CREATE OR REPLACE FUNCTION public.guard_wholesale_claims()
RETURNS TRIGGER AS $$
DECLARE
  v_order_total NUMERIC := 0;
BEGIN
  SELECT COALESCE(total, 0) INTO v_order_total FROM public.orders WHERE id = NEW.order_id;
  IF COALESCE(NEW.credit_note_amount, 0) > v_order_total THEN
    RAISE EXCEPTION 'Credit note amount (MWK %) cannot exceed original order value (MWK %).',
      NEW.credit_note_amount, v_order_total;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.refund_issued = true AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'Refund/credit already issued for this wholesale claim — duplicate payout prevented.';
  END IF;
  IF NEW.status = 'settled' AND NEW.remedy_type IN ('partial_refund', 'credit_note') THEN
    NEW.refund_issued := true;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trigger_guard_wholesale_claims ON public.wholesale_claims;
CREATE TRIGGER trigger_guard_wholesale_claims
BEFORE INSERT OR UPDATE ON public.wholesale_claims
FOR EACH ROW EXECUTE FUNCTION public.guard_wholesale_claims();

-- Also isolate retail agent stats trigger cleanly so wholesale orders never increment agent stats
CREATE OR REPLACE FUNCTION public.update_agent_stats()
RETURNS TRIGGER AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR TG_OP = 'UPDATE') THEN
    IF (TG_TABLE_NAME = 'orders') THEN
      IF NEW.order_type = 'wholesale' THEN
        RETURN NEW;
      END IF;
      IF (NEW.agent_id IS NOT NULL AND NEW.status IN ('paid', 'processing', 'shipped', 'delivered')) THEN
        UPDATE public.agents
        SET total_sales = (
              SELECT COALESCE(SUM(total), 0)
              FROM public.orders
              WHERE agent_id = NEW.agent_id
                AND COALESCE(order_type, 'retail') <> 'wholesale'
                AND status IN ('paid', 'processing', 'shipped', 'delivered')
            ),
            total_orders = (
              SELECT COUNT(*)
              FROM public.orders
              WHERE agent_id = NEW.agent_id
                AND COALESCE(order_type, 'retail') <> 'wholesale'
                AND status IN ('paid', 'processing', 'shipped', 'delivered')
            )
        WHERE id = NEW.agent_id;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
