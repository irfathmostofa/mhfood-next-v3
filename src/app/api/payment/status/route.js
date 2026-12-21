import { NextResponse } from "next/server";
import { loadPaymentSettings, isOnlineReady } from "@/lib/sslcommerz";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await loadPaymentSettings();
    return NextResponse.json({ onlineAvailable: isOnlineReady(s) });
  } catch {
    return NextResponse.json({ onlineAvailable: false });
  }
}
