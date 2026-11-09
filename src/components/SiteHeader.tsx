import Link from "next/link";

import { Logo } from "@/components/Logo";

/**
 * 全局导航
 * ========
 *
 * 规范 §3.1 把这一块定义为 "Global Navigation"，但之前四个页面各写各的顶栏 ——
 * 字号、间距、右侧按钮都不一样。抽成一个组件后，改一次就全站一致。
 *
 * ── 关于「快捷导航」里的链接 ──
 *
 * 规范举例是 `路线库 (15) | 实时封山监控 | 新手备考`，并标注为可选。
 * 这里**只放真实存在的入口**：后两个目前没有对应页面，
 * 挂一个点进去是 404 的链接，比不放更糟 —— 用户会以为功能坏了。
 */

interface Props {
  /** 路线总数，用于「路线库 (15)」里的计数 */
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
  return (
    <header
      className={`${sticky ? "sticky top-0 z-30" : ""} border-b border-line/60 bg-paper/88 backdrop-blur-md ${className ?? ""}`}
    >
      <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-5 py-3 sm:px-8">
        {/* 左：标识 + 定位标签 */}
        <div className="flex shrink-0 items-center gap-2.5">
          <Logo size="sm" />
          <span className="hidden rounded-full border border-line bg-card px-2 py-0.5 text-[11px] text-ink-faint sm:inline">
            徒步路线决策引擎
          </span>
        </div>

        {/* 中 */}
        <div className="min-w-0 flex-1">
          {center ?? (
            <nav className="flex items-center gap-1">
              <Link
                href="/?browse=1"
                className="rounded-full px-3 py-1.5 text-[13px] text-ink-soft transition hover:bg-card hover:text-ink"
              >
                路线库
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
              href="/plan"
              className="rounded-full border border-line bg-card px-3.5 py-1.5 text-[12.5px] font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
            >
              全年规划视图
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
