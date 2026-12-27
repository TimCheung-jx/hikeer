import { partialDays } from "@/lib/daily";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ChipBar } from "@/components/ChipBar";
import { CompareBar } from "@/components/CompareBar";
import scenic from "./Scenic.module.css";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  FilterSlidersIcon,
  SearchIcon,
} from "@/components/Icons";
import { Logo } from "@/components/Logo";
import { Atlas } from "./Atlas";
import { cardCoverUrl } from "@/lib/card-photo";
import { RegionPills } from "@/components/RegionPills";
import { RouteCard } from "@/components/RouteCard";
import { SearchLog } from "@/components/SearchLog";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { TripBar } from "@/components/TripBar";
import { fetchWeatherBatch, weatherAnchor, weatherKey, type WeatherDay } from "@/components/WeatherStrip";
import { availabilityFor, type Availability, daysNeededFor } from "@/lib/availability";
import { countReportsByRoute } from "@/lib/community/db";
import { getAllRoutes, getMeta, getRouteById, queryRoutes } from "@/lib/db";
import {
  days as fmtDays,
  km,
  shortDateTime,
} from "@/lib/display";
import { computeFacets } from "@/lib/facets";
import { isFilterEmpty, parseFilter } from "@/lib/filter";
import { localizeRoutes } from "@/lib/localize";
import type { Route } from "@/lib/schema";
import {
  MAX_COMPARE,
  setHref,
  toQuery,
  toSearchParams,
  toggleHref,
  tripQuery,
  tripSpan,
  tripStart,
  type SearchParams,
} from "@/lib/urls";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";

export const dynamic = "force-dynamic";

/** 列表一页多少条 —— 106 张卡片全量 SSR 有 3.3 MB，翻页是最省的结构性优化 */
const PAGE_SIZE = 36;

function ScenicCredit() {
  return (
    <small className="block py-2 text-center text-ann text-ink-faint">
      <a href="https://commons.wikimedia.org/wiki/File:GR5_-_GRP_Tour_du_Pays_du_Mont_Blanc_(51052592351).jpg" target="_blank" rel="noopener noreferrer">© Guilhem Vellut · Tour du Mont Blanc</a>
      {" · "}<a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener noreferrer">CC BY 2.0</a>
    </small>
  );
}

