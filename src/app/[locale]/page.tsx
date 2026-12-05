import Link from "next/link";

import { ChipBar } from "@/components/ChipBar";
import { CompareBar } from "@/components/CompareBar";
import { HeroBackdrop } from "@/components/HeroBackdrop";
import {
  ArrowRightIcon,
  CalendarIcon,
  CompassIcon,
  FilterSlidersIcon,
  SearchIcon,
  ShieldIcon,
  VerifiedBadgeIcon,
} from "@/components/Icons";
import { Logo } from "@/components/Logo";
import { OmniSearch } from "@/components/OmniSearch";
import { RegionPills } from "@/components/RegionPills";
import { RouteCard } from "@/components/RouteCard";
import { SearchLog } from "@/components/SearchLog";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import {
  TrailVaultShowcase,
  type VaultGlowKey,
  type VaultSlide,
} from "@/components/TrailVaultShowcase";
import { TripBar } from "@/components/TripBar";
import { fetchWeather, weatherAnchor, type WeatherDay } from "@/components/WeatherStrip";
import { availabilityFor, type Availability, daysNeededFor } from "@/lib/availability";
import { countReportsByRoute } from "@/lib/community/db";
import { getAllRoutes, getMeta, getRouteById, queryRoutes } from "@/lib/db";
import {
  altShort,
  days as fmtDays,
  km,
  permitSummary,
  shortDateTime,
} from "@/lib/display";
import { computeFacets } from "@/lib/facets";
import { isFilterEmpty, parseFilter } from "@/lib/filter";
import { localizeRoutes } from "@/lib/localize";
import { regionGroupLabel, type Route } from "@/lib/schema";
import {
  MAX_COMPARE,
  MAX_TRIP_DAYS,
  toggleHref,
  tripSpan,
  tripStart,
  type SearchParams,
} from "@/lib/urls";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";

export const dynamic = "force-dynamic";

