import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { fetchBills, sendOtpCode, verifyOtpCode } from "@/lib/electricity/saapa";
import type { ProviderConfig } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = {
  step?: "send" | "verify";
  mobile?: string;
  code?: string;
  config?: Partial<ProviderConfig>;
};

function baseUrlOf(config?: Partial<ProviderConfig>): string {
  return config?.apiBaseUrl?.trim() || "";
}

function proxyOf(config?: Partial<ProviderConfig>): string {
  return config?.proxyUrl?.trim() || "";
}

/**
 * ورود به حساب برق من با OTP — کاملاً بی‌حالت.
 * توکن در پاسخ به مرورگر برمی‌گردد و فقط در پایگاه‌داده محلی مرورگر کاربر
 * ذخیره می‌شود؛ هیچ داده‌ای سمت سرور نگه داشته نمی‌شود.
 */
export async function POST(request: Request) {
  const body = await readJson<Body>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");
  const mobile = String(body.mobile ?? "").trim();
  if (!mobile) return jsonError("شماره موبایل را وارد کنید.");
  const base = baseUrlOf(body.config);
  const proxy = proxyOf(body.config);

  try {
    if (body.step === "verify") {
      const code = String(body.code ?? "").trim();
      if (!code) return jsonError("کد پیامک‌شده را وارد کنید.");
      const { token } = await verifyOtpCode(mobile, code, base, proxy);
      const { bills, user } = await fetchBills(token, base, proxy);
      return NextResponse.json({
        ok: true,
        step: "connected",
        token,
        user,
        bills,
        billCount: bills.length,
        displayName: `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim(),
      });
    }

    await sendOtpCode(mobile, base, proxy);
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
