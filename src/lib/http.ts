import { NextResponse } from "next/server";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    // Drizzle خطاهای کوئری را با پیام عمومی «Failed query» می‌پوشاند؛
    // علت واقعی (مثلاً پیام فارسی نبود DATABASE_URL) در cause ذخیره شده است.
    const cause = (error as { cause?: unknown }).cause;
    if (error.message.startsWith("Failed query") && cause instanceof Error && cause.message) {
      return cause.message;
    }
    return error.message;
  }
  return "خطای نامشخصی رخ داد.";
}

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}
