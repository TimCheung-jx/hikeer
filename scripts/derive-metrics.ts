/**
 * derive-metrics.ts —— 从可信几何派生 intensity 里的三个数：里程、累计爬升/下降、最高海拔。
 *
 * ── 为什么要单独一个脚本 ──
 * 104 条路线里有 70 条 `totalAscentM` 为空、12 条 `distanceKm` 为空。
 * 这些空不是「查不到」——高程轨迹就在 `geometry.elevation` 里，
 * 只是当初采集时没有顺手算出来。空着让卡片显示「— m」，
 * 等于把一个我们已经掌握的事实说成不掌握。
 *
 * ── 只对「可信几何」做 ──
 * geometry.quality ∈ {osm_relation, osm_routed, official_gis} 才是沿真实路网画出来的线。
 * 另外 47 条是 `osm_waypoints`：把途经点用直线连起来。
 * 对直线算里程会系统性偏短（两点之间永远比山路直），
 * 算爬升则会被抹平（直线不经过任何山脊）。那 47 条继续留空，
 * 因为「不知道」比「知道一个偏的值」安全。
 *
 * ── 三个数各自的取法 ──
 * ① distanceKm：取 `geometry.elevation` 最后一点的 km。
 *    那是沿**未抽稀**原始折线累计的长度；`geometry.track` 抽稀到 400 点后
 *    弦长累加会短 5–8%（kumano 实测 33.8 vs 36.0 km），不能用。
 * ② 累计爬升/下降：沿轨迹按 100 m 间隔重采样，取 DEM 高程，
 *    再用 10 m 阈值滤波累加（见 `filterGain`）。直接逐点累加正增量会把
 *    DEM 噪声当成爬升，在 30 m 分辨率下能凭空多出一倍。
 * ③ maxAltitudeM：重采样高程的最大值，与现有的 `geometry.elevation` 取大者。
 *
 * 用法：
 *   pnpm tsx scripts/derive-metrics.ts                  # 试算，只打印
 *   pnpm tsx scripts/derive-metrics.ts --write           # 写入空字段
 *   pnpm tsx scripts/derive-metrics.ts --force --write   # 覆盖已有值（校准用）
 *   pnpm tsx scripts/derive-metrics.ts <id> [<id>...]    # 只跑指定路线
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const ROUTES = path.join(ROOT, "data", "routes");
const CACHE = path.join(ROOT, ".cache", "dem-resample");

const ARGS = process.argv.slice(2);
const WRITE = ARGS.includes("--write");
const FORCE = ARGS.includes("--force");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

/** 沿轨迹每隔多少米取一个点。100 m 是「能看见起伏、又不至于把噪声算成爬升」的折中。 */
const SAMPLE_M = 100;

/**
 * 噪声阈值：小于这个高度的起伏不计入爬升。见 `filterGain` 的注释。
 *
 * 默认 10 m。校准时可临时用环境变量 `NOISE_M=15` 覆盖 ——
 * DEM 高程有磁盘缓存，换阈值重算是纯本地计算，不额外请求。
 */
const NOISE_M = Number(process.env.NOISE_M ?? 10);

/** 只有这三种几何是沿真实路网画出来的。 */
const TRUSTED = new Set(["osm_relation", "osm_routed", "official_gis"]);

const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

function haversine(a: [number, number], b: [number, number]): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * 把抽稀后的轨迹按固定间距重采样。
 *
 * 输入是 400 个点（采集时抽稀过），输出大约「总长 / SAMPLE_M」个均匀点。
 * 线性插值在几何上会让弯道略微变直，但对取 DEM 高程没有影响 ——
 * 我们只需要知道「这条线每隔 100 m 大概在什么位置、多高」。
 */
function resample(track: [number, number][], stepM: number): [number, number][] {
  if (track.length < 2) return track.slice();
  const out: [number, number][] = [track[0]];
  let carry = 0;
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    const seg = haversine(a, b);
    if (seg <= 0) continue;
    let travelled = carry;
    while (travelled + stepM <= seg) {
      travelled += stepM;
      const t = travelled / seg;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    carry = travelled - seg;
  }
  const last = track[track.length - 1];
  out.push(last);
  return out;
}

