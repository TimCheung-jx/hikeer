/**
 * 页面级 metadata 的中英双写
 * ==========================
 *
 * 每个页面都要给 search engine 两套信息：自己的标题/描述，以及
 * 「同一个页面的另一种语言在哪」（`alternates.languages`，即 hreflang）。
 * 少写一个页面，英文版就少一个能被 Google 收录成英文结果的入口。
 *
 * 所以统一走这个工具函数，把路径拼前缀的细节藏起来：
 *
 *   export async function generateMetadata({ params }) {
 *     const locale = await pageLocale(params);
 *     return pageMetadata({
 *       locale, path: "/about",
 *       title: { zh: "关于 hikeer", en: "About hikeer" },
 *       description: { zh: "…", en: "…" },
 *     });
 *   }
 */

import type { Metadata } from "next";

import { DEFAULT_LOCALE, isLocale, withLocale, type Locale } from "./config";

type Bilingual = Record<Locale, string>;

export function pageMetadata({
  locale,
  path,
  title,
  description,
  openGraph = true,
}: {
  locale: Locale;
  /** 去语言前缀的站内路径，如 `/about`、`/route/gr20-corsica`。 */
  path: string;
  title: Bilingual;
  description?: Bilingual;
  /** 是否附 Open Graph（分享到社交平台时的标题/描述）。 */
  openGraph?: boolean;
}): Metadata {
  const localizedTitle = title[locale] ?? title[DEFAULT_LOCALE];
  const localizedDescription = description
    ? (description[locale] ?? description[DEFAULT_LOCALE])
    : undefined;

  return {
    title: localizedTitle,
    description: localizedDescription,
    /*
     * canonical 指向「当前语言」的地址，而不是默认语言 ——
     * 否则 Google 会把英文页当成中文页的重复内容，英文结果永远不会出现。
     */
    alternates: {
      canonical: withLocale(locale, path),
      languages: {
        "zh-CN": withLocale("zh", path),
        en: withLocale("en", path),
        "x-default": withLocale("zh", path),
      },
    },
    ...(openGraph
      ? {
          openGraph: {
            title: localizedTitle,
            description: localizedDescription,
            url: withLocale(locale, path),
            locale: locale === "zh" ? "zh_CN" : "en_US",
            type: "article" as const,
          },
        }
      : {}),
  };
}

/**
 * 从页面 `params` 里取出已校验的 locale。
 *
 * 中间件保证只会出现 zh / en，但页面本身也要能独立成立（比如被直接命中，
 * 或者以后加了别的语言前缀）。非法值统一按默认语言处理，不抛异常。
 */
export async function pageLocale(params: Promise<{ locale: string }>): Promise<Locale> {
  const { locale } = await params;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}
