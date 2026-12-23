-- Switch default active payment provider to PayChangu as requested by business
ALTER TABLE public.orders ALTER COLUMN payment_provider SET DEFAULT 'paychangu';

INSERT INTO public.settings (key, value) VALUES
  ('default_payment_provider', 'paychangu'),
  ('paychangu_enabled', 'true'),
  ('onekhusa_enabled', 'false')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