/**
 * 把轨迹按「大跳跃」切成若干连续段。
 *
 * ── 为什么必须切 ──
 * 外部导入的 GPX 常常由多个互不相连的 `<trkseg>` 拼成（Via Alpina 40 段、
 * GR10 2 段、GR11 4 段）。拼成一个数组之后，段与段之间的直线连接会变成
 * 轨迹的一部分 —— 采样器沿着这条并不存在的直线取高程，
 * 于是平地上凭空出现上万米爬升（实测 Via Alpina 算出 ↑339,887 m / 2,575 km，
 * 相当于每公里爬 132 m，阿尔卑斯也没有这个地形）。
 *
 * 判据用 5 km：真实步道上两个相邻采样点不可能隔 5 km，
 * 隔了就是分段断裂。切段后每段内部照常采样，段与段之间不累计高程差。
 */
const BREAK_M = 5_000;

function splitByGaps(track: [number, number][]): [number, number][][] {
  const runs: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (let i = 0; i < track.length; i++) {
    if (i > 0 && haversine(track[i - 1], track[i]) > BREAK_M) {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
    }
    cur.push(track[i]);
  }
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

/**
 * 带阈值的爬升/下降累加。
 *
 * ── 为什么不能直接累加 ──
 * DEM 是采样出来的，不是真值。30 m 分辨率的 SRTM 在每个格点上有几米的误差，
 * 沿着一条线走 30 km，把这些误差的绝对值加起来能凭空多出 500–1000 m 爬升。
 * 那看起来像"我算出来了"，实际是把噪声当成了山。
 *
 * ── 做法 ──
 * 维护两个待定值 `up` / `down`：海拔往上走就加进 `up` 并把 `down` 清零，
 * 往下走就加进 `down` 并把 `up` 清零 —— 也就是说**一次连续上升**才算数。
 * 只有当累计上升/下降超过 NOISE_M 时才落账，并把这个点当作新的基准。
 * 这个阈值的含义是："小于 10 m 的起伏我不承认它是爬升"。
 *
 * 校准记录（阈值 10 m / 间隔 100 m，与官方值对比）写在 README 的「数据方法」一节。
 */
function filterGain(ele: number[]): { ascent: number; descent: number } {
  let ascent = 0;
  let descent = 0;
  if (ele.length === 0) return { ascent, descent };
  let ref = ele[0];
  let up = 0;
  let down = 0;
  for (let i = 1; i < ele.length; i++) {
    const d = ele[i] - ele[i - 1];
    if (d > 0) {
      up += d;
      down = 0;
    } else if (d < 0) {
      down -= d;
      up = 0;
    }
    if (up >= NOISE_M) {
      ascent += up;
      ref = ele[i];
      up = 0;
    } else if (down >= NOISE_M) {
      descent += down;
      ref = ele[i];
      down = 0;
    }
  }
  void ref;
  return { ascent: Math.round(ascent), descent: Math.round(descent) };
}

/**
 * 用「天数 × 合理日行里程」反推这条路线的里程应该落在什么区间。
 *
 * ── 为什么必须有这道闸 ──
 * 几何可能只采到整条线的一小段，而且**画出来是一条完整的线**，看不出来。
 * 实测：`camino-primitivo` 的轨迹只有 58.4 km，而这条朝圣线总长约 320 km ——
 * 当时 bbox 只盖住 Oviedo→Tino 一段，后面的 Santiago 在框外，
 * 采集器老老实实地拼出了它看得到的那一段。如果照这个数填 `distanceKm`，
 * 卡片会写「58.4 km / 12–15 天」，等于告诉用户一天走 4 公里。
 *
 * 判据用宽区间：日行 6–45 km 都算可能（朝圣线慢、技术线也慢）。
 * 超出这个区间说明几何不完整，而不是说明这条线特别短/特别长。
 * 返回 null 表示「没法判断」（没有天数信息），此时照常采用。
 */
function plausibleDistanceBand(daysMin: number | null, daysMax: number | null): [number, number] | null {
  if (daysMin === null && daysMax === null) return null;
  const lo = (daysMin ?? daysMax ?? 1) * 6;
  const hi = (daysMax ?? daysMin ?? 1) * 45;
  return [lo, hi];
}

/* ───────────────────────────  DEM  ─────────────────────────── */

function cachePath(key: string): string {
  const h = crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
  return path.join(CACHE, `${h}.json`);
}

function readCache(key: string): number[] | null {
  try {
    const raw = fs.readFileSync(cachePath(key), "utf8");
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? (arr as number[]) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, ele: number[]): void {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(cachePath(key), JSON.stringify(ele));
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 取 DEM 高程。
 *
 * 优先 Open-Meteo 的 Copernicus DEM（一次 100 点、无每秒限流），
 * 撞到额度上限时整轮切到 opentopodata 的 SRTM/ASTER（1 请求/秒，要慢但总量够）。
 * 两套都用同一份磁盘缓存 —— 中断后重跑不会重复取。
 */
let copernicusDead = false;

async function fetchDem(points: [number, number][]): Promise<number[]> {
  const out: number[] = [];
  const CHUNK = 100;

  for (let i = 0; i < points.length; i += CHUNK) {
    const chunk = points.slice(i, i + CHUNK);
    const key = `dem:${chunk.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join("|")}`;
    const cached = readCache(key);
    if (cached && cached.length === chunk.length) {
      out.push(...cached);
      continue;
    }

    let ele: number[] | null = null;
    if (!copernicusDead) {
      ele = await tryOpenMeteo(chunk);
    }
    if (ele === null) {
      ele = await tryOpentopodata(chunk);
    }
    if (ele === null) throw new Error(`DEM 取不到（已试过 Open-Meteo 与 opentopodata）`);
    writeCache(key, ele);
    out.push(...ele);
    if (copernicusDead) await sleep(1_100);
  }
  return out;
}

async function tryOpenMeteo(chunk: [number, number][]): Promise<number[] | null> {
  const lat = chunk.map((p) => p[0].toFixed(5)).join(",");
  const lon = chunk.map((p) => p[1].toFixed(5)).join(",");
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const raw = execFileSync("curl", ["-s", "--max-time", "40", url], {
        encoding: "utf8",
        maxBuffer: 8 << 20,
      });
      const json = JSON.parse(raw) as { elevation?: (number | null)[]; reason?: string };
      if (json.reason && /limit/i.test(json.reason)) {
        console.log(`      · Open-Meteo 额度用尽（${json.reason}），整轮改用 opentopodata`);
        copernicusDead = true;
        return null;
      }
      if (!Array.isArray(json.elevation)) throw new Error("返回里没有 elevation");
      if (json.elevation.some((e) => e === null || !Number.isFinite(e))) {
        throw new Error("有 null 高程");
      }
      return json.elevation as number[];
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/额度/.test(msg)) return null;
      if (attempt === 2) {
        console.log(`      · Open-Meteo 失败（${msg.slice(0, 60)}），改用 opentopodata`);
        return null;
      }
      await sleep(2_000);
    }
  }
  return null;
}

