-- Switch default payment gateway from PayChangu to OneKhusa
ALTER TABLE public.orders
  ALTER COLUMN payment_provider SET DEFAULT 'onekhusa';

INSERT INTO public.settings (key, value, description)
VALUES
  ('default_payment_provider', 'onekhusa', 'Default payment provider for checkout (onekhusa or paychangu)'),
  ('onekhusa_enabled', 'true', 'Whether OneKhusa is enabled as a payment option'),
  ('paychangu_enabled', 'false', 'Whether PayChangu is enabled as a payment option')
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  description = EXCLUDED.description;