const COPY = copy({
  zh: {
    filter: "筛选条件",
    filterActive: "已启用",
    filterSummary: "{matched} / {total} 条路线",
    routeUnit: "条路线",
    indexTitle: "源数据变化时会自动重建索引，无需手动操作",
    indexUpdated: "· 索引更新于 {date}",
    footer:
      "hikeer · 徒步路线情报。所有信息来自公开来源并逐条可回溯；标「未核实」的字段表示我们没能找到可靠出处，请勿理解为「没问题」。轨迹与点位数据 © OpenStreetMap contributors（ODbL），地形高程 © Open-Meteo / Copernicus DEM。",
    skipToMain: "跳到主内容",
    eyebrow: "{routes} 条精选路线 · {regions} 个地区 · {sources} 条可溯来源",
    eyebrowShort: "{routes} 路线 · {regions} 地区",
    heroLead: "循此苦旅，",
    heroAccent: "以达繁星。",
    heroBodyShort: "山野有期，行止有据。",
    heroBody:
      "山野有期，行止有据。汇集官方通告、实测轨迹与逐日窗口，为每一次启程确认前路可通。",
    samplesLabel: "热门路线直达",
    browseAll: "浏览全部 {n} 条路线",
    planCta: "查看全年窗口矩阵",
    safetyNotice: "本站内容仅供参考，不构成通行许可。户外有风险，出行需谨慎。",
    safetyDetail:
      "所有判定基于公开来源的结构化整理，非官方发布；准入状态会变化，出发前请再查一次官方公告。",
    searchPlaceholder: "搜路线名或地区…",
    searchLabel: "搜索路线",
    emptyQueryTitle: "库里还没有「{query}」",
    emptyFilterTitle: "这个组合下没有路线",
    emptyQueryHint: "已经把这个需求记下来了 —— 攒够同类需求会优先收录，到时候直接搜得到。",
    emptyFilterHint: "试试放宽一个条件 —— 又长又开放的线本来就不多",
    suggestReset: "取消全部筛选",
    suggestMid: "只看 4-7 天",
    suggestAlt: "只看海拔 4000+",
    noData: "还没有任何路线数据。",
    sampleMontBlanc: "环勃朗峰",
    sampleCamino: "朝圣之路",
    sampleKumano: "熊野古道",
    sampleEbc: "EBC 珠峰大本营",
    samplePaine: "百内 W 线",
    sampleMacLehose: "麦理浩径",
    sampleKailash: "冈仁波齐",
    pillar1Tag: "01 · 官方五态判定",
    pillar1Title: "查不到，就如实说不知道",
    pillar1Body:
      "区分自由进入、有风险、需手续、不可进入与无法判断五态。宁可标注未知，也不输出误导行程的猜测。",
    pillar2Tag: "02 · 逐日出发窗口",
    pillar2Title: "精确到出发日的行程校验",
    pillar2Body:
      "填入出发日期与天数，逐日比对封山期、许可窗口与未来 7 天山地天气，避免落地才发现封山。",
    pillar3Tag: "03 · 证据与地形可溯",
    pillar3Title: "每条结论都能点回官方原文",
    pillar3Body:
      "标注来源链接、核实时间与置信度；地图地形剖面严格区分实测轨迹与点位示意，不拼假数据。",
  },
  en: {
    filter: "Filters",
    filterActive: "Active",
    filterSummary: "{matched} / {total} routes",
    routeUnit: "routes",
    indexTitle: "The index rebuilds automatically when source data changes; no action needed.",
    indexUpdated: "· index updated {date}",
    footer:
      "hikeer · Hiking route intelligence. All information comes from public sources and is traceable item by item; a field marked “unverified” means we could not find a reliable source — do not read it as “no problem”. Track and waypoint data © OpenStreetMap contributors (ODbL); terrain elevation © Open-Meteo / Copernicus DEM.",
    skipToMain: "Skip to main content",
    eyebrow: "{routes} curated routes · {regions} regions · {sources} traceable sources",
    eyebrowShort: "{routes} trails · {regions} regions",
    heroLead: "Per aspera ",
    heroAccent: "ad astra.",
    heroBodyShort: "Every mountain has its season.",
    heroBody:
      "Every mountain has its season. Official notices, surveyed tracks, and day-by-day access windows — so you know the way is open before you set out.",
    samplesLabel: "Featured trails",
    browseAll: "Browse all {n} routes",
    planCta: "Open 12-month planner",
    safetyNotice: "For reference only — not an official permit. The outdoors carries risk; go prepared.",
    safetyDetail:
      "Every verdict summarizes public sources rather than issuing official clearance. Access rules shift; always verify the official notice before departure.",
    searchPlaceholder: "Search a route name or region…",
    searchLabel: "Search routes",
    emptyQueryTitle: "No route for “{query}” yet",
    emptyFilterTitle: "No routes match this combination",
    emptyQueryHint:
      "We have noted the request — once enough hikers ask for the same trail it gets prioritized.",
    emptyFilterHint: "Try loosening one filter — long, unrestricted trails are rare",
    suggestReset: "Clear all filters",
    suggestMid: "Only 4–7 days",
    suggestAlt: "Only above 4,000 m",
    noData: "No route data yet.",
    sampleMontBlanc: "Mont Blanc",
    sampleCamino: "Camino Francés",
    sampleKumano: "Kumano Kodo",
    sampleEbc: "Everest Base Camp",
    samplePaine: "Torres del Paine W",
    sampleMacLehose: "MacLehose Trail",
    sampleKailash: "Kailash Kora",
    pillar1Tag: "01 · Five-state verdicts",
    pillar1Title: "Honest when data is missing",
    pillar1Body:
      "Separates open, risk advisory, permit required, closed, and cannot determine — never masking uncertainty as green.",
    pillar2Tag: "02 · Exact-date checks",
    pillar2Title: "Day-by-day window validation",
    pillar2Body:
      "Enter your start date and trip span to verify every day against seasonal closures, permits, and 7-day trailhead weather.",
    pillar3Tag: "03 · Traceable evidence",
    pillar3Title: "Every claim links to its source",
    pillar3Body:
      "Shows publication dates, verification age, and geometry quality — keeping verified tracks separate from schematic lines.",
  },
});

