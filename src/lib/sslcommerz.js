import { createClient } from "@supabase/supabase-js";

// Service-role client: needed because the password is locked from anon.
function serviceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export async function loadPaymentSettings() {
  const { data, error } = await serviceClient()
    .from("payment_settings")
    .select("sslcommerz_enabled, sslcommerz_sandbox, store_id, store_passwd")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error("Could not load payment settings.");
  return data;
}

// True only when the admin enabled it AND credentials are complete.
export function isOnlineReady(settings) {
  return Boolean(
    settings?.sslcommerz_enabled && settings.store_id && settings.store_passwd,
  );
}

async function loadCreds() {
  const s = await loadPaymentSettings();
  if (!isOnlineReady(s)) throw new Error("Online payment is not available.");
  return {
    store_id: s.store_id,
    store_passwd: s.store_passwd,
    base: s.sslcommerz_sandbox
      ? "https://sandbox.sslcommerz.com"
      : "https://securepay.sslcommerz.com",
  };
}

export async function initSslPayment({
  tranId,
  amount,
  trackingCode,
  customer,
  items,
  fulfillment,
  origin,
}) {
  const { store_id, store_passwd, base } = await loadCreds();

  const body = new URLSearchParams({
    store_id,
    store_passwd,
    total_amount: Number(amount).toFixed(2),
    currency: "BDT",
    tran_id: tranId,
    success_url: `${origin}/api/payment/sslcommerz/success`,
    fail_url: `${origin}/api/payment/sslcommerz/fail`,
    cancel_url: `${origin}/api/payment/sslcommerz/cancel`,
    ipn_url: `${origin}/api/payment/sslcommerz/ipn`,
    cus_name: customer.name,
    cus_email: customer.email,
    cus_phone: customer.phone,
    cus_add1: customer.address || "Bangladesh",
    cus_city: "Dhaka",
    cus_country: "Bangladesh",
    shipping_method: fulfillment === "pickup" ? "NO" : "YES",
    ship_name: customer.name,
    ship_add1: customer.address || "Bangladesh",
    ship_city: "Dhaka",
    ship_country: "Bangladesh",
    product_name:
      items
        .map((i) => i.product_name)
        .join(", ")
        .slice(0, 250) || "Order",
    product_category: "General",
    product_profile: "general",
    num_of_item: String(items.reduce((s, i) => s + i.quantity, 0)),
    value_a: trackingCode,
  });

  const res = await fetch(`${base}/gwprocess/v4/api.php`, {
    method: "POST",
    body,
  });
  const data = await res.json();
  if (data.status !== "SUCCESS" || !data.GatewayPageURL) {
    throw new Error(data.failedreason || "Could not start online payment.");
  }
  return data.GatewayPageURL;
}

// Always verify on the server. Never trust the browser redirect alone.
export async function validateSslPayment({ valId, tranId, amount }) {
  const { store_id, store_passwd, base } = await loadCreds();
  const url = new URL(`${base}/validator/api/validationserverAPI.php`);
  url.search = new URLSearchParams({
    val_id: valId,
    format: "json",
    store_id,
    store_passwd,
  }).toString();

  const res = await fetch(url);
  const data = await res.json();
  const ok =
    (data.status === "VALID" || data.status === "VALIDATED") &&
    data.tran_id === tranId &&
    data.currency_type === "BDT" &&
    Math.abs(Number(data.amount) - Number(amount)) < 0.01;
  return { ok, data };
}
