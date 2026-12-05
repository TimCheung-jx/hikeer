import Link from "next/link";

import { CalendarIcon, ChevronRightIcon, CloseIcon } from "@/components/Icons";
import { addDays, todayISO } from "@/lib/availability";
import { HTML_LANG, withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { MAX_TRIP_DAYS, setStartHref, type SearchParams } from "@/lib/urls";

const COPY = copy({
  zh: {
    presetWeekend: "本周末",
    presetTwoWeeks: "两周后",
    presetOneMonth: "一个月后",
    startDate: "出发日",
    spanPrefix: "走",
    spanPlaceholder: "按线路",
    spanSuffix: "天",
    submit: "判定",
    toggleTitle: "出发日判定",
    toggleIdle: "按日期筛线路",
    toggleActive: "已按 {start} 起判定",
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
    toggleTitle: "Check by date",
    toggleIdle: "Filter routes by your dates",
    toggleActive: "Checked from {start}",
    clearStart: "Clear date",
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
  locale: Locale;
  summary?: { walkable: number; restricted: number; blocked: number; unknown: number; total: number };
}

function nextSaturday(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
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

  const controls = (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-2.5">
        <form
          action={withLocale(locale, "/")}
          method="get"
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
        >
          {Object.entries(sp)
            .filter(([k]) => k !== "start" && k !== "span" && k !== "open")
            .flatMap(([key, value]) => {
              const values = Array.isArray(value) ? value : [value];
              return values
                .filter((v): v is string => typeof v === "string" && v !== "")
                .map((v, i) => <input key={`${key}-${i}`} type="hidden" name={key} value={v} />);
            })}

          <label className="flex items-center gap-1.5 text-body font-medium text-ink-soft">
            <CalendarIcon className="hidden size-3.5 text-brand sm:inline-block" />
            <span className="shrink-0">{t("startDate")}</span>
            <input
              type="date"
              name="start"
              lang={HTML_LANG[locale]}
              defaultValue={startISO ?? ""}
              className="w-[8.5rem] rounded-full border border-line bg-paper px-3 py-1 font-mono text-body tabular-nums text-ink transition focus:border-brand/50 focus:bg-card focus:outline-none focus:ring-2 focus:ring-brand/12 sm:w-auto"
            />
          </label>

          <label className="order-3 flex items-center gap-1.5 text-body text-ink-soft sm:order-none">
            <span className="shrink-0">{t("spanPrefix")}</span>
            <input
              type="number"
              name="span"
              min={1}
              max={MAX_TRIP_DAYS}
              defaultValue={span ?? ""}
              placeholder={t("spanPlaceholder")}
              className="w-[5.25rem] rounded-full border border-line bg-paper px-2.5 py-1 font-mono text-body tabular-nums text-ink placeholder:text-ink-faint/70 transition focus:border-brand/50 focus:bg-card focus:outline-none focus:ring-2 focus:ring-brand/12 sm:w-[96px]"
            />
            <span className="shrink-0">{t("spanSuffix")}</span>
          </label>

          <button
            type="submit"
            className="order-2 cursor-pointer rounded-full bg-obsidian px-4 py-1 text-body font-semibold text-card shadow-card transition hover:bg-brand active:scale-[0.98] sm:order-none"
          >
            {t("submit")}
          </button>
        </form>

        {presets.map((p) => (
          <Link
            key={p.label}
            href={withLocale(locale, setStartHref(sp, p.value))}
            className="rounded-full border border-line bg-paper/70 px-3 py-1 text-aux font-medium text-ink-soft transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand"
          >
            {p.label}
          </Link>
        ))}

        {startISO !== null && (
          <Link
            href={withLocale(locale, setStartHref(sp, null))}
            className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-aux text-ink-faint transition hover:border-danger/30 hover:bg-danger-soft hover:text-danger-ink"
          >
            <CloseIcon className="size-3" />
            <span>{t("clearStart")}</span>
          </Link>
        )}

        {summary && (
          <div className="ml-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 text-aux">
            <span className="text-ink-faint">{t("summaryTitle")}</span>
            <Chip n={summary.walkable} label={t("walkable")} tone="ok" />
            <Chip n={summary.restricted} label={t("restricted")} tone="advisory" />
            <Chip n={summary.blocked} label={t("blocked")} tone="danger" />
            <Chip n={summary.unknown} label={t("unknown")} tone="unknown" />
          </div>
        )}
      </div>

      {startISO === null && (
        <p className="hidden text-ann text-ink-faint sm:block">
          {t("hintBefore")}
          <b className="font-semibold text-ink-soft">{t("hintBold")}</b>
          {t("hintAfter")}
        </p>
      )}
    </div>
  );

  return (
    <div className="rounded-lg border border-line bg-card shadow-card sm:px-4 sm:py-2.5">
      <details className="group sm:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-body text-ink-soft [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-1.5 font-semibold text-ink">
            <ChevronRightIcon className="size-3.5 text-brand transition group-open:rotate-90" />
            {t("toggleTitle")}
          </span>
          <span className="truncate font-mono text-ann text-ink-faint">
            {startISO ? t("toggleActive", { start: startISO }) : t("toggleIdle")}
          </span>
        </summary>
        <div className="px-3 pb-3">{controls}</div>
      </details>
      <div className="hidden sm:block">{controls}</div>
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
    <span className="inline-flex items-center gap-1.5 rounded-full bg-paper px-2 py-0.5 text-ink-soft">
      <span className={`inline-block h-2 w-2 rounded-full ${dot[tone]}`} />
      <span>{label}</span>
      <span className="font-mono font-semibold tabular-nums text-ink">{n}</span>
    </span>
  );
}
