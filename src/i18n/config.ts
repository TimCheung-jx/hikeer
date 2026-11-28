// i18n-allow-bilingual：本文件是语言基础数据（LOCALE_LABEL 等），中文值就是要显示的母语名。
/**
 * 双语配置（中文 / 英文）
 * =====================
 *
 * 语言策略（决定 URL 形状，所以放在这里集中说明）：
 *
 *   中文  → 根路径            `/route/gr20-corsica`
 *   英文  → `/en` 前缀        `/en/route/gr20-corsica`
 *
 * 为什么中文不也加 `/zh` 前缀：站内已有大量分享/打印链接，
 * 加前缀意味着所有旧链接都要 301，多一跳、少一点信任。中文是默认语言，
 * 留在根路径；英文是新语言，从零开始，加前缀不影响任何人。
 *
 * 内部实现上，所有页面文件都在 `src/app/[locale]/` 下，所以 `zh` 的请求
 * 由 `src/middleware.ts` 重写（rewrite）到 `/zh/...` —— **用户看不到这个前缀**。
 * 这就是「两种语言、两套 URL、一套代码」的代价最小的做法。
 */

export const LOCALES = ["zh", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "zh";

/** `<html lang>` 的值。英文页面写 `en`，中文页面写 `zh-CN`（浏览器据此选字体）。 */
export const HTML_LANG: Record<Locale, string> = {
  zh: "zh-CN",
  en: "en",
};

/** 切换按钮上显示的当前语言名（用各自语言写自己，符合惯例）。 */
export const LOCALE_LABEL: Record<Locale, string> = {
  zh: "中文",
  en: "English",
};

/** 记住用户手动选择用的 cookie。没这个 cookie 才按浏览器语言自动选一次。 */
export const LOCALE_COOKIE = "hikeer_locale";

/** cookie 有效期：一年。用户不需要为「记住语言」反复操作。 */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: string | undefined | null): value is Locale {
  return value === "zh" || value === "en";
}

export function otherLocale(locale: Locale): Locale {
  return locale === "zh" ? "en" : "zh";
}

/** 给 `Intl.*` 用的 BCP 47 标签。 */
export function intlLocale(locale: Locale): string {
  return locale === "zh" ? "zh-CN" : "en-US";
}

/**
 * 站内链接加语言前缀。
 *
 *   withLocale("zh", "/plan") → "/plan"
 *   withLocale("en", "/plan") → "/en/plan"
 *
 * 只处理站内绝对路径；外链（http…）、锚点（#…）、空串原样返回。
 * 已经带前缀的路径不会重复加（防止组件套组件时加两次）。
 */
export function withLocale(locale: Locale, href: string): string {
  if (!href.startsWith("/")) return href;
  if (locale === DEFAULT_LOCALE) return href;
  if (href === `/${locale}` || href.startsWith(`/${locale}/`)) return href;
  return href === "/" ? `/${locale}` : `/${locale}${href}`;
}

/**
 * 从 pathname 里拆出 locale 与「去前缀的路径」。
 * `/en/route/x` → { locale: "en", path: "/route/x" }
 * `/route/x`    → { locale: "zh", path: "/route/x" }（中间件已按默认语言处理）
 */
export function splitLocale(pathname: string): { locale: Locale; path: string } {
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    if (pathname === `/${locale}`) return { locale, path: "/" };
    if (pathname.startsWith(`/${locale}/`)) {
      return { locale, path: pathname.slice(locale.length + 1) };
    }
  }
  return { locale: DEFAULT_LOCALE, path: pathname };
}

/**
 * 按 `Accept-Language` 猜一次语言，只用于**首次访问**（没有 cookie 时）。
 *
 * 只要浏览器把英文排在中文前面就算英文优先；解析失败一律回中文 ——
 * 猜错的代价是「看到中文」，对一个中文为主的站是可接受的默认值，
 * 反过来把中文用户丢到英文页则明显更糟。
 */
export function preferredLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const entries = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { tag: tag.toLowerCase(), q: q ? Number(q.split("=")[1]) : 1 };
    })
    .filter((e) => e.tag && !Number.isNaN(e.q))
    .sort((a, b) => b.q - a.q);
  for (const { tag } of entries) {
    if (tag.startsWith("zh")) return "zh";
    if (tag.startsWith("en")) return "en";
  }
  return DEFAULT_LOCALE;
}
