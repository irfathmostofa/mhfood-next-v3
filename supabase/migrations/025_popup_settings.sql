CREATE TABLE IF NOT EXISTS public.popup_settings (
  id             integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled     boolean NOT NULL DEFAULT false,
  title          text,
  message        text,
  image_url      text,
  button_label   text,
  button_link    text,
  show_on        text NOT NULL DEFAULT 'home' CHECK (show_on IN ('home','all')),
  delay_seconds  integer NOT NULL DEFAULT 3 CHECK (delay_seconds >= 0),
  frequency      text NOT NULL DEFAULT 'session'
                 CHECK (frequency IN ('every_visit','session','daily','once')),
  starts_at      timestamptz,
  ends_at        timestamptz,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_set_updated_at ON public.popup_settings;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON public.popup_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.popup_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_anon_all ON public.popup_settings;
CREATE POLICY app_anon_all ON public.popup_settings
  FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS app_auth_all ON public.popup_settings;
CREATE POLICY app_auth_all ON public.popup_settings
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

GRANT ALL ON public.popup_settings TO anon, authenticated;

INSERT INTO public.popup_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;