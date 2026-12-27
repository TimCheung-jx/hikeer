import { mappedDays, partialDays } from "@/lib/daily";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Logo } from "@/components/Logo";
import { availabilityFor, daysNeededFor, verdictMeta } from "@/lib/availability";
import { getRouteById } from "@/lib/db";
import { altShort, days as fmtDays, km, metres, permitSummary, shortDate, UNKNOWN } from "@/lib/display";
import { localizeRoute } from "@/lib/localize";
import { pageLocale, pageMetadata } from "@/i18n/meta";
import { tripQuery, tripStart, tripSpan } from "@/lib/urls";
import { printPalette } from "@/lib/palette";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy, type Translator } from "@/i18n/copy";
import {
  guideLabel,
  permitStatusLabel,
  regionGroupLabel,
  trailTypeLabel,
  type Route,
} from "@/lib/schema";
import { buildMilestones, buildTrackProfile, pointAtKm, routeAxisKm } from "@/lib/trackmath";

/**
 * 打印 / 存为 PDF 版
 * ==================
 *
 * 用户要「离线 PDF 攻略」。做真正的 PDF 生成要引一个渲染器，
 * 而**浏览器自带的打印到 PDF** 质量更好、还不用装依赖 ——
 * 所以这一页不做 PDF，只做一版**专门为纸面排版优化的指南**，
 * 用户按 ⌘P 就是 PDF。
 *
 * 纸面排版的关键约束（和屏幕完全相反）：
 *   ① 地图不能依赖网络瓦片 —— 打印时瓦片常常加载不出来，
 *      所以这里画**矢量轨迹示意图**，不引 Leaflet
 *   ② 不能有交互控件 —— 勾选框、折叠、按钮全部换成静态文字
 *   ③ 一页放得下核心信息 —— 分区紧凑，去掉所有留白装饰
 *
 * ── 这张图的坐标系（v2.2，质检报告 §2.8 的闭环）──
 *
 * 以前把经纬度直接当平面坐标画，纬度方向被拉长 1/cos(lat) 倍：
 * 高纬度的长线会横向压扁、竖向拉长，与右边的剖面并排看像是在"竖直对照"，
 * 其实两套坐标系毫无关系。现在改成**等距圆柱投影**（经度乘 cos(路线中点纬度)），
 * 并按投影后的公里数等比缩放到 viewBox —— 图上 1 px 在任何方向都等于同样的地面距离，
 * 指北针与比例尺才说得通。剖面的 x 轴则与轨迹共用 `routeAxisKm` 那一根里程轴。
 *
 * 所有颜色走 `printPalette`（纸面专用那套灰阶 + 一枚蓝），不用屏幕令牌 ——
 * 屏幕的浅底、彩色语义背景印出来会糊成一片灰。
 */

export const dynamic = "force-dynamic";

/* ── 图形尺寸 ────────────────────────────────────────────────────
 * 1 个 SVG 单位 = 1px，尺寸写死而不是 100%：纸面上图不能随窗口宽度抖动，
 * 否则同一份攻略在不同机器上打印出来的比例尺长度都不一样。
 *
 * SVG 内的文字用 `fontSize` 属性而不是 8 档字号类（图形标注要跟图一起缩放，
 * 且 10 号字在 320px 宽的示意图上正好；换成 text-ann 会把地图标注挤满）。
 * 这属于《设计令牌迁移》允许的「SVG 轴线等特殊尺寸」例外。
 */
const MAP_W = 320;
const MAP_H = 220;
const MAP_PAD = 20;
const PROFILE_W = 340;
const PROFILE_H = 220;
const PLOT_LEFT = 10;
const PLOT_RIGHT = 330;
const PLOT_TOP = 28;
const PLOT_BOTTOM = 186;

/** 1 度纬度 ≈ 111.32 km。等距投影里 1 个图单位 = 1 度纬度（经度已乘 cos(lat0)） */
const KM_PER_DEG = 111.32;

/** 比例尺候选档（公里）：挑一个能放进图宽 24% 的最大档，别画成横穿整图的线 */
const SCALE_STEPS_KM = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];

