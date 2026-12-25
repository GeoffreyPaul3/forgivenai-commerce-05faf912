-- ============================================================================
-- MIGRATION: FSC Wholesale / Resellers Module (Developer Brief Version 4.1)
-- Extends existing actor architecture (mirroring vendors & agents), shared orders,
-- selling units, VAT-01 & markup triggers, bank receipt verification, claims,
-- and RBAC permissions without altering retail V3.0 math or order flows.
-- ============================================================================

-- 1. Extend pricing_policies with Wholesale v4.1 configurable controls
ALTER TABLE public.pricing_policies
  ADD COLUMN IF NOT EXISTS wholesale_brand_new_markup_pct NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  ADD COLUMN IF NOT EXISTS wholesale_bale_default_markup NUMERIC(15,2) NOT NULL DEFAULT 100000.00,
  ADD COLUMN IF NOT EXISTS wholesale_bale_markup_min NUMERIC(15,2) NOT NULL DEFAULT 50000.00,
  ADD COLUMN IF NOT EXISTS wholesale_bale_markup_max NUMERIC(15,2) NOT NULL DEFAULT 150000.00,
  ADD COLUMN IF NOT EXISTS wholesale_rounding_increment NUMERIC(10,2) NOT NULL DEFAULT 100.00,
  ADD COLUMN IF NOT EXISTS wholesale_quote_expiry_hours INTEGER NOT NULL DEFAULT 48;

-- Seed FSC Bank Transfer details & Wholesale operational settings
INSERT INTO public.settings (key, value, description)
VALUES
  ('fsc_bank_name', 'National Bank of Malawi', 'Default FSC bank name displayed on wholesale transfer instructions'),
  ('fsc_bank_account_name', 'Forgiven Shopping Centre', 'FSC bank account name for wholesale direct transfers'),
  ('fsc_bank_account_number', 'Pending Finance Setup', 'FSC bank account number for wholesale transfers'),
  ('fsc_bank_branch', 'Lilongwe / City Centre', 'FSC bank branch for wholesale transfers'),
  ('wholesale_sales_officer_name', 'Business Development & Merchandising Desk', 'Assigned officer handling daily wholesale & reseller enquiries'),
  ('wholesale_rounding_increment', '100', 'Upward rounding increment for wholesale catalog pricing (MWK)')
ON CONFLICT (key) DO NOTHING;

-- 2. Storage bucket for Wholesale Bank Transfer Proofs & Claim Evidence
INSERT INTO storage.buckets (id, name, public)
VALUES ('wholesale-proofs', 'wholesale-proofs', true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'objects' AND schemaname = 'storage' AND policyname = 'Public Access for wholesale-proofs'
  ) THEN
    CREATE POLICY "Public Access for wholesale-proofs"
      ON storage.objects FOR SELECT USING (bucket_id = 'wholesale-proofs');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'objects' AND schemaname = 'storage' AND policyname = 'Authenticated Upload for wholesale-proofs'
  ) THEN
    CREATE POLICY "Authenticated Upload for wholesale-proofs"
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'wholesale-proofs');
  END IF;
END $$;

-- 3. Wholesalers / Resellers actor table (mirrors public.vendors & public.agents)
CREATE TABLE IF NOT EXISTS public.wholesalers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  business_name TEXT NOT NULL,
  contact_person TEXT,
  email TEXT,
  phone TEXT NOT NULL,
  location TEXT,
  address TEXT,
  category TEXT,
  reseller_type TEXT NOT NULL DEFAULT 'reseller'
    CHECK (reseller_type IN ('reseller', 'sub_distributor', 'bulk_buyer', 'institutional')),
  tin_number TEXT,
  vat_registered BOOLEAN NOT NULL DEFAULT false,
  payment_details JSONB DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('pending', 'active', 'limited', 'suspended')),
  assigned_officer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_officer_name TEXT DEFAULT 'Wholesale & Reseller Sales Officer',
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_spent NUMERIC(15,2) NOT NULL DEFAULT 0,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wholesalers_user_id ON public.wholesalers(user_id) WHERE user_id IS NOT NULL;

ALTER TABLE public.wholesalers ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesalers' AND policyname = 'Authenticated view wholesalers') THEN
    CREATE POLICY "Authenticated view wholesalers"
      ON public.wholesalers FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesalers' AND policyname = 'Authenticated manage wholesalers') THEN
    CREATE POLICY "Authenticated manage wholesalers"
      ON public.wholesalers FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Update profile approval trigger so approved 'wholesaler' accounts auto-provision into public.wholesalers
