import { parseCsv, toCsv } from "@/lib/csv";
import { slugify, stripSlugSpaces } from "@/lib/slugify";
import { toHtml } from "@/lib/richtext";

export const BULK_COLUMNS = [
  "name",
  "slug",
  "category",
  "brand",
  "short_description",
  "description",
  "cost",
  "regular_price",
  "price",
  "stock",
  "unit",
  "weight",
  "is_featured",
  "is_active",
  "image_urls",
  "variants",
];

// Category column accepts a plain name ("Fashion") or a path
// ("Fashion > T-Shirts > Polo"). Use the path form for sub-categories.
const TEMPLATE_ROWS = [
  [
    "Organic Tomatoes",
    "organic-tomatoes",
    "Vegetables & Greens",
    "",
    "Sun-ripened tomatoes",
    "Fresh, pesticide-free tomatoes.\n\nGreat for salads and curries.",
    50,
    90,
    80,
    60,
    "per kg",
    1,
    "yes",
    "yes",
    "https://example.com/tomato-1.jpg|https://example.com/tomato-2.jpg",
    "",
  ],
  [
    "Cotton T-Shirt",
    "",
    "Fashion > T-Shirts",
    "MyBrand",
    "Soft everyday tee",
    "Comfortable 100% cotton t-shirt.",
    250,
    600,
    450,
    0,
    "per piece",
    0.25,
    "no",
    "yes",
    "https://example.com/tshirt.jpg",
    "Size:M:0:10|Size:L:0:8|Size:XL:30:5|Color:Black:0:12|Color:White:0:11",
  ],
  [
    "খাঁটি সরিষার তেল ১ লিটার",
    "mustard-oil-1-litre",
    "Oil & Ghee",
    "",
    "ঘানিতে ভাঙানো খাঁটি সরিষার তেল",
    "১০০% খাঁটি সরিষার তেল।",
    220,
    280,
    260,
    40,
    "per litre",
    1,
    "yes",
    "yes",
    "https://example.com/oil.jpg",
    "",
  ],
];

// BOM so Excel opens Bangla text correctly.
export function templateCsv() {
  return "\uFEFF" + toCsv([BULK_COLUMNS, ...TEMPLATE_ROWS]);
}

const ALIASES = {
  selling_price: "price",
  sale_price: "price",
  image: "image_urls",
  images: "image_urls",
  image_url: "image_urls",
  variant: "variants",
  featured: "is_featured",
  active: "is_active",
  category_name: "category",
  brand_name: "brand",
  short_desc: "short_description",
};

