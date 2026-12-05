"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { DayItinerary } from "@/components/DayItinerary";
import {
  CalendarIcon,
  ChevronRightIcon,
  DownloadIcon,
  PrinterIcon,
  SearchIcon,
} from "@/components/Icons";
import { WeatherPanel } from "@/components/WeatherPanel";
import type { WeatherDay, WeatherSource } from "@/components/WeatherStrip";
import { Logo } from "@/components/Logo";
import { SiteFooter } from "@/components/SiteFooter";
import { AccessCard } from "@/components/workspace/AccessCard";
import { GearPanel } from "@/components/workspace/GearPanel";
import { SeasonCard } from "@/components/workspace/panels";
import { SectionHead } from "@/components/workspace/SectionHead";
import { MapPane, type BaseLayer } from "@/components/workspace/MapPane";
import { PhotoStrip } from "@/components/workspace/PhotoStrip";
import { ProfilePane } from "@/components/workspace/ProfilePane";
import { classifyGear } from "@/lib/gear";
import { buildMilestones, buildTrackProfile, routeAxisKm } from "@/lib/trackmath";
import { regionGroupLabel, type Route } from "@/lib/schema";
import { LocaleSwitch } from "@/components/LocaleSwitch";
import { copy } from "@/i18n/copy";
import { useCopy, useHref, useLocale } from "@/i18n/client";

/**
 * 双栏决策工作台
 * ==============
 *
 * 产品规范 §2 的布局：左侧空间、右侧决策，两侧共享一个 `activeKm` / `activeDay`。
 *
 * ── 为什么左侧必须常驻 ──
 *
 * 规范的原话是"without loss of spatial context"。这条是整个设计的立足点：
 * 在单栏页面里向下滚到"装备清单"时，地图早就滚出屏幕了 ——
 * 于是"这条线的哪一段要冰爪"这个问题就没法在同一个视野里回答。
 * 左栏固定之后，右侧滚到任何一块，地图和剖面都还在。
 *
 * ── 断点 ──
 *
 * 规范写明「最小 1440px、标准 1920px」。所以双栏从 `xl`（1280px）起启用，
 * 更窄的视口退回纵向堆叠 —— 在 1024px 上硬挤两栏，两边都会变得没法看。
 */
interface Props {
  route: Route;
  startISO: string | null;
  daysNeeded: number;
  weather: { days: WeatherDay[]; demElevation: number | null; source: WeatherSource } | null;
  weatherLabel: string;
  /**
   * 这条路线在几何里到底有没有可用坐标。
   *
   * 之前把「没有坐标」和「有坐标但天气源挂了」两件事合并成一句话，
   * 于是 TMB 明明有 318 点轨迹，页面却写「这条线还没有坐标数据」——
   * 把外部服务偶发失败说成产品缺数据，是错的。
   */
  weatherHasCoord: boolean;
  /** 服务端渲染好的右侧面板 */
  riskSlot: ReactNode;
  kpiSlot: ReactNode;
  policySlot: ReactNode;
  sourcesSlot: ReactNode;
  /** 实测分区。插在装备之后、来源之前 —— 位置理由见 CommunitySection 的注释 */
  communitySlot?: ReactNode;
}

