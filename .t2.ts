/** آزمون عملی استخراج مبلغ و مصرف از پاسخ‌های واقعی/شبیه واقعی سرویس برق من */
import {
  decodeAmountRialFromPaymentId,
  extractConsumptionKwh,
  extractDemandKw,
  iranBillCheckDigit,
  mapSaapaBillToSnapshot,
} from "../kontor/src/lib/electricity/saapa-shared";

let pass = 0;
let fail = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK  " : "FAIL"} ${name} → ${JSON.stringify(actual)}${ok ? "" : ` (expected ${JSON.stringify(expected)})`}`);
  ok ? pass++ : fail++;
}

/* ─── ۱) رقم کنترل شناسه‌های واقعی کاربر ─── */
check("checkDigit 666685420622(2)", iranBillCheckDigit("666685420622"), 2);
check("checkDigit 666681510622(9)", iranBillCheckDigit("666681510622"), 9);
check("checkDigit 666681650622(0)", iranBillCheckDigit("666681650622"), 0);

/* ─── ۲) رمزگشایی مبلغ از شناسه پرداخت ─── */
// قبض ۱۳۲٬۰۰۰ ریالی — دوره ۰۵ سال ۱۴۰۴ — با شناسه قبض واقعی کاربر
const payId132 = buildPayId("132", 4, "05", "6666854206222");
check("decode payment-id amount (132000 rial)", decodeAmountRialFromPaymentId(payId132, "6666854206222"), 132000);
check("decode rejects wrong check digit", decodeAmountRialFromPaymentId(payId132.slice(0, -1) + "5", "6666854206222"), 0);
check("decode rejects wrong bill id", decodeAmountRialFromPaymentId(payId132, "1111111111111"), 0);
// قبض ۱۲٬۴۵۰٬۰۰۰ ریالی (۱٬۲۴۵٬۰۰۰ تومان) — کد مبلغ ۸ رقمی؟ 12450
const payIdBig = buildPayId("12450", 4, "11", "6666815106229");
check("decode big amount (12,450,000 rial)", decodeAmountRialFromPaymentId(payIdBig, "6666815106229"), 12450000);

function buildPayId(amountCode: string, yearCode: number, term: string, billId: string): string {
  const body = `${amountCode}${yearCode}${term}`;
  const c1 = iranBillCheckDigit(body);
  const combined = `${billId}${body}${c1}`;
  const c2 = iranBillCheckDigit(combined);
  return `${body}${c1}${c2}`;
}

/* ─── ۳) نگاشت پاسخ کامل GetPowerBillData (قبض بدهکار با مبلغ و مصرف) ─── */
const debtorBill = {
  ispaid: false,
  co_code: 8,
  company_name: "توزیع برق منطقه‌ای",
  Phase: 3,
  amper: 25,
  customer_name: "شرکت کشاورزی",
  serial_number: "11040512576030",
  total_bill_debt: "5,340,000", // ریال — به‌صورت رشته با جداکننده
  payment_identifier: 0,
  payment_dead_line: "1405/10/15",
  total_use: 3120,
  last_read_date: "1405/10/01",
  last_read_date_gregorian: "2026-12-22",
  active_normaltime_reading: 230.17,
  active_peaktime_reading: 20.217,
  active_low_time_reading: 71.521,
};
const debtor = mapSaapaBillToSnapshot({
  billIdentifier: "6666854206222",
  powerBill: debtorBill as never,
  identifierType: "bill",
  identifier: "6666854206222",
});
check("debtor debtAmount (toman)", debtor.debtAmount, 534000);
check("debtor consumption", debtor.consumptionKwh, 3120);
check("debtor billStatus", debtor.billStatus, "unpaid");
check("debtor period", debtor.periodLabel, "دی ۱۴۰۵");

/* ─── ۴) قبض پرداخت‌شده بدون فیلد مبلغ — فقط شناسه پرداخت ─── */
const paidPayId = buildPayId("8765", 3, "07", "6666815106229"); // ۸٬۷۶۵٬۰۰۰ ریال
const paidBill = {
  ispaid: true,
  serial_number: "11040512576031",
  payment_identifier: paidPayId,
  total_use: 1840,
  last_read_date: "1404/07/12",
  active_normaltime_reading: 150,
  active_low_time_reading: 10,
};
const paid = mapSaapaBillToSnapshot({
  billIdentifier: "6666815106229",
  powerBill: paidBill as never,
  billListItem: { bill_identifier: "6666815106229", is_paid: true, debt: 0 },
  identifierType: "bill",
  identifier: "6666815106229",
});
check("paid billStatus", paid.billStatus, "paid");
check("paid amount decoded from payment id (toman)", paid.paidAmount, 876500);
check("paid consumption", paid.consumptionKwh, 1840);

/* ─── ۵) قبض بدون total_use — استخراج از فیلد جایگزین ─── */
const altBill = {
  ispaid: false,
  total_bill_debt: 1000000,
  consumption_kwh: 2222,
  last_read_date: "1405/09/01",
};
check("alt consumption field", extractConsumptionKwh(altBill), 2222);

/* ─── ۶) قبض بدون هیچ فیلد مبلغ — مبلغ از کش فهرست قبض ─── */
const cacheDebt = mapSaapaBillToSnapshot({
  billIdentifier: "6666816506220",
  powerBill: { ispaid: false, total_use: 990, last_read_date: "1405/08/20" } as never,
  billListItem: { bill_identifier: "6666816506220", debt: 2500000, is_paid: false },
  identifierType: "bill",
  identifier: "6666816506220",
});
check("cache debt fallback (toman)", cacheDebt.debtAmount, 250000);
check("cache debt consumption", cacheDebt.consumptionKwh, 990);

/* ─── ۷) دیماند ─── */
check("demand extraction", extractDemandKw({ max_demand: "48.5" }), 48.5);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
