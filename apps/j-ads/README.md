# J ADS Blocker — مسدودساز تبلیغ و ردیاب

**J ADS Blocker** یک مسدودساز کامل برای فایرفاکس است که **کل رفتار AdGuard AdBlocker** را با موتور موازی و اورجینالِ این پروژه ارائه می‌دهد — با ظاهر و تجربه‌ی خانواده **J Tools**.

> J ADS Blocker عضوی از خانواده **J Tools** است؛ به‌جای یک افزونه‌ی جامعِ سنگین، هر ابزار یک افزونه‌ی مستقل و کامل است.

## پشتیبانی کامل از سینتکس فیلتر

| قابلیت | نمونه |
| --- | --- |
| مسدودسازی شبکه + استثناها | `||ads.example.com^` / `@@||site.com^` |
| لنگرها، جداکننده، وایلدکارد، regex | `\|\|host\^path*`, `/banner\d+/` |
| انواع منبع | `$script, $image, $stylesheet, $xmlhttprequest, $subdocument, $media, $font, $websocket, $object, $ping, $other` |
| دامنه و طرف ثالث | `$domain=example.com\|~sub.example.com`, `$third-party / ~third-party / $1p / $3p` |
| اولویت‌ها | `$important`, `$badfilter`, `$all` |
| **Redirect به منابع بی‌اثر** | `$redirect=noopjs / nooptext / noopmp4-1s / 1x1.gif / google-ima3 / …` |
| **حذف پارامتر ردیابی** | `$removeparam=utm_source\|utm_medium` |
| **کوکی‌ها** | `$cookie=name` / `$cookie=name;maxAge=86400` |
| **حذف هدر** | `$removeheader=x-tracking / response:set-cookie` |
| **بازنویسی پاسخ** | `$replace=/old/new/` |
| **CSP** | `$csp=script-src 'none'` |
| متد و هدر درخواست | `$method=GET`, `$header=x-foo=bar` |
| پنجره‌های بازشو | `$popup` |
| استثناهای پنهان‌سازی | `$generichide / $elemhide / $specifichide / $jsinject / $document` |
| **پنهان‌سازی عنصر** | `##`, `#@#`, `#?#` (CSS توسعه‌یافته), `#@?#` |
| CSS توسعه‌یافته | `:has()`, `:contains()`, `:upward()`, `:matches-attr()`, `:matches-css()`, `:xpath()`, `:remove()`, `:style()` |
| **تزریق CSS** | `#$#css` و `#$?#selector { decls }` |
| **اسکریپلت‌ها (۴۰+ عدد)** | `set-constant`, `abort-on-property-read`, `prevent-fetch`, `set-cookie`, `trusted-click-element`, `remove-attr`, `json-prune`, `google-ima3`, … |
| فیلتر HTML | `$$script[tag-content="banner"]` |

## فهرست‌های فیلتر

- **۱۰ فهرست رسمی AdGuard به‌صورت آفلاین داخل بسته** (Base، Tracking Protection، Social Media، URL Tracking، Mobile Ads، Cookie Notices، Popups، Annoyances، Widgets، Search ads unblocking) — پیش‌فرض همان مجموعه‌ی AdGuard فعال است.
- **کاتالوگ کامل ۸۹ فهرست AdGuard** (به‌همراه EasyList، EasyPrivacy و **فهرست‌های فارسی: Persian Blocker و Adblock Persian**) با یک کلیک فعال می‌شوند.
- فهرست دلخواه با URL، ویرایشگر قوانین شخصی، و به‌روزرسانی خودکار روزانه.

## معماری

- ایندکس **توکنِ کمیاب** (الگوی uBlock Origin): فقط قوانین مرتبط با هر URL ارزیابی می‌شوند.
- کامپایل **تنبل** الگوهای regex + کش نتیجه → حافظه و CPU کم حتی با ۵۵۰ هزار قانون شبکه.
- پنهان‌سازی استاندارد به‌صورت **USER-origin CSS** (قوی‌تر از CSS خود صفحه)؛ CSS توسعه‌یافته با ارزیابی زمان اجرا و MutationObserver.
- اسکریپلت‌ها در **MAIN world** و در ابتدای بارگذاری سند تزریق می‌شوند؛ فقط از منابع مورد اعتماد (فهرست‌های رسمی + قوانین خودتان) — دقیقاً مثل AdGuard.
- بازنویسی پاسخ با `filterResponseData` برای `$replace` و قوانین `$$`.

## نصب (توسعه‌دهنده)

فایل `j-ads-1.0.0.xpi` را در فایرفاکس نصب کنید، یا از `about:debugging` پوشه‌ی `apps/j-ads` را موقتاً بارگذاری کنید.

## پروانه

کد افزونه تحت **MIT**. فهرست‌های AdGuard داخل بسته تحت **GPL-3.0** (به‌عنوان داده) و منابع redirect فایل‌های اورجینال این پروژه‌اند.
