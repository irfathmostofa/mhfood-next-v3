import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { finalizePaidOrder } from "@/lib/paymentFinalize";
import { validateSslPayment } from "@/lib/sslcommerz";

export const dynamic = "force-dynamic";

export async function POST(req, { params }) {
  const { status } = await params;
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
  if (!order) return NextResponse.redirect(`${origin}/track`, 303);

  const track = `${origin}/track/${order.tracking_code}`;

  if (status === "success" && valId) {
    const { ok } = await validateSslPayment({
      valId,
      tranId,
      amount: order.total_amount,
    });
    if (ok) {
      await finalizePaidOrder(order, valId, origin);
      return NextResponse.redirect(`${track}?placed=1`, 303);
    }
    await sb
      .from("orders")
      .update({ payment_status: "failed" })
      .eq("id", order.id);
    return NextResponse.redirect(`${track}?payment=failed`, 303);
  }

  const next = status === "cancel" ? "cancelled" : "failed";
  await sb.from("orders").update({ payment_status: next }).eq("id", order.id);
  return NextResponse.redirect(`${track}?payment=${next}`, 303);
}
