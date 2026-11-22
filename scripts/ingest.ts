/**
 * 摄取管线（命令行入口）
 * ======================
 *
 *   data/routes/*.json  ──zod 校验──▶  data/hikeer.db
 *
 * ⚠ **逻辑不在这里。** 校验、写库、全量替换单事务、失败一字不写 ——
 * 全部在 `src/lib/ingest-core.ts`，因为**运行时自动保鲜**也调用同一份。
 *
 * 这个文件只负责两件命令行才需要的事：好看的对齐报告、退出码。
 * 把逻辑留在脚本里会让"自动刷新"不得不复制一份实现，
 * 而那正是这个项目反复吃过的亏（同一份事实抄两遍，早晚不一致）。
 *
 * 用法：
 *   pnpm ingest                    校验 + 写库
 *   pnpm check:data                只校验，不碰库
 *   pnpm check:data kailash-kora   只校验指定 id
 */

import { DB_PATH, ROUTES_DIR, ingestAll, readAndValidate } from "../src/lib/ingest-core";

/* ────────────────────────  输出小工具  ──────────────────────── */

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
  console.log(c.dim(`数据源  ${ROUTES_DIR}`));
  console.log(c.dim(`目标库  ${DB_PATH}\n`));

  /* ── 只校验模式：不碰数据库 ── */
  if (CHECK_ONLY) {
    let result;
    try {
      result = readAndValidate(ONLY_IDS);
    } catch (e) {
      die((e as Error).message);
    }

    for (const w of result.warnings) console.warn(`\n  ${c.yellow("⚠")} ${w}\n`);

    if (result.errors.length > 0) {
      console.error(c.red(`✗ ${result.errors.length} 个文件未通过校验：\n`));
      for (const e of result.errors) console.error(`  ${e}\n`);
      console.error(c.yellow("  库未被改动。修好上述问题后重新运行 pnpm check:data。\n"));
      process.exit(1);
    }

    console.log(c.green(`✓ ${result.valid.length} 个文件校验通过（未写库）\n`));
    for (const r of result.valid) {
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

  /* ── 校验 + 写库，走与运行时完全相同的核心 ── */
  const outcome = ingestAll(ONLY_IDS);

  if (!outcome.ok) {
    if (outcome.fatal) {
      die(outcome.fatal);
    }
    for (const w of outcome.warnings) console.warn(`\n  ${c.yellow("⚠")} ${w}\n`);
    console.error(c.red(`✗ ${outcome.errors.length} 个文件未通过校验：\n`));
    for (const e of outcome.errors) console.error(`  ${e}\n`);
    console.error(c.yellow("  库未被改动。修好上述问题后重新运行 pnpm ingest。\n"));
    process.exit(1);
  }

  // 告警：不阻断写库，但需要人看一眼（目前只有「几何长度与里程/天数对不上」一类）
  for (const w of outcome.warnings) console.warn(`\n  ${c.yellow("⚠")} ${w}\n`);

  // 报告用的是这一次真正写进库的路线，不再读一遍盘
  const valid = outcome.routes;

  /* ── 报告 ── */
  console.log(
    c.green(`✓ ${outcome.written} 条路线已写入`) + c.dim(`（${outcome.durationMs}ms）\n`),
  );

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

  /*
    准入状态的依据链覆盖率（v1.4）。
    没关联不等于错 —— 有些判断本来就是多条公告综合得出的。
    但它是**待补清单**：关联上的状态，读者能一键点回原文核实。
  */
  const withStatus = valid.filter((r) => r.permit.status !== null);
  const linked = withStatus.filter((r) => r.permit.statusSourceUrl !== null);
  console.log("");
  console.log(
    c.dim("  准入状态依据：") +
      c.bold(`${linked.length}/${withStatus.length} 条已关联到具体来源`) +
      (linked.length < withStatus.length
        ? c.yellow(
            `  ·  待补：${withStatus
              .filter((r) => r.permit.statusSourceUrl === null)
              .map((r) => r.name)
              .join("、")}`,
          )
        : c.green("  ·  全部已关联")),
  );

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
