import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { addDays, todayISO, verdictOnDate, VERDICT_HEX, VERDICT_META } from "@/lib/availability";
import { getAllRoutes } from "@/lib/db";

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
const MONTH_NAMES = ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"];

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.months) ? sp.months[0] : sp.months;
  const parsed = Number.parseInt(raw ?? "", 10);
  const months =
    Number.isInteger(parsed) && parsed >= 3 && parsed <= MONTHS_MAX ? parsed : MONTHS_DEFAULT;

  const start = todayISO();
  const routes = getAllRoutes();

  if (routes.length === 0) {
    return (
      <Shell routeCount={0}>
        <p className="py-16 text-center text-[13px] text-ink-faint">
          还没有数据。先运行 <code className="font-mono">pnpm ingest</code>。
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
      const verdicts = days.map((d) => verdictOnDate(route, d).verdict);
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

  const totalUnknown = rows.reduce((n, r) => n + r.unknown, 0);

  return (
    <Shell routeCount={rows.length}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">
            未来 {months} 个月，哪条线能走
          </h1>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-faint">
            每格一天。按「自由进入的天数」从多到少排；同样自由天数下，需手续天数多的排前面。
            悬停看当天依据，点路线名看详情。
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {[6, 12, 24].map((m) => (
            <Link
              key={m}
              href={`/plan?months=${m}`}
              className={`rounded-full px-3 py-1.5 text-[12.5px] font-medium transition ${
                m === months
                  ? "bg-ink text-white"
                  : "border border-line text-ink-soft hover:border-ink-faint/40 hover:text-ink"
              }`}
            >
              {m} 个月
            </Link>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11.5px] text-ink-faint">
        {(["open", "advisory", "restricted", "blocked", "unknown"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-[2px]"
              style={{ background: VERDICT_HEX[VERDICT_META[k].tone] }}
            />
            {VERDICT_META[k].label}
          </span>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl bg-card shadow-[0_1px_2px_rgba(28,28,26,0.04),0_10px_30px_-20px_rgba(28,28,26,0.16)]">
        <div className="overflow-x-auto">
          <div className="min-w-max">
            {/* 月份表头 */}
            <div className="flex border-b border-line bg-card">
              <div className="sticky left-0 z-20 w-[276px] shrink-0 border-r border-line-soft bg-card px-5 py-2.5 text-[11px] text-ink-faint">
                路线
              </div>
              <div className="flex items-end px-2 py-2.5">
                {days.map((d, i) => {
                  const isFirst = i === 0 || d.slice(0, 7) !== days[i - 1].slice(0, 7);
                  return (
                    <div key={d} style={{ width: DAY_W + 1 }} className="shrink-0">
                      {isFirst && (
                        <span className="block whitespace-nowrap font-mono text-[10px] tabular-nums text-ink-faint">
                          {Number(d.slice(5, 7)) === 1 ? `${d.slice(2, 4)}·` : ""}
                          {MONTH_NAMES[Number(d.slice(5, 7)) - 1]}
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
                <div className="sticky left-0 z-10 w-[276px] shrink-0 border-r border-line-soft bg-inherit px-5 py-2.5">
                  <Link
                    href={`/?open=${route.id}`}
                    className="block truncate text-[13px] font-medium text-ink transition hover:text-brand"
                  >
                    {route.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px]">
                    <span className="text-ink-faint">{route.location.regionGroup}</span>
                    <span className="font-mono tabular-nums text-[#3f9142]">{open} 自由</span>
                    <span className="font-mono tabular-nums text-warn">{restricted} 手续</span>
                    <span className="font-mono tabular-nums text-danger">{blocked} 禁入</span>
                    {unknown > 0 && (
                      <span className="font-mono tabular-nums text-ink-faint">?{unknown}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center px-2 py-2.5">
                  {days.map((d, i) => {
                    const v = verdicts[i];
                    const meta = VERDICT_META[v];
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

      <p className="mt-4 text-[11.5px] leading-relaxed text-ink-faint">
        「需手续」是<b className="font-medium text-ink-soft">可以进</b>的，只是要先办许可 ——
        别把「自由 0 天」读成「去不了」。
        {totalUnknown > 0 &&
          " 灰色「无法判断」表示我们缺少该时段的可靠记录（或记录已过期），它不等于「可以进」。"}
        <br />
        所有判定基于官方公告的结构化时段。准入状态会变化，出发前请再查一次官方公告。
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
function Shell({ children, routeCount }: { children: React.ReactNode; routeCount: number }) {
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader
        routeCount={routeCount}
        showPlanCta={false}
        actions={
          <Link
            href="/?browse=1"
            className="text-[12.5px] font-medium text-brand transition hover:underline"
          >
            ← 回到路线库
          </Link>
        }
      />
      <main className="mx-auto max-w-[1400px] px-5 py-6 sm:px-8">{children}</main>
      <SiteFooter />
    </div>
  );
}