async function tryOpentopodata(chunk: [number, number][]): Promise<number[] | null> {
  const locs = chunk.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join("|");
  for (const dataset of ["srtm30m", "aster30m"] as const) {
    const url = `https://api.opentopodata.org/v1/${dataset}?locations=${encodeURIComponent(locs)}`;
    try {
      const raw = execFileSync("curl", ["-s", "--max-time", "60", url], {
        encoding: "utf8",
        maxBuffer: 8 << 20,
      });
      const json = JSON.parse(raw) as {
        results?: { elevation: number | null }[];
        error?: string;
        status?: string;
      };
      if (json.error) {
        console.log(`      · opentopodata ${dataset}: ${json.error}`);
        continue;
      }
      const arr = (json.results ?? []).map((r) => r.elevation);
      if (arr.length !== chunk.length) continue;
      // SRTM 只覆盖 56°S–60°N（冰岛就出界），空值换下一个数据集
      if (arr.some((e) => e === null || !Number.isFinite(e))) continue;
      return arr as number[];
    } catch (e) {
      console.log(`      · opentopodata ${dataset} 失败：${e instanceof Error ? e.message.slice(0, 50) : e}`);
    }
  }
  return null;
}

/* ───────────────────────────  主流程  ─────────────────────────── */

interface Outcome {
  id: string;
  distanceKm: number | null;
  ascent: number | null;
  descent: number | null;
  maxAlt: number | null;
  samples: number;
  rejected?: string;
}

