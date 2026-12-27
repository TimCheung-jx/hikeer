import Link from "next/link";

import type { Availability, RecommendedWindow } from "@/lib/availability";
import { addDays, OPEN_ENDED_TRUST_DAYS, daysSinceVerification, verdictMeta } from "@/lib/availability";
import { UNKNOWN, km } from "@/lib/display";
import { SourceList } from "@/components/SourceList";
import { VerdictIcon } from "@/components/Icons";
import { PaneIcon, SectionHead } from "@/components/workspace/SectionHead";
import type { Route } from "@/lib/schema";
import { copy, pickCopy } from "@/i18n/copy";
import { withLocale, type Locale } from "@/i18n/config";

/**
 * 右栏的非交互面板
 * ================
 *
 * 规范 §3.2 判定卡 / §3.3 关键数字 / 季节 / §3.7 来源卡。
 * 这几块没有交互，留在服务端渲染 —— 没必要为了统一把整页变成客户端组件。
 *
 * 因为留在服务端，文案只能按 locale 取（不能用 useCopy 这样的 hook），
 * 所以每块都接收 `locale` 并由页面/父组件传进来。
 *
 * ⚠ 与 v1 的区别不是"加了圆角"，而是**每块内部的结构不一样**：
 *   判定卡回答"能不能、什么时候"；数字卡是仪表（带刻度）；
 *   季节卡是十二格色块；来源卡默认收起。四块若还是同一种卡片形状，
 *   读者就还是要逐块读文字 —— 那等于没改。
 */

