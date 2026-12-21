import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { finalizePaidOrder } from "@/lib/paymentFinalize";
import { validateSslPayment } from "@/lib/sslcommerz";

export const dynamic = "force-dynamic";

export async function POST(req) {
  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );

  const form = await req.formData();
  const tranId = String(form.get("tran_id") || "");
  const valId = String(form.get("val_id") || "");

  const { data: order } = await sb
    .from("orders")
    .select("*")
    .eq("payment_tran_id", tranId)
    .maybeSingle();
  if (!order || !valId)
    return NextResponse.json({ ok: false }, { status: 404 });

  const { ok } = await validateSslPayment({
    valId,
    tranId,
    amount: order.total_amount,
  });
  if (ok) await finalizePaidOrder(order, valId, origin);
  return NextResponse.json({ ok });
}
