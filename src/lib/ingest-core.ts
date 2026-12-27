/**
 * 摄取核心
 * ========
 *
 * `data/routes/*.json` → zod 校验 → `data/hikeer.db`
 *
 * 这里只放**逻辑**，不放终端输出。两个调用方：
 *
 *   · `scripts/ingest.ts`            —— 命令行，负责好看的报告与退出码
 *   · `src/lib/freshness.ts`         —— 运行时自动保鲜，负责"源数据变了就重建"
 *
 * 之所以要抽出来而不是复制一份：摄取是这个产品唯一的写库路径，
 * 它的三条硬性约定（校验不过整体中止 / 全量替换单事务 / 缺失字段不填补）
 * 必须只有一处实现。抄两遍的话，早晚会出现"命令行是安全的、自动刷新是危险的"。
 *
 * ⚠ 三条硬性约定（与原来完全一致，不要改）：
 *
 *  1. **任何一条路线校验失败，就整体中止，一个字都不写库。**
 *  2. **全量替换，一个事务。** 永远没有"半新半旧"的中间状态。
 *  3. **缺失字段不填补。** null 就是 null，一路带到界面的「未核实」。
 */

import fs from "node:fs";
import path from "node:path";

import {
  DDL,
  DB_PATH,
  INSERT_ROUTE_SQL,
  ROUTES_DIR,
  ROUTE_COLUMNS,
  getMeta,
  openWritable,
  toRow,
} from "./db";
import { deriveGeometryMetrics } from "./geometry-metrics";
import { RouteSchema, type Route } from "./schema";

/** 索引里记录的"这份索引是从哪一版源数据构建的" */
export const META_SOURCE_MTIME = "source_max_mtime";
export const META_SOURCE_COUNT = "source_file_count";

/* ────────────────────────  源数据快照  ──────────────────────── */

export interface SourceSnapshot {
  fileCount: number;
  /** 所有 .json 里最新的修改时间（毫秒时间戳，取整） */
  maxMtimeMs: number;
}

/**
 * 源数据的"指纹"：文件数 + 最新修改时间。
 *
 * 两个都要，缺一不可：
 *   · 只看 mtime 会漏掉「删掉一个文件」——文件数变了但最新 mtime 可能没变
 *   · 只看文件数会漏掉「改一个文件」
 */
export function sourceSnapshot(): SourceSnapshot {
  if (!fs.existsSync(/* turbopackIgnore: true */ ROUTES_DIR)) {
    return { fileCount: 0, maxMtimeMs: 0 };
  }
  const names = fs
    .readdirSync(/* turbopackIgnore: true */ ROUTES_DIR)
    .filter((f) => f.endsWith(".json"));

  let maxMtimeMs = 0;
  for (const n of names) {
    try {
      const st = fs.statSync(/* turbopackIgnore: true */ path.join(ROUTES_DIR, n));
      if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
    } catch {
      // 读取期间文件被删/改名：忽略，下次快照会反映出来
    }
  }
  return { fileCount: names.length, maxMtimeMs: Math.floor(maxMtimeMs) };
}

/** 索引里记录的源数据快照。库不存在或从未用新版 ingest 写过 → null。 */
export function readIndexSnapshot(): SourceSnapshot | null {
  const mtime = getMeta(META_SOURCE_MTIME);
  const count = getMeta(META_SOURCE_COUNT);
  if (mtime === null || count === null) return null;
  const maxMtimeMs = Number(mtime);
  const fileCount = Number(count);
  if (!Number.isFinite(maxMtimeMs) || !Number.isFinite(fileCount)) return null;
  return { maxMtimeMs, fileCount };
}

export interface StalenessCheck {
  stale: boolean;
  /** 给人看的原因，例如「3 个文件 / 最新修改 2 分钟前」 */
  reason: string;
  source: SourceSnapshot;
  indexed: SourceSnapshot | null;
}

