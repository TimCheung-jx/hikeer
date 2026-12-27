/**
 * 几何质量断言（CI）
 * ==================
 *
 *   pnpm check:geometry           人读报告；error > 0 时退出 1
 *   pnpm check:geometry --strict  warn 也当失败（给"欠账清零后"的将来用）
 *
 * 为什么要有这个脚本
 * ------------------
 * 2026-11-24 的质检报告里，数据类问题（里程三套尺子、剖面与最高海拔不同源、
 * 成对字段只填一半）全都能用一条断言描述，但**没有任何一处会因此失败** ——
 * 于是同类问题从 2026-11-22 一直留到 2026-11-24。报告 §1.9 的建议就是：
 * 先把断言写出来，让问题可见，再逐条消。
 *
 * 断言分两档，因为两类问题的修法完全不同：
 *
 *   error  违反 = 页面会自相矛盾（同屏两个总里程、剖面与最高海拔打架、
 *          成对字段少一半、轨迹里有 2km 的直线跳跃）。这些**必须**是 0。
 *   warn   违反 = 已知欠账，修它要重新采集几何或补内容（慢，且需要外部数据）。
 *          当前 65 条弦长偏差、18 条高程点不足、16 条覆盖不足都属于这档。
 *          不把它们算成 error 不是纵容 —— 是让 error 这一档保持"红色是真的红"。
 *
 * ⚠ 判断口径必须与运行时一致：这里调用的就是 `deriveGeometryMetrics`，
 * 和 ingest 写进 db 的那一份是同一个函数，不会出现"CI 绿、页面错"。
 */

import fs from "node:fs";
import path from "node:path";

import { deriveGeometryMetrics, COVERAGE_FLOOR, COVERAGE_SURVEYED, PROFILE_ALT_TOLERANCE_M } from "../src/lib/geometry-metrics";
import { ROUTES_DIR } from "../src/lib/ingest-core";
import { RouteSchema, type Route } from "../src/lib/schema";

/** 弦长与官方里程的允许偏差（报告 §1.9 的建议值）。 */
const LENGTH_TOLERANCE = 0.08;
/** 剖面轴终点与声明里程的允许偏差。 */
const AXIS_TOLERANCE = 0.03;
/** 跳变判据：最大间距 > max(5, 8 × 中位间距) 时视为拼接错误（见 checkRoute 内注释）。 */

const HARD = process.argv.includes("--strict");

const c = {
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
};

interface Finding {
  rule: string;
  detail: string;
}

function fmt(n: number, digits = 1): string {
  return n.toFixed(digits);
}

/* ────────────────────────  逐条断言  ──────────────────────── */

