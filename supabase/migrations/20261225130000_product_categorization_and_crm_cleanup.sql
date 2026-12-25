-- ============================================================
-- Enterprise Product Categorisation, Attributes & CRM Hygiene
-- Date: 2026-12-25
-- Implements Main Category -> Subcategory -> Product -> Variants,
-- sizing standards, fit classification, and CRM placeholder cleanup.
-- ============================================================

-- 1. Hierarchical Product Categories (Admin-manageable)
CREATE TABLE IF NOT EXISTS public.product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  parent_id UUID REFERENCES public.product_categories(id) ON DELETE CASCADE,
  sizing_group TEXT NOT NULL DEFAULT 'clothing'
    CHECK (sizing_group IN ('clothing', 'shoes', 'accessories', 'bags', 'beauty')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_categories_parent ON public.product_categories(parent_id);

ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'product_categories' AND policyname = 'Categories are viewable by everyone'
  ) THEN
    CREATE POLICY "Categories are viewable by everyone"
      ON public.product_categories FOR SELECT USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'product_categories' AND policyname = 'Admins can manage product categories'
  ) THEN
    CREATE POLICY "Admins can manage product categories"
      ON public.product_categories FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
      WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
  END IF;
END $$;

-- Seed Main Categories
INSERT INTO public.product_categories (name, slug, parent_id, sizing_group, sort_order) VALUES
  ('Clothing', 'clothing', NULL, 'clothing', 1),
  ('Shoes', 'shoes', NULL, 'shoes', 2),
  ('Accessories', 'accessories', NULL, 'accessories', 3),
  ('Bags', 'bags', NULL, 'bags', 4),
  ('Beauty', 'beauty', NULL, 'beauty', 5)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  sizing_group = EXCLUDED.sizing_group,
  sort_order = EXCLUDED.sort_order,
  is_active = true;

-- Seed Subcategories under each Main Category
DO $$
DECLARE
  v_clothing_id UUID;
  v_shoes_id UUID;
  v_acc_id UUID;
  v_bags_id UUID;
  v_beauty_id UUID;
