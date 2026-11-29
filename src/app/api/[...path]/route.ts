import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * محافظ: هر مسیر ناشناخته زیر /api پاسخ JSON می‌دهد (نه صفحه HTML).
 * این کار جلوی خطای «Unexpected token '<'» در کلاینت را می‌گیرد.
 */
function notFound(request: Request) {
  const url = new URL(request.url);
  return NextResponse.json(
    {
      error: `مسیر API پیدا نشد: ${url.pathname}`,
      hint: "نشانی را بررسی کنید یا نسخه برنامه را دوباره build و start کنید.",
      method: request.method,
    },
    { status: 404, headers: { "content-type": "application/json; charset=utf-8" } },
  );
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const HEAD = notFound;
export const OPTIONS = notFound;