const COPY = copy({
  zh: {
    gapWater: "水源",
    gapFood: "补给",
    gapExit: "下撤",
    gapRescue: "救援",
    gapDays: "逐日记录",
    libraryTitle: "徒步路线库", searchTitle: "搜索结果",
    filter: "筛选条件",
    filterActive: "已启用",
    resetFilters: "重置筛选",
    filterSummary: "{matched} / {total} 条路线",
    pagePrev: "上一页",
    pageNext: "下一页",
    pageOf: "第 {page} / {total} 页",
    routeUnit: "条路线",
    indexTitle: "源数据变化时会自动重建索引，无需手动操作",
    indexUpdated: "· 索引更新于 {date}",
    footer:
      "hikeer · 徒步路线情报。所有信息来自公开来源并逐条可回溯；标「未核实」的字段表示我们没能找到可靠出处，请勿理解为「没问题」。轨迹与点位数据 © OpenStreetMap contributors（ODbL），地形高程 © Open-Meteo / Copernicus DEM。",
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
  },
  en: {
    gapWater: "Water",
    gapFood: "Supplies",
    gapExit: "Exits",
    gapRescue: "Rescue",
    gapDays: "Daily plan",
    libraryTitle: "Trail library", searchTitle: "Search results",
    filter: "Filters",
    filterActive: "Active",
    resetFilters: "Reset filters",
    filterSummary: "{matched} / {total} routes",
    pagePrev: "Previous",
    pageNext: "Next",
    pageOf: "Page {page} of {total}",
    routeUnit: "routes",
    indexTitle: "The index rebuilds automatically when source data changes; no action needed.",
    indexUpdated: "· index updated {date}",
    footer:
      "hikeer · Hiking route intelligence. All information comes from public sources and is traceable item by item; a field marked “unverified” means we could not find a reliable source — do not read it as “no problem”. Track and waypoint data © OpenStreetMap contributors (ODbL); terrain elevation © Open-Meteo / Copernicus DEM.",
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
  const sp = { ...(await searchParams) };
  const allRoutes = getAllRoutes();

  if (allRoutes.length === 0) return <NoData locale={locale} />;

  const legacyId = first(sp.open);
  if (legacyId && allRoutes.some((route) => route.id === legacyId)) {
    const trip = tripQuery(tripStart(sp), tripSpan(sp, 0));
    redirect(withLocale(locale, `/route/${legacyId}${trip}`));
  }
  delete sp.open;
  const reportCounts = countReportsByRoute();

  const q = first(sp.q)?.trim() ?? "";
  const browse = first(sp.browse) === "1";
  const startISO = tripStart(sp);
  const filter = parseFilter(sp);
  if (q && !filter.q && filter.regions.length) {
    sp.region = filter.regions;
    delete sp.q;
  }
  const filtered = !isFilterEmpty(filter);

  /* ── 落地页 ── */
  if (!q && !browse && startISO === null && !filtered) {
    const t = pickCopy(locale, COPY);
    const featured = ["maclehose-trail", "siguniang-dafeng", "tour-du-mont-blanc", "torres-del-paine-w"];
    const trails = localizeRoutes(allRoutes, locale).map((r, i) => {
      const { distanceKm, daysMin, daysMax, totalAscentM } = r.intensity;
      const photo = r.photos[0];
      const zh = locale === "zh";
      const gaps = [
        !r.logistics.waterSources && t("gapWater"),
        !r.logistics.resupplyPoints && t("gapFood"),
        !r.safety.escapeRoutes.some(exit => exit.trim()) && t("gapExit"),
        !r.safety.rescueNote && t("gapRescue"),
        partialDays(r) && (daysMin ?? 0) > 1 && t("gapDays"),
      ].filter(Boolean).join(zh ? "、" : ", ");
      return {
        id: r.id, name: r.name, region: r.location.province,
        search: [r.id, r.name, r.location.province, r.location.area, r.location.regionGroup,
          ...r.aliases, allRoutes[i].name, ...allRoutes[i].aliases].join(" ").toLowerCase(),
        daysMin, daysMax, totalAscentM, suspended: !!r.permit.itinerarySuspended,
        stats: [km(distanceKm), fmtDays(daysMin, daysMax, locale)].join(" · "),
        verified: r.provenance.lastVerifiedAt.replaceAll("-", "."),
        sources: r.provenance.sources.length, records: r.altitudeProfile.length, gaps,
        image: cardCoverUrl(r.id, photo?.thumbUrl ?? ""),
        credit: photo && { url: photo.pageUrl, label: [photo.author, photo.license].join(" · ") },
      };
    });
    const rank = (id: string) => featured.includes(id) ? featured.indexOf(id) : featured.length;
    trails.sort((a, b) => rank(a.id) - rank(b.id));
    return <><Atlas trails={trails} /><SiteFooter /></>;
  }

  /* ── 结果视图 ── */
  const explicitSpan = tripSpan(sp, 0) || null;
  const spanFor = (r: Route) => tripSpan(sp, daysNeededFor(r));
  const trip = tripQuery(startISO, explicitSpan);

  /** 翻页链接：保留当前所有筛选参数，只换 page */
  const pageHref = (target: number) =>
    withLocale(locale, setHref(sp, "page", target > 1 ? String(target) : null));

  const controls = { ...sp, page: undefined, browse: "1" };
  const resetHref = toQuery(toSearchParams({
    browse: "1", start: startISO ?? undefined, span: explicitSpan?.toString(), compare: sp.compare,
  }));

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
    ? { total: routes.length, walkable: 0, restricted: 0, blocked: 0, unknown: 0 }
    : undefined;
  if (tripSummary) {
    for (const r of routes) {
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

  /*
   * 一页放 36 条：106 张卡片的 HTML 约 3.3 MB（gzip 440 KB），
   * 首屏根本看不完，却要全量传输、全量水合、全量塞进内存。
   * 分页把单页压到约 1 MB / 150 KB —— 这是所有优化里对"打开快"贡献最大的结构性改动。
   */
  const pageCount = Math.max(1, Math.ceil(routes.length / PAGE_SIZE));
  const pageParam = Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10);
  const currentPage = Math.min(Math.max(1, Number.isFinite(pageParam) ? pageParam : 1), pageCount);
  const pageRoutes = routes.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const displayRoutes = localizeRoutes(pageRoutes, locale);
  const displayById = new Map(displayRoutes.map((r) => [r.id, r]));

  /*
   * 天气：一次批量取完，而不是每条路线一个外部请求。
   * 缓存命中时这里不做任何网络 IO；未命中时最多 5 个并发请求、2.5s 超时。
   */
  const anchors = new Map<string, { lat: number; lon: number; label: string }>();
  for (const route of pageRoutes) {
    const anchor = weatherAnchor((displayById.get(route.id) ?? route).geometry, locale);
    if (anchor) anchors.set(route.id, anchor);
  }
  const weatherByCoord = await fetchWeatherBatch([...anchors.values()]);
  const weatherByRoute = new Map<string, { days: WeatherDay[]; label: string }>();
  for (const [id, anchor] of anchors) {
    const weather = weatherByCoord.get(weatherKey(anchor.lat, anchor.lon));
    if (weather) weatherByRoute.set(id, { days: weather.days, label: anchor.label });
  }

  const ingestedAt = getMeta("ingested_at");
  const t = pickCopy(locale, COPY);

  return (
    <div className="min-h-screen bg-paper pb-24">
      <SiteHeader
        routeCount={allRoutes.length}
        sticky
        center={<SearchBox sp={controls} locale={locale} />}
        className="z-20"
      />

      <section className={scenic.banner} data-compact={!!q || filtered || !!startISO}>
        <div>
          <span>HIKEER　/　TRAIL ATLAS</span>
          <h1>{t(q ? "searchTitle" : "libraryTitle")}</h1>
        </div>
      </section>
      <div className={scenic.filters}>
        <div>
          <TripBar
            sp={controls}
            startISO={startISO}
            span={explicitSpan}
            summary={tripSummary}
            locale={locale}
          />

          <div className="relative mt-2.5">
            {filtered && (
              <Link
                href={withLocale(locale, resetHref)}
                className="absolute right-0 top-0 flex min-h-9 items-center gap-1 px-1 text-aux font-medium text-blaze-ink hover:underline"
              >
                <span aria-hidden>×</span>{t("resetFilters")}
              </Link>
            )}
            <details className="group" open={filtered}>
              <summary className="inline-flex max-w-[calc(100%-5.5rem)] cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 rounded-full border border-line bg-card px-3 py-1.5 text-aux font-medium text-ink-soft shadow-card transition hover:border-brand/40 hover:text-ink [&::-webkit-details-marker]:hidden">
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
                <RegionPills key={filter.regions.join(",")} sp={controls} facets={facets} locale={locale} />
                <div className="border-t border-line-soft pt-2.5">
                  <ChipBar sp={controls} facets={facets} locale={locale} />
                </div>
              </div>
            </details>
          </div>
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
                  openHref={withLocale(locale, `/route/${route.id}${trip}`)}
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

        {pageCount > 1 && (
          <nav
            aria-label={t("pageOf", { page: currentPage, total: pageCount })}
            className="mt-8 flex items-center justify-between gap-4 border-t border-line-soft pt-5"
          >
            {currentPage > 1 ? (
              <Link
                href={pageHref(currentPage - 1)}
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-4 py-2 text-sub font-medium text-ink transition hover:border-brand/40"
              >
                <ArrowLeftIcon className="size-4" />
                {t("pagePrev")}
              </Link>
            ) : (
              <span />
            )}
            <span className="font-mono text-ann tabular-nums text-ink-faint">
              {t("pageOf", { page: currentPage, total: pageCount })}
            </span>
            {currentPage < pageCount ? (
              <Link
                href={pageHref(currentPage + 1)}
                prefetch={false}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-4 py-2 text-sub font-medium text-ink transition hover:border-brand/40"
              >
                {t("pageNext")}
                <ArrowRightIcon className="size-4" />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}

        <footer className="mt-14 border-t border-line-soft pt-5 text-ann leading-relaxed text-ink-faint">
          {t("footer")}
          <ScenicCredit />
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

/* ────────────────────────  列表顶栏搜索框  ──────────────────────── */

function SearchBox({ sp, locale }: { sp: SearchParams; locale: "zh" | "en" }) {
  const t = pickCopy(locale, COPY);
  const preserved = Object.entries(sp).filter(
    ([k]) => k !== "q" && k !== "open",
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
