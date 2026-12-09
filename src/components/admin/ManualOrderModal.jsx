"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Search,
  Plus,
  Trash2,
  Loader2,
  Save,
  UserPlus,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import Modal from "./Modal";
import LocationSelect from "@/components/LocationSelect";
import { useToast } from "@/components/Toast";
import { formatLocation, getLocationByKey } from "@/lib/bangladeshLocations";
import { chargeForLocation } from "@/lib/deliveryCharge";

const STATUSES = [
  { key: "confirmed", label: "Confirmed" },
  { key: "pending", label: "Pending" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
];

const EMPTY_CUSTOMER = { name: "", phone: "", email: "", address: "" };
const money = (n) => `৳${Number(n || 0).toFixed(2)}`;
const uid = () => Math.random().toString(36).slice(2, 9);

// Groups a product's active variants by option name: { Size: [...], Color: [...] }
function groupVariants(product) {
  const groups = {};
  for (const v of product?.product_variants || []) {
    if (v.is_active === false) continue;
    (groups[v.name] ||= []).push(v);
  }
  return groups;
}

export default function ManualOrderModal({ open, onClose, onCreated }) {
  const { success, error: toastError, warning } = useToast();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [extras, setExtras] = useState([]);
  const [pickupPoints, setPickupPoints] = useState([]);

  const [customer, setCustomer] = useState(EMPTY_CUSTOMER);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerOpen, setCustomerOpen] = useState(false);

  const [fulfillment, setFulfillment] = useState("delivery");
  const [areaKey, setAreaKey] = useState("");
  const [pickupId, setPickupId] = useState("");

  const [items, setItems] = useState([]);
  const [productQuery, setProductQuery] = useState("");

  const [discount, setDiscount] = useState("");
  const [discountLabel, setDiscountLabel] = useState("");
  const [deliveryOverride, setDeliveryOverride] = useState("");
  const [status, setStatus] = useState("confirmed");
  const [notes, setNotes] = useState("");
  const [reduceStock, setReduceStock] = useState(true);

  // Reset and load reference data each time the modal opens.
  useEffect(() => {
    if (!open) return;
    setError("");
    setCustomer(EMPTY_CUSTOMER);
    setCustomerQuery("");
    setFulfillment("delivery");
    setAreaKey("");
    setPickupId("");
    setItems([]);
    setProductQuery("");
    setDiscount("");
    setDiscountLabel("");
    setDeliveryOverride("");
    setStatus("confirmed");
    setNotes("");
    setReduceStock(true);

    let active = true;
    setLoading(true);
    Promise.all([
      supabase
        .from("products")
        .select(
          "id, name, price, stock, product_variants(id, name, value, price_adjustment, stock, is_active, sort_order)",
        )
        .eq("is_active", true)
        .order("name"),
      fetch("/api/admin/logistics/customers")
        .then((r) => r.json())
        .catch(() => ({})),
      supabase.from("site_settings").select("*").eq("id", 1).maybeSingle(),
      supabase.from("delivery_locations").select("*").eq("is_active", true),
      supabase
        .from("pickup_points")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ]).then(([prod, cust, site, extra, pickup]) => {
      if (!active) return;
      setProducts(prod.data || []);
      setCustomers(cust.customers || []);
      setSettings(site.data || null);
      setExtras(extra.data || []);
      setPickupPoints(pickup.data || []);
      setPickupId(pickup.data?.[0]?.id || "");
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [open]);

  const location = useMemo(
    () => getLocationByKey(areaKey, extras),
    [areaKey, extras],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers.slice(0, 20);
    return customers
      .filter(
        (c) =>
          (c.name || "").toLowerCase().includes(q) ||
          (c.phone || "").includes(q),
      )
      .slice(0, 20);
  }, [customers, customerQuery]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => (p.name || "").toLowerCase().includes(q))
      .slice(0, 15);
  }, [products, productQuery]);

  const productById = useMemo(
    () => Object.fromEntries(products.map((p) => [p.id, p])),
    [products],
  );

  const subtotal = items.reduce(
    (s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0),
    0,
  );
  const discountNum = Math.min(Math.max(0, Number(discount) || 0), subtotal);
  const computedDelivery =
    fulfillment === "delivery" && location
      ? chargeForLocation(location, settings, extras)
      : 0;
  const deliveryNum =
    fulfillment === "pickup"
      ? 0
      : deliveryOverride !== ""
        ? Math.max(0, Number(deliveryOverride) || 0)
        : computedDelivery;
  const total = subtotal - discountNum + deliveryNum;

  function pickCustomer(c) {
    setCustomer({
      name: c.name || "",
      phone: c.phone || "",
      email: c.email || "",
      address: c.address || "",
    });
    setCustomerQuery(c.name || c.phone || "");
    setCustomerOpen(false);
  }

  function addProduct(p) {
    setProductQuery("");
    setItems((prev) => [
      ...prev,
      {
        key: uid(),
        product_id: p.id,
        product_name: p.name,
        choices: {},
        price: String(Number(p.price) || 0),
        quantity: 1,
      },
    ]);
  }

  function addCustomLine() {
    setItems((prev) => [
      ...prev,
      {
        key: uid(),
        product_id: null,
        product_name: "",
        choices: {},
        price: "",
        quantity: 1,
      },
    ]);
  }

  function updateItem(key, patch) {
    setItems((prev) =>
      prev.map((i) => (i.key === key ? { ...i, ...patch } : i)),
    );
  }

  // Changing an option resets the unit price to base price + option adjustments.
  function chooseOption(item, groupName, variantId) {
    const product = productById[item.product_id];
    const choices = { ...item.choices, [groupName]: variantId };
    const adjustment = Object.values(choices).reduce((sum, id) => {
      const v = (product?.product_variants || []).find((x) => x.id === id);
      return sum + (Number(v?.price_adjustment) || 0);
    }, 0);
    updateItem(item.key, {
      choices,
      price: String((Number(product?.price) || 0) + adjustment),
    });
  }

  async function submit(e) {
    e.preventDefault();
    setError("");

    if (items.length === 0) return setError("Add at least one product.");
    if (items.some((i) => !i.product_id && !i.product_name.trim())) {
      return setError("Every custom line needs a name.");
    }
    if (fulfillment === "delivery" && !areaKey)
      return setError("Select the delivery area.");
    if (fulfillment === "pickup" && !pickupId)
      return setError("Select a pickup point.");

    setSaving(true);
    try {
      const res = await fetch("/api/admin/orders/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer,
          fulfillment,
          locationKey: fulfillment === "delivery" ? areaKey : null,
          pickupPointId: fulfillment === "pickup" ? pickupId : null,
          items: items.map((i) => ({
            product_id: i.product_id || undefined,
            product_name: i.product_name,
            quantity: Number(i.quantity) || 1,
            price: i.price === "" ? undefined : Number(i.price),
            variant_ids: Object.values(i.choices).filter(Boolean),
          })),
          discount: discountNum,
          discountLabel,
          deliveryCharge:
            deliveryOverride === "" ? undefined : Number(deliveryOverride),
          status,
          notes,
          reduceStock,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create the order.");

      success(`Order ${data.order.tracking_code} created.`);
      (data.warnings || []).forEach((w) => warning(w));
      onCreated?.(data.order);
      onClose?.();
    } catch (err) {
      setError(err.message);
      toastError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose?.()}
      title="Manual order"
      subtitle="Create an order for a walk-in, phone or offline sale."
      size="lg"
    >
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted py-8 justify-center">
          <Loader2 size={15} className="animate-spin" /> Loading products and
          areas…
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          {error && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {/* ---------- Customer ---------- */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Customer</h3>
              <button
                type="button"
                onClick={() => {
                  setCustomer(EMPTY_CUSTOMER);
                  setCustomerQuery("");
                }}
                className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"
              >
                <UserPlus size={13} /> New customer
              </button>
            </div>

            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                className="input pl-9"
                placeholder="Find a saved customer by name or phone"
                value={customerQuery}
                onFocus={() => setCustomerOpen(true)}
                onChange={(e) => {
                  setCustomerQuery(e.target.value);
                  setCustomerOpen(true);
                }}
              />
              {customerOpen && filteredCustomers.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto bg-surface border border-line rounded-xl shadow-lg divide-y divide-line">
                  {filteredCustomers.map((c) => (
                    <li key={c.phone}>
                      <button
                        type="button"
                        onClick={() => pickCustomer(c)}
                        className="w-full text-left px-3 py-2 hover:bg-primary/5"
                      >
                        <p className="text-sm text-ink">
                          {c.name || "Unnamed"}
                        </p>
                        <p className="text-xs text-muted">{c.phone}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-muted">
              <Users size={11} /> Or type the details below. New customers are
              saved for next time.
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Name</label>
                <input
                  className="input"
                  value={customer.name}
                  onChange={(e) =>
                    setCustomer({ ...customer, name: e.target.value })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">Phone</label>
                <input
                  className="input"
                  value={customer.phone}
                  onChange={(e) =>
                    setCustomer({ ...customer, phone: e.target.value })
                  }
                  required
                />
              </div>
              <div>
                <label className="label">Email (optional)</label>
                <input
                  type="email"
                  className="input"
                  value={customer.email}
                  onChange={(e) =>
                    setCustomer({ ...customer, email: e.target.value })
                  }
                />
              </div>
            </div>
          </section>

          {/* ---------- Fulfilment ---------- */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-ink">Fulfilment</h3>
            <div className="inline-flex rounded-full border border-line p-0.5">
              {[
                ["delivery", "Delivery"],
                ["pickup", "Store pickup"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFulfillment(id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium ${
                    fulfillment === id
                      ? "bg-primary text-white"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {fulfillment === "delivery" ? (
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Delivery area</label>
                  <LocationSelect
                    value={areaKey}
                    onChange={(loc) => setAreaKey(loc?.key || "")}
                    extras={extras}
                    hideCharge
                  />
                </div>
                <div className="sm:row-span-1">
                  <label className="label">Address</label>
                  <textarea
                    className="input min-h-[42px]"
                    rows={2}
                    placeholder="House, road, landmark"
                    value={customer.address}
                    onChange={(e) =>
                      setCustomer({ ...customer, address: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="label">Pickup point</label>
                <select
                  className="input"
                  value={pickupId}
                  onChange={(e) => setPickupId(e.target.value)}
                >
                  {pickupPoints.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </section>

          {/* ---------- Products ---------- */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Products</h3>
              <button
                type="button"
                onClick={addCustomLine}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border border-line text-ink hover:border-primary"
              >
                <Plus size={13} /> Custom line
              </button>
            </div>

            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                className="input pl-9"
                placeholder="Search a product to add"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
              />
              {filteredProducts.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto bg-surface border border-line rounded-xl shadow-lg divide-y divide-line">
                  {filteredProducts.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => addProduct(p)}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-primary/5"
                      >
                        <span className="text-sm text-ink">{p.name}</span>
                        <span className="text-xs text-muted">
                          {money(p.price)} · {p.stock} in stock
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {items.length === 0 ? (
              <p className="text-xs text-muted">No products added yet.</p>
            ) : (
              <div className="space-y-2">
                {items.map((item) => {
                  const product = productById[item.product_id];
                  const groups = product ? groupVariants(product) : {};
                  return (
                    <div
                      key={item.key}
                      className="border border-line rounded-xl p-3 space-y-2"
                    >
                      <div className="grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-12 sm:col-span-5">
                          <label className="label text-[11px]">Product</label>
                          <input
                            className="input input-sm"
                            value={item.product_name}
                            disabled={!!item.product_id}
                            onChange={(e) =>
                              updateItem(item.key, {
                                product_name: e.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <label className="label text-[11px]">Qty</label>
                          <input
                            className="input input-sm"
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) =>
                              updateItem(item.key, { quantity: e.target.value })
                            }
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-3">
                          <label className="label text-[11px]">
                            Unit price (৳)
                          </label>
                          <input
                            className="input input-sm"
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.price}
                            onChange={(e) =>
                              updateItem(item.key, { price: e.target.value })
                            }
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setItems((p) =>
                                p.filter((x) => x.key !== item.key),
                              )
                            }
                            className="p-1.5 text-muted hover:text-red-600"
                            aria-label="Remove line"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {Object.keys(groups).length > 0 && (
                        <div className="grid sm:grid-cols-2 gap-2">
                          {Object.entries(groups).map(
                            ([groupName, options]) => (
                              <div key={groupName}>
                                <label className="label text-[11px]">
                                  {groupName}
                                </label>
                                <select
                                  className="input input-sm"
                                  value={item.choices[groupName] || ""}
                                  onChange={(e) =>
                                    chooseOption(
                                      item,
                                      groupName,
                                      e.target.value,
                                    )
                                  }
                                >
                                  <option value="">Choose…</option>
                                  {options.map((o) => (
                                    <option
                                      key={o.id}
                                      value={o.id}
                                      disabled={Number(o.stock) <= 0}
                                    >
                                      {o.value}
                                      {Number(o.price_adjustment)
                                        ? ` (${Number(o.price_adjustment) > 0 ? "+" : ""}${o.price_adjustment})`
                                        : ""}
                                      {Number(o.stock) <= 0
                                        ? " — out of stock"
                                        : ""}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* ---------- Pricing and options ---------- */}
          <section className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Discount (৳)</label>
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0"
              />
            </div>
            <div>
              <label className="label">Discount label</label>
              <input
                className="input"
                value={discountLabel}
                onChange={(e) => setDiscountLabel(e.target.value)}
                placeholder="e.g. Walk-in discount"
              />
            </div>
            <div>
              <label className="label">Delivery charge (৳)</label>
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                value={deliveryOverride}
                onChange={(e) => setDeliveryOverride(e.target.value)}
                placeholder={
                  fulfillment === "pickup"
                    ? "Free for pickup"
                    : `Auto: ${money(computedDelivery)}`
                }
                disabled={fulfillment === "pickup"}
              />
            </div>
            <div>
              <label className="label">Order status</label>
              <select
                className="input"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {STATUSES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label">Note (optional)</label>
              <input
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <label className="sm:col-span-2 flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={reduceStock}
                onChange={(e) => setReduceStock(e.target.checked)}
              />
              Reduce product stock for this order
            </label>
          </section>

          {/* ---------- Summary ---------- */}
          <section className="border border-line rounded-xl p-4 bg-surface">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span>{money(subtotal)}</span>
              </div>
              {discountNum > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>{discountLabel || "Discount"}</span>
                  <span>−{money(discountNum)}</span>
                </div>
              )}
              <div className="flex justify-between text-muted">
                <span>{fulfillment === "pickup" ? "Pickup" : "Delivery"}</span>
                <span>{deliveryNum > 0 ? money(deliveryNum) : "FREE"}</span>
              </div>
              <div className="flex justify-between font-semibold text-ink border-t border-line pt-2">
                <span>Total (COD)</span>
                <span>{money(total)}</span>
              </div>
              {location && fulfillment === "delivery" && (
                <p className="text-[11px] text-muted pt-1">
                  {formatLocation(location)}
                </p>
              )}
            </div>
          </section>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn btn-ghost btn-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn btn-primary btn-sm"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              Create order
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
