/**
 * GPX 导出测试
 * ============
 *
 * 守住三条"导出的文件看起来正常、实际会害人"的规则：
 *
 *   ① 断点必须切 `<trkseg>` —— 把所有点塞进一个 seg，文件里就多出
 *      一条横穿国土的直线（GR11 一步 432km 跳到地中海边）；
 *   ② `osm_waypoints` 只能导航点 —— 它的 track 是直线示意，写成轨迹
 *      会变成一条"能跟走"的假路；
 *   ③ `official_gis` 不能没有说明 —— 现在 20 条官方 GIS 路线导出时
 *      `<desc>` 是空的（退化成"无轨迹数据"），用户看不出几何从哪来。
 *
 * 用真实数据（`data/routes/*.json`，只读）而不是手搓夹具 —— 这些规则
 * 就是为了拦住真实数据里的问题，喂测试假数据等于没测。
 *
 * 用法：npx tsx --test scripts/test-gpx.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { pickCopy } from "../src/i18n/copy";
import { deriveGeometryMetrics } from "../src/lib/geometry-metrics";
import { GPX_COPY, buildGpx, canExportGpx, esc, splitTrackByBreaks } from "../src/lib/gpx";
import { RouteSchema, type Route } from "../src/lib/schema";

const ROUTES_DIR = path.join(process.cwd(), "data", "routes");
const zh = pickCopy("zh", GPX_COPY);
const en = pickCopy("en", GPX_COPY);

/* ────────────────────────  读真实路线  ──────────────────────── */

const cache = new Map<string, Route>();

/**
 * 读 `data/routes/<id>.json`，并跑一遍 `deriveGeometryMetrics` ——
 * 与 ingest 写进数据库的是同一个函数（`geometry.breaks` 是它算出来的，
 * 源文件里没有这个字段）。这样测试读到的是**运行时真正导出的那份文档**，
 * 又不依赖 `data/hikeer.db` 是否已经 ingest 过。
 */
function route(id: string): Route {
  const cached = cache.get(id);
  if (cached) return cached;
  const file = path.join(ROUTES_DIR, `${id}.json`);
  const parsed = RouteSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  const augmented: Route = {
    ...parsed,
    geometry: deriveGeometryMetrics(parsed.geometry, parsed.intensity),
  };
  cache.set(id, augmented);
  return augmented;
}

/** 按 geometry.quality 找路线 id。先用轻量 JSON.parse 过滤，避免对所有文件跑 zod。 */
function routeIdsByQuality(quality: string): string[] {
  return fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .filter((id) => {
      const raw = JSON.parse(
        fs.readFileSync(path.join(ROUTES_DIR, `${id}.json`), "utf8"),
      ) as { geometry?: { quality?: string } };
      return raw.geometry?.quality === quality;
    });
}

/* ────────────────────────  XML 解析小工具  ──────────────────────── */

/** 从导出的 XML 里取出每个 `<trkseg>` 的坐标序列。 */
function trkSegments(xml: string): [number, number][][] {
  const segments: [number, number][][] = [];
  for (const seg of xml.matchAll(/<trkseg>([\s\S]*?)<\/trkseg>/g)) {
    const points: [number, number][] = [];
    const re = /<trkpt lat="(-?\d+(?:\.\d+)?)" lon="(-?\d+(?:\.\d+)?)"><\/trkpt>/g;
    for (const m of seg[1].matchAll(re)) points.push([Number(m[1]), Number(m[2])]);
    segments.push(points);
  }
  return segments;
}

/** `<metadata>` 里的第一个 `<desc>`（质量/来源说明）。 */
function firstDesc(xml: string): string {
  const m = /<desc>([\s\S]*?)<\/desc>/.exec(xml);
  return m ? m[1] : "";
}

