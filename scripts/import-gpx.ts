/**
 * import-gpx.ts —— 把 `data/gpx/<route-id>.<ext>` 里的外部轨迹导入成 route 的 geometry。
 *
 * ── 为什么需要这条路径 ──
 * 长距离步道在 OSM 里通常被拆成十几段互不相连的 way，用「按途经点求最短路网」
 * 拼出来的轨迹会比实际短 30–45%，而地图上看起来是一条完整的线 —— 看不出来。
 * 这类路线的正确解法是拿官方或开放数据渠道发布的整条线轨迹。
 *
 * ── 导入后 geometry 的变化 ──
 *   quality:   按来源区分官方 GIS、OSM 关系与 OSM 路网
 *   track:     按里程取锚点并保留分段端点与转弯
 *   elevation: 140–420 个锚点及文件峰谷（按线长自适应），高程优先用文件里的 <ele>，没有才取 DEM
 *   note:      记录源文件、里程和抽稀结果
 *
 * 里程不覆盖 `intensity.distanceKm` —— 那是官方公布的规划里程，
 * 和轨迹累计长度本来就会差 3–8%（官方常取整、且含渡船/绕行）。只有原本为空时才填。
 *
 * 用法：
 *   pnpm tsx scripts/import-gpx.ts <id> [<id>...] [--write]
 *   pnpm tsx scripts/import-gpx.ts --all [--write]
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { retainBends, retainExtremes } from "./lib/track-sampling";
import { fetchDem } from "./lib/dem";

const ROOT = path.resolve(import.meta.dirname, "..");
const ROUTES = path.join(ROOT, "data", "routes");
const GPX_DIR = path.join(ROOT, "data", "gpx");

const ARGS = process.argv.slice(2);
const WRITE = ARGS.includes("--write");
const ALL = ARGS.includes("--all");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

const TRACK_ANCHORS = 400;
const ELEV_MIN = 140;
const ELEV_MAX = 420;

const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

function haversine(a: [number, number], b: [number, number]): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** 跨段不累计距离，抽稀时强制保留每一段的首尾。 */
function sampleIndices(cum: number[], segments: ParsedTrack["segments"], limit: number): number[] {
  const keep = new Set<number>();
  for (const { start, end } of segments) {
    keep.add(start);
    keep.add(end - 1);
  }
  if (keep.size > limit) throw new Error("分段端点数超过采样上限，不能安全抽稀");
  if (cum.length <= limit) return cum.map((_, i) => i);
  const total = cum[cum.length - 1];
  const count = limit - keep.size;
  let j = 0;
  for (let i = 1; i <= count; i++) {
    const target = total * i / (count + 1);
    while (j < cum.length - 1 && cum[j] < target) j++;
    keep.add(j);
  }
  return [...keep].sort((a, b) => a - b);
}

function sampleTrack(loaded: ParsedTrack) {
  const cum = [0];
  for (const { start, end } of loaded.segments) {
    if (start) cum[start] = cum[start - 1];
    for (let i = start + 1; i < end; i++) {
      cum[i] = cum[i - 1] + haversine(loaded.points[i - 1], loaded.points[i]);
    }
  }
  const indices = retainBends(loaded.points, sampleIndices(cum, loaded.segments, TRACK_ANCHORS), cum[cum.length - 1] / 1000);
  const breaks = loaded.segments.slice(1).map(s => indices.indexOf(s.start));
  const track = indices.map(i => loaded.points[i]);
  const trackKm = indices.map(i => cum[i] / 1000);
  return { cum, track, trackKm, breaks };
}

interface ParsedTrack {
  /** 文件 metadata 里的 desc —— 来源与许可通常就写在这里 */
  desc: string | null;
  points: [number, number][];
  /** 与 points 一一对应的文件内高程；没有就是 null */
  ele: (number | null)[];
  format: string;
  /**
   * 分段边界：每个元素是一段在 `points` 里的起止下标（含起、不含止）。
   *
   * 为什么必须分段：很多官方文件用多个 `<trkseg>` 表示同一条步道被真实断口
   * 分开的若干段（英国 National Trails 的 64 个 part、Via Alpina 的 40 段）。
   * 把跨段的「上一点→下一点」也算进里程，会凭空多出一大截直线距离 ——
   * 实测 South West Coast Path 因此从 1065 km 变成 1281 km（多 216 km），
   * 直接被长度校验判成不合格。
   */
  segments: { start: number; end: number }[];
}

