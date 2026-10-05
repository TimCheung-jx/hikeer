/**
 * 摄取管线
 * =======
 *
 *   data/routes/*.json  ──zod 校验──▶  data/hikeer.db
 *
 * 三条硬性约定：
 *
 *  1. **任何一条路线校验失败，就整体中止，一个字都不写库。**
 *     宁可这次没有新数据，也不要库里混进半真半假的数据——
 *     这个产品的全部价值建立在"库里每一条都是可核实的"之上。
 *
 *  2. **全量替换，一个事务。** 库是可重建的索引，不需要增量同步。
 *     所以永远不会有"半新半旧"的中间状态。
 *
 *  3. **缺失字段不填补。** null 就是 null，一路带到界面上的「未核实」。
 *     这一步是防线：任何试图"顺手补个默认值"的改动都是对这个产品的破坏。
 *
 * 用法：pnpm ingest
 */

import fs from "node:fs";
import path from "node:path";

import {
  DDL,
  DB_PATH,
  INSERT_ROUTE_SQL,
  ROUTES_DIR,
  ROUTE_COLUMNS,
  openWritable,
  toRow,
} from "../src/lib/db";
import { RouteSchema, type Route } from "../src/lib/schema";

/* ────────────────────────  列定义  ──────────────────────── */

/** 顺序即 INSERT 的占位符顺序，只在这里定义一次，避免两边错位。 */


/* ────────────────────────  输出  ──────────────────────── */

/**
 * 命令行开关：
 *   pnpm ingest                       校验 + 写库
 *   pnpm check:data                   只校验，不碰库
 *   pnpm check:data kailash-kora      只校验指定 id 的文件
 *
 * 只校验模式的存在意义：多个采集任务并行时，大家可以各自自查格式，
 * 又不会互相争抢数据库的写锁。
 */
const ARGS = process.argv.slice(2);
const CHECK_ONLY = ARGS.includes("--check");
const ONLY_IDS = ARGS.filter((a) => !a.startsWith("--"));

const c = {
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
};

function die(msg: string): never {
  console.error(`\n${c.red("✗ 摄取中止")}  ${msg}\n`);
  process.exit(1);
}

/**
 * 等宽对齐。中文字符占 2 列，所以不能用 String.prototype.padEnd
 * （它按字符数算，中文会错位）。
 */
function pad(s: string, width: number): string {
  let w = 0;
  for (const ch of s) w += /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 2 : 1;
  return s + " ".repeat(Math.max(0, width - w));
}

/* ────────────────────────  主流程  ──────────────────────── */

