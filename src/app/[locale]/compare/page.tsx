import { mappedDays } from "@/lib/daily";
import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { AltitudeProfile } from "@/components/AltitudeProfile";
import { GateTags } from "@/components/bits";
import { MonthTimeline } from "@/components/MonthTimeline";
import { availabilityFor, daysNeededFor, verdictMeta } from "@/lib/availability";
import { altShort, ascent, days as fmtDays, km, shortDate, UNKNOWN } from "@/lib/display";
import { getAllRoutes, getRouteById } from "@/lib/db";
import { localizeRoutes } from "@/lib/localize";
import { toQuery, toSearchParams, tripQuery, tripSpan, tripStart } from "@/lib/urls";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy, type Translator } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";
import {
  confidenceLabel,
  crowdLabel,
  guideLabel,
  permitStatusLabel,
  permitStatusSeverity,
  regionGroupLabel,
  trailTypeLabel,
  type Route,
} from "@/lib/schema";

/**
 * 对比视图
 * ========
 *
 * 这是整个工具的收口：前面所有结构化工作的目的，就是让"选哪条"变成
 * 一眼能看完的一张表。
 *
 * 一条最重要的设计纪律（见 docs/PRD.md §5.6）：
 *
 *   **"未核实"必须显式标注，不能留空。**
 *
 * 对比时最危险的事，是把"没数据"误读成"没问题"。所以：
 *   - 未知单元格写「未核实」，不写 "—"，更不写空白
 *   - 有未知值的行会被标出来
 *   - 顶部汇总"这张表里有几处是未知的"
 */

export const dynamic = "force-dynamic";

/* 页面级 metadata（标题/描述 + hreflang）。中英两份写在一起，漏一个键会编译报错。 */
const META = copy({
  zh: {
    title: "路线对比",
    description:
      "把 2–3 条徒步路线放在一张表里对比：里程、爬升、最高海拔、难度、窗口期、准入要求；未核实的字段会逐格标出来，而不是留空。",
  },
  en: {
    title: "Compare routes",
    description:
      "Put two or three hiking routes side by side: distance, total ascent, max elevation, difficulty, season windows and access requirements. Unverified cells are marked explicitly instead of left blank.",
  },
});

