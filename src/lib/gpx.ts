/**
 * GPX 组装（纯函数）
 * ==================
 *
 * 从 `route.ts` 里抽出来，只做一件事：把一条**已本地化**的路线文档拼成 GPX。
 * 抽出来的原因是这里有三条容易悄悄错、又必须能断言的规则：
 *
 * 1. **按 `geometry.breaks` 分段**。那些断点之间不是路，而是 OSM 分片
 *    拼接时的跳跃（GR11 有一处一步 432km 跳到地中海边）。地图是分段画的，
 *    导出也必须分段写入 `<trkseg>` —— 否则文件里就多出一条横穿国土的直线。
 *
 * 2. **点位示意不能当轨迹导出**。`osm_waypoints` 的 track 只是把航点用直线
 *    连起来，导进手表会得到一条"能跟走"的假轨迹。默认只写 `<wpt>`，
 *    并在 `<desc>` 里写明"点位示意，非实际轨迹"。
 *
 * 3. **说明文字跟着界面语言走**。用户在野外打开文件时看不到网页，
 *    `<desc>` 必须在中文导出里是中文、英文导出里是英文。
 *
 * 组装只依赖参数（route + t），不读文件、不碰数据库 —— 测试直接调用。
 */

import { copy, type Translator } from "@/i18n/copy";
import { COVERAGE_SURVEYED } from "./geometry-metrics";
import type { Verdict } from "./availability";
import type { Geometry, GeometryQuality, Route } from "@/lib/schema";

export const GPX_COPY = copy({
  zh: {
    qualityOfficialGis:
      "来自官方 GIS 数据集的测绘轨迹 —— 几何取自官方发布的矢量数据，不是点位示意",
    qualityOsmRelation: "实测测绘轨迹（OpenStreetMap hiking 路线关系）",
    qualityOsmRouted:
      "沿 OSM 已测绘山径求解的路径 —— 几何真实，但所选路径可能与实际徒步路线不同",
    qualityOsmWaypoints:
      "点位示意，非实际轨迹 —— 点与点之间只是定位参考的直线连线，切勿据此导航",
    qualityNone: "无轨迹数据",
    gaps: "轨迹有断点，分段之间不可按直线通行",
    partial: "图示里程不足档案里程的 85%，可能不完整，勿单独用于导航",
    sourceLine: "来源：{title}{license}",
    sourceLicense: "（许可：{license}）",
    exportPaused: "行程停用、禁入或禁入时段尚未核清，暂停导出 GPX。",
    routeNotFound: "路线不存在",
    noTrack: "路线「{name}」没有轨迹数据，无法导出 GPX。",
    dayLabel: "第 {n} 天",
  },
  en: {
    qualityOfficialGis:
      "Surveyed track from an official GIS dataset — geometry from officially published vector data, not a waypoint schematic",
    qualityOsmRelation: "Surveyed track (OpenStreetMap hiking route relation)",
    qualityOsmRouted:
      "Routed along mapped OSM trails — real geometry, but the chosen path may differ from the actual hiking route",
    qualityOsmWaypoints:
      "Waypoint schematic, not an actual track — the straight lines between points are for locating only; do not navigate with this",
    qualityNone: "No track data",
    gaps: "Track gaps. Do not navigate straight across breaks",
    partial: "Mapped distance is under 85% of the recorded distance. Possibly incomplete. Do not rely on this file alone",
    sourceLine: "Source: {title}{license}",
    sourceLicense: " (license: {license})",
    exportPaused: "GPX unavailable for suspended trips, closures or unresolved closure dates.",
    routeNotFound: "Route not found",
    noTrack: 'Route "{name}" has no track data, so GPX export is not possible.',
    dayLabel: "Day {n}",
  },
});

/** 每个 `geometry.quality` 一档说明，避免出现"没有说明"的导出文件。 */
export const QUALITY_KEY: Record<GeometryQuality, keyof (typeof GPX_COPY)["zh"]> = {
  official_gis: "qualityOfficialGis",
  osm_relation: "qualityOsmRelation",
  osm_routed: "qualityOsmRouted",
  osm_waypoints: "qualityOsmWaypoints",
  none: "qualityNone",
};

/** XML 文本转义。`&` 必须最先换，否则会把后面换出来的实体再转一遍。 */
export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 这条路线能不能导出 GPX。
 *
 * `osm_waypoints` 只导航点，所以判定看航点而不是 track；
 * 其余质量必须有 ≥2 个轨迹点，否则连一条线都画不出来。
 */
export function canExportGpx(
  geometry: Pick<Geometry, "quality" | "track" | "waypoints">,
): boolean {
  if (geometry.quality === "osm_waypoints") return geometry.waypoints.length > 0;
  return geometry.track.length >= 2;
}