const EN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const COPY = copy({
  zh: {
    monthJoin: "、",
    monthsSuffix: " 月",
    listJoin: "、",

    /* 判定卡 */
    noDate: "还没定出发日",
    bestMonths: "最佳 {months}",
    noDateHint: "在上面填一个出发日，这里会算出那一天能不能进、会卡在哪。",
    monthChip: "{month} 月",
    monthChipTitle: "把出发日改成 {year} 年 {m} 月 1 日",
    cappedRange:
      "逐日判定最多覆盖 {covered} 天；这次只核对了前 {covered} 天（你选了 {requested} 天），其余部分请分段确认。",
    closure: "行程含 {date}，处于本次公告暂停登山的时段内。",
    recheckWindow: "请在出发前复核当季公告。",
    shift: "改至 {date} 出发 →", deadline: "按 {n} 天含首尾计算，最晚 {date} 出发。",
    startRange: "{start} 起 {n} 天",
    windowChipTitle: "把出发日改成 {date}",
    windowDays: "{n} 天可走",
    basis: "查看封山依据",
    whyVerdict: "为什么是这个判定（{n} 条依据）",

    /* 关键数字 */
    statsTitle: "关键数字",
    statsMeta: "里程按官方口径",
    kpiDistance: "总里程",
    kpiDays: "记录区间",
    kpiAscent: "累计爬升",
    kpiMaxAlt: "最高海拔",
    unitDays: "天",
    estimateBadge: "估算",
    estimateTitle:
      "这个数字不是来源直接公布的原值，而是由几何数据估算或来自第三方口径。具体依据见「这些信息可靠吗」。",
    subTrackGap: "图示 {km}（差 {pct}%）",
    subTrack: "图示 {km}",
    titleMileage:
      "总里程采用官方或路线资料中的数值。图示长度按地图折线计算，可能与总里程有差异。",
    subDaysStable: "按最少天数安排最稳",
    titleDays: "官方/声明值给的是一个区间，不是精确天数",
    subDescent: "下降 −{n}",
    titleClimb: "爬升条显示的是爬升在总升降里的占比",
    subOfficial: "官方/声明值",
    altTagExtreme: "极高海拔 · 需防高反",
    altTagHigh: "高海拔 · 注意适应",
    titleAltSchematic:
      "这条线的剖面是示意的（点位连线或简化轨迹），不是实测地形；最高海拔以官方数据或声明值为准，不能当作地形采样结果。",
    titleAltInconsistent: "实测剖面的最高点与这里标注的最高海拔相差超过 80m，两者口径可能不同。",

    /* 季节卡 */
    seasonTitle: "季节与窗口",
    monthTitleBest: "{m} 月：最佳",
    monthTitleOk: "{m} 月：可走，但有保留",
    monthTitleClosed: "{m} 月：封山/不可走",
    monthTitleUnknown: "{m} 月：没有明确口径",
    legendBest: "最佳 {months}",
    legendOk: "可走 {months}",
    legendClosed: "封山 {months}",

    /* 来源卡 */
    sourcesTitle: "这些信息可靠吗",
    sourcesSummary: "共 {n} 条 · {age} 天前核实",
    staleWarningA:
      "核实已超过 {days} 天。标为「正常开放」的路线，超出这个期限后的日期会被判为",
    staleWarningB: "「无法判断」",
    staleWarningC:
      " —— 开放状态可能已经变化。封禁 / 管控类状态不受影响，仍按保守方向取值。",
    lowConfidence: "置信度低：",
    lowConfidenceBody: "{list} —— 这些值来自估算或第三方口径，不是来源直接公布的原值。",
    staleSources: "其中 {n} 条抓取已超过 {days} 天，可能在页面加载后发生了变化。",
    disclaimer: "免责：",
    disclaimerA:
      "本页所有判定基于公开来源的结构化整理，不是官方发布，也不构成通行许可。标「未核实」的字段表示我们没能找到可靠出处 ——",
    disclaimerB: "请勿理解为「没问题」",
    disclaimerC: "准入状态会变化，出发前请再查一次官方公告。",
    track: "轨迹：",
    credit:
      "轨迹与点位 © OpenStreetMap contributors（ODbL）；地形高程 © Open-Meteo / Copernicus DEM；地图底图按当前图层署名（OpenTopoMap / Esri），以地图右下角「©」为准。",

    /* 字段名 */
    "field.distance": "里程",
    "field.ascent": "累计爬升",
    "field.descent": "累计下降",
    "field.maxAltitude": "最高海拔",
    "field.daysMin": "最少天数",
    "field.daysMax": "最多天数",
    "field.difficulty": "难度",
    "field.permitStatus": "准入状态",
    "field.permitRequirements": "许可要求",
    "field.bestMonths": "最佳月份",
    "field.camps": "逐日营地",
    "field.lightPack": "能否轻装",
    "field.lodging": "起终点住宿",
    "field.signal": "信号覆盖",
  },
  en: {
    monthJoin: ", ",
    monthsSuffix: "",
    listJoin: ", ",

    noDate: "No start date yet",
    bestMonths: "Best {months}",
    noDateHint:
      "Pick a start date above and we'll work out whether you can enter that day, and where you'd be held up.",
    monthChip: "{month}",
    monthChipTitle: "Set the start date to {month} 1, {year}",
    cappedRange:
      "Day-by-day checks cover at most {covered} days; only the first {covered} of the {requested} days you selected were checked. Please check the rest in segments.",
    closure: "{date} falls within the announced mountaineering closure.",
    recheckWindow: "Check seasonal notices before departure.",
    shift: "Start on {date} →", deadline: "For {n} days including both endpoints, start by {date}.",
    startRange: "From {start} · {n} days",
    windowChipTitle: "Set the start date to {date}",
    windowDays: "{n} days open",
    basis: "Closure details and sources",
    whyVerdict: "Why this verdict ({n} reasons)",

    statsTitle: "Key numbers",
    statsMeta: "Distance per official figure",
    kpiDistance: "Total distance",
    kpiDays: "Recorded range",
    kpiAscent: "Total ascent",
    kpiMaxAlt: "Max elevation",
    unitDays: "days",
    estimateBadge: "Estimated",
    estimateTitle:
      "This figure isn't published directly by a source — it's derived from the geometry or comes from a third-party convention. See 'How reliable is this?' for the basis.",
    subTrackGap: "Track {km} ({pct}% difference)",
    subTrack: "Track {km}",
    titleMileage:
      "Total distance follows the published route data. The mapped length is measured along the simplified track and may differ.",
    subDaysStable: "Safest to plan for the minimum",
    titleDays: "The official/claimed figure is a range, not a precise day count",
    subDescent: "Descent −{n}",
    titleClimb: "The bar shows ascent as a share of total climb plus descent",
    subOfficial: "Official figure",
    altTagExtreme: "Extreme altitude · watch for AMS",
    altTagHigh: "High altitude · acclimatise",
    titleAltSchematic:
      "This profile is schematic (points joined or a simplified track), not surveyed terrain; max elevation follows the official or claimed figure and is not a terrain sample.",
    titleAltInconsistent:
      "The surveyed profile's high point differs from the stated max elevation by more than 80 m — the two may use different conventions.",

    seasonTitle: "Seasons & windows",
    monthTitleBest: "{month}: Best",
    monthTitleOk: "{month}: Open, with caveats",
    monthTitleClosed: "{month}: Closed",
    monthTitleUnknown: "{month}: No explicit status",
    legendBest: "Best {months}",
    legendOk: "Open {months}",
    legendClosed: "Closed {months}",

    sourcesTitle: "How reliable is this?",
    sourcesSummary: "{n} sources · verified {age} days ago",
    staleWarningA:
      "Last verified more than {days} days ago. For routes marked open, dates beyond that point are treated as",
    staleWarningB: "undeterminable",
    staleWarningC:
      " — access status may have changed. Closed or restricted statuses are unaffected and stay conservative.",
    lowConfidence: "Low confidence:",
    lowConfidenceBody:
      "{list} — these values are estimated or come from third-party conventions, not published directly by a source.",
    staleSources:
      "{n} sources were fetched more than {days} days ago and may have changed since this page was built.",
    disclaimer: "Disclaimer:",
    disclaimerA:
      "Every verdict on this page is a structured summary of public sources. It is not an official publication and does not grant access. Fields marked unverified mean we could not find a reliable source —",
    disclaimerB: "do not read that as 'no problem'",
    disclaimerC: "Access status changes; check the official notice again before you go.",
    track: "Track:",
    credit:
      "Tracks and waypoints © OpenStreetMap contributors (ODbL); terrain elevation © Open-Meteo / Copernicus DEM; base-map credits follow the active layer (OpenTopoMap / Esri), as shown in the © notice at the map's bottom right.",

    "field.distance": "Distance",
    "field.ascent": "Total ascent",
    "field.descent": "Total descent",
    "field.maxAltitude": "Max elevation",
    "field.daysMin": "Min days",
    "field.daysMax": "Max days",
    "field.difficulty": "Difficulty",
    "field.permitStatus": "Access status",
    "field.permitRequirements": "Permit requirements",
    "field.bestMonths": "Best months",
    "field.camps": "Day-by-day camps",
    "field.lightPack": "Light pack possible",
    "field.lodging": "Lodging at start/end",
    "field.signal": "Signal coverage",
  },
});