const META = copy({
  zh: {
    title: "hikeer · 徒步路线情报",
    description: "把散落在游记里的徒步情报，变成可筛选、可对比、可回溯出处的结构化数据。",
  },
  en: {
    title: "hikeer · Hiking Route Intelligence",
    description:
      "Scattered trip reports turned into structured data you can filter, compare, and trace back to its source.",
  },
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = await pageLocale(params);
  const zh = pickCopy("zh", META);
  const en = pickCopy("en", META);
  return pageMetadata({
    locale,
    path: "/",
    title: { zh: zh("title"), en: en("title") },
    description: { zh: zh("description"), en: en("description") },
  });
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const locale = await pageLocale(params);
  const sp = await searchParams;
  const allRoutes = getAllRoutes();

  if (allRoutes.length === 0) return <NoData locale={locale} />;

  const reportCounts = countReportsByRoute();

  const q = first(sp.q)?.trim() ?? "";
  const browse = first(sp.browse) === "1";
  const startISO = tripStart(sp);
  const filter = parseFilter(sp);
  const filtered = !isFilterEmpty(filter);

  /* ── 落地页 ── */
  if (!q && !browse && startISO === null && !filtered) {
    return <Landing allRoutes={allRoutes} sp={sp} locale={locale} />;
  }

  /* ── 结果视图 ── */
  const explicitSpan = (() => {
    const n = Number.parseInt(first(sp.span) ?? "", 10);
    return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_TRIP_DAYS) : null;
  })();

  const spanFor = (r: Route) => tripSpan(sp, daysNeededFor(r));

  const tripQuery = (() => {
    const usp = new URLSearchParams();
    if (startISO) usp.set("start", startISO);
    if (explicitSpan) usp.set("span", String(explicitSpan));
    const qs = usp.toString();
    return qs ? `?${qs}` : "";
  })();

  let routes = queryRoutes(filter);

  const availabilityById = new Map<string, Availability>();
  if (startISO) {
    for (const r of allRoutes) {
      availabilityById.set(r.id, availabilityFor(r, startISO, spanFor(r), locale));
    }
  }
  const availOf = (id: string) => availabilityById.get(id);

  if (startISO && filter.excludeBlocked) {
    routes = routes.filter((r) => availOf(r.id)?.verdict !== "blocked");
  }

  const facets = computeFacets(filter);
  if (startISO) {
    const withExclude = queryRoutes({ ...filter, excludeBlocked: true });
    facets.excludeBlocked = withExclude.filter((r) => availOf(r.id)?.verdict !== "blocked").length;
  }

  const tripSummary = startISO
    ? { total: queryRoutes(filter).length, walkable: 0, restricted: 0, blocked: 0, unknown: 0 }
    : undefined;
  if (tripSummary) {
    for (const r of queryRoutes(filter)) {
      const v = availOf(r.id)?.verdict ?? "unknown";
      if (v === "open" || v === "advisory") tripSummary.walkable += 1;
      else if (v === "restricted") tripSummary.restricted += 1;
      else if (v === "blocked") tripSummary.blocked += 1;
      else tripSummary.unknown += 1;
    }
  }

  const compareIds = compareIdsOf(sp);
  const compareRoutes = compareIds
    .map((id) => getRouteById(id))
    .filter((r): r is Route => r !== null);

  const displayRoutes = localizeRoutes(routes, locale);
  const displayById = new Map(displayRoutes.map((r) => [r.id, r]));

  const weatherByRoute = new Map<string, { days: WeatherDay[]; label: string }>();
  await Promise.all(
    routes.map(async (r) => {
      const anchor = weatherAnchor(r.geometry, locale);
      if (!anchor) return;
      const w = await fetchWeather(anchor.lat, anchor.lon);
      if (w) {
        const label =
          weatherAnchor((displayById.get(r.id) ?? r).geometry, locale)?.label ?? anchor.label;
        weatherByRoute.set(r.id, { days: w.days, label });
      }
    }),
  );

  const ingestedAt = getMeta("ingested_at");
  const t = pickCopy(locale, COPY);

  return (
    <div className="min-h-screen bg-paper pb-24">
      <SiteHeader
        routeCount={allRoutes.length}
        sticky
        center={<SearchBox sp={sp} locale={locale} />}
        className="z-20"
      />

      <div className="glass-surface sticky top-[57px] z-10 border-b border-line/75">
        <div className="mx-auto max-w-[1360px] px-4 pb-3 pt-3 sm:px-8">
          <TripBar
            sp={sp}
            startISO={startISO}
            span={explicitSpan}
            summary={tripSummary}
            locale={locale}
          />

          <details className="group mt-2.5" open={filtered}>
            <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-aux font-medium text-ink-soft shadow-card transition hover:border-brand/40 hover:text-ink [&::-webkit-details-marker]:hidden">
              <FilterSlidersIcon className="size-3.5 text-brand" />
              <span>{t("filter")}</span>
              {filtered && (
                <span className="rounded-full bg-blaze-soft px-1.5 py-0.5 text-ann font-semibold text-blaze-ink">
                  {t("filterActive")}
                </span>
              )}
              <span className="font-mono text-ann tabular-nums text-ink-faint">
                {t("filterSummary", { total: allRoutes.length, matched: routes.length })}
              </span>
            </summary>
            <div className="mt-3 space-y-2.5 rounded-lg border border-line bg-card/80 p-3 shadow-card">
              <RegionPills sp={sp} facets={facets} locale={locale} />
              <div className="border-t border-line-soft pt-2.5">
                <ChipBar sp={sp} facets={facets} locale={locale} />
              </div>
            </div>
          </details>
        </div>
      </div>

      <main className="mx-auto max-w-[1360px] px-4 pt-6 sm:px-8">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-4">
          <p className="flex items-center gap-2 text-body text-ink-faint">
            <span className="font-mono text-sub font-semibold tabular-nums text-ink">
              {routes.length}
            </span>
            <span>{t("routeUnit")}</span>
            {ingestedAt && (
              <span className="text-ann" title={t("indexTitle")}>
                {t("indexUpdated", { date: shortDateTime(ingestedAt, locale) })}
              </span>
            )}
          </p>
        </div>

        {q && <SearchLog q={q} hits={routes.length} />}

        {routes.length === 0 ? (
          <EmptyResult query={q} locale={locale} />
        ) : (
          <div className="grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {displayRoutes.map((route) => {
              const inCompare = compareIds.includes(route.id);
              return (
                <RouteCard
                  key={route.id}
                  route={route}
                  locale={locale}
                  openHref={withLocale(locale, `/route/${route.id}${tripQuery}`)}
                  compareHref={withLocale(locale, toggleHref(sp, "compare", route.id))}
                  inCompare={inCompare}
                  compareDisabled={compareIds.length >= MAX_COMPARE}
                  availability={availOf(route.id)}
                  weather={weatherByRoute.get(route.id)?.days ?? null}
                  weatherLabel={weatherByRoute.get(route.id)?.label}
                  reportCount={reportCounts[route.id] ?? 0}
                />
              );
            })}
          </div>
        )}

        <footer className="mt-14 border-t border-line-soft pt-5 text-ann leading-relaxed text-ink-faint">
          {t("footer")}
        </footer>
      </main>

      <CompareBar
        sp={sp}
        selected={localizeRoutes(compareRoutes, locale)}
        locale={locale}
      />
    </div>
  );
}