function normalizeHeader(h) {
  const key = String(h || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return ALIASES[key] || key;
}

function latinDigits(v) {
  return String(v ?? "").replace(/[০-৯]/g, (d) => "০১২৩৪৫৬৭৮৯".indexOf(d));
}

function toBool(v, fallback) {
  const s = String(v ?? "")
    .trim()
    .toLowerCase();
  if (!s) return fallback;
  if (["true", "yes", "y", "1"].includes(s)) return true;
  if (["false", "no", "n", "0"].includes(s)) return false;
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Category hierarchy helpers                                          */
/* ------------------------------------------------------------------ */

const CAT_SEP = /\s*>\s*/;

function splitCategoryPath(raw) {
  return String(raw || "")
    .split(CAT_SEP)
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCategoryIndex(categories) {
  // "parentId::name" -> id  (used to walk a path level by level)
  const byParentAndName = new Map();
  // "name" -> [ids]         (used for plain single-name lookups)
  const byName = new Map();

  categories.forEach((c) => {
    const name = String(c.name).trim().toLowerCase();
    byParentAndName.set(`${c.parent_id || ""}::${name}`, c.id);
    byName.set(name, [...(byName.get(name) || []), c.id]);
  });

  return { byParentAndName, byName };
}

// Returns { id, missing, parentId, error }
//  id       -> existing leaf category id (null if something is missing)
//  missing  -> names that still have to be created, parent first
//  parentId -> deepest existing ancestor that missing[0] attaches to
function resolveCategoryPath(raw, index) {
  const parts = splitCategoryPath(raw);
  if (parts.length === 0) return { id: null, missing: [], parentId: null };

  // Single name: direct match, but refuse ambiguous names.
  if (parts.length === 1) {
    const ids = index.byName.get(parts[0].toLowerCase()) || [];
    if (ids.length === 1) return { id: ids[0], missing: [], parentId: null };
    if (ids.length > 1) {
      return {
        id: null,
        missing: [],
        parentId: null,
        error: `Category "${parts[0]}" exists under more than one parent. Use "Parent > ${parts[0]}".`,
      };
    }
    return { id: null, missing: parts, parentId: null };
  }

  // Path: walk down from the top level.
  let parentId = null;
  for (let i = 0; i < parts.length; i++) {
    const found = index.byParentAndName.get(
      `${parentId || ""}::${parts[i].toLowerCase()}`,
    );
    if (!found) {
      return { id: null, missing: parts.slice(i), parentId };
    }
    parentId = found;
  }
  return { id: parentId, missing: [], parentId: null };
}

/**
 * Find-or-create ONE category under a parent. Never inserts a duplicate:
 *  1. checks the in-memory cache (rows of this import),
 *  2. checks the database (catches categories added after the page loaded),
 *  3. inserts only if both miss. A unique-violation is re-selected, not failed.
 */
async function findOrCreateCategory(
  { name, parentId, slugBase },
  cache,
  supabase,
) {
  const clean = name.trim();
  const key = `${parentId || ""}::${clean.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key);

  const findExisting = async () => {
    let q = supabase.from("categories").select("id, name");
    q = parentId ? q.eq("parent_id", parentId) : q.is("parent_id", null);
    const { data, error } = await q;
    if (error) throw error;
    return (data || []).find(
      (c) => String(c.name).trim().toLowerCase() === clean.toLowerCase(),
    );
  };

  let existing = await findExisting();
  if (existing) {
    cache.set(key, existing.id);
    return existing.id;
  }

  const base =
    slugBase || slugify(clean) || `category-${Date.now().toString(36)}`;
  let result = await supabase
    .from("categories")
    .insert({
      name: clean,
      slug: base,
      parent_id: parentId,
      is_active: true,
      sort_order: 0,
    })
    .select("id")
    .single();

  if (result.error && result.error.code === "23505") {
    // Duplicate name under this parent (someone else just created it)?
    existing = await findExisting();
    if (existing) {
      cache.set(key, existing.id);
      return existing.id;
    }
    // Otherwise it was only the slug that collided: retry with a suffix.
    result = await supabase
      .from("categories")
      .insert({
        name: clean,
        slug: `${base}-${Date.now().toString(36)}`,
        parent_id: parentId,
        is_active: true,
        sort_order: 0,
      })
      .select("id")
      .single();
  }

  if (result.error) throw result.error;
  cache.set(key, result.data.id);
  return result.data.id;
}

/**
 * Resolve the leaf category id for one parsed row, creating any missing
 * levels (parent first) without duplicating parents.
 * `cache` must be shared by all rows of one import.
 */
export async function ensureCategoryPath(row, cache, supabase) {
  const {
    category_id,
    newCategoryMissing: missing,
    newCategoryParentId,
  } = row.data;
  if (!missing || missing.length === 0) return category_id;

  let parentId = newCategoryParentId || null;
  for (let i = 0; i < missing.length; i++) {
    parentId = await findOrCreateCategory(
      {
        name: missing[i],
        parentId,
        // "bras", then "bras-teen": keeps slugs unique across parents
        slugBase: slugify(missing.slice(0, i + 1).join(" ")),
      },
      cache,
      supabase,
    );
  }
  return parentId;
}

/**
 * Easiest way to wire it in: call once with all valid rows BEFORE inserting
 * products. Runs strictly one row at a time (never Promise.all, that is what
 * creates duplicate parents) and returns Map<line, categoryId>.
 *
 *   const categoryIds = await resolveRowCategories(validRows, supabase);
 *   // product.category_id = categoryIds.get(row.line) ?? row.data.category_id
 */
export async function resolveRowCategories(rows, supabase) {
  const cache = new Map();
  const result = new Map();
  for (const row of rows) {
    result.set(row.line, await ensureCategoryPath(row, cache, supabase));
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

export function parseBulkProducts(
  text,
  { categories = [], brands = [], existingSlugs = [] } = {},
) {
  const table = parseCsv(text);
  if (table.length < 2) {
    return { rows: [], error: "The file has no product rows." };
  }

  const headers = table[0].map(normalizeHeader);
  if (!headers.includes("name") || !headers.includes("price")) {
    return {
      rows: [],
      error:
        'Required columns "name" and "price" are missing. Use the template.',
    };
  }

  const catIndex = buildCategoryIndex(categories);
  const brandByName = new Map(
    brands.map((b) => [String(b.name).trim().toLowerCase(), b.id]),
  );
  const usedSlugs = new Set(existingSlugs);

  const rows = table.slice(1).map((cells, idx) => {
    const line = idx + 2;
    const errors = [];
    const warnings = [];
    const get = (key) => {
      const i = headers.indexOf(key);
      return i < 0 ? "" : String(cells[i] ?? "").trim();
    };

    const num = (key, label) => {
      const raw = latinDigits(get(key)).replace(/[,৳\s]/g, "");
      if (raw === "") return 0;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        errors.push(`${label} must be a number of 0 or more.`);
        return 0;
      }
      return n;
    };

    const name = get("name");
    if (!name) errors.push("Name is required.");

    const errorsBeforePrice = errors.length;
    const price = num("price", "Price");
    if (errors.length === errorsBeforePrice && !(price > 0)) {
      errors.push("Price must be greater than 0.");
    }
    const cost = num("cost", "Cost");
    const regular_price = num("regular_price", "Regular price");
    const weight = num("weight", "Weight");
    let stock = Math.floor(num("stock", "Stock"));

    // Variants: Group:Value:PriceAdjustment:Stock | ...
    const variants = [];
    const seenVariants = new Set();
    get("variants")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((part) => {
        const [group, value, adj, stk] = part.split(":").map((s) => s.trim());
        const a = adj ? Number(latinDigits(adj)) : 0;
        const s = stk ? Number(latinDigits(stk)) : 0;
        if (
          !group ||
          !value ||
          !Number.isFinite(a) ||
          !Number.isFinite(s) ||
          s < 0
        ) {
          errors.push(
            `Variant "${part}" must look like Group:Value:PriceAdjustment:Stock.`,
          );
          return;
        }
        const key = `${group.toLowerCase()}::${value.toLowerCase()}`;
        if (seenVariants.has(key)) {
          warnings.push(`Duplicate variant ${group}: ${value} skipped.`);
          return;
        }
        seenVariants.add(key);
        variants.push({
          name: group,
          value,
          price_adjustment: a,
          stock: Math.floor(s),
          sort_order: variants.length,
        });
      });
    if (variants.length > 0) {
      stock = variants.reduce((sum, v) => sum + v.stock, 0);
    }

    // Images
    const images = get("image_urls")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    images.forEach((url) => {
      if (!/^https?:\/\/\S+$/i.test(url)) {
        errors.push(`Image "${url}" is not a valid http(s) URL.`);
      }
    });

    // Category (plain name or "Parent > Child") / brand (by name)
    const categoryRaw = get("category");
    const brandName = get("brand");

    const cat = resolveCategoryPath(categoryRaw, catIndex);
    if (cat.error) errors.push(cat.error);
    const category_id = cat.id;

    const brand_id = brandName
      ? brandByName.get(brandName.toLowerCase()) || null
      : null;

    // Unique slug (also across rows inside this file)
    const baseSlug =
      stripSlugSpaces(get("slug")) ||
      slugify(name) ||
      `product-${Date.now().toString(36)}`;
    let slug = baseSlug;
    let n = 2;
    while (usedSlugs.has(slug)) slug = `${baseSlug}-${n++}`;
    if (slug !== baseSlug) {
      warnings.push(`Slug "${baseSlug}" already exists — using "${slug}".`);
    }
    usedSlugs.add(slug);

    return {
      line,
      errors,
      warnings,
      data: {
        name,
        slug,
        short_description: get("short_description"),
        description: toHtml(get("description")),
        cost,
        regular_price,
        price,
        stock,
        unit: get("unit"),
        weight,
        is_featured: toBool(get("is_featured"), false),
        is_active: toBool(get("is_active"), true),
        category_id,
        brand_id,
        // Full path text for preview ("Men > Shirts"), only when something is new
        newCategory: cat.missing.length
          ? splitCategoryPath(categoryRaw).join(" > ")
          : "",
        newCategoryMissing: cat.missing, // names to create, parent first
        newCategoryParentId: cat.parentId, // existing ancestor to attach to
        newBrand: brandName && !brand_id ? brandName : "",
        images,
        variants,
      },
    };
  });

  return { rows };
}
