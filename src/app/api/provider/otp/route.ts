import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { connectWithOtp, getProviderStatus, requestOtp } from "@/lib/provider-account";
import { getProviderConfig } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = { step?: "send" | "verify"; mobile?: string; code?: string };

export async function POST(request: Request) {
  const body = await readJson<Body>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");
  const mobile = String(body.mobile ?? "").trim();
  if (!mobile) return jsonError("شماره موبایل را وارد کنید.");

  try {
    const config = await getProviderConfig();

    if (body.step === "verify") {
      const code = String(body.code ?? "").trim();
      if (!code) return jsonError("کد پیامک‌شده را وارد کنید.");
      const result = await connectWithOtp(mobile, code, config.apiBaseUrl, config.proxyUrl);
      const status = await getProviderStatus(config.apiBaseUrl);
      return NextResponse.json({ ok: true, step: "connected", ...result, status });
    }

    await requestOtp(mobile, config.apiBaseUrl, config.proxyUrl);
    return NextResponse.json({
      ok: true,
      step: "code-sent",
      message: "کد تأیید به شماره شما پیامک شد.",
    });
  } catch (error) {
    const message = errorMessage(error);
    return NextResponse.json(
      {
        error: message,
        hint: "سرویس برق من فقط از داخل ایران در دسترس است. اگر خارج از ایران هستید، آدرس سرویس را در تنظیمات به یک واسط داخل ایران تغییر دهید.",
      },
      { status: 502 },
    );
  }
}
