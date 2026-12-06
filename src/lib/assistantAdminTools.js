// Admin assistant tools. READ-ONLY. `sb` must be the authenticated client
// from createAdminClient(), created after requireAdmin() succeeded.
// Dates are resolved here (Asia/Dhaka, UTC+6, no DST) — the model never
// does date maths, it only picks a `period` or explicit from/to.
import { extractKeywords } from "@/lib/seoAnalyzer";
import { stripHtml } from "@/lib/richtext";

const DHAKA_OFFSET_MS = 6 * 3600 * 1000;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function today() {
  return new Date(Date.now() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function resolveRange({ period, from, to } = {}) {
  const t = today();
  let f = from;
  let e = to;
  switch (period) {
    case "today":
      f = e = t;
      break;
    case "yesterday":
      f = e = addDays(t, -1);
      break;
    case "last_7_days":
      f = addDays(t, -6);
      e = t;
      break;
    case "last_30_days":
      f = addDays(t, -29);
      e = t;
      break;
    case "this_month":
      f = `${t.slice(0, 8)}01`;
      e = t;
      break;
    case "last_month": {
      e = addDays(`${t.slice(0, 8)}01`, -1);
      f = `${e.slice(0, 8)}01`;
      break;
    }
    case "this_year":
      f = `${t.slice(0, 5)}01-01`;
      e = t;
      break;
    case "all_time":
      f = "2000-01-01";
      e = t;
      break;
    default:
      break;
  }
  if (!f && !e) f = e = t;
  if (!f) f = e;
  if (!e) e = f;
  if (!DATE_RE.test(f) || !DATE_RE.test(e)) {
    throw new Error("Dates must be YYYY-MM-DD.");
  }
  if (f > e) [f, e] = [e, f];
  return {
    from: f,
    to: e,
    startISO: new Date(`${f}T00:00:00+06:00`).toISOString(),
    endISO: new Date(`${e}T23:59:59.999+06:00`).toISOString(),
  };
}

// Supabase caps each response (default 1000 rows), so page through.
async function fetchAll(buildQuery, pageSize = 1000, maxPages = 10) {
  const rows = [];
  for (let p = 0; p < maxPages; p++) {
    const { data, error } = await buildQuery().range(
      p * pageSize,
      (p + 1) * pageSize - 1,
    );
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

function cleanTerm(value) {
  return String(value ?? "")
    .replace(/[%*(),\\"'`]/g, " ")
    .trim();
}

const PERIODS = [
  "today",
  "yesterday",
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "this_year",
  "all_time",
];

const RANGE_PROPS = {
  period: { type: "string", enum: PERIODS },
  from: { type: "string", description: "YYYY-MM-DD (use with `to`)." },
  to: { type: "string", description: "YYYY-MM-DD" },
};

export const ADMIN_TOOLS = [
  {
    name: "sales_summary",
    description:
      "Sales report for a date range: order counts by status, revenue, average order value, product cost, gross profit, expenses and net profit.",
    parameters: { type: "object", properties: RANGE_PROPS },
  },
  {
    name: "top_products",
    description:
      "Best-selling products in a date range (cancelled orders excluded).",
    parameters: {
      type: "object",
      properties: {
        ...RANGE_PROPS,
        by: { type: "string", enum: ["quantity", "revenue"] },
        limit: { type: "integer", description: "1-20, default 5." },
      },
    },
  },
  {
    name: "stock_report",
    description:
      "Stock levels. mode=low lists products at/below threshold, out lists out-of-stock, search finds products by name, summary gives counts only.",
    parameters: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["low", "out", "search", "summary"] },
        query: { type: "string", description: "Product name (mode=search)." },
        threshold: {
          type: "integer",
          description: "Low-stock limit, default 10.",
        },
        limit: { type: "integer", description: "1-50, default 20." },
      },
    },
  },
  {
    name: "order_lookup",
    description:
      "Find orders by tracking code, customer phone, or status within a date range.",
    parameters: {
      type: "object",
      properties: {
        ...RANGE_PROPS,
        tracking_code: { type: "string" },
        phone: { type: "string" },
        status: {
          type: "string",
          enum: [
            "pending",
            "confirmed",
            "out_for_delivery",
            "delivered",
            "cancelled",
          ],
        },
        limit: { type: "integer", description: "1-25, default 10." },
      },
    },
  },
  {
    name: "expenses_summary",
    description: "Expenses in a date range, grouped by expense type.",
    parameters: { type: "object", properties: RANGE_PROPS },
  },
  {
    name: "attention_summary",
    description:
      "What needs attention now: pending orders, new enquiries, new custom orders, low and out-of-stock counts.",
  },
  {
    name: "find_duplicates",
    description:
      "Find likely duplicates: similar product names, products sharing the same image, abandoned AI drafts, duplicate categories, customers with the same phone under different names, and possible double-submitted orders (last 30 days).",
    parameters: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["all", "products", "categories", "customers", "orders"],
        },
      },
    },
  },
  {
    name: "restock_suggestions",
    description:
      "Restock advice from real sales speed: per-day sales, days of stock left, suggested order quantity and estimated cost.",
    parameters: {
      type: "object",
      properties: {
        days: {
          type: "integer",
          description: "Sales window, 7-180, default 30.",
        },
        target_days: {
          type: "integer",
          description:
            "Days of stock to aim for after restocking, 7-120, default 21.",
        },
        limit: { type: "integer", description: "1-30, default 15." },
      },
    },
  },
  {
    name: "marketing_insights",
    description:
      "Facts for marketing advice: revenue vs previous period, top products and categories, thin-margin bestsellers, slow movers with cash tied up, repeat/new/lapsed customers, top delivery areas, coupon usage, best weekdays.",
    parameters: { type: "object", properties: RANGE_PROPS },
  },
  {
    name: "seo_keyword_ideas",
    description:
      "mode=product: returns one product's copy, saved keywords, keywords found in its text and SEO issues so you can propose keywords. mode=audit: lists products with weak SEO (long names, missing short description, thin description, no keywords).",
    parameters: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["product", "audit"] },
        query: { type: "string", description: "Product name (mode=product)." },
      },
    },
  },
  {
    name: "navigate_admin",
    description:
      "Find the admin page for a task and show the admin a button to open it. Pass English keywords even if the admin wrote Bangla, e.g. 'courier parcel' or 'add coupon'.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
];

