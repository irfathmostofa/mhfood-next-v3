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
    "Fashion",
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

  const catByName = new Map(
    categories.map((c) => [String(c.name).trim().toLowerCase(), c.id]),
  );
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

    // Category / brand (matched by name)
    const categoryName = get("category");
    const brandName = get("brand");
    const category_id = categoryName
      ? catByName.get(categoryName.toLowerCase()) || null
      : null;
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
        newCategory: categoryName && !category_id ? categoryName : "",
        newBrand: brandName && !brand_id ? brandName : "",
        images,
        variants,
      },
    };
  });

  return { rows };
}