const COPY = copy({
  zh: {
    searchPlaceholder: "搜路线或地区…",
    searchAria: "搜索路线",
    startDate: "出发日",
    judge: "判定",
    clearStart: "清除出发日",
    exportGpx: "导出 GPX",
    printPdf: "打印 PDF",

    longRouteLabel: "长距离路线：",
    longRouteA: "全程 {range} 天。这里的天数与推荐窗口都按",
    longRouteB: "全程",
    longRouteC: "计算 —— 多数人是分段走的，按你实际要走的区间重新估天数更准。",

    daysTitle: "逐日行程",
    daysMeta: "点一行，地图与剖面同时高亮",
    clearHighlight: "取消高亮",

    weatherTitle: "天气与风险",
    weatherPoint: "预报点 {label}",
    weatherUnavailable: "暂时取不到",
    weatherNoCoord: "无坐标",
    weatherError: "天气数据源暂时没有响应，刷新页面或稍后再试。路线本身的数据不受影响。",
    weatherNoCoordBody: "这条线还没有坐标数据，无法取天气。",

    gearTitle: "装备准备度",
    gearMeta: "共 {n} 项，其中安全底线 {safety} 项",

    paneIndexAria: "右栏索引",

    "pane.verdict": "判定",
    "pane.stats": "关键数字",
    "pane.season": "季节",
    "pane.photos": "实景",
    "pane.days": "逐日行程",
    "pane.weather": "天气",
    "pane.permit": "准入",
    "pane.access": "交通",
    "pane.gear": "装备",
    "pane.community": "实测",
    "pane.sources": "来源",
  },
  en: {
    searchPlaceholder: "Search routes or regions…",
    searchAria: "Search routes",
    startDate: "Start date",
    judge: "Verdict",
    clearStart: "Clear start date",
    exportGpx: "Export GPX",
    printPdf: "Print PDF",

    longRouteLabel: "Long route: ",
    longRouteA: "The full route takes {range} days. Day counts and recommended windows here are worked out for the",
    longRouteB: "whole route",
    longRouteC:
      " — most people walk it in sections, so re-estimate for the stretch you'll actually do.",

    daysTitle: "Day by day",
    daysMeta: "Click a day to highlight it on the map and profile",
    clearHighlight: "Clear highlight",

    weatherTitle: "Weather & risk",
    weatherPoint: "Forecast point {label}",
    weatherUnavailable: "Unavailable",
    weatherNoCoord: "No coordinates",
    weatherError:
      "The weather data source isn't responding right now — refresh or try again later. The route data itself is unaffected.",
    weatherNoCoordBody: "This route has no coordinates yet, so we can't fetch weather.",

    gearTitle: "Gear readiness",
    gearMeta: "{n} items, {safety} of them core safety",

    paneIndexAria: "Panel index",

    "pane.verdict": "Verdict",
    "pane.stats": "Numbers",
    "pane.season": "Seasons",
    "pane.photos": "Photos",
    "pane.days": "Days",
    "pane.weather": "Weather",
    "pane.permit": "Permits",
    "pane.access": "Access",
    "pane.gear": "Gear",
    "pane.community": "Reports",
    "pane.sources": "Sources",
  },
});