export function createAdminHandlers(sb) {
  async function sales_summary(args) {
    const r = resolveRange(args);

    const [orders, items, products, expenseRows] = await Promise.all([
      fetchAll(() =>
        sb
          .from("orders")
          .select("id, total_amount, status, order_type")
          .gte("created_at", r.startISO)
          .lte("created_at", r.endISO)
          .order("created_at", { ascending: false })
          .order("id"),
      ),
      fetchAll(() =>
        sb
          .from("order_items")
          .select("product_id, quantity, orders!inner(status, created_at)")
          .gte("orders.created_at", r.startISO)
          .lte("orders.created_at", r.endISO)
          .neq("orders.status", "cancelled")
          .order("id"),
      ),
      fetchAll(() => sb.from("products").select("id, cost").order("id")),
      fetchAll(() =>
        sb
          .from("expenses")
          .select("amount")
          .gte("expense_date", r.startISO)
          .lte("expense_date", r.endISO)
          .order("id"),
      ),
    ]);

    const byStatus = {};
    for (const o of orders) {
      const st = (byStatus[o.status] ||= { orders: 0, amount: 0 });
      st.orders += 1;
      st.amount += Number(o.total_amount || 0);
    }
    const valid = orders.filter((o) => o.status !== "cancelled");
    const revenue = valid.reduce(
      (sum, o) => sum + Number(o.total_amount || 0),
      0,
    );
    const costMap = Object.fromEntries(
      products.map((p) => [p.id, Number(p.cost) || 0]),
    );

    let productCost = 0;
    const noCost = new Set();
    for (const i of items) {
      const c = costMap[i.product_id] || 0;
      if (!c && i.product_id) noCost.add(i.product_id);
      productCost += c * Number(i.quantity || 0);
    }

    const expenses = expenseRows.reduce((s, e) => s + Number(e.amount || 0), 0);

    const grossProfit = revenue - productCost;
    return {
      range: { from: r.from, to: r.to },
      total_orders: orders.length,
      valid_orders: valid.length,
      by_status: Object.fromEntries(
        Object.entries(byStatus).map(([k, v]) => [
          k,
          { orders: v.orders, amount: round2(v.amount) },
        ]),
      ),
      manual_orders: valid.filter((o) => o.order_type === "manual").length,
      revenue: round2(revenue),
      average_order_value: valid.length ? round2(revenue / valid.length) : 0,
      product_cost: round2(productCost),
      gross_profit: round2(grossProfit),
      expenses: round2(expenses),
      net_profit: round2(grossProfit - expenses),
      sold_products_with_no_cost_set: noCost.size,
    };
  }

  async function top_products(args) {
    const r = resolveRange(args);
    const limit = clamp(Math.floor(Number(args.limit)) || 5, 1, 20);
    const by = args.by === "revenue" ? "revenue" : "quantity";

    const items = await fetchAll(() =>
      sb
        .from("order_items")
        .select(
          "product_id, product_name, quantity, price, orders!inner(status, created_at)",
        )
        .gte("orders.created_at", r.startISO)
        .lte("orders.created_at", r.endISO)
        .neq("orders.status", "cancelled")
        .order("id"),
    );

    const map = {};
    for (const i of items) {
      const key = i.product_id || i.product_name;
      const row = (map[key] ||= {
        name: i.product_name,
        quantity: 0,
        revenue: 0,
      });
      row.quantity += Number(i.quantity || 0);
      row.revenue += Number(i.price || 0) * Number(i.quantity || 0);
    }
    const ranked = Object.values(map)
      .sort((a, b) => b[by] - a[by])
      .slice(0, limit)
      .map((p) => ({ ...p, revenue: round2(p.revenue) }));

    return {
      range: { from: r.from, to: r.to },
      ranked_by: by,
      products: ranked,
    };
  }

  async function countOf(query) {
    const { count, error } = await query;
    if (error) {
      console.error("[assistant] count failed:", error.message);
      return null;
    }
    return count ?? 0;
  }

  async function stock_report(args) {
    const mode = ["low", "out", "search", "summary"].includes(args.mode)
      ? args.mode
      : "low";
    const th = clamp(Math.floor(Number(args.threshold)) || 10, 1, 1000);
    const limit = clamp(Math.floor(Number(args.limit)) || 20, 1, 50);

    const head = () =>
      sb
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true);
    const [active, out, low] = await Promise.all([
      countOf(head()),
      countOf(head().lte("stock", 0)),
      countOf(head().gt("stock", 0).lte("stock", th)),
    ]);
    const counts = {
      active_products: active,
      out_of_stock: out,
      low_stock: low,
      low_stock_threshold: th,
    };
    if (mode === "summary") return { counts };

    let q = sb
      .from("products")
      .select(
        "id, name, stock, unit, product_variants(name, value, stock, is_active)",
      )
      .eq("is_active", true);
    if (mode === "out") q = q.lte("stock", 0).order("name");
    else if (mode === "low")
      q = q.gt("stock", 0).lte("stock", th).order("stock");
    else {
      const term = cleanTerm(args.query);
      if (!term) return { counts, error: "Provide a product name to search." };
      q = q.ilike("name", `%${term}%`).order("name");
    }
    const { data, error } = await q.limit(limit);
    if (error) throw new Error(error.message);

    const products = (data || []).map((p) => ({
      name: p.name,
      stock: Number(p.stock),
      unit: p.unit || null,
      variants: (p.product_variants || [])
        .filter((v) => v.is_active !== false)
        .map((v) => ({
          option: `${v.name}: ${v.value}`,
          stock: Number(v.stock),
        })),
    }));

    let variantAlerts;
    if (mode === "low" || mode === "out") {
      const { data: vrows, error: verr } = await sb
        .from("product_variants")
        .select("name, value, stock, products!inner(name, is_active)")
        .eq("is_active", true)
        .eq("products.is_active", true)
        .lte("stock", mode === "out" ? 0 : th)
        .limit(30);
      if (!verr) {
        variantAlerts = (vrows || []).map((v) => ({
          product: v.products?.name,
          option: `${v.name}: ${v.value}`,
          stock: Number(v.stock),
        }));
      }
    }

    return {
      counts,
      shown: products.length,
      products,
      variant_alerts: variantAlerts,
    };
  }

  async function order_lookup(args) {
    const limit = clamp(Math.floor(Number(args.limit)) || 10, 1, 25);
    let q = sb
      .from("orders")
      .select(
        "id, tracking_code, customer_name, phone, status, total_amount, fulfillment_method, order_type, courier_status, created_at",
      )
      .order("created_at", { ascending: false });

    const code = cleanTerm(args.tracking_code).toUpperCase();
    const phone = String(args.phone || "").replace(/\D/g, "");
    if (code) q = q.eq("tracking_code", code);
    if (phone) q = q.ilike("phone", `%${phone.slice(-10)}%`);
    if (args.status) q = q.eq("status", args.status);
    let range;
    if (args.period || args.from || args.to) {
      range = resolveRange(args);
      q = q.gte("created_at", range.startISO).lte("created_at", range.endISO);
    }

    const { data, error } = await q.limit(limit);
    if (error) throw new Error(error.message);

    const orders = (data || []).map((o) => ({
      tracking_code: o.tracking_code,
      customer: o.customer_name,
      phone: o.phone,
      status: o.status,
      total: Number(o.total_amount),
      type: o.order_type === "manual" ? "manual" : "online",
      fulfillment: o.fulfillment_method,
      courier_status: o.courier_status || null,
      placed_at: o.created_at,
    }));

    let items;
    if (code && data?.length === 1) {
      const { data: rows } = await sb
        .from("order_items")
        .select("product_name, variant_text, quantity, price")
        .eq("order_id", data[0].id);
      items = (rows || []).map((i) => ({
        name: i.product_name,
        options: i.variant_text,
        quantity: i.quantity,
        price: Number(i.price),
      }));
    }
    return { count: orders.length, range, orders, items };
  }

  async function expenses_summary(args) {
    const r = resolveRange(args);
    const rows = await fetchAll(() =>
      sb
        .from("expenses")
        .select("amount, title, expense_types(name)")
        .gte("expense_date", r.startISO)
        .lte("expense_date", r.endISO)
        .order("id"),
    );
    const byType = {};
    for (const e of rows) {
      const name = e.expense_types?.name || "Uncategorized";
      const row = (byType[name] ||= { entries: 0, total: 0 });
      row.entries += 1;
      row.total += Number(e.amount || 0);
    }
    return {
      range: { from: r.from, to: r.to },
      total: round2(rows.reduce((s, e) => s + Number(e.amount || 0), 0)),
      by_type: Object.entries(byType)
        .map(([type, v]) => ({
          type,
          entries: v.entries,
          total: round2(v.total),
        }))
        .sort((a, b) => b.total - a.total),
    };
  }

  async function attention_summary() {
    const exact = { count: "exact", head: true };
    const [pending, enquiries, custom, low, out] = await Promise.all([
      countOf(sb.from("orders").select("id", exact).eq("status", "pending")),
      countOf(
        sb.from("product_enquiries").select("id", exact).eq("status", "new"),
      ),
      countOf(sb.from("custom_orders").select("id", exact).eq("status", "new")),
      countOf(
        sb
          .from("products")
          .select("id", exact)
          .eq("is_active", true)
          .gt("stock", 0)
          .lte("stock", 5),
      ),
      countOf(
        sb
          .from("products")
          .select("id", exact)
          .eq("is_active", true)
          .lte("stock", 0),
      ),
    ]);
    return {
      pending_orders: pending,
      new_enquiries: enquiries,
      new_custom_orders: custom,
      low_stock_products_5_or_less: low,
      out_of_stock_products: out,
      note: "null means that count could not be loaded.",
    };
  }
  async function find_duplicates(args) {
    const scope = ["products", "categories", "customers", "orders"].includes(
      args.scope,
    )
      ? args.scope
      : "all";
    const want = (s) => scope === "all" || scope === s;
    const out = {};
    const brief = (p) => ({
      name: p.name,
      slug: p.slug,
      price: Number(p.price),
      stock: p.stock,
      active: p.is_active,
    });

    if (want("products")) {
      const [products, images] = await Promise.all([
        fetchAll(() =>
          sb
            .from("products")
            .select("id, name, slug, price, stock, is_active")
            .order("id"),
        ),
        fetchAll(() =>
          sb.from("product_images").select("product_id, image_url").order("id"),
        ),
      ]);
      const nameById = Object.fromEntries(products.map((p) => [p.id, p.name]));
      const byUrl = {};
      for (const im of images)
        (byUrl[im.image_url] ||= new Set()).add(im.product_id);

      out.similar_products = similarPairs(products)
        .slice(0, 15)
        .map(({ a, b, score }) => ({
          similarity: round2(score),
          a: brief(a),
          b: brief(b),
        }));
      out.products_sharing_an_image = Object.values(byUrl)
        .filter((s) => s.size > 1)
        .slice(0, 10)
        .map((s) => [...s].map((id) => nameById[id]));
      const drafts = products.filter(
        (p) =>
          p.name === "Untitled product" || /^ai-[a-z0-9]+$/i.test(p.slug || ""),
      );
      out.abandoned_ai_drafts = {
        count: drafts.length,
        examples: drafts.slice(0, 5).map(brief),
      };
    }

    if (want("categories")) {
      const cats = await fetchAll(() =>
        sb.from("categories").select("id, name, parent_id").order("id"),
      );
      const group = {};
      for (const c of cats) {
        const key = `${c.parent_id || ""}::${normName(c.name)}`;
        (group[key] ||= []).push(c.name);
      }
      out.duplicate_categories = Object.values(group).filter(
        (g) => g.length > 1,
      );
      const byName = {};
      for (const c of cats)
        (byName[normName(c.name)] ||= []).push(c.parent_id || "top");
      out.same_name_under_different_parents = Object.entries(byName)
        .filter(([, p]) => p.length > 1)
        .map(([name]) => name)
        .slice(0, 10);
    }

    if (want("customers")) {
      const orders = await fetchAll(
        () =>
          sb
            .from("orders")
            .select("phone, customer_name")
            .order("created_at", { ascending: false })
            .order("id"),
        1000,
        3,
      );
      const byPhone = {};
      for (const o of orders) {
        const k = last10(o.phone);
        if (!k) continue;
        byPhone[k] ||= { names: new Set(), raw: new Set() };
        byPhone[k].names.add(normName(o.customer_name));
        byPhone[k].raw.add(String(o.phone));
      }
      out.same_phone_different_names = Object.entries(byPhone)
        .filter(([, v]) => v.names.size > 1)
        .slice(0, 10)
        .map(([phone, v]) => ({
          phone,
          names: [...v.names],
          formats: [...v.raw],
        }));
    }

    if (want("orders")) {
      const r = resolveRange({ period: "last_30_days" });
      const orders = await fetchAll(() =>
        sb
          .from("orders")
          .select("tracking_code, phone, total_amount, status, created_at")
          .gte("created_at", r.startISO)
          .lte("created_at", r.endISO)
          .neq("status", "cancelled")
          .order("created_at", { ascending: true })
          .order("id"),
      );
      const byPhone = {};
      const doubles = [];
      for (const o of orders) {
        const k = last10(o.phone);
        const prev = (byPhone[k] ||= []);
        const hit = prev.find(
          (p) =>
            Number(p.total_amount) === Number(o.total_amount) &&
            Date.parse(o.created_at) - Date.parse(p.created_at) <
              15 * 60 * 1000,
        );
        if (hit)
          doubles.push([
            hit.tracking_code,
            o.tracking_code,
            Number(o.total_amount),
          ]);
        prev.push(o);
      }
      out.possible_double_orders = doubles
        .slice(0, 10)
        .map(([a, b, total]) => ({
          codes: [a, b],
          total,
        }));
    }

    return {
      scope,
      ...out,
      note: "These are likely matches, not certain. The admin must confirm before merging or deleting.",
    };
  }

  async function restock_suggestions(args) {
    const days = clamp(Math.floor(Number(args.days)) || 30, 7, 180);
    const target = clamp(Math.floor(Number(args.target_days)) || 21, 7, 120);
    const limit = clamp(Math.floor(Number(args.limit)) || 15, 1, 30);
    const r = resolveRange({
      from: addDays(today(), -(days - 1)),
      to: today(),
    });

    const [items, products] = await Promise.all([
      fetchAll(() =>
        sb
          .from("order_items")
          .select("product_id, quantity, orders!inner(status, created_at)")
          .gte("orders.created_at", r.startISO)
          .lte("orders.created_at", r.endISO)
          .neq("orders.status", "cancelled")
          .order("id"),
      ),
      fetchAll(() =>
        sb
          .from("products")
          .select("id, name, stock, unit, cost")
          .eq("is_active", true)
          .order("id"),
      ),
    ]);

    const sold = {};
    for (const i of items) {
      if (i.product_id)
        sold[i.product_id] =
          (sold[i.product_id] || 0) + Number(i.quantity || 0);
    }

    const rows = [];
    for (const p of products) {
      const s = sold[p.id] || 0;
      if (!s) continue;
      const perDay = s / days;
      const stock = Number(p.stock) || 0;
      const need = Math.ceil(perDay * target) - stock;
      if (need <= 0) continue;
      const left = stock <= 0 ? 0 : stock / perDay;
      rows.push({
        name: p.name,
        unit: p.unit || null,
        stock,
        sold_in_period: s,
        per_day: round2(perDay),
        days_of_stock_left: Math.round(left * 10) / 10,
        suggested_order_qty: need,
        est_cost: Number(p.cost) > 0 ? round2(need * Number(p.cost)) : null,
        urgency:
          stock <= 0
            ? "out_of_stock"
            : left < 7
              ? "urgent"
              : left < 14
                ? "soon"
                : "plan_ahead",
      });
    }
    rows.sort(
      (a, b) =>
        a.days_of_stock_left - b.days_of_stock_left || b.per_day - a.per_day,
    );

    return {
      range: { from: r.from, to: r.to, days },
      target_cover_days: target,
      products_needing_restock: rows.length,
      est_total_cost: round2(rows.reduce((s, x) => s + (x.est_cost || 0), 0)),
      shown: Math.min(limit, rows.length),
      products: rows.slice(0, limit),
      caveats:
        "Sales speed is an average. Items that were out of stock part of the window are under-counted. Variant-level stock is not included here.",
    };
  }

  async function marketing_insights(args) {
    const cur = resolveRange(
      args.from || args.to ? args : { period: args.period || "last_30_days" },
    );
    const days =
      Math.round((Date.parse(cur.to) - Date.parse(cur.from)) / 864e5) + 1;
    const prev = resolveRange({
      from: addDays(cur.from, -days),
      to: addDays(cur.from, -1),
    });
    const lookFrom = addDays(cur.from, -Math.max(90, days));
    const look = resolveRange({ from: lookFrom, to: cur.to });
    const nowIso = new Date().toISOString();

    const [orders, items, products, liveSessions] = await Promise.all([
      fetchAll(() =>
        sb
          .from("orders")
          .select(
            "total_amount, status, phone, created_at, delivery_zone_name, coupon_code",
          )
          .gte("created_at", look.startISO)
          .lte("created_at", look.endISO)
          .order("created_at", { ascending: false })
          .order("id"),
      ),
      fetchAll(() =>
        sb
          .from("order_items")
          .select(
            "product_id, quantity, price, orders!inner(status, created_at)",
          )
          .gte("orders.created_at", cur.startISO)
          .lte("orders.created_at", cur.endISO)
          .neq("orders.status", "cancelled")
          .order("id"),
      ),
      fetchAll(() =>
        sb
          .from("products")
          .select("id, name, price, cost, stock, is_active, categories(name)")
          .order("id"),
      ),
      countOf(
        sb
          .from("discount_sessions")
          .select("id", { count: "exact", head: true })
          .eq("is_active", true)
          .lte("starts_at", nowIso)
          .gte("ends_at", nowIso),
      ),
    ]);

    const curAll = orders.filter((o) => inWindow(o.created_at, cur));
    const curOk = curAll.filter((o) => o.status !== "cancelled");
    const prevOk = orders.filter(
      (o) => inWindow(o.created_at, prev) && o.status !== "cancelled",
    );
    const sum = (list) =>
      list.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const revenue = sum(curOk);
    const prevRevenue = sum(prevOk);

    // customers
    const before = new Set(
      orders
        .filter(
          (o) =>
            Date.parse(o.created_at) < Date.parse(cur.startISO) &&
            o.status !== "cancelled",
        )
        .map((o) => last10(o.phone))
        .filter(Boolean),
    );
    const perPhone = {};
    for (const o of curOk) {
      const k = last10(o.phone);
      if (k) perPhone[k] = (perPhone[k] || 0) + 1;
    }
    const phones = Object.keys(perPhone);
    const lapsed = [...before].filter((p) => !perPhone[p]).length;

    // areas, weekdays
    const areas = {};
    const weekdays = [0, 0, 0, 0, 0, 0, 0];
    for (const o of curOk) {
      if (o.delivery_zone_name)
        areas[o.delivery_zone_name] = (areas[o.delivery_zone_name] || 0) + 1;
      weekdays[
        new Date(Date.parse(o.created_at) + DHAKA_OFFSET_MS).getUTCDay()
      ] += 1;
    }
    const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    // products
    const pm = Object.fromEntries(products.map((p) => [p.id, p]));
    const perProduct = {};
    const perCategory = {};
    for (const i of items) {
      const p = pm[i.product_id];
      const rev = Number(i.price || 0) * Number(i.quantity || 0);
      const row = (perProduct[i.product_id] ||= { qty: 0, revenue: 0 });
      row.qty += Number(i.quantity || 0);
      row.revenue += rev;
      const cat = p?.categories?.name || "Uncategorized";
      perCategory[cat] = (perCategory[cat] || 0) + rev;
    }
    const ranked = Object.entries(perProduct)
      .map(([id, v]) => {
        const p = pm[id];
        const cost = Number(p?.cost) || 0;
        const price = Number(p?.price) || 0;
        return {
          name: p?.name || "Deleted product",
          qty: v.qty,
          revenue: round2(v.revenue),
          margin_pct:
            cost > 0 && price > 0
              ? Math.round(((price - cost) / price) * 100)
              : null,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    const slow = products
      .filter((p) => p.is_active && Number(p.stock) > 0 && !perProduct[p.id])
      .map((p) => ({
        name: p.name,
        stock: Number(p.stock),
        cash_tied_up: round2(Number(p.stock) * (Number(p.cost) || 0)),
      }))
      .sort((a, b) => b.cash_tied_up - a.cash_tied_up || b.stock - a.stock)
      .slice(0, 8);

    return {
      range: { from: cur.from, to: cur.to },
      compared_with: { from: prev.from, to: prev.to },
      orders: curOk.length,
      orders_prev: prevOk.length,
      revenue: round2(revenue),
      revenue_prev: round2(prevRevenue),
      revenue_change_pct: prevRevenue
        ? Math.round(((revenue - prevRevenue) / prevRevenue) * 100)
        : null,
      average_order_value: curOk.length ? round2(revenue / curOk.length) : 0,
      cancel_rate_pct: curAll.length
        ? Math.round(((curAll.length - curOk.length) / curAll.length) * 100)
        : 0,
      customers: {
        buyers: phones.length,
        repeat_buyers_in_period: phones.filter((p) => perPhone[p] > 1).length,
        returning_from_before: phones.filter((p) => before.has(p)).length,
        lapsed_last_90d_not_back: lapsed,
      },
      top_products: ranked.slice(0, 5),
      thin_margin_bestsellers: ranked
        .slice(0, 10)
        .filter((p) => p.margin_pct !== null && p.margin_pct < 15),
      top_categories: Object.entries(perCategory)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, rev]) => ({ name, revenue: round2(rev) })),
      slow_movers_no_sales: slow,
      top_delivery_areas: Object.entries(areas)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, n]) => ({ name, orders: n })),
      orders_by_weekday: DAY.map((d, i) => ({ day: d, orders: weekdays[i] })),
      orders_using_coupon: curOk.filter((o) => o.coupon_code).length,
      live_discount_sessions: liveSessions,
    };
  }

  async function seo_keyword_ideas(args) {
    if (args.mode === "audit") {
      const rows = await fetchAll(() =>
        sb
          .from("products")
          .select("name, slug, short_description, description, seo_keywords")
          .eq("is_active", true)
          .order("id"),
      );
      const weak = rows
        .map((p) => ({ name: p.name, issues: seoIssues(p) }))
        .filter((p) => p.issues.length)
        .sort((a, b) => b.issues.length - a.issues.length);
      return {
        active_products: rows.length,
        products_with_issues: weak.length,
        worst: weak.slice(0, 15),
      };
    }

    const term = cleanTerm(args.query);
    if (!term) return { error: "Provide a product name." };
    const { data, error } = await sb
      .from("products")
      .select(
        "name, short_description, description, seo_keywords, seo_score, categories(name), brands(name)",
      )
      .ilike("name", `%${term}%`)
      .limit(3);
    if (error) throw new Error(error.message);
    if (!data?.length) return { error: `No product matches "${term}".` };

    return {
      products: data.map((p) => ({
        name: p.name,
        category: p.categories?.name || null,
        brand: p.brands?.name || null,
        short_description: p.short_description || null,
        description_excerpt: stripHtml(p.description).slice(0, 500),
        saved_keywords: p.seo_keywords || [],
        seo_score: p.seo_score,
        keywords_found_in_copy: extractKeywords(
          `${p.name} ${stripHtml(p.description)}`,
          8,
        ),
        issues: seoIssues(p),
      })),
    };
  }

  async function navigate_admin({ query }, artifacts) {
    const tokens = cleanTerm(query).toLowerCase().split(/\s+/).filter(Boolean);
    const scored = ADMIN_PAGES.map((p) => {
      const hay = `${p.label} ${p.about}`.toLowerCase();
      return { p, score: tokens.filter((t) => hay.includes(t)).length };
    })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.p);

    if (scored.length === 0) {
      return {
        pages: ADMIN_PAGES.map((p) => p.label),
        note: "No close match. Ask what they want to do.",
      };
    }
    const links = (artifacts.links ||= []);
    for (const p of scored) {
      if (!links.some((l) => l.href === p.href))
        links.push({ href: p.href, label: p.label });
    }
    return {
      pages: scored.map((p) => ({ label: p.label, does: p.about })),
      note: "Buttons to open these pages are shown to the admin. Settings opens on the last tab used; name the tab to click.",
    };
  }
  return {
    sales_summary,
    top_products,
    stock_report,
    order_lookup,
    expenses_summary,
    attention_summary,
    find_duplicates,
    restock_suggestions,
    marketing_insights,
    seo_keyword_ideas,
    navigate_admin,
  };
}