/* ────────────────────────  落地页  ──────────────────────── */

const SAMPLE_CHIPS: {
  id: string;
  label: keyof typeof COPY.zh;
  glow: VaultGlowKey;
}[] = [
  { id: "tour-du-mont-blanc", label: "sampleMontBlanc", glow: "alpine" },
  { id: "torres-del-paine-w", label: "samplePaine", glow: "glacier" },
  { id: "everest-base-camp", label: "sampleEbc", glow: "blaze" },
  { id: "kumano-kodo-nakahechi", label: "sampleKumano", glow: "cedar" },
  { id: "camino-frances", label: "sampleCamino", glow: "amber" },
  { id: "maclehose-trail", label: "sampleMacLehose", glow: "alpine" },
  { id: "kailash-kora", label: "sampleKailash", glow: "crimson" },
];

function Landing({
  allRoutes,
  sp,
  locale,
}: {
  allRoutes: Route[];
  sp: SearchParams;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  const regionsCovered = new Set(allRoutes.map((r) => r.location.regionGroup)).size;
  const totalSources = allRoutes.reduce((acc, r) => acc + r.provenance.sources.length, 0);

  const displayRoutes = localizeRoutes(allRoutes, locale);
  const displayById = new Map(displayRoutes.map((r) => [r.id, r]));

  const samples = SAMPLE_CHIPS.flatMap(({ id, label, glow }) => {
    const raw = allRoutes.find((x) => x.id === id);
    const shown = displayById.get(id) ?? raw;
    return raw && shown ? [{ route: raw, shown, label: t(label), glow }] : [];
  });

  const vaultSlides: VaultSlide[] = samples
    .filter(({ shown }) => shown.photos.length > 0)
    .map(({ route, shown, label, glow }) => {
      const photo = shown.photos[0];
      const permit = permitSummary(shown, locale);
      const permitTone: VaultSlide["permitTone"] =
        permit.tone === "ok"
          ? "ok"
          : permit.tone === "danger"
            ? "danger"
            : permit.tone === "warn"
              ? "restricted"
              : "unknown";
      return {
        id: route.id,
        name: shown.name,
        shortLabel: label,
        regionLabel: regionGroupLabel(shown.location.regionGroup, locale),
        area: shown.location.area,
        summary: shown.trail.summary,
        distanceLabel: km(shown.intensity.distanceKm),
        daysLabel: fmtDays(shown.intensity.daysMin, shown.intensity.daysMax, locale),
        altitudeLabel: altShort(shown.intensity.maxAltitudeM),
        permitText: permit.text,
        permitTone,
        sourcesCount: shown.provenance.sources.length,
        photoUrl: photo.thumbUrl,
        photoAuthor: photo.author,
        photoLicense: photo.license,
        photoPageUrl: photo.pageUrl,
        workbenchHref: withLocale(locale, `/route/${route.id}`),
        glow,
      };
    });

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-paper">
      <HeroBackdrop />

      <div className="relative z-10 flex flex-1 flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 safe-float-top focus:z-50 focus:rounded-full focus:bg-obsidian focus:px-4 focus:py-2 focus:text-body focus:text-card focus:shadow-card-lift"
        >
          {t("skipToMain")}
        </a>

        <SiteHeader routeCount={allRoutes.length} floating />

        <main
          id="main"
          tabIndex={-1}
          className="flex flex-1 flex-col items-center px-3.5 pb-12 pt-5 sm:px-8 sm:pb-16 sm:pt-14"
        >
          {/* ── 首屏编辑区（移动端大幅减字，把首屏视觉重心留给山野实景画廊） ── */}
          <div className="flex w-full max-w-[920px] flex-col items-center text-center">
            <div className="landing-rise inline-flex items-center gap-2 rounded-full border border-line bg-card/85 px-3 py-1 font-mono text-ann font-medium uppercase tracking-wider text-ink-soft shadow-card sm:px-3.5 sm:py-1.5">
              <span className="h-2 w-2 rounded-full bg-blaze animate-pulse-soft" aria-hidden />
              <span className="sm:hidden">
                {t("eyebrowShort", { routes: allRoutes.length, regions: regionsCovered })}
              </span>
              <span className="hidden sm:inline">
                {t("eyebrow", {
                  routes: allRoutes.length,
                  regions: regionsCovered,
                  sources: totalSources.toLocaleString("en-US"),
                })}
              </span>
            </div>

            <h1
              lang={locale === "en" ? "la" : undefined}
              className="landing-rise mt-3.5 max-w-[820px] text-balance font-display text-display font-normal tracking-tight text-ink sm:mt-6 sm:text-hero"
            >
              <span>{t("heroLead")}</span>
              <span className="italic text-brand">{t("heroAccent")}</span>
            </h1>

            <p className="landing-rise mt-1.5 text-aux text-ink-faint sm:hidden">
              {t("heroBodyShort")}
            </p>
            <p className="landing-rise mt-4 hidden max-w-[600px] text-pretty text-sub leading-relaxed text-ink-soft sm:block">
              {t("heroBody")}
            </p>

            {/* 统一搜索浮岛 */}
            <div className="landing-rise mt-4 w-full max-w-[680px] sm:mt-8">
              <OmniSearch defaultQuery={first(sp.q) ?? ""} preserved={sp} locale={locale} />
            </div>

            {/* 热门路线快捷索引：桌面全铺，移动端收纳进下方实景画廊缩略图条，避免重复占屏 */}
            <nav
              aria-label={t("samplesLabel")}
              className="landing-rise mt-4 hidden max-w-[780px] flex-wrap items-center justify-center gap-1.5 sm:flex"
            >
              {samples.map(({ route, shown, label }) => {
                const statusDot =
                  route.permit.status === "open"
                    ? "bg-ok"
                    : route.permit.status === "forbidden" ||
                        route.permit.status === "temp_closed"
                      ? "bg-danger"
                      : "bg-warn";
                return (
                  <Link
                    key={route.id}
                    href={withLocale(locale, `/?q=${encodeURIComponent(route.name)}`)}
                    prefetch={false}
                    title={shown.name}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line/90 bg-card/80 px-3 py-1 text-aux font-medium text-ink-soft shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:bg-card hover:text-ink hover:shadow-card-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} aria-hidden />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>

            {/* 主次行动按钮：桌面在搜索下方，移动端紧贴画廊下方更直观 */}
            <div className="landing-rise mt-7 hidden flex-wrap items-center justify-center gap-3 sm:flex">
              <Link
                href={withLocale(locale, "/?browse=1")}
                className="group inline-flex items-center gap-2.5 rounded-full bg-brand py-2 pl-5 pr-2 text-body font-semibold text-card shadow-card transition-all duration-200 hover:bg-obsidian active:scale-[0.98]"
              >
                <CompassIcon className="size-4 text-sage" />
                <span>{t("browseAll", { n: allRoutes.length })}</span>
                <span className="btn-arrow-cap inline-flex size-7 items-center justify-center rounded-full bg-card/15 text-card group-hover:bg-blaze">
                  <ArrowRightIcon className="size-3.5" />
                </span>
              </Link>

              <Link
                href={withLocale(locale, "/plan")}
                className="group inline-flex items-center gap-2 rounded-full border border-line bg-card px-5 py-2.5 text-body font-semibold text-ink shadow-card transition-all duration-200 hover:border-obsidian/30 hover:bg-paper-deep active:scale-[0.98]"
              >
                <CalendarIcon className="size-4 text-blaze" />
                <span>{t("planCta")}</span>
              </Link>
            </div>
          </div>

          {/* ── 空间实景展台（移动端首屏直达，左右滑动即切换） ── */}
          {vaultSlides.length > 0 && (
            <div className="landing-rise mt-5 w-full sm:mt-14">
              <TrailVaultShowcase slides={vaultSlides} />
            </div>
          )}

          {/* 移动端视觉行动栏：置于实景画廊正下方 */}
          <div className="mt-5 grid w-full grid-cols-2 gap-2.5 sm:hidden">
            <Link
              href={withLocale(locale, "/?browse=1")}
              className="group inline-flex items-center justify-center gap-2 rounded-full bg-obsidian px-4 py-3 text-body font-semibold text-card shadow-card active:scale-[0.98]"
            >
              <CompassIcon className="size-4 text-sage" />
              <span>{t("browseAll", { n: allRoutes.length })}</span>
            </Link>
            <Link
              href={withLocale(locale, "/plan")}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-line bg-card px-4 py-3 text-body font-semibold text-ink shadow-card active:scale-[0.98]"
            >
              <CalendarIcon className="size-4 text-blaze" />
              <span>{t("planCta")}</span>
            </Link>
          </div>

          {/* ── 三大决策支柱（移动端改为紧凑横向滑动视觉卡片，少字重图标） ── */}
          <section className="no-scrollbar mt-7 flex w-full max-w-[1260px] snap-x gap-3 overflow-x-auto pb-1 sm:mt-16 sm:grid sm:gap-4 sm:overflow-visible sm:pb-0 md:grid-cols-3">
            <div className="aurora-ok card-lift w-[264px] shrink-0 snap-start rounded-stage border border-line p-4 shadow-card sm:w-auto sm:p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono text-ann font-semibold uppercase tracking-wider text-ok-ink">
                  {t("pillar1Tag")}
                </span>
                <span className="inline-flex size-8 items-center justify-center rounded-full bg-ok-soft text-ok-ink sm:size-9">
                  <ShieldIcon className="size-4" />
                </span>
              </div>
              <h2 className="mt-3 text-sub font-semibold tracking-tight text-ink sm:mt-4 sm:text-h">
                {t("pillar1Title")}
              </h2>
              <p className="mt-1.5 hidden text-body leading-relaxed text-ink-soft sm:mt-2 sm:block">
                {t("pillar1Body")}
              </p>
            </div>

            <div className="aurora-warn card-lift w-[264px] shrink-0 snap-start rounded-stage border border-line p-4 shadow-card sm:w-auto sm:p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono text-ann font-semibold uppercase tracking-wider text-blaze-ink">
                  {t("pillar2Tag")}
                </span>
                <span className="inline-flex size-8 items-center justify-center rounded-full bg-blaze-soft text-blaze-ink sm:size-9">
                  <CalendarIcon className="size-4" />
                </span>
              </div>
              <h2 className="mt-3 text-sub font-semibold tracking-tight text-ink sm:mt-4 sm:text-h">
                {t("pillar2Title")}
              </h2>
              <p className="mt-1.5 hidden text-body leading-relaxed text-ink-soft sm:mt-2 sm:block">
                {t("pillar2Body")}
              </p>
            </div>

            <div className="aurora-neutral card-lift w-[264px] shrink-0 snap-start rounded-stage border border-line p-4 shadow-card sm:w-auto sm:p-6">
              <div className="flex items-center justify-between">
                <span className="font-mono text-ann font-semibold uppercase tracking-wider text-ink-soft">
                  {t("pillar3Tag")}
                </span>
                <span className="inline-flex size-8 items-center justify-center rounded-full bg-brand-soft text-brand sm:size-9">
                  <VerifiedBadgeIcon className="size-4" />
                </span>
              </div>
              <h2 className="mt-3 text-sub font-semibold tracking-tight text-ink sm:mt-4 sm:text-h">
                {t("pillar3Title")}
              </h2>
              <p className="mt-1.5 hidden text-body leading-relaxed text-ink-soft sm:mt-2 sm:block">
                {t("pillar3Body")}
              </p>
            </div>
          </section>

          {/* 安静的安全提示：移动端一行精简 */}
          <p className="mt-7 max-w-[600px] text-center text-ann leading-relaxed text-ink-faint sm:mt-10 sm:text-aux">
            {t("safetyNotice")}
            <span className="hidden sm:inline">
              <br />
              {t("safetyDetail")}
            </span>
          </p>
        </main>

        <SiteFooter />
      </div>
    </div>
  );
}

/* ────────────────────────  列表顶栏搜索框  ──────────────────────── */

function SearchBox({ sp, locale }: { sp: SearchParams; locale: "zh" | "en" }) {
  const t = pickCopy(locale, COPY);
  const preserved = Object.entries(sp).filter(
    ([k]) => k !== "q" && k !== "open" && k !== "browse",
  );

  return (
    <form action={withLocale(locale, "/")} method="get" className="relative min-w-0 flex-1">
      {preserved.flatMap(([key, value]) => {
        const values = Array.isArray(value) ? value : [value];
        return values
          .filter((v): v is string => typeof v === "string" && v !== "")
          .map((v, i) => <input key={`${key}-${i}`} type="hidden" name={key} value={v} />);
      })}
      <span
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
        aria-hidden
      >
        <SearchIcon className="size-3.5" />
      </span>
      <input
        type="search"
        name="q"
        defaultValue={first(sp.q) ?? ""}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchLabel")}
        className="w-full rounded-full border border-line bg-card py-2 pl-9 pr-4 text-body text-ink shadow-card placeholder:text-ink-faint/75 transition focus:border-brand/50 focus:outline-none focus:ring-3 focus:ring-brand/12"
      />
    </form>
  );
}

/* ────────────────────────  空状态  ──────────────────────── */

function EmptyResult({ query, locale }: { query?: string; locale: "zh" | "en" }) {
  const t = pickCopy(locale, COPY);
  const suggestions: { label: string; href: string }[] = [
    { label: t("suggestReset"), href: withLocale(locale, "/?browse=1") },
    { label: t("suggestMid"), href: withLocale(locale, "/?browse=1&days=mid") },
    { label: t("suggestAlt"), href: withLocale(locale, "/?browse=1&alt=4000") },
  ];
  return (
    <div className="rounded-stage border border-dashed border-line bg-card/65 px-6 py-16 text-center shadow-card">
      <p className="font-display text-title text-ink">
        {query ? t("emptyQueryTitle", { query }) : t("emptyFilterTitle")}
      </p>
      <p className="mt-2 text-body text-ink-faint">
        {query ? t("emptyQueryHint") : t("emptyFilterHint")}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        {suggestions.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="rounded-full border border-line bg-card px-4 py-2 text-body font-medium text-ink-soft shadow-card transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand"
          >
            {s.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function NoData({ locale }: { locale: "zh" | "en" }) {
  const t = pickCopy(locale, COPY);
  return (
    <div className="mx-auto flex min-h-screen max-w-[560px] flex-col justify-center px-6">
      <h1>
        <Logo size="md" href={null} />
      </h1>
      <p className="mt-2 text-body text-ink-soft">{t("noData")}</p>
      <div className="mt-5 rounded-lg border border-line bg-card px-4 py-3.5 shadow-card">
        <pre className="overflow-x-auto rounded-lg bg-paper px-3 py-2 font-mono text-body text-ink">
          <code>pnpm ingest</code>
        </pre>
      </div>
    </div>
  );
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function compareIdsOf(sp: SearchParams): string[] {
  const raw = sp.compare;
  const arr = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  return arr
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, MAX_COMPARE);
}