CREATE OR REPLACE FUNCTION public.handle_profile_approval()
RETURNS TRIGGER AS $$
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
        IF NOT EXISTS (SELECT 1 FROM public.wholesalers WHERE user_id = NEW.id) THEN
            INSERT INTO public.wholesalers (
              user_id, business_name, contact_person, email, phone,
              address, category, payment_details, status, approved_at
            )
            VALUES (
              NEW.id,
              COALESCE(NEW.business_name, COALESCE(NEW.full_name, 'New Reseller') || ' Wholesale'),
              NEW.full_name,
              NEW.email,
              COALESCE(NEW.phone, 'Pending Setup'),
              NEW.address,
              NEW.category,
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

-- 4. Wholesale Selling Units Registry (19 standard options + custom units by authorised staff)
CREATE TABLE IF NOT EXISTS public.wholesale_units (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  is_fractional BOOLEAN NOT NULL DEFAULT false,
  default_conversion_qty NUMERIC(12,3),
  conversion_base_label TEXT,
  applicable_categories TEXT[] NOT NULL DEFAULT ARRAY['all']::TEXT[],
  is_custom BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.wholesale_units ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_units' AND policyname = 'Wholesale units readable by authenticated') THEN
    CREATE POLICY "Wholesale units readable by authenticated"
      ON public.wholesale_units FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_units' AND policyname = 'Wholesale units manageable by authenticated staff') THEN
    CREATE POLICY "Wholesale units manageable by authenticated staff"
      ON public.wholesale_units FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

INSERT INTO public.wholesale_units (code, label, is_fractional, default_conversion_qty, conversion_base_label, applicable_categories, is_custom)
VALUES
  ('unit/piece', 'Unit / Piece', false, 1, 'piece', ARRAY['all'], false),
  ('pair', 'Pair', false, 1, 'pair', ARRAY['Shoes', 'Clothing', 'Accessories'], false),
  ('set', 'Set', false, NULL, 'pieces', ARRAY['Clothing', 'Accessories', 'Beauty', 'Bags'], false),
  ('dozen', 'Dozen (12)', false, 12, 'base units', ARRAY['all'], false),
  ('half-dozen', 'Half-Dozen (6)', false, 6, 'base units', ARRAY['all'], false),
  ('pack', 'Pack', false, NULL, 'items', ARRAY['all'], false),
  ('packet', 'Packet', false, NULL, 'items', ARRAY['all'], false),
  ('bundle', 'Bundle', false, NULL, 'items', ARRAY['Clothing', 'Accessories', 'Bags', 'Beauty', 'Shoes'], false),
  ('carton', 'Carton', false, NULL, 'units', ARRAY['all'], false),
  ('box', 'Box', false, NULL, 'units', ARRAY['all'], false),
  ('case', 'Case', false, NULL, 'units', ARRAY['all'], false),
  ('bag', 'Bag', false, NULL, 'items', ARRAY['all'], false),
  ('sack', 'Sack', false, NULL, 'items', ARRAY['Clothing', 'Shoes', 'Bags', 'Second-hand'], false),
  ('bale', 'Bale', false, NULL, 'sealed bale', ARRAY['Clothing', 'Shoes', 'Bags', 'Accessories', 'Second-hand'], false),
  ('roll', 'Roll', true, NULL, 'metres', ARRAY['Clothing', 'Accessories', 'Fabrics & Materials'], false),
  ('sheet', 'Sheet', true, NULL, 'sheets', ARRAY['Accessories', 'Packaging & Stationery'], false),
  ('metre', 'Metre (m)', true, 1, 'metre', ARRAY['Clothing', 'Fabrics & Materials', 'Accessories'], false),
  ('kilogram', 'Kilogram (kg)', true, 1, 'kg', ARRAY['Clothing', 'Shoes', 'Beauty', 'Second-hand'], false),
  ('litre', 'Litre (L)', true, 1, 'litre', ARRAY['Beauty', 'Liquids & Care'], false)
ON CONFLICT (code) DO NOTHING;

-- 5. Wholesale Products Catalog (strictly separate wholesale pricing; optional link to shared product stock)
CREATE TABLE IF NOT EXISTS public.wholesale_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  sku TEXT,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'Clothing',
  subcategory TEXT,
  product_type TEXT NOT NULL DEFAULT 'brand_new'
    CHECK (product_type IN ('brand_new', 'second_hand_bale')),
  supplier_source TEXT,
  selling_unit TEXT NOT NULL REFERENCES public.wholesale_units(code),
  cost_unit_label TEXT,
  contents_per_unit NUMERIC(12,3),
  contents_description TEXT,
  landed_cost_gross NUMERIC(15,2) NOT NULL CHECK (landed_cost_gross > 0),
  net_acquisition_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
  vat_input_treatment TEXT NOT NULL DEFAULT 'net'
    CHECK (vat_input_treatment IN ('net', 'vat_inclusive_recoverable', 'vat_inclusive_nonrecoverable')),
  has_valid_supplier_tax_invoice BOOLEAN NOT NULL DEFAULT false,
  tax_classification TEXT NOT NULL DEFAULT 'standard'
    CHECK (tax_classification IN ('standard', 'zero_rated', 'exempt')),
  markup_pct NUMERIC(6,2) DEFAULT 15.00,
  fixed_markup_amount NUMERIC(15,2) DEFAULT 100000.00,
  planned_markup NUMERIC(15,2) NOT NULL DEFAULT 0,
  realized_markup NUMERIC(15,2) NOT NULL DEFAULT 0,
  output_vat_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  wholesale_price NUMERIC(15,2) NOT NULL DEFAULT 0,
  retail_compare_price NUMERIC(15,2),
  pricing_exception_note TEXT,
  min_order_qty NUMERIC(12,3) NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
  qty_increment NUMERIC(12,3) NOT NULL DEFAULT 1 CHECK (qty_increment > 0),
  stock_quantity NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  reserved_quantity NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  quote_expiry_hours INTEGER NOT NULL DEFAULT 48,
  images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_published BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.wholesale_products ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_products' AND policyname = 'Wholesale products viewable by authenticated') THEN
    CREATE POLICY "Wholesale products viewable by authenticated"
      ON public.wholesale_products FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_products' AND policyname = 'Wholesale products manageable by staff') THEN
    CREATE POLICY "Wholesale products manageable by staff"
      ON public.wholesale_products FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Authoritative DB Trigger for Wholesale Pricing v4.1 (Sections 1-4)
CREATE OR REPLACE FUNCTION public.calculate_wholesale_product_price()
RETURNS TRIGGER AS $$
DECLARE
  v_policy RECORD;
  v_vat_dec NUMERIC := 0.175;
  v_vat_registered BOOLEAN := false;
  v_round_inc NUMERIC := 100.0;
  v_net_cost NUMERIC;
  v_planned_markup NUMERIC;
  v_subtotal NUMERIC;
  v_vat_applicable BOOLEAN;
  v_raw_final NUMERIC;
  v_final NUMERIC;
  v_net_rev NUMERIC;
  v_unit RECORD;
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

  -- VAT-01 Input VAT removal ONLY when legally recoverable with valid tax invoice
  IF NEW.vat_input_treatment = 'vat_inclusive_recoverable' AND NEW.has_valid_supplier_tax_invoice AND v_vat_dec > 0 THEN
    v_net_cost := ROUND((NEW.landed_cost_gross / (1.0 + v_vat_dec))::numeric, 6);
  ELSE
    v_net_cost := ROUND(NEW.landed_cost_gross::numeric, 6);
  END IF;

  -- Markup strictly controlled by product_type, NOT selling_unit
  IF NEW.product_type = 'second_hand_bale' THEN
    v_planned_markup := COALESCE(NEW.fixed_markup_amount, v_policy.wholesale_bale_default_markup, 100000.00);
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

DROP TRIGGER IF EXISTS trigger_calculate_wholesale_product_price ON public.wholesale_products;
CREATE TRIGGER trigger_calculate_wholesale_product_price
BEFORE INSERT OR UPDATE ON public.wholesale_products
FOR EACH ROW EXECUTE FUNCTION public.calculate_wholesale_product_price();

-- Immutable Audit Log for Wholesale Pricing, Cost, & Bank Detail changes (Brief Section 7)
CREATE TABLE IF NOT EXISTS public.wholesale_cost_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('wholesale_product', 'bank_setting', 'wholesaler', 'claim')),
  entity_id UUID,
  action TEXT NOT NULL,
  old_values JSONB,
  new_values JSONB,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.wholesale_cost_audit_logs ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_cost_audit_logs' AND policyname = 'Authenticated read wholesale audit logs') THEN
    CREATE POLICY "Authenticated read wholesale audit logs"
      ON public.wholesale_cost_audit_logs FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_cost_audit_logs' AND policyname = 'Authenticated insert wholesale audit logs') THEN
    CREATE POLICY "Authenticated insert wholesale audit logs"
      ON public.wholesale_cost_audit_logs FOR INSERT TO authenticated WITH CHECK (true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.audit_wholesale_product_changes()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.wholesale_cost_audit_logs (entity_type, entity_id, action, new_values, actor_id, notes)
    VALUES (
      'wholesale_product', NEW.id, 'created',
      jsonb_build_object(
        'landed_cost_gross', NEW.landed_cost_gross,
        'net_acquisition_cost', NEW.net_acquisition_cost,
        'wholesale_price', NEW.wholesale_price,
        'selling_unit', NEW.selling_unit,
        'product_type', NEW.product_type
      ),
      COALESCE(NEW.created_by, auth.uid()),
      NEW.pricing_exception_note
    );
  ELSIF TG_OP = 'UPDATE' AND (
    OLD.landed_cost_gross IS DISTINCT FROM NEW.landed_cost_gross OR
    OLD.wholesale_price IS DISTINCT FROM NEW.wholesale_price OR
    OLD.markup_pct IS DISTINCT FROM NEW.markup_pct OR
    OLD.fixed_markup_amount IS DISTINCT FROM NEW.fixed_markup_amount OR
    OLD.vat_input_treatment IS DISTINCT FROM NEW.vat_input_treatment
  ) THEN
    INSERT INTO public.wholesale_cost_audit_logs (entity_type, entity_id, action, old_values, new_values, actor_id, notes)
    VALUES (
      'wholesale_product', NEW.id, 'pricing_or_cost_updated',
      jsonb_build_object(
        'landed_cost_gross', OLD.landed_cost_gross,
        'net_acquisition_cost', OLD.net_acquisition_cost,
        'wholesale_price', OLD.wholesale_price,
        'markup_pct', OLD.markup_pct,
        'fixed_markup_amount', OLD.fixed_markup_amount
      ),
      jsonb_build_object(
        'landed_cost_gross', NEW.landed_cost_gross,
        'net_acquisition_cost', NEW.net_acquisition_cost,
        'wholesale_price', NEW.wholesale_price,
        'markup_pct', NEW.markup_pct,
        'fixed_markup_amount', NEW.fixed_markup_amount
      ),
      COALESCE(NEW.updated_by, auth.uid()),
      NEW.pricing_exception_note
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trigger_audit_wholesale_product_changes ON public.wholesale_products;
CREATE TRIGGER trigger_audit_wholesale_product_changes
AFTER INSERT OR UPDATE ON public.wholesale_products
FOR EACH ROW EXECUTE FUNCTION public.audit_wholesale_product_changes();

-- 6. Extend shared public.orders table for unified Wholesale / Retail sales view
-- Zero duplicate order records or double sales deductions (Brief Section 5 & 7)
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_channel_check,
  ADD CONSTRAINT orders_channel_check CHECK (channel IN ('web', 'whatsapp', 'agent', 'wholesale'));

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_order_source_type_check,
  ADD CONSTRAINT orders_order_source_type_check CHECK (order_source_type IN ('web', 'whatsapp', 'agent', 'wholesale'));

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_status_check,
  ADD CONSTRAINT orders_status_check CHECK (status IN (
    'pending','confirmed','paid','processing','shipped','delivered','cancelled','refunded',
    'awaiting_delivery_payment','delivery_payment_processing','delivery_payment_complete',
    'delivery_payment_failed','parcel_created','in_transit','returned'
  ));

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'retail' CHECK (order_type IN ('retail', 'wholesale')),
  ADD COLUMN IF NOT EXISTS order_reference TEXT,
  ADD COLUMN IF NOT EXISTS wholesaler_id UUID REFERENCES public.wholesalers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reseller_name TEXT,
  ADD COLUMN IF NOT EXISTS wholesale_product_type TEXT CHECK (wholesale_product_type IN ('brand_new', 'second_hand_bale', 'mixed')),
  ADD COLUMN IF NOT EXISTS selling_unit TEXT,
  ADD COLUMN IF NOT EXISTS wholesale_quantity NUMERIC(15,3),
  ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'online',
  ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'pending_verification', 'paid', 'underpaid', 'overpaid', 'unmatched', 'failed', 'refunded')),
  ADD COLUMN IF NOT EXISTS stock_confirmed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS packing_released BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS assigned_staff_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_staff_name TEXT,
  ADD COLUMN IF NOT EXISTS quote_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wholesale_actual_handling_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wholesale_metadata JSONB DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_order_reference_unique
  ON public.orders (order_reference)
  WHERE order_reference IS NOT NULL;

-- Backfill order_reference on orders lacking one without disturbing historical financials
UPDATE public.orders
SET order_reference = COALESCE(payment_reference, 'FG-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 10)))
WHERE order_reference IS NULL;

-- 7. Wholesale Bank Receipts (Finance-only verification + duplicate receipt blocking)
CREATE TABLE IF NOT EXISTS public.wholesale_bank_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  wholesaler_id UUID REFERENCES public.wholesalers(id) ON DELETE SET NULL,
  bank_reference TEXT NOT NULL,
  bank_name TEXT,
  transfer_date DATE,
  amount_expected NUMERIC(15,2) NOT NULL DEFAULT 0,
  amount_submitted NUMERIC(15,2) NOT NULL CHECK (amount_submitted > 0),
  amount_verified NUMERIC(15,2) DEFAULT 0,
  variance_amount NUMERIC(15,2) GENERATED ALWAYS AS (COALESCE(amount_verified, amount_submitted) - amount_expected) STORED,
  receipt_classification TEXT NOT NULL DEFAULT 'pending'
    CHECK (receipt_classification IN ('pending', 'full', 'underpayment', 'overpayment', 'unmatched', 'rejected')),
  proof_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification', 'verified', 'underpaid', 'overpaid', 'unmatched', 'rejected')),
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  finance_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate use of a bank receipt across active/verified submissions (Brief Section 7)
CREATE UNIQUE INDEX IF NOT EXISTS idx_wholesale_bank_receipts_unique_ref
  ON public.wholesale_bank_receipts (LOWER(btrim(bank_reference)))
  WHERE status <> 'rejected';

ALTER TABLE public.wholesale_bank_receipts ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_bank_receipts' AND policyname = 'Authenticated manage bank receipts') THEN
    CREATE POLICY "Authenticated manage bank receipts"
      ON public.wholesale_bank_receipts FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 8. Wholesale Claims, Returns & Credit Notes (Brief Section 7)
CREATE TABLE IF NOT EXISTS public.wholesale_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  wholesaler_id UUID REFERENCES public.wholesalers(id) ON DELETE SET NULL,
  claim_type TEXT NOT NULL CHECK (claim_type IN ('shortage', 'wrong_goods', 'damaged_seal', 'supplier_defect', 'other')),
  description TEXT NOT NULL,
  claimed_qty NUMERIC(12,3) DEFAULT 0,
  claimed_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  remedy_type TEXT CHECK (remedy_type IN ('credit_note', 'replacement', 'partial_refund', 'rejected')),
  credit_note_number TEXT UNIQUE,
  credit_note_amount NUMERIC(15,2) DEFAULT 0,
  returned_stock_inspected BOOLEAN NOT NULL DEFAULT false,
  resale_approved BOOLEAN NOT NULL DEFAULT false,
  refund_issued BOOLEAN NOT NULL DEFAULT false,
  evidence_url TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'approved', 'settled', 'rejected')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.wholesale_claims ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'wholesale_claims' AND policyname = 'Authenticated manage wholesale claims') THEN
    CREATE POLICY "Authenticated manage wholesale claims"
      ON public.wholesale_claims FOR ALL TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 9. Trigger & Hook Isolation: Keep Retail V3.0 & Wholesale v4.1 cleanly separated on shared orders