const normName = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const tokensOf = (s) => normName(s).split(" ").filter(Boolean);
const last10 = (p) =>
  String(p || "")
    .replace(/\D/g, "")
    .slice(-10);
const inWindow = (iso, r) => {
  const t = Date.parse(iso);
  return t >= Date.parse(r.startISO) && t <= Date.parse(r.endISO);
};

function jaccard(a, b) {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

// Candidate pairs come from an inverted token index, so this stays fast
// with thousands of products. Numbers are kept as tokens, so
// "Mustard oil 1 litre" and "Mustard oil 5 litre" are NOT flagged.
function similarPairs(rows, threshold = 0.8) {
  const sets = rows.map((r) => new Set(tokensOf(r.name)));
  const index = new Map();
  sets.forEach((set, i) =>
    set.forEach((t) => {
      if (!index.has(t)) index.set(t, []);
      index.get(t).push(i);
    }),
  );
  const seen = new Set();
  const pairs = [];
  for (const list of index.values()) {
    if (list.length > 40) continue; // skip very common words
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const i = list[x];
        const j = list[y];
        const key = i * rows.length + j;
        if (seen.has(key)) continue;
        seen.add(key);
        const score = jaccard(sets[i], sets[j]);
        if (score >= threshold) pairs.push({ a: rows[i], b: rows[j], score });
      }
    }
  }
  return pairs.sort((p, q) => q.score - p.score);
}

