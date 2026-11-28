import type { ReactNode } from "react";

import { SearchAutofocus } from "@/components/SearchAutofocus";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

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

const COPY = copy({
  zh: {
    formLabel: "搜索徒步路线",
    where: "去哪里",
    placeholder: "路线名或地区，例如雨崩、川西…",
    submit: "查询",
  },
  en: {
    formLabel: "Search hiking routes",
    where: "Destination",
    placeholder: "Route name or region, e.g. Yubeng or western Sichuan…",
    submit: "Search",
  },
});

interface Props {
  /** 默认关键词。从 URL 回填 */
  defaultQuery?: string;
  /** 保留其它查询参数（筛选等），提交时不丢 */
  preserved?: Record<string, string | string[] | undefined>;
  /** 右侧附加内容，目前没用上，留给以后加"按日期筛"之类的入口 */
  extra?: ReactNode;
  /** 站点语言：决定文案与表单提交到哪个语言前缀 */
  locale: Locale;
}

export function OmniSearch({ defaultQuery = "", preserved = {}, extra, locale }: Props) {
  const t = pickCopy(locale, COPY);

  return (
    <form
      action={withLocale(locale, "/")}
      method="get"
      className="w-full"
      role="search"
      aria-label={t("formLabel")}
    >
      <SearchAutofocus />
      {/* 保留其它筛选参数，别让搜索把人已经选好的条件清掉 */}
      {Object.entries(preserved)
        .filter(([k]) => k !== "q" && k !== "start" && k !== "open" && k !== "browse")
        .flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v])
            .filter((x): x is string => typeof x === "string" && x !== "")
            .map((x, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={x} />),
        )}

      {/*
        卡片形态：纸上一张白卡。

        阴影只用两档设计令牌（见 docs/设计令牌迁移-2026-11-25.md）：
        常态 `shadow-card`（1px 贴地，交代"它落在纸面上"），聚焦时抬到
        `shadow-card-lift`。以前这里是一串手写 rgba，各页面各写各的，
        同屏能出现六七种阴影。

        聚焦反馈走 container 的 focus-within 而不是 input 的 outline：
        输入框本身没有边框，`outline` 会画在一行字的紧外圈，很挤；
        给整张卡加一圈 4px 的品牌色光晕，视线落点跟点击目标一致。
      */}
      <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-card shadow-card transition-[border-color,box-shadow] duration-200 focus-within:border-brand/40 focus-within:shadow-card-lift focus-within:ring-4 focus-within:ring-brand/8 sm:flex-row sm:items-stretch sm:rounded-full">
        {/* 去哪里 */}
        <div className="flex min-w-0 flex-1 items-center gap-3 px-5 py-3">
          {/*
            放大镜从 `⌕` 文字字形换成内联 SVG。
            `⌕` 有没有、长什么样，取决于系统里装了什么字体：
            Windows 上会掉进 Segoe UI Symbol，笔画粗细和旁边的正文对不上。
          */}
          <svg
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden
            className="size-4 shrink-0 text-ink-faint"
          >
            <circle cx="8.75" cy="8.75" r="5.25" stroke="currentColor" strokeWidth="1.6" />
            <path
              d="m12.75 12.75 3.5 3.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <label className="min-w-0 flex-1">
            <span className="mb-0.5 block text-ann font-medium tracking-wide text-ink-faint">
              {t("where")}
            </span>
            <input
              type="search"
              name="q"
              defaultValue={defaultQuery}
              placeholder={t("placeholder")}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="w-full bg-transparent text-sub text-ink placeholder:text-ink-faint/75 focus:outline-none"
            />
          </label>
        </div>

        {extra}

        <div className="p-2 sm:flex sm:items-center">
          <button
            type="submit"
            className="min-h-11 w-full shrink-0 rounded-md bg-brand px-7 text-body font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-brand/90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:min-h-10 sm:w-auto sm:rounded-full"
          >
            {t("submit")}
          </button>
        </div>
      </div>
    </form>
  );
}