/**
 * 按断点把轨迹切成 `<trkseg>` 的分段。
 *
 * 语义与 `MapPane` / `trackSegments()` 完全一致：`breaks` 里存的是
 * 「后一个点在 track 里的下标」，下标 i 表示 `track[i]` 是新一段的起点。
 *
 * - 断点值 0 不产生空段（track[0] 本来就是第一段起点）；
 * - 连续断点（如 308、309）会产生只有一个点的段 —— 这与地图一致：
 *   那两点之间确实没有路，不画线；
 * - 非法下标（负数 / 越界）忽略。
 */
export function splitTrackByBreaks(
  track: readonly (readonly [number, number])[],
  breaks: readonly number[] | null | undefined,
): [number, number][][] {
  const breakSet = new Set(
    (breaks ?? []).filter((i) => Number.isInteger(i) && i > 0 && i < track.length),
  );
  const segments: [number, number][][] = [];
  let current: [number, number][] = [];
  track.forEach((point, i) => {
    if (breakSet.has(i) && current.length > 0) {
      segments.push(current);
      current = [];
    }
    current.push([point[0], point[1]]);
  });
  if (current.length > 0) segments.push(current);
  return segments;
}

/** 质量说明 + 来源许可，合成写进 `<desc>` 的一句话（GPX 里没有第二个说明位）。 */
export function buildGpxDesc(geometry: Geometry, t: Translator): string {
  const parts = [t(QUALITY_KEY[geometry.quality] ?? "qualityNone")];
  if (geometry.breaks?.length) parts.push(t("gaps"));
  if (geometry.coverage !== null && geometry.coverage < COVERAGE_SURVEYED) parts.push(t("partial"));
  if (geometry.attribution && !geometry.sources.length) parts.push(geometry.attribution);
  for (const source of geometry.sources) {
    const license = source.license ? t("sourceLicense", { license: source.license }) : "";
    parts.push(t("sourceLine", { title: source.title, license }));
  }
  return parts.join(" · ");
}

export function needsGpxDates(route: Route): boolean {
  return route.permit.status === "temp_closed" || route.permit.status === "seasonal_closed"
    || route.windows.some(w => w.level === "blocked");
}

export function gpxBlocked(route: Route, verdict?: Verdict): boolean {
  if (route.permit.itinerarySuspended || route.permit.status === "forbidden" || verdict === "blocked") return true;
  // 有禁入记录时，缺少日期或管控依据已过期都不能确认行程避开了禁入时段。
  return needsGpxDates(route) && (verdict === undefined || verdict === "unknown");
}

/**
 * 组装 GPX。
 *
 * `route` 必须是**已按界面语言本地化**的路线（名字、航点名由 `localizeRoute`
 * 覆盖），`t` 取 `GPX_COPY` 的对应语言 —— 这样文件里的说明文字与页面一致。
 */
export function buildGpx({ route, t, verdict }: { route: Route; t: Translator; verdict?: Verdict }): string {
  if (gpxBlocked(route, verdict)) throw new Error(t("exportPaused"));
  const { geometry } = route;
  const desc = buildGpxDesc(geometry, t);

  const wpts = geometry.waypoints
    .map((w) => {
      const ele = w.altitudeM !== null ? `\n    <ele>${w.altitudeM}</ele>` : "";
      const day = w.day !== null ? ` · ${t("dayLabel", { n: String(w.day) })}` : "";
      return `  <wpt lat="${w.lat}" lon="${w.lon}">${ele}
    <name>${esc(w.name)}</name>
    <desc>${esc(`${w.kind}${day}`)}</desc>
  </wpt>`;
    })
    .join("\n");

  /*
   * ⚠ osm_waypoints 不写 <trk>。
   *
   * 它的 track 是"把航点按顺序用直线连起来"，不是路。写成轨迹，
   * 用户会以为可以照着走 —— 这是这个功能最危险的一种"看起来成功"。
   */
  let trk = "";
  if (geometry.quality !== "osm_waypoints" && geometry.track.length >= 2) {
    const trksegs = splitTrackByBreaks(geometry.track, geometry.breaks)
      .map((segment) => {
        const trkpts = segment
          .map(([lat, lon]) => `      <trkpt lat="${lat}" lon="${lon}"></trkpt>`)
          .join("\n");
        return `    <trkseg>\n${trkpts}\n    </trkseg>`;
      })
      .join("\n");
    trk = `  <trk>
    <name>${esc(route.name)}</name>
    <desc>${esc(desc)}</desc>
${trksegs}
  </trk>
`;
  }

  const body = [wpts, trk].filter((s) => s.length > 0).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="hikeer" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${esc(route.name)}</name>
    <desc>${esc(desc)}</desc>
    <copyright author="OpenStreetMap contributors (ODbL) / Open-Meteo (CC-BY)">
      <year>2026</year>
    </copyright>
  </metadata>
${body}</gpx>
`;
}