function seoIssues(p) {
  const issues = [];
  const name = String(p.name || "");
  if (name.length > 60) issues.push(`name is ${name.length} chars (limit 60)`);
  const sd = String(p.short_description || "");
  if (!sd) issues.push("no short description");
  else if (sd.length > 160) issues.push("short description over 160 chars");
  const words = stripHtml(p.description).split(/\s+/).filter(Boolean).length;
  if (words < 50) issues.push(`description only ${words} words`);
  if (!(p.seo_keywords || []).length) issues.push("no SEO keywords saved");
  return issues;
}

const ADMIN_PAGES = [
  {
    href: "/admin",
    label: "Dashboard",
    about: "overview sales today month profit low stock",
  },
  {
    href: "/admin/products",
    label: "Products",
    about: "edit product price stock variants images delete catalog",
  },
  {
    href: "/admin/products/new",
    label: "Create with AI",
    about: "add new product from photo ai listing generate",
  },
  {
    href: "/admin/products/bulk",
    label: "Bulk upload products",
    about: "csv import many products template",
  },
  {
    href: "/admin/categories",
    label: "Categories",
    about: "category parent child subcategory",
  },
  { href: "/admin/brands", label: "Brands", about: "brand logo" },
  { href: "/admin/faqs", label: "FAQs", about: "faq questions answers help" },
  {
    href: "/admin/discounts",
    label: "Discount Sessions",
    about: "flash sale campaign black friday discount offer",
  },
  {
    href: "/admin/hero",
    label: "Hero Slides",
    about: "slider banner homepage hero",
  },
  {
    href: "/admin/orders",
    label: "Orders",
    about: "order status invoice print courier parcel cancel delete",
  },
  {
    href: "/admin/custom-orders",
    label: "Custom Orders",
    about: "made to order custom request file",
  },
  {
    href: "/admin/enquiries",
    label: "Enquiries",
    about: "out of stock request restock enquiry",
  },
  {
    href: "/admin/logistics",
    label: "Logistics",
    about: "steadfast courier parcels returns payments balance manual parcel",
  },
  {
    href: "/admin/customers",
    label: "Customers",
    about: "customer list bulk sms message",
  },
  {
    href: "/admin/expenses",
    label: "Expenses",
    about: "expense cost rent salary add report",
  },
  {
    href: "/admin/reports",
    label: "Reports",
    about: "sales report print date range",
  },
  {
    href: "/admin/settings",
    label: "Settings",
    about:
      "theme logo colors seo pixel analytics contact coupons delivery zones pickup discount rules sms home sections",
  },
];
