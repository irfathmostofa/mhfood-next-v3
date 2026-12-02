import { Suspense } from "react";
import { getSeoSettings, getCategories, getBrands, getTheme } from "@/lib/site";
import { buildMetadata } from "@/lib/seo";
import { getProductsWithRatings } from "@/lib/products";
import ShopClient from "@/components/ShopClient";

export async function generateMetadata({ searchParams }) {
  const params = await searchParams;
  const [seo, theme, categories, brands] = await Promise.all([
    getSeoSettings(),
    getTheme(),
    getCategories(),
    getBrands(),
  ]);
  const categorySlug = params?.category || "";
  const brandSlug = params?.brand || "";
  const activeCategory = categorySlug
    ? categories.find((c) => c.slug === categorySlug)
    : null;
  const activeBrand = brandSlug
    ? brands.find((b) => b.slug === brandSlug)
    : null;
  const query = (params?.q || "").trim();
  const title = query
    ? `Search “${query}”`
    : activeBrand
      ? activeBrand.name
      : activeCategory
        ? activeCategory.name
        : "Shop";
  const description = activeBrand
    ? `Shop ${activeBrand.name} at ${seo?.site_name || "our store"}.`
    : activeCategory
      ? `Shop ${activeCategory.name} at ${seo?.site_name || "our store"}.`
      : seo?.home_description ||
        "Browse our full collection of fresh food and groceries.";

  return buildMetadata({
    seo,
    theme,
    title,
    description,
    path: "/shop",
  });
}

export default async function ShopPage({ searchParams }) {
  const params = await searchParams;
  const query = (params?.q || "").trim();
  const category = params?.category || "all";
  const brand = params?.brand || "all";
  const sort = params?.sort || "newest";
  const min = params?.min || "";
  const max = params?.max || "";
  const inStockOnly = params?.instock === "1";

  const [categories, brands] = await Promise.all([
    getCategories(),
    getBrands(),
  ]);
  // Returns the category id plus every descendant id (children, grandchildren…).
  function withDescendantIds(rootId, categories) {
    const ids = new Set([rootId]);
    let added = true;
    while (added) {
      added = false;
      for (const c of categories) {
        if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) {
          ids.add(c.id);
          added = true;
        }
      }
    }
    return [...ids];
  }
  // The category query param is now a slug. Resolve it to an id server-side.
  const activeCategory =
    category !== "all" ? categories.find((c) => c.slug === category) : null;
  const activeBrand =
    brand !== "all" ? brands.find((b) => b.slug === brand) : null;
  const categoryIds = activeCategory
    ? withDescendantIds(activeCategory.id, categories)
    : category !== "all"
      ? ["00000000-0000-0000-0000-000000000000"] // unknown slug -> no results
      : undefined;
  const { products } = await getProductsWithRatings({
    categoryIds,
    brandId:
      activeBrand?.id ||
      (brand !== "all" ? "00000000-0000-0000-0000-000000000000" : undefined),
    query,
    minPrice: min,
    maxPrice: max,
    inStockOnly,
    sort,
  });

  const sortedProducts =
    sort === "rating"
      ? [...(products || [])].sort(
          (a, b) => Number(b.avg_rating) - Number(a.avg_rating),
        )
      : products || [];

  return (
    <Suspense
      fallback={
        <div className="py-24 text-center text-sm text-muted">
          Loading shop...
        </div>
      }
    >
      <ShopClient
        categories={categories}
        brands={brands}
        products={sortedProducts}
      />
    </Suspense>
  );
}