CREATE OR REPLACE FUNCTION public.handle_order_customer_and_attribution()
RETURNS TRIGGER AS $$
DECLARE
  v_customer_id           UUID;
  v_clean_phone           TEXT;
  v_cust_first_touch_agent UUID;
  v_cust_first_touch_src   TEXT;
  v_cust_first_touch_ts    TIMESTAMPTZ;
  v_cust_latest_agent      UUID;
  v_cust_latest_src        TEXT;
  v_cust_latest_ts         TIMESTAMPTZ;
  v_first_order            BOOLEAN := false;
  v_clean_name             TEXT;
BEGIN
  IF NEW.order_reference IS NULL THEN
    NEW.order_reference := COALESCE(
      NEW.payment_reference,
      CASE WHEN NEW.order_type = 'wholesale' THEN 'WS-' ELSE 'FG-' END || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 8))
    );
  END IF;

  -- Clean placeholder CRM names
  v_clean_name := NULLIF(btrim(COALESCE(NEW.customer_name, '')), '');
  IF v_clean_name IS NOT NULL AND (
    v_clean_name ILIKE '[Your%' OR
    v_clean_name ILIKE '%please confirm%' OR
    lower(v_clean_name) IN ('unknown', 'customer', 'val', 'test')
  ) THEN
    v_clean_name := NULL;
  END IF;

  -- Wholesale orders: isolate from retail agent attribution & loyalty tracking
  IF NEW.order_type = 'wholesale' THEN
    NEW.agent_id := NULL;
    NEW.attributed_agent_id := NULL;
    IF NEW.order_source_type IS NULL THEN
      NEW.order_source_type := 'wholesale';
    END IF;
    RETURN NEW;
  END IF;

  -- Retail order customer matching & agent attribution (existing behavior preserved)
  v_clean_phone := NULLIF(btrim(COALESCE(NEW.customer_phone, '')), '');

  IF v_clean_phone IS NOT NULL THEN
    SELECT id, first_touch_agent_id, first_touch_source, first_touch_timestamp,
           latest_agent_id, latest_source, latest_timestamp
    INTO v_customer_id, v_cust_first_touch_agent, v_cust_first_touch_src, v_cust_first_touch_ts,
         v_cust_latest_agent, v_cust_latest_src, v_cust_latest_ts
    FROM public.customers
    WHERE phone = v_clean_phone
    LIMIT 1;
  END IF;

  IF v_customer_id IS NULL AND NEW.customer_email IS NOT NULL AND btrim(NEW.customer_email) <> '' THEN
    SELECT id, first_touch_agent_id, first_touch_source, first_touch_timestamp,
           latest_agent_id, latest_source, latest_timestamp
    INTO v_customer_id, v_cust_first_touch_agent, v_cust_first_touch_src, v_cust_first_touch_ts,
         v_cust_latest_agent, v_cust_latest_src, v_cust_latest_ts
    FROM public.customers
    WHERE email = lower(btrim(NEW.customer_email))
    LIMIT 1;
  END IF;

  IF v_customer_id IS NULL AND (v_clean_phone IS NOT NULL OR NEW.customer_email IS NOT NULL) THEN
    INSERT INTO public.customers (
      name, phone, email, channel, first_agent_id,
      first_touch_agent_id, first_touch_source, first_touch_timestamp,
      latest_agent_id, latest_source, latest_timestamp
    )
    VALUES (
      COALESCE(v_clean_name, v_clean_phone, 'Customer'),
      v_clean_phone,
      lower(btrim(NEW.customer_email)),
      NEW.channel,
      COALESCE(NEW.attributed_agent_id, NEW.agent_id),
      COALESCE(NEW.attributed_agent_id, NEW.agent_id),
      COALESCE(NEW.attribution_source, CASE WHEN COALESCE(NEW.attributed_agent_id, NEW.agent_id) IS NOT NULL THEN 'direct' ELSE 'organic' END),
      now(),
      COALESCE(NEW.attributed_agent_id, NEW.agent_id),
      COALESCE(NEW.attribution_source, CASE WHEN COALESCE(NEW.attributed_agent_id, NEW.agent_id) IS NOT NULL THEN 'direct' ELSE 'organic' END),
      now()
    )
    RETURNING id, first_touch_agent_id, first_touch_source, first_touch_timestamp,
              latest_agent_id, latest_source, latest_timestamp
    INTO v_customer_id, v_cust_first_touch_agent, v_cust_first_touch_src, v_cust_first_touch_ts,
         v_cust_latest_agent, v_cust_latest_src, v_cust_latest_ts;
    v_first_order := true;
  ELSIF v_customer_id IS NOT NULL THEN
    IF v_clean_name IS NOT NULL THEN
      UPDATE public.customers
      SET name = v_clean_name, updated_at = now()
      WHERE id = v_customer_id
        AND (name IS NULL OR name = '' OR name = phone OR name ILIKE '[Your%' OR name ILIKE '%please confirm%' OR lower(name) IN ('customer', 'unknown'));
    END IF;

    IF v_cust_first_touch_agent IS NULL AND (NEW.agent_id IS NOT NULL OR NEW.attributed_agent_id IS NOT NULL) THEN
      UPDATE public.customers
      SET
        first_touch_agent_id  = COALESCE(NEW.attributed_agent_id, NEW.agent_id),
        first_touch_source    = COALESCE(NEW.attribution_source, 'direct'),
        first_touch_timestamp = COALESCE(NEW.attribution_timestamp, now()),
        first_agent_id        = COALESCE(first_agent_id, COALESCE(NEW.attributed_agent_id, NEW.agent_id))
      WHERE id = v_customer_id;
      v_cust_first_touch_agent := COALESCE(NEW.attributed_agent_id, NEW.agent_id);
      v_cust_first_touch_src   := COALESCE(NEW.attribution_source, 'direct');
      v_cust_first_touch_ts    := COALESCE(NEW.attribution_timestamp, now());
    END IF;

    IF NEW.agent_id IS NOT NULL OR NEW.attributed_agent_id IS NOT NULL THEN
      UPDATE public.customers
      SET
        latest_agent_id  = COALESCE(NEW.attributed_agent_id, NEW.agent_id),
        latest_source    = COALESCE(NEW.attribution_source, 'direct'),
        latest_timestamp = COALESCE(NEW.attribution_timestamp, now())
      WHERE id = v_customer_id;
      v_cust_latest_agent := COALESCE(NEW.attributed_agent_id, NEW.agent_id);
      v_cust_latest_src   := COALESCE(NEW.attribution_source, 'direct');
      v_cust_latest_ts    := COALESCE(NEW.attribution_timestamp, now());
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.orders
      WHERE customer_id = v_customer_id
        AND status NOT IN ('cancelled', 'pending')
    ) THEN
      v_first_order := true;
    END IF;
  END IF;

  NEW.customer_id    := v_customer_id;
  NEW.is_first_order := v_first_order;

  IF NEW.attributed_agent_id IS NULL AND NEW.agent_id IS NOT NULL THEN
    NEW.attributed_agent_id    := NEW.agent_id;
    NEW.attribution_source     := COALESCE(NEW.attribution_source, 'direct');
    NEW.attribution_timestamp  := COALESCE(NEW.attribution_timestamp, now());
  END IF;

  NEW.first_touch_agent_id  := v_cust_first_touch_agent;
  NEW.first_touch_source    := v_cust_first_touch_src;
  NEW.first_touch_timestamp := v_cust_first_touch_ts;

  IF NEW.attributed_agent_id IS NOT NULL THEN
    NEW.latest_agent_id  := NEW.attributed_agent_id;
    NEW.latest_source    = NEW.attribution_source;
    NEW.latest_timestamp = NEW.attribution_timestamp;
  ELSE
    NEW.latest_agent_id  := v_cust_latest_agent;
    NEW.latest_source    := v_cust_latest_src;
    NEW.latest_timestamp := v_cust_latest_ts;
  END IF;

  IF NEW.order_source_type IS NULL THEN
    NEW.order_source_type := CASE
      WHEN NEW.channel = 'whatsapp' THEN 'whatsapp'
      WHEN NEW.channel = 'agent'    THEN 'agent'
      ELSE 'web'
    END;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Update calculate_order_allocations() to support order_type='wholesale' (NO CAC/pkg/gateway/delivery fees)