/* 打印页文案。中文照抄原稿，英文按 docs/翻译规范；键集由 zh 推导，漏一个键编译报错。 */
const COPY = copy({
  zh: {
    exampleTitle: "参考行程",
    partialLabel: "（部分记录）",
    endpoint: "日终点",
    backToPage: "← 回到页面",
    printHint:
      "按 ⌘P / Ctrl+P 存为 PDF。这一页已按纸面排版：不含交互控件与在线地图；页码与生成日期写在打印页边距里，浏览器开启「页眉页脚」即可看到。",
    cappedPrint:
      "这里只核对了前 {covered} 天（按 {requested} 天行程），其余请分段判断。",
    plannedStart: "计划出发 {date}",
    verdictPrefix: "出发日判定：",
    verdictSpan: "{from} – {to} · 共 {n} 天",

    kpiDistance: "里程",
    kpiDays: "天数",
    kpiAscent: "累计爬升",
    kpiMaxAltitude: "最高海拔",

    trackTitle: "轨迹与地形",
    projectionNote:
      "轨迹为等距投影（按中点纬度 {lat}° 做 cos 校正，图上各方向同比例）",
    scaleNote: "，比例尺 {label}",
    axisNote: "；剖面与轨迹共用同一根 {km} km 里程轴",
    sentenceEnd: "。",
    mapAria: "等距投影轨迹图：含指北针、比例尺与起终点、营地标记",
    noTrack: "无轨迹数据",
    legendStart: "起点",
    legendEnd: "终点",
    legendCamp: "营地",
    legendSummit: "山顶",
    legendPass: "垭口",
    profileAria: "地形剖面：x 轴与轨迹共用 {km} km 里程轴",
    profileSchematic: "示意剖面 · DEM 采样",
    profileReal: "地形剖面",
    noProfileNoSamples: "无地形剖面（高程采样不足 4 点），只有点位与里程",
    noProfile: "无地形剖面",
    qualityOfficial: "轨迹来自官方开放地理数据。",
    qualityRelation: "轨迹为 OpenStreetMap 实测测绘路线。",
    qualityRouted: "轨迹为沿 OSM 已测绘山径求解的路径，实际走法可能不同。",
    qualityWaypoints: "轨迹为点位之间的直线连线，仅供定位参考，切勿据此导航。",
    demNote: "地形高程为 Copernicus DEM 采样",
    demSchematic: "；该剖面为示意，不代表实测地形峰值",
    demNone: "；高程采样不足，不绘制剖面",
    attribution: "（{a}）",

    dailyTitle: "逐日行程",
    thDay: "天",
    thDistance: "里程",
    thAscent: "爬升",
    thMaxAltToday: "当日最高",
    thCampAlt: "营地海拔",
    thCamp: "营地",
    dailyFootnote: "— 表示该字段未核实（不是 0，也不是「没有」）。",

    permitTitle: "准入与许可",
    statusUnverified: "状态未核实",
    accessStatusUnverified: "准入状态未核实",
    must: "必须",
    notMandatory: "非强制",
    free: "免费",
    fieldWhere: "地点",
    fieldCost: "费用",
    fieldLeadTime: "耗时",
    fieldMaterials: "材料",
    fieldLimit: "限制",
    fieldSep: "　",
    materialsSep: "、",
    permitHowFallback: "未核实。",

    gearTitle: "装备清单",

    safetyTitle: "下撤与通讯",
    rowEscape: "下撤路线",
    rowHospital: "医疗机构参考",
    rowSatellite: "卫星通讯",
    valueRecommended: "建议携带",
    valueNotRequired: "非必需",
    rowSignal: "手机信号",
    rowGuide: "向导",
    rowNearestCity: "最近城市",
    rowNearestAirport: "最近机场",
    safetyLabelSep: "：",
    escapeSep: "；",
    missingSafety:
      "{labels}：未核实 —— 是我们没找到可靠出处，不等于「没有风险」。",
    groundTransport: "地面交通：",
    lodging: "起终点附近可住（OSM 标注，无价格与评价）：",
    lodgingItem: "{at} {dist}km {name}（{kind}）",
    lodgingSep: "；",

    sourcesTitle: "来源（{n} 条 · 核实于 {date}）",
    footerGenerated: "hikeer · 生成 {date}",
    footerAsOf: "数据截至 {date}",
    footerPageNote: "打印时页码写在页边距：「第 X 页 / 共 N 页」",
    disclaimer1:
      "本页信息来自公开来源并逐条可回溯。标「未核实」的字段表示我们没能找到可靠出处，请勿理解为「没问题」。准入状态会变化，出发前请再查一次官方公告。",
    disclaimer2:
      "轨迹与点位 © OpenStreetMap contributors（ODbL），地形高程 © Open-Meteo / Copernicus DEM。",
    pageCounter: "第 {page} 页 / 共 {pages} 页",
  },
  en: {
    exampleTitle: "Sample itinerary",
    partialLabel: " (partial)",
    endpoint: "Day end",
    backToPage: "← Back to the route",
    printHint:
      "Press ⌘P / Ctrl+P to save as PDF. This page is laid out for paper: no interactive controls and no online map. Page numbers and the generation date live in the print margins — enable “Headers and footers” in the print dialog to see them.",
    cappedPrint:
      "Only the first {covered} days of a {requested}-day trip were checked; judge the rest in segments.",
    plannedStart: "Planned start {date}",
    verdictPrefix: "Verdict for your start date: ",
    verdictSpan: "{from} – {to} · {n} days",

    kpiDistance: "Distance",
    kpiDays: "Days",
    kpiAscent: "Total ascent",
    kpiMaxAltitude: "Max elevation",

    trackTitle: "Track and terrain",
    projectionNote:
      "The track uses an equidistant projection (cos correction at the mid latitude of {lat}°, equal scale in every direction)",
    scaleNote: ", scale bar {label}",
    axisNote: "; the profile shares the same {km} km distance axis with the track",
    sentenceEnd: ".",
    mapAria: "Equidistant track map with north arrow, scale bar, start/end and campsite markers",
    noTrack: "No track data",
    legendStart: "Start",
    legendEnd: "End",
    legendCamp: "Campsite",
    legendSummit: "Summit",
    legendPass: "Pass",
    profileAria: "Terrain profile: the x-axis shares the {km} km distance axis with the track",
    profileSchematic: "Schematic profile · DEM sample",
    profileReal: "Terrain profile",
    noProfileNoSamples: "No terrain profile (fewer than four elevation samples) — waypoints and distance only",
    noProfile: "No terrain profile",
    qualityOfficial: "The track comes from official open GIS data.",
    qualityRelation: "The track is a surveyed OpenStreetMap route.",
    qualityRouted: "The track is a path solved along surveyed OSM trails; the actual route may differ.",
    qualityWaypoints: "The track is straight lines between waypoints — for orientation only; never navigate by it.",
    demNote: "Terrain elevation is sampled from Copernicus DEM",
    demSchematic: "; this profile is schematic and does not represent surveyed terrain peaks",
    demNone: "; not enough elevation samples to draw a profile",
    attribution: " ({a})",

    dailyTitle: "Day-by-day itinerary",
    thDay: "Day",
    thDistance: "Distance",
    thAscent: "Ascent",
    thMaxAltToday: "Day's max",
    thCampAlt: "Camp elevation",
    thCamp: "Campsite",
    dailyFootnote: "— means this field is unverified (not zero, and not “none”).",

    permitTitle: "Permits and access",
    statusUnverified: "Status unverified",
    accessStatusUnverified: "Access status unverified",
    must: "Required",
    notMandatory: "Not mandatory",
    free: "Free",
    fieldWhere: "Where",
    fieldCost: "Cost",
    fieldLeadTime: "Lead time",
    fieldMaterials: "Materials",
    fieldLimit: "Restrictions",
    fieldSep: " · ",
    materialsSep: ", ",
    permitHowFallback: "Unverified.",

    gearTitle: "Gear list",

    safetyTitle: "Escape and communication",
    rowEscape: "Escape routes",
    rowHospital: "Medical facilities",
    rowSatellite: "Satellite communicator",
    valueRecommended: "Recommended",
    valueNotRequired: "Not required",
    rowSignal: "Mobile signal",
    rowGuide: "Guide",
    rowNearestCity: "Nearest city",
    rowNearestAirport: "Nearest airport",
    safetyLabelSep: ": ",
    escapeSep: "; ",
    missingSafety:
      "{labels}: unverified — we could not find a reliable source, which does not mean “no risk”.",
    groundTransport: "Ground transport: ",
    lodging: "Places to stay near the start/end (OSM, no prices or reviews): ",
    lodgingItem: "{at} {dist}km {name} ({kind})",
    lodgingSep: "; ",

    sourcesTitle: "Sources ({n} · verified {date})",
    footerGenerated: "hikeer · generated {date}",
    footerAsOf: "Data as of {date}",
    footerPageNote: "Page numbers are printed in the margin: “Page X of N”",
    disclaimer1:
      "Everything on this sheet comes from public sources, and every item can be traced back. A field marked “unverified” means we could not find a reliable source — do not read it as “no problem”. Access status changes; check the official notice again before you set out.",
    disclaimer2:
      "Track and waypoints © OpenStreetMap contributors (ODbL). Terrain elevation © Open-Meteo / Copernicus DEM.",
    pageCounter: "Page {page} of {pages}",
  },
});

