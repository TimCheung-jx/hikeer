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

import { shortDateTime } from "@/lib/display";
import type { IngestStatus } from "@/lib/freshness";

export function FreshnessNotice({ status }: { status: IngestStatus }) {
  if (!status.error) return null;

  return (
    <div className="border-b border-warn/30 bg-warn-soft">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-baseline gap-x-2 gap-y-1 px-4 py-2.5 text-[12px] leading-relaxed text-warn">
        <span className="font-semibold">⚠ 数据源有错误，索引没能重建</span>
        <span>
          当前显示的是
          <b className="font-medium">
            {status.indexedAt ? ` ${shortDateTime(status.indexedAt)} ` : "更早一次"}
          </b>
          成功构建的数据（{status.indexedRoutes ?? "?"} 条路线）。
        </span>
        <span className="text-ink-soft">修好 data/routes/*.json 后刷新页面即可，无需重启服务。</span>
      </div>

      {/*
        错误详情默认折叠：它通常很长（zod 会报出精确到字段路径的清单），
        展开会挤掉整屏。但要能展开 —— 不然用户不知道到底哪里坏了。
      */}
      <details className="mx-auto max-w-[1200px] px-4 pb-2.5">
        <summary className="cursor-pointer list-none text-[11.5px] font-medium text-warn/90 transition hover:text-warn [&::-webkit-details-marker]:hidden">
          查看错误详情 <span aria-hidden>▾</span>
        </summary>
        <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-warn/20 bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-ink-soft">
          {status.error}
        </pre>
      </details>
    </div>
  );
}
