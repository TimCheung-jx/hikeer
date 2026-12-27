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
 *   ③ `official_gis` 不能没有说明 —— 官方 GIS 路线导出时
 *      `<desc>` 是空的（退化成"无轨迹数据"），用户看不出几何从哪来。
 *
 * 用真实数据（`data/routes/*.json`，只读）而不是手搓夹具 —— 这些规则
 * 就是为了拦住真实数据里的问题，喂测试假数据等于没测。
 *
 * 用法：npx tsx --test scripts/test-gpx.ts
 */

import { retainBends, retainExtremes } from "./lib/track-sampling";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { pickCopy } from "../src/i18n/copy";
import { deriveGeometryMetrics } from "../src/lib/geometry-metrics";
import { buildMilestones, buildTrackProfile, pointAtKm } from "../src/lib/trackmath";
import { localizeRoute } from "../src/lib/localize";
import { availabilityFor, recommendedWindows } from "../src/lib/availability";
import { gpxBlocked, GPX_COPY, buildGpx, canExportGpx, esc, splitTrackByBreaks } from "../src/lib/gpx";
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
  { id: "gr11-pyrenees", label: "GR11 比利牛斯横贯", breaks: 3 },
  { id: "south-west-coast-path", label: "西南海岸步道", breaks: 63 },
  { id: "via-alpina-red-1", label: "阿尔卑斯大道红线 1 号", breaks: 39 },
  { id: "camino-del-norte", label: "北方之路", breaks: 4 },
  { id: "camino-primitivo", label: "原始之路", breaks: 11 },
  { id: "gr10-pyrenees", label: "GR10", breaks: 1 },
  { id: "half-dome", label: "半圆顶", breaks: 4 },
  { id: "offas-dyke-path", label: "奥法堤岸", breaks: 6 },
  { id: "ausangate-circuit", label: "奥桑加特", breaks: 2 },
] as const;

