import Link from "next/link";

import { ArrowLeftIcon } from "@/components/Icons";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { intlLocale, withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";
import { addDays, todayISO, verdictOnDate, verdictMeta, VERDICT_HEX } from "@/lib/availability";
import { getAllRoutes } from "@/lib/db";
import { localizeRoutes } from "@/lib/localize";
import { regionGroupLabel } from "@/lib/schema";

/**
 * 规划视图：一年 × 全部路线
 * ========================
 *
 * 首页回答「这条线我 X 日能去吗」，这一页回答**反过来的问题**：
 * 「我 X 月有假，到底哪条线能走」。
 *
 * 做法是把每条线的可用性算成一整年的逐日色带，全部竖排在一起。
 * 一眼就能看出：哪条线全年别想、哪条线只有 6-9 月有窗口、哪条线其实随时能去。
 *
 * 视觉上跟首页保持一致：同样的纸色调、同样的圆角卡片、同样的等宽数字。
 * 这一页本质是一张表，但表不等于办公系统 —— 靠大留白和克制的分隔线，
 * 把它做成一张**可以扫读的时间地图**。
 */

export const dynamic = "force-dynamic";

const DAY_W = 4; // 每天 4px + 1px 间隔
const MONTHS_DEFAULT = 12;
const MONTHS_MAX = 24;

const COPY = copy({
  zh: {
    h1: "未来 {months} 个月，哪条线能走",
    intro:
      "每格一天。按「自由进入的天数」从多到少排；同样自由天数下，需手续天数多的排前面。悬停看当天依据，点路线名看详情。",
    monthsLabel: "{months} 个月",
    routeColumn: "路线",
    rowFree: "{n} 自由",
    rowRestricted: "{n} 手续",
    rowBlocked: "{n} 禁入",
    rowUnknown: "?{n}",
    footBefore: "「需手续」是",
    footBold: "可以进",
    footAfter: "的，只是要先办许可 —— 别把「自由 0 天」读成「去不了」。",
    footUnknown:
      " 灰色「无法判断」表示我们缺少该时段的可靠记录（或记录已过期），它不等于「可以进」。",
    footSource: "所有判定基于官方公告的结构化时段。准入状态会变化，出发前请再查一次官方公告。",
    emptyBefore: "还没有数据。先运行 ",
    emptyAfter: "。",
    backToRoutes: "← 回到路线库",
    backShort: "← 路线库",
  },
  en: {
    h1: "Which routes can I hike in the next {months} months",
    intro:
      "One cell per day. Sorted by freely accessible days, most first; ties go to routes with more permit-only days. Hover to see what a day is based on, click a route name for details.",
    monthsLabel: "{months} months",
    routeColumn: "Route",
    rowFree: "{n} open",
    rowRestricted: "{n} permit",
    rowBlocked: "{n} closed",
    rowUnknown: "?{n}",
    footBefore: "“Permit needed” still means you ",
    footBold: "can go",
    footAfter: " — you just need to apply first. Don’t read “0 open days” as “impossible”.",
    footUnknown:
      " Grey “cannot determine” means we lack reliable records for that period (or they are outdated); it does not mean “open”.",
    footSource:
      "All verdicts come from structured windows in official announcements. Access status changes — check the official announcement again before you leave.",
    emptyBefore: "No data yet. Run ",
    emptyAfter: " first.",
    backToRoutes: "← Back to routes",
    backShort: "← Routes",
  },
});

/** 月份短名：zh-CN → "1月"，en-US → "Jan" */
function monthTag(m: number, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, m - 1, 1)));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await pageLocale(params);
  return pageMetadata({
    locale,
    path: "/plan",
    title: { zh: "全年规划", en: "Season planner" },
    description: {
      zh: "未来 12 个月，哪条路线能走。逐日判定，按自由进入的天数排序。",
      en: "Which routes are accessible over the next 12 months. Day-by-day verdicts, sorted by freely accessible days.",
    },
  });
}