/**
 * 从 `<metadata><desc>` 里取来源说明，再翻译成一句符合许可要求的署名。
 *
 * 这不是可选项：OSM 数据是 ODbL，英国 National Trails 是 OGL v3.0，
 * 两者都以「注明出处」为使用条件。之前 `geometry.attribution` 被写成了
 * 一句泛泛的「外部官方/开放数据轨迹」，等于把许可要求丢掉了。
 */
function attributionFromDesc(desc: string | null): string {
  const d = (desc ?? "").toLowerCase();
  if (d.includes("openstreetmap") || d.includes("odbl")) {
    return "轨迹 © OpenStreetMap contributors（ODbL 1.0）";
  }
  if (d.includes("ogl") || d.includes("natural england") || d.includes("defra")) {
    return "轨迹 © Natural England / Defra（OGL v3.0）";
  }
  if (d.includes("nps") || d.includes("public domain") || d.includes("yosemite")) {
    return "轨迹 © U.S. National Park Service（公有领域）";
  }
  if (d.includes("via dinarica")) return "轨迹 © Via Dinarica（官方平台发布）";
  return "轨迹来自外部官方/开放数据渠道（逐条标注来源，见「来源与时效」）";
}

function parseGpx(text: string): ParsedTrack {
  const dm = /<metadata[\s\S]*?<desc>([\s\S]*?)<\/desc>/.exec(text);
  const desc = dm ? dm[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim() : null;
  const points: [number, number][] = [];
  const ele: (number | null)[] = [];
  // trkpt 与 rtept 都接受；<ele> 紧跟在 <trkpt> 里。
  // 注意两种写法都要认：没有 <ele> 的文件常用自闭合的 `<trkpt ... />`，
  // 只写「开标签 + 闭标签」的正则会一个点都匹配不到（英国 National Trails
  // 的官方开放数据就是这样，第一次导入全部 0 点）。
  const re = /<(trkpt|rtept)\s+lat="([-\d.]+)"\s+lon="([-\d.]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of text.matchAll(re)) {
    points.push([Number(m[2]), Number(m[3])]);
    const inner = m[4] ?? "";
    const e = /<ele>([-\d.]+)<\/ele>/.exec(inner);
    ele.push(e ? Number(e[1]) : null);
  }
  // 没有 trkpt 时退一步认 <wpt>（一些官方文件只给途经点）
  if (points.length === 0) {
    const re2 = /<wpt\s+lat="([-\d.]+)"\s+lon="([-\d.]+)"/g;
    for (const m of text.matchAll(re2)) {
      points.push([Number(m[1]), Number(m[2])]);
      ele.push(null);
    }
  }
  // 按 <trkseg> 切段（没有 trkseg 的文件整条算一段）
  const segments: { start: number; end: number }[] = [];
  const segRe = /<trkseg[^>]*>([\s\S]*?)<\/trkseg>/g;
  let segs = 0;
  for (const m of text.matchAll(segRe)) {
    const inner = m[1];
    let count = 0;
    const cRe = /<(trkpt|rtept)\s+lat="[-\d.]+"\s+lon="[-\d.]+"[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g;
    for (const _ of inner.matchAll(cRe)) count += 1;
    if (count > 0) {
      segments.push({ start: segs, end: segs + count });
      segs += count;
    }
  }
  if (segments.length === 0) segments.push({ start: 0, end: points.length });

  return { desc, points, ele, format: "gpx", segments };
}

function parseGeoJson(text: string): ParsedTrack {
  const json = JSON.parse(text) as {
    type?: string;
    features?: { geometry?: { type?: string; coordinates?: unknown } }[];
    geometry?: { type?: string; coordinates?: unknown };
    coordinates?: unknown;
  };
  const points: [number, number][] = [];

  const pushCoords = (coords: unknown): void => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      points.push([coords[1] as number, coords[0] as number]); // GeoJSON 是 [lon, lat]
      return;
    }
    for (const c of coords) pushCoords(c);
  };

  if (json.type === "FeatureCollection") {
    for (const f of json.features ?? []) pushCoords(f.geometry?.coordinates);
  } else if (json.type === "Feature") {
    pushCoords(json.geometry?.coordinates);
  } else {
    pushCoords(json.coordinates);
  }
  return { desc: null, points, ele: points.map(() => null), format: "geojson", segments: [{ start: 0, end: points.length }] };
}

