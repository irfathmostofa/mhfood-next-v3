-- Gateway settings (single row). Admin-only access.
CREATE TABLE IF NOT EXISTS public.payment_settings (
  id                 integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sslcommerz_enabled boolean NOT NULL DEFAULT false,
  sslcommerz_sandbox boolean NOT NULL DEFAULT true,
  store_id           text,
  store_passwd       text,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_set_updated_at ON public.payment_settings;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON public.payment_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payment_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_settings_auth_all ON public.payment_settings;
CREATE POLICY payment_settings_auth_all ON public.payment_settings
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- The storefront's anon key must never read the store password.
REVOKE ALL ON public.payment_settings FROM anon;

INSERT INTO public.payment_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Payment fields on orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_method  text NOT NULL DEFAULT 'cod',
  ADD COLUMN IF NOT EXISTS payment_status  text NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS payment_tran_id text,
  ADD COLUMN IF NOT EXISTS payment_val_id  text,
  ADD COLUMN IF NOT EXISTS paid_at         timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS orders_payment_tran_id_key
  ON public.orders(payment_tran_id) WHERE payment_tran_id IS NOT NULL;