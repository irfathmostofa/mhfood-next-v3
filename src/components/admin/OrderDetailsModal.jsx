"use client";

import { useEffect, useState } from "react";
import {
  Loader2,
  Phone,
  MessageCircle,
  Printer,
  Truck,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  MapPin,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { printPOSInvoice } from "@/lib/posInvoice";
import { useToast } from "@/components/Toast";
import Modal from "./Modal";
import {
  courierStatusLabel,
  courierTrackingUrl,
  COURIER_STATUS_PILL,
} from "@/lib/steadfast";

export const ORDER_STATUSES = [
  { key: "pending", label: "Pending", pickupLabel: "Pending" },
  { key: "confirmed", label: "Confirmed", pickupLabel: "Confirmed" },
  {
    key: "out_for_delivery",
    label: "Out for Delivery",
    pickupLabel: "Ready for Pickup",
  },
  { key: "delivered", label: "Delivered", pickupLabel: "Collected" },
  { key: "cancelled", label: "Cancelled", pickupLabel: "Cancelled" },
];

const STATUS_PILL = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  confirmed: "bg-sky-50 text-sky-700 border-sky-200",
  out_for_delivery: "bg-indigo-50 text-indigo-700 border-indigo-200",
  delivered: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cancelled: "bg-red-50 text-red-600 border-red-200",
};

const money = (n) => `৳${Number(n || 0).toFixed(2)}`;

// wa.me needs the international form, e.g. 8801XXXXXXXXX
function whatsappNumber(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `880${digits.slice(1)}`;
  return digits;
}

/**
 * Reusable order details modal.
 *
 * Props
 *  - open, onClose
 *  - order:   the order row (pass the latest object so status changes show)
 *  - items:   optional. If omitted, line items are loaded automatically.
 *  - actions: optional handlers. A button only appears when its handler is passed.
 *      onUpdateStatus(order, status)  -> Promise
 *      onCreateParcel(order)
 *      onDelete(order)
 *  - showActions: default true. Set false for a read-only view.
 */
