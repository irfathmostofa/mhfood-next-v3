import { createClient } from "@supabase/supabase-js";
import { sendOrderPlacedEmails } from "@/lib/email";
import { sendOrderPlacedSMS } from "@/lib/sms";

const db = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );

export async function finalizePaidOrder(order, valId, origin) {
  const sb = db();

  // Flip to paid only once. A second call matches zero rows and does nothing.
  const { data: updated } = await sb
    .from("orders")
    .update({
      payment_status: "paid",
      payment_val_id: valId,
      paid_at: new Date().toISOString(),
      status: order.status === "pending" ? "confirmed" : order.status,
    })
    .eq("id", order.id)
    .neq("payment_status", "paid")
    .select("*")
    .maybeSingle();
  if (!updated) return { already: true };

  const { data: items } = await sb
    .from("order_items")
    .select("product_id, product_name, variant_text, quantity, price")
    .eq("order_id", order.id);

  // Stock is taken here, not at checkout, so abandoned payments don't block stock.
  const qty = {};
  for (const i of items || []) {
    if (i.product_id) qty[i.product_id] = (qty[i.product_id] || 0) + i.quantity;
  }
  for (const [id, q] of Object.entries(qty)) {
    await sb.rpc("decrement_stock", { p_product_id: id, p_quantity: q });
  }

  if (order.coupon_code) {
    const { data: c } = await sb
      .from("coupons")
      .select("id, used_count")
      .eq("code", order.coupon_code)
      .maybeSingle();
    if (c)
      await sb
        .from("coupons")
        .update({ used_count: c.used_count + 1 })
        .eq("id", c.id);
  }

  sendOrderPlacedEmails({
    toEmail: updated.email,
    customerName: updated.customer_name,
    phone: updated.phone,
    address: updated.address,
    trackingCode: updated.tracking_code,
    items: items || [],
    delivery: updated.delivery_zone_name || "Pickup",
    totalAmount: updated.total_amount,
    origin,
  }).catch((e) => console.error("Order email failed:", e.message));

  sendOrderPlacedSMS({
    phone: updated.phone,
    customerName: updated.customer_name,
    trackingCode: updated.tracking_code,
    origin,
  }).catch((e) => console.error("Order SMS failed:", e.message));

  return { updated };
}
