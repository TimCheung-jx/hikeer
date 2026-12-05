"use client";

/**
 * 全局导航 v3
 * ===========
 *
 * 支持两种形态：
 *   - `floating`（落地页）：Traced 风格居中毛玻璃浮岛导航，与大面积呼吸留白自然融合
 *   - 默认吸顶栏（列表 / 规划 / 对比）：全宽毛玻璃顶栏，承载搜索框与快捷动作
 */

import Link from "next/link";

import { ArrowUpRightIcon, CalendarIcon, CompassIcon } from "@/components/Icons";
import { LocaleSwitch } from "@/components/LocaleSwitch";
import { Logo } from "@/components/Logo";
import { useCopy, useHref } from "@/i18n/client";
import { copy } from "@/i18n/copy";

const COPY = copy({
  zh: {
    tagline: "徒步路线决策引擎",
    home: "hikeer 首页",
    routes: "路线库",
    plan: "全年规划",
  },
  en: {
    tagline: "Hiking route decision engine",
    home: "hikeer home",
    routes: "Routes",
    plan: "Year planner",
  },
});

interface Props {
  /** 路线总数，用于「路线库 (106)」里的计数 */
  routeCount: number;
  /** 吸顶。列表页需要，落地页不需要 */
  sticky?: boolean;
  /** 浮岛胶囊导航（落地页专用） */
  floating?: boolean;
  /** 中间区域的自定义内容。列表页要放搜索框，会覆盖默认的导航链接 */
  center?: React.ReactNode;
  /** 右侧追加的操作 */
  actions?: React.ReactNode;
  /** 是否显示「全年规划」入口 */
  showPlanCta?: boolean;
  className?: string;
}

export function SiteHeader({
  routeCount,
  sticky = false,
  floating = false,
  center,
  actions,
  showPlanCta = true,
  className,
}: Props) {
  const t = useCopy(COPY);
  const href = useHref();

  if (floating) {
    return (
      <header className={`relative z-30 px-3 safe-top sm:px-8 sm:pt-5 ${className ?? ""}`}>
        <div className="glass-surface mx-auto flex max-w-[1200px] items-center justify-between gap-2 rounded-full border border-line/80 px-3 py-1.5 shadow-float sm:gap-3 sm:px-5 sm:py-2">
          {/* 左：Logo + 细微状态点定位标 */}
          <div className="flex shrink-0 items-center gap-3">
            <Logo size="sm" href={href("/")} label={t("home")} className="h-[26px] w-auto sm:h-[30px]" />
            <span className="hidden items-center gap-1.5 rounded-full border border-line/80 bg-paper/90 px-2.5 py-0.5 text-ann font-medium text-ink-soft md:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-brand animate-pulse-soft" aria-hidden />
              {t("tagline")}
            </span>
          </div>

          {/* 中：精炼导航（移动端图标化紧凑显示） */}
          <nav className="flex items-center gap-1">
            <Link
              href={href("/?browse=1")}
              aria-label={t("routes")}
              className="group inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-body font-medium text-ink-soft transition-all duration-200 hover:bg-obsidian hover:text-card sm:px-3.5"
            >
              <CompassIcon className="size-4 text-brand transition-colors group-hover:text-sage sm:size-3.5" />
              <span className="hidden sm:inline">{t("routes")}</span>
              <span className="rounded-full bg-brand-soft px-1.5 py-0.5 font-mono text-ann font-semibold tabular-nums text-brand transition-colors group-hover:bg-obsidian-soft group-hover:text-sage">
                {routeCount}
              </span>
            </Link>
            {showPlanCta && (
              <Link
                href={href("/plan")}
                aria-label={t("plan")}
                className="group inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full p-2 text-body font-medium text-ink-soft transition-all duration-200 hover:bg-paper-deep hover:text-ink sm:px-3.5 sm:py-1.5"
              >
                <CalendarIcon className="size-4 text-blaze transition-colors sm:size-3.5 sm:text-ink-faint sm:group-hover:text-blaze" />
                <span className="hidden sm:inline">{t("plan")}</span>
                <ArrowUpRightIcon className="btn-arrow-cap hidden size-3 text-ink-faint group-hover:text-ink sm:inline" />
              </Link>
            )}
          </nav>

          {/* 右：动作 + 语言切换 */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {actions}
            <LocaleSwitch />
          </div>
        </div>
      </header>
    );
  }

  return (
    <header
      className={`${sticky ? "sticky top-0 z-30" : ""} glass-surface border-b border-line/75 ${className ?? ""}`}
    >
      <div className="mx-auto flex max-w-[1360px] items-center gap-2 px-3 pb-2.5 safe-top sm:gap-3 sm:px-8 sm:pb-3">
        {/* 左：标识 + 定位标签 */}
        <div className="flex shrink-0 items-center gap-2.5">
          <Logo size="sm" href={href("/")} label={t("home")} className="h-[24px] w-auto sm:h-[30px]" />
          <span className="hidden items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-0.5 text-ann font-medium text-ink-faint lg:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />
            {t("tagline")}
          </span>
        </div>

        {/* 中 */}
        <div className="min-w-0 flex-1">
          {center ?? (
            <nav className="hidden items-center gap-1 sm:flex">
              <Link
                href={href("/?browse=1")}
                className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-body font-medium text-ink-soft transition hover:bg-paper-deep hover:text-ink"
              >
                <CompassIcon className="size-3.5 text-brand" />
                <span>{t("routes")}</span>
                <span className="rounded-full bg-brand-soft px-1.5 py-0.5 font-mono text-ann font-semibold tabular-nums text-brand">
                  {routeCount}
                </span>
              </Link>
            </nav>
          )}
        </div>

        {/* 右 */}
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {showPlanCta && (
            <Link
              href={href("/plan")}
              className="group hidden items-center gap-1.5 rounded-full border border-line bg-card py-1 pl-3.5 pr-1.5 text-body font-medium text-ink shadow-card transition-all duration-200 hover:border-obsidian/25 hover:bg-obsidian hover:text-card sm:inline-flex"
            >
              <CalendarIcon className="size-3.5 text-brand transition-colors group-hover:text-sage" />
              <span>{t("plan")}</span>
              <span className="btn-arrow-cap inline-flex size-6 items-center justify-center rounded-full bg-paper-deep text-ink transition-colors group-hover:bg-blaze group-hover:text-card">
                <ArrowUpRightIcon className="size-3.5" />
              </span>
            </Link>
          )}
          <LocaleSwitch />
        </div>
      </div>
    </header>
  );
}
