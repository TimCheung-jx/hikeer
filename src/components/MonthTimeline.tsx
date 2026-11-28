import { intlLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { UNKNOWN } from "@/lib/display";
import { monthsLabel } from "@/lib/filter";

/**
 * 窗口期时间轴
 * ============
 *
 * 12 个色块。这是"我几月有假"这个最真实需求的视觉答案。
 *
 * 四态必须可区分，尤其是**"未核实"和"封山"不能看起来一样**：
 *   最佳  绿
 *   可走  琥珀
 *   封山  浅灰 + 斜线纹理（明确的"不行"）
 *   未知  极浅 + 虚线边（"我们不知道"，不是"不行"）
 *
 * 把"不知道"画成"不行"会让人白白放弃一条本来能走的线，
 * 这是这个产品里最不能容忍的一类错误。
 */

const COPY = copy({
  zh: {
    best: "最佳",
    ok: "可走",
    closedLegend: "封山",
    closedTitle: "封山/不宜",
    unknown: "未核实",
    missing: "⚠ 本月度数据尚缺失",
    allClosed: "全年封山",
  },
  en: {
    best: "Best",
    ok: "Good",
    closedLegend: "Closed",
    closedTitle: "Closed/unsuitable",
    unknown: "Unverified",
    missing: "⚠ Monthly data is missing",
    allClosed: "Closed year-round",
  },
});

interface Props {
  best: number[];
  ok: number[];
  closed: number[];
  /** 紧凑模式用于卡片，完整模式用于详情（带月份数字） */
  variant?: "compact" | "full";
  /** 月份标签与图例按语言走；调用方（页面）从 params.locale 取 */
  locale: Locale;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** 月份短名：zh-CN → "6月"，en-US → "Jun" */
function monthTag(m: number, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, m - 1, 1)));
}

export function MonthTimeline({ best, ok, closed, variant = "compact", locale }: Props) {
  const t = pickCopy(locale, COPY);
  const bestSet = new Set(best);
  const okSet = new Set(ok);
  const closedSet = new Set(closed);

  const stateOf = (m: number): "best" | "ok" | "closed" | "unknown" => {
    if (bestSet.has(m)) return "best";
    if (okSet.has(m)) return "ok";
    if (closedSet.has(m)) return "closed";
    return "unknown";
  };

  const allKnown = best.length + ok.length + closed.length > 0;

  return (
    <div className="w-full">
      <div className="flex gap-[3px]">
        {MONTHS.map((m) => {
          const s = stateOf(m);
          const base =
            variant === "full"
              ? "h-8 flex-1 rounded-[2px] flex items-center justify-center text-ann font-medium"
              : "h-2.5 flex-1 rounded-[2px]";

          const cls =
            s === "best"
              ? "bg-ok text-white"
              : s === "ok"
                ? "bg-warn text-white"
                : s === "closed"
                  ? "bg-line text-ink-soft"
                  : "bg-paper text-ink-faint border border-dashed border-line-soft";

          return (
            <div
              key={m}
              className={`${base} ${cls}`}
              title={`${monthTag(m, locale)} · ${t(
                s === "best"
                  ? "best"
                  : s === "ok"
                    ? "ok"
                    : s === "closed"
                      ? "closedTitle"
                      : "unknown",
              )}`}
            >
              {variant === "full" ? m : null}
            </div>
          );
        })}
      </div>

      {/* 图例只在完整模式显示，卡片上不占空间 */}
      {variant === "full" && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-ann text-ink-faint">
          <Legend className="bg-ok" label={t("best")} />
          <Legend className="bg-warn" label={t("ok")} />
          <Legend className="bg-line" label={t("closedLegend")} />
          <Legend
            className="border border-dashed border-line-soft bg-paper"
            label={t("unknown")}
          />
          {!allKnown && <span className="text-warn-ink">{t("missing")}</span>}
        </div>
      )}
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block h-2.5 w-2.5 rounded-[2px] ${className}`} />
      {label}
    </span>
  );
}

/** "6-10月" 这样的文字摘要，卡片上用（月份区间格式统一走 `monthsLabel`） */
export function monthSummary(
  best: number[],
  ok: number[],
  closed: number[],
  locale: Locale,
): string {
  if (best.length > 0) return monthsLabel(best, locale);
  if (ok.length > 0) return monthsLabel(ok, locale);
  if (closed.length === 12) return pickCopy(locale, COPY)("allClosed");
  return UNKNOWN;
}
