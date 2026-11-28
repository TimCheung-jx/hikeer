import type { Locale } from "@/i18n/config";
import { copy, pickCopy, type Translator } from "@/i18n/copy";
import { shortDate, UNKNOWN } from "@/lib/display";
import type { Source } from "@/lib/schema";

const COPY = copy({
  zh: {
    expand: "展开其余 {n} 条来源",
    origin: "原文",
    fetched: "抓取",
  },
  en: {
    expand: "Show {n} more sources",
    origin: "Published",
    fetched: "Retrieved",
  },
});

/**
 * 来源与可信度
 * ============
 *
 * 这是整个产品可信度的落脚点，不是装饰。
 *
 * 每条来源必须能点回去看原文。抓取时间必须显示 —— 一条 2023 年抓的
 * "封山期"信息和今年抓的，价值完全不同，用户有权知道自己在看哪一个。
 *
 * 刻意把「抓取时间」和「原文发布时间」分开展示：
 * 前者是我们什么时候看到的，后者是信息本身有多旧。两个都会骗人，
 * 但骗的方式不一样。
 *
 * ── 折叠与排序 ──
 *
 * 一条线动辄二三十条来源，全铺开会把右栏淹没。所以默认只显示最新的若干条。
 *
 * **「最新」按 `publishedAt`（原文发布时间）排，不是 `fetchedAt`。**
 * 因为 `fetchedAt` 在同一批采集里是**完全相同的**（实测 15 条线的来源
 * 全部是 2026-10-05），按它排等于随机。
 *
 * 按发布时间倒序还带来一个有用的性质：**决定当前准入状态的那条公告自然排在最前**。
 * 冈仁波齐最新的一条正是「因暴雪临时闭园」（2026-09-28）——
 * 它比任何历史公告都更能回答"我现在能不能去"。
 *
 * ⚠ 没有 `publishedAt` 的排到最后，而不是当成"最新"或"最旧"。
 * 它们只是**时间未知**，不能替它们假设一个位置。
 */

/** 按原文发布时间倒序；时间未知的沉底，而不是猜一个位置 */
function byPublishedDesc(a: Source, b: Source): number {
  if (a.publishedAt === null && b.publishedAt === null) return 0;
  if (a.publishedAt === null) return 1;
  if (b.publishedAt === null) return -1;
  return b.publishedAt.localeCompare(a.publishedAt);
}

interface Props {
  sources: Source[];
  /** 语言：来源条目的「原文 / 抓取」标签和折叠文案都要按语言取 */
  locale: Locale;
  /**
   * 只显示最新的 N 条，其余折进"展开全部"。
   * 不传则全部显示（打印页等需要完整清单的场景）。
   */
  collapsedAfter?: number;
}

export function SourceList({ sources, locale, collapsedAfter }: Props) {
  const t = pickCopy(locale, COPY);
  const ordered = collapsedAfter === undefined ? sources : [...sources].sort(byPublishedDesc);
  const head = collapsedAfter === undefined ? ordered : ordered.slice(0, collapsedAfter);
  const rest = collapsedAfter === undefined ? [] : ordered.slice(collapsedAfter);

  return (
    <div className="space-y-2.5">
      <ul className="space-y-2.5">
        {head.map((s, i) => (
          <SourceItem key={`${s.url}-${i}`} source={s} t={t} />
        ))}
      </ul>

      {rest.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer list-none rounded-lg border border-dashed border-line px-3 py-2 text-center text-aux font-medium text-ink-faint transition hover:border-line hover:text-ink-soft [&::-webkit-details-marker]:hidden">
            {t("expand", { n: rest.length })}
            <span className="ml-1 inline-block transition group-open:rotate-180" aria-hidden>
              ▾
            </span>
          </summary>
          <ul className="mt-2.5 space-y-2.5">
            {rest.map((s, i) => (
              <SourceItem key={`${s.url}-rest-${i}`} source={s} t={t} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function SourceItem({
  source: s,
  t,
}: {
  source: Source;
  t: Translator;
}) {
  return (
    <li className="group">
      <a
        href={s.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block rounded-lg border border-line-soft px-3 py-2.5 transition hover:border-line hover:bg-paper"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="text-body font-medium leading-snug text-ink group-hover:text-brand">
            {s.title}
          </span>
          <span className="mt-0.5 shrink-0 text-ann text-ink-faint">↗</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ann text-ink-faint">
          <span className="rounded-md bg-paper px-1.5 py-0.5">{s.type}</span>
          <span>{s.site}</span>
          <span aria-hidden>·</span>
          <span>
            {t("origin")}{" "}
            <span className="font-mono tabular-nums">
              {s.publishedAt ? shortDate(s.publishedAt) : UNKNOWN}
            </span>
          </span>
          <span aria-hidden>·</span>
          <span>
            {t("fetched")}{" "}
            <span className="font-mono tabular-nums">{shortDate(s.fetchedAt)}</span>
          </span>
        </div>
      </a>
    </li>
  );
}