/**
 * 索引是否落后于源数据。
 *
 * 注意比较用 `Math.floor(source.maxMtimeMs) > indexed.maxMtimeMs`：
 * mtime 是浮点毫秒，如果存的是 floor 后的值、比的是原始浮点值，
 * 就会永远判为"落后"→ 每次请求都重建一次。这是那种不会报错、
 * 只会让 CPU 莫名其妙跑满的错误。
 */
export function checkStaleness(): StalenessCheck {
  const source = sourceSnapshot();
  const indexed = readIndexSnapshot();

  if (source.fileCount === 0) {
    return { stale: false, reason: "没有源数据文件", source, indexed };
  }
  if (!indexed) {
    return {
      stale: true,
      reason: "索引里没有源数据版本记录（库尚未由当前版 ingest 构建过）",
      source,
      indexed,
    };
  }
  if (indexed.fileCount !== source.fileCount) {
    return {
      stale: true,
      reason: `文件数变化：索引 ${indexed.fileCount} → 现在 ${source.fileCount}`,
      source,
      indexed,
    };
  }
  if (source.maxMtimeMs > indexed.maxMtimeMs) {
    return {
      stale: true,
      reason: `源数据有更新：最新文件修改于 ${new Date(source.maxMtimeMs).toLocaleString("zh-CN")}`,
      source,
      indexed,
    };
  }
  return { stale: false, reason: "索引已是最新", source, indexed };
}

/* ────────────────────────  校验  ──────────────────────── */

export interface ValidationResult {
  valid: Route[];
  /** 每个元素是一段完整的、可直接打印的错误说明 */
  errors: string[];
  /** 不阻断收录、但需要人看一眼的问题（目前只有「几何长度与声明里程/天数对不上」一类） */
  warnings: string[];
  files: string[];
}

