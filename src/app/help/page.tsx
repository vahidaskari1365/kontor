import Link from "next/link";
import {
  ArrowLeft,
  CloudUpload,
  FileSpreadsheet,
  HelpCircle,
  Info,
  KeyRound,
  ListChecks,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { DownloadTemplateButton } from "@/components/DownloadTemplateButton";

export const metadata = {
  title: "راهنمای استفاده | برقینو",
};

const STEPS = [
  {
    title: "شناسه‌ها را اضافه کنید",
    description:
      "شماره بدنه کنتور یا شناسه قبض را دسته‌ای در اکسل آماده کنید و در نرم‌افزار بارگذاری کنید، یا تک‌تک از بخش «افزودن کنتور» وارد کنید.",
    icon: FileSpreadsheet,
  },
  {
    title: "دکمه به‌روزرسانی را بزنید",
    description:
      "با زدن «به‌روزرسانی همه»، نرم‌افزار برای همه کنتورها بدهی، مصرف دوره جاری، وضعیت قبض و مهلت پرداخت را دریافت می‌کند.",
    icon: RefreshCw,
  },
  {
    title: "نتیجه را ببینید و خروجی بگیرید",
    description:
      "خلاصه مجموع بدهی، مصرف و قبض‌های معوق را ببینید و با یک کلیک گزارش کامل را به فایل اکسل بگیرید.",
    icon: ListChecks,
  },
];

const FAQ = [
  {
    question: "شماره بدنه کنتور و شناسه قبض چه تفاوتی دارند؟",
    answer:
      "شماره بدنه کنتور روی بدنه فیزیکی کنتور و شناسه قبض روی قبض برق چاپ می‌شود. هر دو معمولاً ۱۳ رقمی هستند. نرم‌افزار هر دو را می‌پذیرد و می‌توانید نوع شناسه را هنگام افزودن مشخص کنید.",
  },
  {
    question: "اطلاعات از کجا گرفته می‌شود و چه زمانی واقعی است؟",
    answer:
      "استعلام واقعی مستقیماً از سرویس سامانه «برق من» سازمان ساپا (https://uiapi2.saapa.ir) انجام می‌شود؛ همان سرویسی که وب‌اپ و اپلیکیشن رسمی برق من از آن استفاده می‌کند. مسیرها: ارسال و تأیید کد یک‌بارمصرف (/api/otp/sendCode و /api/otp/verifyCode)، فهرست قبوض حساب (/api/ebills/GetBills) و جزئیات هر قبض شامل بدهی، مصرف و مهلت پرداخت (/api/ebills/GetPowerBillData). چون این سامانه بدون احراز هویت، اطلاعات شخصی قبض را نمی‌دهد، باید در صفحه تنظیمات شماره موبایل خود را وارد و کد پیامک‌شده را تأیید کنید. تا زمانی که حساب متصل نشده باشد، هیچ داده واقعی نمایش داده نمی‌شود و حالت نمایشی نیز با برچسب «آزمایشی (ساختگی)» مشخص است.",
  },
  {
    question: "چطور بدون اتصال به برق من بفهمم چقدر بدهی دارم؟",
    answer:
      "شناسه قبض ۱۳ رقمی خود را (که روی قبض کاغذی یا پیامک قبض درج شده) در کارت «استعلام سریع» وارد کنید و نوع شناسه را روی «شناسه قبض» بگذارید. در این حالت نرم‌افزار بدون هیچ ورود یا اتصال حسابی، مستقیماً از سرویس برق من بدهی، مصرف دوره، مهلت پرداخت، شرکت توزیع و شناسه پرداخت را می‌گیرد. همین کار برای فهرست کنتورها هم انجام می‌شود: فایل اکسل ستون «شناسه قبض» را بارگذاری کنید و دکمه به‌روزرسانی را بزنید.",
  },
  {
    question: "اگر فقط شماره بدنه کنتور را داشته باشم چه کنم؟",
    answer:
      "تبدیل شماره بدنه کنتور به شناسه قبض در سامانه برق من نیازمند احراز هویت است؛ بدون ورود امکان‌پذیر نیست. سه راه دارید: شناسه قبض را از روی قبض/پیامک بردارید، در تهران عبارت «۳*شماره بدنه» را به ۵۰۰۰۴۰۱۲۱ پیامک کنید یا با ۱۵۲۱ تماس بگیرید، یا در صفحه تنظیمات حساب برق من را با شماره موبایل و کد پیامک متصل کنید تا نرم‌افزار خودش شماره بدنه را به شناسه قبض تبدیل کند.",
  },
  {
    question: "اگر استعلام واقعی خطا داد چه کنم؟",
    answer:
      "متن دقیق خطای سرویس ذخیره و در همان ردیف جدول نمایش داده می‌شود. خطاهای رایج: منقضی شدن نشست (باید دوباره با OTP وارد شوید)، پیدا نشدن شماره بدنه در قبوض حساب (شناسه قبض را وارد کنید یا قبوض را همگام‌سازی کنید) و عدم دسترسی شبکه به سرور برق من (این سرویس معمولاً فقط از داخل ایران پاسخ می‌دهد؛ آدرس سرویس را در تنظیمات به یک واسط داخل ایران تغییر دهید).",
  },
  {
    question: "چرا استعلام با شناسه قبض درست کار نمی‌کند؟ (خطای دسترسی شبکه)",
    answer:
      "سرویس برق من فقط از داخل ایران پاسخ می‌دهد و درخواست‌های سرورهای خارج از ایران (مثل ورسل) با خطای ۴۰۳ مسدود می‌شوند. نرم‌افزار سه مسیر خودکار دارد: ۱) مسیر مستقیم سرور؛ ۲) اگر فیلتر شد، استعلام به‌طور خودکار از «رله‌های عمومی ایرانی» عبور می‌کند (تونل رمزگذاری‌شدهٔ سرور-به-سرور؛ داده‌ها برای رله قابل خواندن نیستند)؛ ۳) اگر رله‌ها هم پاسخ ندادند، «پیشخوان ساپا» (درگاه جایگزین بدون فیلتر جغرافیایی) نام مشترک، شماره کنتور و قرائت واقعی را می‌دهد — فقط مبلغ بدهی و مهلت پرداخت در آن در دسترس نیست و این موضوع با اعلان زرد مشخص می‌شود. در همهٔ حالت‌ها هم می‌توانید VPN خارج از ایران را خاموش کنید، یا یک واسط/پروکسی داخل ایران در «تنظیمات ← آدرس سرویس» یا «پروکسی خروجی» ثبت کنید، یا از «ثبت دستی مبلغ و مصرف» استفاده کنید.",
  },
  {
    question: "چند کنتور را می‌توانم پایش کنم؟",
    answer:
      "در هر بارگذاری فایل اکسل حداکثر ۵۰۰۰ شناسه پذیرفته می‌شود و تعداد کل کنتورهای قابل پایش محدودیت مشخصی ندارد. استعلام‌ها دسته‌ای و با محدودیت همزمانی انجام می‌شود تا سرویس مقصد تحت فشار قرار نگیرد.",
  },
  {
    question: "اگر استعلام یک کنتور خطا بدهد چه اتفاقی می‌افتد؟",
    answer:
      "خطا به‌صورت جداگانه برای همان کنتور ذخیره و در جدول نمایش داده می‌شود؛ سایر کنتورها به‌درستی به‌روزرسانی می‌شوند. متن خطا را می‌بینید و می‌توانید دوباره تلاش کنید یا تنظیمات اتصال را بررسی کنید.",
  },
  {
    question: "اطلاعات قبلی از بین می‌رود؟",
    answer:
      "نه. هر استعلام یک نسخه (Snapshot) جدید در پایگاه‌داده محلی مرورگر شما ذخیره می‌کند و در صفحه جزئیات کنتور می‌توانید تاریخچه استعلام‌ها و روند مصرف ۶ دوره اخیر را ببینید.",
  },
];

export default function HelpPage() {
  return (
    <div className="space-y-5">
      <header className="surface overflow-hidden">
        <div className="hero-gradient relative px-5 py-6 text-white sm:px-7">
          <div className="hero-grid pointer-events-none absolute inset-0" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <span className="chip border border-white/20 bg-white/10 text-white/80">
                <HelpCircle className="size-3.5" />
                راهنمای گام‌به‌گام
              </span>
              <h1 className="m-0 mt-2 text-[1.5rem] font-extrabold sm:text-[1.8rem]">
                در سه مرحله، همه کنتورها را پایش کنید
              </h1>
              <p className="m-0 mt-2 max-w-2xl text-[0.82rem] leading-6 text-white/70">
                برقینو شناسه‌های برق شما را یک‌جا نگه می‌دارد و با یک کلیک بدهی و مصرف دوره جاری هر کنتور را
                از سامانه استعلام می‌کند. این صفحه همه چیزی است که برای شروع لازم دارید.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/" className="btn btn-ghost">
                رفتن به داشبورد
                <ArrowLeft className="size-4" />
              </Link>
              <DownloadTemplateButton />
            </div>
          </div>
        </div>
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <article key={step.title} className="surface p-4">
            <div className="flex items-center justify-between">
              <span className="grid size-10 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                <step.icon className="size-5" />
              </span>
              <span className="text-[1.7rem] font-extrabold text-slate-200">{index + 1}</span>
            </div>
            <h2 className="m-0 mt-3 text-[0.95rem] font-extrabold text-ink-900">{step.title}</h2>
            <p className="m-0 mt-1.5 text-[0.78rem] leading-6 text-slate-500">{step.description}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <section className="surface p-4 sm:p-5">
          <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
            <CloudUpload className="size-4.5 text-brand-600" />
            ساختار فایل اکسل
          </h2>
          <p className="m-0 mt-1 text-[0.78rem] leading-6 text-slate-500">
            فایل باید یک شیت داشته باشد (شیت اول خوانده می‌شود) و حداقل یکی از دو ستون شناسه را شامل شود.
            عنوان ستون‌ها به فارسی و انگلیسی، با یا بدون فاصله، تشخیص داده می‌شود.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="data-table min-w-[480px]">
              <thead>
                <tr>
                  <th>عنوان ستون</th>
                  <th>الزامی</th>
                  <th>توضیح</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold text-ink-900">شماره بدنه کنتور</td>
                  <td>یکی از دو ستون</td>
                  <td>۱۳ رقم چاپ‌شده روی بدنه کنتور</td>
                </tr>
                <tr>
                  <td className="font-semibold text-ink-900">شناسه قبض</td>
                  <td>یکی از دو ستون</td>
                  <td>شناسه درج‌شده روی قبض برق</td>
                </tr>
                <tr>
                  <td className="font-semibold text-ink-900">برچسب</td>
                  <td>اختیاری</td>
                  <td>نام دلخواه مثل «کنتور واحد ۳»</td>
                </tr>
                <tr>
                  <td className="font-semibold text-ink-900">گروه</td>
                  <td>اختیاری</td>
                  <td>دسته‌بندی مثل «ساختمان مرکزی»</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-[0.76rem] leading-6 text-sky-900">
            <p className="m-0 flex items-start gap-1.5">
              <Info className="mt-1 size-4 shrink-0" />
              شماره‌های تکراری به‌صورت خودکار حذف می‌شوند و ردیف‌های نامعتبر (حروف یا اعداد کوتاه) نادیده
              گرفته می‌شوند. اگر خانه‌های اکسل به‌صورت عددی ذخیره شده باشند، نرم‌افزار آن‌ها را به متن تبدیل
              می‌کند تا رقم‌ها از دست نروند. پیشنهاد می‌شود قالب را دانلود کنید.
            </p>
          </div>
          <div className="mt-3">
            <DownloadTemplateButton />
          </div>
        </section>

        <section className="surface p-4 sm:p-5">
          <h2 className="m-0 flex items-center gap-1.5 text-[1rem] font-extrabold text-ink-900">
            <Search className="size-4.5 text-brand-600" />
            استعلام دستی یک کنتور
          </h2>
          <p className="m-0 mt-1 text-[0.78rem] leading-6 text-slate-500">
            در بالای داشبورد، کارت «استعلام سریع» قرار دارد. نوع شناسه را انتخاب کنید، شماره را وارد کنید و
            دکمه استعلام را بزنید. نتیجه بلافاصله نمایش داده می‌شود و با یک کلیک می‌توانید آن را به فهرست
            پایش اضافه کنید.
          </p>
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <p className="m-0 text-[0.74rem] font-semibold text-slate-500">شماره نمونه برای آزمایش</p>
            <p className="num ltr m-0 mt-1 rounded-lg bg-white px-3 py-2 text-center text-[0.95rem] font-bold tracking-wider text-ink-900 ring-1 ring-slate-200">
              1819412638343
            </p>
          </div>
          <div className="mt-3 space-y-2 text-[0.76rem] leading-6 text-slate-600">
            <p className="m-0 flex items-start gap-1.5">
              <RefreshCw className="mt-1 size-3.5 shrink-0 text-brand-600" />
              «به‌روزرسانی همه» همه کنتورها را استعلام می‌کند؛ اگر چند ردیف را انتخاب کنید، فقط همان‌ها
              به‌روزرسانی می‌شوند. برای داده واقعی، حساب برق من باید متصل باشد.
            </p>
            <p className="m-0 flex items-start gap-1.5">
              <ShieldCheck className="mt-1 size-3.5 shrink-0 text-emerald-600" />
              اطلاعات هر استعلام به‌صورت تاریخچه ذخیره می‌شود؛ پس گزارش قبلی از بین نمی‌رود.
            </p>
            <p className="m-0 flex items-start gap-1.5">
              <KeyRound className="mt-1 size-3.5 shrink-0 text-amber-600" />
              برای داده واقعی نیازی به ورود نیست؛ با شناسه قبض استعلام بگیرید. اتصال حساب (اختیاری) فقط
              برای شماره بدنه کنتور و افزودن خودکار قبوض لازم است.
            </p>
          </div>
        </section>
      </div>

      <section className="surface p-4 sm:p-5">
        <h2 className="m-0 text-[1rem] font-extrabold text-ink-900">پرسش‌های پرتکرار</h2>
        <div className="mt-3 grid gap-2">
          {FAQ.map((item) => (
            <details
              key={item.question}
              className="group rounded-xl border border-slate-200 bg-white px-3.5 py-3 open:border-brand-200 open:bg-brand-50/40"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[0.84rem] font-bold text-ink-900">
                {item.question}
                <span className="text-slate-400 transition group-open:rotate-45">＋</span>
              </summary>
              <p className="m-0 mt-2 text-[0.78rem] leading-7 text-slate-600">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 sm:flex-row sm:items-center">
        <p className="m-0 text-[0.78rem] leading-6 text-amber-900">
          <strong className="font-extrabold">یادآوری مهم:</strong> برای مشاهده قبض در سامانه «برق من» باید
          مالک یا نماینده قانونی مشترک باشید. استفاده از این نرم‌افزار برای استعلام کنتورهای دیگران بدون
          مجوز، مجاز نیست.
        </p>
        <Link href="/settings" className="btn btn-dark shrink-0">
          <KeyRound className="size-4" />
          تنظیم اتصال
        </Link>
      </section>
    </div>
  );
}