BEGIN
  SELECT id INTO v_clothing_id FROM public.product_categories WHERE slug = 'clothing';
  SELECT id INTO v_shoes_id FROM public.product_categories WHERE slug = 'shoes';
  SELECT id INTO v_acc_id FROM public.product_categories WHERE slug = 'accessories';
  SELECT id INTO v_bags_id FROM public.product_categories WHERE slug = 'bags';
  SELECT id INTO v_beauty_id FROM public.product_categories WHERE slug = 'beauty';

  -- A. Clothing
  INSERT INTO public.product_categories (name, slug, parent_id, sizing_group, sort_order) VALUES
    ('Dresses', 'clothing-dresses', v_clothing_id, 'clothing', 1),
    ('Pants/Trousers', 'clothing-pants-trousers', v_clothing_id, 'clothing', 2),
    ('Jeans', 'clothing-jeans', v_clothing_id, 'clothing', 3),
    ('Shirts', 'clothing-shirts', v_clothing_id, 'clothing', 4),
    ('T-shirts', 'clothing-t-shirts', v_clothing_id, 'clothing', 5),
    ('Blouses', 'clothing-blouses', v_clothing_id, 'clothing', 6),
    ('Skirts', 'clothing-skirts', v_clothing_id, 'clothing', 7),
    ('Shorts', 'clothing-shorts', v_clothing_id, 'clothing', 8),
    ('Suits', 'clothing-suits', v_clothing_id, 'clothing', 9),
    ('Two-Piece Sets', 'clothing-two-piece-sets', v_clothing_id, 'clothing', 10),
    ('Jackets', 'clothing-jackets', v_clothing_id, 'clothing', 11),
    ('Sweaters', 'clothing-sweaters', v_clothing_id, 'clothing', 12),
    ('Jumpsuits', 'clothing-jumpsuits', v_clothing_id, 'clothing', 13),
    ('Tops', 'clothing-tops', v_clothing_id, 'clothing', 14),
    ('Leggings', 'clothing-leggings', v_clothing_id, 'clothing', 15)
  ON CONFLICT (slug) DO NOTHING;

  -- B. Shoes
  INSERT INTO public.product_categories (name, slug, parent_id, sizing_group, sort_order) VALUES
    ('Sneakers', 'shoes-sneakers', v_shoes_id, 'shoes', 1),
    ('Heels', 'shoes-heels', v_shoes_id, 'shoes', 2),
    ('Sandals', 'shoes-sandals', v_shoes_id, 'shoes', 3),
    ('Flats', 'shoes-flats', v_shoes_id, 'shoes', 4),
    ('Boots', 'shoes-boots', v_shoes_id, 'shoes', 5),
    ('Loafers', 'shoes-loafers', v_shoes_id, 'shoes', 6),
    ('Slippers', 'shoes-slippers', v_shoes_id, 'shoes', 7),
    ('Formal Shoes', 'shoes-formal-shoes', v_shoes_id, 'shoes', 8),
    ('Sports Shoes', 'shoes-sports-shoes', v_shoes_id, 'shoes', 9)
  ON CONFLICT (slug) DO NOTHING;

  -- C. Accessories
  INSERT INTO public.product_categories (name, slug, parent_id, sizing_group, sort_order) VALUES
    ('Earrings', 'accessories-earrings', v_acc_id, 'accessories', 1),
    ('Necklaces', 'accessories-necklaces', v_acc_id, 'accessories', 2),
    ('Rings', 'accessories-rings', v_acc_id, 'accessories', 3),
    ('Bracelets', 'accessories-bracelets', v_acc_id, 'accessories', 4),
    ('Watches', 'accessories-watches', v_acc_id, 'accessories', 5),
    ('Hats', 'accessories-hats', v_acc_id, 'accessories', 6),
    ('Caps', 'accessories-caps', v_acc_id, 'accessories', 7),
    ('Sunglasses', 'accessories-sunglasses', v_acc_id, 'accessories', 8),
    ('Belts', 'accessories-belts', v_acc_id, 'accessories', 9),
    ('Handbags', 'accessories-handbags', v_acc_id, 'accessories', 10),
    ('Wallets', 'accessories-wallets', v_acc_id, 'accessories', 11)
  ON CONFLICT (slug) DO NOTHING;

  -- D. Bags
  INSERT INTO public.product_categories (name, slug, parent_id, sizing_group, sort_order) VALUES
    ('Handbags', 'bags-handbags', v_bags_id, 'bags', 1),
    ('Backpacks', 'bags-backpacks', v_bags_id, 'bags', 2),
    ('Travel Bags', 'bags-travel-bags', v_bags_id, 'bags', 3),
    ('Shoulder Bags', 'bags-shoulder-bags', v_bags_id, 'bags', 4),
    ('Clutches', 'bags-clutches', v_bags_id, 'bags', 5),
    ('Tote Bags', 'bags-tote-bags', v_bags_id, 'bags', 6)
  ON CONFLICT (slug) DO NOTHING;

  -- E. Beauty
  INSERT INTO public.product_categories (name, slug, parent_id, sizing_group, sort_order) VALUES
    ('Perfumes', 'beauty-perfumes', v_beauty_id, 'beauty', 1),
    ('Cosmetics', 'beauty-cosmetics', v_beauty_id, 'beauty', 2),
    ('Skincare', 'beauty-skincare', v_beauty_id, 'beauty', 3),
    ('Makeup', 'beauty-makeup', v_beauty_id, 'beauty', 4)
  ON CONFLICT (slug) DO NOTHING;
END $$;

-- 2. Extend public.products with structured specification & variant columns
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS brand TEXT,
  ADD COLUMN IF NOT EXISTS gender TEXT,
  ADD COLUMN IF NOT EXISTS size_standard TEXT,
  ADD COLUMN IF NOT EXISTS fit_type TEXT,
  ADD COLUMN IF NOT EXISTS material TEXT,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Normalize existing unstructured legacy product categories cleanly
UPDATE public.products
SET
  category = 'Shoes',
  subcategory = COALESCE(
    subcategory,
    CASE
      WHEN lower(COALESCE(category, '') || ' ' || name) ~ '(ballerina|flat)' THEN 'Flats'
      WHEN lower(name) ~ 'boot' THEN 'Boots'
      WHEN lower(name) ~ '(sandal|sandle|slide|slipper)' THEN 'Sandals'
      WHEN lower(name) ~ 'heel' THEN 'Heels'
      WHEN lower(name) ~ 'sneaker' THEN 'Sneakers'
      WHEN lower(name) ~ 'loafer' THEN 'Loafers'
      ELSE NULL
    END
  )
