import { NextResponse } from "next/server";
import { errorMessage, jsonError } from "@/lib/http";
import { disconnectAccount } from "@/lib/provider-account";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    await disconnectAccount();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