export function Workspace({
  route,
  startISO,
  daysNeeded,
  weather,
  weatherLabel,
  weatherHasCoord,
  riskSlot,
  kpiSlot,
  policySlot,
  sourcesSlot,
  communitySlot,
}: Props) {
  const t = useCopy(COPY);
  const locale = useLocale();
  const href = useHref();

  const [activeKm, setActiveKm] = useState<number | null>(null);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const [layer, setLayer] = useState<BaseLayer>("topo");

  /**
   * 唯一里程轴：官方/声明里程 > 剖面终点 > 逐日合计 > 轨迹弦长。
   *
   * 地图游标、剖面 x 轴、逐日高亮、读数角标全部用这一条轴上的 km，
   * 不再各自从 geometry 推一遍 —— 否则 GR20 会出现「KPI 200km /
   * 剖面止 183.6km / track 149.7km」三套尺子打架。
   */
  const axisKm = useMemo(
    () => routeAxisKm(route.geometry, route.altitudeProfile, route.intensity.distanceKm),
    [route.geometry, route.altitudeProfile, route.intensity.distanceKm],
  );

  const profile = useMemo(
    () => buildTrackProfile(route.geometry, route.altitudeProfile, route.intensity.distanceKm),
    [route.geometry, route.altitudeProfile, route.intensity.distanceKm],
  );
  const milestones = useMemo(
    () => buildMilestones(route.geometry.waypoints, profile, route.altitudeProfile),
    [route.geometry.waypoints, profile, route.altitudeProfile],
  );

  /**
   * 逐日区间与轴对齐。
   *
   * buildTrackProfile 内部在「逐日里程合计 ≠ 轴长」时会把每一天等比拉伸到轴上，
   * 这里用同一条规则（>0.05km 才缩放），否则剖面里高亮的日区间会与地形曲线错位。
   */
  const dayRanges = useMemo(() => {
    let acc = 0;
    const ranges = route.altitudeProfile
      .filter((d) => d.distanceKm !== null)
      .map((d) => {
        const from = acc;
        acc += d.distanceKm ?? 0;
        return { day: d.day, from, to: acc };
      });
    if (ranges.length > 0 && axisKm > 0 && Math.abs(axisKm - acc) > 0.05) {
      const k = axisKm / acc;
      return ranges.map((r) => ({ day: r.day, from: r.from * k, to: r.to * k }));
    }
    return ranges;
  }, [route.altitudeProfile, axisKm]);

  /*
   * 装备这一块的 meta 需要知道"安全底线有几项"。
   * classifyGear 是纯函数（按关键词把装备分成 safety / recommended），
   * 在这里算一次，而不是让 GearPanel 再往上抛一个回调。
   */
  const safetyGearCount = useMemo(
    () => classifyGear(route.experience.gearEssential).filter((g) => g.level === "safety").length,
    [route.experience.gearEssential],
  );

  /*
   * 吸顶索引的条目。只列真实存在的块 —— 没有实景照片的线不出现「实景」。
   */
  const paneItems = useMemo(
    () =>
      PANE_ITEMS.filter((it) => it.id !== "sec-photos" || route.photos.length > 0).map((it) => ({
        id: it.id,
        label: t(it.labelKey),
      })),
    [route.photos.length, t],
  );

  const activeEle = useMemo(() => {
    if (activeKm === null || profile.length === 0) return null;
    let best = profile[0];
    let bd = Infinity;
    for (const p of profile) {
      const d = Math.abs(p.dist - activeKm);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best.ele;
  }, [activeKm, profile]);

  const selectDay = (day: number | null) => {
    setActiveDay(day);
    if (day !== null) {
      const r = dayRanges.find((x) => x.day === day);
      if (r) setActiveKm((r.from + r.to) / 2);
    }
  };

  return (
    /*
       * ⚠ 固定一屏只在 xl（≥1280）成立。
       *
       * 原来无条件 `h-screen overflow-hidden`，在手机上就把地图+剖面
       * 钉死在顶部（实测 iPhone 390×844：左栏占 515px，右栏只剩 59px），
       * 而右栏有 3774px 内容要塞进这 59px 里滚 —— 根本没法用。
       *
       * 移动端改回**正常文档流 + 整页滚动**：地图 → 剖面 → 内容依次排下去，
       * 手指滑动就是滚页面，不存在"有的冻结有的滑动"。
       */
    <div className="flex min-h-screen flex-col bg-paper xl:h-screen xl:overflow-hidden">
      {/* ─────────── 全局顶栏（规范 §2） ─────────── */}
      <header className="glass-surface shrink-0 border-b border-line/80">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2 sm:px-5 sm:py-2.5 xl:flex-nowrap">
          <Logo size="sm" />

          <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-0.5 text-aux font-medium text-ink-soft lg:inline-flex">
            <span className="text-brand">{regionGroupLabel(route.location.regionGroup, locale)}</span>
            <span className="text-ink-faint/40">·</span>
            <span className="max-w-[170px] truncate text-ink">{route.name}</span>
          </span>

          <form action={href("/")} method="get" className="relative hidden min-w-0 flex-1 sm:ml-1 sm:block">
            <span
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
              aria-hidden
            >
              <SearchIcon className="size-3.5" />
            </span>
            <input
              type="search"
              name="q"
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchAria")}
              className="w-full max-w-[230px] rounded-full border border-line bg-paper py-1.5 pl-8 pr-3 text-body text-ink placeholder:text-ink-faint transition focus:border-brand/50 focus:bg-card focus:outline-none focus:ring-2 focus:ring-brand/12"
            />
          </form>

          <form
            action={href(`/route/${route.id}`)}
            method="get"
            className="order-3 flex w-full shrink-0 items-center gap-1.5 sm:order-none sm:w-auto"
          >
            <label className="flex flex-1 items-center gap-1.5 text-aux font-medium text-ink-soft sm:flex-none">
              <CalendarIcon className="size-3.5 shrink-0 text-brand" />
              <span className="hidden sm:inline">{t("startDate")}</span>
              <input
                type="date"
                name="start"
                defaultValue={startISO ?? ""}
                className="w-full rounded-full border border-line bg-paper px-2.5 py-1 font-mono text-aux tabular-nums text-ink transition focus:border-brand/50 focus:bg-card focus:outline-none focus:ring-2 focus:ring-brand/12 sm:w-auto"
              />
            </label>
            <button
              type="submit"
              className="shrink-0 cursor-pointer rounded-full bg-obsidian px-3.5 py-1.5 text-aux font-semibold text-card shadow-card transition hover:bg-brand active:scale-[0.98]"
            >
              {t("judge")}
            </button>
          </form>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {startISO && (
              <Link
                href={href(`/route/${route.id}`)}
                className="hidden rounded-full px-2 py-1 text-aux text-ink-faint transition hover:bg-paper-deep hover:text-ink xl:inline"
              >
                {t("clearStart")}
              </Link>
            )}
            <a
              href={`/api/routes/${route.id}/gpx`}
              aria-label={t("exportGpx")}
              title={t("exportGpx")}
              className="inline-flex size-8 items-center justify-center rounded-full border border-line bg-card text-aux font-medium text-ink-soft shadow-card transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand sm:h-auto sm:w-auto sm:gap-1.5 sm:px-3 sm:py-1.5"
            >
              <DownloadIcon className="size-3.5" />
              <span className="hidden sm:inline">{t("exportGpx")}</span>
            </a>
            <Link
              href={href(`/print/${route.id}${startISO ? `?start=${startISO}` : ""}`)}
              aria-label={t("printPdf")}
              title={t("printPdf")}
              className="inline-flex size-8 items-center justify-center rounded-full border border-line bg-card text-aux font-medium text-ink-soft shadow-card transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand sm:h-auto sm:w-auto sm:gap-1.5 sm:px-3 sm:py-1.5"
            >
              <PrinterIcon className="size-3.5" />
              <span className="hidden sm:inline">{t("printPdf")}</span>
            </Link>
            <LocaleSwitch />
          </div>
        </div>
      </header>

      {/* ─────────── 双栏 ─────────── */}
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        {/* 左栏：空间上下文，常驻不滚 */}
        <div className="flex shrink-0 flex-col gap-2.5 border-b border-line p-2.5 xl:h-full xl:min-h-0 xl:w-[55%] xl:border-b-0 xl:border-r">
          <div className="h-[46vh] min-h-[260px] shrink-0 xl:h-auto xl:min-h-0 xl:flex-[65]">
            <MapPane
              geometry={route.geometry}
              profile={profile}
              milestones={milestones}
              activeKm={activeKm}
              activeDay={activeDay}
              layer={layer}
              onLayerChange={setLayer}
              activeEle={activeEle}
              routeName={route.name}
              distanceKm={route.intensity.distanceKm}
            />
          </div>
          <div className="h-[26vh] min-h-[190px] shrink-0 xl:h-auto xl:min-h-0 xl:flex-[35]">
            <ProfilePane
              profile={profile}
              milestones={milestones}
              activeKm={activeKm}
              activeDay={activeDay}
              dayRanges={dayRanges}
              quality={route.geometry.profileQuality}
              distanceKm={route.intensity.distanceKm}
              trackLengthKm={route.geometry.lengthKm}
              onHover={setActiveKm}
            />
          </div>
        </div>

        {/* 右栏：决策内容，独立滚动 */}
        {/*
            右栏：内部滚动**只在 xl**。
            移动端交给整页滚动 —— 否则又变成"上面的固定、下面的在小框里滚"。
          */}
        <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          {/*
            吸顶索引。

            右栏改版后仍然有十块内容（2200px 左右），"想单独看装备"还是要滚。
            这条索引把十块折成一行可点的 chip，并随滚动高亮当前所在区块 ——
            它是"这一栏有多长"的地图，而不是又一个装饰条。
            只列真实存在的块：没有实景照片的线不出现「实景」。
          */}
          <PaneIndex items={paneItems} />

          <div className="space-y-2.5 p-3">
            {riskSlot}
            {kpiSlot}
            <SeasonCard route={route} locale={locale} />

            {/*
              长距离路线的单位提醒。

              用「天」当规划单位，对 20 天以内的线是对的；但 Via Alpina 是 116–150 天、
              GR10 是 45–60 天 —— 这类线几乎没人一次走完，都是分段走。
              界面上的「推荐耗时」「出发日窗口」全部按全程算，不说清楚会让人
              误以为这站不切实际（或者真的想请三个月假）。
            */}
            {route.intensity.daysMin !== null && route.intensity.daysMin >= 20 && (
              <p className="rounded-lg border border-line bg-card/60 px-3 py-2 text-aux text-ink-faint shadow-card">
                <b className="font-medium text-ink-soft">{t("longRouteLabel")}</b>
                {t("longRouteA", {
                  range: `${route.intensity.daysMin}${
                    route.intensity.daysMax !== null &&
                    route.intensity.daysMax !== route.intensity.daysMin
                      ? `–${route.intensity.daysMax}`
                      : ""
                  }`,
                })}
                <b className="font-medium text-ink-soft">{t("longRouteB")}</b>
                {t("longRouteC")}
              </p>
            )}

            {/* 实景：放在数字之后、行程之前。
                做计划的人先看数字（多远、多高、几天），紧接着想确认
                「这条线到底长什么样」——风景是决定去不去的直接依据，
                但不能盖过准入判定，所以不在整栏最顶上。 */}
            <PhotoStrip photos={route.photos} />

            {/* §3.1 每天走多少 */}
            <section
              id="sec-days"
              className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
            >
              <SectionHead
                icon="route"
                title={t("daysTitle")}
                meta={activeDay === null ? t("daysMeta") : undefined}
                action={
                  activeDay !== null ? (
                    <button
                      type="button"
                      onClick={() => setActiveDay(null)}
                      className="text-ann text-brand hover:underline"
                    >
                      {t("clearHighlight")}
                    </button>
                  ) : undefined
                }
              />
              <DayItinerary
                days={route.altitudeProfile}
                camps={route.logistics.camps}
                routeMaxAlt={route.intensity.maxAltitudeM}
                activeDay={activeDay}
                onSelect={selectDay}
                profile={profile}
                dayRanges={dayRanges}
              />
            </section>

            {/* §3.5 那几天天气 */}
            <section
              id="sec-weather"
              className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
            >
              <SectionHead
                icon="weather"
                title={t("weatherTitle")}
                meta={
                  weather
                    ? t("weatherPoint", { label: weatherLabel })
                    : weatherHasCoord
                      ? t("weatherUnavailable")
                      : t("weatherNoCoord")
                }
              />
              {weather ? (
                <WeatherPanel
                  route={route}
                  days={weather.days}
                  refAltM={weather.demElevation}
                  refLabel={weatherLabel}
                  source={weather.source}
                  tripStartISO={startISO}
                />
              ) : (
                <p className="rounded-lg border border-dashed border-line bg-paper px-3 py-2.5 text-body text-ink-faint">
                  {weatherHasCoord ? t("weatherError") : t("weatherNoCoordBody")}
                </p>
              )}
            </section>

            {/* §3.4 要办什么手续 */}
            {policySlot}

            {/* §3.7 怎么去·住哪 */}
            <AccessCard route={route} locale={locale} />

            {/* §3.6 要带什么 */}
            <section
              id="sec-gear"
              className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
            >
              <SectionHead
                icon="gear"
                title={t("gearTitle")}
                meta={t("gearMeta", {
                  n: route.experience.gearEssential.length,
                  safety: safetyGearCount,
                })}
              />
              <GearPanel
                bare
                routeId={route.id}
                routeName={route.name}
                items={route.experience.gearEssential}
              />
            </section>

            {/*
              实测 —— **必须**排在有出处的硬情报之后。
              若提到「要办什么手续」上面，读者会先读到"我 10 月 15 号进去了"、
              后读到"这条线当前禁止进入"；顺序反过来，结论就反过来了。
            */}
            {communitySlot}

            {/* §3.7 这些信息可靠吗（默认收起） */}
            {sourcesSlot}
          </div>
        </div>
      </div>

      {/*
        常驻底栏，**不放在右栏的滚动内容里**。
        用户最可能截图分享的就是这一页 —— 页脚要是跟着右栏滚走了，
        截图里就永远看不到域名和来源署名，而那正是最该出现的场合。
      */}
      <SiteFooter variant="bar" />
    </div>
  );
}

/* ────────────────────  吸顶索引  ──────────────────── */

/**
 * 右栏的区块清单。id 与各区块上的 `id` / `scroll-mt-12` 一一对应。
 * 顺序 = 阅读顺序：先"能不能去"，最后才是"这些信息可靠吗"。
 * 标签存的是文案键，渲染时才按当前语言取。
 */
const PANE_ITEMS: { id: string; labelKey: string }[] = [
  { id: "sec-verdict", labelKey: "pane.verdict" },
  { id: "sec-stats", labelKey: "pane.stats" },
  { id: "sec-season", labelKey: "pane.season" },
  { id: "sec-photos", labelKey: "pane.photos" },
  { id: "sec-days", labelKey: "pane.days" },
  { id: "sec-weather", labelKey: "pane.weather" },
  { id: "sec-permit", labelKey: "pane.permit" },
  { id: "sec-access", labelKey: "pane.access" },
  { id: "sec-gear", labelKey: "pane.gear" },
  { id: "sec-community", labelKey: "pane.community" },
  { id: "sec-sources", labelKey: "pane.sources" },
];

/**
 * 吸顶索引
 * ========
 *
 * 两个细节值得说明：
 *
 * ① **高亮用 IntersectionObserver 而不是滚动监听算 offsetTop**。
 *    右栏在 xl 是内部滚动容器、在移动端是整页滚动，两种滚动方式都成立；
 *    监听 scroll 再比位置既要在两种容器间切换，又每帧触发一次 layout。
 *
 * ② **跳转用 scrollIntoView**。它会滚最近的滚动祖先 —— 正好就是我们想要的行为
 *    （xl 滚右栏、移动端滚整页），不需要知道当前是哪一种。
 *    `scroll-mt-12` 是给吸顶条自己留的高度，否则跳过去标题会被压住。
 */
/**
 * 从某个元素往上找真正滚动的那一层。
 * xl 上是右栏自己滚（`xl:overflow-y-auto`），移动端是整页滚（文档），
 * 所以要按实际计算出来的 overflow 找，而不是写死某一个容器。
 */
function findScrollParent(from: HTMLElement | null): HTMLElement | null {
  let el = from?.parentElement ?? null;
  while (el && el !== document.body) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) return el;
    el = el.parentElement;
  }
  return null;
}

