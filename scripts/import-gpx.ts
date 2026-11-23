/**
 * import-gpx.ts —— 把 `data/gpx/<route-id>.<ext>` 里的外部轨迹导入成 route 的 geometry。
 *
 * ── 为什么需要这条路径 ──
 * 长距离步道在 OSM 里通常被拆成十几段互不相连的 way，用「按途经点求最短路网」
 * 拼出来的轨迹会比实际短 30–45%，而地图上看起来是一条完整的线 —— 看不出来。
 * 这类路线的正确解法是拿官方或开放数据渠道发布的整条线轨迹。
 *
 * ── 导入后 geometry 的变化 ──
 *   quality:   official_gis（官方/权威渠道的测绘线）
 *   track:     抽稀到 400 点（按里程等距抽稀，不是按点序 —— 见 indicesByDistance）
 *   elevation: 140–420 个点（按线长自适应），高程优先用文件里的 <ele>，没有才取 DEM
 *   note:      写明来源、许可与「这条轨迹不是我们拼的」
 *
 * 里程不覆盖 `intensity.distanceKm` —— 那是官方公布的规划里程，
 * 和轨迹累计长度本来就会差 3–8%（官方常取整、且含渡船/绕行）。只有原本为空时才填。
 *
 * 用法：
 *   pnpm tsx scripts/import-gpx.ts <id> [<id>...] [--write]
 *   pnpm tsx scripts/import-gpx.ts --all [--write]
 */
import fs from "node:fs";
import path from "node:path";
import { fetchDem } from "./lib/dem";

const ROOT = path.resolve(import.meta.dirname, "..");
const ROUTES = path.join(ROOT, "data", "routes");
const GPX_DIR = path.join(ROOT, "data", "gpx");

const ARGS = process.argv.slice(2);
const WRITE = ARGS.includes("--write");
const ALL = ARGS.includes("--all");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

const MAX_TRACK = 400;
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

function pathLength(pts: [number, number][], segments: { start: number; end: number }[]): number {
  let m = 0;
  for (const seg of segments) {
    for (let i = seg.start + 1; i < seg.end; i++) m += haversine(pts[i - 1], pts[i]);
  }
  return m;
}

/**
 * 按**里程**等距取索引，不是按点序。
 *
 * 外部 GPX 的点密度极不均匀：城镇里可能 5 m 一个点，山脊上 200 m 一个点。
 * 按点序抽稀会让密集段占满名额、稀疏段被整段跳过 —— 这个坑在
 * `collect-geometry.ts` 里踩过一次（安纳普尔纳环线整个 Thorong La 段被抹掉）。
 */
function indicesByDistance(pts: [number, number][], n: number): number[] {
  if (pts.length <= n) return pts.map((_, i) => i);
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  if (!(total > 0)) return Array.from({ length: n }, (_, i) => Math.round((i * (pts.length - 1)) / (n - 1)));
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = (i / (n - 1)) * total;
    while (j < pts.length - 1 && cum[j] < target) j++;
    if (out.length === 0 || out[out.length - 1] !== j) out.push(j);
  }
  if (out[out.length - 1] !== pts.length - 1) out.push(pts.length - 1);
  return out;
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
  const rawKm = pathLength(trackRaw, loaded.segments) / 1000;
  const claimed = typeof raw.intensity?.distanceKm === "number" ? raw.intensity.distanceKm : null;

  // 抽稀到 400 点
  const trackIdx = indicesByDistance(trackRaw, MAX_TRACK);
  const track = trackIdx.map((i) => trackRaw[i]);

  // 高程点数按线长自适应
  const samples = Math.min(ELEV_MAX, Math.max(ELEV_MIN, Math.round((rawKm / 0.6))));

  // 优先用文件自带的高程；覆盖不足 60% 才改用 DEM
  const fileEle = loaded.ele.filter((e): e is number => e !== null);
  const eleCoverage = loaded.ele.length > 0 ? fileEle.length / loaded.ele.length : 0;
  let eleSource: string;
  const elevPts = indicesByDistance(trackRaw, samples).map((i) => trackRaw[i]);
  /**
   * 每个点沿线的累计里程 —— **分段之间不累加**。
   *
   * 跨段累加会把「上一段末点 → 下一段首点」的直线距离算进去：
   * Via Alpina 有 40 段，那样算出来 3,354 km，而实际轨迹长度是 2,575 km（多 30%）。
   */
  const cum = (() => {
    const c: number[] = new Array(trackRaw.length).fill(0);
    for (const seg of loaded.segments) {
      for (let i = seg.start + 1; i < seg.end; i++) {
        c[i] = c[i - 1] + haversine(trackRaw[i - 1], trackRaw[i]);
      }
      // 段末之后的点，起点里程沿用（不跨段累加）
      for (let i = seg.end; i < c.length; i++) c[i] = c[seg.end - 1] ?? c[i];
    }
    return c;
  })();
  const idxToKm = (i: number) => Math.round((cum[i] / 1000) * 10) / 10;

  let alt: number[];
  if (eleCoverage >= 0.6) {
    const idx = indicesByDistance(trackRaw, samples);
    alt = idx.map((i) => {
      const e = loaded.ele[i];
      if (e !== null) return Math.round(e);
      // 缺的点用最近的非空值兜底
      for (let d = 1; d < 50; d++) {
        const prev = loaded.ele[i - d];
        if (prev !== null && prev !== undefined) return Math.round(prev);
        const next = loaded.ele[i + d];
        if (next !== null && next !== undefined) return Math.round(next);
      }
      return 0;
    });
    eleSource = "文件自带高程";
  } else {
    alt = (await fetchDem(elevPts)).map((e) => Math.round(e));
    eleSource = "Copernicus/SRTM DEM";
  }

  const elevation = indicesByDistance(trackRaw, samples).map((i, k) => ({
    km: idxToKm(i),
    altM: alt[k],
  }));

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
    g.quality = "official_gis";
    g.track = track;
    g.elevation = elevation;
    g.attribution = attributionFromDesc(loaded.desc);
    g.terrain = g.terrain ?? null;
    const srcName = path.basename(loaded.file);
    g.note =
      `轨迹来自外部下载文件 ${srcName}（官方/开放数据渠道），不是由 OSM 关系拼接。` +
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