export default async function PlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await pageLocale(params);
  const t = pickCopy(locale, COPY);
  const sp = await searchParams;
  const raw = Array.isArray(sp.months) ? sp.months[0] : sp.months;
  const parsed = Number.parseInt(raw ?? "", 10);
  const months =
    Number.isInteger(parsed) && parsed >= 3 && parsed <= MONTHS_MAX ? parsed : MONTHS_DEFAULT;

  const start = todayISO();
  // 数据字段（路线名/地区）按语言取覆盖层译文；zh 下零拷贝
  const routes = localizeRoutes(getAllRoutes(), locale);

  if (routes.length === 0) {
    return (
      <Shell routeCount={0} locale={locale}>
        <p className="py-16 text-center text-body text-ink-faint">
          {t("emptyBefore")}
          <code className="font-mono">pnpm ingest</code>
          {t("emptyAfter")}
        </p>
      </Shell>
    );
  }

  // 时间轴上的每一天。按自然月边界收敛，不是死板的 31×N 天
  const days: string[] = [];
  for (let i = 0; i < months * 31 + 2; i++) {
    const d = addDays(start, i);
    if (monthDiff(start, d) >= months) break;
    days.push(d);
  }

  const rows = routes
    .map((route) => {
      const verdicts = days.map((d) => verdictOnDate(route, d, locale).verdict);
      return {
        route,
        verdicts,
        open: verdicts.filter((v) => v === "open" || v === "advisory").length,
        restricted: verdicts.filter((v) => v === "restricted").length,
        blocked: verdicts.filter((v) => v === "blocked").length,
        unknown: verdicts.filter((v) => v === "unknown").length,
      };
    })
    .sort((a, b) => b.open - a.open || b.restricted - a.restricted);

  // 表头月份标签：按「该月在窗口内占了多少天」决定画不画。
  // 窗口往往从月中开始（比如今天 11/28），第一个月可能只剩 3 天 —— 20px 的
  // 「Nov / 11月」塞进 15px 里就会和下一个月的标签叠字。
  const monthRuns = new Map<number, { count: number; label: string }>();
  days.forEach((d, i) => {
    const key = d.slice(0, 7);
    const prev = i > 0 ? days[i - 1].slice(0, 7) : null;
    if (key !== prev) {
      const count = days.filter((x) => x.slice(0, 7) === key).length;
      const label =
        Number(d.slice(5, 7)) === 1
          ? `${d.slice(2, 4)}·${monthTag(Number(d.slice(5, 7)), locale)}`
          : monthTag(Number(d.slice(5, 7)), locale);
      monthRuns.set(i, { count, label });
    }
  });

  const totalUnknown = rows.reduce((n, r) => n + r.unknown, 0);

  return (
    <Shell routeCount={rows.length} locale={locale}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6 sm:gap-4">
        <div>
          <h1 className="font-display text-title font-normal tracking-tight text-ink sm:text-display">
            {t("h1", { months: String(months) })}
          </h1>
          <p className="mt-2 hidden max-w-[740px] text-body text-ink-soft sm:block">{t("intro")}</p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-full border border-line bg-card p-1 shadow-card">
          {[6, 12, 24].map((m) => (
            <Link
              key={m}
              href={withLocale(locale, `/plan?months=${m}`)}
              className={`rounded-full px-3.5 py-1.5 text-aux font-semibold transition-all duration-200 ${
                m === months
                  ? "bg-obsidian text-card shadow-card"
                  : "text-ink-soft hover:bg-paper-deep hover:text-ink"
              }`}
            >
              {t("monthsLabel", { months: String(m) })}
            </Link>
          ))}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-aux text-ink-soft">
        {(["open", "advisory", "restricted", "blocked", "unknown"] as const).map((k) => (
          <span
            key={k}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1 shadow-card"
          >
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: VERDICT_HEX[verdictMeta(k, locale).tone] }}
            />
            <span className="font-medium">{verdictMeta(k, locale).label}</span>
          </span>
        ))}
      </div>

      <div className="overflow-hidden rounded-stage border border-line bg-card shadow-card">
        <div className="overflow-x-auto">
          <div className="min-w-max">
            {/* 月份表头 */}
            <div className="flex border-b border-line bg-card">
              <div className="sticky left-0 z-20 w-[186px] shrink-0 border-r border-line-soft bg-card px-3 py-2.5 text-ann text-ink-faint sm:w-[300px] sm:px-5 lg:w-[360px]">
                {t("routeColumn")}
              </div>
              <div className="flex items-end px-2 py-2.5">
                {days.map((d, i) => {
                  // 月内天数 × 每天宽度 够放下标签才画，否则留给旁边那个月
                  const run = monthRuns.get(i);
                  const fits = run ? run.count * (DAY_W + 1) >= 26 : false;
                  return (
                    <div key={d} style={{ width: DAY_W + 1 }} className="shrink-0">
                      {run && fits && (
                        <span className="block whitespace-nowrap font-mono text-ann tabular-nums text-ink-faint">
                          {run.label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 路线行 */}
            {rows.map(({ route, verdicts, open, restricted, blocked, unknown }) => (
              <div
                key={route.id}
                className="flex border-b border-line-soft transition last:border-b-0 hover:bg-paper"
              >
                <div className="sticky left-0 z-10 w-[186px] shrink-0 border-r border-line-soft bg-inherit px-3 py-2.5 sm:w-[300px] sm:px-5 lg:w-[360px]">
                  <Link
                    href={withLocale(locale, `/route/${route.id}`)}
                    className="block truncate text-body font-medium text-ink transition hover:text-brand"
                  >
                    {route.name}
                  </Link>
                  {/* 不 wrap：英文的地区名 + 三个计数一起放不下时，让地区名截断，
                      而不是把「?59」这种未知天数挤到第二行去（会被读成上一行的数字） */}
                  <div className="mt-1 flex items-center gap-x-2.5 overflow-hidden text-ann">
                    <span className="min-w-0 truncate text-ink-faint">{regionGroupLabel(route.location.regionGroup, locale)}</span>
                    <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-ok-ink">
                      {t("rowFree", { n: String(open) })}
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-warn-ink">
                      {t("rowRestricted", { n: String(restricted) })}
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-danger-ink">
                      {t("rowBlocked", { n: String(blocked) })}
                    </span>
                    {unknown > 0 && (
                      <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-ink-faint">
                        {t("rowUnknown", { n: String(unknown) })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center px-2 py-2.5">
                  {days.map((d, i) => {
                    const v = verdicts[i];
                    const meta = verdictMeta(v, locale);
                    return (
                      <span
                        key={d}
                        className="h-4 shrink-0 rounded-[1px] transition hover:scale-y-150"
                        style={{ width: DAY_W, background: VERDICT_HEX[meta.tone], marginRight: 1 }}
                        title={`${route.name} · ${d} · ${meta.label}`}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="mt-4 text-aux text-ink-faint">
        {t("footBefore")}
        <b className="font-medium text-ink-soft">{t("footBold")}</b>
        {t("footAfter")}
        {totalUnknown > 0 && t("footUnknown")}
        <br />
        {t("footSource")}
      </p>
    </Shell>
  );
}

/* ────────────────────────  小工具  ──────────────────────── */

function monthDiff(from: string, to: string): number {
  return (
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    (Number(to.slice(5, 7)) - Number(from.slice(5, 7)))
  );
}

/** 与首页一致的外壳：极简顶栏 + 大留白 */
function Shell({
  children,
  routeCount,
  locale,
}: {
  children: React.ReactNode;
  routeCount: number;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader
        routeCount={routeCount}
        showPlanCta={false}
        actions={
          <Link
            href={withLocale(locale, "/?browse=1")}
            aria-label={t("backToRoutes")}
            className="library-return inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-line bg-card px-2.5 py-1 text-ann font-semibold text-ink-soft shadow-card transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand sm:gap-1.5 sm:px-3.5 sm:py-1.5 sm:text-aux"
          >
            <ArrowLeftIcon className="hidden sm:block sm:size-3.5" />
            <span className="hidden sm:inline">{t("backToRoutes").replace(/^←\s*/, "")}</span>
            <span className="sm:hidden">{t("backShort")}</span>
          </Link>
        }
      />
      <main className="mx-auto max-w-[1400px] px-5 py-6 sm:px-8">{children}</main>
      <SiteFooter />
    </div>
  );
}