const COPY = copy({
  zh: {
    emptyTitle: "至少需要选 2 条路线才能对比",
    emptyBack: "回到列表挑路线",
    title: "对比 {n} 条路线",
    allVerified: "✓ 所有字段均已核实",
    unknownWarn: "⚠ 表中有 {n} 处「未核实」—— 别把没数据当成没问题",
    backList: "← 回到列表",
    windowPeriod: "{name} · 窗口期",
    fieldHeader: "字段",
    hardGates: "硬门槛",
    unverified: "未核实",
    unverifiedTitle: "这个字段我们没能核实到可靠出处",
    rowUnknownTitle: "此行有未核实项",
    backLibrary: "← 回到路线库",
    backShort: "← 路线库",

    groupAccess: "准入",
    groupIntensity: "强度",
    groupWindow: "窗口期",
    groupTransport: "交通",
    groupLogistics: "后勤",
    groupSafety: "安全",
    groupConfidence: "可信度",

    rowStatus: "行程准入",
    rowUsualStatus: "常态准入",
    rowDays: "天数",
    rowDistance: "总里程",
    rowAscent: "累计爬升",
    rowMaxAltitude: "最高海拔",
    rowDifficulty: "难度",
    rowAcclimatization: "建议适应",
    rowBestMonths: "最佳月份",
    rowClosedMonths: "封山月份",
    rowPermit: "许可",
    rowGuide: "向导",
    rowHorses: "马帮",
    rowNearestCity: "最近城市",
    rowTrailhead: "到登山口",
    rowSelfDrive: "可自驾",
    rowLightPack: "能否轻装",
    rowResupply: "补给点",
    rowWater: "水源",
    rowEscape: "下撤路线",
    rowHospital: "医疗机构参考",
    rowSatellite: "卫星通讯",
    rowSignal: "手机信号",
    rowCrowd: "人流量",
    rowConfidence: "整体可信度",
    rowSources: "来源条数",
    rowLastVerified: "最近核实",

    noneRequired: "无需",
    must: "必须",
    carryOwn: "可自行背负",
    yes: "可以",
    no: "不可以",
    recommended: "建议携带",
    notRequired: "非必需",
    heavyPack: "需全程重装",
    driveHours: "{n} 小时车程",
    sourcesCount: "{n} 条",
    monthSep: "、",
    monthSuffix: " 月",
  },
  en: {
    emptyTitle: "Pick at least two routes to compare",
    emptyBack: "Back to the list to choose routes",
    title: "Comparing {n} routes",
    allVerified: "✓ Every field is verified",
    unknownWarn: "⚠ {n} “unverified” cells in this table — no data is not the same as no problem",
    backList: "← Back to the list",
    windowPeriod: "{name} · season window",
    fieldHeader: "Field",
    hardGates: "Hard requirements",
    unverified: "Unverified",
    unverifiedTitle: "We could not verify this field against a reliable source",
    rowUnknownTitle: "This row has unverified cells",
    backLibrary: "← Back to the route library",
    backShort: "← Routes",

    groupAccess: "Access",
    groupIntensity: "Effort",
    groupWindow: "Season",
    groupTransport: "Transport",
    groupLogistics: "Logistics",
    groupSafety: "Safety",
    groupConfidence: "Confidence",

    rowStatus: "Trip access",
    rowUsualStatus: "General access",
    rowDays: "Days",
    rowDistance: "Total distance",
    rowAscent: "Total ascent",
    rowMaxAltitude: "Max elevation",
    rowDifficulty: "Difficulty",
    rowAcclimatization: "Suggested acclimatization",
    rowBestMonths: "Best months",
    rowClosedMonths: "Closed months",
    rowPermit: "Permits",
    rowGuide: "Guide",
    rowHorses: "Pack animals",
    rowNearestCity: "Nearest city",
    rowTrailhead: "To trailhead",
    rowSelfDrive: "Self-drive",
    rowLightPack: "Light pack possible",
    rowResupply: "Resupply points",
    rowWater: "Water sources",
    rowEscape: "Escape routes",
    rowHospital: "Medical facilities",
    rowSatellite: "Satellite communicator",
    rowSignal: "Mobile signal",
    rowCrowd: "Crowd level",
    rowConfidence: "Overall confidence",
    rowSources: "Sources",
    rowLastVerified: "Last verified",

    noneRequired: "None required",
    must: "Required",
    carryOwn: "Carry your own",
    yes: "Yes",
    no: "No",
    recommended: "Recommended",
    notRequired: "Not required",
    heavyPack: "Full pack required",
    driveHours: "{n} h drive",
    sourcesCount: "{n} sources",
    monthSep: ", ",
    monthSuffix: "",
  },
});

/**
 * 月份列表：中文「7、8 月」，英文「Jul, Aug」。
 * 月份名交给 Intl，不手写 12 个词；分隔符与「月」后缀从 copy 取，不在这里拼中文。
 */
