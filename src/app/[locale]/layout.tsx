import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";

import { FreshnessNotice } from "@/components/FreshnessNotice";
import { MachineNotice } from "@/components/MachineNotice";
import { ensureFresh, ingestStatus } from "@/lib/freshness";
import { palette } from "@/lib/palette";
import { LocaleProvider } from "@/i18n/client";
import { DEFAULT_LOCALE, HTML_LANG, isLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

import "../globals.css";

/**
 * 站点级文案（标题、描述）。
 *
 * 语言来自 URL 段 `[locale]`：`/zh/...` 或 `/en/...`。用户永远看不到 `/zh` ——
 * `src/middleware.ts` 会把不带前缀的请求重写到 `/zh/...`，把中文留在根路径，
 * 这样站内既有的分享链接、打印链接、外部引用全部不用改。
 */
export const SITE_COPY = copy({
  zh: {
    title: "hikeer · 徒步路线情报",
    description:
      "把散落在游记里的徒步情报，变成可筛选、可对比、可回溯出处的结构化数据。",
  },
  en: {
    title: "hikeer · Hiking Route Intelligence",
    description:
      "Scattered trip reports turned into structured data you can filter, compare, and trace back to its source.",
  },
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const t = pickCopy(locale, SITE_COPY);

  return {
    title: t("title"),
    description: t("description"),
    /*
     * iOS Safari 不读 manifest 的 display 字段，它看的是这几个 apple-* 标签。
     * 少了 `appleWebApp`，从主屏幕打开时**仍会带 Safari 的地址栏**，
     * 那就只是个书签，不是 App。
     *
     * ⚠ Next.js 的 `appleWebApp.capable` 实际输出的是**标准版**
     * `mobile-web-app-capable`，而 iOS 15.4 以下只认 `apple-mobile-web-app-capable`
     * —— 少了它，从主屏幕打开时仍会带 Safari 的地址栏。
     */
    /*
     * manifest 也按语言生成（见 `[locale]/manifest.webmanifest/route.ts`）：
     * 英文用户装出来的 App 名字、启动项文案都是英文。
     */
    manifest: `/${locale}/manifest.webmanifest`,
    other: {
      "apple-mobile-web-app-capable": "yes",
    },
    appleWebApp: {
      capable: true,
      title: "hikeer",
      statusBarStyle: "default",
    },
    /*
     * 手机号码不自动识别成链接。
     * 页面里有海拔、里程这类数字，iOS 有时会把它们变成拨号链接。
     */
    formatDetection: { telephone: false, date: false, address: false },
  };
}

export const viewport: Viewport = {
  /*
   * 移动端浏览器地址栏 / 状态栏的主色。
   * 取纸面色（palette.paper）而不是品牌蓝：页面主体是纸面，蓝只是交互色，
   * 涂成蓝会让状态栏和内容割裂；和 manifest 的 theme_color 保持同源。
   */
  themeColor: palette.paper,
  width: "device-width",
  initialScale: 1,
  /*
   * standalone 模式下铺满刘海屏。设成 cover 后要自己处理安全区，
   * 但我们的页面顶部是 header、底部是页脚，让它们延伸到边缘更好看；
   * 真正需要躲避的地方由各自的 padding 处理。
   */
  viewportFit: "cover",
};

export default async function LocaleLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const { locale: raw } = await params;
  /* 中间件保证只会出现 zh / en；但页面也可能被直接命中，所以兜底成 404。 */
  if (!isLocale(raw)) notFound();
  const locale = raw;

  /*
    ── 数据自动保鲜（v1.4）──

    放在 layout 而不是各个页面：这里能覆盖所有入口，以后新增页面也不会漏。
    "需要每个新页面记得加一行"的设计，迟早会漏掉一个。

    它做的是：比对 data/routes/*.json 的修改时间与索引里记录的时间，
    源数据更新了就自动重建索引。所以**改了 JSON 直接刷新页面即可**，
    不需要记得跑 pnpm ingest。

    同步调用是刻意的：fs.stat 与 node:sqlite 都是同步 API，数据量很小
    （104 个文件），异步化只会引入竞态。内部有防抖、并发保护与失败退避，
    且**永不抛异常** —— 源数据坏了也只是挂一条警告，不会让页面挂掉。
  */
  ensureFresh();
  const freshness = ingestStatus();

  return (
    <html lang={HTML_LANG[locale]}>
      <body className="bg-paper text-ink font-sans antialiased">
        <LocaleProvider locale={locale}>
          <FreshnessNotice status={freshness} locale={locale} />
          {locale === "en" ? <MachineNotice /> : null}
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