/** 12 个月 → 「7–8 月」「6、9 月」「10–5 月」；英文「Jul–Aug」「Jun, Sep」 */
function monthsLabel(months: number[], locale: Locale): string {
  const t = pickCopy(locale, COPY);
  if (months.length === 0) return UNKNOWN;
  const sorted = [...months].sort((a, b) => a - b);
  const runs: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  const name = (m: number) => (locale === "zh" ? `${m}` : EN_MONTHS[m - 1]);
  for (const m of sorted.slice(1)) {
    if (m === prev + 1) {
      prev = m;
      continue;
    }
    runs.push(start === prev ? `${name(start)}` : `${name(start)}–${name(prev)}`);
    start = m;
    prev = m;
  }
  runs.push(start === prev ? `${name(start)}` : `${name(start)}–${name(prev)}`);
  return `${runs.join(t("monthJoin"))}${t("monthsSuffix")}`;
}

function monthName(m: number, locale: Locale): string {
  return locale === "zh" ? `${m}` : EN_MONTHS[m - 1];
}

/**
 * 判定卡
 * ======
 *
 * 旧版是一条 `border-2` 的横幅：标题、日期范围、headline、理由段落，
 * 后面再挂一张「建议穿越窗口」的内部卡 —— 光"能不能去"这一件事就占了 300px。
 *
 * 现在压成一张卡：状态 pill + 右对齐日期、一句 headline、**一条**理由、
 * 窗口与最佳月份并排成可点的 chip。其余依据折进 details。
 * 理由只留第一条是因为它通常就是直接原因，剩下的属于"我要细看"。
 */