function wptCount(xml: string): number {
  return (xml.match(/<wpt lat="/g) ?? []).length;
}

function hasTrk(xml: string): boolean {
  return xml.includes("<trk>") || xml.includes("</trk>");
}

/* ────────────────────────  断点分段  ──────────────────────── */

const BREAK_ROUTES = [
  { id: "gr11-pyrenees", label: "GR11 比利牛斯横贯", breaks: 2 },
  { id: "south-west-coast-path", label: "西南海岸步道", breaks: 5 },
  { id: "via-alpina-red-1", label: "阿尔卑斯大道红线 1 号", breaks: 8 },
] as const;

describe("GPX 断点分段", () => {
  for (const { id, label, breaks: expectedBreaks } of BREAK_ROUTES) {
    it(`${label}（${id}）按 ${expectedBreaks} 处断点切成 ${expectedBreaks + 1} 个 trkseg`, () => {
      const r = route(id);
      const breaks = r.geometry.breaks ?? [];
      assert.equal(breaks.length, expectedBreaks, `${id} 的 geometry.breaks 数量变了`);

      const xml = buildGpx({ route: r, t: zh });
      const segments = trkSegments(xml);
      assert.equal(segments.length, expectedBreaks + 1, `${id} 的 trkseg 数量不对`);

      // 所有点都要在，顺序不变 —— 分段只是插入边界，不是丢点
      const flat = segments.flat();
      assert.equal(flat.length, r.geometry.track.length, `${id} 导出后点数变了`);
      assert.deepEqual(flat, r.geometry.track, `${id} 导出后的点序/坐标变了`);

      // 每个断点值 b 必须正好是某一段的起点
      const starts = new Set<number>();
      let offset = 0;
      for (const segment of segments) {
        starts.add(offset);
        offset += segment.length;
      }
      for (const b of breaks) {
        assert.ok(
          starts.has(b),
          `${id} 断点 ${b} 不是 trkseg 起点（起点：${[...starts].join(", ")}）`,
        );
      }

      // 断点两端必须落在不同 trkseg —— 这是"文件与地图一致"的核心断言
      const segIndexOf = (globalIndex: number): number => {
        let acc = 0;
        for (let s = 0; s < segments.length; s += 1) {
          if (globalIndex < acc + segments[s].length) return s;
          acc += segments[s].length;
        }
        return -1;
      };
      for (const b of breaks) {
        assert.notEqual(
          segIndexOf(b - 1),
          segIndexOf(b),
          `${id} 断点 ${b} 两端的点在同一个 trkseg 里（地图上是断开的）`,
        );
      }
    });
  }

  it("断点之外不额外分段（无 breaks 的路线是单个 trkseg）", () => {
    const r = route("camino-frances");
    assert.equal(r.geometry.breaks, null);
    const segments = trkSegments(buildGpx({ route: r, t: zh }));
    assert.equal(segments.length, 1);
    assert.equal(segments[0].length, r.geometry.track.length);
  });
});

describe("splitTrackByBreaks 语义", () => {
  const track: [number, number][] = [
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 4],
    [5, 5],
  ];

  it("断点值是后一段的起点下标", () => {
    assert.deepEqual(
      splitTrackByBreaks(track, [2, 4]).map((s) => s.length),
      [2, 2, 2],
    );
  });

  it("连续断点产生单点段（地图上那两点之间确实没有路）", () => {
    assert.deepEqual(
      splitTrackByBreaks(track, [2, 3]).map((s) => s.length),
      [2, 1, 3],
    );
  });

  it("没有断点时是一整段", () => {
    assert.deepEqual(
      splitTrackByBreaks(track, null).map((s) => s.length),
      [6],
    );
    assert.deepEqual(
      splitTrackByBreaks(track, []).map((s) => s.length),
      [6],
    );
  });

  it("忽略下标 0、越界与负数", () => {
    assert.deepEqual(
      splitTrackByBreaks(track, [0, 6, -1]).map((s) => s.length),
      [6],
    );
  });
});

/* ────────────────────────  official_gis 说明  ──────────────────────── */

describe("official_gis 导出说明", () => {
  it("20 条 official_gis 路线都有中英质量说明（不再退化成“无轨迹数据”）", () => {
    const ids = routeIdsByQuality("official_gis");
    assert.ok(ids.length >= 20, `official_gis 路线应 ≥20 条，实际 ${ids.length}`);

    for (const id of ids) {
      const r = route(id);
      const zhDesc = firstDesc(buildGpx({ route: r, t: zh }));
      const enDesc = firstDesc(buildGpx({ route: r, t: en }));
      assert.ok(zhDesc.length > 0, `${id} 中文 <desc> 为空`);
      assert.notEqual(zhDesc, zh("qualityNone"), `${id} 中文说明退化成 qualityNone`);
      assert.ok(enDesc.length > 0, `${id} 英文 <desc> 为空`);
      assert.notEqual(enDesc, en("qualityNone"), `${id} 英文说明退化成 qualityNone`);
    }
  });

  it("geometry.sources[] 的标题与许可写进 <desc>", () => {
    const r = route("lantau-trail");
    assert.ok(r.geometry.sources.length > 0, "lantau-trail 应有 geometry.sources");
    const desc = firstDesc(buildGpx({ route: r, t: zh }));
    for (const source of r.geometry.sources) {
      assert.ok(desc.includes(esc(source.title)), `说明里缺少来源标题：${source.title}`);
      if (source.license) {
        assert.ok(desc.includes(esc(source.license)), `说明里缺少许可：${source.license}`);
      }
    }
    const enDesc = firstDesc(buildGpx({ route: r, t: en }));
    assert.ok(enDesc.includes("Source:"), `英文说明里缺少 Source 行：${enDesc}`);
  });
});

/* ────────────────────────  osm_waypoints  ──────────────────────── */

describe("osm_waypoints 只导航点", () => {
  it("雨崩样例只有 <wpt>，没有可跟走的 <trk>", () => {
    const r = route("yubeng");
    assert.equal(r.geometry.quality, "osm_waypoints");
    const xml = buildGpx({ route: r, t: zh });

    assert.equal(wptCount(xml), r.geometry.waypoints.length, "航点数量不对");
    assert.ok(!hasTrk(xml), "osm_waypoints 不应输出 <trk>");
    assert.ok(!xml.includes("<trkseg"), "osm_waypoints 不应输出 <trkseg>");
    assert.ok(!xml.includes("<trkpt"), "osm_waypoints 不应输出 <trkpt>");
    assert.ok(
      firstDesc(xml).includes("点位示意，非实际轨迹"),
      "中文 <desc> 没写明“点位示意，非实际轨迹”",
    );
  });

  it("英文导出的说明也是英文", () => {
    const desc = firstDesc(buildGpx({ route: route("yubeng"), t: en }));
    assert.ok(desc.includes("Waypoint schematic, not an actual track"), `英文说明不对：${desc}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(desc), `英文 <desc> 里不该出现中文：${desc}`);
  });

  it("全部 osm_waypoints 路线都不产出 trk，且航点一个不少", () => {
    const ids = routeIdsByQuality("osm_waypoints");
    assert.ok(ids.length >= 50, `osm_waypoints 路线应 ≥50 条，实际 ${ids.length}`);

    for (const id of ids) {
      const r = route(id);
      const xml = buildGpx({ route: r, t: zh });
      assert.ok(!hasTrk(xml), `${id} 仍然导出了 <trk>`);
      assert.equal(wptCount(xml), r.geometry.waypoints.length, `${id} 航点数量不对`);
    }
  });
});

/* ────────────────────────  小件  ──────────────────────── */

describe("工具函数", () => {
  it("esc 转义 XML 特殊字符", () => {
    assert.equal(esc(`A&B <tag> "q"`), "A&amp;B &lt;tag&gt; &quot;q&quot;");
  });

  it("canExportGpx：osm_waypoints 看航点，其余看轨迹点数", () => {
    assert.equal(canExportGpx(route("yubeng").geometry), true);
    assert.equal(canExportGpx(route("gr11-pyrenees").geometry), true);
    assert.equal(canExportGpx({ quality: "osm_waypoints", track: [], waypoints: [] }), false);
    assert.equal(
      canExportGpx({ quality: "osm_relation", track: [[1, 2]], waypoints: [] }),
      false,
    );
  });
});
