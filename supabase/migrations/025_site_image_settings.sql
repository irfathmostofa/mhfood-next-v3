-- Separate favicon and footer logo settings (main logo = logo_image, already exists)
ALTER TABLE public.theme_settings
  ADD COLUMN IF NOT EXISTS favicon_image text,
  ADD COLUMN IF NOT EXISTS footer_logo_image text;