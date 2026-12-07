"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  ShoppingCart,
  Package,
  Clock,
  TrendingUp,
  ArrowRight,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const money = (n) =>
  `৳${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function dayKey(d) {
  return new Date(d).toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
}

function timeAgo(iso) {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

function endsIn(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "ended";
  const h = Math.floor(diff / 3600000);
  if (h < 1) return `${Math.max(1, Math.floor(diff / 60000))}m left`;
  if (h < 24) return `${h}h left`;
  return `${Math.floor(h / 24)}d ${h % 24}h left`;
}

const ORDER_STATUS_TEXT = {
  pending: "text-amber-600",
  confirmed: "text-sky-600",
  out_for_delivery: "text-indigo-600",
  delivered: "text-emerald-600",
  cancelled: "text-red-600",
};

const CUSTOM_STATUS_TEXT = {
  new: "text-amber-600",
  contacted: "text-sky-600",
  quoted: "text-indigo-600",
  confirmed: "text-emerald-600",
  completed: "text-emerald-600",
  cancelled: "text-red-600",
};

/* ------------------------------------------------------------------ */
/* Data loaders                                                        */
/* ------------------------------------------------------------------ */

// Revenue, product cost, expenses and resulting profit since `fromISO`.
async function computePeriodStats(fromISO) {
  const { data: orders } = await supabase
    .from("orders")
    .select("id, total_amount, status")
    .gte("created_at", fromISO);

  const validOrders = (orders || []).filter((o) => o.status !== "cancelled");
  const orderIds = validOrders.map((o) => o.id);
  const revenue = validOrders.reduce(
    (s, o) => s + Number(o.total_amount || 0),
    0,
  );

  let costTotal = 0;
  if (orderIds.length > 0) {
    const { data: items } = await supabase
      .from("order_items")
      .select("product_id, quantity")
      .in("order_id", orderIds);

    const productIds = [
      ...new Set((items || []).map((i) => i.product_id).filter(Boolean)),
    ];

    let costMap = {};
    if (productIds.length > 0) {
      const { data: products } = await supabase
        .from("products")
        .select("id, cost")
        .in("id", productIds);
      costMap = Object.fromEntries(
        (products || []).map((p) => [p.id, Number(p.cost) || 0]),
      );
    }

    costTotal = (items || []).reduce(
      (s, i) => s + (costMap[i.product_id] || 0) * Number(i.quantity || 0),
      0,
    );
  }

  const { data: expenseRows } = await supabase
    .from("expenses")
    .select("amount")
    .gte("expense_date", fromISO);
  const expenses = (expenseRows || []).reduce(
    (s, e) => s + Number(e.amount || 0),
    0,
  );

  const grossProfit = revenue - costTotal;
  return {
    orders: validOrders.length,
    revenue,
    grossProfit,
    expenses,
    netProfit: grossProfit - expenses,
  };
}

// Revenue per day for the last 7 days (cancelled orders excluded).
async function loadWeek() {
  const start = startOfDay(new Date());
  start.setDate(start.getDate() - 6);
  const { data } = await supabase
    .from("orders")
    .select("total_amount, status, created_at")
    .gte("created_at", start.toISOString());

  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push({
      key: dayKey(d),
      label: d.toLocaleDateString(undefined, { weekday: "short" }),
      revenue: 0,
      orders: 0,
    });
  }
  const byKey = Object.fromEntries(days.map((d) => [d.key, d]));
  for (const o of data || []) {
    if (o.status === "cancelled") continue;
    const slot = byKey[dayKey(o.created_at)];
    if (!slot) continue;
    slot.revenue += Number(o.total_amount || 0);
    slot.orders += 1;
  }
  return days;
}

// All-time best sellers from the product_order_counts aggregate.
async function loadBestSellers(limit = 8) {
  const { data: counts } = await supabase
    .from("product_order_counts")
    .select("product_id, total_sold")
    .order("total_sold", { ascending: false })
    .limit(limit);
  if (!counts || counts.length === 0) return [];

  const ids = counts.map((c) => c.product_id);
  const { data: products } = await supabase
    .from("products")
    .select(
      "id, name, slug, price, stock, product_images(image_url, sort_order)",
    )
    .in("id", ids);
  const map = Object.fromEntries((products || []).map((p) => [p.id, p]));

  return counts
    .map((c) => {
      const p = map[c.product_id];
      if (!p) return null;
      const image = [...(p.product_images || [])].sort(
        (a, b) => (a.sort_order || 0) - (b.sort_order || 0),
      )[0]?.image_url;
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        price: Number(p.price),
        stock: Number(p.stock),
        sold: Number(c.total_sold) || 0,
        image,
      };
    })
    .filter(Boolean);
}

async function loadLowStock(limit = 10) {
  const { data, count } = await supabase
    .from("products")
    .select("id, name, stock, slug", { count: "exact" })
    .eq("is_active", true)
    .lte("stock", 5)
    .order("stock", { ascending: true })
    .limit(limit);
  return { rows: data || [], total: count || 0 };
}

async function loadActiveDiscountSessions() {
  const now = new Date().toISOString();
  const { data } = await supabase
    .from("discount_sessions")
    .select("id, name, slug, style, ends_at, discount_session_products(id)")
    .eq("is_active", true)
    .lte("starts_at", now)
    .gte("ends_at", now)
    .order("ends_at", { ascending: true });
  return data || [];
}

async function loadEnquiries(limit = 8) {
  const [{ data }, { count }] = await Promise.all([
    supabase
      .from("product_enquiries")
      .select(
        "id, product_name, product_slug, customer_name, phone, quantity, status, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase
      .from("product_enquiries")
      .select("id", { count: "exact", head: true })
      .eq("status", "new"),
  ]);
  return { rows: data || [], newCount: count || 0 };
}

// custom_orders is not readable with the anon key, so go through the
// admin API route (same one the Custom Orders page uses).
async function loadCustomOrders(limit = 8) {
  const res = await fetch("/api/admin/custom-orders");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Could not load custom orders.");
  const all = data.orders || [];
  return {
    rows: all.slice(0, limit),
    newCount: all.filter((o) => o.status === "new").length,
  };
}

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */

function Stat({ label, value, tone = "default", hint }) {
  const toneClass =
    tone === "positive"
      ? "text-emerald-600"
      : tone === "negative"
        ? "text-red-600"
        : "text-ink";
  return (
    <div>
      <p className="text-xs text-muted uppercase tracking-wide mb-1">
        {label}
        {hint && <span className="normal-case text-muted/70"> ({hint})</span>}
      </p>
      <p className={`text-xl font-semibold ${toneClass}`}>{value}</p>
    </div>
  );
}

function Empty({ children }) {
  return <p className="text-sm text-muted py-10 text-center">{children}</p>;
}

function Row({ href, left, sub, right, rightSub, lead }) {
  const body = (
    <div className="flex items-center gap-3 py-3">
      {lead}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink truncate">{left}</p>
        {sub && <p className="text-xs text-muted truncate mt-0.5">{sub}</p>}
      </div>
      <div className="text-right shrink-0">
        <p className="text-sm font-medium text-ink">{right}</p>
        {rightSub && <p className="text-xs mt-0.5">{rightSub}</p>}
      </div>
    </div>
  );
  return href ? (
    <Link
      href={href}
      className="block hover:bg-primary/5 -mx-2 px-2 rounded-lg"
    >
      {body}
    </Link>
  ) : (
    body
  );
}

function PanelHeader({ title, href, linkLabel = "View all" }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {href && (
        <Link
          href={href}
          className="flex items-center gap-1 text-xs text-accent hover:underline"
        >
          {linkLabel} <ArrowRight size={12} />
        </Link>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export default function AdminDashboard() {
  const [tab, setTab] = useState("performance");
  const [period, setPeriod] = useState("today"); // "today" | "month"

  const [totals, setTotals] = useState(null);
  const [todayStats, setTodayStats] = useState(null);
  const [monthStats, setMonthStats] = useState(null);
  const [week, setWeek] = useState(null);
  const [best, setBest] = useState(null);
  const [recentOrders, setRecentOrders] = useState(null);
  const [lowStock, setLowStock] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [custom, setCustom] = useState(null);
  const [customError, setCustomError] = useState("");
  const [enquiries, setEnquiries] = useState(null);

  useEffect(() => {
    async function loadTotals() {
      const [products, orders, pending, revenueRes] = await Promise.all([
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("orders").select("id", { count: "exact", head: true }),
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabase
          .from("orders")
          .select("total_amount")
          .neq("status", "cancelled"),
      ]);
      setTotals({
        products: products.count || 0,
        orders: orders.count || 0,
        pending: pending.count || 0,
        revenue: (revenueRes.data || []).reduce(
          (s, o) => s + Number(o.total_amount || 0),
          0,
        ),
      });
    }

    const todayStart = startOfDay(new Date()).toISOString();
    const monthStart = startOfMonth(new Date()).toISOString();

    // Each loader fails on its own so one broken query never blanks the page.
    loadTotals().catch(() =>
      setTotals({ products: 0, orders: 0, pending: 0, revenue: 0 }),
    );
    computePeriodStats(todayStart)
      .then(setTodayStats)
      .catch(() => {});
    computePeriodStats(monthStart)
      .then(setMonthStats)
      .catch(() => {});
    loadWeek()
      .then(setWeek)
      .catch(() => setWeek([]));
    loadBestSellers()
      .then(setBest)
      .catch(() => setBest([]));
    supabase
      .from("orders")
      .select(
        "id, tracking_code, customer_name, total_amount, status, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(8)
      .then(({ data }) => setRecentOrders(data || []));
    loadLowStock()
      .then(setLowStock)
      .catch(() => setLowStock({ rows: [], total: 0 }));
    loadActiveDiscountSessions()
      .then(setSessions)
      .catch(() => setSessions([]));
    loadEnquiries()
      .then(setEnquiries)
      .catch(() => setEnquiries({ rows: [], newCount: 0 }));
    loadCustomOrders()
      .then(setCustom)
      .catch((err) => {
        setCustomError(err.message);
        setCustom({ rows: [], newCount: 0 });
      });
  }, []);

  const active = period === "today" ? todayStats : monthStats;
  const isLoss = active && active.netProfit < 0;
  const weekMax = useMemo(
    () => Math.max(1, ...(week || []).map((d) => d.revenue)),
    [week],
  );
  const weekTotal = (week || []).reduce((s, d) => s + d.revenue, 0);

  const tabs = [
    { id: "performance", label: "Performance" },
    { id: "best", label: "Best Selling", count: best?.length },
    { id: "orders", label: "Recent Orders", count: totals?.pending, hot: true },
    { id: "stock", label: "Low Stock", count: lowStock?.total, hot: true },
    { id: "sessions", label: "Discount Sessions", count: sessions?.length },
    {
      id: "custom",
      label: "Custom Orders",
      count: custom?.newCount,
      hot: true,
    },
    {
      id: "enquiries",
      label: "Enquiries",
      count: enquiries?.newCount,
      hot: true,
    },
  ];

  // Things that need action right now, shown as one quiet line.
  const attention = [
    totals?.pending > 0 && {
      label: `${totals.pending} pending order${totals.pending === 1 ? "" : "s"}`,
      tab: "orders",
    },
    custom?.newCount > 0 && {
      label: `${custom.newCount} new custom order${custom.newCount === 1 ? "" : "s"}`,
      tab: "custom",
    },
    enquiries?.newCount > 0 && {
      label: `${enquiries.newCount} new enquir${enquiries.newCount === 1 ? "y" : "ies"}`,
      tab: "enquiries",
    },
    lowStock?.total > 0 && {
      label: `${lowStock.total} low-stock product${lowStock.total === 1 ? "" : "s"}`,
      tab: "stock",
    },
  ].filter(Boolean);

  if (!totals) {
    return <p className="text-sm text-muted">Loading dashboard...</p>;
  }

  const cards = [
    { label: "Total Orders", value: totals.orders, icon: ShoppingCart },
    { label: "Pending Orders", value: totals.pending, icon: Clock },
    { label: "Products", value: totals.products, icon: Package },
    { label: "Revenue", value: money(totals.revenue), icon: TrendingUp },
  ];

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-2xl font-display text-ink">Dashboard</h1>
        <p className="text-sm text-muted mt-1">
          An overview of your store&apos;s performance.
        </p>
      </div>

      {/* Overview */}
      <div className="card p-0 mb-3 grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-line">
        {cards.map((card) => (
          <div key={card.label} className="p-5 sm:p-6">
            <div className="flex items-center gap-2 mb-2.5">
              <card.icon size={15} className="tp-5 sm:p-6ext-muted" />
              <p className="text-xs text-muted">{card.label}</p>
            </div>
            <p className="text-2xl font-semibold text-ink">{card.value}</p>
          </div>
        ))}
      </div>

      {/* Needs attention */}
      {attention.length > 0 && (
        <p className="text-xs text-muted mb-5 px-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="uppercase tracking-wide">Needs attention:</span>
          {attention.map((a, i) => (
            <span key={a.tab} className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab(a.tab)}
                className="text-accent hover:underline"
              >
                {a.label}
              </button>
              {i < attention.length - 1 && <span>·</span>}
            </span>
          ))}
        </p>
      )}

      {/* Tabs */}
      <div className="card overflow-hidden">
        <div
          role="tablist"
          className="flex overflow-x-auto no-scrollbar border-b border-line px-2 sm:px-4"
        >
          {tabs.map((t) => {
            const selected = tab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(t.id)}
                className={`shrink-0 flex items-center gap-1.5 px-3 sm:px-4 py-3.5 text-sm border-b-2 -mb-px transition-colors whitespace-nowrap ${
                  selected
                    ? "border-accent text-ink font-medium"
                    : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {t.label}
                {t.count > 0 && (
                  <span
                    className={`text-xs ${
                      t.hot && !selected
                        ? "text-accent font-semibold"
                        : "text-muted"
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-2 sm:p-3">
          {/* ---------------- Performance ---------------- */}
          {tab === "performance" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12">
              <div>
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-sm font-semibold text-ink">
                    Performance
                  </h2>
                  <div className="inline-flex rounded-full border border-line p-0.5">
                    {[
                      ["today", "Today"],
                      ["month", "This Month"],
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setPeriod(id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                          period === id
                            ? "bg-primary text-white"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {!active ? (
                  <Empty>Loading...</Empty>
                ) : (
                  <div className="flex flex-wrap gap-x-8 gap-y-6">
                    <Stat label="Orders" value={active.orders} />
                    <Stat label="Revenue" value={money(active.revenue)} />
                    <Stat
                      label="Profit"
                      value={money(active.grossProfit)}
                      tone={active.grossProfit >= 0 ? "positive" : "negative"}
                      hint="before expenses"
                    />
                    <Stat label="Expenses" value={money(active.expenses)} />
                    <div className="w-full border-t border-line pt-5 flex items-baseline gap-3">
                      <span className="text-xs font-medium text-muted uppercase tracking-wide">
                        Net {isLoss ? "loss" : "profit"}
                      </span>
                      <span
                        className={`text-2xl font-semibold ${
                          isLoss ? "text-red-600" : "text-emerald-600"
                        }`}
                      >
                        {isLoss ? "−" : ""}
                        {money(Math.abs(active.netProfit))}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-baseline justify-between mb-6">
                  <h2 className="text-sm font-semibold text-ink">
                    Last 7 days
                  </h2>
                  {week && (
                    <p className="text-xs text-muted">
                      {money(weekTotal)} revenue
                    </p>
                  )}
                </div>
                {!week ? (
                  <Empty>Loading...</Empty>
                ) : (
                  <div className="flex items-end gap-2 sm:gap-3 h-40">
                    {week.map((d) => {
                      const h = Math.round((d.revenue / weekMax) * 100);
                      return (
                        <div
                          key={d.key}
                          className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5"
                          title={`${d.label}: ${money(d.revenue)} · ${d.orders} order${d.orders === 1 ? "" : "s"}`}
                        >
                          <span className="text-[10px] text-muted tabular-nums">
                            {d.revenue > 0 ? money(d.revenue) : ""}
                          </span>
                          <div
                            className="w-full rounded-t bg-accent/80"
                            style={{
                              height: `${Math.max(d.revenue > 0 ? 4 : 1, h)}%`,
                              opacity: d.revenue > 0 ? 1 : 0.25,
                            }}
                          />
                          <span className="text-[11px] text-muted">
                            {d.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---------------- Best selling ---------------- */}
          {tab === "best" && (
            <div>
              <PanelHeader
                title="Best selling products (all time)"
                href="/admin/products"
                linkLabel="Products"
              />
              {!best ? (
                <Empty>Loading...</Empty>
              ) : best.length === 0 ? (
                <Empty>No sales yet.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {best.map((p, i) => (
                    <li key={p.id}>
                      <Row
                        href={`/product/${p.slug}`}
                        lead={
                          <>
                            <span className="w-5 text-xs text-muted tabular-nums">
                              {i + 1}
                            </span>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={
                                p.image || "https://placehold.co/80x80?text=-"
                              }
                              alt=""
                              className="w-10 h-10 rounded-lg object-cover bg-primary/5 shrink-0"
                            />
                          </>
                        }
                        left={p.name}
                        sub={`${money(p.price)} · ${p.stock > 0 ? `${p.stock} in stock` : "out of stock"}`}
                        right={`${p.sold} sold`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ---------------- Recent orders ---------------- */}
          {tab === "orders" && (
            <div>
              <PanelHeader title="Recent orders" href="/admin/orders" />
              {!recentOrders ? (
                <Empty>Loading...</Empty>
              ) : recentOrders.length === 0 ? (
                <Empty>No orders yet.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {recentOrders.map((o) => (
                    <li key={o.id}>
                      <Row
                        href="/admin/orders"
                        left={o.customer_name}
                        sub={`${o.tracking_code} · ${timeAgo(o.created_at)}`}
                        right={money(o.total_amount)}
                        rightSub={
                          <span
                            className={`uppercase tracking-wide text-[10px] ${ORDER_STATUS_TEXT[o.status] || "text-muted"}`}
                          >
                            {o.status.replace(/_/g, " ")}
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ---------------- Low stock ---------------- */}
          {tab === "stock" && (
            <div>
              <PanelHeader
                title="Low stock (5 or fewer)"
                href="/admin/products"
                linkLabel="Manage"
              />
              {!lowStock ? (
                <Empty>Loading...</Empty>
              ) : lowStock.rows.length === 0 ? (
                <Empty>All products are well stocked.</Empty>
              ) : (
                <>
                  <ul className="divide-y divide-line">
                    {lowStock.rows.map((p) => (
                      <li key={p.id}>
                        <Row
                          href={`/product/${p.slug}`}
                          left={p.name}
                          right={
                            <span
                              className={
                                p.stock <= 0 ? "text-red-600" : "text-amber-600"
                              }
                            >
                              {p.stock <= 0
                                ? "Out of stock"
                                : `${p.stock} left`}
                            </span>
                          }
                        />
                      </li>
                    ))}
                  </ul>
                  {lowStock.total > lowStock.rows.length && (
                    <p className="text-xs text-muted mt-3">
                      Showing {lowStock.rows.length} of {lowStock.total}.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {/* ---------------- Discount sessions ---------------- */}
          {tab === "sessions" && (
            <div>
              <PanelHeader
                title="Active discount sessions"
                href="/admin/discounts"
                linkLabel="Manage"
              />
              {!sessions ? (
                <Empty>Loading...</Empty>
              ) : sessions.length === 0 ? (
                <Empty>No sessions running right now.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {sessions.map((s) => (
                    <li key={s.id}>
                      <Row
                        href={`/sale/${s.slug}`}
                        left={s.name}
                        sub={`${s.discount_session_products?.length || 0} products · ${s.style}`}
                        right={endsIn(s.ends_at)}
                        rightSub={
                          <span className="text-muted">
                            ends {new Date(s.ends_at).toLocaleDateString()}
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ---------------- Custom orders ---------------- */}
          {tab === "custom" && (
            <div>
              <PanelHeader title="Custom orders" href="/admin/custom-orders" />
              {!custom ? (
                <Empty>Loading...</Empty>
              ) : customError ? (
                <Empty>{customError}</Empty>
              ) : custom.rows.length === 0 ? (
                <Empty>No custom order requests yet.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {custom.rows.map((o) => (
                    <li key={o.id}>
                      <Row
                        href="/admin/custom-orders"
                        left={o.customer_name}
                        sub={`${o.code} · ${o.phone} · ${timeAgo(o.created_at)}`}
                        right={
                          <span
                            className={`uppercase tracking-wide text-[11px] ${CUSTOM_STATUS_TEXT[o.status] || "text-muted"}`}
                          >
                            {o.status}
                          </span>
                        }
                        rightSub={
                          <span className="text-muted line-clamp-1 max-w-[160px] inline-block">
                            {o.message}
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ---------------- Enquiries ---------------- */}
          {tab === "enquiries" && (
            <div>
              <PanelHeader title="Product enquiries" href="/admin/enquiries" />
              {!enquiries ? (
                <Empty>Loading...</Empty>
              ) : enquiries.rows.length === 0 ? (
                <Empty>No enquiries yet.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {enquiries.rows.map((e) => (
                    <li key={e.id}>
                      <Row
                        href="/admin/enquiries"
                        left={e.product_name}
                        sub={`${e.customer_name} · ${e.phone} · ${timeAgo(e.created_at)}`}
                        right={`× ${e.quantity}`}
                        rightSub={
                          <span
                            className={`uppercase tracking-wide text-[10px] ${
                              e.status === "new"
                                ? "text-amber-600"
                                : e.status === "contacted"
                                  ? "text-sky-600"
                                  : "text-emerald-600"
                            }`}
                          >
                            {e.status}
                          </span>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
