"use client";

/**
 * 页脚
 * ====
 *
 * 两行：一行版权，一行**数据来源致谢**。
 *
 * 致谢不是可选的客气话 —— 轨迹与点位来自 OpenStreetMap，ODbL 许可**要求署名**；
 * 地形高程来自 Open-Meteo（CC-BY）同样要求。这不是装饰，是使用这些数据的条件。
 *
 * ── 为什么有两个变体 ──
 *
 * `full`  常规页面（落地页 / 规划 / 对比）：两行，左版权右来源。
 *
 * `bar`   工作台专用：单行、更矮。
 *         工作台是 `h-screen` + `overflow-hidden` 的双栏布局，
 *         而且**用户最可能在那里截图分享一条路线的判定结果** ——
 *         页脚要是藏在右栏滚动内容的底部，截图里就永远看不到它，
 *         而那恰恰是最需要带上域名和署名的场景。所以做成常驻的底栏。
 *
 * 客户端组件的理由与 SiteHeader 相同：文案要跟着 `LocaleProvider` 的语言走。
 */

import Link from "next/link";

import { useCopy, useHref, useLocale } from "@/i18n/client";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/i18n/config";
import { copy } from "@/i18n/copy";

const COPY = copy({
  zh: {
    rights: "保留所有权利",
    about: "关于 hikeer",
    contact: "联系方式",
    aboutShort: "关于",
    contactShort: "联系方式",
    credit:
      "轨迹与点位 © OpenStreetMap contributors（ODbL）或官方开放数据（香港渔护署 / CSDI，逐条标注） · 地形高程 © Open-Meteo / Copernicus DEM",
    basemapBefore: "底图 © OpenTopoMap（",
    basemapAfter: "）· 地图数据 © OpenStreetMap contributors",
    machineNote: "英文版由机器翻译，中文原文为准。",
    machineLink: "查看中文版",
  },
  en: {
    rights: "All rights reserved",
    about: "About hikeer",
    contact: "Contact",
    aboutShort: "About",
    contactShort: "Contact",
    credit:
      "Tracks & waypoints © OpenStreetMap contributors (ODbL) or official open data (HK AFCD / CSDI, itemized per route) · Elevation © Open-Meteo / Copernicus DEM",
    basemapBefore: "Basemap © OpenTopoMap (",
    basemapAfter: ") · Map data © OpenStreetMap contributors",
    machineNote: "This English edition is machine-translated. The Chinese original prevails.",
    machineLink: "Read the Chinese original",
  },
});

export function SiteFooter({ variant = "full" }: { variant?: "full" | "bar" }) {
  const t = useCopy(COPY);
  const href = useHref();
  const locale = useLocale();
  // 机器翻译披露里的「回中文原文」只对英文页有意义，所以直接指向首页中文版
  const zhHomeHref = "/";
  const year = new Date().getFullYear();

  /*
    许可证名「CC-BY-SA」里的连字符是 CSS 允许的断行点，页脚在 1280px 宽时会被
    劈成 "CC-" / "BY-SA）" 两行。用 nowrap 包住这段让换行落在括号前，
    文字本身保持 ASCII —— 有人要复制署名时不会被不可见字符坑到。
  */
  const basemap = (
    <>
      {t("basemapBefore")}
      <span className="whitespace-nowrap">CC-BY-SA</span>
      {t("basemapAfter")}
    </>
  );

  if (variant === "bar") {
    return (
      <footer className="shrink-0 border-t border-line bg-card px-5 safe-bottom-tight pt-1.5">
        <div className="flex items-center justify-between gap-4 text-ann text-ink-faint">
          <p className="shrink-0">
            © {year}{" "}
            <a
              href="https://hikeer.vip"
              className="font-medium text-ink-soft transition hover:text-brand"
            >
              hikeer.vip
            </a>
            {" · "}
            <Link href={href("/about")} className="transition hover:text-brand">
              {t("aboutShort")}
            </Link>
            {" · "}
            <Link href={href("/contact")} className="transition hover:text-brand">
              {t("contactShort")}
            </Link>
          </p>
          <p className="truncate text-right">
            {t("credit")} · {basemap}
          </p>
        </div>
      </footer>
    );
  }

  /*
    ── 为什么是「左一栏 / 右一栏」而不是三栏并排 ──
    三栏时中间那对链接（About / Contact）自己占一栏，英文版的署名又长到必须换行，
    于是三块各按自己的行高居中：版权落在第一行、署名从第二行开始，
    窄一点的窗口里看起来就是两行字挤在一起。改成两栏、按基线对齐、
    署名限宽右对齐 —— 换行只发生在它自己那一栏里，不会和左边那行错位。
  */
  return (
    <footer className="border-t border-line/60 px-5 safe-bottom pt-4 sm:px-8">
      <div className="mx-auto flex max-w-[1320px] flex-col items-center gap-1.5 text-center text-ann leading-relaxed text-ink-faint sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:text-left">
        <p className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span>
            © {year}{" "}
            <a
              href="https://hikeer.vip"
              className="font-medium text-ink-soft transition hover:text-brand"
            >
              hikeer.vip
            </a>{" "}
            · {t("rights")}
          </span>
          <Link href={href("/about")} className="transition hover:text-brand">
            {t("about")}
          </Link>
          <Link href={href("/contact")} className="transition hover:text-brand">
            {t("contact")}
          </Link>
        </p>
        <p className="sm:max-w-[64%] sm:text-right">
          {t("credit")} · {basemap}
        </p>
        {locale === "en" && (
          /*
            这段原来是压在页面最顶部的横幅（MachineNotice）。挪到页脚的理由：
            它需要被读到、但不该挡住首屏——首屏该说的是「这个站能帮你决定什么」。
            留一个明确的「回中文原文」出口，披露义务仍然成立。
          */
          <p className="w-full text-ann text-ink-faint sm:text-right">
            {t("machineNote")}{" "}
            <Link
              href={zhHomeHref}
              onClick={() => {
                /*
                  只改 href 不够：中间件按 cookie 决定语言，
                  英文用户点进来还会被 301 回 /en。这里先记住中文选择。
                */
                document.cookie = `${LOCALE_COOKIE}=zh; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
              }}
              className="font-medium text-brand transition hover:underline"
            >
              {t("machineLink")}
            </Link>
          </p>
        )}
      </div>
    </footer>
  );
}