function checkRoute(route: Route, errors: Finding[], warns: Finding[]): void {
  const g = deriveGeometryMetrics(route.geometry, route.intensity);
  const id = route.id;
  const dist = route.intensity.distanceKm;

  /* ── error：成对字段不许只填一半（报告 §1.6）── */
  const hasAsc = route.intensity.totalAscentM !== null;
  const hasDesc = route.intensity.totalDescentM !== null;
  if (hasAsc !== hasDesc) {
    errors.push({
      rule: "asc/descent 成对",
      detail: `${id}: totalAscentM=${route.intensity.totalAscentM} totalDescentM=${route.intensity.totalDescentM} —— 两列必须同时有值或同时留空`,
    });
  }

  /* ── error：天数区间成对且有序 ── */
  const dMin = route.intensity.daysMin;
  const dMax = route.intensity.daysMax;
  if ((dMin === null) !== (dMax === null)) {
    errors.push({
      rule: "天数成对",
      detail: `${id}: daysMin=${dMin} daysMax=${dMax}`,
    });
  } else if (dMin !== null && dMax !== null && dMin > dMax) {
    errors.push({ rule: "天数有序", detail: `${id}: daysMin ${dMin} > daysMax ${dMax}` });
  }

  /* ── error：高程采样里程必须单调递增 ── */
  let kmMono = true;
  for (let i = 1; i < g.elevation.length; i++) {
    if (g.elevation[i].km < g.elevation[i - 1].km - 1e-9) {
      kmMono = false;
      break;
    }
  }
  if (!kmMono) {
    errors.push({ rule: "高程里程单调", detail: `${id}: geometry.elevation[].km 出现回退` });
  }

  /* ── error：剖面轴必须闭合到声明里程（报告 §1.2）── */
  if (g.profileKm !== null && dist !== null && dist > 0) {
    const dev = Math.abs(g.profileKm - dist) / dist;
    if (dev > AXIS_TOLERANCE) {
      errors.push({
        rule: "剖面轴闭合",
        detail: `${id}: profileKm=${fmt(g.profileKm)} vs distanceKm=${dist}（偏差 ${(dev * 100).toFixed(1)}%）`,
      });
    }
  }

  /*
   * ── 轨迹点间距 ──
   *
   * 这条规则最早写的是"相邻点 ≤ 2km"，但那是错的：400 个点的 GR10 全长 926km，
   * 平均间距本来就有 2.3km —— 用绝对阈值会把"诚实的长线抽稀"和"两个点之间
   * 连一条直线"混在一起，57 条全部报警，等于没报。
   *
   * 真正的病征是**相对**的：某个间距远远大于这条线自己的典型间距。
   * 实测 GR11 有一处 432km 的跳跃、Via Alpina 269km、西南海岸径 61km ——
   * 这些是采集拼接错误（两段轨迹被接在一起），地图上会横穿半个国家，
   * 剖面在中间凭空插出一段直线地形。这类必须 error。
   *
   * 而"平均 2.3km"只是抽稀的结果，属于报告 §1.1 的已知欠账，进 warn。
   */
  if (g.track.length >= 2) {
    const gaps: number[] = [];
    for (let i = 1; i < g.track.length; i++) {
      const [la1, lo1] = g.track[i - 1];
      const [la2, lo2] = g.track[i];
      // 粗略平面距离足够判断"是不是一个跳跃"，不必再调 haversine
      const dLat = (la2 - la1) * 111;
      const dLon = (lo2 - lo1) * 111 * Math.cos(((la1 + la2) / 2) * (Math.PI / 180));
      gaps.push(Math.hypot(dLat, dLon));
    }
    const sorted = [...gaps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    let worst = 0;
    let worstAt = 0;
    for (let i = 0; i < gaps.length; i++) {
      if (gaps[i] > worst) {
        worst = gaps[i];
        worstAt = i + 1;
      }
    }
    /*
     * 跳变有两种，性质完全不同：
     *
     *   · 可信几何里出现大跨度 —— 拼接错误（GR11 432km、Via Alpina 270km、
     *     西南海岸径 61km）。以前这里是 error，现在**降为 warn 且不再要求修数据**：
     *     派生层已经把这类跨度记进 `geometry.breaks`，地图按断点拆成多段绘制
     *     （不连线、不画一条横穿半个国家的假路），弦长统计也跳过这一段。
     *     也就是说"页面自相矛盾"这个 error 的判定标准已经不再成立。
     *     warn 留着是为了让人看见欠账清单，而不是让它悄悄消失。
     *   · 示意几何（osm_waypoints）本来是"把已知点连起来"，点与点之间隔着
     *     一天路程是它的构造方式（TMB 19km、珠峰大本营 4km），单独一类 warn。
     */
    const trusted = ["osm_relation", "osm_routed", "official_gis"].includes(g.quality);
    const breaks = g.breaks ?? [];

    if (breaks.length > 0) {
      const spans = breaks
        .map((i) => gaps[i - 1])
        .sort((a, b) => b - a)
        .slice(0, 3)
        .map((d) => `${fmt(d, 3)}km`)
        .join("/");
      warns.push({
        rule: "轨迹断点",
        detail: `${id}: ${breaks.length} 处分段边界（最大 ${spans}，本线中位间距 ${fmt(median, 2)}km）—— 地图已断开绘制，弦长不计入`,
      });
    } else if (!trusted && worst > Math.max(5, median * 8)) {
      warns.push({
        rule: "示意连线跳变",
        detail: `${id}: 第 ${worstAt} 点处跨度 ${fmt(worst)} km（中位 ${fmt(median, 2)} km）—— 示意连线的点之间缺了整段路`,
      });
    } else if (worst > Math.max(2, median * 2.5)) {
      warns.push({
        rule: "轨迹稀疏",
        detail: `${id}: 最大间距 ${fmt(worst)} km，中位 ${fmt(median, 2)} km（抽稀所致）`,
      });
    }
  }

  /* ── warn：剖面等级不是 surveyed（报告 §1.4/§1.7）── */
  if (g.profileQuality !== "surveyed") {
    const why: string[] = [];
    if (g.profileQuality === "none") why.push(`高程点 ${g.elevation.length} 个`);
    else {
      if (g.breaks?.length) why.push("存在断点");
      const positions = new Set(g.elevation.map(e => e.km)).size;
      if (positions < 20) why.push(`独立高程位置 ${positions} < 20`);
      if (g.coverage === null) why.push("覆盖率未知");
      else if (g.coverage < COVERAGE_SURVEYED) why.push(`覆盖率 ${(g.coverage * 100).toFixed(0)}%`);
      if (g.profileConsistent === false) {
        why.push(
          `剖面峰 ${fmt(g.profileMaxAltM ?? 0, 0)}m vs 官方 ${fmt(route.intensity.maxAltitudeM ?? 0, 0)}m（差 > ${PROFILE_ALT_TOLERANCE_M}m）`,
        );
      }
      if (g.profileQuality === "schematic" && why.length === 0) why.push("几何来源为示意");
    }
    warns.push({ rule: `剖面 ${g.profileQuality}`, detail: `${id}: ${why.join("，")}` });
  }

  /* ── warn：弦长与官方里程偏差（报告 §1.1）── */
  if (g.lengthKm !== null && dist !== null && dist > 0) {
    const dev = Math.abs(g.lengthKm - dist) / dist;
    if (dev > LENGTH_TOLERANCE) {
      warns.push({
        rule: "弦长偏差",
        detail: `${id}: 图示轨迹 ${fmt(g.lengthKm)} km vs 官方 ${fmt(dist)} km（${(dev * 100).toFixed(0)}%，抽稀自 ${fmt(g.rawLengthKm ?? 0)} km）`,
      });
    }
  }

  /* ── warn：覆盖率过低（报告 §1.3）── */
  if (g.coverage !== null && g.coverage < COVERAGE_FLOOR) {
    warns.push({
      rule: "覆盖不足",
      detail: `${id}: 几何 ${fmt(g.rawLengthKm ?? 0)} km / 官方 ${fmt(dist ?? 0)} km = ${(g.coverage * 100).toFixed(0)}%`,
    });
  }

  /* ── warn：高程点不足（报告 §1.5）── */
  if (g.elevation.length > 0 && g.elevation.length < 20) {
    warns.push({ rule: "高程点不足", detail: `${id}: ${g.elevation.length} 个` });
  }
}

/* ────────────────────────  main  ──────────────────────── */

function main(): void {
  if (!fs.existsSync(/* turbopackIgnore: true */ ROUTES_DIR)) {
    console.error(c.red(`✗ 找不到数据目录：${ROUTES_DIR}`));
    process.exit(1);
  }

  const files = fs
    .readdirSync(/* turbopackIgnore: true */ ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  const errors: Finding[] = [];
  const warns: Finding[] = [];
  let total = 0;
  const parseFailed: string[] = [];

  for (const file of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ path.join(ROUTES_DIR, file), "utf8"));
    } catch (e) {
      parseFailed.push(`${file}: ${(e as Error).message}`);
      continue;
    }
    const parsed = RouteSchema.safeParse(raw);
    if (!parsed.success) {
      parseFailed.push(`${file}: zod 校验失败`);
      continue;
    }
    total++;
    checkRoute(parsed.data, errors, warns);
  }

  /* 按规则归组输出：同类问题看一条就够，不用滚 65 行 */
  const group = (list: Finding[]): Map<string, Finding[]> => {
    const m = new Map<string, Finding[]>();
    for (const f of list) {
      const arr = m.get(f.rule) ?? [];
      arr.push(f);
      m.set(f.rule, arr);
    }
    return m;
  };

  console.log(
    `\n${c.bold("几何质量断言")}  ${c.dim(`${total} 条路线 · ${ROUTES_DIR}`)}\n`,
  );

  if (parseFailed.length > 0) {
    console.log(c.red(`✗ ${parseFailed.length} 条读不出来（先跑 pnpm check:data）`));
    for (const p of parseFailed) console.log(`   ${p}`);
    console.log("");
  }

  const errGroups = group(errors);
  if (errors.length === 0) {
    console.log(`${c.green("✓ error 档")}  0 条\n`);
  } else {
    console.log(c.red(`${c.bold("✗ error 档")}  ${errors.length} 条 —— 页面会自相矛盾，必须修：`));
    for (const [rule, list] of errGroups) {
      console.log(`\n  ${c.red(rule)}  ${c.dim(`(${list.length})`)}`);
      for (const f of list) console.log(`    ${f.detail}`);
    }
    console.log("");
  }

  const warnGroups = group(warns);
  if (warns.length === 0) {
    console.log(`${c.green("✓ warn 档")}  0 条\n`);
  } else {
    console.log(c.yellow(`${c.bold("⚠ warn 档")}  ${warns.length} 条 —— 已知欠账，页面已降级标注：`));
    for (const [rule, list] of warnGroups) {
      console.log(`\n  ${c.yellow(rule)}  ${c.dim(`(${list.length})`)}`);
      for (const f of list) console.log(`    ${c.dim(f.detail)}`);
    }
    console.log("");
  }

  const fail = errors.length > 0 || parseFailed.length > 0 || (HARD && warns.length > 0);
  if (fail) {
    console.log(c.red(`✗ 未通过（${errors.length} error · ${warns.length} warn${HARD ? " · --strict" : ""}）\n`));
    process.exit(1);
  }
  console.log(
    `${c.green("✓ 通过")}  ${c.dim(`warn ${warns.length} 条不计失败${HARD ? "" : "（--strict 时计入）"}`)}\n`,
  );
}

main();
