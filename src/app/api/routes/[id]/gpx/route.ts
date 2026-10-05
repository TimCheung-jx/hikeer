import { getRouteById } from "@/lib/db";

/**
 * 导出 GPX
 * ========
 *
 * 用户反馈里最实用的一条：山里没信号，出发前必须能把轨迹存到手机上。
 *
 * 我们把几何存成 [lat, lon]，GPX 要的是 <trkpt lat="" lon="">，
 * 所以这里做一次转换，并把具名点位写成 <wpt> —— 这样在两步路 / Gaia / OruxMaps
 * 里打开时，营地和垭口会直接显示成航点，而不只是一条线。
 *
 * ⚠ GPX 里带上 `desc` 说明几何来源。用户在野外打开这个文件时，
 * 必须能看到"这条线是实测轨迹还是点位示意" —— 在手机上看不到我们的网页。
 */

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const QUALITY_DESC: Record<string, string> = {
  osm_relation: "实测测绘轨迹（OpenStreetMap hiking 路线关系）",
  osm_routed: "沿 OSM 已测绘山径求解的路径 —— 几何真实，但所选路径可能与实际徒步路线不同",
  osm_waypoints: "⚠ 点位之间的直线连线，不是实际路径 —— 仅供定位参考，切勿据此导航",
  none: "无轨迹数据",
};

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const route = getRouteById(id);

  if (!route) {
    return new Response("路线不存在", { status: 404 });
  }
  if (route.geometry.track.length < 2) {
    return new Response(
      `路线「${route.name}」没有轨迹数据，无法导出 GPX。`,
      { status: 404 },
    );
  }

  const { geometry } = route;
  const desc = QUALITY_DESC[geometry.quality] ?? "";

  const trkpts = geometry.track
    .map(([lat, lon]) => `      <trkpt lat="${lat}" lon="${lon}"></trkpt>`)
    .join("\n");

  const wpts = geometry.waypoints
    .map((w) => {
      const ele = w.altitudeM !== null ? `\n      <ele>${w.altitudeM}</ele>` : "";
      const day = w.day !== null ? ` · 第 ${w.day} 天` : "";
      return `  <wpt lat="${w.lat}" lon="${w.lon}">${ele}
    <name>${esc(w.name)}</name>
    <desc>${esc(`${w.kind}${day}`)}</desc>
  </wpt>`;
    })
    .join("\n");

  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="hikeer" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${esc(route.name)}</name>
    <desc>${esc(desc)}</desc>
    <copyright author="OpenStreetMap contributors (ODbL) / Open-Meteo (CC-BY)">
      <year>2026</year>
    </copyright>
  </metadata>
${wpts}
  <trk>
    <name>${esc(route.name)}</name>
    <desc>${esc(desc)}</desc>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;

  // 中文文件名要用 RFC 5987 编码，否则某些浏览器会存成乱码
  const filename = `${route.id}.gpx`;
  const utf8 = encodeURIComponent(`${route.name}.gpx`);

  return new Response(gpx, {
    headers: {
      "Content-Type": "application/gpx+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${utf8}`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
