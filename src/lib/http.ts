import { NextResponse } from "next/server";
import { ProviderError } from "@/lib/electricity/errors";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    // Drizzle خطاهای کوئری را با پیام عمومی «Failed query» می‌پوشاند؛
    // علت واقعی خطا در cause ذخیره شده است.
    const cause = (error as { cause?: unknown }).cause;
    if (error.message.startsWith("Failed query") && cause instanceof Error && cause.message) {
      return cause.message;
    }
    return error.message;
  }
  return "خطای نامشخصی رخ داد.";
}

/**
 * پاسخ خطای سرویس برق من با پرچم‌های علت؛ مرورگر با دیدن geoBlocked
 * می‌داند که باید استعلام را مستقیماً از خودش (IP ایران) تکرار کند.
 */
export function jsonProviderError(error: unknown, status = 502, extras: Record<string, unknown> = {}) {
  const payload: Record<string, unknown> = { error: errorMessage(error), ...extras };
  if (error instanceof ProviderError) {
    if (error.geoBlocked) payload.geoBlocked = true;
    if (error.corsBlocked) payload.corsBlocked = true;
  }
  return NextResponse.json(payload, { status });
}

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}