CREATE OR REPLACE FUNCTION public.calculate_order_allocations()
RETURNS TRIGGER AS $$
DECLARE
  v_policy RECORD;
  v_item JSONB;
  v_prod RECORD;
  v_wprod RECORD;
  v_qty NUMERIC;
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

  -- Strict WHOLESALE isolation (FSC Wholesale Brief v4.1 Section 2 & 7)
  IF NEW.order_type = 'wholesale' THEN
    NEW.policy_version := 'W4.1';
    NEW.loyalty_discount_total := 0;
    NEW.agent_commission_total := 0;
    NEW.surplus_type := 'wholesale';
    NEW.wholesale_quantity := 0;

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb))
    LOOP
      v_qty := GREATEST(0.001, COALESCE((v_item->>'quantity')::numeric, 1));
      v_item_price := COALESCE((v_item->>'price')::numeric, 0);
      v_line_revenue := v_item_price * v_qty;

      SELECT id, net_acquisition_cost, realized_markup, output_vat_amount, product_type, selling_unit
      INTO v_wprod
      FROM public.wholesale_products
      WHERE id = NULLIF(v_item->>'wholesale_product_id', '')::uuid;

      v_basis := COALESCE((v_item->>'net_acquisition_cost')::numeric, v_wprod.net_acquisition_cost, 0) * v_qty;
      v_line_vat_eq := CASE
        WHEN NEW.vat_registered_snapshot THEN COALESCE((v_item->>'output_vat_amount')::numeric, v_wprod.output_vat_amount, 0) * v_qty
        ELSE 0
      END;
      v_line_markup := GREATEST(0, (v_line_revenue - v_line_vat_eq) - v_basis);

      NEW.total_vendor_cost := NEW.total_vendor_cost + ROUND(v_basis, 2);
      NEW.vat_equivalent_total := NEW.vat_equivalent_total + ROUND(v_line_vat_eq, 2);
      NEW.output_vat_liability := NEW.output_vat_liability + ROUND(v_line_vat_eq, 2);
      NEW.fsc_markup_total := NEW.fsc_markup_total + ROUND(v_line_markup, 2);
      NEW.wholesale_quantity := NEW.wholesale_quantity + v_qty;
    END LOOP;

    NEW.net_fsc_contribution := GREATEST(0, NEW.fsc_markup_total - COALESCE(NEW.wholesale_actual_handling_cost, 0));
    NEW.vendor_cost := NEW.total_vendor_cost;
    NEW.operations_cost := 0;
    NEW.gross_margin := COALESCE(NEW.total, 0) - NEW.output_vat_liability - NEW.total_vendor_cost;
    RETURN NEW;
  END IF;

  -- RETAIL V3.0 path (untouched)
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

