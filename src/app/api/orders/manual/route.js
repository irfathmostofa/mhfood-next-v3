import { NextResponse } from "next/server";
import { createAdminClient, requireAdmin } from "@/lib/admin";
import { generateTrackingCode } from "@/lib/tracking";
import { formatLocation, getLocationByKey } from "@/lib/bangladeshLocations";
import { chargeForLocation } from "@/lib/deliveryCharge";

export const dynamic = "force-dynamic";

const STATUSES = [
  "pending",
  "confirmed",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const round2 = (n) => Math.round(num(n) * 100) / 100;
const bad = (error) => NextResponse.json({ error }, { status: 400 });

export async function POST(req) {
  try {
    await requireAdmin();
    const supabase = await createAdminClient();
    const body = await req.json();

    const c = body.customer || {};
    const name = String(c.name || "").trim();
    const phone = String(c.phone || "").trim();
    const email = String(c.email || "").trim();
    const address = String(c.address || "").trim();
    const isPickup = body.fulfillment === "pickup";
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const status = STATUSES.includes(body.status) ? body.status : "confirmed";

    if (!name) return bad("Customer name is required.");
    if (phone.replace(/\D/g, "").length < 8)
      return bad("A valid phone number is required.");
    if (!isPickup && !address) return bad("Delivery address is required.");
    if (rawItems.length === 0) return bad("Add at least one product.");

    // ---- Delivery area or pickup point ----
    const [{ data: settings }, { data: extrasRows }] = await Promise.all([
      supabase.from("site_settings").select("*").eq("id", 1).maybeSingle(),
      supabase.from("delivery_locations").select("*").eq("is_active", true),
    ]);
    const extras = extrasRows || [];

    let location = null;
    let pickup = null;
    if (isPickup) {
      const { data } = await supabase
        .from("pickup_points")
        .select("*")
        .eq("id", body.pickupPointId || "")
        .maybeSingle();
      if (!data) return bad("Select a pickup point.");
      pickup = data;
    } else {
      location = getLocationByKey(body.locationKey, extras);
      if (!location) return bad("Select the delivery area.");
    }

    // ---- Products and variants ----
    const productIds = [
      ...new Set(rawItems.map((i) => i.product_id).filter(Boolean)),
    ];
    let productMap = {};
    let variantMap = {};
    if (productIds.length > 0) {
      const [{ data: prods }, { data: vars }] = await Promise.all([
        supabase
          .from("products")
          .select("id, name, price, stock")
          .in("id", productIds),
        supabase
          .from("product_variants")
          .select("id, product_id, name, value, price_adjustment, stock")
          .in("product_id", productIds),
      ]);
      productMap = Object.fromEntries((prods || []).map((p) => [p.id, p]));
      variantMap = Object.fromEntries((vars || []).map((v) => [v.id, v]));
    }

    // ---- Build lines ----
    const lines = [];
    for (const raw of rawItems) {
      const qty = Math.max(1, Math.floor(num(raw.quantity, 1)));
      const product = raw.product_id ? productMap[raw.product_id] : null;
      if (raw.product_id && !product)
        return bad("A product is no longer available.");

      const productName =
        product?.name || String(raw.product_name || "").trim();
      if (!productName) return bad("Every line needs a product name.");

      const chosen = (
        Array.isArray(raw.variant_ids) ? raw.variant_ids : []
      ).map((id) => variantMap[id]);
      if (chosen.some((v) => !v || v.product_id !== product?.id)) {
        return bad(`Invalid option selected for ${productName}.`);
      }

      const hasOverride =
        raw.price !== undefined && raw.price !== null && raw.price !== "";
      const adjustment = chosen.reduce(
        (s, v) => s + num(v.price_adjustment),
        0,
      );
      const unit = hasOverride
        ? round2(Math.max(0, num(raw.price)))
        : round2(num(product?.price) + adjustment);

      lines.push({
        product_id: product?.id || null,
        product_name: productName,
        variant_text:
          chosen.map((v) => `${v.name}: ${v.value}`).join(" · ") || null,
        variant_ids: chosen.map((v) => v.id),
        price: unit,
        quantity: qty,
      });
    }

    const subtotal = round2(
      lines.reduce((s, l) => s + l.price * l.quantity, 0),
    );
    const discount = Math.min(Math.max(0, round2(body.discount)), subtotal);
    const discountLabel =
      discount > 0
        ? String(body.discountLabel || "").trim() || "Discount"
        : null;

    const hasDeliveryOverride =
      body.deliveryCharge !== undefined &&
      body.deliveryCharge !== null &&
      body.deliveryCharge !== "";
    const delivery = isPickup
      ? 0
      : hasDeliveryOverride
        ? Math.max(0, round2(body.deliveryCharge))
        : chargeForLocation(location, settings, extras);

    const total = round2(subtotal - discount + delivery);

    // ---- Unique tracking code ----
    let trackingCode =
      String(body.trackingCode || "")
        .trim()
        .toUpperCase() || generateTrackingCode();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: existing } = await supabase
        .from("orders")
        .select("id")
        .eq("tracking_code", trackingCode)
        .maybeSingle();
      if (!existing) break;
      trackingCode = generateTrackingCode();
    }

    // ---- Insert order ----
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .insert({
        tracking_code: trackingCode,
        customer_name: name,
        phone,
        email: email || null,
        address: isPickup
          ? pickup.address || ""
          : [formatLocation(location), address].filter(Boolean).join(" — "),
        status,
        order_type: "manual",
        fulfillment_method: isPickup ? "pickup" : "delivery",
        pickup_point_id: pickup?.id || null,
        pickup_point_name: pickup?.name || null,
        pickup_point_address: pickup
          ? [pickup.address, pickup.hours, pickup.phone]
              .filter(Boolean)
              .join(" · ")
          : null,
        delivery_zone_name: location ? formatLocation(location) : null,
        delivery_charge: delivery,
        discount_amount: discount,
        discount_label: discountLabel,
        total_amount: total,
        notes: String(body.notes || "").trim() || null,
      })
      .select()
      .single();
    if (orderError) throw orderError;

    const { error: itemsError } = await supabase
      .from("order_items")
      .insert(
        lines.map(({ variant_ids, ...l }) => ({ ...l, order_id: order.id })),
      );
    if (itemsError) {
      await supabase.from("orders").delete().eq("id", order.id);
      throw itemsError;
    }

    // ---- Stock (warnings only: a manual order is never blocked by stock) ----
    const warnings = [];
    if (body.reduceStock !== false) {
      const productQty = {};
      const variantQty = {};
      for (const l of lines) {
        if (l.product_id)
          productQty[l.product_id] =
            (productQty[l.product_id] || 0) + l.quantity;
        for (const vid of l.variant_ids)
          variantQty[vid] = (variantQty[vid] || 0) + l.quantity;
      }
      for (const [id, qty] of Object.entries(productQty)) {
        const { data: ok, error } = await supabase.rpc("decrement_stock", {
          p_product_id: id,
          p_quantity: qty,
        });
        if (error || ok === false) {
          warnings.push(
            `Stock not reduced for ${productMap[id]?.name || "a product"}.`,
          );
        }
      }
      for (const [id, qty] of Object.entries(variantQty)) {
        const { data: ok, error } = await supabase.rpc(
          "decrement_variant_stock",
          {
            p_variant_id: id,
            p_quantity: qty,
          },
        );
        if (error || ok === false) {
          warnings.push(
            `Option stock not reduced (${variantMap[id]?.value || "option"}).`,
          );
        }
      }
    }

    // ---- Save to customer directory (best effort) ----
    try {
      await supabase.from("customers").upsert(
        {
          name,
          phone: phone.replace(/\D/g, ""),
          email: email || null,
          address: address || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "phone" },
      );
    } catch {
      // A missing customers table must not block the order.
    }

    return NextResponse.json({ ok: true, order, warnings });
  } catch (err) {
    return NextResponse.json(
      { error: err.message || "Could not create the order." },
      { status: err.status || 500 },
    );
  }
}