export default function OrderDetailsModal({
  open,
  onClose,
  order,
  items: itemsProp,
  actions = {},
  showActions = true,
}) {
  const { success, error: toastError, warning } = useToast();
  const [items, setItems] = useState(itemsProp || null);
  const [loadingItems, setLoadingItems] = useState(false);
  const [busy, setBusy] = useState(""); // "status" | "print" | "delete"
  const [copied, setCopied] = useState(false);

  // Load line items when the modal opens for an order.
  useEffect(() => {
    if (!open || !order?.id) return;
    if (itemsProp) {
      setItems(itemsProp);
      return;
    }
    let active = true;
    setLoadingItems(true);
    setItems(null);
    supabase
      .from("order_items")
      .select("*")
      .eq("order_id", order.id)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) toastError("Could not load order items.");
        setItems(data || []);
        setLoadingItems(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order?.id, itemsProp]);

  if (!order) return null;

  const isPickup = order.fulfillment_method === "pickup";
  const isManual = order.order_type === "manual";
  const isCancelled = order.status === "cancelled";
  const canCreateParcel =
    !!actions.onCreateParcel &&
    !isPickup &&
    !isCancelled &&
    !order.consignment_id;

  const subtotal =
    Number(order.total_amount || 0) -
    Number(order.delivery_charge || 0) +
    Number(order.discount_amount || 0);

  async function changeStatus(status) {
    if (!actions.onUpdateStatus || status === order.status || busy) return;
    setBusy("status");
    try {
      await actions.onUpdateStatus(order, status);
    } finally {
      setBusy("");
    }
  }

  async function handlePrint() {
    if (busy || !items) return;
    setBusy("print");
    try {
      const [{ data: site }, { data: theme }] = await Promise.all([
        supabase.from("site_settings").select("*").eq("id", 1).maybeSingle(),
        supabase
          .from("theme_settings")
          .select("store_name, logo_text")
          .eq("id", 1)
          .maybeSingle(),
      ]);
      const printed = printPOSInvoice({
        order,
        items,
        site: site || {},
        theme: theme || {},
      });
      if (printed === false) {
        toastError("Please allow pop-ups to print the invoice.");
      }
    } catch {
      toastError("Could not print the invoice.");
    } finally {
      setBusy("");
    }
  }

  async function handleDelete() {
    if (!actions.onDelete || busy) return;
    if (!confirm(`Delete order ${order.tracking_code}? This cannot be undone.`))
      return;
    setBusy("delete");
    try {
      await actions.onDelete(order);
    } finally {
      setBusy("");
    }
  }

  async function copyTrackingLink() {
    const url = `${window.location.origin}/track/${order.tracking_code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      success("Tracking link copied.");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      warning(url);
    }
  }

  const waDigits = whatsappNumber(order.phone);
  const courierUrl = courierTrackingUrl(order.courier_tracking_code);

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose?.()}
      title={order.customer_name || "Order"}
      subtitle={`${order.tracking_code} · ${new Date(order.created_at).toLocaleString()}`}
      size="lg"
    >
      <div className="space-y-5">
        {/* Badges */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] uppercase tracking-wide border ${
              STATUS_PILL[order.status] ||
              "bg-primary/10 text-primary border-primary/20"
            }`}
          >
            {order.status.replace(/_/g, " ")}
          </span>
          <span className="px-2.5 py-1 rounded-full text-[11px] uppercase tracking-wide border border-line text-muted">
            {isPickup ? "Pickup" : "Delivery"}
          </span>
          {isManual && (
            <span className="px-2.5 py-1 rounded-full text-[11px] uppercase tracking-wide border border-accent/30 bg-accent/10 text-accent">
              Manual
            </span>
          )}
          {order.consignment_id && (
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] uppercase tracking-wide border ${
                COURIER_STATUS_PILL[order.courier_status] ||
                "bg-primary/10 text-primary border-primary/20"
              }`}
            >
              {courierStatusLabel(order.courier_status)}
            </span>
          )}
        </div>

        {/* Customer + address */}
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-wide text-muted font-semibold">
              Customer
            </p>
            <p className="text-sm text-ink">{order.customer_name}</p>
            <p className="text-sm text-muted">{order.phone}</p>
            {order.email && (
              <p className="text-sm text-muted break-all">{order.email}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <a href={`tel:${order.phone}`} className="btn btn-outline btn-sm">
                <Phone size={13} /> Call
              </a>
              {waDigits && (
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-outline btn-sm"
                >
                  <MessageCircle size={13} /> WhatsApp
                </a>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-wide text-muted font-semibold flex items-center gap-1.5">
              <MapPin size={12} />
              {isPickup ? "Pickup point" : "Delivery address"}
            </p>
            {isPickup ? (
              <>
                <p className="text-sm text-ink">
                  {order.pickup_point_name || "Store pickup"}
                </p>
                {order.pickup_point_address && (
                  <p className="text-sm text-muted">
                    {order.pickup_point_address}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-ink whitespace-pre-wrap">
                {order.address || "—"}
              </p>
            )}
          </div>
        </div>

        {/* Items */}
        <div>
          <p className="text-[11px] uppercase tracking-wide text-muted font-semibold mb-2">
            Items
          </p>
          {loadingItems || !items ? (
            <p className="text-sm text-muted flex items-center gap-2 py-3">
              <Loader2 size={14} className="animate-spin" /> Loading items…
            </p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted py-3">No items on this order.</p>
          ) : (
            <div className="border border-line rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-primary/5 text-left text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Product</th>
                    <th className="px-3 py-2 font-medium text-right">Qty</th>
                    <th className="px-3 py-2 font-medium text-right">Price</th>
                    <th className="px-3 py-2 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((item) => (
                    <tr key={item.id} className="align-top">
                      <td className="px-3 py-2">
                        <p className="text-ink">{item.product_name}</p>
                        {item.variant_text && (
                          <p className="text-xs text-muted">
                            {item.variant_text}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{item.quantity}</td>
                      <td className="px-3 py-2 text-right">
                        {money(item.price)}
                      </td>
                      <td className="px-3 py-2 text-right font-medium">
                        {money(item.price * item.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Totals */}
        <div className="flex justify-end">
          <div className="w-full sm:w-72 space-y-1.5 text-sm">
            <div className="flex justify-between text-muted">
              <span>Subtotal</span>
              <span>{money(subtotal)}</span>
            </div>
            {Number(order.discount_amount) > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>{order.discount_label || "Discount"}</span>
                <span>−{money(order.discount_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted">
              <span>{isPickup ? "Pickup" : "Delivery"}</span>
              <span>
                {isPickup || Number(order.delivery_charge) === 0
                  ? "FREE"
                  : money(order.delivery_charge)}
              </span>
            </div>
            {Number(order.total_weight) > 0 && (
              <div className="flex justify-between text-muted">
                <span>Weight</span>
                <span>{Number(order.total_weight)} kg</span>
              </div>
            )}
            <div className="flex justify-between font-semibold text-ink border-t border-line pt-2">
              <span>Total (COD)</span>
              <span>{money(order.total_amount)}</span>
            </div>
            {Number(order.cod_charge) > 0 && (
              <div className="flex justify-between text-xs text-red-600">
                <span>COD fee (admin cost)</span>
                <span>−{money(order.cod_charge)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Courier */}
        {order.consignment_id && (
          <div className="border border-line rounded-xl p-4 text-sm space-y-1">
            <p className="text-[11px] uppercase tracking-wide text-muted font-semibold mb-1">
              Steadfast parcel
            </p>
            <p className="text-ink">Consignment #{order.consignment_id}</p>
            <p className="text-muted">
              Status: {courierStatusLabel(order.courier_status)}
            </p>
            {order.courier_tracking_code && (
              <p>
                {courierUrl ? (
                  <a
                    href={courierUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    {order.courier_tracking_code} <ExternalLink size={12} />
                  </a>
                ) : (
                  order.courier_tracking_code
                )}
              </p>
            )}
          </div>
        )}

        {order.notes && (
          <div className="text-sm">
            <p className="text-[11px] uppercase tracking-wide text-muted font-semibold mb-1">
              Note
            </p>
            <p className="text-muted whitespace-pre-wrap">{order.notes}</p>
          </div>
        )}

        {/* Actions */}
        {showActions && (
          <div className="border-t border-line pt-4 space-y-4">
            {actions.onUpdateStatus && (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-muted font-semibold mb-2">
                  Change status
                </p>
                <div className="flex flex-wrap gap-2">
                  {ORDER_STATUSES.map((s) => {
                    const label = isPickup ? s.pickupLabel : s.label;
                    const active = order.status === s.key;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => changeStatus(s.key)}
                        disabled={active || !!busy}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border disabled:opacity-60 ${
                          active
                            ? "bg-primary text-white border-primary"
                            : "bg-white text-ink border-line hover:border-primary"
                        }`}
                      >
                        {busy === "status" && !active ? "…" : label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {canCreateParcel && (
                <button
                  type="button"
                  onClick={() => actions.onCreateParcel(order)}
                  disabled={!!busy}
                  className="btn btn-primary btn-sm"
                >
                  <Truck size={14} /> Create parcel
                </button>
              )}
              <button
                type="button"
                onClick={handlePrint}
                disabled={!!busy || !items}
                className="btn btn-outline btn-sm"
              >
                {busy === "print" ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Printer size={14} />
                )}
                Print invoice
              </button>
              <button
                type="button"
                onClick={copyTrackingLink}
                className="btn btn-ghost btn-sm"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                Copy tracking link
              </button>
              {actions.onDelete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={!!busy}
                  className="btn btn-ghost btn-sm text-red-600 ml-auto"
                >
                  {busy === "delete" ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                  Delete
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
