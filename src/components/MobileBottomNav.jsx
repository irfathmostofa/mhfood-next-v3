"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Store,
  ShoppingBag,
  PackageSearch,
  Menu,
  X,
  ChevronRight,
  Zap,
  PackagePlus,
  HelpCircle,
  Phone,
} from "lucide-react";
import { useCart } from "@/hooks/useCart";
import { useSiteSettings } from "@/components/SiteSettingsContext";
import { showsBottomNav } from "@/lib/bottomNav";

export default function MobileBottomNav({
  categories = [],
  liveSessions = [],
}) {
  const pathname = usePathname();
  const settings = useSiteSettings();
  const { uniqueItemCount, openCart } = useCart();

  const [mounted, setMounted] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => setSheetOpen(false), [pathname]);

  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sheetOpen]);

  if (!showsBottomNav(pathname)) return null;

  const parents = categories.filter((c) => !c.parent_id);
  const childrenOf = (id) => categories.filter((c) => c.parent_id === id);
  const phone = settings?.store_phone;
  const count = mounted ? uniqueItemCount : 0;

  const is = (href) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  const itemClass = (active) =>
    `relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
      active ? "text-accent" : "text-muted"
    }`;

  return (
    <>
      {/* Floating bar */}
      <nav
        aria-label="Primary"
        className="lg:hidden fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 h-14 grid grid-cols-5 rounded-2xl border border-line bg-surface/95 backdrop-blur shadow-[0_8px_24px_-12px_rgba(0,0,0,0.3)]"
      >
        <Link href="/" className={itemClass(is("/"))}>
          <Home size={20} />
          Home
        </Link>
        <Link href="/shop" className={itemClass(is("/shop"))}>
          <Store size={20} />
          Shop
        </Link>
        <button type="button" onClick={openCart} className={itemClass(false)}>
          <span className="relative">
            <ShoppingBag size={20} />
            {count > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-accent text-white text-[9px] font-bold">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </span>
          Cart
        </button>
        <Link href="/track" className={itemClass(is("/track"))}>
          <PackageSearch size={20} />
          Track
        </Link>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={itemClass(sheetOpen)}
        >
          <Menu size={20} />
          Menu
        </button>
      </nav>

      {/* Keeps the footer from hiding behind the bar */}
      <div
        aria-hidden="true"
        className="lg:hidden h-[calc(5rem+env(safe-area-inset-bottom))] bg-primary"
      />

      {/* Menu sheet */}
      <div
        onClick={() => setSheetOpen(false)}
        aria-hidden="true"
        className={`lg:hidden fixed inset-0 z-[60] bg-black/40 transition-opacity duration-200 ${
          sheetOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />
      <aside
        aria-label="Menu"
        aria-hidden={!sheetOpen}
        className={`lg:hidden fixed inset-x-0 bottom-0 z-[70] max-h-[82dvh] flex flex-col rounded-t-2xl bg-surface border-t border-line transition-transform duration-300 ${
          sheetOpen ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="flex items-center justify-between px-5 h-14 border-b border-line shrink-0">
          <p className="font-display text-base text-ink">Menu</p>
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            aria-label="Close menu"
            className="p-1.5 rounded-full text-ink hover:bg-primary/5"
          >
            <X size={19} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-5">
          {liveSessions.length > 0 && (
            <div className="space-y-1.5">
              <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                Hot deals
              </p>
              {liveSessions.map((s) => (
                <Link
                  key={s.id}
                  href={`/sale/${s.slug}`}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold text-accent bg-accent/10"
                >
                  <Zap size={15} />
                  <span className="truncate">{s.name}</span>
                </Link>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/custom-order"
              className="flex items-center gap-2 px-3 py-3 rounded-xl border border-line text-sm font-medium text-ink"
            >
              <PackagePlus size={16} className="text-accent" /> Custom Order
            </Link>
            <Link
              href="/faq"
              className="flex items-center gap-2 px-3 py-3 rounded-xl border border-line text-sm font-medium text-ink"
            >
              <HelpCircle size={16} className="text-accent" /> FAQ
            </Link>
          </div>

          {parents.length > 0 && (
            <div>
              <p className="px-1 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                Shop by category
              </p>
              <div className="divide-y divide-line">
                {parents.map((cat) => {
                  const kids = childrenOf(cat.id);
                  const open = expanded === cat.id;
                  return (
                    <div key={cat.id}>
                      {kids.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setExpanded(open ? null : cat.id)}
                          className="w-full flex items-center justify-between px-1 py-3 text-sm text-ink"
                        >
                          <span>{cat.name}</span>
                          <ChevronRight
                            size={16}
                            className={`text-muted transition-transform ${open ? "rotate-90" : ""}`}
                          />
                        </button>
                      ) : (
                        <Link
                          href={`/shop?category=${cat.slug || cat.id}`}
                          className="flex items-center justify-between px-1 py-3 text-sm text-ink"
                        >
                          {cat.name}
                          <ChevronRight size={16} className="text-muted" />
                        </Link>
                      )}
                      {open && (
                        <div className="pb-2 pl-3 space-y-0.5">
                          <Link
                            href={`/shop?category=${cat.slug || cat.id}`}
                            className="block px-2 py-2 text-sm font-medium text-accent"
                          >
                            All {cat.name}
                          </Link>
                          {kids.map((child) => (
                            <Link
                              key={child.id}
                              href={`/shop?category=${child.slug || child.id}`}
                              className="block px-2 py-2 text-sm text-ink/70"
                            >
                              {child.name}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {phone && (
            <a
              href={`tel:${phone}`}
              className="flex items-center justify-center gap-2 h-11 rounded-xl border border-primary text-primary text-sm font-medium"
            >
              <Phone size={15} /> Call {phone}
            </a>
          )}
        </div>
      </aside>
    </>
  );
}