function monthList(months: number[], locale: Locale, t: Translator): string | null {
  if (months.length === 0) return null;
  const sep = t("monthSep");
  if (locale === "zh") return `${months.join(sep)}${t("monthSuffix")}`;
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
  const names = months.map((m) => fmt.format(new Date(Date.UTC(2024, m - 1, 1))));
  return `${names.join(sep)}${t("monthSuffix")}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = await pageLocale(params);
  const zh = pickCopy("zh", META);
  const en = pickCopy("en", META);
  return pageMetadata({
    locale,
    path: "/compare",
    title: { zh: zh("title"), en: en("title") },
    description: { zh: zh("description"), en: en("description") },
  });
}

export default async function ComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await pageLocale(params);
  const t = pickCopy(locale, COPY);
  const sp = await searchParams;
  const startISO = tripStart(sp);
  const span = tripSpan(sp, 0) || null;
  const trip = tripQuery(startISO, span);
  const raw = sp.c;
  const ids = (raw === undefined ? [] : Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 3);

  const libraryParams = toSearchParams(sp);
  libraryParams.delete("c");
  libraryParams.delete("compare");
  libraryParams.set("browse", "1");
  for (const id of ids) libraryParams.append("compare", id);
  const libraryHref = withLocale(locale, toQuery(libraryParams));

  // 译文 overlay 在数据层叠加：路线名、地区、许可说明、后勤与安全字段都在这里换语言。
  const routes = localizeRoutes(
    ids.map((id) => getRouteById(id)).filter((r): r is Route => r !== null),
    locale,
  );

  if (routes.length < 2) {
    return (
      <Shell locale={locale} libraryHref={libraryHref}>
        <div className="rounded-lg border border-dashed border-line bg-paper px-6 py-16 text-center">
          <p className="text-sub text-ink-soft">{t("emptyTitle")}</p>
          <Link
            href={libraryHref}
            className="mt-5 inline-block rounded-full bg-ink px-4 py-2 text-body font-medium text-white"
          >
            {t("emptyBack")}
          </Link>
        </div>
      </Shell>
    );
  }

  const rows = buildRows(routes, locale, t, startISO, span);
  const unknownCount = rows.reduce((acc, r) => acc + unknownCells(r), 0);

  return (
    <Shell locale={locale} libraryHref={libraryHref}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-display font-normal tracking-tight text-ink">
            {t("title", { n: routes.length })}
          </h1>
          <p className="mt-2 text-body">
            {unknownCount === 0 ? (
              <span className="inline-flex items-center rounded-full border border-ok/25 bg-ok-soft px-3 py-0.5 text-aux font-semibold text-ok-ink">
                {t("allVerified")}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-warn/25 bg-warn-soft px-3 py-0.5 text-aux font-semibold text-warn-ink">
                {t("unknownWarn", { n: unknownCount })}
              </span>
            )}
          </p>
        </div>
        <Link
          href={libraryHref}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-aux font-semibold text-ink-soft shadow-card transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand"
        >
          {t("backList")}
        </Link>
      </div>

      {/* 顶部剖面并排 */}
      <div className="mb-6 grid gap-4" style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0,1fr))` }}>
        {routes.map((r) => (
          <div key={r.id} className="rounded-lg border border-line-soft bg-card p-3">
            <Link
              href={withLocale(locale, `/route/${r.id}${trip}`)}
              className="text-body font-medium text-ink hover:text-brand"
            >
              {r.name}
            </Link>
            <div className="mt-2">
              <AltitudeProfile
                profile={mappedDays(r)}
                maxAltitudeM={r.intensity.maxAltitudeM}
                variant="spark"
                locale={locale}
              />
            </div>
          </div>
        ))}
      </div>

      {/* 月份并排 */}
      <div className="mb-7 grid gap-4" style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0,1fr))` }}>
        {routes.map((r) => (
          <div key={r.id}>
            <div className="mb-1.5 text-ann text-ink-faint">
              {t("windowPeriod", { name: r.name })}
            </div>
            <MonthTimeline
              best={r.season.bestMonths}
              ok={r.season.okMonths}
              closed={r.season.closedMonths}
              variant="full"
              locale={locale}
            />
          </div>
        ))}
      </div>

      {/* 主对比表 */}
      <div className="overflow-x-auto rounded-lg border border-line bg-card">
        <table className="w-full min-w-[560px] border-collapse text-body">
          <thead>
            <tr className="border-b border-line">
              <th className="sticky left-0 z-10 w-[104px] bg-card px-4 py-3 text-left text-ann font-normal text-ink-faint">
                {t("fieldHeader")}
              </th>
              {routes.map((r) => (
                <th key={r.id} className="px-4 py-3 text-left align-bottom">
                  <Link
                    href={withLocale(locale, `/route/${r.id}${trip}`)}
                    className="text-body font-semibold text-ink hover:text-brand"
                  >
                    {r.name}
                  </Link>
                  <div className="mt-0.5 text-ann font-normal text-ink-faint">
                    {regionGroupLabel(r.location.regionGroup, locale)} ·{" "}
                    {trailTypeLabel(r.trail.type, locale)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row key={row.label} row={row} count={routes.length} t={t} />
            ))}
          </tbody>
        </table>
      </div>

      {/* 硬门槛单独强调 */}
      <div className="mt-7">
        <h2 className="mb-3 text-body font-semibold tracking-tight text-ink">{t("hardGates")}</h2>
        <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0,1fr))` }}>
          {routes.map((r) => (
            <div key={r.id} className="rounded-lg border border-line-soft bg-card px-3.5 py-3">
              <div className="text-aux font-medium text-ink">{r.name}</div>
              <div className="mt-2">
                <GateTags route={r} locale={locale} />
              </div>
              {r.permit.note && (
                <p className="mt-2 text-aux text-ink-soft">{r.permit.note}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

/* ────────────────────────  行定义  ──────────────────────── */

interface Row {
  group: string;
  label: string;
  /** null = 未核实。绝不用空字符串冒充未知。 */
  values: (string | null)[];
  /** 可选的逐格严重度，用于着色（目前只有「准入状态」行用） */
  severities?: ("ok" | "warn" | "danger" | "unknown")[];
}

type Getter = (r: Route) => string | null;

function unknownCells(row: Row): number {
  return row.values.filter((v, i) => v === null || row.severities?.[i] === "unknown").length;
}

function buildRows(
  routes: Route[],
  locale: Locale,
  t: Translator,
  startISO: string | null,
  span: number | null,
): Row[] {
  /*
   * 准入状态单独拎出来做第一行，并且带上逐格严重度用于着色。
   * 对比三条线时，"其中一条现在去不了"应该是扫一眼就看到的，
   * 而不是要在一堆等宽文字里逐行读。
   */
  const access = routes.map((r) => {
    if (!startISO) {
      if (r.permit.itinerarySuspended) return { value: r.trail.summary, severity: "danger" as const };
      return {
        value: r.permit.status ? permitStatusLabel(r.permit.status, locale) : null,
        severity: permitStatusSeverity(r.permit.status),
      };
    }
    const trip = availabilityFor(r, startISO, span ?? daysNeededFor(r), locale);
    const { label, tone } = verdictMeta(trip.verdict, locale);
    const status = trip.verdict === "unknown" || trip.verdict === "blocked" ? trip.headline : label;
    return {
      value: `${trip.from} · ${fmtDays(trip.days, trip.days, locale)} · ${status}`,
      severity: tone === "advisory" || tone === "restricted" ? "warn" as const : tone,
    };
  });
  const statusRow: Row = {
    group: "access",
    label: t(startISO ? "rowStatus" : "rowUsualStatus"),
    values: access.map((a) => a.value),
    severities: access.map((a) => a.severity),
  };

  // 列表分隔符跟语言走：中文顿号/分号，英文逗号/分号
  const listSep = locale === "zh" ? "、" : ", ";
  const clauseSep = locale === "zh" ? "；" : "; ";

  const defs: { group: string; label: string; get: Getter }[] = [
    { group: "intensity", label: t("rowDays"), get: (r) => fmtDays(r.intensity.daysMin, r.intensity.daysMax, locale) },
    { group: "intensity", label: t("rowDistance"), get: (r) => km(r.intensity.distanceKm) },
    { group: "intensity", label: t("rowAscent"), get: (r) => ascent(r.intensity.totalAscentM) },
    { group: "intensity", label: t("rowMaxAltitude"), get: (r) => altShort(r.intensity.maxAltitudeM) },
    {
      group: "intensity",
      label: t("rowDifficulty"),
      get: (r) => (r.intensity.difficulty === null ? null : `${r.intensity.difficulty}/5`),
    },
    {
      group: "intensity",
      label: t("rowAcclimatization"),
      get: (r) =>
        r.intensity.acclimatizationDays === null
          ? null
          : fmtDays(r.intensity.acclimatizationDays, r.intensity.acclimatizationDays, locale),
    },

    {
      group: "window",
      label: t("rowBestMonths"),
      get: (r) => monthList(r.season.bestMonths, locale, t),
    },
    {
      group: "window",
      label: t("rowClosedMonths"),
      get: (r) => monthList(r.season.closedMonths, locale, t),
    },

    {
      group: "access",
      label: t("rowPermit"),
      get: (r) =>
        r.permit.types.length
          ? r.permit.types.join(listSep)
          : r.permit.required === false
            ? t("noneRequired")
            : null,
    },
    {
      group: "access",
      label: t("rowGuide"),
      get: (r) => (r.permit.guideRequired ? guideLabel(r.permit.guideRequired, locale) : null),
    },
    {
      group: "access",
      label: t("rowHorses"),
      get: (r) =>
        r.permit.horseRequired === null ? null : r.permit.horseRequired ? t("must") : t("carryOwn"),
    },

    { group: "transport", label: t("rowNearestCity"), get: (r) => r.access.nearestCity },
    {
      group: "transport",
      label: t("rowTrailhead"),
      get: (r) =>
        r.access.driveHoursFromCity === null
          ? null
          : t("driveHours", { n: r.access.driveHoursFromCity }),
    },
    {
      group: "transport",
      label: t("rowSelfDrive"),
      get: (r) =>
        r.access.selfDriveOk === null ? null : r.access.selfDriveOk ? t("yes") : t("no"),
    },

    {
      group: "logistics",
      label: t("rowLightPack"),
      get: (r) =>
        r.logistics.lightPackPossible === null
          ? null
          : r.logistics.lightPackPossible
            ? t("yes")
            : t("heavyPack"),
    },
    { group: "logistics", label: t("rowResupply"), get: (r) => r.logistics.resupplyPoints },
    { group: "logistics", label: t("rowWater"), get: (r) => r.logistics.waterSources },

    {
      group: "safety",
      label: t("rowEscape"),
      get: (r) => (r.safety.escapeRoutes.length ? r.safety.escapeRoutes.join(clauseSep) : null),
    },
    { group: "safety", label: t("rowHospital"), get: (r) => r.safety.nearestHospital },
    {
      group: "safety",
      label: t("rowSatellite"),
      get: (r) =>
        r.safety.satelliteRequired === null
          ? null
          : r.safety.satelliteRequired
            ? t("recommended")
            : t("notRequired"),
    },
    { group: "safety", label: t("rowSignal"), get: (r) => r.safety.signalCoverage },

    {
      group: "confidence",
      label: t("rowCrowd"),
      get: (r) => (r.provenance.crowdLevel ? crowdLabel(r.provenance.crowdLevel, locale) : null),
    },
    {
      group: "confidence",
      label: t("rowConfidence"),
      get: (r) => confidenceLabel(r.provenance.confidence, locale),
    },
    {
      group: "confidence",
      label: t("rowSources"),
      get: (r) => t("sourcesCount", { n: r.provenance.sources.length }),
    },
    {
      group: "confidence",
      label: t("rowLastVerified"),
      get: (r) => shortDate(r.provenance.lastVerifiedAt),
    },
  ];

  return [
    statusRow,
    ...defs.map((d) => ({
      group: d.group,
      label: d.label,
      values: routes.map((r) => {
        const v = d.get(r);
        // 归一化：空串与 UNKNOWN 都算「未核实」
        if (v === null || v === "" || v === UNKNOWN) return null;
        return v;
      }),
    })),
  ];
}

/* ────────────────────────  行渲染  ──────────────────────── */

function Row({ row, count, t }: { row: Row; count: number; t: Translator }) {
  const hasUnknown = unknownCells(row) > 0;
  // 全部相同（且都有值）→ 不是差异行
  const allKnownSame = !hasUnknown && new Set(row.values).size === 1;
  const differs = !allKnownSame;

  return (
    <tr className={`border-t border-line-soft ${differs ? "bg-paper" : ""}`}>
      <th className="sticky left-0 z-10 bg-inherit px-4 py-2.5 text-left align-top font-normal">
        <span className="flex items-center gap-1 text-aux text-ink-faint">
          {row.label}
          {/* 警告标记放在标签格里，不能单独占一列 —— 否则这一行会比其他行宽一格 */}
          {hasUnknown && (
            <span className="text-warn-ink" title={t("rowUnknownTitle")}>
              ⚠
            </span>
          )}
        </span>
      </th>
      {row.values.map((v, i) => {
        const sev = row.severities?.[i];
        return (
          <td key={i} className="px-4 py-2.5 align-top">
            {v === null ? (
              <span
                className="inline-flex items-center gap-1 text-aux italic text-ink-faint/80"
                title={t("unverifiedTitle")}
              >
                {t("unverified")}
              </span>
            ) : sev === "danger" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-danger-soft px-1.5 py-0.5 text-aux font-medium text-danger-ink">
                <span aria-hidden>⛔</span>
                {v}
              </span>
            ) : sev === "warn" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-warn-soft px-1.5 py-0.5 text-aux font-medium text-warn-ink">
                <span aria-hidden>⚠</span>
                {v}
              </span>
            ) : sev === "ok" ? (
              <span className="inline-flex items-center gap-1 text-body text-ink-soft">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok" />
                {v}
              </span>
            ) : (
              <span className="text-body text-ink-soft">{v}</span>
            )}
          </td>
        );
      })}
    </tr>
  );
}

/* ────────────────────────  外壳  ──────────────────────── */

function Shell({ locale, libraryHref, children }: { locale: Locale; libraryHref: string; children: React.ReactNode }) {
  // Shell 是独立组件，取不到页面作用域的变量 —— 这里自己查一次。
  // 它只是个计数，走的是内存里已加载的文档，没有额外开销。
  const routeCount = getAllRoutes().length;
  const t = pickCopy(locale, COPY);
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader
        routeCount={routeCount}
        actions={
          <Link
            href={libraryHref}
            aria-label={t("backLibrary")}
            className="library-return text-body font-medium text-brand transition hover:underline"
          >
            <span className="hidden sm:inline">{t("backLibrary")}</span>
            <span className="sm:hidden">{t("backShort")}</span>
          </Link>
        }
      />
      <main className="mx-auto max-w-[1180px] px-5 py-7 sm:px-8">{children}</main>
      <SiteFooter />
    </div>
  );
}