-- Update create_pending_commission() to exclude wholesale orders from CAC, retail packaging/payment fund provisions, & agent commissions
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

  -- Wholesale exclusion: NO CAC, NO retail loyalty, NO agent commission, NO separate retail packaging/payment pool
  IF NEW.order_type = 'wholesale' THEN
    v_pos_contrib := GREATEST(0, COALESCE(NEW.net_fsc_contribution, 0));
    IF v_pos_contrib > 0 THEN
      INSERT INTO public.fund_allocations (order_id, fund_type, amount, ledger_status, policy_version, idempotency_key, notes)
      VALUES
        (NEW.id, 'ordinary_operations', v_pos_contrib * v_ord_pct, 'expected', 'W4.1', 'fa:ord:' || NEW.id::text, 'Wholesale 80% ordinary contribution allocation'),
        (NEW.id, 'emergency_reserve', v_pos_contrib * v_liq_pct * v_emg_share, 'expected', 'W4.1', 'fa:emg:' || NEW.id::text, 'Wholesale 12% emergency operating reserve'),
        (NEW.id, 'working_capital_protection', v_pos_contrib * v_liq_pct * v_wc_share, 'expected', 'W4.1', 'fa:wcp:' || NEW.id::text, 'Wholesale 5% working capital protection'),
        (NEW.id, 'debt_protection', v_pos_contrib * v_liq_pct * v_debt_share, 'expected', 'W4.1', 'fa:dbt:' || NEW.id::text, 'Wholesale 3% debt protection')
      ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;
    END IF;
    RETURN NEW;
  END IF;

  v_sales_month := to_char(NEW.created_at AT TIME ZONE 'Africa/Blantyre', 'YYYY-MM');
  v_agent_id := COALESCE(NEW.attributed_agent_id, NEW.agent_id);

  IF v_agent_id IS NOT NULL THEN
    v_agent_monthly_sales := public.get_monthly_delivered_sales(v_agent_id, NEW.created_at);
    v_agent_rate := public.resolve_tier_rate_from_sales(v_agent_monthly_sales);

    UPDATE public.agents SET commission_rate = v_agent_rate WHERE id = v_agent_id;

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

