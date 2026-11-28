import Link from "next/link";

import { addDays, todayISO } from "@/lib/availability";
import { HTML_LANG, withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { MAX_TRIP_DAYS, setSpanHref, setStartHref, type SearchParams } from "@/lib/urls";

/**
 * 出发日工具条
 * ============
 *
 * 这是「我 X 月 X 日出发、走 N 天，这条线能不能进」的入口。
 *
 * 设计取舍：
 *
 * ① **用原生 `<input type="date">`，不自己做日历组件。**
 *    移动端会唤起系统日期选择器，桌面端也够用；自己写一个只会更差。
 *
 * ② **用 form GET 提交，不做即时联动。**
 *    日期选择器在选的过程中会连续触发 change，即时联动会导致
 *    "选到一半就按半截日期重算"的闪烁。让它提交一次，结果更可控。
 *    其余筛选（chip）依然是即时收敛的 —— 两者交互性质不同。
 *
 * ③ **预设有意义，而不是"昨天/今天/明天"。**
 *    徒步是提前几周规划的事，"本周末""一个月后"才是有用的锚点。
 */

const COPY = copy({
  zh: {
    presetWeekend: "本周末",
    presetTwoWeeks: "两周后",
    presetOneMonth: "一个月后",
    startDate: "我的出发日",
    spanPrefix: "走",
    spanPlaceholder: "按线路",
    spanSuffix: "天",
    submit: "判定",
    clearStart: "清除出发日",
    summaryTitle: "按你的日期判定：",
    walkable: "可进",
    restricted: "需手续",
    blocked: "不可进",
    unknown: "无法判断",
    hintBefore: "填一个出发日，就能按",
    hintBold: "具体日期",
    hintAfter:
      "判定每条线能不能进 —— 月份粒度说不清「11 月 1 日封山，10 月 28 日还能不能走」这种事。",
  },
  en: {
    presetWeekend: "This weekend",
    presetTwoWeeks: "In two weeks",
    presetOneMonth: "In a month",
    startDate: "Start date",
    spanPrefix: "For",
    spanPlaceholder: "Per route",
    spanSuffix: "days",
    submit: "Check",
    clearStart: "Clear start date",
    summaryTitle: "Verdict for your dates:",
    walkable: "Open",
    restricted: "Permit needed",
    blocked: "Closed",
    unknown: "Cannot determine",
    hintBefore: "Set a start date to check each route against your ",
    hintBold: "exact dates",
    hintAfter:
      " — month-level data can’t answer “the season closes November 1, so can I still hike on October 28?”",
  },
});

interface Props {
  sp: SearchParams;
  startISO: string | null;
  span: number | null;
  /** 界面文案按语言走；页面从 params.locale 取 */
  locale: Locale;
  /** 判定结果统计，仅在设置了出发日时显示 */
  summary?: { walkable: number; restricted: number; blocked: number; unknown: number; total: number };
}

/** 下一个周六。今天就是周六则返回今天 */
function nextSaturday(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0=周日
  const delta = dow === 6 ? 0 : (6 - dow + 7) % 7;
  return addDays(iso, delta);
}

export function TripBar({ sp, startISO, span, summary, locale }: Props) {
  const t = pickCopy(locale, COPY);
  const today = todayISO();
  const presets =
    startISO === null
      ? [
          { label: t("presetWeekend"), value: nextSaturday(today) },
          { label: t("presetTwoWeeks"), value: addDays(today, 14) },
          { label: t("presetOneMonth"), value: addDays(today, 30) },
        ]
      : [];

  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <form action={withLocale(locale, "/")} method="get" className="flex flex-wrap items-center gap-2">
          {/* 保留其余筛选条件 */}
          {Object.entries(sp)
            .filter(([k]) => k !== "start" && k !== "span" && k !== "open")
            .flatMap(([key, value]) => {
              const values = Array.isArray(value) ? value : [value];
              return values
                .filter((v): v is string => typeof v === "string" && v !== "")
                .map((v, i) => <input key={`${key}-${i}`} type="hidden" name={key} value={v} />);
            })}

          <label className="flex items-center gap-1.5 text-body text-ink-soft">
            <span className="shrink-0">{t("startDate")}</span>
            <input
              type="date"
              name="start"
              lang={HTML_LANG[locale]}
              defaultValue={startISO ?? ""}
              className="rounded-md border border-line bg-paper px-2 py-1 font-mono text-body tabular-nums text-ink focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/12"
            />
          </label>

          <label className="flex items-center gap-1.5 text-body text-ink-soft">
            <span className="shrink-0">{t("spanPrefix")}</span>
            <input
              type="number"
              name="span"
              min={1}
              max={MAX_TRIP_DAYS}
              defaultValue={span ?? ""}
              placeholder={t("spanPlaceholder")}
              className="w-[68px] rounded-md border border-line bg-paper px-2 py-1 font-mono text-body tabular-nums text-ink placeholder:text-ink-faint/70 focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/12"
            />
            <span className="shrink-0">{t("spanSuffix")}</span>
          </label>

          <button
            type="submit"
            className="rounded-md bg-ink px-3 py-1 text-body font-medium text-white transition hover:bg-ink/90"
          >
            {t("submit")}
          </button>
        </form>

        {presets.map((p) => (
          <Link
            key={p.label}
            href={withLocale(locale, setStartHref(sp, p.value))}
            className="rounded-full border border-line px-2.5 py-1 text-aux text-ink-soft transition hover:border-ink-faint/40 hover:text-ink"
          >
            {p.label}
          </Link>
        ))}

        {startISO !== null && (
          <Link
            href={withLocale(locale, setStartHref(sp, null))}
            className="rounded-full px-2.5 py-1 text-aux text-ink-faint transition hover:text-ink"
          >
            {t("clearStart")}
          </Link>
        )}

        {summary && (
          <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-aux">
            <span className="text-ink-faint">{t("summaryTitle")}</span>
            <Chip n={summary.walkable} label={t("walkable")} tone="ok" />
            <Chip n={summary.restricted} label={t("restricted")} tone="advisory" />
            <Chip n={summary.blocked} label={t("blocked")} tone="danger" />
            <Chip n={summary.unknown} label={t("unknown")} tone="unknown" />
          </div>
        )}
      </div>

      {startISO === null && (
        <p className="mt-1.5 text-ann text-ink-faint">
          {t("hintBefore")}
          <b className="font-medium text-ink-soft">{t("hintBold")}</b>
          {t("hintAfter")}
        </p>
      )}
    </div>
  );
}

function Chip({
  n,
  label,
  tone,
}: {
  n: number;
  label: string;
  tone: "ok" | "advisory" | "danger" | "unknown";
}) {
  if (n === 0) return null;
  const dot: Record<"ok" | "advisory" | "danger" | "unknown", string> = {
    ok: "bg-ok",
    advisory: "bg-advisory",
    danger: "bg-danger",
    unknown: "bg-line",
  };
  return (
    <span className="inline-flex items-center gap-1 text-ink-soft">
      <span className={`inline-block h-2 w-2 rounded-full ${dot[tone]}`} />
      {label} <span className="font-mono tabular-nums">{n}</span>
    </span>
  );
}
