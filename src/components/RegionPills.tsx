import Link from "next/link";

import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import type { Facets } from "@/lib/facets";
import { REGION_GROUPS, regionGroupLabel, type RegionGroup } from "@/lib/schema";
import { clearHref, toggleHref, type SearchParams } from "@/lib/urls";

/**
 * 地区切换
 * ========
 *
 * 用分段控件（segmented control）而不是下拉框 —— 下拉框是表单，
 * 一眼看不到有哪些选项。地区是浏览的主入口，必须全部平铺可见。
 *
 * 「全部」不是一个特殊参数值，它就是"没有 region 参数"。
 * 所以它是清掉 region，而不是选一个叫"全部"的地区。
 */

const COPY = copy({
  zh: { regionAria: "地区", all: "全部" },
  en: { regionAria: "Region", all: "All" },
});

interface Props {
  sp: SearchParams;
  facets: Facets;
  /** 界面文案按语言走；页面从 params.locale 取 */
  locale: Locale;
}

export function RegionPills({ sp, facets, locale }: Props) {
  const t = pickCopy(locale, COPY);
  const raw = sp.region;
  const active = new Set(raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]);
  const isAll = active.size === 0;

  return (
    <nav className="flex flex-wrap items-center gap-1" aria-label={t("regionAria")}>
      <Link
        href={withLocale(locale, clearHref(sp, "region"))}
        className={pill(isAll)}
        aria-current={isAll ? "page" : undefined}
      >
        {t("all")}
        <Count n={facets.total} active={isAll} />
      </Link>

      {REGION_GROUPS.map((r) => {
        const on = active.has(r);
        const n = facets.regions[r as RegionGroup] ?? 0;

        /*
          数量为 0 且未选中 → **直接不渲染**。

          以前是渲染成灰色不可点，理由是"让人知道这个地区存在"。但 v2.0
          地区从 9 个扩到 14 个（加了日本/欧洲/大洋洲/南北美），
          7 条线撑起 13 个 pill，其中 3 个是 0 条 —— 一屏灰点比有用信息还多。

          而且灰点提供的信息量为零：用户不会因为看到"华东 0"就改变决策。
          隐藏反而让剩下的 pill 更密、更快扫到。
        */
        if (n === 0 && !on) return null;

        return (
          <Link
            key={r}
            href={withLocale(locale, toggleHref(sp, "region", r))}
            className={pill(on)}
            aria-pressed={on}
          >
            {regionGroupLabel(r as RegionGroup, locale)}
            <Count n={n} active={on} />
          </Link>
        );
      })}
    </nav>
  );
}

function pill(on: boolean, disabled = false): string {
  const base =
    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-body font-medium transition select-none";
  if (disabled) return `${base} cursor-not-allowed text-ink-faint/50`;
  if (on) return `${base} bg-ink text-white`;
  return `${base} text-ink-soft hover:bg-line-soft`;
}

function Count({ n, active }: { n: number; active: boolean }) {
  return (
    <span
      className={`font-mono text-ann tabular-nums ${active ? "text-white/60" : "text-ink-faint"}`}
    >
      {n}
    </span>
  );
}