function main() {
  console.log(c.bold("\nhikeer · 摄取管线\n"));

  if (!fs.existsSync(ROUTES_DIR)) {
    die(`找不到数据目录：${ROUTES_DIR}`);
  }

  let files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  if (ONLY_IDS.length > 0) {
    const wanted = new Set(ONLY_IDS.map((id) => `${id}.json`));
    const missing = ONLY_IDS.filter((id) => !files.includes(`${id}.json`));
    if (missing.length > 0) {
      die(`找不到这些文件：${missing.map((m) => `${m}.json`).join(", ")}`);
    }
    files = files.filter((f) => wanted.has(f));
  }

  if (files.length === 0) {
    die(`${ROUTES_DIR} 下没有任何 .json 文件`);
  }

  console.log(c.dim(`数据源  ${ROUTES_DIR}`));
  console.log(c.dim(`目标库  ${DB_PATH}`));
  console.log(c.dim(`文件数  ${files.length}\n`));

  /* ── 1. 逐文件校验，收集全部错误后再决定是否中止 ── */
  const valid: Route[] = [];
  const errors: string[] = [];
  const seenIds = new Map<string, string>();

  for (const file of files) {
    const full = path.join(ROUTES_DIR, file);

    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(full, "utf8"));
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

    valid.push(route);
  }

  if (errors.length > 0) {
    console.error(c.red(`✗ ${errors.length} 个文件未通过校验：\n`));
    for (const e of errors) console.error(`  ${e}\n`);
    console.error(
      c.yellow("  库未被改动。修好上述问题后重新运行 pnpm ingest。\n"),
    );
    process.exit(1);
  }

  /* ── 1.5 只校验模式：到此为止，不碰数据库 ── */
  if (CHECK_ONLY) {
    console.log(c.green(`✓ ${valid.length} 个文件校验通过（未写库）\n`));
    for (const r of valid) {
      console.log(
        "  " +
          pad(r.name, 22) +
          c.dim(
            `${r.id}  ·  ${r.provenance.sources.length} 条来源  ·  可信度 ${r.provenance.confidence}`,
          ),
      );
    }
    console.log("");
    return;
  }

  /* ── 2. 全量替换，单事务 ── */
  const db = openWritable();
  db.exec(DDL);

  try {
    db.exec("BEGIN");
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

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    die(`写库失败，已回滚：${(e as Error).message}`);
  } finally {
    db.close();
  }

  /* ── 3. 报告 ── */
  console.log(c.green(`✓ ${valid.length} 条路线已写入\n`));

  console.log(
    c.dim(
      "  " +
        pad("路线", 22) +
        pad("地区", 10) +
        pad("天数", 8) +
        pad("海拔", 9) +
        pad("状态", 12) +
        pad("可信度", 8) +
        "缺口",
    ),
  );

  for (const r of valid) {
    const days =
      r.intensity.daysMin && r.intensity.daysMax
        ? `${r.intensity.daysMin}-${r.intensity.daysMax}天`
        : "—";
    const alt = r.intensity.maxAltitudeM ? `${r.intensity.maxAltitudeM}m` : "—";

    // 统计关键字段里有多少是 null —— 这个数字越小越好，但绝不假装是 0
    const gaps: string[] = [];
    if (r.intensity.maxAltitudeM === null) gaps.push("海拔");
    if (r.intensity.distanceKm === null) gaps.push("里程");
    if (r.intensity.difficulty === null) gaps.push("难度");
    if (r.season.bestMonths.length === 0) gaps.push("窗口期");
    if (r.permit.required === null) gaps.push("许可");
    if (r.altitudeProfile.length === 0) gaps.push("海拔剖面");

    console.log(
      "  " +
        pad(r.name, 22) +
        pad(r.location.regionGroup, 10) +
        pad(days, 8) +
        pad(alt, 9) +
        statusCell(r.permit.status) +
        pad(r.provenance.confidence, 8) +
        (gaps.length ? c.yellow(gaps.join(" ")) : c.green("完整")),
    );
  }

  /* 单独把"现在去不了"的线路再点一次名 —— 这是入库时最该被看见的一行 */
  const blocked = valid.filter((r) => r.permit.status !== null && r.permit.status !== "open");
  if (blocked.length > 0) {
    console.log("");
    console.log(c.bold(`  ⚠ ${blocked.length} 条路线当前不是「正常开放」：`));
    for (const r of blocked) {
      const label = STATUS_TEXT[r.permit.status!] ?? r.permit.status!;
      console.log(`     ${c.red(label)}  ${r.name}`);
    }
    console.log(
      c.dim("     准入状态会过期。卡片与详情页都会显示核实时间，出发前请再查一次官方公告。"),
    );
  }

  console.log("");
}

/* ────────────────────────  状态列  ──────────────────────── */

const STATUS_TEXT: Record<string, string> = {
  open: "开放",
  seasonal_closed: "季节封山",
  temp_closed: "临时闭园",
  managed: "行政管控",
  forbidden: "禁止进入",
};

/**
 * 状态列。先补齐宽度再上色 —— ANSI 转义码会被 pad 计入长度，先染色必然错位。
 * 配色与卡片一致：只有 open 是绿，季节封山是琥珀，"现在去不了"的才是红。
 */
function statusCell(status: string | null): string {
  const text = status === null ? "未核实" : (STATUS_TEXT[status] ?? status);
  const padded = pad(text, 12);
  if (status === null) return c.dim(padded);
  if (status === "open") return c.green(padded);
  if (status === "seasonal_closed") return c.yellow(padded);
  return c.red(padded);
}

main();
