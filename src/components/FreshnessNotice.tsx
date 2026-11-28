/**
 * 数据保鲜警告条
 * ==============
 *
 * **只在自动刷新失败时出现。** 成功是常态，常态不该占版面。
 *
 * 为什么要一条这么显眼的东西：
 *
 * 这个功能修的就是"改了数据忘了重建索引、页面看起来一切正常"。
 * 如果源数据写坏了而页面只是安静地显示旧内容，用户会以为
 * 自己看到的是最新数据 —— 那正是最糟的失败方式。
 *
 * 所以失败时宁可难看，也要让人立刻知道两件事：
 *   ① 现在看到的是**上一次成功构建的**数据
 *   ② 具体是哪里坏了
 */

import type { Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { shortDateTime } from "@/lib/display";
import type { IngestStatus } from "@/lib/freshness";

const COPY = copy({
  zh: {
    title: "⚠ 数据源有错误，索引没能重建",
    showing: "当前显示的是",
    showingFallback: "更早一次",
    showingTail: "成功构建的数据（{n} 条路线）。",
    hint: "修好 data/routes/*.json 后刷新页面即可，无需重启服务。",
    details: "查看错误详情",
  },
  en: {
    title: "⚠ Data source has errors — the index could not be rebuilt",
    showing: "You are seeing data from the last successful build",
    showingFallback: "an earlier build",
    showingTail: "({n} routes).",
    hint: "Fix data/routes/*.json and refresh the page — no restart needed.",
    details: "Show error details",
  },
});

export function FreshnessNotice({ status, locale }: { status: IngestStatus; locale: Locale }) {
  if (!status.error) return null;
  const t = pickCopy(locale, COPY);

  return (
    <div className="border-b border-warn/30 bg-warn-soft">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-baseline gap-x-2 gap-y-1 px-4 py-2.5 text-aux text-warn-ink">
        <span className="font-semibold">{t("title")}</span>
        <span>
          {t("showing")}
          <b className="font-medium">
            {status.indexedAt
              ? ` ${shortDateTime(status.indexedAt, locale)} `
              : ` ${t("showingFallback")} `}
          </b>
          {t("showingTail", { n: status.indexedRoutes ?? "?" })}
        </span>
        <span className="text-ink-soft">{t("hint")}</span>
      </div>

      {/*
        错误详情默认折叠：它通常很长（zod 会报出精确到字段路径的清单），
        展开会挤掉整屏。但要能展开 —— 不然用户不知道到底哪里坏了。
      */}
      <details className="mx-auto max-w-[1200px] px-4 pb-2.5">
        <summary className="cursor-pointer list-none text-aux font-medium text-warn-ink/90 transition hover:text-warn-ink [&::-webkit-details-marker]:hidden">
          {t("details")} <span aria-hidden>▾</span>
        </summary>
        <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-warn/20 bg-card px-3 py-2 font-mono text-ann text-ink-soft">
          {status.error}
        </pre>
      </details>
    </div>
  );
}