/* 页面级 metadata 跟着路线走：标题里带路线名，英文页不出现中文。 */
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
  return pageMetadata({
    locale,
    path: `/print/${id}`,
    title: {
      zh: `${route.name} · 打印版`,
      en: `${route.name} · Print view`,
    },
    description: {
      zh: `${route.name} 的离线打印版：逐日行程、准入要求、下撤与通讯、来源与时效。`,
      en: `Printable offline sheet for ${route.name}: day-by-day itinerary, permits, escape routes and communications, sources and freshness.`,
    },
  });
}

/** 北京时间的 YYYY-MM-DD */
function generatedOn(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * 数据截至哪一天：取来源里最晚的 `fetchedAt`，退化到 `lastVerifiedAt`。
 * 都没有就写 UNKNOWN —— 不编一个"看起来新"的日期。
 */
function dataAsOf(route: Route): string {
  const stamps = route.provenance.sources.map((s) => s.fetchedAt).filter(Boolean).sort();
  const latest = stamps.length > 0 ? stamps[stamps.length - 1] : null;
  const iso = latest ?? route.provenance.lastVerifiedAt ?? null;
  return iso ? iso.slice(0, 10) : UNKNOWN;
}

/** 里程刻度：≥10km 不写小数，短线（几公里）保留一位 */
function kmTick(v: number): string {
  return v >= 10 ? v.toFixed(0) : v.toFixed(1);
}

/** 点位符号色：山顶用危险色、垭口用注意色、其余中性灰 */
function waypointColor(kind: string): string {
  if (kind === "summit") return printPalette.danger;
  if (kind === "pass") return printPalette.warn;
  return printPalette.inkFaint;
}

export default async function PrintPage({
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

  // 纸面也要出英文：名称、地区、许可说明、后勤与安全字段先过一遍译文 overlay。
  const route = localizeRoute(rawRoute, locale);

  const raw = Array.isArray(sp.start) ? sp.start[0] : sp.start;
  // 与列表/详情共用同一套严格校验：坏日期当作没填，而不是让计算抛 RangeError
  const startISO = tripStart(sp);

  const daysNeeded = tripSpan(sp, daysNeededFor(route));
  const availability = startISO
    ? availabilityFor(route, startISO, daysNeeded, locale)
    : null;
  const summary = permitSummary(route, locale);
  const g = route.geometry;

  /*
   * 轨迹与剖面共用同一根里程轴。
   * `routeAxisKm` 与 `buildTrackProfile` 内部是同一套优先级（官方里程 → 剖面轴 →
   * 逐日合计 → 轨迹弦长），所以剖面 x 轴终点、地图比例尺、KPI 里程能互相对上。
   */
  const mapDays = mappedDays(route);
  const profile = buildTrackProfile(g, mapDays, route.intensity.distanceKm);
  const axisRaw = routeAxisKm(g, mapDays, route.intensity.distanceKm);
  const axisKm = axisRaw > 0 ? axisRaw : (profile[profile.length - 1]?.dist ?? 0);

  /*
   * 剖面可信度：数据侧算好的 profileQuality 优先；老数据没这个字段时，
   * 有高程采样就只能算「示意剖面」（不能宣称这是实测地形峰值）。
   */
  const profileQuality = g.profileQuality ?? (g.elevation.length >= 4 ? "schematic" : "none");

  const generatedISO = generatedOn();
  const dataThrough = dataAsOf(route);

  /* ── 等距投影 ────────────────────────────────────────────────
   * x = lon · cos(lat0)，y = lat；在投影平面里取包围盒，等比缩放到 viewBox。
   * 因为两个方向共用同一个 scale，图上距离的比例 = 地面距离的比例，
   * 手指一量就能对着比例尺换算 —— 这是上一版（直接拿经纬度当 x/y）做不到的。
   */
  const projection = (() => {
    if (g.track.length < 2) return null;
    const lats = g.track.map(([la]) => la);
    const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
    const cosLat0 = Math.cos((lat0 * Math.PI) / 180);

    const flat = g.track.map(([la, lo]) => ({ x: lo * cosLat0, y: la }));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of flat) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const spanX = Math.max(maxX - minX, 1e-9);
    const spanY = Math.max(maxY - minY, 1e-9);

    const scale = Math.min((MAP_W - 2 * MAP_PAD) / spanX, (MAP_H - 2 * MAP_PAD) / spanY);
    const offX = (MAP_W - spanX * scale) / 2;
    const offY = (MAP_H - spanY * scale) / 2;

    // 北在上：y 轴翻转（纬度越大越靠上）
    const at = (lat: number, lon: number) => ({
      x: offX + (lon * cosLat0 - minX) * scale,
      y: MAP_H - (offY + (lat - minY) * scale),
    });

    // 比例尺：pxPerKm 由投影尺度反推，和图上量出来的距离同源
    const pxPerKm = scale / KM_PER_DEG;
    const maxBarPx = MAP_W * 0.24;
    let scaleKm = SCALE_STEPS_KM[0];
    for (const step of SCALE_STEPS_KM) if (step * pxPerKm <= maxBarPx) scaleKm = step;
    const scalePx = Math.min(scaleKm * pxPerKm, MAP_W * 0.5);
    const scaleLabel = scaleKm >= 1 ? `${scaleKm} km` : `${Math.round(scaleKm * 1000)} m`;

    return {
      lat0,
      cosLat0,
      points: flat.map((p) => at(p.y, p.x / cosLat0)),
      at,
      scalePx,
      scaleLabel,
    };
  })();

  /*
   * 轨迹要**分段**画：`geometry.breaks` 标的是 OSM 分片错乱造成的断点，
   * 断点两边不是连着走的两步，而是一段缺失的路。连成一条实线，
   * 等于在纸面上替数据编了一条不存在的路（质检报告 §1.2 的同源问题）。
   */
  const breakSet = new Set(g.breaks ?? []);
  const trackSegments: string[] = [];
  if (projection) {
    let cur: string[] = [];
    projection.points.forEach((p, i) => {
      if (breakSet.has(i) && cur.length > 0) {
        trackSegments.push(cur.join(" "));
        cur = [];
      }
      cur.push(`${cur.length === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    });
    if (cur.length > 0) trackSegments.push(cur.join(" "));
  }

  /*
   * 营地标记：营地本身没有经纬度，只能由「逐日里程」定位到轨迹上
   * （buildMilestones 用 profile 取当日累计里程处的点，再 pointAtKm 插值回经纬度）。
   */
  const campMarks = projection
    ? buildMilestones(g.waypoints, profile, mapDays)
        .filter((m) => m.source === "camp")
        .flatMap((m) => {
          const p = pointAtKm(profile, m.dist);
          return p ? [{ key: `camp-${m.dayId ?? m.dist}`, ...projection.at(p.lat, p.lon) }] : [];
        })
    : [];

  const startMark = projection && g.track.length > 0 ? projection.at(g.track[0][0], g.track[0][1]) : null;
  const endMark =
    projection && g.track.length > 0
      ? projection.at(g.track[g.track.length - 1][0], g.track[g.track.length - 1][1])
      : null;

  /**
   * 与起点/终点重合的具名点（轨迹端点本身就是 OSM 点位）。
   * 它的名字不单独画标签，否则会和「起点 / 终点」两个标签叠在一起糊成一团
   * （实测 Abel Tasman：终点标签正好压住 Whariwharangi Bay Hut），
   * 改挂到端点标签的第二行。
   */
  const pinPlace = (mark: { x: number; y: number } | null): string | null => {
    if (!projection || !mark) return null;
    const hit = g.waypoints.find((w) => {
      const q = projection.at(w.lat, w.lon);
      return Math.hypot(q.x - mark.x, q.y - mark.y) < 12;
    });
    return hit ? hit.name : null;
  };
  const startPlace = pinPlace(startMark);
  const endPlace = pinPlace(endMark);

  /*
   * 端点标签默认挂在标记右侧；端点贴近右边缘时右侧没位置（GR11 的终点在 300/320），
   * 文字会被裁掉 —— 这时改挂左侧并右对齐。留下的宽度按「终点」+ 最多 18 字地名估。
   */
  const labelRoom = (mark: { x: number; y: number } | null): boolean =>
    !mark || mark.x + 7 + 100 <= MAP_W;
  const startLabelOnRight = labelRoom(startMark);
  const endLabelOnRight = labelRoom(endMark);

  /**
   * 第二行的地名按可用宽度截断。
   *
   * SVG 不会自动换行，18 个拉丁字母（≈99px）在 320 宽的图上就可能越界被裁掉；
   * 这里按 11px 字号粗估字宽（中日韩 11px/字，其余 6px/字）截到放得下为止。
   * 粗估而不是测量：服务端渲染时拿不到 getBBox，估宽只会让截断更保守一点。
   */
  const fitPlace = (name: string | null, availPx: number): string | null => {
    if (!name) return null;
    const width = (s: string): number =>
      Array.from(s).reduce((n, ch) => n + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 11 : 6), 0);
    if (width(name) <= availPx) return name;
    let out = "";
    for (const ch of name) {
      if (width(out + ch + "…") > availPx) break;
      out += ch;
    }
    return `${out}…`;
  };
  const placeAvail = (mark: { x: number; y: number } | null, onRight: boolean): number => {
    if (!mark) return 0;
    return onRight ? MAP_W - (mark.x + 7) - 2 : mark.x - 7 - 2;
  };
  const startPlaceLabel = fitPlace(startPlace, placeAvail(startMark, startLabelOnRight));
  const endPlaceLabel = fitPlace(endPlace, placeAvail(endMark, endLabelOnRight));

  /* ── 地形剖面 ─────────────────────────────────────────────────
   * x 轴就是 axisKm（与地图同一根里程轴），不是 elevation[].km 的末端 ——
   * 老版本拿采样末点当轴长，于是剖面比地图早结束一截，两栏对不齐。
   */
  const chart = (() => {
    if (profileQuality === "none" || axisKm <= 0) return null;
    const pts: { dist: number; ele: number }[] = [];
    for (const p of profile) if (p.ele !== null) pts.push({ dist: p.dist, ele: p.ele });
    if (pts.length < 4) return null;

    const lo = Math.min(...pts.map((p) => p.ele));
    const hi = Math.max(...pts.map((p) => p.ele));
    const span = Math.max(hi - lo, 1);
    const sx = (dist: number) => PLOT_LEFT + (dist / axisKm) * (PLOT_RIGHT - PLOT_LEFT);
    const sy = (ele: number) => PLOT_BOTTOM - ((ele - lo) / span) * (PLOT_BOTTOM - PLOT_TOP);

    const line = pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.dist).toFixed(1)},${sy(p.ele).toFixed(1)}`)
      .join(" ");

    const ticks = [
      { t: 0, anchor: "start" as const, label: "0" },
      { t: 0.5, anchor: "middle" as const, label: kmTick(axisKm / 2) },
      { t: 1, anchor: "end" as const, label: `${kmTick(axisKm)} km` },
    ].map(({ t: pos, anchor, label }) => ({ x: PLOT_LEFT + pos * (PLOT_RIGHT - PLOT_LEFT), anchor, label }));

    return { lo, hi, line, ticks, midY: sy((lo + hi) / 2) };
  })();

  /* ── 准入状态去重 ─────────────────────────────────────────────
   * 旧版标题行写一次「正常开放」，下面 summary.text 又写一次。
   * 摘要只有在补充了「封山窗口 / 需手续具体是什么」时才单独占一行。
   */
  const permitStatusLabelText = route.permit.status
    ? permitStatusLabel(route.permit.status, locale)
    : null;
  const permitStatusText = permitStatusLabelText ?? t("statusUnverified");
  const summaryText =
    summary.text === permitStatusText || summary.text === t("accessStatusUnverified")
      ? null
      : summary.text;

  /* ── 下撤与通讯：已知值进网格，缺失的合并成一句 ───────────────
   * 旧版七个键各写一遍「未核实」，纸面上像一排红叉。现在缺几项只说一次。
   */
  const safetyRows: { label: string; value: string | null }[] = [
    {
      label: t("rowEscape"),
      value: route.safety.escapeRoutes.length > 0 ? route.safety.escapeRoutes.join(t("escapeSep")) : null,
    },
    { label: t("rowHospital"), value: route.safety.nearestHospital },
    {
      label: t("rowSatellite"),
      value:
        route.safety.satelliteRequired === null
          ? null
          : route.safety.satelliteRequired
            ? t("valueRecommended")
            : t("valueNotRequired"),
    },
    { label: t("rowSignal"), value: route.safety.signalCoverage },
    {
      label: t("rowGuide"),
      value: route.permit.guideRequired ? guideLabel(route.permit.guideRequired, locale) : null,
    },
    { label: t("rowNearestCity"), value: route.access.nearestCity },
    { label: t("rowNearestAirport"), value: route.access.nearestAirport },
  ];
  const knownSafety = safetyRows.filter((r): r is { label: string; value: string } => r.value !== null);
  const missingSafety = safetyRows.filter((r) => r.value === null).map((r) => r.label);

  const verdict = availability ? verdictMeta(availability.verdict, locale) : null;

  return (
    <div className="mx-auto max-w-[820px] bg-card px-8 py-8 print:max-w-none print:px-0 print:py-0">
      {/*
        页码 / 生成日期 / 数据截至走**分页页边距**（@page margin box）。
        静态 HTML 不可能知道「这是第几页」，`counter(page)` 只在页边距盒里有效。
        Chrome 131+ 与 Firefox 支持；不支持的浏览器只是少一行页脚，正文不受影响。
        所以页面里的可见页脚只写日期，不写死一个假页码。

        页边距文字用 10px 是刻意的：它和浏览器自带页眉页脚同一量级，
        比正文（≥11px）小一号才不会抢版面；这也不是正文，不套 8 档字号类。
      */}
      <style>{`
@media print {
  @page {
    @bottom-left {
      content: "${t("footerGenerated", { date: generatedISO })}";
      font-size: 11px;
      color: ${printPalette.inkFaint};
    }
    @bottom-center {
      content: "${t("pageCounter", { page: "counter(page)", pages: "counter(pages)" })}";
      font-size: 11px;
      color: ${printPalette.inkFaint};
    }
    @bottom-right {
      content: "${t("footerAsOf", { date: dataThrough })}";
      font-size: 11px;
      color: ${printPalette.inkFaint};
    }
  }
}
      `}</style>

      {/* 屏幕上的操作条，打印时消失 */}
      <div className="mb-6 flex flex-wrap items-center gap-3 print:hidden">
        <Link
          href={withLocale(locale, `/route/${route.id}${tripQuery(startISO, tripSpan(sp, 0))}`)}
          className="text-aux text-brand hover:underline"
        >
          {t("backToPage")}
        </Link>
        <span className="text-aux text-ink-faint">{t("printHint")}</span>
      </div>

      {/* ── 页眉 ── */}
      {/* 2px 粗线**只**用于页眉：它是这一页唯一的分隔强调，其他分区一律 1px */}
      <header className="border-b-2 pb-3" style={{ borderBottomColor: printPalette.ink }}>
        {/*
          纸面上也要有产品标识。LOGO 是黑白的，打印出来正好。
          这里**不**放"生成于今天"—— 那会在渲染路径里引入 new Date()，
          而页脚已经有「核实于」的日期，对读者更有意义：它说的是这份情报多新，
          不是这张纸什么时候打出来的。（页边距里的生成日期是另一回事：它标的是这份 PDF 的时点）
        */}
        <div className="mb-2">
          <Logo size="xs" href={null} />
        </div>
        <h1 className="text-title font-semibold tracking-tight text-ink">{route.name}</h1>
        <p className="mt-1 text-aux text-ink-soft">{route.trail.summary}</p>
        <p className="mt-1 text-aux text-ink-faint">
          {regionGroupLabel(route.location.regionGroup, locale)} · {route.location.area} ·{" "}
          {trailTypeLabel(route.trail.type, locale)}
          {startISO && ` · ${t("plannedStart", { date: startISO })}`}
        </p>
      </header>

      {/* ── 出发日判定 ── */}
      {availability && verdict && (
        <div
          className={`mt-4 break-inside-avoid rounded-lg border px-3 py-2 ${
            availability.verdict === "blocked"
              ? "border-danger/40 bg-danger-soft/50"
              : "border-line bg-paper"
          }`}
        >
          <div className="text-body font-semibold text-ink">
            {verdict.icon} {t("verdictPrefix")}
            {availability.headline}
            <span className="ml-2 font-normal text-ink-faint">
              {t("verdictSpan", {
                from: shortDate(availability.from),
                to: shortDate(availability.to),
                n: availability.days,
              })}
            </span>
          </div>
          <p className="mt-1 text-aux leading-relaxed text-ink-soft">
            {availability.reasons.join(t("escapeSep"))}
          </p>
          {daysNeeded > availability.days && (
            <p className="mt-1 text-ann leading-relaxed text-ink-faint">
              {t("cappedPrint", { covered: availability.days, requested: daysNeeded })}
            </p>
          )}
        </div>
      )}

      {!route.permit.itinerarySuspended && (
      <>
      {/* ── 关键数字 ── */}
      <div className="mt-4 grid grid-cols-4 gap-3 break-inside-avoid border-y border-line py-3">
        {[
          {
            label: t("kpiDistance"),
            value: route.intensity.distanceKm !== null ? km(route.intensity.distanceKm) : UNKNOWN,
          },
          {
            label: t("kpiDays"),
            value: fmtDays(route.intensity.daysMin, route.intensity.daysMax, locale),
          },
          { label: t("kpiAscent"), value: metres(route.intensity.totalAscentM) },
          { label: t("kpiMaxAltitude"), value: altShort(route.intensity.maxAltitudeM) },
        ].map((s) => (
          <div key={s.label}>
            <div className="text-ann text-ink-faint">{s.label}</div>
            <div className="font-mono text-sub font-semibold tabular-nums text-ink">{s.value}</div>
          </div>
        ))}
      </div>

      {/* ── 轨迹 + 剖面 ── */}
      <section className="mt-4 break-inside-avoid">
        <h2 className="text-sub font-semibold text-ink">{t("trackTitle")}</h2>
        <p className="mb-2 mt-0.5 text-ann text-ink-faint">
          {t("projectionNote", { lat: projection ? projection.lat0.toFixed(2) : "—" })}
          {projection && t("scaleNote", { label: projection.scaleLabel })}
          {axisKm > 0 && t("axisNote", { km: kmTick(axisKm) })}
          {t("sentenceEnd")}
        </p>
        <div className="print-route-figures flex gap-4">
          <figure className="shrink-0">
            {projection && trackSegments.length > 0 ? (
              <svg
                viewBox={`0 0 ${MAP_W} ${MAP_H}`}
                width={MAP_W}
                height={MAP_H}
                preserveAspectRatio="xMidYMid meet"
                className="block rounded-[2px] border border-line"
                role="img"
                aria-label={t("mapAria")}
              >
                <rect width={MAP_W} height={MAP_H} fill={printPalette.paper} />

                {/* 轨迹线。osm_waypoints 是「点位之间的直线连线」，用虚线提醒它不是实测山径 */}
                {trackSegments.map((d, i) => (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    stroke={printPalette.brand}
                    strokeWidth={1.6}
                    strokeDasharray={g.quality === "osm_waypoints" ? "6 5" : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}

                {/* 营地：白底菱形，压在轨迹上也不糊线 */}
                {campMarks.map((c) => (
                  <path
                    key={c.key}
                    d={`M${c.x.toFixed(1)},${(c.y - 3.5).toFixed(1)} L${(c.x + 3.5).toFixed(1)},${c.y.toFixed(1)} L${c.x.toFixed(1)},${(c.y + 3.5).toFixed(1)} L${(c.x - 3.5).toFixed(1)},${c.y.toFixed(1)} Z`}
                    fill={printPalette.paper}
                    stroke={printPalette.inkSoft}
                    strokeWidth={1}
                  />
                ))}

                {/* OSM 具名点：山顶三角、垭口菱形、其他圆点 */}
                {g.waypoints.map((w) => {
                  const p = projection.at(w.lat, w.lon);
                  const color = waypointColor(w.kind);
                  // 右侧留不够 12 字标签（≈78px）时改画在左边，避免右边缘被裁
                  const labelRight = p.x > MAP_W - 80;
                  // 12 字是视觉上限，再按实际可用宽度截断（中日韩字比拉丁字母宽一倍）
                  const wpName = w.name.length > 12 ? `${w.name.slice(0, 12)}…` : w.name;
                  const wpLabel =
                    fitPlace(wpName, labelRight ? p.x - 6 - 2 : MAP_W - (p.x + 6) - 2) ?? wpName;
                  // 与端点重合的点不重复画名字（见上方 pinPlace 注释）
                  const atPin =
                    (startMark !== null && Math.hypot(p.x - startMark.x, p.y - startMark.y) < 12) ||
                    (endMark !== null && Math.hypot(p.x - endMark.x, p.y - endMark.y) < 12);
                  return (
                    <g key={`${w.name}-${w.lat}-${w.lon}`}>
                      {w.kind === "summit" ? (
                        <path
                          d={`M${p.x.toFixed(1)},${(p.y - 4).toFixed(1)} L${(p.x + 3.4).toFixed(1)},${(p.y + 2.6).toFixed(1)} L${(p.x - 3.4).toFixed(1)},${(p.y + 2.6).toFixed(1)} Z`}
                          fill={color}
                          stroke={printPalette.paper}
                          strokeWidth={0.8}
                        />
                      ) : w.kind === "pass" ? (
                        <path
                          d={`M${p.x.toFixed(1)},${(p.y - 3.6).toFixed(1)} L${(p.x + 3.2).toFixed(1)},${p.y.toFixed(1)} L${p.x.toFixed(1)},${(p.y + 3.6).toFixed(1)} L${(p.x - 3.2).toFixed(1)},${p.y.toFixed(1)} Z`}
                          fill={color}
                          stroke={printPalette.paper}
                          strokeWidth={0.8}
                        />
                      ) : (
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={2.6}
                          fill={color}
                          stroke={printPalette.paper}
                          strokeWidth={0.8}
                        />
                      )}
                      {!atPin && (
                        /* 白描边做光晕：标签压在虚线轨迹上仍然读得清 */
                        <text
                          x={labelRight ? p.x - 6 : p.x + 6}
                          y={p.y + 3.2}
                          textAnchor={labelRight ? "end" : "start"}
                          fontSize={11}
                          fill={printPalette.inkSoft}
                          stroke={printPalette.paper}
                          strokeWidth={3}
                          paintOrder="stroke"
                        >
                          {wpLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* 起点 / 终点：符号不同（圆 vs 方），名字放在第二行 */}
                {startMark && (
                  <g>
                    <circle
                      cx={startMark.x}
                      cy={startMark.y}
                      r={4.2}
                      fill={printPalette.brand}
                      stroke={printPalette.paper}
                      strokeWidth={1.5}
                    />
                    <text
                      x={startMark.x + (startLabelOnRight ? 7 : -7)}
                      y={startMark.y + 3.5}
                      textAnchor={startLabelOnRight ? "start" : "end"}
                      fontSize={11}
                      fill={printPalette.ink}
                      stroke={printPalette.paper}
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {t("legendStart")}
                    </text>
                    {startPlaceLabel && (
                      <text
                        x={startMark.x + (startLabelOnRight ? 7 : -7)}
                        y={startMark.y + 15}
                        textAnchor={startLabelOnRight ? "start" : "end"}
                        fontSize={11}
                        fill={printPalette.inkSoft}
                        stroke={printPalette.paper}
                        strokeWidth={3}
                        paintOrder="stroke"
                      >
                        {startPlaceLabel}
                      </text>
                    )}
                  </g>
                )}
                {endMark && (
                  <g>
                    <rect
                      x={endMark.x - 3.5}
                      y={endMark.y - 3.5}
                      width={7}
                      height={7}
                      fill={printPalette.ink}
                      stroke={printPalette.paper}
                      strokeWidth={1.5}
                    />
                    <text
                      x={endMark.x + (endLabelOnRight ? 7 : -7)}
                      y={endMark.y + 3.5}
                      textAnchor={endLabelOnRight ? "start" : "end"}
                      fontSize={11}
                      fill={printPalette.ink}
                      stroke={printPalette.paper}
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {t("legendEnd")}
                    </text>
                    {endPlaceLabel && (
                      <text
                        x={endMark.x + (endLabelOnRight ? 7 : -7)}
                        y={endMark.y + 15}
                        textAnchor={endLabelOnRight ? "start" : "end"}
                        fontSize={11}
                        fill={printPalette.inkSoft}
                        stroke={printPalette.paper}
                        strokeWidth={3}
                        paintOrder="stroke"
                      >
                        {endPlaceLabel}
                      </text>
                    )}
                  </g>
                )}

                {/* 指北针：北在上，箭头 + N */}
                <g transform={`translate(${MAP_W - 28}, 32)`} aria-hidden="true">
                  <circle r={13} fill={printPalette.paper} stroke={printPalette.line} strokeWidth={1} />
                  <path
                    d="M0,-7.5 L3.4,3.4 L0,1 L-3.4,3.4 Z"
                    fill={printPalette.ink}
                    stroke={printPalette.ink}
                    strokeWidth={0.6}
                    strokeLinejoin="round"
                  />
                  <text x={0} y={-18} textAnchor="middle" fontSize={11} fill={printPalette.inkFaint}>
                    N
                  </text>
                </g>

                {/* 比例尺：长度由投影尺度换算，读法与图上量距同源 */}
                <g>
                  <rect
                    x={8}
                    y={MAP_H - 36}
                    width={projection.scalePx + 76}
                    height={26}
                    rx={2}
                    fill={printPalette.paper}
                    stroke={printPalette.lineSoft}
                  />
                  <path
                    d={`M14 ${MAP_H - 22} h${projection.scalePx}`}
                    stroke={printPalette.ink}
                    strokeWidth={1}
                  />
                  <path
                    d={`M14 ${MAP_H - 26} v8 M${14 + projection.scalePx} ${MAP_H - 26} v8`}
                    stroke={printPalette.ink}
                    strokeWidth={1}
                  />
                  <text
                    x={14 + projection.scalePx + 6}
                    y={MAP_H - 18}
                    fontSize={11}
                    fill={printPalette.inkSoft}
                  >
                    {projection.scaleLabel}
                  </text>
                </g>
              </svg>
            ) : (
              <div className="flex items-center justify-center rounded-[2px] border border-dashed border-line text-ann text-ink-faint" style={{ width: MAP_W, height: MAP_H }}>
                {t("noTrack")}
              </div>
            )}
            <figcaption className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ann text-ink-faint">
              <span>
                <span aria-hidden style={{ color: printPalette.brand }}>
                  ●
                </span>{" "}
                {t("legendStart")}
              </span>
              <span>
                <span aria-hidden style={{ color: printPalette.ink }}>
                  ■
                </span>{" "}
                {t("legendEnd")}
              </span>
              <span>
                <span aria-hidden style={{ color: printPalette.inkSoft }}>
                  ◇
                </span>{" "}
                {t("legendCamp")}
              </span>
              <span>
                <span aria-hidden style={{ color: printPalette.danger }}>
                  ▲
                </span>{" "}
                {t("legendSummit")}
              </span>
              <span>
                <span aria-hidden style={{ color: printPalette.warn }}>
                  ◆
                </span>{" "}
                {t("legendPass")}
              </span>
            </figcaption>
          </figure>

          <figure className="min-w-0 flex-1">
            {chart ? (
              <svg
                viewBox={`0 0 ${PROFILE_W} ${PROFILE_H}`}
                className="block h-[220px] w-full"
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={t("profileAria", { km: kmTick(axisKm) })}
              >
                <rect width={PROFILE_W} height={PROFILE_H} fill={printPalette.paper} />
                {/*
                  schematic 时只说「采样范围」，不说「最高/最低」——
                  采样不足的剖面画出来的峰值是插值/抽稀的产物，不是地形事实。
                */}
                <text x={PLOT_LEFT} y={14} fontSize={11} fill={printPalette.inkFaint}>
                  {profileQuality === "schematic" ? t("profileSchematic") : t("profileReal")}{" "}
                  {altShort(chart.lo)}–{altShort(chart.hi)}
                </text>

                {/* 横向参考线：采样下界 / 中点 / 上界 */}
                <path
                  d={`M${PLOT_LEFT} ${PLOT_BOTTOM} H${PLOT_RIGHT} M${PLOT_LEFT} ${chart.midY} H${PLOT_RIGHT} M${PLOT_LEFT} ${PLOT_TOP} H${PLOT_RIGHT}`}
                  stroke={printPalette.lineSoft}
                  strokeWidth={0.8}
                  strokeDasharray="2 3"
                />

                <path
                  d={`${chart.line} L${PLOT_RIGHT},${PLOT_BOTTOM} L${PLOT_LEFT},${PLOT_BOTTOM} Z`}
                  fill={printPalette.brandSoft}
                />
                <path d={chart.line} fill="none" stroke={printPalette.inkSoft} strokeWidth={1.2} />

                {/* x 轴：与地图同一根里程轴，所以两栏真的可以竖直对照 */}
                <line
                  x1={PLOT_LEFT}
                  y1={PLOT_BOTTOM}
                  x2={PLOT_RIGHT}
                  y2={PLOT_BOTTOM}
                  stroke={printPalette.line}
                  strokeWidth={1}
                />
                {chart.ticks.map((tick) => (
                  <g key={tick.label}>
                    <line
                      x1={tick.x}
                      y1={PLOT_BOTTOM}
                      x2={tick.x}
                      y2={PLOT_BOTTOM + 3}
                      stroke={printPalette.line}
                      strokeWidth={1}
                    />
                    <text
                      x={tick.x}
                      y={PLOT_BOTTOM + 14}
                      textAnchor={tick.anchor}
                      fontSize={11}
                      fill={printPalette.inkFaint}
                    >
                      {tick.label}
                    </text>
                  </g>
                ))}
              </svg>
            ) : (
              <div className="flex h-[220px] items-center justify-center rounded-[2px] border border-dashed border-line px-2 text-center text-ann text-ink-faint">
                {profileQuality === "none" ? t("noProfileNoSamples") : t("noProfile")}
              </div>
            )}
          </figure>
        </div>
        <p className="mt-1.5 text-ann leading-relaxed text-ink-faint">
          {g.quality === "official_gis" ? t("qualityOfficial") : g.quality === "osm_relation"
            ? t("qualityRelation")
            : g.quality === "osm_routed"
              ? t("qualityRouted")
              : t("qualityWaypoints")}{" "}
          {t("demNote")}
          {profileQuality === "schematic" && t("demSchematic")}
          {profileQuality === "none" && t("demNone")}
          {g.attribution && t("attribution", { a: g.attribution })}
          {t("sentenceEnd")}
        </p>
      </section>
      </>
      )}

      {/* ── 逐日行程 ── */}
      {route.altitudeProfile.length > 0 && (
        <section className="mt-4 break-inside-avoid">
          <h2 className="mb-2 text-sub font-semibold text-ink">{route.exampleItinerary ? t("exampleTitle") : t("dailyTitle")}{partialDays(route) && t("partialLabel")}</h2>
          <table className="w-full border-collapse text-body">
            <thead>
              <tr className="border-b border-line text-left text-ann text-ink-faint">
                <th className="py-1 pr-2 font-normal">{t("thDay")}</th>
                <th className="py-1 pr-2 text-right font-normal">{t("thDistance")}</th>
                <th className="py-1 pr-2 text-right font-normal">{t("thAscent")}</th>
                <th className="py-1 pr-2 text-right font-normal">{t("thMaxAltToday")}</th>
                <th className="py-1 pr-2 text-right font-normal">{t("thCampAlt")}</th>
                <th className="py-1 font-normal">{route.exampleItinerary ? t("endpoint") : t("thCamp")}</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {route.altitudeProfile.map((d) => (
                <tr key={d.day} className="border-b border-line-soft">
                  <td className="py-1 pr-2 text-ink-faint">D{d.day}</td>
                  <td className="py-1 pr-2 text-right">{d.distanceKm ?? UNKNOWN}</td>
                  <td className="py-1 pr-2 text-right">{d.ascentM !== null ? `${d.ascentM}m` : UNKNOWN}</td>
                  <td className="py-1 pr-2 text-right">{altShort(d.maxAltM)}</td>
                  <td className="py-1 pr-2 text-right font-semibold">{altShort(d.campAltM)}</td>
                  <td className="py-1 font-sans">{d.campName ?? UNKNOWN}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-ann text-ink-faint">{t("dailyFootnote")}</p>
        </section>
      )}

      {/* ── 准入 ── */}
      <section className="mt-4 break-inside-avoid">
        <h2 className="mb-2 text-sub font-semibold text-ink">
          {t("permitTitle")}
          <span className="ml-2 text-aux font-normal text-ink-faint">{permitStatusText}</span>
        </h2>

        {route.permit.requirements.length > 0 ? (
          <table className="w-full border-collapse text-body">
            <tbody>
              {route.permit.requirements.map((r, i) => (
                <tr key={`${r.name}-${i}`} className="border-b border-line-soft align-top">
                  <td className="w-[130px] py-1.5 pr-3 font-medium text-ink">
                    {r.name}
                    {r.mandatory === true && <span className="ml-1 text-danger-ink">{t("must")}</span>}
                    {r.mandatory === false && (
                      <span className="ml-1 font-normal text-ink-faint">{t("notMandatory")}</span>
                    )}
                    {r.free === true && <span className="ml-1 text-ok-ink">{t("free")}</span>}
                  </td>
                  <td className="py-1.5 text-ink-soft">
                    {[
                      r.where && `${t("fieldWhere")}${t("safetyLabelSep")}${r.where}`,
                      r.cost && `${t("fieldCost")}${t("safetyLabelSep")}${r.cost}`,
                      r.leadTime && `${t("fieldLeadTime")}${t("safetyLabelSep")}${r.leadTime}`,
                      r.materials.length > 0 &&
                        `${t("fieldMaterials")}${t("safetyLabelSep")}${r.materials.join(t("materialsSep"))}`,
                      r.ageLimit && `${t("fieldLimit")}${t("safetyLabelSep")}${r.ageLimit}`,
                    ]
                      .filter(Boolean)
                      .join(t("fieldSep")) || UNKNOWN}
                    {r.note && <div className="mt-0.5 text-aux text-ink-faint">{r.note}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-body leading-relaxed text-ink-soft">
            {route.permit.how ?? t("permitHowFallback")}
          </p>
        )}

        {/* 摘要只在补充了新信息时出现（标题行已经写过状态，不重复第二遍） */}
        {summaryText && <p className="mt-1.5 text-aux font-medium text-ink">{summaryText}</p>}
      </section>

      {/* ── 装备 ── */}
      <section className="mt-4 break-inside-avoid">
        <h2 className="mb-2 text-sub font-semibold text-ink">{t("gearTitle")}</h2>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5">
          {route.experience.gearEssential.map((item) => (
            <li key={item} className="flex gap-1.5 text-body text-ink-soft">
              <span aria-hidden>☐</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── 下撤与通讯 ── */}
      <section className="mt-4 break-inside-avoid">
        <h2 className="mb-2 text-sub font-semibold text-ink">{t("safetyTitle")}</h2>
        {knownSafety.length > 0 && (
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-body">
            {knownSafety.map((r) => (
              <div key={r.label}>
                <span className="text-ink-faint">
                  {r.label}
                  {t("safetyLabelSep")}
                </span>
                <span className="text-ink-soft">{r.value}</span>
              </div>
            ))}
          </div>
        )}
        {/* 缺失字段合并成一次说明：纸面上七个「未核实」读起来像七份危险，其实是一句「我们没查到」 */}
        {missingSafety.length > 0 && (
          <p className="text-body text-ink-faint">
            {t("missingSafety", { labels: missingSafety.join(t("materialsSep")) })}
          </p>
        )}

        {/*
          纸面上最该保留的两块：怎么到登山口、前一晚能住哪。
          山里没信号，手机上的页面打不开，这两行是这份纸真正被用上的地方。
        */}
        {route.access.note && (
          <p className="mt-1.5 text-aux leading-snug text-ink-soft">
            <span className="text-ink-faint">{t("groundTransport")}</span>
            {route.access.note}
          </p>
        )}
        {route.access.lodging.length > 0 && (
          <p className="mt-1 text-aux leading-snug text-ink-soft">
            <span className="text-ink-faint">{t("lodging")}</span>
            {route.access.lodging
              .slice(0, 4)
              .map((l) =>
                t("lodgingItem", {
                  at: l.at,
                  dist: l.distanceKm.toFixed(1),
                  name: l.name,
                  kind: l.kind,
                }),
              )
              .join(t("lodgingSep"))}
          </p>
        )}
      </section>

      {/* ── 来源 ── */}
      <section className="mt-4 border-t border-line pt-2">
        <h2 className="mb-1.5 text-body font-semibold text-ink">
          {t("sourcesTitle", {
            n: route.provenance.sources.length,
            date: shortDate(route.provenance.lastVerifiedAt),
          })}
        </h2>
        <ol className="space-y-0.5 text-ann text-ink-faint">
          {route.provenance.sources.map((s, i) => (
            <li key={i} className="leading-snug break-words">
              [{i + 1}] {s.site} · {s.title} · {s.url}
            </li>
          ))}
        </ol>
      </section>

      {/* ── 页脚 ── */}
      <footer className="mt-4 break-inside-avoid border-t border-line pt-2 text-ann leading-relaxed text-ink-faint">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6">
          <span>{t("footerGenerated", { date: generatedISO })}</span>
          <span>{t("footerAsOf", { date: dataThrough })}</span>
          <span className="print:hidden">{t("footerPageNote")}</span>
        </div>
        <p className="mt-1">{t("disclaimer1")}</p>
        <p className="mt-0.5">{t("disclaimer2")}</p>
      </footer>
    </div>
  );
}
