import type { ReactNode } from "react";

/**
 * 状态标签
 * ========
 *
 * 「每日行程」「准入许可」「装备清单」三块都要用标签，但之前各写各的 ——
 * 字号在 10.5 / 11 / 11.5 / 12 之间飘，语义色也各叫各的名。
 * 抽成一个原语之后，三块的标签在同一个页面上看起来才是**同一种东西**。
 *
 * ── 语义色的约定（这套约定要在三块里一致）──
 *
 *   danger   不带会出事 / 一票否决     必须办的手续、禁入、全线最高点
 *   warn     要留意 / 要花时间准备     需手续、需预约、有风险
 *   ok       好消息                    免费、有客栈、已备齐
 *   brand    链接性 / 可操作           点击后会有事发生
 *   muted    中性事实                  里程、水源码、营地
 *   unknown  **我们不知道**            未核实 —— 必须与 muted 视觉上分得开，
 *                                      否则「未核实」会被当成「已确认的中性事实」
 */

export type TagTone = "danger" | "warn" | "ok" | "brand" | "muted" | "unknown";

const TONE: Record<TagTone, string> = {
  danger: "bg-danger-soft text-danger-ink",
  warn: "bg-warn-soft text-warn-ink",
  ok: "bg-ok-soft text-ok-ink",
  brand: "bg-brand-soft text-brand",
  muted: "bg-paper text-ink-soft",
  // 虚线边框是刻意的：它让「未核实」一眼区别于实心的中性标签
  unknown: "border border-dashed border-line text-ink-faint",
};

interface TagProps {
  tone?: TagTone;
  children: ReactNode;
  /** 悬停说明。标签本身很短，依据放在这里 */
  title?: string;
  /** 前缀符号，如 ✓ ⛔ ▣ */
  icon?: string;
  /** 更小的尺寸，用于密集行内 */
  dense?: boolean;
}

export function Tag({ tone = "muted", children, title, icon, dense = false }: TagProps) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full font-medium ${TONE[tone]} ${
        dense ? "px-1 py-0 text-ann" : "px-1.5 py-0.5 text-ann"
      }`}
    >
      {icon && <span aria-hidden>{icon}</span>}
      {children}
    </span>
  );
}

/** 一行标签。间距统一，避免每个调用点各写各的 gap */
export function TagRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}

/** 键值对：三块里的「办理地点 / 水源 / 里程」都用它，保证左侧标签栏对齐 */
export function Metric({
  label,
  value,
  /** 未核实时的呈现。传 null 的 value 会自动走这个分支 */
  strong = false,
  /**
   * 「未核实」的文案由调用方传入 —— 这个组件是共享的，不能自己写死一种语言。
   * 必传：漏传会在 typecheck 阶段报错，而不是悄悄回退到某一种语言。
   */
  emptyLabel,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  emptyLabel: string;
}) {
  const empty = value === null || value === undefined || value === "";
  return (
    <div className="min-w-0">
      <div className="text-ann tracking-wide text-ink-faint">{label}</div>
      <div
        className={`mt-0.5 truncate font-mono tabular-nums ${
          strong ? "text-sub font-semibold text-ink" : "text-body text-ink-soft"
        }`}
      >
        {empty ? <span className="font-sans italic text-ink-faint/80">{emptyLabel}</span> : value}
      </div>
    </div>
  );
}

/**
 * 折叠块
 * ======
 *
 * 三块里的「补充说明 / 详情 / 依据」都是同一个交互，之前每处都在手写
 * `<details><summary>` 加一堆隐藏默认箭头和 hover 的类。
 */
export function Disclosure({
  summary,
  children,
  className,
}: {
  summary: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={className}>
      <summary className="cursor-pointer list-none text-aux font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
        {summary} <span aria-hidden>▾</span>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