async function deriveOne(id: string): Promise<Outcome | null> {
  const file = path.join(ROUTES, `${id}.json`);
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, any>;
  const g = raw.geometry ?? {};
  if (!TRUSTED.has(g.quality)) return null;

  const track = (g.track ?? []) as [number, number][];
  if (track.length < 2) return null;

  // ① 里程：沿未抽稀折线的累计（`elevation` 最后一点的 km）
  const elevation = (g.elevation ?? []) as { km: number; altM: number }[];
  const distKm =
    elevation.length > 0 ? Math.round(elevation[elevation.length - 1].km * 10) / 10 : null;

  /*
   * 几何完整性闸门。
   *
   * 判据分两种，优先用更可靠的那个：
   * ① 路线已经声明了里程 → 直接比比例，落在 0.6–1.6 之外就是几何不对；
   * ② 没有声明里程 → 用「天数 × 合理日行里程」反推区间。
   *
   * 用声明里程做判据比用天数强得多：Kilimanjaro 的 41.4 km 对 7 天是
   * 5.9 km/天，天数的宽区间会放过它（高原上这完全可能），
   * 而它和声明的 62 km 比例是 0.67 —— 说明轨迹只覆盖了大半，可接受。
   */
  const claimedKm = typeof raw.intensity?.distanceKm === "number" ? raw.intensity.distanceKm : null;
  const band = plausibleDistanceBand(
    raw.intensity?.daysMin ?? null,
    raw.intensity?.daysMax ?? null,
  );
  const ratioBad =
    distKm !== null && claimedKm !== null && claimedKm > 0
      ? distKm / claimedKm < 0.6 || distKm / claimedKm > 1.6
      : false;
  const bandBad =
    distKm !== null && claimedKm === null && band !== null && (distKm < band[0] || distKm > band[1]);
  if (ratioBad || bandBad) {
    const why =
      claimedKm !== null
        ? `与声明里程 ${Math.round(claimedKm)} km 差得多（比例 ${(distKm! / claimedKm).toFixed(2)}）`
        : `与 ${raw.intensity?.daysMin}–${raw.intensity?.daysMax} 天不符（合理区间 ${Math.round(band![0])}–${Math.round(band![1])} km）`;
    void why;
    return {
      id,
      distanceKm: null,
      ascent: null,
      descent: null,
      maxAlt: null,
      samples: 0,
      rejected: `几何只有 ${distKm} km，${why}，判定为几何不完整，不派生`,
    };
  }

  const needAscent = raw.intensity?.totalAscentM == null || FORCE;
  /**
   * 下降与爬升必须**同源**。
   *
   * 如果爬升是来源公布的（比如第三方给的 11,000 m），而下降是我们从几何派生的
   * （14,222 m），两个数会并排显示在同一个 KPI 卡里 —— 一条环线下降多于上升，
   * 读者只会得出「这站算错了」。宁可留空。
   * 所以：只有爬升也是派生的（或原本为空）时，才一起派生下降。
   */
  const needDescent =
    (raw.intensity?.totalDescentM == null || FORCE) &&
    (raw.intensity?.totalAscentM == null || FORCE);
  const needMax = raw.intensity?.maxAltitudeM == null || FORCE;

  let ascent: number | null = null;
  let descent: number | null = null;
  let maxAlt: number | null = null;
  let samples = 0;

  if (needAscent || needDescent || needMax) {
    const runs = splitByGaps(track);
    let asc = 0;
    let desc = 0;
    let demMax = -Infinity;
    for (const run of runs) {
      const pts = resample(run, SAMPLE_M);
      samples += pts.length;
      const ele = await fetchDem(pts);
      // 每段单独滤波：段与段之间不累计高程差
      const gain = filterGain(ele);
      asc += gain.ascent;
      desc += gain.descent;
      demMax = Math.max(demMax, ...ele);
    }
    if (needAscent) ascent = asc;
    if (needDescent) descent = desc;
    if (needMax) {
      const trackMax = elevation.reduce((m, e) => Math.max(m, e.altM), -Infinity);
      maxAlt = Math.round(Math.max(demMax, Number.isFinite(trackMax) ? trackMax : -Infinity));
    }
  }

  const out: Outcome = { id, distanceKm: distKm, ascent, descent, maxAlt, samples };

  if (WRITE) {
    const intensity = (raw.intensity ??= {});
    const notes: string[] = [];
    if (distKm !== null && (intensity.distanceKm == null || FORCE)) {
      intensity.distanceKm = distKm;
      notes.push("里程");
    }
    if (ascent !== null) {
      intensity.totalAscentM = ascent;
      notes.push("累计爬升");
    }
    if (descent !== null) {
      intensity.totalDescentM = descent;
      notes.push("累计下降");
    }
    if (maxAlt !== null) {
      intensity.maxAltitudeM = maxAlt;
      notes.push("最高海拔");
    }

    if (notes.length > 0) {
      const prov = (raw.provenance ??= {});
      const fc = (prov.fieldConfidence ??= {});
      // 由几何派生，不是来源公布的数字 —— 一律标低置信，让人知道该复核
      if (notes.includes("里程")) fc["intensity.distanceKm"] = "low";
      if (notes.includes("累计爬升")) fc["intensity.totalAscentM"] = "low";
      if (notes.includes("累计下降")) fc["intensity.totalDescentM"] = "low";
      if (notes.includes("最高海拔")) fc["intensity.maxAltitudeM"] = "low";

      const method = `里程、爬升与最高海拔由几何派生：沿轨迹每 ${SAMPLE_M} m 取一次 DEM 高程，累计爬升按 ${NOISE_M} m 阈值滤波（滤掉 DEM 噪声，避免把误差当成山），最高海拔取 DEM 与已有高程采样的较大值。不是来源公布的数字，属估算。`;
      const prev = typeof prov.reviewSummary === "string" ? prov.reviewSummary : "";
      if (!prev.includes("由几何派生")) {
        prov.reviewSummary = prev ? `${prev} ${method}` : method;
      }
      if (typeof g.note === "string" && !g.note.includes("100 m")) {
        g.note = `${g.note}（里程/爬升/最高海拔由 DEM 沿轨迹 100 m 重采样派生）`;
      }
      fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
    }
  }

  return out;
}

