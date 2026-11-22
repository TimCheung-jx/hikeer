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
import { availabilityFor, type Availability } from "@/lib/availability";
import { countReportsByRoute } from "@/lib/community/db";
import { getAllRoutes, getMeta, getRouteById, queryRoutes } from "@/lib/db";
import { computeFacets } from "@/lib/facets";
import { shortDateTime } from "@/lib/display";
import { isFilterEmpty, parseFilter } from "@/lib/filter";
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

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const allRoutes = getAllRoutes();

  if (allRoutes.length === 0) return <NoData />;

  // 一次取全部计数，避免每张卡片各查一次库
  const reportCounts = countReportsByRoute();

  const q = first(sp.q)?.trim() ?? "";
  const browse = first(sp.browse) === "1";
  const startISO = tripStart(sp);
  const filter = parseFilter(sp);
  const filtered = !isFilterEmpty(filter);

  /* ── 落地页：什么都没触发 ── */
  if (!q && !browse && startISO === null && !filtered) {
    return <Landing allRoutes={allRoutes} sp={sp} />;
  }

  /* ── 结果视图 ── */

  /** 用户显式填的行程天数。没填时每条线按自身天数上限判定。 */
  const explicitSpan = (() => {
    const n = Number.parseInt(first(sp.span) ?? "", 10);
    return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_TRIP_DAYS) : null;
  })();

  const spanFor = (r: Route) => tripSpan(sp, r.intensity.daysMax ?? r.intensity.daysMin ?? 3);

  const availabilityById = new Map<string, Availability>();
  if (startISO) {
    for (const r of allRoutes) {
      availabilityById.set(r.id, availabilityFor(r, startISO, spanFor(r)));
    }
  }
  const availOf = (id: string) => availabilityById.get(id);

  /*
   * 「排除去不了的」在有出发日时改为按日期判定：
   * 同一条线冬天去不了不代表夏天去不了，只按 permit.status 排除会误伤。
   * 仍然只排除 blocked —— 未核实（unknown）不能被一起藏起来。
   */
  let routes = queryRoutes(filter);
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
      const anchor = weatherAnchor(r.geometry);
      if (!anchor) return;
      const w = await fetchWeather(anchor.lat, anchor.lon);
      if (w) weatherByRoute.set(r.id, { days: w.days, label: anchor.label });
    }),
  );

  const ingestedAt = getMeta("ingested_at");

  return (
    <div className="min-h-screen pb-24">
      {/* ─────────── 紧凑顶栏 ─────────── */}
      <SiteHeader
        routeCount={allRoutes.length}
        sticky
        center={<SearchBox sp={sp} />}
        className="z-20"
      />

      <div className="sticky top-[57px] z-10 border-b border-line/60 bg-paper/88 backdrop-blur-md">
        <div className="mx-auto max-w-[1320px] px-5 pb-2.5 pt-2.5 sm:px-8">
          <TripBar sp={sp} startISO={startISO} span={explicitSpan} summary={tripSummary} />

          {/* 筛选默认收起 —— 落地时不该看到一堆条件 */}
          <details className="group mt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[12.5px] text-ink-soft [&::-webkit-details-marker]:hidden">
              <span className="transition group-open:rotate-90">▸</span>
              筛选{filtered ? <span className="text-brand">（已启用）</span> : ""}
              <span className="text-ink-faint">
                {allRoutes.length} 条路线 · {routes.length} 条符合
              </span>
            </summary>
            <div className="mt-2 space-y-2 pb-1">
              <RegionPills sp={sp} facets={facets} />
              <ChipBar sp={sp} facets={facets} />
            </div>
          </details>
        </div>
      </div>

      {/* ─────────── 结果 ─────────── */}
      <main className="mx-auto max-w-[1320px] px-5 pt-5 sm:px-8">
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <p className="text-[12.5px] text-ink-faint">
            <span className="font-mono tabular-nums text-ink-soft">{routes.length}</span> 条路线
            {ingestedAt && (
              <span className="ml-2 text-[11px]" title="源数据变化时会自动重建索引，无需手动操作">
                · 索引更新于 {shortDateTime(ingestedAt)}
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
          <EmptyResult query={q} />
        ) : (
          <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {routes.map((route) => {
              const inCompare = compareIds.includes(route.id);
              return (
                <RouteCard
                  key={route.id}
                  route={route}
                  openHref={`/route/${route.id}`}
                  compareHref={toggleHref(sp, "compare", route.id)}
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

        <footer className="mt-12 border-t border-line-soft pt-5 text-[11px] leading-relaxed text-ink-faint">
          hikeer · 徒步路线情报。所有信息来自公开来源并逐条可回溯；标「未核实」的字段表示我们
          没能找到可靠出处，请勿理解为「没问题」。轨迹与点位数据 © OpenStreetMap contributors（ODbL），
          地形高程 © Open-Meteo / Copernicus DEM。
        </footer>
      </main>

      <CompareBar sp={sp} selected={compareRoutes} />
    </div>
  );
}

/* ────────────────────────  落地页  ──────────────────────── */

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
function Landing({ allRoutes, sp }: { allRoutes: Route[]; sp: SearchParams }) {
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
  const SAMPLE_CHIPS: { id: string; label: string }[] = [
    { id: "tour-du-mont-blanc", label: "环勃朗峰" },
    { id: "camino-frances", label: "朝圣之路" },
    { id: "kumano-kodo-nakahechi", label: "熊野古道" },
    { id: "everest-base-camp", label: "EBC" },
    { id: "torres-del-paine-w", label: "百内 W 线" },
    { id: "maclehose-trail", label: "麦理浩径" },
    { id: "kailash-kora", label: "冈仁波齐" },
  ];
  const samples = SAMPLE_CHIPS.flatMap(({ id, label }) => {
    const r = allRoutes.find((x) => x.id === id);
    return r ? [{ route: r, label }] : [];
  });

  // 信任徽章已移除（用户反馈"像开发说明"），这两个统计量随之不再需要

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-paper">
      {/* 背景在 header 之下、内容之上 —— 交给绝对定位层叠，不改动布局流 */}
      <HeroBackdrop />

      <div className="relative z-10 flex flex-1 flex-col">
        <SiteHeader routeCount={allRoutes.length} />

        <main className="flex flex-1 flex-col items-center justify-center px-5 pb-16 pt-6">
        {/*
          规范 §3.2：**移除与顶栏重复的居中 LOGO**，改用正文级标题。
          同一个词标在一屏里出现两次、还是同样的视觉重量，会让人以为页面没写完；
          而且首屏最该说的不是"我叫什么"，是"我能帮你决定什么"。
        */}
        <h1 className="max-w-[820px] text-center text-[32px] font-bold leading-tight tracking-tight text-ink sm:text-[40px]">
          循此苦旅，以达繁星。
        </h1>
        <p className="mt-3 max-w-[620px] text-center text-[14px] leading-relaxed text-ink-faint">
          收录 {allRoutes.length} 条热门徒步路线 · 覆盖 {regionsCovered} 个地区 ·
          官方公告与准入状态逐条可溯
        </p>

        {/* §3.3 统一搜索容器 */}
        <div className="mt-8 w-full max-w-[720px]">
          <OmniSearch defaultQuery={first(sp.q) ?? ""} preserved={sp} />
        </div>

        {/* 建议：空输入框对不知道怎么用的人是一堵墙 */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {samples.map(({ route, label }) => (
            <a
              key={route.id}
              href={`/?q=${encodeURIComponent(route.name)}`}
              title={route.name}
              className="rounded-full border border-line bg-card px-3 py-1.5 text-[12.5px] text-ink-soft transition hover:border-ink-faint/40 hover:text-ink"
            >
              {label}
            </a>
          ))}
        </div>

        {/*
          规范 §2 指出「规划视图」在顶栏与搜索框下方各有一个，是竞争性主操作。
          这里**只留一个**次要动作：给不知道搜什么的人一条出路。
        */}
        <Link
          href="/?browse=1"
          className="mt-8 text-[13px] font-medium text-brand transition hover:underline"
        >
          浏览全部 {allRoutes.length} 条路线 →
        </Link>

          {/*
            安全提醒 —— **纯文字，不做视觉强调**。

            先做过一版琥珀底框 + ⚠ 图标 + 「安全提醒」标题，用户反馈"太突兀、
            抢了用户注意力"。确实：首屏最该被看到的是标题和搜索框，
            一个带底色和边框的提示框会把视线从那里拉走。

            内容一个字没减，只是回到与页脚同级的安静文字。
            这也是原来的形态 —— 中间那版框是我自己加的。
          */}
          <p className="mt-8 max-w-[620px] text-center text-[11.5px] leading-relaxed text-ink-faint">
            本站内容仅供参考，不构成建议。户外有风险，出行需谨慎。
            <br />
            所有判定基于公开来源的结构化整理，非官方发布；准入状态会变化，出发前请再查一次官方公告。
          </p>

        </main>

        <SiteFooter />
      </div>
    </div>
  );
}

/* ────────────────────────  搜索框  ──────────────────────── */

function SearchBox({ sp }: { sp: SearchParams }) {
  const preserved = Object.entries(sp).filter(([k]) => k !== "q" && k !== "open" && k !== "browse");

  return (
    <form action="/" method="get" className="relative min-w-0 flex-1">
      {preserved.flatMap(([key, value]) => {
        const values = Array.isArray(value) ? value : [value];
        return values
          .filter((v): v is string => typeof v === "string" && v !== "")
          .map((v, i) => <input key={`${key}-${i}`} type="hidden" name={key} value={v} />);
      })}
      <span
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-ink-faint"
        aria-hidden
      >
        ⌕
      </span>
      <input
        type="search"
        name="q"
        defaultValue={first(sp.q) ?? ""}
        placeholder="搜路线名或地区…"
        aria-label="搜索路线"
        className="w-full rounded-full border border-line bg-card py-2 pl-8 pr-3 text-[13.5px] text-ink placeholder:text-ink-faint/80 focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/12"
      />
    </form>
  );
}

/* ────────────────────────  空状态  ──────────────────────── */

function EmptyResult({ query }: { query?: string }) {
  const suggestions = [
    { label: "取消全部筛选", href: "/?browse=1" },
    { label: "只看 4-7 天", href: "/?browse=1&days=mid" },
    { label: "只看海拔 4000+", href: "/?browse=1&alt=4000" },
  ];
  return (
    <div className="rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      <p className="text-[15px] text-ink-soft">
        {query ? `库里还没有「${query}」` : "这个组合下没有路线"}
      </p>
      <p className="mt-1.5 text-[12.5px] text-ink-faint">
        {query
          ? "已经把这个需求记下来了 —— 攒够同类需求会优先收录，到时候直接搜得到。"
          : "试试放宽一个条件 —— 又长又开放的线本来就不多"}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {suggestions.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="rounded-full border border-line bg-card px-3.5 py-1.5 text-[12.5px] text-ink-soft transition hover:border-ink-faint/40 hover:text-ink"
          >
            {s.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function NoData() {
  return (
    <div className="mx-auto flex min-h-screen max-w-[560px] flex-col justify-center px-6">
      <h1>
        <Logo size="md" href={null} />
      </h1>
      <p className="mt-2 text-[14px] text-ink-soft">还没有任何路线数据。</p>
      <div className="mt-5 rounded-xl border border-line bg-card px-4 py-3.5">
        <pre className="overflow-x-auto rounded-lg bg-paper px-3 py-2 font-mono text-[12.5px] text-ink">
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
