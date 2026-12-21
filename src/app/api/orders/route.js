import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  pickBestDiscount,
  couponDiscount,
  validateCoupon,
} from "@/lib/pricing";
import { generateTrackingCode } from "@/lib/tracking";
import { sendOrderPlacedEmails } from "@/lib/email";
import { sendOrderPlacedSMS } from "@/lib/sms";
import { computeSalePrice } from "@/lib/salePricing";
import { getLiveSaleUnitPrices } from "@/lib/discountSessions";
import { formatLocation, getLocationByKey } from "@/lib/bangladeshLocations";
import { chargeForLocation } from "@/lib/deliveryCharge";
import {
  initSslPayment,
  loadPaymentSettings,
  isOnlineReady,
} from "@/lib/sslcommerz";

class StockError extends Error {
  constructor() {
    super("Stock changed while placing your order. Please try again.");
    this.status = 400;
    this.rollback = true;
  }
}

class VariantStockError extends Error {
  constructor() {
    super(
      "A product option changed while placing your order. Please try again.",
    );
    this.status = 400;
    this.rollback = true;
  }
}

export async function POST(req) {
  let order = null;
  let items = [];
  let decrementedProducts = [];
  let decrementedVariants = [];

  try {
    const body = await req.json();
    const {
      items: cartItems,
      customer,
      locationKey,
      couponCode,
      fulfillment,
      pickupPointId,
      paymentMethod,
    } = body;
    const isPickup = fulfillment === "pickup";
    const isOnline = paymentMethod === "online";

    if (!customer?.name?.trim() || !customer?.phone?.trim()) {
      return NextResponse.json(
        { error: "Name and phone are required." },
        { status: 400 },
      );
    }
    if (!customer?.email?.trim()) {
      return NextResponse.json(
        { error: "Email is required so we can send your order confirmation." },
        { status: 400 },
      );
    }
    if (!cartItems || cartItems.length === 0) {
      return NextResponse.json(
        { error: "Your cart is empty." },
        { status: 400 },
      );
    }
    if (!isPickup && !customer?.address?.trim()) {
      return NextResponse.json(
        { error: "Delivery address is required." },
        { status: 400 },
      );
    }

    // Re-check online availability on the server, so a forged request
    // cannot force an online order while the gateway is off.
    let paySettings = null;
    if (isOnline) {
      paySettings = await loadPaymentSettings();
      if (!isOnlineReady(paySettings)) {
        return NextResponse.json(
          {
            error:
              "Online payment is not available. Please choose cash on delivery.",
          },
          { status: 400 },
        );
      }
    }

    // ---- Pricing data ----
    const [
      { data: pickupPoints },
      { data: settings },
      { data: rules },
      { data: coupon },
      extrasRes,
    ] = await Promise.all([
      supabase
        .from("pickup_points")
        .select("*")
        .eq("is_active", true)
        .then((res) => (res.error ? { data: [] } : res)),
      supabase.from("site_settings").select("*").eq("id", 1).maybeSingle(),
      supabase.from("discount_rules").select("*").eq("is_active", true),
      couponCode
        ? supabase
            .from("coupons")
            .select("*")
            .eq("code", String(couponCode).trim().toUpperCase())
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("delivery_locations")
        .select("*")
        .eq("is_active", true)
        .then((res) => (res.error ? { data: [] } : res)),
    ]);
    const deliveryLocations = extrasRes?.data || [];

    const selectedPickup = isPickup
      ? pickupPoints?.find((p) => p.id === pickupPointId) || null
      : null;
    const selectedLocation = isPickup
      ? null
      : getLocationByKey(locationKey, deliveryLocations) || null;

    if (isPickup) {
      if (!selectedPickup) {
        return NextResponse.json(
          { error: "Please select a pickup point." },
          { status: 400 },
        );
      }
    } else if (!selectedLocation) {
      return NextResponse.json(
        { error: "Please select your delivery area." },
        { status: 400 },
      );
    }

    // ---- Verify products + stock ----
    const productIds = [...new Set(cartItems.map((i) => i.product_id))];
    const { data: productRows } = await supabase
      .from("products")
      .select("id, name, price, stock")
      .in("id", productIds);

    const productMap = Object.fromEntries(
      (productRows || []).map((p) => [p.id, p]),
    );
    const saleByProduct = await getLiveSaleUnitPrices(productIds);

    const variantIds = [
      ...new Set(cartItems.flatMap((i) => i.variant_ids || [])),
    ];
    let variantMap = {};
    if (variantIds.length > 0) {
      const { data: variantRows } = await supabase
        .from("product_variants")
        .select("id, product_id, name, value, price_adjustment, stock")
        .in("id", variantIds);
      variantMap = Object.fromEntries(
        (variantRows || []).map((v) => [v.id, v]),
      );
    }

    // ---- Build item rows + subtotal (server-side pricing) ----
    let subtotal = 0;
    const itemRows = [];
    for (const item of cartItems) {
      const product = productMap[item.product_id];
      if (!product) {
        return NextResponse.json(
          { error: "One of the products in your cart is no longer available." },
          { status: 400 },
        );
      }

      const variantTextParts = [];
      let adjustment = 0;
      let variantStock = Infinity;
      for (const vid of item.variant_ids || []) {
        const v = variantMap[vid];
        if (!v) {
          return NextResponse.json(
            {
              error: `A selected option for ${product.name} is no longer available.`,
            },
            { status: 400 },
          );
        }
        variantTextParts.push(`${v.name}: ${v.value}`);
        adjustment += Number(v.price_adjustment || 0);
        variantStock = Math.min(variantStock, Number(v.stock));
      }

      const effectiveStock =
        (item.variant_ids?.length || 0) > 0
          ? variantStock
          : Number(product.stock);

      const qty = Math.max(1, Number(item.quantity) || 1);
      if (effectiveStock < qty) {
        return NextResponse.json(
          {
            error: `"${product.name}" doesn't have enough stock. Only ${effectiveStock} left.`,
          },
          { status: 400 },
        );
      }

      const saleItem = saleByProduct[product.id];
      const basePrice = saleItem
        ? computeSalePrice(
            product.price,
            saleItem.discount_type,
            saleItem.discount_value,
          )
        : Number(product.price);
      const unitPrice = basePrice + adjustment;
      subtotal += unitPrice * qty;

      itemRows.push({
        product_id: product.id,
        product_name: item.product_name || product.name,
        price: unitPrice,
        quantity: qty,
        variant_text:
          item.variant_text ||
          (variantTextParts.length > 0 ? variantTextParts.join(" · ") : null),
      });
    }

    // ---- Discounts ----
    const autoBest = pickBestDiscount(rules || [], subtotal);
    const autoDiscount = autoBest ? autoBest.amount : 0;

    let couponApplied = null;
    let couponDiscountAmount = 0;
    if (coupon) {
      const validation = validateCoupon(coupon, subtotal);
      if (validation.ok) {
        couponDiscountAmount = couponDiscount(coupon, subtotal);
        couponApplied = coupon;
      }
    }

    const totalDiscount = Math.min(
      autoDiscount + couponDiscountAmount,
      subtotal,
    );

    // ---- Delivery / pickup ----
    const freeDeliveryApplies =
      !isPickup &&
      settings?.free_delivery_enabled &&
      subtotal >= Number(settings.free_delivery_threshold || 0);
    const deliveryCharge = isPickup
      ? 0
      : freeDeliveryApplies
        ? 0
        : chargeForLocation(selectedLocation, settings, deliveryLocations);

    const grandTotal = subtotal - totalDiscount + deliveryCharge;

    const trackingCode = generateTrackingCode();

    // ---- Insert order + items ----
    const orderPayload = {
      tracking_code: trackingCode,
      customer_name: customer.name.trim(),
      phone: customer.phone.trim(),
      email: customer.email?.trim() || null,
      address: isPickup
        ? selectedPickup.address || ""
        : [formatLocation(selectedLocation), customer.address?.trim()]
            .filter(Boolean)
            .join(" — "),
      total_amount: grandTotal,
      delivery_zone_id: null,
      delivery_charge: deliveryCharge,
      delivery_zone_name: selectedLocation
        ? formatLocation(selectedLocation)
        : null,
      discount_amount: totalDiscount,
      discount_label:
        couponApplied?.code || (autoBest ? autoBest.rule.label : null),
      coupon_code: couponApplied?.code || null,
      status: "pending",
    };
    const pickupFields = {
      fulfillment_method: isPickup ? "pickup" : "delivery",
      pickup_point_id: selectedPickup?.id || null,
      pickup_point_name: selectedPickup?.name || null,
      pickup_point_address: selectedPickup
        ? [selectedPickup.address, selectedPickup.hours, selectedPickup.phone]
            .filter(Boolean)
            .join(" · ")
        : null,
    };

    let { data: newOrder, error: orderError } = await supabase
      .from("orders")
      .insert({ ...orderPayload, ...pickupFields })
      .select()
      .single();

    if (
      orderError &&
      /fulfillment_method|pickup_point/i.test(orderError.message || "")
    ) {
      if (isPickup) {
        return NextResponse.json(
          {
            error: "Pickup is not available yet. Please choose home delivery.",
          },
          { status: 400 },
        );
      }
      const retry = await supabase
        .from("orders")
        .insert(orderPayload)
        .select()
        .single();
      newOrder = retry.data;
      orderError = retry.error;
    }

    if (orderError) throw orderError;
    order = newOrder;

    const itemsWithOrder = itemRows.map((r) => ({
      ...r,
      order_id: newOrder.id,
    }));
    const { error: itemsError } = await supabase
      .from("order_items")
      .insert(itemsWithOrder);
    if (itemsError) throw itemsError;
    items = itemRows;

    // ---- Online payment: hand off to SSLCommerz, finish after payment ----
    // Stock, coupon usage and emails are handled in finalizePaidOrder
    // once the payment is verified. Returning here keeps them out of this path.
    if (isOnline) {
      const tranId = `${trackingCode}-${Date.now().toString(36)}`;
      await supabase
        .from("orders")
        .update({
          payment_method: "sslcommerz",
          payment_status: "unpaid",
          payment_tran_id: tranId,
        })
        .eq("id", newOrder.id);

      const origin =
        process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;

      const redirectUrl = await initSslPayment({
        tranId,
        amount: grandTotal,
        trackingCode,
        customer: { ...customer, address: orderPayload.address },
        items: itemRows,
        fulfillment: isPickup ? "pickup" : "delivery",
        origin,
      });

      return NextResponse.json({
        ok: true,
        trackingCode,
        orderId: newOrder.id,
        redirectUrl,
      });
    }

    // ---- Decrement stock atomically (products + variants) ----
    const productQtyMap = {};
    const variantQtyMap = {};
    for (const item of cartItems) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      productQtyMap[item.product_id] =
        (productQtyMap[item.product_id] || 0) + qty;
      for (const vid of item.variant_ids || []) {
        variantQtyMap[vid] = (variantQtyMap[vid] || 0) + qty;
      }
    }

    for (const [productId, qty] of Object.entries(productQtyMap)) {
      const { data: ok, error } = await supabase.rpc("decrement_stock", {
        p_product_id: productId,
        p_quantity: qty,
      });
      if (error) {
        if (error.message?.includes("Could not find the function")) {
          const next = Math.max(
            0,
            Number(productMap[productId]?.stock || 0) - qty,
          );
          await supabase
            .from("products")
            .update({ stock: next })
            .eq("id", productId);
          continue;
        }
        throw error;
      }
      if (!ok) throw new StockError();
      decrementedProducts.push([productId, qty]);
    }

    for (const [variantId, qty] of Object.entries(variantQtyMap)) {
      const { data: ok, error } = await supabase.rpc(
        "decrement_variant_stock",
        { p_variant_id: variantId, p_quantity: qty },
      );
      if (error) {
        if (error.message?.includes("Could not find the function")) {
          const next = Math.max(
            0,
            Number(variantMap[variantId]?.stock || 0) - qty,
          );
          await supabase
            .from("product_variants")
            .update({ stock: next })
            .eq("id", variantId);
          continue;
        }
        throw error;
      }
      if (!ok) throw new VariantStockError();
      decrementedVariants.push([variantId, qty]);
    }

    // ---- Coupon usage count ----
    if (couponApplied) {
      await supabase
        .from("coupons")
        .update({ used_count: Number(coupon.used_count || 0) + 1 })
        .eq("id", coupon.id);
    }

    // ---- Notifications (non-blocking) ----
    const locationLabel = selectedLocation
      ? formatLocation(selectedLocation)
      : "";
    const deliveryLabel = isPickup
      ? `Pickup — ${selectedPickup.name} (FREE)`
      : locationLabel
        ? `${locationLabel} (${freeDeliveryApplies ? "FREE" : `৳${deliveryCharge}`})`
        : "N/A";

    const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;

    sendOrderPlacedEmails({
      toEmail: customer.email.trim(),
      customerName: customer.name,
      phone: customer.phone,
      address: isPickup
        ? `Pickup: ${selectedPickup.name}${selectedPickup.address ? ` — ${selectedPickup.address}` : ""}`
        : [locationLabel, customer.address?.trim()].filter(Boolean).join(" — "),
      trackingCode,
      items: itemRows,
      delivery: deliveryLabel,
      totalAmount: grandTotal,
      origin,
    }).catch((err) => {
      console.error("Order confirmation email failed:", err.message);
    });

    sendOrderPlacedSMS({
      phone: customer.phone,
      customerName: customer.name,
      trackingCode,
      origin,
    }).catch((err) => {
      console.error("Order confirmation SMS failed:", err.message);
    });

    return NextResponse.json({
      ok: true,
      trackingCode,
      orderId: newOrder.id,
    });
  } catch (err) {
    if (err.rollback === true) {
      await Promise.all(
        decrementedProducts.map(([id, qty]) =>
          supabase.rpc("decrement_stock", {
            p_product_id: id,
            p_quantity: -qty,
          }),
        ),
      );
      await Promise.all(
        decrementedVariants.map(([id, qty]) =>
          supabase.rpc("decrement_variant_stock", {
            p_variant_id: id,
            p_quantity: -qty,
          }),
        ),
      );
    }
    // Remove any order row created in this request if the flow failed
    if (order?.id) {
      await supabase.from("orders").delete().eq("id", order.id);
    }
    return NextResponse.json(
      { error: err.message || "Something went wrong placing your order." },
      { status: err.status || 500 },
    );
  }
}