describe("GPX 断点分段", () => {
  for (const { id, label, breaks: expectedBreaks } of BREAK_ROUTES) {
    it(`${label}（${id}）按 ${expectedBreaks} 处断点切成 ${expectedBreaks + 1} 个 trkseg`, () => {
      const r = route(id);
      const breaks = r.geometry.breaks ?? [];
      assert.equal(breaks.length, expectedBreaks, `${id} 的 geometry.breaks 数量变了`);

      const xml = buildGpx({ route: r, t: zh, verdict: "restricted" });
      const segments = trkSegments(xml);
      const original = fs.readFileSync(path.join(ROUTES_DIR, "../gpx", id + ".gpx"), "utf8");
      const sourceEnds = [...original.matchAll(/<trkseg>([\s\S]*?)<\/trkseg>/g)].map(seg => {
        const points = [...seg[1].matchAll(/<trkpt lat="([-.\d]+)" lon="([-.\d]+)"/g)];
        return [points[0], points[points.length - 1]].map(pt => [Number(pt[1]), Number(pt[2])]);
      });
      assert.deepEqual(segments.map(seg => [seg[0], seg[seg.length - 1]]), sourceEnds);
      for (const b of breaks) assert.equal(r.geometry.trackKm![b], r.geometry.trackKm![b - 1]);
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
  it("官方与开放轨迹都有中英质量说明（不再退化成“无轨迹数据”）", () => {
    const ids = [...new Set([...routeIdsByQuality("official_gis"), ...fs.readdirSync(path.join(ROUTES_DIR, "../gpx"))
      .filter(name => name.endsWith(".gpx")).map(name => name.slice(0, -4))])];
    assert.ok(ids.length >= 20);
    assert.equal(route("gr11-pyrenees").geometry.quality, "osm_relation");
    assert.equal(route("mount-assiniboine").geometry.quality, "osm_routed");
    assert.equal(route("half-dome").geometry.quality, "official_gis");

    for (const id of ids) {
      const r = route(id);
      const zhDesc = firstDesc(buildGpx({ route: r, t: zh, verdict: "restricted" }));
      const enDesc = firstDesc(buildGpx({ route: localizeRoute(r, "en"), t: en, verdict: "restricted" }));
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
    const enDesc = firstDesc(buildGpx({ route: localizeRoute(r, "en"), t: en, verdict: "restricted" }));
    assert.ok(enDesc.includes("Source:"), `英文说明里缺少 Source 行：${enDesc}`);
  });
});

/* ────────────────────────  osm_waypoints  ──────────────────────── */

describe("准入与 GPX", () => {
  it("雨崩停用旧行程，没有冰湖支线的路书或几何", () => {
    const r = route("yubeng");
    assert.equal(r.permit.itinerarySuspended, true);
    assert.notEqual(r.permit.status, "forbidden");
    assert.match(r.trail.summary, /冰湖/);
    assert.deepEqual(r.altitudeProfile, []);
    assert.deepEqual(r.season.bestMonths, []);
    assert.equal(r.geometry.quality, "none");
    assert.deepEqual(r.geometry.track, []);
    assert.deepEqual(r.geometry.waypoints, []);
    assert.equal(r.intensity.maxAltitudeM, null);
  });

  it("即使几何仍在，暂停或禁入的行程也无法组装 GPX", () => {
    const r = route("maclehose-trail");
    const suspended = { ...r, permit: { ...r.permit, itinerarySuspended: true } };
    for (const denied of [suspended, route("wusun-gudao"), route("baima-xueshan-traverse")]) {
      assert.throws(() => buildGpx({ route: denied, t: zh }), /暂停导出/);
    }
  });
});

describe("osm_waypoints 只导航点", () => {
  it("安纳普尔纳大环线样例只有 <wpt>，没有可跟走的 <trk>", () => {
    const r = route("annapurna-circuit");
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
    const desc = firstDesc(buildGpx({ route: localizeRoute(route("annapurna-circuit"), "en"), t: en }));
    assert.ok(desc.includes("Waypoint schematic, not an actual track"), `英文说明不对：${desc}`);
    assert.ok(!/[\u4e00-\u9fff]/.test(desc), `英文 <desc> 里不该出现中文：${desc}`);
  });

  it("全部 osm_waypoints 路线都不产出 trk，且航点一个不少", () => {
    const ids = routeIdsByQuality("osm_waypoints");
    assert.ok(ids.length >= 50);
    assert.ok(ids.includes("fansipan") && ids.includes("meri-east-slope-north"));

    for (const id of ids) {
      const r = route(id);
      if (r.permit.status === "forbidden") {
        assert.throws(() => buildGpx({ route: r, t: zh }), /暂停导出/);
        continue;
      }
      const xml = buildGpx({ route: r, t: zh, verdict: "restricted" });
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
    assert.equal(canExportGpx(route("annapurna-circuit").geometry), true);
    assert.equal(canExportGpx(route("gr11-pyrenees").geometry), true);
    assert.equal(canExportGpx({ quality: "osm_waypoints", track: [], waypoints: [] }), false);
    assert.equal(
      canExportGpx({ quality: "osm_relation", track: [[1, 2]], waypoints: [] }),
      false,
    );
  });
});

describe("出发日期与导出", () => {
  it("四姑娘山本季公告按含首尾日计算，不能外推为每年封山", () => {
    const peak = route("siguniang-dafeng");
    assert.equal(availabilityFor(peak, "2026-11-28", 3).verdict, "restricted");
    assert.equal(availabilityFor(peak, "2026-11-28", 4).verdict, "blocked");
    assert.equal(availabilityFor(peak, "2027-02-28", 1).verdict, "blocked");
    assert.equal(availabilityFor(peak, "2027-03-01", 1).verdict, "restricted");
    assert.notEqual(availabilityFor(peak, "2027-11-01", 1).verdict, "blocked");
    const [reopening] = recommendedWindows(peak, "2026-12-01", 4, "zh");
    assert.equal(reopening.start, "2027-03-01");
    assert.equal(reopening.endsBeforeClosure, false);
    assert.equal(recommendedWindows(peak, "2026-11-01", 4, "zh")[0].endsBeforeClosure, true);
    const crossing = route("changpinggou-bipenggou-traverse");
    assert.equal(availabilityFor(crossing, "2027-02-28", 1).verdict, "blocked");
    assert.equal(availabilityFor(crossing, "2027-03-01", 1).verdict, "unknown");
  });

  it("有禁入时段的轨迹和航点都必须先判定，常规路线保留无日期导出", () => {
    for (const id of ["half-dome", "siguniang-dafeng", "grand-canyon-rim-to-rim"]) {
      const r = route(id);
      assert.equal(gpxBlocked(r), true);
      assert.throws(() => buildGpx({ route: r, t: zh }), /暂停导出/);
      assert.equal(gpxBlocked(r, "blocked"), true);
      assert.equal(gpxBlocked(r, "unknown"), true);
    }
    assert.equal(gpxBlocked(route("siguniang-dafeng"), "restricted"), false);
    assert.equal(gpxBlocked(route("maclehose-trail")), false);
    assert.equal(gpxBlocked(route("yubeng"), "open"), true);
    assert.equal(gpxBlocked(route("wusun-gudao"), "open"), true);
  });
});

describe("双语安全资料", () => {
  for (const locale of ["zh", "en"] as const) {
    it(`${locale}：区分求助号码、医疗站与水质警示`, () => {
      for (const id of ["annapurna-base-camp", "annapurna-circuit", "everest-base-camp"]) {
        const safety = localizeRoute(route(id), locale).safety;
        assert.match(safety.signalCoverage ?? "", /1144.*100/);
        assert.doesNotMatch(safety.signalCoverage ?? "", /\b112\b/);
        assert.ok(safety.rescueNote);
        if (id === "everest-base-camp") assert.match(safety.rescueNote, /Pheriche.*Everest ER/);
      }
      const water = (id: string) => localizeRoute(route(id), locale).logistics.waterSources ?? "";
      assert.match(water("zion-narrows"), locale === "zh" ? /无法可靠去除蓝藻毒素/ : /cannot reliably remove cyanotoxins/);
      for (const id of ["jotunheimen-traverse", "julian-alps-trail", "laugavegur"]) {
        assert.match(water(id), locale === "zh" ? /不要直接饮用未经处理/ : /Avoid untreated/);
      }
    });
  }
});

describe("轨迹与海拔采样", () => {
  it("保留人工断点，不能把孤立点算成连通里程", () => {
    const g = route("meri-east-slope-north").geometry;
    assert.deepEqual(g.breaks, [1, 2]);
    assert.equal(g.lengthKm, 0);
    assert.equal(g.coverage, 0);
  });

  it("断线与低覆盖导出提示不能丢失", () => {
    const r = route("gr11-pyrenees");
    assert.notEqual(r.geometry.profileQuality, "surveyed");
    assert.match(firstDesc(buildGpx({ route: r, t: zh })), /断点/);
    assert.match(firstDesc(buildGpx({ route: route("jeju-olle-trail"), t: en })), /incomplete/);
  });

  it("相邻采样上升 100 m、相距 1 km，细分轨迹后坡度仍为 10%", () => {
    const g: Route["geometry"] = {
      ...route("gr20-corsica").geometry, profileQuality: "surveyed",
      track: Array.from({ length: 41 }, (_, i) => [0, i / 4000]),
      elevation: [{ km: 0, altM: 100 }, { km: 1, altM: 200 }],
    };
    const pts = buildTrackProfile(g, [], 1);
    assert.ok(pts.slice(0, -1).every(p => p.grade !== null && Math.abs(p.grade - 10) < 1e-6));
    assert.equal(pointAtKm(pts, 1)?.ele, 200);
    assert.equal(pointAtKm(pts, 0.99)?.ele, 200);
    for (const p of buildTrackProfile({ ...g, profileQuality: "schematic" }, [], 1)) assert.equal(p.grade, null);
  });

  it("观景点、同名山峰及岔路口不能充当目的地", () => {
    const fan = route("fansipan");
    assert.equal(fan.geometry.quality, "osm_waypoints");
    assert.equal(fan.intensity.totalAscentM, null);
    assert.ok(!hasTrk(buildGpx({ route: fan, t: en })));
    for (const id of ["fansipan", "manaslu-circuit", "yushan-main-peak"]) {
      const r = route(id);
      assert.ok(!r.geometry.waypoints.some(w => /Fansipan View|Samdo Himal|主峰南峰岔路口/.test(w.note ?? "")));
    }
  });
});

it("玉山里程锚点与回程地名", () => {
  const r = route("yushan-main-peak");
  const profile = buildTrackProfile(r.geometry, r.altitudeProfile, r.intensity.distanceKm);
  assert.equal(profile[3].dist, 8.5);
  assert.equal(profile[4].dist, 10.9);
  assert.equal(profile[4].ele, 3952);
  assert.equal(profile[5].dist, 13.3);
  const marks = buildMilestones(r.geometry.waypoints, profile, r.altitudeProfile);
  assert.equal(marks.find(m => m.dist === 10.9)?.name, "玉山主峰");
  assert.equal(r.altitudeProfile.reduce((s,d) => s + (d.distanceKm ?? 0), 0), 21.8);
});

it("里程舍入导致的重复高程点不产生零距离坡度，也不丢掉整条坡度带", () => {
  const r = route("nakasendo");
  const pts = buildTrackProfile(r.geometry, [], r.intensity.distanceKm);
  assert.ok(pts.some(p => p.grade !== null && p.grade > 0));
  assert.ok(pts.some(p => p.grade !== null && p.grade < 0));
  assert.ok(pts.every(p => p.grade === null || Number.isFinite(p.grade)));
});

describe("原始折线保真", () => {
  it("惠特尼峰按 NPS 单程公里数计算往返，两日里程与总长一致", () => {
    const r = route("mount-whitney");
    assert.equal(r.intensity.distanceKm, 2 * 17.1);
    assert.equal(r.altitudeProfile.reduce((n, day) => n + (day.distanceKm ?? 0), 0), r.intensity.distanceKm);
  });

  for (const id of ["west-highland-way", "three-capes-track", "timberline-trail", "mount-whitney",
    "hallasan-seongpanak", "everest-base-camp", "sentiero-degli-dei", "long-trail"]) {
    it(`${id} 按来源顺序取点，保留起终点`, () => {
      const g = route(id).geometry;
      assert.equal(g.quality, "osm_relation");
      const xml = fs.readFileSync(path.join(ROUTES_DIR, "../gpx", id + ".gpx"), "utf8");
      const points = [...xml.matchAll(/<trkpt lat="([-.\d]+)" lon="([-.\d]+)"/g)].map(m => [Number(m[1]), Number(m[2])]);
      assert.deepEqual(g.track[0], points[0]);
      assert.deepEqual(g.track.at(-1), points.at(-1));
      let i = 0;
      for (const [lat, lon] of points) {
        if (g.track[i]?.[0] === lat && g.track[i]?.[1] === lon) i++;
      }
      assert.equal(i, g.track.length);
    });
  }

  for (const id of ["maclehose-trail", "lantau-trail", "john-muir-trail", "via-dinarica", "gr11-pyrenees"]) {
    it(`${id} 保留原始累计里程，转弯抽稀损失不超过 5%`, () => {
      const g = route(id).geometry;
      assert.ok(g.lengthKm! >= g.rawLengthKm! * 0.95);
      assert.equal(g.trackKm?.length, g.track.length);
      assert.equal(g.trackKm![0], 0);
      assert.ok(g.trackKm!.every((km, i, a) => !i || km >= a[i - 1]));
    });
  }

  it("Via Dinarica 的文件高程采样保留原始峰谷", () => {
    const xml = fs.readFileSync(path.join(ROUTES_DIR, "../gpx/via-dinarica.gpx"), "utf8");
    const source = [...xml.matchAll(/<ele>([-.\d]+)<\/ele>/g)].map(m => Math.round(Number(m[1])));
    const heights = route("via-dinarica").geometry.elevation.map(e => e.altM);
    assert.equal(Math.max(...heights), Math.max(...source));
    assert.equal(Math.min(...heights), Math.min(...source));
  });
});

describe("错线和未核实路段只导出参考航点", () => {
  for (const id of ["tateyama-kurobe", "ala-kul", "simien-mountains", "xueshan-main-east", "daisetsuzan"]) {
    it(id, () => {
      const r = route(id);
      assert.equal(r.geometry.quality, "osm_waypoints");
      assert.equal(r.geometry.profileQuality, "none");
      assert.ok(r.geometry.waypoints.length > 0);
      if (id !== "daisetsuzan") {
        assert.equal(r.intensity.totalAscentM, null);
        assert.equal(r.intensity.totalDescentM, null);
      }
      const xml = buildGpx({ route: r, t: zh, verdict: "restricted" });
      assert.equal(wptCount(xml), r.geometry.waypoints.length);
      assert.ok(!hasTrk(xml));
    });
  }
});

it("抽稀保留折返点、锚点及有效海拔极值", () => {
  assert.deepEqual(retainBends([[0, 0], [0, 0.002], [0, 0], [0, 0.001]], [0, 2, 3], 1), [0, 1, 2, 3]);
  assert.deepEqual(retainExtremes([null, 30, 5, 10, null], [0, 3, 4]), [0, 1, 2, 3, 4]);
  assert.deepEqual(retainExtremes([null, null, null], [0, 2]), [0, 2]);
});
