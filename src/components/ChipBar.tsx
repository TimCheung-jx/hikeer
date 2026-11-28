import Link from "next/link";

import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import type { Facets } from "@/lib/facets";
import {
  ALTITUDE_STEPS,
  DAY_BUCKETS,
  NEED_CHIPS,
  monthsLabel,
  type AltitudeStep,
  type DayBucket,
  type NeedChip,
} from "@/lib/filter";
import { clearHref, setHref, toggleHref, type SearchParams } from "@/lib/urls";

/**
 * 快捷筛选 chip 行
 * ================
 *
 * 这是"反办公系统"设计的核心部件（见 docs/PRD.md §5.1）。
 *
 * 与表单的关键差别：
 *   - 没有「查询」按钮：点一下即时收敛。提交按钮是"表单感"的最大来源
 *   - 没有下拉框：选项平铺，一眼看全
 *   - 没有复选方框：用 chip 的选中态表示
 *   - 每个 chip 带命中数：点之前就知道会剩几条，为 0 的直接置灰
 *
 * 「我几月有假」用原生 <details> 做展开，不需要一行 JavaScript。
 */

const WEEK_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/**
 * chip 文案。`filter.ts` 只保留 key + 范围/阈值，展示文案在这里跟着语言走。
 */
const COPY = copy({
  zh: {
    daysShort: "3天以内",
    daysMid: "4-7天",
    daysLong: "8天以上",
    alt4000: "海拔 4000+",
    alt5000: "海拔 5000+",
    needGuide: "需向导",
    needPermit: "需边防证",
    needLightpack: "可轻装",
    monthPicker: "我几月有假",
    monthPrompt: "哪几个月能出发？",
    monthList: "{list}月",
    monthDead: "该月无可用路线",
    excludeBlocked: "排除去不了的",
    clear: "清除",
    noRoutes: "没有符合条件的路线",
  },
  en: {
    daysShort: "Up to 3 days",
    daysMid: "4–7 days",
    daysLong: "8+ days",
    alt4000: "Altitude 4000+",
    alt5000: "Altitude 5000+",
    needGuide: "Guide required",
    needPermit: "Border permit required",
    needLightpack: "Can go light",
    monthPicker: "When can I go?",
    monthPrompt: "Which months work?",
    monthList: "{list}",
    monthDead: "No routes in this month",
    excludeBlocked: "Hide inaccessible",
    clear: "Clear",
    noRoutes: "No matching routes",
  },
});

const DAY_KEYS: Record<DayBucket, "daysShort" | "daysMid" | "daysLong"> = {
  short: "daysShort",
  mid: "daysMid",
  long: "daysLong",
};

const ALT_KEYS: Record<AltitudeStep, "alt4000" | "alt5000"> = {
  "4000": "alt4000",
  "5000": "alt5000",
};

const NEED_KEYS: Record<NeedChip, "needGuide" | "needPermit" | "needLightpack"> = {
  guide: "needGuide",
  permit: "needPermit",
  lightpack: "needLightpack",
};

interface Props {
  sp: SearchParams;
  facets: Facets;
  /** 界面文案按语言走；页面从 params.locale 取 */
  locale: Locale;
}

