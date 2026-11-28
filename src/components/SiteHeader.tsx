"use client";

/**
 * 全局导航
 * ========
 *
 * 规范 §3.1 把这一块定义为 "Global Navigation"，但之前四个页面各写各的顶栏 ——
 * 字号、间距、右侧按钮都不一样。抽成一个组件后，改一次就全站一致。
 *
 * 是客户端组件：文案要跟着当前语言走（`useCopy`），而语言存在
 * `LocaleProvider` 这个 React context 里，只有客户端组件读得到。
 * 传进来的 `center` / `actions` 仍由页面（服务端）渲染后作为 children 传下来，
 * 这不会把页面变客户端 —— RSC 支持把服务端渲染好的元素交给客户端组件。
 *
 * ── 关于「快捷导航」里的链接 ──
 *
 * 规范举例是 `路线库 (15) | 实时封山监控 | 新手备考`，并标注为可选。
 * 这里**只放真实存在的入口**：后两个目前没有对应页面，
 * 挂一个点进去是 404 的链接，比不放更糟 —— 用户会以为功能坏了。
 */

import Link from "next/link";

import { LocaleSwitch } from "@/components/LocaleSwitch";
import { Logo } from "@/components/Logo";
import { useCopy, useHref } from "@/i18n/client";
import { copy } from "@/i18n/copy";

const COPY = copy({
  zh: {
    tagline: "徒步路线决策引擎",
    home: "hikeer 首页",
    routes: "路线库",
    plan: "全年规划视图",
  },
  en: {
    tagline: "Hiking route decision engine",
    home: "hikeer home",
    routes: "Routes",
    plan: "Year planner",
  },
});

interface Props {
  /** 路线总数，用于「路线库 (104)」里的计数 */
  routeCount: number;
  /** 吸顶。列表页需要，落地页不需要 */
  sticky?: boolean;
  /** 中间区域的自定义内容。列表页要放搜索框，会覆盖默认的导航链接 */
  center?: React.ReactNode;
  /** 右侧追加的操作。列表页要放"清除出发日"之类 */
  actions?: React.ReactNode;
  /** 是否显示「全年规划视图」。在规划页自身上它是多余的 */
  showPlanCta?: boolean;
  className?: string;
}

export function SiteHeader({
  routeCount,
  sticky = false,
  center,
  actions,
  showPlanCta = true,
  className,
}: Props) {
  const t = useCopy(COPY);
  const href = useHref();

  return (
    <header
      className={`${sticky ? "sticky top-0 z-30" : ""} border-b border-line/60 bg-paper/88 backdrop-blur-md ${className ?? ""}`}
    >
      {/* pt 走 safe-area：standalone 铺满刘海屏（layout 里 viewportFit=cover）时，
          状态栏压在顶栏上，Logo 会被时间挡掉半截。桌面上 env() 为 0，等价于原 py-3。 */}
      <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-5 pb-3 safe-top sm:px-8">
        {/* 左：标识 + 定位标签 */}
        <div className="flex shrink-0 items-center gap-2.5">
          {/* Logo 自带回首页的 <Link>（href 默认 "/"）。这里**不能再包一层**：
              那会渲染成 <a><a></a></a>，React 直接抛 hydration error。 */}
          <Logo size="sm" href={href("/")} label={t("home")} />
          <span className="hidden rounded-full border border-line bg-card px-2 py-0.5 text-ann text-ink-faint sm:inline">
            {t("tagline")}
          </span>
        </div>

        {/* 中 */}
        <div className="min-w-0 flex-1">
          {center ?? (
            <nav className="flex items-center gap-1">
              <Link
                href={href("/?browse=1")}
                className="rounded-full px-3 py-1.5 text-body text-ink-soft transition hover:bg-card hover:text-ink"
              >
                {t("routes")}
                <span className="ml-1 font-mono tabular-nums text-ink-faint">{routeCount}</span>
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
              className="hidden rounded-full border border-line bg-card px-3.5 py-1.5 text-body font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand sm:inline-flex"
            >
              {t("plan")}
            </Link>
          )}
          <LocaleSwitch />
        </div>
      </div>
    </header>
  );
}
