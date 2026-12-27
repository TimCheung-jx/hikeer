import covers from "@/lib/route-covers.json";
import { notFound } from "next/navigation";

import { fetchWeather, weatherAnchor } from "@/components/WeatherStrip";
import { CommunitySection } from "@/components/community/CommunitySection";
import { Workspace } from "@/components/workspace/Workspace";
import { PermitCard } from "@/components/workspace/PermitCard";
import { SourcesCard, StatsCard, VerdictCard } from "@/components/workspace/panels";
import { availabilityFor, recommendedWindows, daysNeededFor } from "@/lib/availability";
import { localizeRoute } from "@/lib/localize";
import { days, km } from "@/lib/display";
import { buildCommunityView } from "@/lib/community/view";
import { getRouteById } from "@/lib/db";
import { pageLocale, pageMetadata } from "@/i18n/meta";
import { canExportGpx, gpxBlocked } from "@/lib/gpx";
import { tripStart, tripSpan } from "@/lib/urls";
import { copy, pickCopy } from "@/i18n/copy";
import { regionGroupLabel } from "@/lib/schema";
import type { Metadata } from "next";

/**
 * 英文页的标题用路线的英文名（覆盖层缺译时回退中文，与正文一致）。
 * 这里不能写成静态 `metadata` —— 标题依赖具体路线。
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const locale = await pageLocale(params);
  const { id } = await params;
  const raw = getRouteById(id);
  if (!raw) return {};
  const route = localizeRoute(raw, locale);
  const stats = [km(route.intensity.distanceKm), days(route.intensity.daysMin, route.intensity.daysMax, locale)]
    .filter(Boolean)
    .join(" · ");
  return pageMetadata({
    locale,
    path: `/route/${route.id}`,
    title: {
      zh: `${route.name} · 路线工作台 — hikeer`,
      en: `${route.name} · Route workbench — hikeer`,
    },
    description: {
      zh: `${route.location.regionGroup}的「${route.name}」：${stats}，准入判定、逐日行程、季节窗口与全部来源。`,
      en: `${route.name} (${regionGroupLabel(route.location.regionGroup, "en")}): ${stats}. Access rules, day-by-day itinerary, season windows and every source.`,
    },
  });
}

/**
 * 路线决策工作台
 * ==============
 *
 * 产品规范 §2：桌面双栏工作台。落地页保持极简（用户明确确认过），
 * **点进某条线才进入这里**。
 *
 * ── 为什么不放在卡片里内联展开 ──
 *
 * 规范要求左栏 "Fixed Viewport, Full-Height Sticky"。全高固定栏需要一个
 * **页面级**的布局容器 —— 卡片网格里的一个格子撑不出全高，而且卡片本身还在滚动。
 * 所以它必须是一个独立页面。
 */

export const dynamic = "force-dynamic";

const COPY = copy({
  zh: { risk: "查看所选日期的季节风险", trackStart: "轨迹起点" },
  en: { risk: "Seasonal risks for these dates", trackStart: "Track start" },
});

export default async function RouteWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await pageLocale(params);
  const t = pickCopy(locale, COPY);
  const { id } = await params;
  const sp = await searchParams;
  const rawRoute = getRouteById(id);
  if (!rawRoute) notFound();
  /*
   * 数据双语化：原数据是中文权威源，`localizeRoute` 只在英文页面叠加覆盖层。
   * 中文页面拿到的是同一个对象，不做任何改写。
   */
  const route = localizeRoute(rawRoute, locale);

  /*
   * 严格解析出发日与行程天数（与列表页共用 `tripStart` / `tripSpan`）。
   *
   * 旧版只做 `^\d{4}-\d{2}-\d{2}$` 外形校验：`2026-99-99` 能过，进而让
   * `addDays` 抛出 `RangeError: Invalid time value` —— 分享链接带了个坏日期
   * 就整页 500。这里改成和列表页同一套严格校验：不合法就当没填。
   */
  const startISO = tripStart(sp);
  const routeDays = daysNeededFor(route);
  const requestedDays = tripSpan(sp, routeDays);

  /* ── 出发日判定与推荐窗口 ── */
  const availability = startISO ? availabilityFor(route, startISO, requestedDays, locale) : null;
  const coveredDays = availability?.days ?? requestedDays;
  const windows =
    availability && availability.verdict === "blocked"
      ? recommendedWindows(route, startISO!, coveredDays, locale)
      : [];

  /* ── 天气（只在进入工作台时取，列表页不预取） ── */
  const anchor = weatherAnchor(route.geometry, locale);
  const weather = anchor ? await fetchWeather(anchor.lat, anchor.lon) : null;

  /* ── 服务端渲染的右栏面板 ── */
  const cover = covers[route.id as keyof typeof covers];
  const image = cover ? `/heroes/routes/${route.id}` : null;
  const photos = cover ? [
    { ...cover, thumbUrl: `${image}.webp`, fetchedAt: "2026-12-26" },
    ...route.photos.filter(photo => photo.pageUrl !== cover.pageUrl),
  ] : route.photos;

  // 改道公告优先展示。保留季节风险，禁行、手续和未知判定仍置顶。
  const noticeOnly = route.id === "maclehose-trail" && !route.permit.itinerarySuspended &&
    (!availability || availability.verdict === "open" || availability.verdict === "advisory");
  const riskSlot = noticeOnly ? (
    <section id="sec-verdict" className="text-aux text-ink-soft">
      {availability && availability.reasons.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 font-medium">{t("risk")}</summary>
          {availability.reasons.map((reason, i) => <p key={i}>{reason}</p>)}
        </details>
      )}
    </section>
  ) : (
    <VerdictCard
      key="risk"
      route={route}
      availability={availability}
      windows={windows}
      startISO={startISO}
      daysNeeded={coveredDays}
      requestedDays={requestedDays}
      locale={locale}
    />
  );

  const kpiSlot = <StatsCard key="kpi" route={route} locale={locale} />;

  const policySlot = <PermitCard key="policy" route={route} locale={locale} />;

  const sourcesSlot = <SourcesCard key="sources" route={route} locale={locale} />;

  /*
    实测分区。`buildCommunityView` 内部已经做完鉴权 ——
    交给客户端组件的数据，都是"这个访客有权看到的东西"。
  */
  // 社区层也按语言出文案（对账标签、可见性说明走 verdictMeta/crowdLabel/days/km）
  const community = await buildCommunityView(route, locale);
  const communitySlot = <CommunitySection key="community" routeId={route.id} data={community} />;

  return (
    <Workspace
      key={route.id}
      review={sp.review === "1"}
      cover={cover && image ? {
        desktop: `${image}.webp`, mobile: `${image}-sm.webp`,
        x: cover.x, y: cover.y, shade: cover.shade, regional: cover.regional,
      } : null}
      coveredDays={coveredDays}
      endISO={availability?.to ?? null}
      noticeOnly={noticeOnly}
      allowGpx={!gpxBlocked(route, availability?.verdict) && canExportGpx(route.geometry)}
      route={{ ...route, photos }}
      startISO={startISO}
      span={tripSpan(sp, 0)}
      weather={weather}
      weatherLabel={anchor?.label ?? t("trackStart")}
      weatherHasCoord={anchor !== null}
      riskSlot={riskSlot}
      kpiSlot={kpiSlot}
      policySlot={policySlot}
      sourcesSlot={sourcesSlot}
      communitySlot={communitySlot}
    />
  );
}
