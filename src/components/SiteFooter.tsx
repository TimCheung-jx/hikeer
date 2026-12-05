"use client";

/**
 * 页脚 v3
 * =======
 *
 * `full` 常规页面（落地页 / 规划 / 对比）：清晰双栏结构 + 数据致谢
 * `bar`  工作台常驻底栏：单行紧凑，确保截图分享时始终带域名与数据署名
 */

import Link from "next/link";

import { MountainIcon } from "@/components/Icons";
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
  const zhHomeHref = "/";
  const year = new Date().getFullYear();

  const basemap = (
    <>
      {t("basemapBefore")}
      <span className="whitespace-nowrap">CC-BY-SA</span>
      {t("basemapAfter")}
    </>
  );

  if (variant === "bar") {
    return (
      <footer className="shrink-0 border-t border-line bg-card/95 px-5 safe-bottom-tight pt-1.5">
        <div className="flex items-center justify-between gap-4 text-ann text-ink-faint">
          <p className="flex shrink-0 items-center gap-2">
            <MountainIcon className="size-3.5 text-brand" />
            <span>
              © {year}{" "}
              <a
                href="https://hikeer.vip"
                className="font-semibold text-ink-soft transition hover:text-brand"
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
            </span>
          </p>
          <p className="truncate text-right">
            {t("credit")} · {basemap}
          </p>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-line/80 bg-paper-deep/55 px-5 safe-bottom pt-6 sm:px-8">
      <div className="mx-auto flex max-w-[1360px] flex-col items-center gap-2 text-center text-ann leading-relaxed text-ink-faint sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:text-left">
        <p className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <MountainIcon className="size-3.5 text-brand" />
            <span>
              © {year}{" "}
              <a
                href="https://hikeer.vip"
                className="font-semibold text-ink-soft transition hover:text-brand"
              >
                hikeer.vip
              </a>{" "}
              · {t("rights")}
            </span>
          </span>
          <Link href={href("/about")} className="font-medium text-ink-soft transition hover:text-brand">
            {t("about")}
          </Link>
          <Link href={href("/contact")} className="font-medium text-ink-soft transition hover:text-brand">
            {t("contact")}
          </Link>
        </p>
        <p className="sm:max-w-[64%] sm:text-right">
          {t("credit")} · {basemap}
        </p>
        {locale === "en" && (
          <p className="w-full text-ann text-ink-faint sm:text-right">
            {t("machineNote")}{" "}
            <Link
              href={zhHomeHref}
              onClick={() => {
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
