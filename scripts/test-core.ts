/**
 * تست واحد منطق اصلی نرم‌افزار — با دادهٔ واقعی ثبت‌شده از سرویس برق من / پیشخوان ساپا.
 * اجرا:  npx tsx scripts/test-core.ts
 */
import assert from "node:assert/strict";

import {
  attachPeriodDays,
  extractDemandKw,
  mapLastReadToLiveReading,
  mapSaapaBillToSnapshot,
  pickPositiveNumber,
  subscriptionKeyOf,
} from "@/lib/electricity/saapa-shared";
import { jalaliPeriodSortKey, normalizeIdentifier, validateIdentifier } from "@/lib/format";
import type { ConsumptionPoint } from "@/lib/types";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  ✗ ${name}`);
    console.log(String(error instanceof Error ? error.message : error).split("\n").slice(0, 8).join("\n"));
  }
}

/* ------------------------------------------------------------------ */
/* ۱) کلید اشتراک شناسه قبض                                            */
/* ------------------------------------------------------------------ */
console.log("۱) subscriptionKeyOf — ۷ رقم اول شناسه");
test("شناسهٔ ۱۳ رقمی → ۷ رقم اول", () => {
  assert.equal(subscriptionKeyOf("6666854206222"), "6666854");
  assert.equal(subscriptionKeyOf("6666815106229"), "6666815");
});
test("همهٔ قبض‌های یک اشتراک کلید یکسان دارند", () => {
  const bills = ["6666815106229", "6666815106230", "6666815106241"];
  assert.equal(new Set(bills.map(subscriptionKeyOf)).size, 1);
});
test("ارقام فارسی نرمال می‌شود", () => {
  assert.equal(subscriptionKeyOf("۶۶۶۶۸۵۴۲۰۶۲۲۲"), "6666854");
});

/* ------------------------------------------------------------------ */
/* ۲) مرتب‌سازی دورهٔ شمسی                                              */
/* ------------------------------------------------------------------ */
console.log("۲) jalaliPeriodSortKey");
test("ماه‌های فارسی → کلید عددی", () => {
  assert.equal(jalaliPeriodSortKey("مهر ۱۴۰۴"), "1404-07");
  assert.equal(jalaliPeriodSortKey("فروردین ۱۴۰۴"), "1404-01");
  assert.equal(jalaliPeriodSortKey("اسفند ۱۴۰۳"), "1403-12");
});
test("قالب عددی سال/ماه", () => {
  assert.equal(jalaliPeriodSortKey("1404/07"), "1404-07");
  assert.equal(jalaliPeriodSortKey("۱۴۰۴/۱"), "1404-01");
});
test("دورهٔ بدون تاریخ در انتها (جدیدترین)", () => {
  assert.equal(jalaliPeriodSortKey("دوره جاری"), "9999-99");
  assert.ok(jalaliPeriodSortKey("دوره جاری") > jalaliPeriodSortKey("اسفند ۱۴۰۵"));
});
test("ترتیب زمانی صحیح برای ریز مصرف", () => {
  const periods = ["مهر ۱۴۰۴", "مرداد ۱۴۰۴", "آبان ۱۴۰۴", "شهریور ۱۴۰۴"];
  const sorted = [...periods].sort((a, b) => jalaliPeriodSortKey(a).localeCompare(jalaliPeriodSortKey(b)));
  assert.deepEqual(sorted, ["مرداد ۱۴۰۴", "شهریور ۱۴۰۴", "مهر ۱۴۰۴", "آبان ۱۴۰۴"]);
});

/* ------------------------------------------------------------------ */
/* ۳) مبلغ بدهی — دقیق (رفع اشکال «مبلغ رو نمیداد»)                     */
/* ------------------------------------------------------------------ */
console.log("۳) mapSaapaBillToSnapshot — مبلغ دقیق");
test("صفرِ پاسخ جزئیات، بدهی واقعی فهرست قبض را پاک نمی‌کند", () => {
  /* سناریوی واقعی: GetPowerBillData بدهی صفر می‌دهد ولی GetBills بدهی دارد */
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier: "6666815106229",
    identifierType: "bill",
    identifier: "6666815106229",
    powerBill: { total_bill_debt: 0, ispaid: false, total_use: 1500 },
    billListItem: { bill_identifier: "6666815106229", debt: 4876500, is_paid: false },
  });
  assert.equal(snapshot.debtAmount, 487650); // ریال → تومان دقیق
  assert.equal(snapshot.billStatus, "unpaid");
});
test("بدهی مستقیم از پاسخ جزئیات (ریال → تومان دقیق)", () => {
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier: "6666854206222",
    identifierType: "bill",
    identifier: "6666854206222",
    powerBill: { total_bill_debt: 1234560, ispaid: false },
    billListItem: { bill_identifier: "6666854206222", debt: 9999999, is_paid: false },
  });
  assert.equal(snapshot.debtAmount, 123456); // مقدار جزئیات مقدم است
});
test("قبض پرداخت‌شده: بدهی صفر، مبلغ پرداخت دقیق", () => {
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier: "6666815106229",
    identifierType: "bill",
    identifier: "6666815106229",
    powerBill: { total_bill_debt: 0, ispaid: true, gross_amount: 15875000 },
    billListItem: { bill_identifier: "6666815106229", debt: 0, is_paid: true },
  });
  assert.equal(snapshot.debtAmount, 0);
  assert.equal(snapshot.paidAmount, 1587500);
  assert.equal(snapshot.billStatus, "paid");
});
test("قبض معوق: مهلت گذشته → overdue", () => {
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier: "6666815106229",
    identifierType: "bill",
    identifier: "6666815106229",
    powerBill: { total_bill_debt: 500000, ispaid: false, payment_dead_line: "1404/04/15" },
  });
  assert.equal(snapshot.debtAmount, 50000);
  assert.equal(snapshot.billStatus, "overdue");
});
test("هم بدهی هم پرداخت نبود → بدون بدهی", () => {
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier: "6666815106229",
    identifierType: "bill",
    identifier: "6666815106229",
    powerBill: { total_bill_debt: 0, ispaid: false },
  });
  assert.equal(snapshot.debtAmount, 0);
  assert.equal(snapshot.billStatus, "unpaid");
});

/* ------------------------------------------------------------------ */
/* ۴) دیماند                                                            */
/* ------------------------------------------------------------------ */
console.log("۴) دیماند");
test("استخراج دیماند عددی", () => {
  assert.equal(extractDemandKw({ max_demand: 45.5 }), 45.5);
  assert.equal(extractDemandKw({ demand_amount: 120 }), 120);
});
test("استخراج دیماند رشته‌ای/فارسی", () => {
  assert.equal(extractDemandKw({ demand_kw: "۶۰" }), 60);
  assert.equal(extractDemandKw({ max_demand: "88.5" }), 88.5);
});
test("بدون دیماند → null", () => {
  assert.equal(extractDemandKw({ total_use: 100 }), null);
  assert.equal(extractDemandKw(null), null);
  assert.equal(extractDemandKw({ demand: 0 }), null);
});
test("دیماند در snapshot ثبت می‌شود", () => {
  const snapshot = mapSaapaBillToSnapshot({
    billIdentifier: "6666816506220",
    identifierType: "bill",
    identifier: "6666816506220",
    powerBill: { total_bill_debt: 0, ispaid: true, max_demand: 74.25, total_use: 5000 },
  });
  assert.equal(snapshot.demandKw, 74.25);
});

/* ------------------------------------------------------------------ */
/* ۵) تعداد روز دوره‌ها (با دادهٔ واقعی قرائت‌ها)                        */
/* ------------------------------------------------------------------ */
console.log("۵) attachPeriodDays");
test("فاصلهٔ قرائت‌های متوالی → روز هر دوره", () => {
  const points: ConsumptionPoint[] = [
    { period: "شهریور ۱۴۰۵", consumptionKwh: 100, amount: 0, billId: "6666815106221" },
    { period: "مهر ۱۴۰۵", consumptionKwh: 200, amount: 0, billId: "6666815106222" },
    { period: "آبان ۱۴۰۵", consumptionKwh: 300, amount: 0, billId: "6666815106223" },
  ];
  const dates = new Map<string, string>([
    ["6666815106221", "2026-09-01T00:00:00.000Z"],
    ["6666815106222", "2026-10-01T00:00:00.000Z"],
    ["6666815106223", "2026-11-01T00:00:00.000Z"],
  ]);
  attachPeriodDays(points, dates);
  assert.equal(points[0].days, undefined); // دورهٔ اول
  assert.equal(points[1].days, 30);
  assert.equal(points[2].days, 31);
});
test("دورهٔ بدون تاریخ → روز ثبت نمی‌شود", () => {
  const points: ConsumptionPoint[] = [
    { period: "شهریور ۱۴۰۵", consumptionKwh: 100, amount: 0 },
    { period: "مهر ۱۴۰۵", consumptionKwh: 200, amount: 0, billId: "6666815106222" },
  ];
  const dates = new Map<string, string>([["6666815106222", "2026-10-01T00:00:00.000Z"]]);
  attachPeriodDays(points, dates);
  assert.equal(points[1].days, undefined);
});
test("فاصلهٔ نامعتبر (منفی) نادیده می‌شود", () => {
  const points: ConsumptionPoint[] = [
    { period: "آبان ۱۴۰۵", consumptionKwh: 100, amount: 0, billId: "6666815106221" },
    { period: "مهر ۱۴۰۵", consumptionKwh: 200, amount: 0, billId: "6666815106222" },
  ];
  const dates = new Map<string, string>([
    ["6666815106221", "2026-11-01T00:00:00.000Z"],
    ["6666815106222", "2026-10-01T00:00:00.000Z"],
  ]);
  attachPeriodDays(points, dates);
  assert.equal(points[1].days, undefined);
});

/* ------------------------------------------------------------------ */
/* ۶) قرائت زنده (با پاسخ واقعی پیشخوان کمپ دیلم ذرت خشک کنی)           */
/* ------------------------------------------------------------------ */
console.log("۶) mapLastReadToLiveReading");
test("پاسخ واقعی پیشخوان → قرائت زندهٔ کامل", () => {
  /* پاسخ واقعی ثبت‌شده در تست ۱۴۰۵/۱۰/۰۶ */
  const live = mapLastReadToLiveReading("6666815106229", {
    bill_identifier: "6666815106229",
    last_read_date: "1405/09/01",
    normal: 1433,
    peak: 504,
    low: 887,
    counter_type: 1,
    customer_name: "واحدکشاورزي شهيددکتربهشتي ",
    customer_family: "",
    serial_number: "11040412558979",
    adjustment_factor: 60,
    digit_number: 6,
    days: 36,
    avg_cost: 0,
  });
  assert.equal(live.billIdentifier, "6666815106229");
  assert.equal(live.registerTotal, 2824);
  assert.equal(live.registers.normal, 1433);
  assert.equal(live.registers.peak, 504);
  assert.equal(live.registers.low, 887);
  assert.equal(live.adjustmentFactor, 60);
  assert.equal(live.days, 36);
  assert.equal(live.lastReadDate, "1405/09/01");
  assert.ok(live.lastReadIso);
  assert.equal(live.serialNumber, "11040412558979");
  assert.ok((live.customerName ?? "").includes("بهشتي"));
});
test("مصرف پس از قرائت = اختلاف شمارنده × ضریب", () => {
  /* سناریو: قرائت قبض = 2790، قرائت زنده = 2824، ضریب ۶۰ */
  const live = mapLastReadToLiveReading("6666815106229", {
    bill_identifier: "6666815106229",
    normal: 1433,
    peak: 504,
    low: 887,
    adjustment_factor: 60,
  });
  const billRegisterSum = 2790;
  const diff = Math.round((live.registerTotal - billRegisterSum) * 100) / 100;
  const consumptionAfter = Math.round(diff * (live.adjustmentFactor ?? 1) * 100) / 100;
  assert.equal(diff, 34);
  assert.equal(consumptionAfter, 2040);
});
test("میانگین روزانهٔ دورهٔ جاری = مصرف ÷ روز", () => {
  const consumption = 9720;
  const days = 36;
  assert.equal(Math.round((consumption / days) * 10) / 10, 270);
});
test("کنتور اعشاری (کمپ بی سی با ضریب ۶۰)", () => {
  const live = mapLastReadToLiveReading("6666854206222", {
    bill_identifier: "6666854206222",
    last_read_date: "1405/10/01",
    normal: 230.17,
    peak: 20.217,
    low: 71.521,
    adjustment_factor: 60,
    days: 6,
    digit_number: 6,
  });
  assert.equal(live.registerTotal, 321.91);
  assert.equal(live.days, 6);
});

/* ------------------------------------------------------------------ */
/* ۷) اعتبارسنجی شناسه‌های واقعی کاربر                                  */
/* ------------------------------------------------------------------ */
console.log("۷) شناسه‌های واقعی");
test("شناسه‌های داده‌شدهٔ کاربر معتبرند", () => {
  for (const id of ["6666854206222", "6666815106229", "6666815406222", "6666816506220"]) {
    const validation = validateIdentifier(id);
    assert.ok(validation.ok, id);
    assert.equal(validation.ok ? validation.value : "", id);
  }
});
test("شناسهٔ ۱۴ رقمی اشتباه تایپی هم نرمال می‌شود", () => {
  const validation = validateIdentifier("66668154062222");
  assert.ok(validation.ok); // طول ۱۴ در محدودهٔ مجاز
  assert.equal(normalizeIdentifier("  ۶۶۶۶۸۱۵۴۰۶۲۲۲۲ "), "66668154062222");
});

/* ------------------------------------------------------------------ */
/* ۸) pickPositiveNumber                                                */
/* ------------------------------------------------------------------ */
console.log("۸) pickPositiveNumber");
test("نخستین مقدار مثبت برمی‌گردد", () => {
  assert.equal(pickPositiveNumber(0, undefined, 500, 700), 500);
  assert.equal(pickPositiveNumber(123), 123);
  assert.equal(pickPositiveNumber(0, null, undefined), 0);
});

/* ------------------------------------------------------------------ */
console.log("");
console.log(`نتیجه: ${passed} موفق، ${failed} ناموفق`);
process.exit(failed > 0 ? 1 : 0);
