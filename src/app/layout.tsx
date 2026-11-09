import type { Metadata, Viewport } from "next";

import { FreshnessNotice } from "@/components/FreshnessNotice";
import { ensureFresh, ingestStatus } from "@/lib/freshness";

import "./globals.css";

export const metadata: Metadata = {
  title: "hikeer · 徒步路线情报",
  description:
    "把散落在游记里的徒步情报，变成可筛选、可对比、可回溯出处的结构化数据。",
  /*
   * iOS Safari 不读 manifest 的 display 字段，它看的是这几个 apple-* 标签。
   * 少了 `appleWebApp`，从主屏幕打开时**仍会带 Safari 的地址栏**，
   * 那就只是个书签，不是 App。
   */
  /*
   * ⚠ Next.js 的 `appleWebApp.capable` 实际输出的是**标准版**
   * `mobile-web-app-capable`，而 iOS 15.4 以下只认 `apple-mobile-web-app-capable`
   * —— 少了它，从主屏幕打开时仍会带 Safari 的地址栏。
   * 新版 iOS 会读 manifest 的 display 字段，但老设备不会，所以两个都写上。
   */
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

export const viewport: Viewport = {
  themeColor: "#f8fafc",
  width: "device-width",
  initialScale: 1,
  /*
   * standalone 模式下铺满刘海屏。设成 cover 后要自己处理安全区，
   * 但我们的页面顶部是 header、底部是页脚，让它们延伸到边缘更好看；
   * 真正需要躲避的地方由各自的 padding 处理。
   */
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  /*
    ── 数据自动保鲜（v1.4）──

    放在 layout 而不是各个页面：这里能覆盖所有入口，以后新增页面也不会漏。
    "需要每个新页面记得加一行"的设计，迟早会漏掉一个。

    它做的是：比对 data/routes/*.json 的修改时间与索引里记录的时间，
    源数据更新了就自动重建索引。所以**改了 JSON 直接刷新页面即可**，
    不需要记得跑 pnpm ingest。

    同步调用是刻意的：fs.stat 与 node:sqlite 都是同步 API，数据量很小
    （15 个文件），异步化只会引入竞态。内部有防抖、并发保护与失败退避，
    且**永不抛异常** —— 源数据坏了也只是挂一条警告，不会让页面挂掉。
  */
  ensureFresh();
  const freshness = ingestStatus();

  return (
    <html lang="zh-CN">
      <body className="bg-paper text-ink font-sans antialiased">
        <FreshnessNotice status={freshness} />
        {children}
      </body>
    </html>
  );
}
