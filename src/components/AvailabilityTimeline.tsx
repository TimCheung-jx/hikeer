import { intlLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { availabilityFor, verdictOnDate, verdictMeta, VERDICT_HEX } from "@/lib/availability";
import { palette, withAlpha } from "@/lib/palette";
import type { Route } from "@/lib/schema";

/**
 * 可用性时间轴
 * ============
 *
 * 一张「未来 12 个月 × 逐日」的热力图：哪些日子能进、哪些不能。
 *
 * 为什么是 12 行（每月一行）而不是一条 365 天的长条：
 * 长条在 560px 宽的面板里每天不到 1.5px，看不出任何东西；
 * 按月分行之后每天约 14px，日期、色块、行程标记都放得下。
 *
 * 三处必须与卡片/对比页一致，所以全部走 `verdictOnDate` 这一个函数 ——
 * 同一个日期在三个地方给出不同颜色，是这类功能最丢人的 bug。
 */

const COPY = copy({
  zh: {
    monthLabel: "{m} 月",
    trip: "你的行程",
    noteBase: "每格一天，鼠标悬停可看当天依据。",
    noteNoWindows:
      "这条线没有结构化的时段数据，整条轴只反映准入性质，不代表按日核实的结论。",
    noteWithWindows:
      "共 {n} 条时段约束参与判定。「无法判断」不等于「可以进」——它表示相关记录已过期或缺失。",
  },
  en: {
    monthLabel: "{m}",
    trip: "Your trip",
    noteBase: "One cell per day; hover to see what that day is based on.",
    noteNoWindows:
      "This route has no structured season data, so the axis only reflects the nature of its access rules — it is not a day-by-day verified verdict.",
    noteWithWindows:
      "{n} season constraints feed this check. “Cannot determine” does not mean “open” — it means the relevant records are outdated or missing.",
  },
});

interface Props {
  route: Route;
  /** 用户的出发日，用于在时间轴上标出行程 */
  startISO: string | null;
  days: number;
  /** 月份标签/图例/说明按语言走；调用方（页面）从 params.locale 取 */
  locale: Locale;
}

/** 月份短名：zh-CN → "6月"，en-US → "Jun" */
function monthTag(m: number, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, m - 1, 1)));
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 枚举从 from 起 n 个月，每月返回该月所有日期 */
function enumerateMonths(fromISO: string, n: number) {
  const startY = Number(fromISO.slice(0, 4));
  const startM = Number(fromISO.slice(5, 7));
  const out: { key: string; year: number; month: number; days: string[] }[] = [];

  for (let i = 0; i < n; i++) {
    const total = startM - 1 + i;
    const year = startY + Math.floor(total / 12);
    const month = (total % 12) + 1;
    // 该月最后一天：下个月 0 号
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const days = Array.from(
      { length: last },
      (_, d) => `${year}-${pad2(month)}-${pad2(d + 1)}`,
    );
    out.push({ key: `${year}-${pad2(month)}`, year, month, days });
  }
  return out;
}

export function AvailabilityTimeline({ route, startISO, days, locale }: Props) {
  const t = pickCopy(locale, COPY);
  const base = startISO ?? new Date().toISOString().slice(0, 10);
  // 从出发日所在的「上一个月」开始，给一点来龙去脉；共 12 个月
  const anchorY = Number(base.slice(0, 4));
  const anchorM = Number(base.slice(5, 7));
  const firstMonth = anchorM === 1 ? { y: anchorY - 1, m: 12 } : { y: anchorY, m: anchorM - 1 };
  const months = enumerateMonths(`${firstMonth.y}-${pad2(firstMonth.m)}-01`, 12);

  const trip = startISO ? availabilityFor(route, startISO, days, locale) : null;
  const tripDates = new Set(trip?.perDay.map((d) => d.date) ?? []);

  const verdictCache = new Map<string, ReturnType<typeof verdictOnDate>>();
  const verdictAt = (iso: string) => {
    let v = verdictCache.get(iso);
    if (!v) {
      v = verdictOnDate(route, iso, locale);
      verdictCache.set(iso, v);
    }
    return v;
  };

  return (
    <div>
      <div className="space-y-[3px]">
        {months.map((mo) => (
          <div key={mo.key} className="flex items-center gap-2">
            <span className="w-10 shrink-0 font-mono text-ann tabular-nums text-ink-faint">
              {mo.month === 1 || mo === months[0] ? `${String(mo.year).slice(2)}·` : ""}
              {locale === "zh"
                ? t("monthLabel", { m: String(mo.month) })
                : monthTag(mo.month, locale)}
            </span>
            <div className="flex flex-1 gap-[1px]">
              {mo.days.map((iso) => {
                const v = verdictAt(iso);
                const meta = verdictMeta(v.verdict, locale);
                const inTrip = tripDates.has(iso);
                const title =
                  `${iso} · ${meta.label}` +
                  (v.hits[0] ? `\n${v.hits[0].reason}` : "") +
                  (v.unknownReason ? `\n${v.unknownReason}` : "");
                return (
                  <span
                    key={iso}
                    className="h-3 flex-1 rounded-[2px]"
                    style={{
                      background: VERDICT_HEX[meta.tone],
                      boxShadow: inTrip
                        ? `inset 0 0 0 1.5px ${withAlpha(palette.ink, 0.85)}`
                        : undefined,
                    }}
                    title={title}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* 图例 */}
      <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-ann text-ink-faint">
        {(["open", "advisory", "restricted", "blocked", "unknown"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-[2px]"
              style={{ background: VERDICT_HEX[verdictMeta(k, locale).tone] }}
            />
            {verdictMeta(k, locale).label}
          </span>
        ))}
        {trip && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-ink" />
            {t("trip")}
          </span>
        )}
      </div>

      <p className="mt-2 text-ann text-ink-faint">
        {t("noteBase")}
        {route.windows.length === 0
          ? t("noteNoWindows")
          : t("noteWithWindows", { n: String(route.windows.length) })}
      </p>
    </div>
  );
}