async function main(): Promise<void> {
  const all = fs
    .readdirSync(ROUTES)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .sort();
  const ids = ONLY.length > 0 ? all.filter((id) => ONLY.includes(id)) : all;

  console.log(`\n  ${WRITE ? "写入" : "试算"}模式 · 采样 ${SAMPLE_M} m · 噪声阈值 ${NOISE_M} m\n`);
  let done = 0;
  let skipped = 0;
  for (const id of ids) {
    process.stdout.write(`  ${id.padEnd(34)}`);
    try {
      const r = await deriveOne(id);
      if (r === null) {
        console.log("跳过（几何不是沿真实路网画的）");
        skipped += 1;
        continue;
      }
      if (r.rejected) {
        console.log(`✗ ${r.rejected}`);
        continue;
      }
      done += 1;
      const parts = [
        r.distanceKm !== null ? `${r.distanceKm} km` : "—",
        r.ascent !== null ? `↑${r.ascent}` : "—",
        r.descent !== null ? `↓${r.descent}` : "—",
        r.maxAlt !== null ? `峰${r.maxAlt}` : "—",
      ];
      console.log(`${parts.join("  ").padEnd(40)} ${r.samples} 点`);
    } catch (e) {
      console.log(`✗ ${e instanceof Error ? e.message.slice(0, 70) : e}`);
    }
  }
  console.log(`\n  完成 ${done} 条 · 跳过 ${skipped} 条\n`);
}

await main();
