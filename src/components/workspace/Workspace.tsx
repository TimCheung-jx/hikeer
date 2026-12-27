"use client";

import { mappedDays, partialDays } from "@/lib/daily";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { MAX_TRIP_DAYS, tripQuery } from "@/lib/urls";
import { DayItinerary } from "@/components/DayItinerary";
import {
  CalendarIcon,
  ChevronRightIcon,
  DownloadIcon,
  PrinterIcon,
  ArrowLeftIcon, CloseIcon, MapIcon, SearchIcon,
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
import { needsGpxDates } from "@/lib/gpx";
import { classifyGear } from "@/lib/gear";
import { buildMilestones, buildTrackProfile, routeAxisKm } from "@/lib/trackmath";
import type { Route } from "@/lib/schema";
import { LocaleSwitch } from "@/components/LocaleSwitch";
import { copy } from "@/i18n/copy";
import { useCopy, useHref, useLocale } from "@/i18n/client";

import { days, km, metres } from "@/lib/display";
import { stageEnds, StageGuide, StageChecklist, TrailNotice } from "./MacLehose";
import { TripReview } from "./TripReview";
import { Supply } from "./Supply";
import styles from "./Workspace.module.css";

interface Props {
  review: boolean;
  route: Route;
  startISO: string | null;
  span: number;
  coveredDays: number;
  endISO: string | null;
  cover: {
    desktop: string; mobile: string;
    x: number; y: number; shade: string; regional: boolean;
  } | null;
  noticeOnly: boolean;
  allowGpx: boolean;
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
  communitySlot?: ReactNode;
}

const COPY = copy({
  zh: {
    exampleTitle: "参考行程",
    partialLabel: "仅部分日程，未映射到全线",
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

    library: "路线库", edit: "修改", plan: "出发计划", choose: "选择出发日", duration: "行程天数",
    review: "行前核对", stages: "路段", policy: "准入与露营", supply: "补给与下撤", sources: "来源",
    terrain: "路线与海拔", actions: "行程与导出", close: "关闭", more: "详细数据",
    distance: "全程里程", estimate: "预计用时", climb: "累计爬升估算",
    macLocation: "中国香港　/　新界", macEndpoints: "北潭涌 → 屯门　｜　全程 10 段",
    photos: "实景", macPhoto: "第 8 段", photoCredit: "封面来源", regionCredit: "区域参考图", crop: "已转为 WebP，按屏幕裁切展示", check: "待核实清单",
    seasonal: "季节与天气", noGpx: "当前行程不可导出 GPX", dateForGpx: "请先选择出发日和天数，核对禁入时段后再导出 GPX。",
    trackNote: "图示轨迹约 {track}，全程 {total}。请核对改道，勿仅凭图示导航。",
    noTrack: "仅供参考，出发前请核对最新路线和现场指示。",
    itinerary: "行程", verified: "路线资料核实于 {date}",
  },
  en: {
    exampleTitle: "Sample itinerary",
    partialLabel: "Partial itinerary, not mapped",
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

    library: "Routes", edit: "Edit", plan: "Trip dates", choose: "Choose a start date", duration: "Days",
    review: "Review", stages: "Trail", policy: "Permits", supply: "Supplies & exits", sources: "Sources",
    terrain: "Map & profile", actions: "Trip & export", close: "Close", more: "Detailed stats",
    distance: "Distance", estimate: "Est. time", climb: "Est. ascent",
    macLocation: "Hong Kong　/　New Territories", macEndpoints: "Pak Tam Chung → Tuen Mun · 10 stages",
    photos: "Photos", macPhoto: "Stage 8", photoCredit: "Cover credit", regionCredit: "Regional reference photo", crop: "Converted to WebP and cropped to fit the screen", check: "Checklist",
    seasonal: "Seasons & weather", noGpx: "GPX unavailable for this trip", dateForGpx: "Set the start date and duration to check closures before exporting GPX.",
    trackNote: "Displayed track ~{track}, full length {total}. Check diversions and do not navigate by this alone.",
    noTrack: "For reference only. Check current trail conditions and signs.",
    itinerary: "Itinerary", verified: "Route data verified {date}",
  },
});

type Panel = "review" | "stages" | "policy" | "supply" | "sources";
type Modal = "terrain" | "actions" | "plan" | "check" | "photos";

export function Workspace({
  route,
  review,
  startISO,
  span,
  coveredDays,
  endISO,
  cover,
  noticeOnly,
  allowGpx,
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
  const query = tripQuery(startISO, span);

  const [activeKm, setActiveKm] = useState<number | null>(null);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const [layer, setLayer] = useState<BaseLayer>("topo");

  const mapDays = useMemo(() => mappedDays(route), [route]);
  const axisKm = useMemo(
    () => routeAxisKm(route.geometry, mapDays, route.intensity.distanceKm),
    [route.geometry, mapDays, route.intensity.distanceKm],
  );

  const mac = route.id === "maclehose-trail" && !route.permit.itinerarySuspended;
  const profile = useMemo(() => {
    const points = buildTrackProfile(route.geometry, mapDays, route.intensity.distanceKm);
    if (!mac) return points;
    return points.map(p => ({ ...p, dayId: 1 + stageEnds.findIndex((end, i) => p.dist <= end || i === stageEnds.length - 1) }));
  }, [mac, route.geometry, mapDays, route.intensity.distanceKm]);
  const milestones = useMemo(
    () => buildMilestones(route.geometry.waypoints, profile, mapDays),
    [route.geometry.waypoints, profile, mapDays],
  );

  /**
   * 逐日区间与轴对齐。
   *
   * buildTrackProfile 内部在「逐日里程合计 ≠ 轴长」时会把每一天等比拉伸到轴上，
   * 这里用同一条规则（>0.05km 才缩放），否则剖面里高亮的日区间会与地形曲线错位。
   */
  const dayRanges = useMemo(() => {
    if (mac) return stageEnds.map((to, i) => ({ day: i + 1, from: stageEnds[i - 1] ?? 0, to }));
    let acc = 0;
    const ranges = mapDays
      .filter((d) => d.distanceKm !== null)
      .map((d) => {
        const from = acc;
        acc += d.distanceKm ?? 0;
        return { day: d.day, from, to: acc };
      });
    if (ranges.length > 0 && acc > 0 && axisKm > 0 && Math.abs(axisKm - acc) > 0.05) {
      const k = axisKm / acc;
      return ranges.map((r) => ({ day: r.day, from: r.from * k, to: r.to * k }));
    }
    return ranges;
  }, [mapDays, axisKm, mac]);

  /*
   * 装备这一块的 meta 需要知道"安全底线有几项"。
   * classifyGear 是纯函数（按关键词把装备分成 safety / recommended），
   * 在这里算一次，而不是让 GearPanel 再往上抛一个回调。
   */
  const safetyGearCount = useMemo(
    () => classifyGear(route.experience.gearEssential).filter((g) => g.level === "safety").length,
    [route.experience.gearEssential],
  );

  const suspended = route.permit.itinerarySuspended;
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
    if (day === null) setActiveKm(null);
    if (day !== null) {
      const r = dayRanges.find((x) => x.day === day);
      if (r) setActiveKm((r.from + r.to) / 2);
    }
  };

  const [panel, setPanel] = useState<Panel>(review ? "review" : "stages");
  const [modal, setModal] = useState<Modal | null>(null);
  const [wide, setWide] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const tabs: Panel[] = suspended ? ["policy", "sources"] : ["review", "stages", "policy", "supply", "sources"];
  const current = suspended && panel !== "sources" ? "policy" : panel;

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => {
      setWide(media.matches);
      if (media.matches) setModal((open) => open === "terrain" ? null : open);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);

  const end = endISO && endISO !== startISO
    ? endISO.slice(endISO.slice(0, 4) === startISO?.slice(0, 4) ? 5 : 0)
    : null;
  const dateRange = startISO ? [startISO, end].filter(Boolean).join(" – ").replaceAll("-", ".") : t("choose");
  const { distanceKm, totalAscentM, daysMin, daysMax } = route.intensity;
  const track = route.geometry.lengthKm;
  const photo = route.photos[0];
  const endpoints = [route.location.startPoint, route.location.endPoint]
    .map((point) => point?.split(/[（(；;]/)[0]).filter(Boolean).join(" → ");
  const title = route.name.replace(/\s*[（(]([^()（）]+)[）)]$/, "").trim() || route.name;
  const alias = route.name.slice(title.length).replace(/[()（）]/g, "").trim();
  const terrain = (
    <div className={styles.terrain}>
      <div className={styles.map}>
        <MapPane
          geometry={route.geometry}
          profile={profile}
          milestones={milestones}
          activeKm={activeKm}
          activeDay={activeDay}
          layer={layer}
          onLayerChange={setLayer}
          activeEle={activeEle}
          stages={mac}
          routeName={title}
        />
      </div>
      <div className={styles.profile}>
        <ProfilePane
          profile={profile}
          milestones={milestones}
          activeKm={activeKm}
          activeDay={activeDay}
          dayRanges={dayRanges}
          quality={route.geometry.profileQuality}
          onHover={setActiveKm}
        />
      </div>
      <p>{track && distanceKm && Math.abs(track - distanceKm) > 0.5
        ? t("trackNote", { track: km(track), total: km(distanceKm) }) : t("noTrack")}</p>
    </div>
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href={href(`/?browse=1${query.replace("?", "&")}`)} aria-label={t("library")}>
          <ArrowLeftIcon className="size-5" />
        </Link>
        <Logo size="sm" tone="light" href={href("/")} />
        <nav className={styles.crumb}>
          <Link href={href(`/?browse=1${query.replace("?", "&")}`)}>{t("library")}</Link>
          {tabs.filter(tab => tab !== "sources").map(tab => (
            <a key={tab} href="#route-tabs" onClick={() => setPanel(tab)}>{t(tab)}</a>
          ))}
        </nav>
        <form action={href("/")} method="get" className={styles.search}>
          <SearchIcon className="size-4" />
          <input type="search" name="q" placeholder={t("searchPlaceholder")} aria-label={t("searchAria")} />
        </form>
        <LocaleSwitch className={styles.locale} />
        <button className={styles.primary} onClick={() => setModal("actions")}>{t("actions")} <ChevronRightIcon className="size-4 rotate-90" /></button>
      </header>

      <section
        className={styles.hero}
        data-shade={cover?.shade}
        style={{
          "--desktop": `url("${cover?.desktop ?? `/cards/${route.id}.webp`}")`,
          "--mobile": cover ? `url("${cover.mobile}")` : "var(--desktop)",
          "--focus-x": `${cover?.x ?? 50}%`,
          "--focus-y": `${cover?.y ?? 42}%`,
        } as CSSProperties}
      >
        <div>{mac ? t("macLocation") : route.location.province}</div>
        <h1>{title}</h1>
        {!suspended && <p>{alias || (mac ? t("macEndpoints") : endpoints)}</p>}
          {!suspended && (
            <dl className={styles.stats}>
              {[
                [t("distance"), km(distanceKm)],
                [t("estimate"), days(daysMin, daysMax, locale)],
                [t("climb"), metres(totalAscentM)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value.split(" ")[0]} <small>{value.split(" ").slice(1).join(" ")}</small></dd>
                </div>
              ))}
            </dl>
          )}
      </section>
      <main className={styles.layout} data-suspended={!!suspended}>
        {!suspended && <div className={styles.left}>{wide && terrain}</div>}
        <div className={styles.right}>
          {!suspended && (
            <button id="edit-trip" className={styles.date} onClick={() => setModal("plan")}>
              <CalendarIcon className="size-5" />
              <strong>{dateRange}</strong>
              {(startISO || span > 0) && <b>{days(coveredDays, coveredDays, locale)}</b>}
              <span>{startISO ? t("edit") : t("judge")} <ChevronRightIcon className="size-4 rotate-90" /></span>
            </button>
          )}
          {!noticeOnly && riskSlot}
          {mac && <TrailNotice locale={locale} dated={!!startISO} />}
          {noticeOnly && riskSlot}
          <nav id="route-tabs" className={styles.tabs} aria-label={t("itinerary")}>
            {tabs.map((tab) => (
              <button key={tab} aria-pressed={tab === current} aria-controls={`panel-${tab}`} onClick={() => setPanel(tab)}>
                {t(tab)}
              </button>
            ))}
          </nav>
          {!suspended && <div id="panel-review" hidden={current !== "review"} className={styles.panel}>
            <TripReview key={query} route={route} title={title}
              peak={route.geometry.profileMaxAltM}
              open={tab => {
                setPanel(tab);
                document.getElementById("route-tabs")?.scrollIntoView();
              }} />
          </div>}
          {!suspended && <div id="panel-stages" hidden={current !== "stages"} className={styles.panel}>
            {mac ? <StageGuide active={activeDay} select={selectDay} locale={locale} span={span || (startISO ? coveredDays : 0)} onCheck={() => setModal("check")} /> : (
              <section
                id="sec-days"
                className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
              >
                <SectionHead
                  icon="route"
                  title={route.exampleItinerary ? t("exampleTitle") : t("daysTitle")}
                  meta={route.altitudeProfile.length && partialDays(route)
                    ? t("partialLabel")
                    : activeDay === null && dayRanges.length ? t("daysMeta") : undefined}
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
                  exampleItinerary={route.exampleItinerary}
                  routeMaxAlt={route.intensity.maxAltitudeM}
                  activeDay={activeDay}
                  onSelect={selectDay}
                  profile={profile}
                  dayRanges={dayRanges}
                />
              </section>
            )}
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
            <details className={styles.fold}>
              <summary>{t("more")}</summary>
              {kpiSlot}
            </details>
            <details className={styles.fold}>
              <summary>{t("seasonal")}</summary>
              <SeasonCard route={route} locale={locale} />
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
            </details>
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
            <PhotoStrip photos={route.photos} mobileCover={cover?.mobile} />
            {communitySlot}
          </div>}
          <div id="panel-policy" hidden={current !== "policy"} className={styles.panel}>
            {policySlot}
            {suspended && communitySlot}
          </div>
          {!suspended && <div id="panel-supply" hidden={current !== "supply"} className={styles.panel}>
            <Supply route={route} locale={locale} />
            <AccessCard route={route} locale={locale} />
          </div>}
          <div id="panel-sources" hidden={current !== "sources"} className={styles.panel}>
            <p>{t("verified", { date: route.provenance.lastVerifiedAt.replaceAll("-", ".") })}</p>
            {mac && <StageChecklist locale={locale} />}
            {photo && <button onClick={() => setModal("photos")}>{t(cover?.regional ? "regionCredit" : "photoCredit")} · {photo.author ?? photo.license}</button>}
            {sourcesSlot}
          </div>
          <SiteFooter variant="bar" />
        </div>
      </main>
      <div className={styles.dock}>
        {!suspended && <button className={styles.primary} onClick={() => setModal("terrain")}><MapIcon className="size-5" />{t("terrain")}</button>}
        <button onClick={() => setModal("actions")}><DownloadIcon className="size-4" />{t("actions")}</button>
      </div>

      <dialog className={styles.modal} ref={dialog} aria-labelledby="modal-title" onClose={() => setModal(null)}>
        <div className={styles.modalTitle}>
          <h2 id="modal-title">{modal && t(modal)}</h2>
          <button aria-label={t("close")} onClick={() => dialog.current?.close()}><CloseIcon className="size-5" /></button>
        </div>
        {modal === "terrain" && !wide && terrain}
        {modal === "check" && mac && <StageChecklist locale={locale} />}
        {modal === "photos" && photo && (
          <>
            <a href={photo.pageUrl} target="_blank" rel="noopener noreferrer">{t(cover?.regional ? "regionCredit" : "photoCredit")} · {photo.author ?? photo.title}</a>
            {" · "}{photo.licenseUrl ? <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">{photo.license}</a> : photo.license}
            {cover && <p>{photo.title} · {t("crop")}</p>}
            <PhotoStrip photos={route.photos} mobileCover={cover?.mobile} />
          </>
        )}
        {modal === "plan" && (
          <form className={styles.controls} method="get" action={href(`/route/${route.id}`)}>
            <label>{t("startDate")}<input type="date" name="start" required defaultValue={startISO ?? ""} /></label>
            <label>{t("duration")}<input type="number" min="1" max={MAX_TRIP_DAYS} name="span" required defaultValue={span || Math.min(coveredDays, MAX_TRIP_DAYS)} /></label>
            <button type="submit" className={styles.primary}>{t("judge")}</button>
            {startISO && <a href={href(`/route/${route.id}`)}>{t("clearStart")}</a>}
          </form>
        )}
        {modal === "actions" && (
          <div className={styles.controls}>
            {startISO && <b>{dateRange} · {days(coveredDays, coveredDays, locale)}</b>}
            {mac && <StageChecklist locale={locale} />}
            {allowGpx ? (
              <a className={styles.primary} href={`/api/routes/${route.id}/gpx${query}${query ? "&" : "?"}lang=${locale}`}><DownloadIcon className="size-4" />{t("exportGpx")}</a>
            ) : <p>{t(!startISO && !suspended && route.permit.status !== "forbidden" && needsGpxDates(route) ? "dateForGpx" : "noGpx")}</p>}
            <Link href={href(`/print/${route.id}${query}`)}><PrinterIcon className="size-4" />{t("printPdf")}</Link>
          </div>
        )}
      </dialog>
    </div>
  );
}
