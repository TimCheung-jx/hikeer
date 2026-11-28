/**
 * 把调研产出的「知识层」合并进 data/routes/<id>.json。
 *
 * 分工：
 *   - 调研 JSON（research/*.json）= 事实 + 出处，字段是研究口径（permits / currentStatus / …）
 *   - 知识层（research/knowledge/*.json）= 本项目 schema 口径的非几何字段，人工审定
 *   - 几何（geometry）= scripts/collect-geometry.ts 负责，本脚本**绝不触碰**
 *
 * 为什么要分两步：几何是机器采集的，知识是人工判读的。
 * 混在一起写，一次采集失败就会把已经写好的知识层冲掉；反之亦然。
 * 所以这里只做一次「非几何字段的浅层替换」，geometry 原样保留。
 *
 * 用法：
 *   pnpm tsx scripts/apply-knowledge.ts                # 全部
 *   pnpm tsx scripts/apply-knowledge.ts <id> [...]     # 指定
 *   pnpm tsx scripts/apply-knowledge.ts --check        # 只校验不写
 *   pnpm tsx scripts/apply-knowledge.ts --create       # 路线文件不存在时新建（见下）
 *
 * ── --create 为什么要存在 ──
 * 加一条新线的顺序本来是「骨架 → 采几何 → 合知识」，但几何采集要排长队、
 * 失败还要重试，而知识层这时候早就研究好了。为了让两件事能并行，
 * 允许先合知识层建出文件（几何留默认空值），之后再补采集。
 * 代价是中途这批路线的 geometry.quality 是 "none"，`pnpm check:data` 会拒，
 * 所以**必须**在提交前把几何补齐。
 *
 * 为防止 --create 造出残缺路线，patch 必须自带 identity 字段，
 * 否则一个只含 "intensity.maxAltitudeM" 的补丁会在仓库里生成一条空路线。
 */

/**
 * 逐层合并而不是整块替换。
 *
 * 为什么必须逐层：知识层草稿只带了它关心的分支（比如 `trail.summary`），
 * 浅合并 `{...route, ...patch}` 会把整个 `trail` 对象换掉，
 * 于是 `trail.type` 这种「草稿不管、但 schema 必填」的字段就被抹成 undefined，
 * 报出来的却是一句莫名其妙的 `trail.type: Invalid option`。
 * 数组和标量仍然整体替换 —— 那是内容，不该被拼起来。
 */
function mergeDeep(base: unknown, patch: unknown): unknown {
  if (Array.isArray(patch)) return patch;
  if (patch === null || typeof patch !== "object") return patch;
  const b = base !== null && typeof base === "object" && !Array.isArray(base) ? (base as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { ...b };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    out[k] = mergeDeep(b[k], v);
  }
  return out;
}

import fs from "node:fs";
import path from "node:path";
import { RouteSchema, type Route } from "../src/lib/schema.js";

const ROOT = process.cwd();
const PATCH_DIR = path.join(ROOT, "research", "knowledge");
const ROUTES_DIR = path.join(ROOT, "data", "routes");

/** 知识层里允许出现的键。geometry 明确排除——它只能由采集脚本写。 */
const ALLOWED = new Set([
  "id",
  "name",
  "aliases",
  "location",
  "trail",
  "intensity",
  "altitudeProfile",
  "season",
  "permit",
  "windows",
  "access",
  "logistics",
  "safety",
  "experience",
  "provenance",
]);

const ARGS = process.argv.slice(2);
const CHECK = ARGS.includes("--check");
const CREATE = ARGS.includes("--create");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

/** 新建路线时 patch 必须自带的字段：没有它们就不是一条路线，只是一个补丁 */
const IDENTITY = ["id", "name", "location", "trail", "intensity"];

/** 新建路线时的默认几何 —— 真正的轨迹由 collect-geometry.ts 之后覆盖 */
function emptyGeometry(): Route["geometry"] {
  return {
    quality: "none",
    track: [],
    waypoints: [],
    elevation: [],
    attribution: null,
    osmIds: [],
    sources: [],
    note: "几何尚未采集。",
    // terrain 是 nullable 的；给一个 nx/ny = 0 的空网格会被 TerrainSchema 拒（必须是正整数）
    terrain: null,
    lengthKm: null,
    rawLengthKm: null,
    profileKm: null,
    coverage: null,
    profileQuality: null,
    profileMaxAltM: null,
    profileConsistent: null,
    breaks: null,
  };
}

function fail(msg: string): never {
  console.error(`  ✗ ${msg}`);
  process.exit(1);
}

function main() {
  if (!fs.existsSync(PATCH_DIR)) fail(`知识层目录不存在：${PATCH_DIR}`);
  const files = fs
    .readdirSync(PATCH_DIR)
    .filter((f) => f.endsWith(".json"))
    .filter((f) => (ONLY.length ? ONLY.includes(f.replace(/\.json$/, "")) : true));

  if (files.length === 0) fail("没有匹配的知识层文件");

  let ok = 0;
  for (const f of files) {
    const patchPath = path.join(PATCH_DIR, f);
    const patch = JSON.parse(fs.readFileSync(patchPath, "utf8")) as Record<string, unknown>;
    const id = patch.id as string;

    // 1. 拦住越权写 geometry —— 这类错误一旦放过，机器采集的轨迹会被人工内容覆盖
    for (const key of Object.keys(patch)) {
      if (!ALLOWED.has(key)) fail(`${f}: 不允许的键 "${key}"（geometry 只能由 collect-geometry 写）`);
    }

    const routePath = path.join(ROUTES_DIR, `${id}.json`);
    const exists = fs.existsSync(routePath);
    if (!exists && !CREATE) fail(`${f}: 找不到 ${routePath}（要新建请加 --create）`);

    let route: Route;
    if (exists) {
      route = JSON.parse(fs.readFileSync(routePath, "utf8")) as Route;
    } else {
      const missing = IDENTITY.filter((k) => patch[k] === undefined);
      if (missing.length > 0) {
        fail(`${f}: --create 需要 patch 自带 ${missing.join(" / ")}，否则会造出一条残缺路线`);
      }
      route = { geometry: emptyGeometry() } as Route;
      console.log(`  ＋ ${id} 新建（几何待采集）`);
    }

    // 2. 合并：知识层覆盖非几何字段，geometry 原样保留
    const merged = mergeDeep(route, patch) as Route;
    merged.geometry = route.geometry; // 几何只由采集脚本负责，这里原样保留

    // 3. 用正式 schema 校验 —— 宁可在这里失败，也不要把坏数据写进仓库
    const parsed = RouteSchema.safeParse(merged);
    if (!parsed.success) {
      console.error(`  ✗ ${id} 未通过 schema 校验：`);
      for (const issue of parsed.error.issues.slice(0, 12)) {
        console.error(`      ${issue.path.join(".") || "(root)"}: ${issue.message}`);
      }
      process.exitCode = 1;
      continue;
    }

    const geo = route.geometry;
    const geoNote =
      geo.quality === "none"
        ? "几何尚未采集"
        : `${geo.quality} · ${geo.track.length} 点 · ${geo.elevation.length} 段高程`;

    if (!CHECK) {
      fs.writeFileSync(routePath, JSON.stringify(parsed.data, null, 2) + "\n");
    }
    console.log(`  ✓ ${id.padEnd(30)} ${geoNote}${CHECK ? "（仅校验）" : ""}`);
    ok += 1;
  }

  console.log(`\n${CHECK ? "校验" : "合并"}完成：${ok}/${files.length} 条\n`);
}

main();