export function ChipBar({ sp, facets, locale }: Props) {
  const t = pickCopy(locale, COPY);
  const activeDays = arr(sp.days);
  const activeAlt = one(sp.alt);
  const activeMonths = arr(sp.month).map(Number);
  const activeNeeds = arr(sp.need);
  const q = one(sp.q);

  const hasAny =
    activeDays.length > 0 ||
    activeAlt !== undefined ||
    activeMonths.length > 0 ||
    activeNeeds.length > 0 ||
    one(sp.enterable) === "1" ||
    q !== undefined;

  return (
    <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
      {/* ── 天数 ── */}
      {(Object.keys(DAY_BUCKETS) as DayBucket[]).map((d) => (
        <Chip
          key={d}
          label={t(DAY_KEYS[d])}
          count={facets.days[d]}
          active={activeDays.includes(d)}
          href={withLocale(locale, toggleHref(sp, "days", d))}
          emptyTitle={t("noRoutes")}
        />
      ))}

      <Divider />

      {/* ── 海拔（单选语义：4000+ 与 5000+ 同时选没有意义） ── */}
      {(Object.keys(ALTITUDE_STEPS) as AltitudeStep[]).map((a) => {
        const on = activeAlt === a;
        const n = facets.alt[a];
        return (
          <Chip
            key={a}
            label={t(ALT_KEYS[a])}
            count={n}
            active={on}
            href={withLocale(locale, on ? setHref(sp, "alt", null) : setHref(sp, "alt", a))}
            emptyTitle={t("noRoutes")}
          />
        );
      })}

      <Divider />

      {/* ── 我几月有假 ── */}
      <details className="relative shrink-0">
        <summary
          className={`${chipClass(activeMonths.length > 0)} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
        >
          {activeMonths.length > 0
            ? t("monthList", {
                list: (() => {
                  const sorted = [...activeMonths].sort((a, b) => a - b);
                  // zh 用顿号列举（1、3、5月）；en 用 `monthsLabel` 的 `Jan, Mar, May`
                  return locale === "zh" ? sorted.join("、") : monthsLabel(sorted, "en");
                })(),
              })
            : t("monthPicker")}
          <span className="text-ann opacity-60">▾</span>
        </summary>
        <div className="absolute left-0 top-full z-30 mt-1.5 w-[248px] rounded-lg border border-line bg-card p-3 shadow-card-lift">
          <div className="mb-2 text-ann text-ink-faint">{t("monthPrompt")}</div>
          <div className="grid grid-cols-4 gap-1.5">
            {WEEK_MONTHS.map((m) => {
              const on = activeMonths.includes(m);
              const n = facets.months[m];
              const dead = n === 0 && !on;
              const base =
                "flex flex-col items-center rounded-md py-1.5 text-body font-medium transition";
              const cls = dead
                ? "cursor-not-allowed text-ink-faint/40"
                : on
                  ? "bg-brand text-white"
                  : "text-ink-soft hover:bg-line-soft";

              return dead ? (
                <span key={m} className={`${base} ${cls}`} title={t("monthDead")}>
                  {m}
                </span>
              ) : (
                <Link
                  key={m}
                  href={withLocale(locale, toggleHref(sp, "month", String(m)))}
                  className={`${base} ${cls}`}
                >
                  {m}
                  <span className="font-mono text-ann tabular-nums opacity-60">{n}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </details>

      <Divider />

      {/* ── 硬门槛 ── */}
      {(Object.keys(NEED_CHIPS) as NeedChip[]).map((k) => (
        <Chip
          key={k}
          label={t(NEED_KEYS[k])}
          count={facets.needs[k]}
          active={activeNeeds.includes(k)}
          href={withLocale(locale, toggleHref(sp, "need", k))}
          emptyTitle={t("noRoutes")}
        />
      ))}

      <Divider />

      {/*
        「排除去不了的」——准入状态的行动面。
        只有信息不能行动等于没做：15 条路线里若有多条处于管控/闭园，
        列表会被"去不了"的卡片淹没。
        注意它**不排除未核实的路线**（见 filter.ts 里的说明）——
        "我们不知道"和"去不了"是两回事。
      */}
      <Chip
        label={t("excludeBlocked")}
        count={facets.excludeBlocked}
        active={one(sp.enterable) === "1"}
        href={withLocale(
          locale,
          one(sp.enterable) === "1"
            ? setHref(sp, "enterable", null)
            : setHref(sp, "enterable", "1"),
        )}
        emptyTitle={t("noRoutes")}
      />

      {hasAny && (
        <>
          <Divider />
          <Link
            href={withLocale(locale, "/")}
            className="shrink-0 rounded-full px-2.5 py-1.5 text-aux text-ink-faint transition hover:text-ink"
          >
            {t("clear")}
          </Link>
        </>
      )}
    </div>
  );
}

/* ────────────────────────  局部组件  ──────────────────────── */

function chipClass(active: boolean): string {
  const base =
    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-body font-medium transition select-none";
  return active
    ? `${base} border-brand bg-brand-soft text-brand`
    : `${base} border-line bg-card text-ink-soft hover:border-ink-faint/40 hover:text-ink`;
}

function Chip({
  label,
  count,
  active,
  href,
  emptyTitle,
}: {
  label: string;
  count: number;
  active: boolean;
  href: string;
  /** 命中数为 0 时的悬停说明（调用方传入已本地化文案） */
  emptyTitle: string;
}) {
  // 命中 0 且未选中 → 置灰。这是"不让人点进空白页"的具体做法。
  if (count === 0 && !active) {
    return (
      <span className={`${chipClass(false)} cursor-not-allowed opacity-40`} title={emptyTitle}>
        {label}
      </span>
    );
  }
  return (
    <Link href={href} className={chipClass(active)} aria-pressed={active}>
      {label}
      <span className={`font-mono text-ann tabular-nums ${active ? "text-brand/70" : "text-ink-faint"}`}>
        {count}
      </span>
    </Link>
  );
}

function Divider() {
  return <span className="mx-0.5 h-4 w-px shrink-0 bg-line" aria-hidden />;
}

/* ── searchParams 取值小工具 ── */

function arr(v: string | string[] | undefined): string[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
