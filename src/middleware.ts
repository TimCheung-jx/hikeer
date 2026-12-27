/**
 * 语言路由
 * ========
 *
 * 页面文件都在 `src/app/[locale]/` 下，所以 Next 只认 `/zh/route/x` 与 `/en/route/x`。
 * 这个中间件负责一件用户看不见的事：**把不带前缀的请求重写到默认语言**。
 *
 *   请求 /route/gr20-corsica  → 内部重写 /zh/route/gr20-corsica  （浏览器地址不变）
 *   请求 /en/route/gr20-corsica → 直接放行（命中的就是 en）
 *
 * 于是中文永远留在根路径：站内既有的分享链接、打印链接、外部引用一个都不用改。
 *
 * 首次访问（没有 locale cookie）：按 `Accept-Language` 猜一次并记住结果；
 * 之后用户点过切换按钮，就按 cookie 里记的语言走（中文用户不会被反复丢去英文页）。
 */

import { NextResponse, type NextRequest } from "next/server";

import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  preferredLocale,
} from "@/i18n/config";

/** 非默认语言的前缀（目前只有 en）。加了新语言只需改 i18n/config.ts。 */
const PREFIXES = LOCALES.filter((locale) => locale !== DEFAULT_LOCALE);

/**
 * 静态文件直接放行。
 *
 * 不写这条的话 `/logo.png`、`/icons/icon-192.png`、`/manifest.webmanifest`
 * 会被重写成 `/zh/logo.png` 然后 404 —— 这类 bug 很隐蔽：页面能开，
 * 只是图标、清单、字体全挂。
 */
const PUBLIC_FILE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|txt|xml|webmanifest|json|gpx|css|js|mjs|map|woff2?|ttf)$/i;

function localeCookie(value: string) {
  return {
    name: LOCALE_COOKIE,
    value,
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax" as const,
  };
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  /* 接口、Next 内部资源、静态文件：与语言无关。 */
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname === "/favicon.ico" ||
    PUBLIC_FILE.test(pathname)
  ) {
    return NextResponse.next();
  }

  /*
   * 默认语言前缀是「隐性」的：`/zh` 并不是一个真实路由（真实路由是 `/` 重写后的
   * `/zh/...`），所以直接访问 `/zh`、`/zh/route/x` 会 404。这里把它们送回
   * 无前缀地址，而不是把 404 摆到用户面前。
   */
  if (pathname === `/${DEFAULT_LOCALE}` || pathname.startsWith(`/${DEFAULT_LOCALE}/`)) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice(DEFAULT_LOCALE.length + 1) || "/";
    return NextResponse.redirect(url);
  }

  /* 已经带语言前缀 → 直接放行。 */
  if (PREFIXES.some((locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`))) {
    return NextResponse.next();
  }

  const rest = pathname === "/" ? "" : pathname;
  const remembered = request.cookies.get(LOCALE_COOKIE)?.value;
  const preferred = remembered ?? preferredLocale(request.headers.get("accept-language"));

  /*
   * 记住的语言不是默认语言 → 301 到带前缀的地址。
   * 用 307 而不是 301：语言是可逆的选择，301 会被浏览器永久缓存，
   * 用户以后点「中文」可能还会被拽回英文页。
   */
  if (preferred !== DEFAULT_LOCALE && PREFIXES.includes(preferred as never)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${preferred}${rest}`;
    const response = NextResponse.redirect(url);
    if (!remembered) response.cookies.set(localeCookie(preferred));
    return response;
  }

  /* 默认语言：内部重写，地址栏保持无前缀。 */
  const url = request.nextUrl.clone();
  url.pathname = `/${DEFAULT_LOCALE}${rest}`;
  const response = NextResponse.rewrite(url);
  if (!remembered) response.cookies.set(localeCookie(DEFAULT_LOCALE));
  return response;
}

export const config = {
  /*
   * 排除 Next 的静态产物与图片优化端点：它们数量最多，全部放过中间件
   * 只为了两条正则的开销不值得。
   */
  matcher: ["/((?!_next/static|_next/image).*)"],
};
