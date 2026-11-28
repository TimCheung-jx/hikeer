import Link from "next/link";

import { ChipBar } from "@/components/ChipBar";
import { CompareBar } from "@/components/CompareBar";
import { Logo } from "@/components/Logo";
import { OmniSearch } from "@/components/OmniSearch";
import { HeroBackdrop } from "@/components/HeroBackdrop";
import { SearchLog } from "@/components/SearchLog";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { RegionPills } from "@/components/RegionPills";
import { RouteCard } from "@/components/RouteCard";
import { TripBar } from "@/components/TripBar";
import { fetchWeather, weatherAnchor, type WeatherDay } from "@/components/WeatherStrip";
import { availabilityFor, type Availability , daysNeededFor } from "@/lib/availability";
import { countReportsByRoute } from "@/lib/community/db";
import { getAllRoutes, getMeta, getRouteById, queryRoutes } from "@/lib/db";
import { computeFacets } from "@/lib/facets";
import { shortDateTime } from "@/lib/display";
import { pageLocale, pageMetadata } from "@/i18n/meta";
import { isFilterEmpty, parseFilter } from "@/lib/filter";
import { localizeRoutes } from "@/lib/localize";
import {
  MAX_COMPARE,
  MAX_TRIP_DAYS,
  toggleHref,
  tripSpan,
  tripStart,
  withOpen,
  type SearchParams,
} from "@/lib/urls";
import type { Route } from "@/lib/schema";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

/**
 * 主页
 * ====
 *
 * **落地时只有一个搜索框和一个日期框** —— 参考 Google / DeepSeek 首页的做法：
 * 一屏之内除了"我要查什么"什么都没有，其余全部推到触发之后。
 *
 * 触发 = 填了搜索词 / 选了出发日 / 用了筛选 / 点了「浏览全部」。
 * 触发后进入结果视图：紧凑顶栏 + 可折叠筛选 + 卡片网格。
 *
 * 卡片在地图上展开（不是右侧弹出）—— 点开后那张卡占满整行、原地张开，
 * 追加显示逐日行程、天气、装备、准入全文与来源。
 */

export const dynamic = "force-dynamic";

const COPY = copy({
  zh: {
    filter: "筛选",
    filterActive: "（已启用）",
    filterSummary: "{total} 条路线 · {matched} 条符合",
    routeUnit: "条路线",
    indexTitle: "源数据变化时会自动重建索引，无需手动操作",
    indexUpdated: "· 索引更新于 {date}",
    footer:
      "hikeer · 徒步路线情报。所有信息来自公开来源并逐条可回溯；标「未核实」的字段表示我们没能找到可靠出处，请勿理解为「没问题」。轨迹与点位数据 © OpenStreetMap contributors（ODbL），地形高程 © Open-Meteo / Copernicus DEM。",
    skipToMain: "跳到主内容",
    heroTitle: "循此苦旅，以达繁星。",
    heroBody: "收录 {routes} 条热门徒步路线，覆盖 {regions} 个地区；官方公告与准入状态逐条可溯。",
    samplesLabel: "示例路线",
    browseAll: "浏览全部 {n} 条路线",
    safetyNotice: "本站内容仅供参考，不构成建议。户外有风险，出行需谨慎。",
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
    sampleEbc: "EBC",
    samplePaine: "百内 W 线",
    sampleMacLehose: "麦理浩径",
    sampleKailash: "冈仁波齐",
  },
  en: {
    filter: "Filters",
    filterActive: " (active)",
    filterSummary: "{total} routes · {matched} match",
    routeUnit: "routes",
    indexTitle: "The index rebuilds automatically when source data changes; no action needed.",
    indexUpdated: "· index updated {date}",
    footer:
      "hikeer · Hiking route intelligence. All information comes from public sources and is traceable item by item; a field marked “unverified” means we could not find a reliable source — do not read it as “no problem”. Track and waypoint data © OpenStreetMap contributors (ODbL); terrain elevation © Open-Meteo / Copernicus DEM.",
    skipToMain: "Skip to main content",
    /*
     * 英文首屏用拉丁原文，不译。这是拉丁谚语，英文里通常也直接引用原文；
     * 译成 "through hardships to the stars" 反而像一句普通的话。
     */
    heroTitle: "Per aspera ad astra",
    heroBody:
      "{routes} popular hiking routes across {regions} regions; official notices and access status are traceable route by route.",
    samplesLabel: "Example routes",
    browseAll: "Browse all {n} routes",
    safetyNotice: "This site is for reference only and is not advice. The outdoors carries risk — go prepared.",
    safetyDetail:
      "Every judgement is a structured summary of public sources, not an official publication. Access status changes; check the official notice again before you set out.",
    searchPlaceholder: "Search a route name or region…",
    searchLabel: "Search routes",
    emptyQueryTitle: "No route for “{query}” yet",
    emptyFilterTitle: "No routes match this combination",
    emptyQueryHint:
      "We have noted the request — once enough people ask for the same thing it gets added, and you will find it here.",
    emptyFilterHint: "Try loosening one condition — long, fully open routes are rare",
    suggestReset: "Clear all filters",
    suggestMid: "Only 4–7 days",
    suggestAlt: "Only above 4,000 m",
    noData: "No route data yet.",
    sampleMontBlanc: "Mont Blanc",
    sampleCamino: "Camino Francés",
    sampleKumano: "Kumano Kodo",
    sampleEbc: "EBC",
    samplePaine: "Torres del Paine W",
    sampleMacLehose: "MacLehose Trail",
    sampleKailash: "Kailash Kora",
  },
});

