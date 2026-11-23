/**
 * scripts/lib/dem.ts —— 取 DEM 高程的公共实现。
 *
 * `derive-metrics.ts` 与 `import-gpx.ts` 都要沿轨迹取高程，
 * 所以放在这里一份，避免两个脚本各自演化出不同的降级链。
 *
 * 数据源顺序：
 *   1. Open-Meteo 的 Copernicus DEM（一次 100 点，无每秒限流）
 *   2. opentopodata 的 SRTM 30m（1 请求/秒）
 *   3. opentopodata 的 ASTER 30m（SRTM 只覆盖 56°S–60°N，冰岛会出界）
 *
 * 命中额度上限时整轮切到备选源，不逐条重试 —— 之前逐条重试导致采 5 条线
 * 光等待就花了二十分钟。
 *
 * 磁盘缓存按坐标串哈希，中断后重跑不会重复请求。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const CACHE = path.join(path.resolve(import.meta.dirname, "..", ".."), ".cache", "dem-resample");

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function cachePath(key: string): string {
  const h = crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
  return path.join(CACHE, `${h}.json`);
}

function readCache(key: string): number[] | null {
  try {
    const arr = JSON.parse(fs.readFileSync(cachePath(key), "utf8")) as unknown;
    return Array.isArray(arr) ? (arr as number[]) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, ele: number[]): void {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(cachePath(key), JSON.stringify(ele));
}

let copernicusDead = false;
let lastCallAt = 0;

/** 取一批点的 DEM 高程（顺序与入参一致）。失败抛错，不返回空数组糊弄。 */
export async function fetchDem(points: [number, number][]): Promise<number[]> {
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
    if (!copernicusDead) ele = await tryOpenMeteo(chunk);
    if (ele === null) {
      // opentopodata 公共实例限 1 请求/秒
      const wait = 1_100 - (Date.now() - lastCallAt);
      if (wait > 0) await sleep(wait);
      ele = await tryOpentopodata(chunk);
      lastCallAt = Date.now();
    }
    if (ele === null) throw new Error("DEM 取不到（已试过 Open-Meteo 与 opentopodata）");

    writeCache(key, ele);
    out.push(...ele);
  }
  return out;
}

const CURL_ENV = {
  ...process.env,
  http_proxy: "",
  https_proxy: "",
  all_proxy: "",
  HTTP_PROXY: "",
  HTTPS_PROXY: "",
  ALL_PROXY: "",
  NODE_USE_ENV_PROXY: "",
};

async function tryOpenMeteo(chunk: [number, number][]): Promise<number[] | null> {
  const lat = chunk.map((p) => p[0].toFixed(5)).join(",");
  const lon = chunk.map((p) => p[1].toFixed(5)).join(",");
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const raw = execFileSync("curl", ["-s", "--max-time", "40", url], {
        encoding: "utf8",
        maxBuffer: 8 << 20,
        env: CURL_ENV,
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
        env: CURL_ENV,
      });
      const json = JSON.parse(raw) as {
        results?: { elevation: number | null }[];
        error?: string;
      };
      if (json.error) {
        console.log(`      · opentopodata ${dataset}: ${json.error}`);
        continue;
      }
      const arr = (json.results ?? []).map((r) => r.elevation);
      if (arr.length !== chunk.length) continue;
      if (arr.some((e) => e === null || !Number.isFinite(e))) continue;
      return arr as number[];
    } catch (e) {
      console.log(`      · opentopodata ${dataset} 失败：${e instanceof Error ? e.message.slice(0, 50) : e}`);
    }
  }
  return null;
}
