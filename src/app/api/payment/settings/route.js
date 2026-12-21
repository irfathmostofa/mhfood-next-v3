import { NextResponse } from "next/server";
import { createAdminClient, requireAdmin } from "@/lib/admin";
import { maskSecret } from "@/lib/steadfast";

function publicPayment(row) {
  return {
    sslcommerz_enabled: Boolean(row?.sslcommerz_enabled),
    sslcommerz_sandbox: row?.sslcommerz_sandbox !== false,
    store_id: row?.store_id || "",
    store_passwd_masked: maskSecret(row?.store_passwd),
    has_store_passwd: Boolean(row?.store_passwd),
  };
}

export async function GET() {
  try {
    await requireAdmin();
    const sb = await createAdminClient();
    const { data, error } = await sb
      .from("payment_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    return NextResponse.json({ ok: true, settings: publicPayment(data) });
  } catch (err) {
    return NextResponse.json(
      { error: err.message },
      { status: err.status || 500 },
    );
  }
}

export async function PATCH(req) {
  try {
    await requireAdmin();
    const sb = await createAdminClient();
    const body = await req.json();

    const payload = {
      id: 1,
      sslcommerz_enabled: Boolean(body.sslcommerz_enabled),
      sslcommerz_sandbox: body.sslcommerz_sandbox !== false,
      store_id: String(body.store_id || "").trim() || null,
    };
    // A blank password keeps the existing one
    if (typeof body.store_passwd === "string" && body.store_passwd.trim()) {
      payload.store_passwd = body.store_passwd.trim();
    }

    const { data, error } = await sb
      .from("payment_settings")
      .upsert(payload, { onConflict: "id" })
      .select("*")
      .single();
    if (error) throw error;
    return NextResponse.json({ ok: true, settings: publicPayment(data) });
  } catch (err) {
    return NextResponse.json(
      { error: err.message },
      { status: err.status || 500 },
    );
  }
}
