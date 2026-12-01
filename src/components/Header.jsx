"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Search,
  ShoppingBag,
  X,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Zap,
  Phone,
} from "lucide-react";
import { useCart } from "@/hooks/useCart";
import { useSiteSettings } from "@/components/SiteSettingsContext";

const NAV_LINKS = [
  { href: "/shop", label: "Shop" },
  { href: "/faq", label: "FAQ" },
  { href: "/track", label: "Track Order" },
];

export default function Header({ theme, categories = [], liveSessions = [] }) {
  const router = useRouter();
  const pathname = usePathname();
  const settings = useSiteSettings();
  const { uniqueItemCount, totalAmount, openCart } = useCart();

  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false); // mobile only
  const [hoverMenu, setHoverMenu] = useState(null);
  const hoverTimer = useRef(null);
  const inputRef = useRef(null); // desktop input
  const mobileInputRef = useRef(null);

  const navScrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setHoverMenu(null);
    setSearchOpen(false);
  }, [pathname]);

  /* ---------- mobile search: focus on open, close on Escape ---------- */
  useEffect(() => {
    if (!searchOpen) return;
    const t = setTimeout(() => mobileInputRef.current?.focus(), 120);
    function onKey(e) {
      if (e.key === "Escape") setSearchOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [searchOpen]);

  /* ---------- category row overflow arrows ---------- */
  const checkNavOverflow = () => {
    const el = navScrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    const el = navScrollRef.current;
    if (!el) return;
    checkNavOverflow();
    const hide = () => setHoverMenu(null);
    el.addEventListener("scroll", checkNavOverflow, { passive: true });
    el.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("resize", checkNavOverflow);
    const ro = new ResizeObserver(checkNavOverflow);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", checkNavOverflow);
      el.removeEventListener("scroll", hide);
      window.removeEventListener("resize", checkNavOverflow);
      ro.disconnect();
    };
  }, [categories, liveSessions]);

  function scrollNav(direction) {
    const el = navScrollRef.current;
    if (!el) return;
    const amount = Math.max(el.clientWidth * 0.7, 200);
    el.scrollBy({
      left: direction === "left" ? -amount : amount,
      behavior: "smooth",
    });
  }

  /* ---------- category hover dropdown ---------- */
  function openCategoryHover(id, el) {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    const rect = el.getBoundingClientRect();
    setHoverMenu({ id, left: rect.left, top: rect.bottom });
  }

  function closeCategoryHover() {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHoverMenu(null), 160);
  }

  useEffect(() => {
    return () => hoverTimer.current && clearTimeout(hoverTimer.current);
  }, []);

  /* ---------- search ---------- */
  function submitSearch(e) {
    e.preventDefault();
    const q = query.trim();
    inputRef.current?.blur();
    mobileInputRef.current?.blur();
    setSearchOpen(false);
    router.push(q ? `/shop?q=${encodeURIComponent(q)}` : "/shop");
  }

  const storeName = theme?.store_name || "Your Store";
  const parentCategories = categories.filter((c) => !c.parent_id);
  const childrenOf = (id) => categories.filter((c) => c.parent_id === id);
  const phone = settings?.store_phone;
  const showCategoryRow =
    theme?.show_header_categories !== false && parentCategories.length > 0;

  const cartCount = mounted ? uniqueItemCount : 0;
  const cartTotal = mounted ? totalAmount : 0;

  return (
    <>
      {theme?.show_announcement_bar && theme?.announcement_text && (
        <div className="bg-primary text-white text-center text-xs sm:text-sm font-medium px-4 py-2">
          {theme.announcement_text}
        </div>
      )}

      <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur border-b border-line">
        {/* ================= MAIN ROW ================= */}
        <div className="max-w-[97%] mx-auto px-3 sm:px-5 lg:px-8 h-14 lg:h-16 flex items-center justify-between lg:justify-start gap-3 lg:gap-8">
          {/* Logo */}
          <Link href="/" className="shrink-0 flex items-center">
            {theme?.logo_image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={theme.logo_image}
                alt={storeName}
                className="h-8 lg:h-10 w-auto"
              />
            ) : (
              <span className="text-lg lg:text-xl font-semibold tracking-tight text-ink">
                {storeName}
              </span>
            )}
          </Link>

          {/* Mobile actions: sale chip + search icon */}
          <div className="flex lg:hidden items-center gap-2">
            {liveSessions[0] && (
              <Link
                href={`/sale/${liveSessions[0].slug}`}
                aria-label={liveSessions[0].name}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-semibold text-accent bg-accent/10"
              >
                <Zap size={13} /> Sale
              </Link>
            )}
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label={searchOpen ? "Close search" : "Open search"}
              aria-expanded={searchOpen}
              className={`inline-flex items-center justify-center h-9 w-9 rounded-full transition-colors ${
                searchOpen
                  ? "bg-primary text-white"
                  : "text-ink hover:bg-primary/5"
              }`}
            >
              {searchOpen ? <X size={19} /> : <Search size={19} />}
            </button>
          </div>

          {/* Desktop search */}
          <form
            onSubmit={submitSearch}
            role="search"
            className="hidden lg:flex flex-1 min-w-0 max-w-xl mx-auto items-center h-10 rounded-full border border-line bg-background focus-within:bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 transition-colors"
          >
            <Search size={16} className="ml-3.5 text-muted shrink-0" />
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products..."
              className="flex-1 min-w-0 h-full px-2.5 bg-transparent text-sm text-ink placeholder:text-muted outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="p-1.5 text-muted hover:text-ink"
              >
                <X size={14} />
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center h-8 mr-1 px-4 rounded-full bg-primary text-white text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              Search
            </button>
          </form>

          {/* Desktop actions */}
          <div className="hidden lg:flex items-center gap-1 shrink-0">
            {phone && (
              <a
                href={`tel:${phone}`}
                className="hidden xl:inline-flex items-center gap-1.5 h-9 px-3 text-[13px] text-muted hover:text-ink transition-colors"
              >
                <Phone size={14} />
                {phone}
              </a>
            )}

            {liveSessions.slice(0, 2).map((s) => (
              <Link
                key={s.id}
                href={`/sale/${s.slug}`}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] font-semibold text-accent bg-accent/10 hover:bg-accent/20 transition-colors"
              >
                <Zap size={13} className="shrink-0" />
                <span className="max-w-[110px] truncate">{s.name}</span>
              </Link>
            ))}

            {NAV_LINKS.map(({ href, label }) => {
              const active =
                pathname === href || pathname.startsWith(href + "/");
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center h-9 px-3 rounded-full text-[13px] font-medium transition-colors ${
                    active ? "text-accent" : "text-ink/70 hover:text-ink"
                  }`}
                >
                  {label}
                </Link>
              );
            })}

            <Link
              href="/custom-order"
              className="inline-flex items-center h-9 px-4 mx-1 rounded-full border border-accent text-accent text-[13px] font-semibold hover:bg-accent hover:text-white transition-colors"
            >
              Custom Order
            </Link>

            <button
              type="button"
              onClick={openCart}
              aria-label="Open cart"
              className="relative inline-flex items-center gap-2 h-10 pl-3.5 pr-4 rounded-full bg-primary text-white text-[13px] font-medium hover:opacity-90 transition-opacity"
            >
              <ShoppingBag size={17} />
              <span className="tabular-nums">
                {cartCount > 0 ? `৳${Math.round(cartTotal)}` : "Cart"}
              </span>
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-accent text-white text-[10px] font-bold">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* ================= MOBILE SEARCH PANEL (opens from icon) ================= */}
        <div
          className={`lg:hidden grid transition-[grid-template-rows] duration-200 ease-out ${
            searchOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          }`}
          aria-hidden={!searchOpen}
        >
          <div className="overflow-hidden">
            <form onSubmit={submitSearch} role="search" className="px-3 pb-3">
              <div className="flex items-center h-11 rounded-xl border border-line bg-background focus-within:bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 transition-colors">
                <Search size={17} className="ml-3.5 text-muted shrink-0" />
                <input
                  ref={mobileInputRef}
                  type="search"
                  enterKeyHint="search"
                  tabIndex={searchOpen ? 0 : -1}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search products..."
                  className="flex-1 min-w-0 h-full px-3 bg-transparent text-[15px] text-ink placeholder:text-muted outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button
                    type="button"
                    tabIndex={searchOpen ? 0 : -1}
                    onClick={() => {
                      setQuery("");
                      mobileInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="p-2 text-muted"
                  >
                    <X size={16} />
                  </button>
                )}
                <button
                  type="submit"
                  tabIndex={searchOpen ? 0 : -1}
                  aria-label="Search"
                  className="shrink-0 h-9 w-9 mr-1 inline-flex items-center justify-center rounded-lg bg-primary text-white"
                >
                  <Search size={16} />
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* ================= CATEGORY ROW (desktop) ================= */}
        {showCategoryRow && (
          <div className="hidden lg:block border-t border-line">
            <div className="max-w-[97%] mx-auto px-3 sm:px-5 lg:px-8 relative">
              {canScrollLeft && (
                <button
                  type="button"
                  onClick={() => scrollNav("left")}
                  aria-label="Scroll categories left"
                  className="absolute left-0 top-0 h-11 w-10 z-10 flex items-center bg-gradient-to-r from-surface via-surface/95 to-transparent text-ink"
                >
                  <ChevronLeft size={16} />
                </button>
              )}

              <nav
                ref={navScrollRef}
                aria-label="Categories"
                className="no-scrollbar flex items-center h-11 overflow-x-auto scroll-smooth"
              >
                <Link
                  href="/shop"
                  className="shrink-0 h-full flex items-center pr-5 text-[13px] font-semibold text-ink hover:text-accent transition-colors whitespace-nowrap"
                >
                  All products
                </Link>

                {parentCategories.map((cat) => {
                  const kids = childrenOf(cat.id);
                  const hasKids = kids.length > 0;
                  const isOpen = hoverMenu?.id === cat.id;
                  return (
                    <div
                      key={cat.id}
                      className="shrink-0 h-full flex items-center"
                      onMouseEnter={(e) =>
                        hasKids && openCategoryHover(cat.id, e.currentTarget)
                      }
                      onMouseLeave={() => hasKids && closeCategoryHover()}
                    >
                      <Link
                        href={`/shop?category=${cat.slug || cat.id}`}
                        className={`flex items-center gap-1 pr-5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                          isOpen
                            ? "text-accent"
                            : "text-ink/70 hover:text-accent"
                        }`}
                      >
                        {cat.name}
                        {hasKids && (
                          <ChevronDown
                            size={13}
                            className={`transition-transform ${isOpen ? "rotate-180" : ""}`}
                          />
                        )}
                      </Link>
                    </div>
                  );
                })}
              </nav>

              {canScrollRight && (
                <button
                  type="button"
                  onClick={() => scrollNav("right")}
                  aria-label="Scroll categories right"
                  className="absolute right-0 top-0 h-11 w-10 z-10 flex items-center justify-end bg-gradient-to-l from-surface via-surface/95 to-transparent text-ink"
                >
                  <ChevronRight size={16} />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Sub-category dropdown (fixed so the scroll row doesn't clip it) */}
      {hoverMenu &&
        (() => {
          const kids = childrenOf(hoverMenu.id);
          if (kids.length === 0) return null;
          return (
            <div
              className="hidden lg:block fixed z-[90] min-w-[220px]"
              style={{ left: hoverMenu.left, top: hoverMenu.top }}
              onMouseEnter={() =>
                hoverTimer.current && clearTimeout(hoverTimer.current)
              }
              onMouseLeave={closeCategoryHover}
            >
              <div className="mt-px bg-surface border border-line rounded-b-xl shadow-md py-1">
                {kids.map((child) => (
                  <Link
                    key={child.id}
                    href={`/shop?category=${child.slug || child.id}`}
                    className="block px-4 py-2 text-sm text-ink/80 hover:text-accent hover:bg-primary/5 transition-colors"
                  >
                    {child.name}
                  </Link>
                ))}
              </div>
            </div>
          );
        })()}
    </>
  );
}