export function readAndValidate(onlyIds: string[] = []): ValidationResult {
  if (!fs.existsSync(/* turbopackIgnore: true */ ROUTES_DIR)) {
    throw new Error(`找不到数据目录：${ROUTES_DIR}`);
  }

  let files = fs
    .readdirSync(/* turbopackIgnore: true */ ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  if (onlyIds.length > 0) {
    const wanted = new Set(onlyIds.map((id) => `${id}.json`));
    const missing = onlyIds.filter((id) => !files.includes(`${id}.json`));
    if (missing.length > 0) {
      throw new Error(`找不到这些文件：${missing.map((m) => `${m}.json`).join(", ")}`);
    }
    files = files.filter((f) => wanted.has(f));
  }

  if (files.length === 0) {
    throw new Error(`${ROUTES_DIR} 下没有任何 .json 文件`);
  }

  const valid: Route[] = [];
  const errors: string[] = [];
  /** 不阻断收录、但需要人看一眼的问题。目前只有一类：几何长度与声明里程/天数对不上。 */
  const warnings: string[] = [];
  const seenIds = new Map<string, string>();

  for (const file of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(
        fs.readFileSync(/* turbopackIgnore: true */ path.join(ROUTES_DIR, file), "utf8"),
      );
    } catch (e) {
      errors.push(`${file}\n    JSON 解析失败 — ${(e as Error).message}`);
      continue;
    }

    const result = RouteSchema.safeParse(raw);
    if (!result.success) {
      const issues = result.error.issues
        .map((i) => `    ${i.path.length ? i.path.join(".") : "(根)"}: ${i.message}`)
        .join("\n");
      errors.push(`${file}\n${issues}`);
      continue;
    }

    const route = result.data;

    /*
      ── 收录门槛：没有轨迹/地图的路线不收录（2026-10-27 定的政策）──

      为什么放在校验里而不是写成文档约定：
      这条政策是用户在看"新加的路线为什么没有地图"之后定的 ——
      一个连位置都画不出来的路线，对"能不能去、怎么去"的核心问题没有贡献，
      却会稀释库的可信度。写成硬校验，新路线就**不可能**悄悄溜进来。

      允许的最低标准是 `osm_waypoints`（有地图上的示意线 + 地形剖面），
      仅停用的行程可以不含几何，保留准入公告。
    */
    if (route.permit.itinerarySuspended) {
      const g = route.geometry;
      if (g.quality !== "none" || g.track.length || g.waypoints.length || g.elevation.length || route.altitudeProfile.length) {
        errors.push(`${file} 停用行程不能保留轨迹、航点、剖面或逐日路书`);
        continue;
      }
    } else if (route.geometry.quality === "none") {
      errors.push(
        `${file}\n    没有轨迹/地图的路线不收录（geometry.quality = "none"）。` +
          `\n    先用 pnpm tsx scripts/collect-geometry.ts ${route.id} 采集几何，dry-run 确认后再 --write。`,
      );
      continue;
    }

    /*
      ── 几何完整性告警（不阻断，只提示）──

      为什么会需要这一条：几何可能只采到整条线的一小段，而**画出来是一条完整的线**，
      界面上看不出来。实测有 13 条路线是这样（如 camino-primitivo 只采到 58 km，
      而这条朝圣线约 320 km）—— 地图上是一条线，实际缺了大半。

      判据用「天数 × 合理日行里程」的宽区间（日行 6–45 km 都算可能）：
      算出来的几何长度落在这个区间之外，说明几何不完整，而不是这条线特别短。
      不设为硬错误，因为修它要重新采集几何（很慢），而路线本身的知识层是对的，
      拒收整条路线反而让用户查不到它。
    */
    if (["osm_relation", "osm_routed", "official_gis"].includes(route.geometry.quality)) {
      const elevKm =
        route.geometry.elevation.length > 0
          ? route.geometry.elevation[route.geometry.elevation.length - 1].km
          : null;
      /*
        往返线的「声明里程」通常是往返合计，而轨迹可能只画了单程 ——
        直接比会把所有折返路线误报成几何不完整。
        处理办法：单程、往返两种口径都算合理，只要命中其中一个就不告警。
      */
      const claimedAll = route.intensity.distanceKm;
      const claimedCandidates =
        claimedAll === null
          ? null
          : route.trail.type === "往返"
            ? [claimedAll, claimedAll / 2]
            : [claimedAll];
      const fitsClaim =
        claimedCandidates === null ||
        claimedCandidates.some((c) => elevKm === null || (elevKm >= c * 0.6 && elevKm <= c * 1.6));
      const claimed = claimedAll;

      if (elevKm !== null && claimedCandidates !== null && !fitsClaim) {
        warnings.push(
          `${file}\n    几何长度 ${elevKm.toFixed(1)} km 与声明里程 ${claimed} km 差得多，地图可能不完整。` +
            `\n    复核：pnpm tsx scripts/collect-geometry.ts ${route.id}（dry-run）`,
        );
      } else if (elevKm !== null && claimed === null) {
        const dMin = route.intensity.daysMin;
        const dMax = route.intensity.daysMax;
        if (dMin !== null || dMax !== null) {
          const lo = (dMin ?? dMax ?? 1) * 6;
          const hi = (dMax ?? dMin ?? 1) * 45;
          if (elevKm < lo || elevKm > hi) {
            warnings.push(
              `${file}\n    几何长度 ${elevKm.toFixed(1)} km 与 {@dMin}–{dMax} 天不符（合理区间 ${Math.round(lo)}–${Math.round(hi)} km），地图可能不完整。`.replace(
                "{@dMin}",
                String(dMin ?? dMax),
              ).replace("{dMax}", String(dMax ?? dMin)),
            );
          }
        }
      }
    }

    // 文件名必须等于 id。否则 git 历史、URL、报错信息三处对不上。
    if (path.basename(file, ".json") !== route.id) {
      errors.push(`${file}\n    文件名必须与 id 一致，但 id = "${route.id}"`);
      continue;
    }

    const dup = seenIds.get(route.id);
    if (dup) {
      errors.push(`${file}\n    id "${route.id}" 与 ${dup} 重复`);
      continue;
    }
    seenIds.set(route.id, file);

    /*
      派生几何结论值后再入索引。

      注意：**JSON 文件不被改写**，派生结果只进 `hikeer.db` 的 doc 列。
      权威数据源仍是 data/routes/*.json，删库重建应永远回到同一状态。

      放在这里而不是读取时再算：只有一处实现，页面、CI、GPX 导出拿到的
      都是同一组结论值，不会各自歧义（详见 src/lib/geometry-metrics.ts 文件头）。
    */
    valid.push({
      ...route,
      geometry: deriveGeometryMetrics(route.geometry, route.intensity),
    });
  }

  return { valid, errors, warnings, files };
}