-- Guard retail fixed-stock & vendor payout triggers against wholesale orders
CREATE OR REPLACE FUNCTION public.auto_deduct_fixed_stock()
RETURNS TRIGGER AS $$
DECLARE
  v_item JSONB;
  v_product_record RECORD;
BEGIN
  IF NEW.order_type = 'wholesale' THEN
    RETURN NEW;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb))
  LOOP
    IF NULLIF(v_item->>'product_id', '') IS NULL THEN
      CONTINUE;
    END IF;
    SELECT id, inventory_mode, stock_quantity, stock_status
      INTO v_product_record
      FROM public.products
      WHERE id = (v_item->>'product_id')::uuid;

    IF v_product_record.inventory_mode = 'fixed' THEN
      UPDATE public.products
        SET stock_quantity = GREATEST(0, stock_quantity - (v_item->>'quantity')::int),
            stock_status = CASE
              WHEN stock_quantity - (v_item->>'quantity')::int <= 0 THEN 'unavailable'
              WHEN stock_quantity - (v_item->>'quantity')::int <= 3 THEN 'low_stock'
              ELSE 'available'
            END
        WHERE id = v_product_record.id;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.auto_confirm_fixed_mode_order()
RETURNS TRIGGER AS $$
DECLARE
  v_item JSONB;
  v_product_record RECORD;
  v_all_fixed BOOLEAN := TRUE;
  v_has_stock BOOLEAN := TRUE;
BEGIN
  -- Wholesale orders NEVER auto-confirm before Finance payment proof + Ops stock verification
  IF NEW.order_type = 'wholesale' THEN
    RETURN NEW;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb))
  LOOP
    IF NULLIF(v_item->>'product_id', '') IS NULL THEN
      v_all_fixed := FALSE;
      CONTINUE;
    END IF;
    SELECT id, inventory_mode, stock_quantity
      INTO v_product_record
      FROM public.products
      WHERE id = (v_item->>'product_id')::uuid;

    IF v_product_record.id IS NULL OR v_product_record.inventory_mode != 'fixed' THEN
      v_all_fixed := FALSE;
    END IF;

    IF COALESCE(v_product_record.stock_quantity, 0) < (v_item->>'quantity')::int THEN
      v_has_stock := FALSE;
    END IF;
  END LOOP;

  IF v_all_fixed AND v_has_stock THEN
    NEW.vendor_confirmation_status := 'accepted';
    NEW.vendor_confirmed_at := now();
    NEW.status := 'confirmed';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.create_vendor_payout_on_delivery()
RETURNS TRIGGER AS $$
DECLARE
  v_vendor_id UUID;
  v_vendor_cost NUMERIC;
  v_item JSONB;
BEGIN
  IF NEW.order_type = 'wholesale' THEN
    RETURN NEW;
  END IF;

  IF OLD.status != 'delivered' AND NEW.status = 'delivered' THEN
    v_vendor_cost := 0;
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb))
    LOOP
      IF NULLIF(v_item->>'product_id', '') IS NULL THEN CONTINUE; END IF;
      SELECT vendor_cost, vendor_id INTO v_vendor_cost, v_vendor_id
        FROM public.products
        WHERE id = (v_item->>'product_id')::uuid AND vendor_id IS NOT NULL
        LIMIT 1;

      IF v_vendor_id IS NOT NULL THEN
        INSERT INTO public.vendor_payouts (vendor_id, order_id, amount, status)
        VALUES (v_vendor_id, NEW.id, COALESCE(NEW.vendor_cost, 0), 'pending')
        ON CONFLICT DO NOTHING;

        NEW.delivery_confirmed_at := COALESCE(NEW.delivery_confirmed_at, now());
        EXIT;
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Update handle_order_completion_logic so wholesale orders update wholesalers stats (NOT retail loyalty)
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
    UPDATE public.fund_allocations
    SET ledger_status = 'received', cash_backed = true
    WHERE order_id = NEW.id AND ledger_status = 'expected';

    IF NEW.order_type = 'wholesale' THEN
      IF NEW.wholesaler_id IS NOT NULL THEN
        UPDATE public.wholesalers
        SET
          total_orders = total_orders + 1,
          total_spent = total_spent + COALESCE(NEW.total, 0),
          updated_at = now()
        WHERE id = NEW.wholesaler_id;
      END IF;
    ELSE
      UPDATE public.commissions
      SET status = 'confirmed'
      WHERE order_id = NEW.id AND status = 'pending';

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
  END IF;

  IF NEW.order_type <> 'wholesale' AND (OLD.status IS DISTINCT FROM NEW.status) AND NEW.status = 'delivered' THEN
    UPDATE public.orders
    SET
      delivered_at = COALESCE(delivered_at, now()),
      clearance_eligible_at = COALESCE(delivered_at, now()) + (v_clearance_days || ' days')::interval
    WHERE id = NEW.id;

    UPDATE public.commissions
    SET clearance_at = COALESCE(NEW.delivered_at, now()) + (v_clearance_days || ' days')::interval
    WHERE order_id = NEW.id AND status IN ('pending', 'confirmed');
  END IF;

  IF v_is_reversal THEN
    IF NEW.order_type = 'wholesale' THEN
      IF NEW.wholesaler_id IS NOT NULL THEN
        UPDATE public.wholesalers
        SET
          total_orders = GREATEST(0, total_orders - 1),
          total_spent = GREATEST(0, total_spent - COALESCE(NEW.total, 0)),
          updated_at = now()
        WHERE id = NEW.wholesaler_id;
      END IF;
    ELSE
      UPDATE public.commissions
      SET status = 'reversed'
      WHERE order_id = NEW.id AND status IN ('pending', 'confirmed', 'available');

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
  END IF;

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

