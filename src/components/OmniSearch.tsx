import type { ReactNode } from "react";

/**
 * 统一搜索容器（规范 §3.3）
 * ========================
 *
 * 首页只问一件事：**去哪条路线**。
 *
 * ── 为什么去掉了「什么时候去」──
 *
 * 原来这里并排放着「去哪里」和「什么时候去」，理由是"这两件事在用户脑子里
 * 本来就是一句话"。但实际用下来，用户在首页的动作是**找路线**，不是定行程：
 * 他还没决定去哪条线，问"什么时候去"没有意义 —— 时间是对**具体路线**才有
 * 意义的条件（同一天，雨崩能走、冈仁波齐可能封山）。
 *
 * 所以时间挪到它真正起作用的地方：路线详情页 / 列表页的日期控件。
 * 首页少一个字段，也就少一次让人犹豫的机会。
 *
 * ── 顺带的变化：这里不再是客户端组件 ──
 *
 * 原来自绘日期显示需要一个 `useState`，所以整棵树被拉进了客户端边界。
 * 字段删掉后没有任何状态了，组件回到服务端渲染。
 *
 * ⚠ 曾经的坑记在这里，免得以后又想加日期：原生 `<input type="date">` 的
 * 占位符跟随**浏览器语言**，系统是英文时显示 `mm/dd/yyyy`，在中文界面里很突兀；
 * 而且日期显示**不能用 `new Date()`** —— 跨时区会把「10月20日」显示成「10月19日」。
 */

interface Props {
  /** 默认关键词。从 URL 回填 */
  defaultQuery?: string;
  /** 保留其它查询参数（筛选等），提交时不丢 */
  preserved?: Record<string, string | string[] | undefined>;
  /** 右侧附加内容，目前没用上，留给以后加"按日期筛"之类的入口 */
  extra?: ReactNode;
}

export function OmniSearch({ defaultQuery = "", preserved = {}, extra }: Props) {
  return (
    <form
      action="/"
      method="get"
      className="w-full"
      role="search"
      aria-label="搜索徒步路线"
    >
      {/* 保留其它筛选参数，别让搜索把人已经选好的条件清掉 */}
      {Object.entries(preserved)
        .filter(([k]) => k !== "q" && k !== "start" && k !== "open" && k !== "browse")
        .flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v])
            .filter((x): x is string => typeof x === "string" && x !== "")
            .map((x, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={x} />),
        )}

      <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-[0_1px_3px_rgba(15,23,42,0.06),0_18px_40px_-24px_rgba(15,23,42,0.28)] transition focus-within:border-brand/40 focus-within:shadow-[0_1px_3px_rgba(15,23,42,0.06),0_18px_44px_-22px_rgba(37,99,235,0.32)] sm:flex-row sm:items-stretch sm:rounded-full">
        {/* 去哪里 */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5 px-5 py-3.5">
          <span className="shrink-0 text-[15px] text-ink-faint" aria-hidden>
            ⌕
          </span>
          <label className="min-w-0 flex-1">
            <span className="mb-0.5 block text-[11px] font-medium text-ink-faint">去哪里</span>
            <input
              type="search"
              name="q"
              autoFocus
              defaultValue={defaultQuery}
              placeholder="路线名或地区，例如「雨崩」「川西」"
              className="w-full bg-transparent text-[15px] text-ink placeholder:text-ink-faint/70 focus:outline-none"
            />
          </label>
        </div>

        {extra}

        <div className="p-2 sm:flex sm:items-center">
          <button
            type="submit"
            className="w-full shrink-0 rounded-xl bg-brand px-6 py-3 text-[14px] font-semibold text-white transition hover:bg-brand/90 sm:w-auto sm:rounded-full sm:py-2.5"
          >
            查询
          </button>
        </div>
      </div>
    </form>
  );
}