function parseKml(text: string): ParsedTrack {
  const points: [number, number][] = [];
  const re = /<coordinates>([\s\S]*?)<\/coordinates>/g;
  for (const m of text.matchAll(re)) {
    for (const triple of m[1].trim().split(/\s+/)) {
      const [lon, lat] = triple.split(",").map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon)) points.push([lat, lon]);
    }
  }
  return { desc: null, points, ele: points.map(() => null), format: "kml", segments: [{ start: 0, end: points.length }] };
}

function loadTrack(id: string): (ParsedTrack & { file: string }) | null {
  if (!fs.existsSync(GPX_DIR)) return null;
  const hit = fs
    .readdirSync(GPX_DIR)
    .filter((f) => f.startsWith(`${id}.`))
    .sort((a, b) => a.length - b.length)[0];
  if (!hit) return null;
  const file = path.join(GPX_DIR, hit);
  const text = fs.readFileSync(file, "utf8");
  // 旧雪山文件穿过 OSM way 1222030823 的施工限制段。仅拦截已核查的旧版本。
  if (id === "xueshan-main-east" && createHash("sha256").update(text).digest("hex") ===
    "8f4697789ff031f86b1546fb8bc9415548e6d7e0613fbc972b0782be4d44360a") {
    throw new Error("旧轨迹含施工限制段，请核实并更换源文件");
  }
  const ext = path.extname(hit).toLowerCase();
  const parsed = ext === ".geojson" || ext === ".json" ? parseGeoJson(text) : ext === ".kml" ? parseKml(text) : parseGpx(text);
  return { ...parsed, file };
}

