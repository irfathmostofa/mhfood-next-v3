"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import ProductCard from "@/components/ProductCard";

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "rating", label: "Top Rated" },
];

export default function ShopClient({
  categories = [],
  brands = [],
  products = [],
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  // Free-text filters are kept local and debounced into the URL.
  const [query, setQuery] = useState(searchParams.get("q") || "");
  const [minPrice, setMinPrice] = useState(searchParams.get("min") || "");
  const [maxPrice, setMaxPrice] = useState(searchParams.get("max") || "");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const inputTimer = useRef(null);

  // Instant filters are derived directly from the URL.
  const category = searchParams.get("category") || "all";
  const brand = searchParams.get("brand") || "all";
  const sort = searchParams.get("sort") || "newest";
  const inStockOnly = searchParams.get("instock") === "1";

  // Parent / child structure. A category whose parent is missing from the
  // list (e.g. hidden parent) is treated as top level so it never disappears.
  const { roots, childrenByParent, activeAncestors } = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const childrenByParent = new Map();
    const roots = [];

    categories.forEach((c) => {
      if (c.parent_id && byId.has(c.parent_id)) {
        const list = childrenByParent.get(c.parent_id) || [];
        list.push(c);
        childrenByParent.set(c.parent_id, list);
      } else {
        roots.push(c);
      }
    });

    // Ids of every ancestor of the selected category.
    const activeAncestors = new Set();
    const active = categories.find((c) => (c.slug || c.id) === category);
    let cur = active;
    const seen = new Set();
    while (cur?.parent_id && byId.has(cur.parent_id) && !seen.has(cur.id)) {
      seen.add(cur.id);
      activeAncestors.add(cur.parent_id);
      cur = byId.get(cur.parent_id);
    }

    return { roots, childrenByParent, activeAncestors };
  }, [categories, category]);

  // Keep the path to the selected category open (also on first load / links).
  useEffect(() => {
    if (activeAncestors.size === 0) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      activeAncestors.forEach((id) => next.add(id));
      return next.size === prev.size ? prev : next;
    });
  }, [activeAncestors]);

  // Keep local input state in sync when navigating from the header search.
  useEffect(() => {
    setQuery(searchParams.get("q") || "");
    setMinPrice(searchParams.get("min") || "");
    setMaxPrice(searchParams.get("max") || "");
  }, [searchParams]);

  function updateParams(changes) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value === "" || value === null || value === undefined) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    const newUrl = `/shop${params.toString() ? `?${params.toString()}` : ""}`;
    startTransition(() => {
      router.replace(newUrl, { scroll: false });
    });
  }

  function toggleExpanded(id) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectCategory(cat) {
    updateParams({ category: cat.slug || cat.id });
    // Opening a parent reveals its sub-categories right away.
    if (childrenByParent.has(cat.id)) {
      setExpanded((prev) => new Set(prev).add(cat.id));
    }
  }

  // Debounce free-text filters (query + price range) into the URL.
  useEffect(() => {
    clearTimeout(inputTimer.current);
    inputTimer.current = setTimeout(() => {
      const cur = new URLSearchParams(searchParams.toString());
      if (
        query === (cur.get("q") || "") &&
        minPrice === (cur.get("min") || "") &&
        maxPrice === (cur.get("max") || "")
      ) {
        return;
      }
      updateParams({ q: query, min: minPrice, max: maxPrice });
    }, 400);
    return () => clearTimeout(inputTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, minPrice, maxPrice]);

  function resetFilters() {
    setQuery("");
    setMinPrice("");
    setMaxPrice("");
    updateParams({
      q: "",
      category: "",
      brand: "",
      sort: "",
      min: "",
      max: "",
      instock: "",
    });
  }

  const activeFilterCount = [
    category !== "all",
    brand !== "all",
    !!minPrice,
    !!maxPrice,
    inStockOnly,
  ].filter(Boolean).length;

  // One category row, plus its children (recursive, any depth).
  function renderCategory(cat) {
    const key = cat.slug || cat.id;
    const kids = childrenByParent.get(cat.id) || [];
    const isActive = category === key;
    const isOpen = expanded.has(cat.id);
    const isAncestor = activeAncestors.has(cat.id);

    return (
      <div key={cat.id}>
        <div
          className={`flex items-center rounded-lg border transition-colors ${
            isActive ? "border-accent" : "border-transparent hover:border-line"
          }`}
        >
          <button
            onClick={() => selectCategory(cat)}
            className={`flex-1 min-w-0 text-left px-3 py-2 text-sm truncate ${
              isActive
                ? "text-ink font-medium"
                : isAncestor
                  ? "text-ink font-semibold"
                  : "text-ink"
            }`}
          >
            {cat.name}
          </button>
          {kids.length > 0 && (
            <button
              onClick={() => toggleExpanded(cat.id)}
              aria-label={`${isOpen ? "Collapse" : "Expand"} ${cat.name}`}
              aria-expanded={isOpen}
              className={`p-2 shrink-0 ${isActive ? "text-ink" : "text-muted"}`}
            >
              <ChevronDown
                size={14}
                className={`transition-transform ${isOpen ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </div>

        {kids.length > 0 && isOpen && (
          <div className="ml-3 mt-1 pl-2 border-l border-line flex flex-col gap-1">
            {kids.map((child) => renderCategory(child))}
          </div>
        )}
      </div>
    );
  }

  const filterPanel = useMemo(
    () => (
      <div className="space-y-6">
        <div>
          <h3 className="text-sm font-semibold text-ink mb-3">
            Price Range (৳)
          </h3>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              placeholder="Min"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              className="input"
            />
            <span className="text-muted">–</span>
            <input
              type="number"
              min="0"
              placeholder="Max"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="input"
            />
          </div>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink mb-3">Category</h3>
          <div className="flex flex-col gap-1">
            <button
              onClick={() => updateParams({ category: "" })}
              className={`text-left px-3 py-2 rounded-lg border text-sm transition-colors ${
                category === "all"
                  ? "border-accent text-ink font-medium"
                  : "border-transparent text-ink hover:border-line"
              }`}
            >
              All Products
            </button>
            {roots.map((cat) => renderCategory(cat))}
          </div>
        </div>
        {brands.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink mb-3">Brand</h3>
            <div className="flex flex-col gap-1">
              <button
                onClick={() => updateParams({ brand: "" })}
                className={`text-left px-3 py-2 rounded-lg border text-sm transition-colors ${
                  brand === "all"
                    ? "border-accent text-ink font-medium"
                    : "border-transparent text-ink hover:border-line"
                }`}
              >
                All Brands
              </button>
              {brands.map((item) => (
                <button
                  key={item.id}
                  onClick={() => updateParams({ brand: item.slug || item.id })}
                  className={`text-left px-3 py-2 rounded-lg border text-sm transition-colors ${
                    brand === (item.slug || item.id)
                      ? "border-accent text-ink font-medium"
                      : "border-transparent text-ink hover:border-line"
                  }`}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-ink cursor-pointer select-none">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) =>
              updateParams({ instock: e.target.checked ? "1" : "" })
            }
            className="w-4 h-4 rounded accent-accent"
          />
          In stock only
        </label>

        {activeFilterCount > 0 && (
          <button
            onClick={resetFilters}
            className="text-sm text-ink underline hover:no-underline"
          >
            Clear all filters
          </button>
        )}
      </div>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      minPrice,
      maxPrice,
      inStockOnly,
      category,
      brand,
      activeFilterCount,
      roots,
      childrenByParent,
      activeAncestors,
      expanded,
      brands,
    ],
  );

  return (
    <div className="max-w-[97%] mx-auto px-2 lg:px-3 py-8">
      <div className="flex items-center justify-between gap-4 mb-2 flex-wrap">
        <h1 className="font-display text-2xl sm:text-3xl text-ink">
          {query
            ? `Search “${query}”`
            : brand !== "all"
              ? brands.find((b) => b.slug === brand)?.name || "Shop"
              : category !== "all"
                ? categories.find((c) => c.slug === category)?.name || "Shop"
                : "Shop"}
        </h1>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setFiltersOpen(true)}
            className="lg:hidden flex items-center gap-2 px-4 py-2 rounded-full border border-line text-sm text-ink hover:border-primary transition-colors"
          >
            <SlidersHorizontal size={16} />
            Filters
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 flex items-center justify-center text-[10px] rounded-full border border-accent text-ink">
                {activeFilterCount}
              </span>
            )}
          </button>

          <select
            value={sort}
            onChange={(e) => updateParams({ sort: e.target.value })}
            className="px-3 py-2 rounded-full border border-line text-sm text-ink outline-none focus:border-primary bg-surface transition-colors"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {query && (
        <p className="text-sm text-muted mb-6">
          Search results for &ldquo;
          <span className="text-ink font-medium">{query}</span>
          &rdquo;
          <button
            onClick={() => {
              setQuery("");
              updateParams({ q: "" });
            }}
            className="ml-2 text-ink underline hover:no-underline"
          >
            Clear
          </button>
        </p>
      )}

      <div className="flex gap-8 mt-6">
        <aside className="hidden lg:block w-60 shrink-0">
          <div className="sticky top-24 card p-5">{filterPanel}</div>
        </aside>

        <div className="flex-1 min-w-0">
          {isPending ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-3 gap-4 sm:gap-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-3/4 bg-primary/5 rounded-2xl animate-pulse"
                />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="text-center py-16">
              <p className="text-sm text-muted mb-2">
                No products match your filters.
              </p>
              <button
                onClick={resetFilters}
                className="text-sm text-ink underline hover:no-underline"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-6">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Mobile filter drawer */}
      <div
        onClick={() => setFiltersOpen(false)}
        className={`fixed inset-0 bg-black/40 z-60 transition-opacity duration-300 lg:hidden ${
          filtersOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />
      <aside
        className={`fixed top-0 left-0 h-full w-full sm:w-96 bg-background z-70 shadow-2xl flex flex-col transform transition-transform duration-300 lg:hidden ${
          filtersOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-5 h-16 border-b border-line shrink-0">
          <h2 className="font-display text-lg text-ink">Filters</h2>
          <button
            onClick={() => setFiltersOpen(false)}
            aria-label="Close filters"
            className="p-1.5 rounded-full hover:bg-primary/5 text-ink"
          >
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{filterPanel}</div>
        <div className="border-t border-line px-5 py-4 shrink-0">
          <button
            onClick={() => setFiltersOpen(false)}
            className="btn btn-primary w-full"
          >
            Show {products.length} result{products.length !== 1 ? "s" : ""}
          </button>
        </div>
      </aside>
    </div>
  );
}