WHERE lower(COALESCE(category, '')) IN ('shoe', 'shoes', 'ballerina flats');

UPDATE public.products
SET
  category = 'Clothing',
  subcategory = COALESCE(subcategory, 'Dresses')
WHERE lower(COALESCE(category, '')) = 'dress';

UPDATE public.products
SET
  category = 'Clothing',
  subcategory = COALESCE(subcategory, 'Pants/Trousers')
WHERE lower(COALESCE(category, '')) IN ('trouser', 'trousers', 'pants');

UPDATE public.products
SET
  category = 'Clothing',
  subcategory = COALESCE(subcategory, 'Suits')
WHERE lower(COALESCE(category, '')) IN ('suit', 'suits');

UPDATE public.products
SET
  category = 'Clothing',
  subcategory = COALESCE(
    subcategory,
    CASE
      WHEN lower(name) ~ '(two.?piece|2.?piece|co-ord)' THEN 'Two-Piece Sets'
      WHEN lower(name) ~ 'skirt' THEN 'Skirts'
      WHEN lower(name) ~ 'dress' THEN 'Dresses'
      WHEN lower(name) ~ 'suit' THEN 'Suits'
      ELSE NULL
    END
  )
WHERE lower(COALESCE(category, '')) = 'clothing';

UPDATE public.products
SET category = 'Accessories', subcategory = COALESCE(subcategory, 'Watches')
WHERE lower(COALESCE(category, '')) IN ('watch', 'watches');

UPDATE public.products
SET category = 'Accessories', subcategory = COALESCE(subcategory, 'Sunglasses')
WHERE lower(COALESCE(category, '')) IN ('sunglass', 'sunglasses');

UPDATE public.products
SET category = 'Accessories', subcategory = COALESCE(subcategory, 'Hats')
WHERE lower(COALESCE(category, '')) IN ('hat', 'hats');

UPDATE public.products
SET category = 'Accessories', subcategory = COALESCE(subcategory, 'Earrings')
WHERE lower(COALESCE(category, '')) IN ('jewelry', 'jewellery');

UPDATE public.products
SET category = 'Beauty', subcategory = COALESCE(subcategory, 'Perfumes')
WHERE lower(COALESCE(category, '')) IN ('perfume', 'perfumes');

-- Ensure pricing_events allows authenticated inserts cleanly for vendors & admins
DROP POLICY IF EXISTS "Allow authenticated insert to pricing events" ON public.pricing_events;
CREATE POLICY "Allow authenticated insert to pricing events"
  ON public.pricing_events FOR INSERT TO authenticated
  WITH CHECK (true);

-- 4. Clean poisoned placeholder customer names / emails from CRM & orders
UPDATE public.customers
SET name = NULL
WHERE name IS NOT NULL AND (
  left(trim(name), 1) IN ('[', '(', '{')
  OR lower(trim(name)) IN ('guest', 'customer', 'valued customer', 'name', 'full name', 'unknown', 'not provided', 'not specified', 'unspecified', 'n/a', 'none')
  OR lower(name) LIKE '%your name%'
);

UPDATE public.customers
SET email = NULL
WHERE email IS NOT NULL AND (
  left(trim(email), 1) IN ('[', '(', '{')
  OR lower(email) LIKE '%optional%'
  OR email NOT LIKE '%@%.%'
);

UPDATE public.conversations
SET customer_name = NULL
WHERE customer_name IS NOT NULL AND (
  left(trim(customer_name), 1) IN ('[', '(', '{')
  OR lower(trim(customer_name)) IN ('guest', 'customer', 'valued customer', 'name', 'full name', 'unknown', 'not provided', 'not specified', 'unspecified', 'n/a', 'none')
  OR lower(customer_name) LIKE '%your name%'
);

UPDATE public.orders
SET customer_name = 'Valued Customer'
WHERE customer_name IS NOT NULL AND (
  left(trim(customer_name), 1) IN ('[', '(', '{')
  OR lower(trim(customer_name)) IN ('guest', 'name', 'full name', 'not provided', 'not specified', 'unspecified')
  OR lower(customer_name) LIKE '%your name%'
);

