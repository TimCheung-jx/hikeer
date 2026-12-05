import Link from "next/link";

import { CloseIcon } from "@/components/Icons";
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

const WEEK_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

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
    clear: "重置筛选",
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
    clear: "Reset",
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
    <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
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

      <details className="relative shrink-0">
        <summary
          className={`${chipClass(activeMonths.length > 0)} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
        >
          {activeMonths.length > 0
            ? t("monthList", {
                list: (() => {
                  const sorted = [...activeMonths].sort((a, b) => a - b);
                  return locale === "zh" ? sorted.join("、") : monthsLabel(sorted, "en");
                })(),
              })
            : t("monthPicker")}
          <span className="text-ann opacity-60">▾</span>
        </summary>
        <div className="absolute left-0 top-full z-30 mt-2 w-[256px] rounded-lg border border-line bg-card p-3.5 shadow-float">
          <div className="mb-2.5 text-ann font-medium text-ink-faint">{t("monthPrompt")}</div>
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
                  ? "bg-brand text-card shadow-card"
                  : "bg-paper text-ink-soft hover:bg-brand-soft hover:text-brand";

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
                  <span className="font-mono text-ann tabular-nums opacity-65">{n}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </details>

      <Divider />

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
            href={withLocale(locale, clearHref(sp, "q"))}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-aux font-medium text-blaze-ink transition hover:bg-blaze-soft"
          >
            <CloseIcon className="size-3" />
            <span>{t("clear")}</span>
          </Link>
        </>
      )}
    </div>
  );
}

function chipClass(active: boolean): string {
  const base =
    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-aux font-medium transition-all duration-150 select-none";
  return active
    ? `${base} border-brand bg-brand text-card shadow-card`
    : `${base} border-line bg-card text-ink-soft hover:border-brand/40 hover:bg-brand-soft/60 hover:text-ink`;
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
  emptyTitle: string;
}) {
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
      <span
        className={`font-mono text-ann tabular-nums ${active ? "text-sage" : "text-ink-faint"}`}
      >
        {count}
      </span>
    </Link>
  );
}

function Divider() {
  return <span className="mx-0.5 h-4 w-px shrink-0 bg-line" aria-hidden />;
}

function arr(v: string | string[] | undefined): string[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
