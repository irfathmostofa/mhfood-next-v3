import Link from "next/link";
import {
  Phone,
  Mail,
  MapPin,
  Facebook,
  Instagram,
  MessageCircle,
} from "lucide-react";
import { getSiteSettings, getCategories } from "@/lib/site";
import { DEFAULT_THEME } from "@/lib/defaults";
import { readableOn, accentOn } from "@/lib/color";

export default async function Footer({ theme }) {
  const year = new Date().getFullYear();
  const storeName = theme?.logo_text || theme?.store_name || "MHFood";
  const settings = await getSiteSettings();

  // Colours come from theme settings; text/accent are chosen for contrast.
  const bg = theme?.primary_color || DEFAULT_THEME.primary_color;
  const accent = theme?.accent_color || DEFAULT_THEME.accent_color;
  const fg = readableOn(bg);
  const accentColor = accentOn(bg, accent, fg);

  const shopLinks = [
    { to: "/shop", label: "Shop" },
    { to: "/custom-order", label: "Custom Order" },
    { to: "/faq", label: "FAQ" },
    { to: "/track", label: "Track Order" },
    { to: "/checkout", label: "Checkout" },
  ];

  const contactItems = [
    settings?.store_phone && { icon: Phone, label: settings.store_phone },
    settings?.store_email && { icon: Mail, label: settings.store_email },
    settings?.store_address && { icon: MapPin, label: settings.store_address },
  ].filter(Boolean);

  const socialItems = [
    settings?.facebook_url && {
      href: settings.facebook_url,
      icon: Facebook,
      label: "Facebook",
    },
    settings?.instagram_url && {
      href: settings.instagram_url,
      icon: Instagram,
      label: "Instagram",
    },
    settings?.messenger_link && {
      href: settings.messenger_link,
      icon: MessageCircle,
      label: "Messenger",
    },
  ].filter(Boolean);

  const description =
    settings?.store_description ||
    "Fresh food and groceries — ordered in a click, tracked the whole way to your door.";

  const nameParts = storeName.split(" ");

  return (
    <footer
      className="mt-16 bg-primary"
      style={{ color: fg, "--footer-accent": accentColor }}
    >
      <div className="max-w-7xl mx-auto px-5 py-14">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 sm:gap-6">
          {/* Brand */}
          <div className="flex flex-col items-center sm:items-start text-center sm:text-left">
            {/* {theme?.logo_image ? (
              
              <img
                src={theme.logo_image}
                alt={storeName}
                width={160}
                height={40}
                loading="lazy"
                decoding="async"
                className="h-10 w-auto max-h-10 mb-3 object-contain"
              />
            ) : (
              <span className="text-xl font-semibold tracking-tight">
                {nameParts[0]}
                {nameParts.length > 1 && (
                  <span className="text-(--footer-accent)">
                    {` ${nameParts.slice(1).join(" ")}`}
                  </span>
                )}
              </span>
            )} */}
            <span className="text-xl font-semibold tracking-tight">
              {nameParts[0]}
              {nameParts.length > 1 && (
                <span className="text-(--footer-accent)">
                  {` ${nameParts.slice(1).join(" ")}`}
                </span>
              )}
            </span>
            <p className="mt-3 text-sm text-current/60 max-w-[240px] leading-relaxed">
              {description}
            </p>
            {settings?.messenger_link && (
              <a
                href={settings.messenger_link}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-2 text-sm text-current/70 hover:text-current transition-colors"
              >
                <MessageCircle size={16} className="text-(--footer-accent)" />
                Chat with us on Messenger
              </a>
            )}
          </div>

          {/* Links */}
          <div className="flex flex-col items-center sm:items-start">
            <h2 className="text-xs font-medium uppercase tracking-[0.1em] text-current/50 mb-4">
              Navigate
            </h2>
            <div className="flex flex-col items-center sm:items-start gap-3">
              {shopLinks.map((link) => (
                <Link
                  key={link.to}
                  href={link.to}
                  className="relative group text-sm text-current/70 hover:text-current transition-colors"
                >
                  {link.label}
                  <span className="absolute -bottom-1 left-0 w-0 h-0.5 bg-(--footer-accent) transition-all duration-300 group-hover:w-full" />
                </Link>
              ))}
            </div>
          </div>

          {/* Contact */}
          <div className="flex flex-col items-center sm:items-start">
            <h2 className="text-xs font-medium uppercase tracking-[0.1em] text-current/50 mb-4">
              Contact
            </h2>
            <div className="flex flex-col items-center sm:items-start gap-3">
              {contactItems.length > 0 ? (
                contactItems.map((item) => (
                  <p
                    key={item.label}
                    className="flex items-center gap-2.5 text-sm text-current/70"
                  >
                    <item.icon
                      size={15}
                      className="text-(--footer-accent) shrink-0"
                    />
                    <span className="break-all">{item.label}</span>
                  </p>
                ))
              ) : (
                <p className="text-sm text-current/70">
                  Reach us via our contact channels.
                </p>
              )}
              {settings?.whatsapp_number && (
                <a
                  href={`https://wa.me/${settings.whatsapp_number}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2.5 text-sm text-current/70 hover:text-current transition-colors"
                >
                  <Phone
                    size={15}
                    className="text-(--footer-accent) shrink-0"
                  />
                  WhatsApp
                </a>
              )}
            </div>
          </div>

          {/* Social */}
          <div className="flex flex-col items-center sm:items-start">
            <h2 className="text-xs font-medium uppercase tracking-[0.1em] text-current/50 mb-4">
              Follow us
            </h2>
            <div className="flex items-center gap-3">
              {(socialItems.length > 0
                ? socialItems
                : [
                    {
                      href: "https://facebook.com",
                      icon: Facebook,
                      label: "Facebook",
                    },
                  ]
              ).map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={item.label}
                  className="w-10 h-10 rounded-full border border-current/25 flex items-center justify-center text-current/70 hover:text-current hover:border-current/60 transition-colors"
                >
                  <item.icon size={17} />
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-current/15 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
          <span className="text-xs text-current/50">
            © {year} {storeName}. All rights reserved.
          </span>
          <span className="text-xs text-current/50">
            Developed by{" "}
            <a
              href="https://irfathchowdhuryjoy.web.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-(--footer-accent) hover:underline"
            >
              Md. Irfath Chowdhury
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