/* ────────────────────────  写库  ──────────────────────── */

/**
 * 全量替换，单事务。**调用方必须先保证 valid 全部通过校验。**
 *
 * 写完之后会记下源数据快照，运行时据此判断"索引还新不新"。
 */
export function writeIndex(valid: Route[], snapshot: SourceSnapshot): void {
  const db = openWritable();
  try {
    db.exec(DDL);
    db.exec("BEGIN");
    try {
      db.exec("DELETE FROM routes");

      const stmt = db.prepare(INSERT_ROUTE_SQL);
      for (const route of valid) {
        const row = toRow(route);
        stmt.run(...(ROUTE_COLUMNS.map((k) => row[k]) as never[]));
      }

      const upsertMeta = db.prepare(
        "INSERT INTO meta (key, value) VALUES (?, ?) " +
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      );
      upsertMeta.run("ingested_at", new Date().toISOString());
      upsertMeta.run("route_count", String(valid.length));
      upsertMeta.run(META_SOURCE_MTIME, String(snapshot.maxMtimeMs));
      upsertMeta.run(META_SOURCE_COUNT, String(snapshot.fileCount));

      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    // 运行时会反复调用这里，必须关连接，否则每次自动刷新泄漏一个句柄
    try {
      db.close();
    } catch {
      /* 已经关了就算了 */
    }
  }
}

/* ────────────────────────  编排  ──────────────────────── */

export interface IngestOutcome {
  ok: boolean;
  written: number;
  /** 校验错误（ok=false 时非空） */
  errors: string[];
  /** 不阻断收录、但需要人看一眼的问题 */
  warnings: string[];
  /** 运行时异常（例如磁盘只读） */
  fatal: string | null;
  /** 校验通过的路线。报告要用，**不要再读一遍盘** */
  routes: Route[];
  snapshot: SourceSnapshot;
  durationMs: number;
}

/**
 * 校验 + 写库。**失败时一个字都不写。**
 *
 * 这是自动保鲜调用的主入口：它必须能在"源数据是坏的"这种情况下
 * 安静地返回失败，让调用方继续用上一次成功的索引 —— 而不是把库删掉。
 */
export function ingestAll(onlyIds: string[] = []): IngestOutcome {
  const t0 = Date.now();
  const snapshot = sourceSnapshot();

  try {
    const { valid, errors, warnings } = readAndValidate(onlyIds);
    if (errors.length > 0) {
      return {
        ok: false,
        written: 0,
        errors,
        warnings,
        fatal: null,
        routes: [],
        snapshot,
        durationMs: Date.now() - t0,
      };
    }
    writeIndex(valid, snapshot);
    return {
      ok: true,
      written: valid.length,
      errors: [],
      warnings,
      fatal: null,
      routes: valid,
      snapshot,
      durationMs: Date.now() - t0,
    };
  } catch (e) {
    return {
      ok: false,
      written: 0,
      errors: [],
      warnings: [],
      fatal: (e as Error).message,
      routes: [],
      snapshot,
      durationMs: Date.now() - t0,
    };
  }
}

export { DB_PATH, ROUTES_DIR };