-- 10. Authoritative RPCs for Wholesale Order Placement, Finance Proof Verification, & Fulfilment Release
CREATE OR REPLACE FUNCTION public.place_wholesale_order(
  p_wholesaler_id UUID,
  p_wholesale_product_id UUID,
  p_quantity NUMERIC,
  p_notes TEXT DEFAULT NULL,
  p_assigned_staff_name TEXT DEFAULT 'Wholesale & Reseller Sales Officer'
)
RETURNS public.orders AS $$
DECLARE
  v_reseller RECORD;
  v_wprod RECORD;
  v_unit RECORD;
  v_available NUMERIC;
  v_order_ref TEXT;
  v_total NUMERIC;
  v_expires TIMESTAMPTZ;
  v_item JSONB;
  v_order public.orders;
BEGIN
  SELECT * INTO v_reseller FROM public.wholesalers WHERE id = p_wholesaler_id;
  IF v_reseller.id IS NULL THEN
    RAISE EXCEPTION 'Wholesale reseller account not found.';
  END IF;
  IF v_reseller.status <> 'active' THEN
    RAISE EXCEPTION 'Approved wholesale reseller access is required before placing wholesale orders (current status: %).', v_reseller.status;
  END IF;

  SELECT * INTO v_wprod FROM public.wholesale_products WHERE id = p_wholesale_product_id FOR UPDATE;
  IF v_wprod.id IS NULL THEN
    RAISE EXCEPTION 'Wholesale product not found.';
  END IF;
  IF v_wprod.status <> 'active' THEN
    RAISE EXCEPTION 'Wholesale product is not currently active.';
  END IF;

  SELECT * INTO v_unit FROM public.wholesale_units WHERE code = v_wprod.selling_unit;
  IF NOT COALESCE(v_unit.is_fractional, false) AND p_quantity <> floor(p_quantity) THEN
    RAISE EXCEPTION 'Count-based unit (%) requires a whole-number quantity.', v_wprod.selling_unit;
  END IF;

  IF p_quantity < v_wprod.min_order_qty THEN
    RAISE EXCEPTION 'Order quantity (%) is below minimum order quantity (%) for this wholesale item.', p_quantity, v_wprod.min_order_qty;
  END IF;

  v_available := GREATEST(0, v_wprod.stock_quantity - v_wprod.reserved_quantity);
  IF p_quantity > v_available THEN
    RAISE EXCEPTION 'Insufficient wholesale available stock (% available vs % requested).', v_available, p_quantity;
  END IF;

  -- Reserve stock upon quote/order creation
  UPDATE public.wholesale_products
  SET reserved_quantity = reserved_quantity + p_quantity, updated_at = now()
  WHERE id = v_wprod.id;

  v_order_ref := 'WS-' || to_char(now() AT TIME ZONE 'Africa/Blantyre', 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 5));
  v_total := ROUND((v_wprod.wholesale_price * p_quantity)::numeric, 2);
  v_expires := now() + (COALESCE(v_wprod.quote_expiry_hours, 48) || ' hours')::interval;

  -- Store immutable snapshot on order line so historical prices never change when settings change
  v_item := jsonb_build_object(
    'wholesale_product_id', v_wprod.id,
    'product_id', v_wprod.product_id,
    'name', v_wprod.name,
    'product_type', v_wprod.product_type,
    'selling_unit', v_wprod.selling_unit,
    'contents_per_unit', v_wprod.contents_per_unit,
    'quantity', p_quantity,
    'price', v_wprod.wholesale_price,
    'net_acquisition_cost', v_wprod.net_acquisition_cost,
    'planned_markup', v_wprod.planned_markup,
    'realized_markup', v_wprod.realized_markup,
    'output_vat_amount', v_wprod.output_vat_amount
  );

  INSERT INTO public.orders (
    customer_name, customer_phone, customer_email, items, total, currency,
    status, channel, order_source_type, order_type, order_reference,
    wholesaler_id, reseller_name, wholesale_product_type, selling_unit,
    wholesale_quantity, payment_method, payment_status, stock_confirmed,
    stock_deducted, packing_released, assigned_staff_name, quote_expires_at, notes
  )
  VALUES (
    v_reseller.business_name,
    v_reseller.phone,
    v_reseller.email,
    jsonb_build_array(v_item),
    v_total,
    'MWK',
    'pending',
    'wholesale',
    'wholesale',
    'wholesale',
    v_order_ref,
    v_reseller.id,
    v_reseller.business_name,
    v_wprod.product_type,
    v_wprod.selling_unit,
    p_quantity,
    'bank_transfer',
    'pending',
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

-- Finance verification RPC: blocks commercial/fulfilment staff who lack Finance authority
CREATE OR REPLACE FUNCTION public.verify_wholesale_bank_receipt(
  p_receipt_id UUID,
  p_decision TEXT, -- 'verified' | 'underpaid' | 'overpaid' | 'unmatched' | 'rejected'
  p_verified_amount NUMERIC DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.wholesale_bank_receipts AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_has_finance BOOLEAN := false;
  v_receipt RECORD;
  v_amt NUMERIC;
  v_order RECORD;
  v_new_pay_status TEXT;
  v_new_order_status TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'admin'
  ) OR EXISTS (
    SELECT 1 FROM public.user_positions up
    JOIN public.position_permissions pp ON pp.position_id = up.position_id
    JOIN public.permissions perm ON perm.id = pp.permission_id
    WHERE up.user_id = v_uid AND perm.code IN ('all.manage', 'payments.approve', 'wholesale.verify_payment')
  ) INTO v_has_finance;

  IF NOT v_has_finance THEN
    RAISE EXCEPTION 'Forbidden: Only Finance and authorised independent verifiers may confirm received wholesale bank funds.';
  END IF;

  SELECT * INTO v_receipt FROM public.wholesale_bank_receipts WHERE id = p_receipt_id FOR UPDATE;
  IF v_receipt.id IS NULL THEN
    RAISE EXCEPTION 'Bank receipt record not found.';
  END IF;

  v_amt := COALESCE(p_verified_amount, v_receipt.amount_submitted);

  UPDATE public.wholesale_bank_receipts
  SET
    amount_verified = v_amt,
    status = p_decision,
    receipt_classification = CASE
      WHEN p_decision = 'verified' THEN 'full'
      WHEN p_decision = 'underpaid' THEN 'underpayment'
      WHEN p_decision = 'overpaid' THEN 'overpayment'
      WHEN p_decision = 'unmatched' THEN 'unmatched'
      ELSE 'rejected'
    END,
    verified_by = v_uid,
    verified_at = now(),
    finance_notes = COALESCE(p_notes, finance_notes)
  WHERE id = p_receipt_id
  RETURNING * INTO v_receipt;

  IF v_receipt.order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.orders WHERE id = v_receipt.order_id FOR UPDATE;
    v_new_pay_status := CASE
      WHEN p_decision = 'verified' THEN 'paid'
      WHEN p_decision = 'underpaid' THEN 'underpaid'
      WHEN p_decision = 'overpaid' THEN 'overpaid'
      WHEN p_decision = 'unmatched' THEN 'unmatched'
      ELSE 'pending'
    END;

    v_new_order_status := CASE
      WHEN p_decision = 'verified' AND COALESCE(v_order.stock_confirmed, false) THEN 'confirmed'
      WHEN p_decision = 'verified' THEN 'paid'
      ELSE v_order.status
    END;

    UPDATE public.orders
    SET
      payment_status = v_new_pay_status,
      payment_reference = v_receipt.bank_reference,
      status = v_new_order_status
    WHERE id = v_receipt.order_id;
  END IF;

  RETURN v_receipt;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Confirm stock & release packing (single stock deduction, ONLY releases packing after confirmed payment & stock)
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
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL OR v_order.order_type <> 'wholesale' THEN
    RAISE EXCEPTION 'Wholesale order not found.';
  END IF;

  -- Check quote expiry warning: if unpaid past expiry, require explicit resolution first
  IF v_order.quote_expires_at IS NOT NULL AND now() > v_order.quote_expires_at AND v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Wholesale quote reservation expired at %. Resolve payment/stock availability first.', v_order.quote_expires_at;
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

        -- Sync linked shared base inventory once when known conversion exists
        IF v_wprod.product_id IS NOT NULL THEN
          v_base_qty := ROUND(v_qty * COALESCE(v_wprod.contents_per_unit, 1))::integer;
          UPDATE public.products
          SET stock_quantity = GREATEST(0, stock_quantity - v_base_qty)
          WHERE id = v_wprod.product_id;
        END IF;
      END IF;
    END LOOP;
  END IF;

  IF p_release_packing AND v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Cannot release wholesale order to packing until Finance confirms received bank payment.';
  END IF;

  v_next_status := CASE
    WHEN p_release_packing AND v_order.payment_status = 'paid' AND (p_confirm_stock OR v_order.stock_confirmed) THEN 'processing'
    ELSE v_order.status
  END;

  UPDATE public.orders
  SET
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

-- Cancel expired unpaid wholesale quotes and restore reserved stock without deducting inventory
CREATE OR REPLACE FUNCTION public.cancel_expired_wholesale_order(p_order_id UUID)
RETURNS public.orders AS $$
DECLARE
  v_order public.orders;
  v_item JSONB;
  v_qty NUMERIC;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL OR v_order.order_type <> 'wholesale' THEN
    RAISE EXCEPTION 'Wholesale order not found.';
  END IF;

  IF NOT v_order.stock_deducted AND v_order.status NOT IN ('cancelled', 'refunded') THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
    LOOP
      v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
      UPDATE public.wholesale_products
      SET reserved_quantity = GREATEST(0, reserved_quantity - v_qty), updated_at = now()
      WHERE id = NULLIF(v_item->>'wholesale_product_id', '')::uuid;
    END LOOP;
  END IF;

  UPDATE public.orders
  SET status = 'cancelled', packing_released = false
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 11. Seed Wholesale RBAC Permissions & Staff Position Mappings (Brief Section 6)
INSERT INTO public.staff_positions (code, name, description)
VALUES (
  'wholesale_sales_officer',
  'Wholesale & Reseller Sales Officer',
  'Handles daily reseller enquiries, quotations, wholesale order follow-up and account support under Business Development & Merchandising.'
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, name, category, action, description)
VALUES
  ('wholesale.view', 'View Wholesale & Resellers', 'Wholesale', 'View', 'Access wholesale catalogue, reseller accounts, and wholesale orders'),
  ('wholesale.manage', 'Manage Wholesale Catalogue & Quotes', 'Wholesale', 'Configure', 'Create and manage wholesale products, selling units, quotes, and reseller accounts'),
  ('wholesale.approve_reseller', 'Approve Wholesale Resellers', 'Wholesale', 'Approve', 'Approve or suspend wholesale reseller accounts under Business Development'),
  ('wholesale.manage_stock', 'Confirm Wholesale Stock & Reservations', 'Wholesale', 'Edit', 'Verify supplier availability and confirm shared wholesale stock'),
  ('wholesale.verify_payment', 'Verify Wholesale Bank Receipts', 'Wholesale', 'Approve', 'Confirm received bank transfers and reconcile under/overpayments'),
  ('wholesale.approve_claims', 'Approve Wholesale Claims & Credit Notes', 'Wholesale', 'Approve', 'Resolve wholesale shortages, defects, credit notes, and restock inspections')
ON CONFLICT (code) DO NOTHING;

-- Grant wholesale permissions appropriately across responsible departments:
INSERT INTO public.position_permissions (position_id, permission_id)
SELECT p.id, perm.id
FROM public.staff_positions p, public.permissions perm
WHERE p.code = 'managing_director'
  AND perm.code LIKE 'wholesale.%'
ON CONFLICT DO NOTHING;

INSERT INTO public.position_permissions (position_id, permission_id)
SELECT p.id, perm.id
FROM public.staff_positions p, public.permissions perm
WHERE p.code = 'biz_dev_manager'
  AND perm.code IN ('wholesale.view', 'wholesale.manage', 'wholesale.approve_reseller', 'wholesale.approve_claims')
ON CONFLICT DO NOTHING;

INSERT INTO public.position_permissions (position_id, permission_id)
SELECT p.id, perm.id
FROM public.staff_positions p, public.permissions perm
WHERE p.code = 'wholesale_sales_officer'
  AND perm.code IN ('wholesale.view', 'wholesale.manage', 'orders.view', 'customers.view', 'products.view', 'bizdev.view')
ON CONFLICT DO NOTHING;

INSERT INTO public.position_permissions (position_id, permission_id)
SELECT p.id, perm.id
FROM public.staff_positions p, public.permissions perm
WHERE p.code = 'operations_manager'
  AND perm.code IN ('wholesale.view', 'wholesale.manage_stock')
ON CONFLICT DO NOTHING;

INSERT INTO public.position_permissions (position_id, permission_id)
SELECT p.id, perm.id
FROM public.staff_positions p, public.permissions perm
WHERE p.code = 'finance_officer'
  AND perm.code IN ('wholesale.view', 'wholesale.verify_payment', 'wholesale.approve_claims')
ON CONFLICT DO NOTHING;

INSERT INTO public.position_permissions (position_id, permission_id)
SELECT p.id, perm.id
FROM public.staff_positions p, public.permissions perm
WHERE p.code = 'fulfillment_officer'
  AND perm.code IN ('wholesale.view')
ON CONFLICT DO NOTHING;