export function VerdictCard({
  route,
  availability,
  windows,
  daysNeeded,
  requestedDays,
  locale,
}: {
  route: Route;
  availability: Availability | null;
  windows: RecommendedWindow[];
  startISO: string | null;
  /** 实际判定的天数（availability.days，可能是被天数上限截断后的值） */
  daysNeeded: number;
  /** 用户实际要求的行程天数；超过判定上限时用来解释为什么只覆盖前 N 天 */
  requestedDays?: number;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  const bestMonths = route.season.bestMonths;

  /*
   * 没选出发日时也要有一个"锚"。
   *
   * 右栏吸顶索引的第一项就是判定 —— 若它不存在，索引点不动、页面一进来
   * 最想知道的东西（这条线现在能不能去）也缺席。
   * 所以这里给一张矮卡，直接引导去选日期，并把最佳月份做成可点的 chip。
   */
  if (route.permit.itinerarySuspended) {
    return <section id="sec-verdict" className="scroll-mt-12 font-medium text-danger">{route.trail.summary}</section>;
  }
  if (!availability) {
    return (
      <section
        id="sec-verdict"
        className="aurora-neutral scroll-mt-12 rounded-lg border border-line p-4 shadow-card"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card/85 px-2.5 py-0.5 text-ann font-semibold text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-blaze" aria-hidden />
            {t("noDate")}
          </span>
          {bestMonths.length > 0 && (
            <span className="ml-auto rounded-full bg-ok-soft px-2.5 py-0.5 text-ann font-medium text-ok-ink">
              {t("bestMonths", { months: monthsLabel(bestMonths, locale) })}
            </span>
          )}
        </div>
        <p className="mt-2 text-body text-ink-soft">{t("noDateHint")}</p>
        {bestMonths.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {bestMonths.map((m) => {
              const year = new Date().getFullYear();
              const iso = `${year}-${String(m).padStart(2, "0")}-01`;
              return (
                <Link
                  key={m}
                  href={withLocale(locale, `/route/${route.id}?start=${iso}&span=${daysNeeded}`)}
                  className="rounded-full border border-line bg-card px-3 py-1 text-ann font-medium text-ink-soft shadow-card transition hover:-translate-y-0.5 hover:border-brand/40 hover:bg-brand hover:text-card"
                  title={t("monthChipTitle", {
                    year,
                    m,
                    month: locale === "zh" ? String(m) : EN_MONTHS[m - 1],
                  })}
                >
                  {t("monthChip", { month: monthName(m, locale) })}
                </Link>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  const v = availability.verdict;
  const closure = route.id === "siguniang-dafeng" && v === "blocked"
    ? availability.hits.find(h => h.window.level === "blocked" && h.window.span.type === "dates")
    : undefined;
  const suggestion = windows[0];
  const tone =
    v === "blocked"
      ? {
          surface: "aurora-danger border-danger/25",
          pill: "border-danger/25 bg-danger-soft text-danger-ink",
          iconTone: "danger" as const,
        }
      : v === "restricted"
        ? {
            surface: "aurora-advisory border-advisory/25",
            pill: "border-advisory/25 bg-advisory-soft text-advisory-ink",
            iconTone: "restricted" as const,
          }
        : v === "advisory"
          ? {
              surface: "aurora-warn border-warn/25",
              pill: "border-warn/25 bg-warn-soft text-warn-ink",
              iconTone: "advisory" as const,
            }
          : v === "unknown"
            ? {
                surface: "aurora-neutral border-dashed border-line",
                pill: "border-line bg-paper text-ink-faint",
                iconTone: "unknown" as const,
              }
            : {
                surface: "aurora-ok border-ok/25",
                pill: "border-ok/25 bg-ok-soft text-ok-ink",
                iconTone: "ok" as const,
              };

  return (
    <section
      id="sec-verdict"
      className={`scroll-mt-12 rounded-lg border p-4 shadow-card ${tone.surface}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-ann font-semibold ${tone.pill}`}
        >
          <VerdictIcon tone={tone.iconTone} className="size-3.5" />
          {verdictMeta(v, locale).label}
        </span>
      </div>

      <p className="mt-2 text-h font-semibold leading-snug tracking-tight text-ink">
        {closure ? t("closure", { date: closure.coveredFrom.replaceAll("-", ".") }) : availability.headline}
      </p>

      {!closure && v !== "blocked" && availability.reasons.length > 0 && (
        <p className="mt-1.5 text-body leading-relaxed text-ink-soft">{availability.reasons[0]}</p>
      )}

      {requestedDays !== undefined && requestedDays > availability.days && (
        <p className="mt-2 rounded-md border border-line/70 bg-card/70 px-2.5 py-1.5 text-ann leading-snug text-ink-faint">
          {t("cappedRange", { covered: availability.days, requested: requestedDays })}
        </p>
      )}

      {(windows.length > 0 || bestMonths.length > 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {suggestion && (
            <div>
              <Link className="inline-flex rounded-md border border-danger/25 bg-card px-3 py-2 text-body font-semibold text-danger-ink"
                href={withLocale(locale, `/route/${route.id}?start=${suggestion.start}&span=${daysNeeded}`)}>
                {t("shift", { date: suggestion.start.replaceAll("-", ".") })}
              </Link>
              <p className="mt-1 text-aux text-ink-soft">
                {verdictMeta(suggestion.verdict, locale).label} · {suggestion.endsBeforeClosure ? t("deadline", {
                  n: daysNeeded, date: addDays(suggestion.end, 1 - daysNeeded).replaceAll("-", "."),
                }) : t("recheckWindow")}
              </p>
            </div>
          )}
          {v !== "blocked" && bestMonths.length > 0 && (
            <span className="rounded-full border border-ok/20 bg-ok-soft px-2.5 py-1 text-ann font-semibold text-ok-ink">
              {t("bestMonths", { months: monthsLabel(bestMonths, locale) })}
            </span>
          )}
        </div>
      )}

      {availability.reasons.length > (v === "blocked" ? 0 : 1) && (
        <details className="mt-2 border-t border-line-soft pt-1.5">
          <summary className="cursor-pointer list-none text-ann font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
            {closure ? t("basis") : t("whyVerdict", { n: availability.reasons.length })}

          </summary>
          <ul className="mt-1.5 space-y-1">
            {closure?.window.sourceUrl && <li><a className="text-brand underline" href={closure.window.sourceUrl} target="_blank" rel="noopener noreferrer">{t("basis")} ↗</a></li>}
            {availability.reasons.map((r, i) => (
              <li key={i} className="text-aux leading-relaxed text-ink-soft">
                {r}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/* ────────────────────  §3.3 关键数字  ──────────────────── */

/**
 * 关键数字
 * ========
 *
 * 旧版是四张独立的卡（`grid-cols-2 lg:grid-cols-4`），四张卡四种边框、
 * 四种副行 —— 四块同尺寸的方块反而看不出哪个数更重要。
 *
 * 现在合成一张卡、四列、中间用 1px 竖线分隔，每个数下面带一条刻度：
 *   · 里程：官方值 vs 图示轨迹的长度比例（差 8% 以上才显示，且写明差在哪）
 *   · 天数：4 格刻度，亮起"最可能的天数"
 *   · 爬升：爬升在总升降里的占比（另一半是下降）
 *   · 海拔：相对 5,000m 的位置，以及"高海拔"提示
 * 刻度条不是装饰 —— 它让"50km 算长还是短"这种问题在一眼之内有答案。
 */
export function StatsCard({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { intensity } = route;

  const estimated = (field: string) => route.provenance.fieldConfidence?.[field] === "low";
  const ESTIMATE_TITLE = t("estimateTitle");

  const surveyedProfile = route.geometry.profileQuality === "surveyed";
  const trackLengthKm = route.geometry.lengthKm;
  const distanceKm = intensity.distanceKm;
  const lengthGap =
    distanceKm !== null &&
    distanceKm > 0 &&
    trackLengthKm !== null &&
    Math.abs(trackLengthKm - distanceKm) / distanceKm > 0.08;
  const trackPct =
    distanceKm !== null && distanceKm > 0 && trackLengthKm !== null
      ? Math.round((trackLengthKm / distanceKm) * 100)
      : null;

  const mileageSub = lengthGap
    ? t("subTrackGap", { km: km(trackLengthKm), pct: 100 - (trackPct ?? 0) })
    : trackLengthKm !== null
      ? t("subTrack", { km: km(trackLengthKm) })
      : undefined;
  const mileageTitle = t("titleMileage");

  const profileMaxAltM = route.geometry.profileMaxAltM;
  const altitudeTitle = !surveyedProfile
    ? t("titleAltSchematic")
    : route.geometry.profileConsistent === false && profileMaxAltM !== null
      ? t("titleAltInconsistent")
      : undefined;

  const daysMin = intensity.daysMin;
  const daysMax = intensity.daysMax;
  const daysTicks =
    daysMin !== null && daysMax !== null && daysMax <= 6
      ? { lit: daysMin, total: daysMax }
      : null;

  const ascent = intensity.totalAscentM;
  const descent = intensity.totalDescentM;
  const climbPct =
    ascent !== null && descent !== null && ascent + descent > 0
      ? Math.round((ascent / (ascent + descent)) * 100)
      : null;

  const maxAlt = intensity.maxAltitudeM;
  const altPct = maxAlt !== null ? Math.min(100, Math.round((maxAlt / 5000) * 100)) : null;
  const altTag =
    maxAlt !== null && maxAlt >= 5000
      ? { text: t("altTagExtreme"), cls: "text-danger-ink" }
      : maxAlt !== null && maxAlt >= 4000
        ? { text: t("altTagHigh"), cls: "text-warn-ink" }
        : null;

  const cells = [
    {
      label: t("kpiDistance"),
      value: distanceKm === null ? UNKNOWN : `${distanceKm}`,
      unit: "km",
      est: estimated("intensity.distanceKm"),
      meter: trackPct,
      meterTone: "bg-brand/70",
      sub: mileageSub,
      title: mileageTitle,
    },
    {
      label: t("kpiDays"),
      value: daysMin !== null && daysMax !== null ? `${daysMin}–${daysMax}` : UNKNOWN,
      unit: t("unitDays"),
      est: estimated("intensity.daysMax"),
      ticks: daysTicks,
      sub: daysTicks ? t("subDaysStable") : undefined,
      title: t("titleDays"),
    },
    {
      label: t("kpiAscent"),
      value: ascent === null ? UNKNOWN : `+${ascent.toLocaleString()}`,
      unit: "m",
      est: estimated("intensity.totalAscentM"),
      meter: climbPct,
      meterTone: "bg-warn/70",
      sub: descent === null ? undefined : t("subDescent", { n: descent.toLocaleString() }),
      title: t("titleClimb"),
    },
    {
      label: t("kpiMaxAlt"),
      value: maxAlt === null ? UNKNOWN : maxAlt.toLocaleString(),
      unit: "m",
      est: estimated("intensity.maxAltitudeM"),
      meter: altPct,
      meterTone: "bg-warn",
      sub: altTag?.text ?? (!surveyedProfile ? t("subOfficial") : undefined),
      subTone: altTag?.cls,
      title: altitudeTitle,
    },
  ];

  return (
    <section
      id="sec-stats"
      className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
    >
      <SectionHead icon="numbers" title={t("statsTitle")} meta={t("statsMeta")} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-4 sm:gap-x-0">
        {cells.map((c, i) => (
          <div
            key={c.label}
            className={`min-w-0 ${i > 0 ? "sm:border-l sm:border-line-soft sm:pl-4" : ""}`}
          >
            <div className="flex items-center gap-1 text-ann text-ink-faint">
              <span>{c.label}</span>
              {c.est && c.value !== UNKNOWN && (
                <span
                  title={ESTIMATE_TITLE}
                  className="cursor-help rounded-full bg-line-soft px-1 py-px font-medium"
                >
                  {t("estimateBadge")}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="font-mono text-kpi font-bold tracking-tight tabular-nums text-ink">
                {c.value}
              </span>
              <span className="text-aux text-ink-faint">{c.unit}</span>
            </div>

            {c.meter !== null && c.meter !== undefined && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-deep">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${c.meterTone}`}
                  style={{ width: `${Math.max(4, Math.min(100, c.meter))}%` }}
                />
              </div>
            )}

            {c.ticks && (
              <div className="mt-2 flex gap-1">
                {Array.from({ length: Math.max(c.ticks.total, 4) }, (_, k) => (
                  <span
                    key={k}
                    className={`h-1.5 flex-1 rounded-full ${k < c.ticks!.lit ? "bg-brand" : "bg-paper-deep"}`}
                  />
                ))}
              </div>
            )}

            {c.sub && (
              <div
                className={`mt-1 truncate text-ann ${c.subTone ?? "text-ink-faint"}`}
                title={c.title ?? undefined}
              >
                {c.sub}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────  什么时候能去  ──────────────────── */

/**
 * 季节卡
 * ======
 *
 * 数据里 `season.bestMonths / okMonths / closedMonths` 一直是三个数字数组，
 * 旧界面只有「建议穿越窗口」一段文字 —— 一条线"几月能走"这件事，
 * 用文字永远说不清。十二格色块是最省眼力的表达：纵向一次扫完。
 */
export function SeasonCard({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { bestMonths, okMonths, closedMonths } = route.season;
  const best = new Set(bestMonths);
  const ok = new Set(okMonths);
  const closed = new Set(closedMonths);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);

  return (
    <section
      id="sec-season"
      className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
    >
      <SectionHead
        icon="calendar"
        title={t("seasonTitle")}
        meta={
          bestMonths.length > 0
            ? t("bestMonths", { months: monthsLabel(bestMonths, locale) })
            : undefined
        }
      />

      <div className="flex gap-1.5">
        {months.map((m) => {
          const tone = best.has(m)
            ? "border-ok/35 bg-ok-soft font-semibold text-ok-ink"
            : ok.has(m)
              ? "border-warn/35 bg-warn-soft font-medium text-warn-ink"
              : closed.has(m)
                ? "border-line bg-paper text-ink-faint"
                : "border-dashed border-line bg-card text-ink-faint";
          return (
            <div
              key={m}
              className={`flex-1 rounded-md border py-2 text-center font-mono text-ann tabular-nums transition-transform duration-150 hover:-translate-y-0.5 ${tone}`}
              title={
                best.has(m)
                  ? t("monthTitleBest", { m, month: monthName(m, locale) })
                  : ok.has(m)
                    ? t("monthTitleOk", { m, month: monthName(m, locale) })
                    : closed.has(m)
                      ? t("monthTitleClosed", { m, month: monthName(m, locale) })
                      : t("monthTitleUnknown", { m, month: monthName(m, locale) })
              }
            >
              {m}
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-ann text-ink-faint">
        {bestMonths.length > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-ok-soft ring-1 ring-ok/30" aria-hidden />
            {t("legendBest", { months: monthsLabel(bestMonths, locale) })}
          </span>
        )}
        {okMonths.length > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-warn-soft ring-1 ring-warn/30" aria-hidden />
            {t("legendOk", { months: monthsLabel(okMonths, locale) })}
          </span>
        )}
        {closedMonths.length > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-paper ring-1 ring-line" aria-hidden />
            {t("legendClosed", { months: monthsLabel(closedMonths, locale) })}
          </span>
        )}
      </div>
    </section>
  );
}

/* ────────────────────  §3.7 来源卡  ──────────────────── */

/**
 * 字段路径 → 文案键。
 *
 * `fieldConfidence` 里存的是 `intensity.totalAscentM` 这种路径，
 * 直接铺到界面上没人看得懂；但「哪些字段我们没把握」这件事本身很重要 ——
 * 它是这个站唯一诚实的自我评价渠道。
 */
const FIELD_KEY: Record<string, string> = {
  "intensity.distanceKm": "field.distance",
  "intensity.totalAscentM": "field.ascent",
  "intensity.totalDescentM": "field.descent",
  "intensity.maxAltitudeM": "field.maxAltitude",
  "intensity.daysMin": "field.daysMin",
  "intensity.daysMax": "field.daysMax",
  "intensity.difficulty": "field.difficulty",
  "permit.status": "field.permitStatus",
  "permit.requirements": "field.permitRequirements",
  "season.bestMonths": "field.bestMonths",
  "logistics.camps": "field.camps",
  "logistics.lightPackPossible": "field.lightPack",
  "access.lodging": "field.lodging",
  "safety.signalCoverage": "field.signal",
};

/**
 * 来源与时效
 * ==========
 *
 * 这一块的价值是"让人看出哪条信息是新的、哪条可能已经过期"，
 * 但它的体量也最大：十几条来源 + 低置信清单 + 免责/轨迹/授权四段长文，
 * 默认展开会把右栏最后两屏全占掉，还会把「实测」挤到看不见的位置。
 *
 * 所以整块做成一个默认收起的 `<details>`：summary 本身就承担标题行，
 * 展开后先给"新鲜度"结论（过期几条、核实多久前），再列来源。
 */
export function SourcesCard({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { provenance } = route;
  const staleAfterDays = 180;
  const today = new Date();

  const ageDays = (iso: string) =>
    Math.floor((today.getTime() - new Date(iso).getTime()) / 86_400_000);

  const staleCount = provenance.sources.filter((s) => ageDays(s.fetchedAt) > staleAfterDays).length;
  const verifyAge = daysSinceVerification(provenance.lastVerifiedAt);

  const low = Object.entries(provenance.fieldConfidence ?? {})
    .filter(([, v]) => v === "low")
    .map(([k]) => (FIELD_KEY[k] ? t(FIELD_KEY[k]) : k));

  return (
    <details
      id="sec-sources"
      className="group scroll-mt-12 rounded-lg border border-line bg-card shadow-card"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 p-3.5 [&::-webkit-details-marker]:hidden">
        <span className="text-ink-faint" aria-hidden>
          <PaneIcon name="sources" />
        </span>
        <span className="text-body font-semibold text-ink">{t("sourcesTitle")}</span>
        <span className="ml-auto text-ann text-ink-faint">
          {t("sourcesSummary", { n: provenance.sources.length, age: verifyAge })}
        </span>
        <span
          className="text-ann text-ink-faint transition group-open:rotate-180"
          aria-hidden
        >
          ▾
        </span>
      </summary>

      <div className="px-3.5 pb-3.5">
        {/*
          核实年龄直接决定判定能断言到多远。
          超过保鲜期后，标为「正常开放」的线会被降级成「无法判断」——
          这个后果用户看不见原因就会当成 bug，所以展开后第一句就说。
        */}
        {verifyAge > OPEN_ENDED_TRUST_DAYS && (
          <p className="mb-2 rounded-md border border-warn/25 bg-warn-soft px-2.5 py-1.5 text-aux text-warn-ink">
            {t("staleWarningA", { days: OPEN_ENDED_TRUST_DAYS })}
            <b className="font-medium">{t("staleWarningB")}</b>
            {t("staleWarningC")}
          </p>
        )}

        {/*
          只展开最新 3 条，其余折叠。
          一条线动辄二三十条来源，全铺开会把右栏淹掉 —— 而用户看这一块
          通常只想确认"最近官方说了什么"，不是要读完整书目。
        */}
        <SourceList sources={provenance.sources} locale={locale} collapsedAfter={3} />

        {low.length > 0 && (
          <p className="mb-2 mt-2 rounded-md bg-line-soft px-2.5 py-1.5 text-aux text-ink-soft">
            <b className="font-medium">{t("lowConfidence")}</b>
            {t("lowConfidenceBody", { list: low.join(t("listJoin")) })}
          </p>
        )}

        <div className="mt-2 space-y-1.5 border-t border-line-soft pt-2.5 text-aux text-ink-faint">
          {staleCount > 0 && (
            <p className="text-warn-ink">
              {t("staleSources", { n: staleCount, days: staleAfterDays })}
            </p>
          )}
          <p>
            <b className="font-medium text-ink-soft">{t("disclaimer")}</b>
            {t("disclaimerA")}{" "}
            <b className="font-medium text-ink-soft">{t("disclaimerB")}</b>
            {t("disclaimerC")}
          </p>
          {route.geometry.note && (
            <p>
              <b className="font-medium text-ink-soft">{t("track")}</b>
              {route.geometry.note}
            </p>
          )}
          <p>{t("credit")}</p>
        </div>
      </div>
    </details>
  );
}