-- 5. Keep customers.name updated when an existing customer later completes an order with a real name
CREATE OR REPLACE FUNCTION public.handle_order_customer_logic()
RETURNS TRIGGER AS $$
DECLARE
  v_customer_id            UUID;
  v_first_order            BOOLEAN := false;
  v_cust_name              TEXT;
  v_cust_first_touch_agent UUID;
  v_cust_first_touch_src   TEXT;
  v_cust_first_touch_ts    TIMESTAMPTZ;
  v_cust_latest_agent      UUID;
  v_cust_latest_src        TEXT;
  v_cust_latest_ts         TIMESTAMPTZ;
  v_clean_incoming_name    TEXT;
BEGIN
  v_clean_incoming_name := NULLIF(TRIM(COALESCE(NEW.customer_name, '')), '');
  IF v_clean_incoming_name IS NOT NULL AND (
    left(trim(v_clean_incoming_name), 1) IN ('[', '(', '{')
    OR lower(v_clean_incoming_name) IN ('guest', 'customer', 'valued customer', 'name', 'full name', 'unknown', 'not provided', 'not specified', 'unspecified', 'n/a', 'none')
    OR lower(v_clean_incoming_name) LIKE '%your name%'
  ) THEN
    v_clean_incoming_name := NULL;
  END IF;

  SELECT
    id,
    name,
    first_touch_agent_id,
    first_touch_source,
    first_touch_timestamp,
    latest_agent_id,
    latest_source,
    latest_timestamp
  INTO
    v_customer_id,
    v_cust_name,
    v_cust_first_touch_agent,
    v_cust_first_touch_src,
    v_cust_first_touch_ts,
    v_cust_latest_agent,
    v_cust_latest_src,
    v_cust_latest_ts
  FROM public.customers
  WHERE phone = NEW.customer_phone;

  IF v_customer_id IS NULL THEN
    INSERT INTO public.customers (
      name, phone, email,
      first_agent_id,
      first_touch_agent_id, first_touch_source, first_touch_timestamp,
      latest_agent_id,      latest_source,      latest_timestamp
    ) VALUES (
      v_clean_incoming_name, NEW.customer_phone, NEW.customer_email,
      NEW.agent_id,
      COALESCE(NEW.attributed_agent_id, NEW.agent_id),
      COALESCE(NEW.attribution_source, 'direct'),
      COALESCE(NEW.attribution_timestamp, now()),
      COALESCE(NEW.attributed_agent_id, NEW.agent_id),
      COALESCE(NEW.attribution_source, 'direct'),
      COALESCE(NEW.attribution_timestamp, now())
    )
    RETURNING id,
      first_touch_agent_id, first_touch_source, first_touch_timestamp,
      latest_agent_id, latest_source, latest_timestamp
    INTO v_customer_id,
      v_cust_first_touch_agent, v_cust_first_touch_src, v_cust_first_touch_ts,
      v_cust_latest_agent, v_cust_latest_src, v_cust_latest_ts;

    v_first_order := true;
  ELSE
    -- Backfill real customer name if CRM record was previously blank or placeholder
    IF v_clean_incoming_name IS NOT NULL AND (
      v_cust_name IS NULL
      OR trim(v_cust_name) = ''
      OR left(trim(v_cust_name), 1) IN ('[', '(', '{')
      OR lower(trim(v_cust_name)) IN ('guest', 'customer', 'valued customer', 'name', 'full name', 'unknown', 'not provided', 'not specified', 'unspecified', 'n/a', 'none')
    ) THEN
      UPDATE public.customers
      SET name = v_clean_incoming_name,
          email = COALESCE(NULLIF(email, ''), NEW.customer_email)
      WHERE id = v_customer_id;
    END IF;

    UPDATE public.customers
    SET first_agent_id = COALESCE(first_agent_id, NEW.agent_id)
    WHERE id = v_customer_id AND first_agent_id IS NULL AND NEW.agent_id IS NOT NULL;

    IF v_cust_first_touch_agent IS NULL AND NEW.agent_id IS NOT NULL THEN
      UPDATE public.customers
      SET
        first_touch_agent_id  = COALESCE(NEW.attributed_agent_id, NEW.agent_id),
        first_touch_source    = COALESCE(NEW.attribution_source, 'direct'),
        first_touch_timestamp = COALESCE(NEW.attribution_timestamp, now())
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
    NEW.latest_source    := NEW.attribution_source;
    NEW.latest_timestamp := NEW.attribution_timestamp;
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
