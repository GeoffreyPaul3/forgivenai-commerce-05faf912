-- Enable Supabase Realtime publications idempotently for live admin/agent notifications
-- and fix multi-vendor / mixed in-house payout calculation on delivery.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.approval_requests;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- Ensure create_vendor_payout_on_delivery calculates each vendor's EXACT cost share
-- (never assigning total order vendor_cost or FSC-owned items to the first vendor only).
CREATE OR REPLACE FUNCTION public.create_vendor_payout_on_delivery()
RETURNS TRIGGER AS $$
DECLARE
  v_rec RECORD;
  v_any_inserted BOOLEAN := FALSE;
BEGIN
  IF NEW.order_type = 'wholesale' THEN
    RETURN NEW;
  END IF;

  IF OLD.status IS DISTINCT FROM 'delivered' AND NEW.status = 'delivered' THEN
    FOR v_rec IN
      SELECT
        p.vendor_id,
        SUM(
          COALESCE(
            NULLIF((item->>'vendor_cost')::numeric, 0),
            p.vendor_cost,
            0
          ) * GREATEST(COALESCE((item->>'quantity')::numeric, 1), 1)
        ) AS vendor_payout_amount
      FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) AS item
      JOIN public.products p
        ON NULLIF(item->>'product_id', '') IS NOT NULL
        AND p.id = (item->>'product_id')::uuid
      WHERE p.vendor_id IS NOT NULL
        AND COALESCE(p.rights_type, 'shared') <> 'fsc_owned'
      GROUP BY p.vendor_id
    LOOP
      IF v_rec.vendor_payout_amount > 0 THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.vendor_payouts vp
          WHERE vp.vendor_id = v_rec.vendor_id
            AND vp.order_id = NEW.id
        ) THEN
          INSERT INTO public.vendor_payouts (vendor_id, order_id, amount, status)
          VALUES (v_rec.vendor_id, NEW.id, ROUND(v_rec.vendor_payout_amount, 2), 'pending');
        END IF;
        v_any_inserted := TRUE;
      END IF;
    END LOOP;

    IF v_any_inserted THEN
      NEW.delivery_confirmed_at := COALESCE(NEW.delivery_confirmed_at, now());
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