/* 页面级 metadata（标题/描述 + hreflang）。中英两份写在一起，漏一个键会编译报错。 */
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

  // 一次取全部计数，避免每张卡片各查一次库
  const reportCounts = countReportsByRoute();

  const q = first(sp.q)?.trim() ?? "";
  const browse = first(sp.browse) === "1";
  const startISO = tripStart(sp);
  const filter = parseFilter(sp);
  const filtered = !isFilterEmpty(filter);

  /* ── 落地页：什么都没触发 ── */
  if (!q && !browse && startISO === null && !filtered) {
    return <Landing allRoutes={allRoutes} sp={sp} locale={locale} />;
  }

  /* ── 结果视图 ── */

  /** 用户显式填的行程天数。没填时每条线按自身天数上限判定。 */
  const explicitSpan = (() => {
    const n = Number.parseInt(first(sp.span) ?? "", 10);
    return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_TRIP_DAYS) : null;
  })();

  const spanFor = (r: Route) => tripSpan(sp, daysNeededFor(r));

  /*
    列表 → 详情的行程参数必须带过去。
    旧版 `openHref` 只拼 `/route/<id>`：用户按「10 月 3 日出发、走 4 天」筛完线，
    点进详情日期就丢了，顶部判定整块消失 —— 等于每次点卡片都要重填一遍。
  */
  const tripQuery = (() => {
    const usp = new URLSearchParams();
    if (startISO) usp.set("start", startISO);
    if (explicitSpan) usp.set("span", String(explicitSpan));
    const qs = usp.toString();
    return qs ? `?${qs}` : "";
  })();

  /*
    筛选与判定都跑在**中文原始数据**上：URL 里的地区/难度值是数据键，
    不是界面文案，翻译它们会让筛选链接失效。中文页面直接复用同一次结果
    （`localizeRoutes` 在 zh 下零拷贝返回原数组）。
  */
  let routes = queryRoutes(filter);

  const availabilityById = new Map<string, Availability>();
  if (startISO) {
    for (const r of allRoutes) {
      availabilityById.set(r.id, availabilityFor(r, startISO, spanFor(r), locale));
    }
  }
  const availOf = (id: string) => availabilityById.get(id);

  /*
   * 「排除去不了的」在有出发日时改为按日期判定：
   * 同一条线冬天去不了不代表夏天去得了，只按 permit.status 排除会误伤。
   * 仍然只排除 blocked —— 未核实（unknown）不能被一起藏起来。
   */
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

  /* 卡片渲染用英文覆盖层：标题/摘要/准入说明跟着语言走 */
  const displayRoutes = localizeRoutes(routes, locale);
  const displayById = new Map(displayRoutes.map((r) => [r.id, r]));

  /*
   * 未来 7 天天气。用户要求天气上卡片，所以在列表页就取。
   *
   * 代价是 15 次请求 —— 但有两个约束让它可接受：
   *   ① Next 的 fetch 缓存（1 小时），不是每次请求都打对方接口；
   *   ② 并行发出，不是串行等待。
   * 没有坐标的路线（暂无轨迹）直接跳过，不浪费请求。
   */
  const weatherByRoute = new Map<string, { days: WeatherDay[]; label: string }>();
  await Promise.all(
    routes.map(async (r) => {
      const anchor = weatherAnchor(r.geometry, locale);
      if (!anchor) return;
      const w = await fetchWeather(anchor.lat, anchor.lon);
      if (w) {
        // 天气锚点名来自路线数据（登山口/起点），用覆盖层后的名字。
        const label = weatherAnchor((displayById.get(r.id) ?? r).geometry, locale)?.label ?? anchor.label;
        weatherByRoute.set(r.id, { days: w.days, label });
      }
    }),
  );

  const ingestedAt = getMeta("ingested_at");
  const t = pickCopy(locale, COPY);

  return (
    <div className="min-h-screen pb-24">
      {/* ─────────── 紧凑顶栏 ─────────── */}
      <SiteHeader
        routeCount={allRoutes.length}
        sticky
        center={<SearchBox sp={sp} locale={locale} />}
        className="z-20"
      />

      <div className="sticky top-[57px] z-10 border-b border-line/60 bg-paper/88 backdrop-blur-md">
        <div className="mx-auto max-w-[1320px] px-5 pb-2.5 pt-2.5 sm:px-8">
          <TripBar sp={sp} startISO={startISO} span={explicitSpan} summary={tripSummary} locale={locale} />

          {/* 筛选默认收起 —— 落地时不该看到一堆条件 */}
          <details className="group mt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-body text-ink-soft [&::-webkit-details-marker]:hidden">
              <span className="transition group-open:rotate-90">▸</span>
              {t("filter")}
              {filtered ? <span className="text-brand">{t("filterActive")}</span> : ""}
              <span className="text-ink-faint">
                {t("filterSummary", { total: allRoutes.length, matched: routes.length })}
              </span>
            </summary>
            <div className="mt-2 space-y-2 pb-1">
              <RegionPills sp={sp} facets={facets} locale={locale} />
              <ChipBar sp={sp} facets={facets} locale={locale} />
            </div>
          </details>
        </div>
      </div>

      {/* ─────────── 结果 ─────────── */}
      <main className="mx-auto max-w-[1320px] px-5 pt-5 sm:px-8">
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <p className="text-body text-ink-faint">
            <span className="font-mono tabular-nums text-ink-soft">{routes.length}</span>{" "}
            {t("routeUnit")}
            {ingestedAt && (
              <span className="ml-2 text-ann" title={t("indexTitle")}>
                {t("indexUpdated", { date: shortDateTime(ingestedAt, locale) })}
              </span>
            )}
          </p>
        </div>

        {/*
          搜索记录上报：只在有查询词时记。
          存的是「谁在找什么线、找没找到」，不是「谁在找」—— 见 src/lib/search-log.ts。
          没找到的那些词，就是下一条该补的路线清单。
        */}
        {q && <SearchLog q={q} hits={routes.length} />}

        {routes.length === 0 ? (
          <EmptyResult query={q} locale={locale} />
        ) : (
          <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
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

        <footer className="mt-12 border-t border-line-soft pt-5 text-ann leading-relaxed text-ink-faint">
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

/* 落地页示例路线：id 固定，显示名走文案表（英文版要显示通行英文名） */
const SAMPLE_CHIPS: { id: string; label: keyof typeof COPY.zh }[] = [
  { id: "tour-du-mont-blanc", label: "sampleMontBlanc" },
  { id: "camino-frances", label: "sampleCamino" },
  { id: "kumano-kodo-nakahechi", label: "sampleKumano" },
  { id: "everest-base-camp", label: "sampleEbc" },
  { id: "torres-del-paine-w", label: "samplePaine" },
  { id: "maclehose-trail", label: "sampleMacLehose" },
  { id: "kailash-kora", label: "sampleKailash" },
];

/**
 * 落地页
 * ======
 *
 * 用户明确要求参考 Google / DeepSeek 首页：**一屏之内只有"我要查什么"。**
 * 所以这里除了搜索框、日期框和一句说明，什么都不放。
 *
 * 三条路线名做成可点的建议 —— 空输入框对不知道怎么用的人是一堵墙，
 * 而"点一下看看会发生什么"是最低成本的引导。
 */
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

  /*
    首屏那句"覆盖 N 个地区"由数据算，不再写死"云南 / 川西 / 西藏"。
    路线库扩到全国后，任何写死的地区清单都会立刻过期 ——
    而这句是用户看到的第一句话，不值得让它说谎。
  */
  const regionsCovered = new Set(allRoutes.map((r) => r.location.regionGroup)).size;

  /*
    落地页的快捷入口。
    ================

    ── 为什么用 id 而不是名字 ——
    这里原来是 `["麦理浩径", "古蜀道", "武功山", "冈仁波齐"].map(name => find(r => r.name.includes(name)))`。
    路线库从 15 条扩到 104 条的过程中，「古蜀道」和「武功山」因为采不到可信轨迹被下架，
    于是这两个 chip **静默消失**了 —— 名字匹配不上就 filter 掉，不报错、不留痕，
    首屏只剩两个入口，看起来像设计如此。改成按 id 取，下架一条就会当场变成 undefined，
    在类型上就能发现。

    ── 为什么是这几条 ——
    首屏这几颗 chip 是用户对「这个库有多大」的第一印象。
    之前全是国内线，会让人以为这是个川西专项工具；现在按**国家/地区分散**取：
    法国–意大利–瑞士（环勃朗峰）、西班牙（朝圣之路）、日本（熊野古道）、
    尼泊尔（EBC）、智利（百内 W 线）、香港（麦理浩径），最后留一条冈仁波齐
    —— 它是这个站最早的那条线，也是「判定为临时闭园」这件事最该被看见的地方。
  */
  /* 中文页面直接用原始数据；英文页面叠加覆盖层，只用来显示标题 ——
     搜索词仍然用中文原名提交（索引里存的是中文名）。 */
  const displayRoutes = localizeRoutes(allRoutes, locale);
  const displayById = new Map(displayRoutes.map((r) => [r.id, r]));

  const samples = SAMPLE_CHIPS.flatMap(({ id, label }) => {
    const raw = allRoutes.find((x) => x.id === id);
    const shown = displayById.get(id) ?? raw;
    return raw && shown ? [{ route: raw, shown, label: t(label) }] : [];
  });

  // 信任徽章已移除（用户反馈"像开发说明"），这两个统计量随之不再需要

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-paper">
      {/* 背景在 header 之下、内容之上 —— 交给绝对定位层叠，不改动布局流 */}
      <HeroBackdrop />

      <div className="relative z-10 flex flex-1 flex-col">
        {/* 键盘用户跳过顶栏：首屏只有搜索一个可用控件，但顶栏仍有 4 个链接。
            做成深色浮起的小胶囊 —— 它会短暂盖住 Logo，用一块明确的"临时浮层"
            比放在那里让人以为 Logo 渲染坏了要好。 */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 safe-float-top focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-body focus:text-paper focus:shadow-card-lift"
        >
          {t("skipToMain")}
        </a>

        <SiteHeader routeCount={allRoutes.length} />

        <main
          id="main"
          tabIndex={-1}
          className="flex flex-1 flex-col items-center justify-center px-5 pb-10 pt-5 sm:pb-14 sm:pt-6"
        >
        {/*
          规范 §3.2：**移除与顶栏重复的居中 LOGO**，改用正文级标题。
          同一个词标在一屏里出现两次、还是同样的视觉重量，会让人以为页面没写完；
          而且首屏最该说的不是"我叫什么"，是"我能帮你决定什么"。

          字体用宋体（--font-display），全站仅此一处。
          这句是这个产品唯一的抒情，黑体把它读成 banner，宋体才读得像扉页；
          而"一本做得很好看的路书"正是 PRD §5.7 给自己的定位。
        */}
        <h1
          lang={locale === "en" ? "la" : undefined}
          className="landing-rise max-w-[820px] text-balance text-center font-display text-title font-normal leading-[1.28] tracking-[0.02em] text-ink sm:text-display sm:leading-[1.32]"
        >
          {t("heroTitle")}
        </h1>
        {/*
          原来是「收录 N 条热门徒步路线 · 覆盖 M 个地区 · 官方公告与准入状态逐条可溯」。
          中间那个「·」把三件事并成一串同等重量的短句，读起来像标签栏；
          改成逗号与分号之后，"收录—覆盖"是一句，"可溯"是另一句，才有主次。
        */}
        <p className="landing-rise mt-2.5 max-w-[420px] text-pretty text-center text-body leading-relaxed text-ink-faint sm:mt-3.5 sm:max-w-[540px]">
          {t("heroBody", { routes: allRoutes.length, regions: regionsCovered })}
        </p>

        {/* §3.3 统一搜索容器。宽度收到 640px —— 再宽就不像"一个输入框"，像一条横幅 */}
        <div className="landing-rise mt-9 w-full max-w-[640px]">
          <OmniSearch defaultQuery={first(sp.q) ?? ""} preserved={sp} locale={locale} />
        </div>

        {/*
          建议：空输入框对不知道怎么用的人是一堵墙。

          ── 为什么不再做成"标签" ──
          上一版是七个描边圆角胶囊。圆角胶囊 + 描边 + 悬停变描边色，
          是每个模板站点都有的那套标签组件，和"路书"没有关系。
          这里改成一条**索引**：无边框、只有名字，悬停时浮起一张白卡
          （纸上的东西的默认材质是纸），点击目标仍然 44px 高。

          七个名字本身也是信息 —— 它们标出这个库的国家跨度（法/西/日/尼/智/港/藏），
          比七个一模一样的胶囊更能说明"这个库有多大"。
        */}
        {/*
          英文的示例名比中文长（"Torres del Paine W" 本身就 18 个字符），
          640px 一行只放得下六个，第七个会单独掉到第二行 —— 一个孤零零的
          "Kailash Kora" 挂在中间，看起来像漏排。宽度放到 720、左右内边距收到
          px-2，英文七个刚好一行；窄屏仍然会自动换成两行。
        */}
        <nav
          aria-label={t("samplesLabel")}
          className="landing-rise mt-3 flex max-w-[720px] flex-wrap items-center justify-center gap-x-0.5"
        >
          {samples.map(({ route, shown, label }) => (
            /* 关掉预取：七个 chip 全在首屏，默认会顺手发七次 RSC 请求，
               每次都在服务端跑一遍搜索 —— 用户可能一个都不点。 */
            <Link
              key={route.id}
              href={withLocale(locale, `/?q=${encodeURIComponent(route.name)}`)}
              prefetch={false}
              title={shown.name}
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-body text-ink-soft transition-colors duration-150 hover:bg-card hover:text-ink hover:shadow-card-lift focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
            >
              {label}
            </Link>
          ))}
        </nav>

        {/*
          规范 §2 指出「规划视图」在顶栏与搜索框下方各有一个，是竞争性主操作。
          这里**只留一个**次要动作：给不知道搜什么的人一条出路。

          去掉行尾的「→」：箭头挂在链接文字后面，是模板站点了链接的方式；
          下划线（悬停时加深）本身就说明了"这是可以点的"。
        */}
        <Link
          href={withLocale(locale, "/?browse=1")}
          className="landing-rise mt-6 text-body font-medium text-brand underline decoration-brand/25 underline-offset-4 transition-colors duration-150 hover:decoration-brand focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        >
          {t("browseAll", { n: allRoutes.length })}
        </Link>

          {/*
            安全提醒 —— **纯文字，不做视觉强调**。

            先做过一版琥珀底框 + ⚠ 图标 + 「安全提醒」标题，用户反馈"太突兀、
            抢了用户注意力"。确实：首屏最该被看到的是标题和搜索框，
            一个带底色和边框的提示框会把视线从那里拉走。

            内容一个字没减，只是回到与页脚同级的安静文字。
            这也是原来的形态 —— 中间那版框是我自己加的。
          */}
          <p className="landing-rise mt-9 max-w-[560px] text-center text-aux leading-relaxed text-ink-faint">
            {t("safetyNotice")}
            <br />
            {t("safetyDetail")}
          </p>

        </main>

        <SiteFooter />
      </div>
    </div>
  );
}

/* ────────────────────────  搜索框  ──────────────────────── */

function SearchBox({ sp, locale }: { sp: SearchParams; locale: "zh" | "en" }) {
  const t = pickCopy(locale, COPY);
  const preserved = Object.entries(sp).filter(([k]) => k !== "q" && k !== "open" && k !== "browse");

  return (
    <form action={withLocale(locale, "/")} method="get" className="relative min-w-0 flex-1">
      {preserved.flatMap(([key, value]) => {
        const values = Array.isArray(value) ? value : [value];
        return values
          .filter((v): v is string => typeof v === "string" && v !== "")
          .map((v, i) => <input key={`${key}-${i}`} type="hidden" name={key} value={v} />);
      })}
      <span
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-body text-ink-faint"
        aria-hidden
      >
        ⌕
      </span>
      <input
        type="search"
        name="q"
        defaultValue={first(sp.q) ?? ""}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchLabel")}
        className="w-full rounded-full border border-line bg-card py-2 pl-8 pr-3 text-body text-ink placeholder:text-ink-faint/80 focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/12"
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
    <div className="rounded-lg border border-dashed border-line px-6 py-14 text-center">
      <p className="text-sub text-ink-soft">
        {query
          ? t("emptyQueryTitle", { query })
          : t("emptyFilterTitle")}
      </p>
      <p className="mt-1.5 text-body text-ink-faint">
        {query ? t("emptyQueryHint") : t("emptyFilterHint")}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {suggestions.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="rounded-full border border-line bg-card px-3.5 py-1.5 text-body text-ink-soft transition hover:border-ink-faint/40 hover:text-ink"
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
      <div className="mt-5 rounded-lg border border-line bg-card px-4 py-3.5">
        <pre className="overflow-x-auto rounded-lg bg-paper px-3 py-2 font-mono text-body text-ink">
          <code>pnpm ingest</code>
        </pre>
      </div>
    </div>
  );
}

/* ────────────────────────  小工具  ──────────────────────── */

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