function PaneIndex({ items }: { items: { id: string; label: string }[] }) {
  const t = useCopy(COPY);
  const [active, setActive] = useState<string | null>(null);
  const stickyRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const itemsKey = items.map((it) => it.id).join(",");
  /*
    点击后的一小段"锁定"。
    滚到底时最后两三块的顶边永远越不过读数线（没有更多内容可滚了），
    按几何只能算出一块 —— 点「装备」会亮成「交通」。所以点击后锁住用户点的那块，
    等平滑滚动结束再放开；期间用户手动滚动会立刻解锁（见 update）。
  */
  const lockRef = useRef<{ id: string; until: number } | null>(null);

  /*
    高亮为什么不用 IntersectionObserver 了
    --------------------------------------
    用 IO 时 root 默认是视口，而右栏在 xl 是内部滚动容器：吸顶条（34px）和容器顶部
    都落在视口上沿那一小段里，于是「关键数字」会在滚动后仍被判为压线，而点「季节」
    跳过去时第一个命中的还是上一块 —— 点季节高亮数字，就是这个问题。

    现在直接按"区块顶边是否越过读数线"算：读数线 = 容器视口顶部 + 吸顶条高度 + 4px。
    取最后一个越过这条线的区块，正好是"当前正在读的那一块"，跳转后也必然命中目标。
  */
  useEffect(() => {
    if (items.length === 0) return;
    const stickyEl = stickyRef.current;
    const container = findScrollParent(navRef.current);

    const readLine = () => {
      const stickyH = stickyEl?.offsetHeight ?? 0;
      const top = container ? container.getBoundingClientRect().top : 0;
      return top + stickyH + 4;
    };

    let frame = 0;
    const update = () => {
      frame = 0;
      const lock = lockRef.current;
      if (lock) {
        if (Date.now() < lock.until) {
          setActive((prev) => (prev === lock.id ? prev : lock.id));
          return;
        }
        lockRef.current = null;
      }

      const y = readLine();
      let current = items[0].id;
      for (const it of items) {
        const el = document.getElementById(it.id);
        if (!el) continue;
        // 允许 1px 误差：小数像素、边框舍入都会让"刚好对齐"变成 0.5 之差
        if (el.getBoundingClientRect().top - 1 <= y) current = it.id;
      }

      // 滚到底时最后几块的顶边永远越不过读数线，按"最靠下且还看得见"取，
      // 否则停在底部高亮会一直卡在倒数第三块上。
      const atBottom = container
        ? container.scrollTop + container.clientHeight >= container.scrollHeight - 2
        : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        const bottomEdge = container
          ? container.getBoundingClientRect().bottom
          : window.innerHeight;
        for (const it of items) {
          const el = document.getElementById(it.id);
          if (!el) continue;
          if (el.getBoundingClientRect().top < bottomEdge - 24) current = it.id;
        }
      }

      setActive((prev) => (prev === current ? prev : current));
    };
    const schedule = () => {
      // 平滑滚动是程序触发的，不该打断点击锁定；手动滚动（滚轮/触摸）才解锁
      if (frame === 0) frame = requestAnimationFrame(update);
    };

    update();
    const target: HTMLElement | Window = container ?? window;
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [itemsKey, items]);

  /*
    跳转为什么要自己算 scrollTop
    ----------------------------
    `scrollIntoView` 只保证区块顶边到"滚动容器上沿"，但上沿被吸顶条压着 34px，
    于是每次跳过去都少一截（标题被盖住、还露出上一块的尾巴）。
    这里显式把区块顶边挪到"吸顶条下沿 + 4px"，xl 滚右栏、移动端滚整页，都准。
  */
  const jumpTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const stickyH = stickyRef.current?.offsetHeight ?? 0;
    const container = findScrollParent(navRef.current);
    lockRef.current = { id, until: Date.now() + 900 };
    setActive(id);
    if (container) {
      const delta = el.getBoundingClientRect().top - container.getBoundingClientRect().top - stickyH - 4;
      container.scrollTo({ top: container.scrollTop + delta, behavior: "smooth" });
    } else {
      const delta = el.getBoundingClientRect().top - stickyH - 4;
      window.scrollTo({ top: window.scrollY + delta, behavior: "smooth" });
    }
  };

  /*
    英文标签比中文长（汉字一两个字符，英文一个词），648px 的右栏放不下 11 个 chip。
    所以这里允许横向滚动，并在**真的滚得动**时才画右侧渐隐 + 一个箭头 ——
    否则用户会以为「来源」那一块不存在。中文版宽度够，不出现这个提示。
  */
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const check = () => setOverflowing(el.scrollWidth - el.clientWidth > 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, [items]);

  return (
    <div ref={stickyRef} className="glass-surface sticky top-0 z-10 border-b border-line/80 px-3 py-2">
      <div className="relative">
      <nav
        ref={navRef}
        aria-label={t("paneIndexAria")}
        className="flex gap-1 overflow-x-auto pr-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((it) => {
          const on = active === it.id;
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => jumpTo(it.id)}
              aria-current={on ? "true" : undefined}
              className={`shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-ann font-medium transition-all duration-200 ${
                on
                  ? "bg-obsidian text-card shadow-card"
                  : "text-ink-faint hover:bg-card hover:text-ink"
              }`}
            >
              {it.label}
            </button>
          );
        })}
      </nav>
      {overflowing && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-end bg-gradient-to-l from-paper to-transparent pr-1 text-ink-faint"
        >
          <ChevronRightIcon className="size-3.5" />
        </div>
      )}
      </div>
    </div>
  );
}
