"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Search,
  ShoppingBag,
  X,
  Menu,
  ChevronDown,
  ChevronRight,
  Zap,
  Phone,
  Mail,
  Facebook,
  Instagram,
} from "lucide-react";
import { useCart } from "@/hooks/useCart";
import { useSiteSettings } from "@/components/SiteSettingsContext";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Shop" },
  { href: "/custom-order", label: "Custom Order" },
  { href: "/faq", label: "FAQ" },
  { href: "/track", label: "Track Order" },
];

const MAX_MENU_CATEGORIES = 12;

export default function Header({ theme, categories = [], liveSessions = [] }) {
  const router = useRouter();
  const pathname = usePathname();
  const settings = useSiteSettings();
  const { uniqueItemCount, totalAmount, openCart } = useCart();

  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [searchCat, setSearchCat] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false); // mobile only
  const [catOpen, setCatOpen] = useState(false);
  const [activeParent, setActiveParent] = useState(null);

  const inputRef = useRef(null);
  const mobileInputRef = useRef(null);
  const catRef = useRef(null);
  const catTimer = useRef(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setSearchOpen(false);
    setCatOpen(false);
    setActiveParent(null);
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

  /* ---------- all-categories menu: outside click + Escape ---------- */
  useEffect(() => {
    if (!catOpen) return;
    function onDown(e) {
      if (!catRef.current?.contains(e.target)) setCatOpen(false);
    }
    function onKey(e) {
      if (e.key === "Escape") setCatOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [catOpen]);

  useEffect(() => {
    return () => catTimer.current && clearTimeout(catTimer.current);
  }, []);

  function openCats() {
    if (catTimer.current) clearTimeout(catTimer.current);
    setCatOpen(true);
  }

  function closeCats() {
    if (catTimer.current) clearTimeout(catTimer.current);
    catTimer.current = setTimeout(() => {
      setCatOpen(false);
      setActiveParent(null);
    }, 180);
  }

  /* ---------- search ---------- */
  function submitSearch(e) {
    e.preventDefault();
    const q = query.trim();
    inputRef.current?.blur();
    mobileInputRef.current?.blur();
    setSearchOpen(false);

    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (searchCat !== "all") params.set("category", searchCat);
    const qs = params.toString();
    router.push(qs ? `/shop?${qs}` : "/shop");
  }

  const storeName = theme?.store_name || "Your Store";
  const parentCategories = categories.filter((c) => !c.parent_id);
  const childrenOf = (id) => categories.filter((c) => c.parent_id === id);
  const phone = settings?.store_phone;
  const email = settings?.store_email;
  const facebook = settings?.facebook_url;
  const instagram = settings?.instagram_url;
  const showCategoryMenu =
    theme?.show_header_categories !== false && parentCategories.length > 0;

  const cartCount = mounted ? uniqueItemCount : 0;
  const cartTotal = mounted ? totalAmount : 0;

  const logo = theme?.logo_image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={theme.logo_image}
      alt={storeName}
      className="h-8 lg:h-12 w-auto"
    />
  ) : (
    <span className="text-lg lg:text-2xl font-bold tracking-tight text-ink">
      {storeName}
    </span>
  );

  const isActiveLink = (href) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <>
      {theme?.show_announcement_bar && theme?.announcement_text && (
        <div className="bg-primary text-white text-center text-xs sm:text-sm font-medium px-4 py-2">
          {theme.announcement_text}
        </div>
      )}

      {/* ================= DESKTOP TOP INFO BAR (scrolls away) ================= */}
      {/* <div className="hidden lg:block bg-background border-b border-line">
        <div className="max-w-[97%] mx-auto px-8 h-9 flex items-center justify-between text-xs text-muted">
          <div className="flex items-center gap-5">
            {phone ? (
              <a
                href={`tel:${phone}`}
                className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
              >
                <Phone size={12} /> {phone}
              </a>
            ) : (
              <span>Welcome to {storeName}</span>
            )}
            {email && (
              <a
                href={`mailto:${email}`}
                className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
              >
                <Mail size={12} /> {email}
              </a>
            )}
          </div>

          <div className="flex items-center gap-4">
            <Link href="/track" className="hover:text-ink transition-colors">
              Track Order
            </Link>
            <Link href="/faq" className="hover:text-ink transition-colors">
              Help &amp; FAQ
            </Link>
            {(facebook || instagram) && (
              <span className="w-px h-3.5 bg-line" aria-hidden="true" />
            )}
            {facebook && (
              <a
                href={facebook}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="hover:text-ink transition-colors"
              >
                <Facebook size={14} />
              </a>
            )}
            {instagram && (
              <a
                href={instagram}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="hover:text-ink transition-colors"
              >
                <Instagram size={14} />
              </a>
            )}
          </div>
        </div>
      </div> */}

      <header className="sticky top-0 z-40 bg-surface border-b border-line lg:border-b-0">
        {/* ================= MOBILE ROW ================= */}
        <div className="lg:hidden max-w-[97%] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          <Link href="/" className="shrink-0 flex items-center">
            {logo}
          </Link>

          <div className="flex items-center gap-2">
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
        </div>

        {/* ================= MOBILE SEARCH PANEL ================= */}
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

        {/* ================= DESKTOP MAIN ROW ================= */}
        <div className="hidden lg:block border-b border-line">
          <div className="max-w-[97%] mx-auto px-8 h-[76px] flex items-center gap-8">
            <Link href="/" className="shrink-0 flex items-center">
              {logo}
            </Link>

            {/* Joined search: category | input | button */}
            <form
              onSubmit={submitSearch}
              role="search"
              className="flex-1 min-w-0 max-w-2xl mx-auto flex items-stretch h-11 rounded-md border-2 border-primary overflow-hidden bg-surface"
            >
              <select
                value={searchCat}
                onChange={(e) => setSearchCat(e.target.value)}
                aria-label="Search in category"
                className="w-40 shrink-0 bg-background text-[13px] text-ink pl-3 pr-2 outline-none border-r border-line cursor-pointer"
              >
                <option value="all">All Categories</option>
                {parentCategories.map((parent) => {
                  const kids = childrenOf(parent.id);
                  return kids.length > 0 ? (
                    <optgroup key={parent.id} label={parent.name}>
                      <option value={parent.slug || parent.id}>
                        All {parent.name}
                      </option>
                      {kids.map((child) => (
                        <option key={child.id} value={child.slug || child.id}>
                          {child.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : (
                    <option key={parent.id} value={parent.slug || parent.id}>
                      {parent.name}
                    </option>
                  );
                })}
              </select>

              <input
                ref={inputRef}
                type="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search for products..."
                className="flex-1 min-w-0 px-4 bg-transparent text-sm text-ink placeholder:text-muted outline-none [&::-webkit-search-cancel-button]:hidden"
              />

              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="px-2 text-muted hover:text-ink"
                >
                  <X size={15} />
                </button>
              )}

              <button
                type="submit"
                aria-label="Search"
                className="shrink-0 px-6 inline-flex items-center gap-2 bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                <Search size={16} />
                Search
              </button>
            </form>

            {/* Right: call + cart */}
            <div className="shrink-0 flex items-center gap-6">
              {phone && (
                <a
                  href={`tel:${phone}`}
                  className="hidden xl:flex items-center gap-3 group"
                >
                  <span className="flex items-center justify-center w-10 h-10 rounded-full border border-line text-primary group-hover:border-accent group-hover:text-accent transition-colors">
                    <Phone size={17} />
                  </span>
                  <span className="leading-tight">
                    <span className="block text-[11px] text-muted">
                      Call us
                    </span>
                    <span className="block text-sm font-semibold text-ink">
                      {phone}
                    </span>
                  </span>
                </a>
              )}

              <button
                type="button"
                onClick={openCart}
                aria-label="Open cart"
                className="flex items-center gap-3 group"
              >
                <span className="relative flex items-center justify-center w-10 h-10 rounded-full border border-line text-primary group-hover:border-accent group-hover:text-accent transition-colors">
                  <ShoppingBag size={18} />
                  {cartCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-accent text-white text-[10px] font-bold">
                      {cartCount > 99 ? "99+" : cartCount}
                    </span>
                  )}
                </span>
                <span className="text-left leading-tight">
                  <span className="block text-[11px] text-muted">My Cart</span>
                  <span className="block text-sm font-semibold text-ink tabular-nums">
                    ৳{Math.round(cartTotal)}
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* ================= DESKTOP NAVIGATION BAR ================= */}
        <div className="hidden lg:block bg-primary text-white">
          <div className="max-w-[97%] mx-auto px-8 h-12 flex items-stretch gap-1">
            {/* All Categories */}
            {showCategoryMenu && (
              <div
                ref={catRef}
                className="relative w-64 shrink-0 mr-4"
                onMouseEnter={openCats}
                onMouseLeave={closeCats}
              >
                <button
                  type="button"
                  onClick={() => setCatOpen((v) => !v)}
                  aria-expanded={catOpen}
                  aria-haspopup="true"
                  className="h-full w-full px-5 flex items-center justify-between bg-accent text-white text-sm font-semibold"
                >
                  <span className="flex items-center gap-2.5">
                    <Menu size={18} />
                    All Categories
                  </span>
                  <ChevronDown
                    size={15}
                    className={`transition-transform ${catOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {catOpen && (
                  <div className="absolute left-0 top-full w-full bg-surface border border-line border-t-0 shadow-lg z-50">
                    <ul className="py-1">
                      {parentCategories
                        .slice(0, MAX_MENU_CATEGORIES)
                        .map((cat) => {
                          const kids = childrenOf(cat.id);
                          const hasKids = kids.length > 0;
                          const open = activeParent === cat.id;
                          return (
                            <li
                              key={cat.id}
                              className="relative"
                              onMouseEnter={() => setActiveParent(cat.id)}
                            >
                              <Link
                                href={`/shop?category=${cat.slug || cat.id}`}
                                className={`flex items-center justify-between px-4 py-2.5 text-sm transition-colors ${
                                  open
                                    ? "text-accent bg-primary/5"
                                    : "text-ink hover:text-accent hover:bg-primary/5"
                                }`}
                              >
                                <span className="truncate">{cat.name}</span>
                                {hasKids && (
                                  <ChevronRight
                                    size={14}
                                    className="shrink-0 text-muted"
                                  />
                                )}
                              </Link>

                              {hasKids && open && (
                                <div className="absolute left-full top-0 -ml-px w-60 bg-surface border border-line shadow-lg py-1">
                                  <Link
                                    href={`/shop?category=${cat.slug || cat.id}`}
                                    className="block px-4 py-2.5 text-sm font-semibold text-accent hover:bg-primary/5"
                                  >
                                    All {cat.name}
                                  </Link>
                                  {kids.map((child) => (
                                    <Link
                                      key={child.id}
                                      href={`/shop?category=${child.slug || child.id}`}
                                      className="block px-4 py-2.5 text-sm text-ink hover:text-accent hover:bg-primary/5 transition-colors"
                                    >
                                      {child.name}
                                    </Link>
                                  ))}
                                </div>
                              )}
                            </li>
                          );
                        })}
                    </ul>
                    {parentCategories.length > MAX_MENU_CATEGORIES && (
                      <Link
                        href="/shop"
                        className="block px-4 py-2.5 text-sm font-semibold text-accent border-t border-line hover:bg-primary/5"
                      >
                        View all categories →
                      </Link>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Primary links */}
            <nav aria-label="Primary" className="flex items-stretch">
              {NAV_LINKS.map(({ href, label }) => {
                const active = isActiveLink(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`px-4 flex items-center text-[13px] font-medium border-b-2 transition-colors ${
                      active
                        ? "border-accent text-white"
                        : "border-transparent text-white/80 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
            </nav>

            {/* Live sales */}
            <div className="ml-auto flex items-center gap-2">
              {liveSessions.slice(0, 2).map((s) => (
                <Link
                  key={s.id}
                  href={`/sale/${s.slug}`}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-accent text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <Zap size={12} className="shrink-0" />
                  <span className="max-w-[130px] truncate">{s.name}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