async function importOne(id: string): Promise<string> {
  const routeFile = path.join(ROUTES, `${id}.json`);
  if (!fs.existsSync(routeFile)) return "✗ route 文件不存在";

  const loaded = loadTrack(id);
  if (!loaded) return "· 没有对应的 data/gpx 文件，跳过";
  if (loaded.points.length < 50) return `✗ 文件里只有 ${loaded.points.length} 个点，不足以构成轨迹`;

  const raw = JSON.parse(fs.readFileSync(routeFile, "utf8")) as Record<string, any>;
  const trackRaw = loaded.points;
  const { cum, track, trackKm, breaks } = sampleTrack(loaded);
  const rawKm = cum[cum.length - 1] / 1000;
  const claimed = typeof raw.intensity?.distanceKm === "number" ? raw.intensity.distanceKm : null;

  // 高程点数按线长自适应
  const samples = Math.min(ELEV_MAX, Math.max(ELEV_MIN, Math.round((rawKm / 0.6))));

  // 优先用文件自带的高程；覆盖不足 60% 才改用 DEM
  const fileEle = loaded.ele.filter((e): e is number => e !== null);
  const eleCoverage = loaded.ele.length > 0 ? fileEle.length / loaded.ele.length : 0;
  const anchors = sampleIndices(cum, loaded.segments, samples);
  const idx = eleCoverage >= 0.6 ? retainExtremes(loaded.ele, anchors) : anchors;
  const alt = eleCoverage >= 0.6
    ? idx.map(i => loaded.ele[i])
    : await fetchDem(idx.map(i => trackRaw[i]));
  const eleSource = eleCoverage >= 0.6 ? "文件自带高程" : "Copernicus/SRTM DEM";
  // 缺失值不以零海拔或相邻分段的采样替代。
  const elevation = idx.flatMap((i, k) => {
    const h = alt[k];
    return h == null || !Number.isFinite(h) ? [] : [{ km: cum[i] / 1000, altM: Math.round(h) }];
  });

  /**
   * 长度校验：拿到的轨迹必须和本条路线的声明里程对得上，否则宁可不导入。
   *
   * 三种可接受的情形：
   *   ① 比例 0.8–1.25：正常（官方里程取整、含渡船/绕行，差几个百分点是常态）
   *   ② 往返线：声明里程是往返，轨迹只有单程 —— `claimed / rawKm ≈ 2`
   *   ③ 声明里程为空：没有对照，只能采用（后面标低置信）
   * 其余一律拒绝并保留原几何 —— 拿到一份长度差 50% 的轨迹就覆盖掉，
   * 只是把一个错地图换成另一个错地图。
   */
  const ratio = claimed && claimed > 0 ? rawKm / claimed : null;
  const roundTrip = claimed && claimed > 0 ? claimed / rawKm : null;
  // 两个方向都要认：声明里程是往返而得只有单程轨迹（claimed/rawKm ≈ 2），
  // 或者轨迹本身是原路往返而声明里程是单程（rawKm/claimed ≈ 2，如嘉明湖）。
  const isRoundTrip =
    roundTrip !== null && ((roundTrip > 1.75 && roundTrip < 2.25) || (roundTrip > 0.44 && roundTrip < 0.57));
  const acceptable = ratio === null || (ratio >= 0.8 && ratio <= 1.25) || isRoundTrip;
  if (!acceptable) {
    return `✗ 长度不符（${rawKm.toFixed(1)} km vs 声明 ${claimed} km，比例 ${ratio!.toFixed(2)}），拒绝导入，保留原几何`;
  }

  const summary =
    `${rawKm.toFixed(1)} km（声明 ${claimed ?? "—"}，比例 ${ratio ? ratio.toFixed(2) : "—"}）· ` +
    `${trackRaw.length} 点 → ${track.length} · 高程 ${elevation.length} 点（${eleSource}）`;

  if (WRITE) {
    const g = (raw.geometry ??= {});
    g.quality = /openstreetmap|odbl/i.test(loaded.desc ?? "")
      ? (/hiking-way network/i.test(loaded.desc ?? "") ? "osm_routed" : "osm_relation")
      : "official_gis";
    g.track = track;
    g.trackKm = trackKm;
    g.breaks = breaks.length ? breaks : null;
    g.elevation = elevation;
    g.attribution = attributionFromDesc(loaded.desc);
    g.terrain = g.terrain ?? null;
    const srcName = path.basename(loaded.file);
    g.note =
      `轨迹来自外部下载文件 ${srcName}，按源文件分段保留端点。` +
      `文件内累计 ${rawKm.toFixed(1)} km，抽稀到 ${track.length} 点绘制；高程取自${eleSource}。` +
      (isRoundTrip ? ` 轨迹只覆盖单程，本页里程按往返计。` : "");
    if (raw.intensity && raw.intensity.distanceKm === null && (ratio === null || isRoundTrip)) {
      // 原本没有里程、或这条线是往返口径：用轨迹长度补上（往返线乘 2）
      raw.intensity.distanceKm = Math.round(rawKm * (isRoundTrip ? 2 : 1) * 10) / 10;
      const fc = (raw.provenance ??= {}).fieldConfidence ??= {};
      fc["intensity.distanceKm"] = "low";
    }
    fs.writeFileSync(routeFile, `${JSON.stringify(raw, null, 2)}\n`);
  }

  return summary;
}

async function main(): Promise<void> {
  if (!fs.existsSync(GPX_DIR)) {
    console.log(`\n  ${GPX_DIR} 不存在，没有可导入的文件\n`);
    return;
  }
  const ids = ALL
    ? fs
        .readdirSync(GPX_DIR)
        .filter((f) => /\.(gpx|geojson|json|kml)$/i.test(f))
        .map((f) => f.replace(/\.[^.]+$/, ""))
    : ONLY;

  console.log(`\n  ${WRITE ? "写入" : "试算"}模式 · ${ids.length} 条\n`);
  for (const id of ids) {
    process.stdout.write(`  ${id.padEnd(30)}`);
    try {
      console.log(await importOne(id));
    } catch (e) {
      console.log(`✗ ${e instanceof Error ? e.message.slice(0, 80) : e}`);
    }
  }
  console.log();
}

await main();
