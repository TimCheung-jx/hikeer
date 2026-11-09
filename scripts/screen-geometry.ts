/**
 * 几何体检：给候选路线过一遍"有没有可用轨迹"的筛子。
 *
 * ── 为什么要先做这件事 ──
 * 扩库的顺序原来是"先研究一条线，再去采轨迹"，结果常常白干（徽杭古道、古蜀道都是这样）。
 * 倒过来：**轨迹能不能拿到是可计算的事实**，先算出来，再决定值不值得投入研究。
 * 这一步完全不写 data/ 下的任何文件，只产出报告。
 *
 * 用法：
 *   bash scripts/.list-regions.sh                       # 先拉各区域关系清单到 .cache/screen/
 *   pnpm tsx scripts/screen-geometry.ts [--limit 30]    # 再做几何体检
 */

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { chainWays, haversine } from "./collect-geometry";

const SCREEN_DIR = path.join(process.cwd(), ".cache", "screen");
const GEO_DIR = path.join(SCREEN_DIR, "geom");
const REPORT = path.join(SCREEN_DIR, "report.json");

const args = process.argv.slice(2);
const LIMIT = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : 30;

/** 有名气、值得作为候选的大陆徒步线路（按名称子串匹配 OSM 关系名） */
const FAMOUS = [
  "贡嘎", "鳌太", "鳌山", "太白", "五台", "小五台", "武功山", "黄山", "三清山", "武夷",
  "雁荡", "天目", "清凉峰", "徽杭", "吴越", "茶马", "虎跳峡", "雨崩", "梅里", "哈巴",
  "白马雪山", "亚丁", "四姑娘", "长坪沟", "毕棚沟", "七藏沟", "格聂", "雅拉", "党岭",
  "牛背山", "九顶山", "冈仁波齐", "南迦巴瓦", "墨脱", "乌孙", "夏特", "狼塔", "喀纳斯",
  "禾木", "独库", "秦岭", "太行", "海坨", "灵山", "库布齐", "腾格里", "巴丹吉林",
  "呼伦贝尔", "乌兰布统", "神农架", "庐山", "泰山", "华山", "峨眉", "稻城", "泸沽湖",
  "玉龙", "苍山", "无量山", "哀牢山",
];

/** 关系名里带这些词的，更可能是"整条线路"而不是零散小径 */
const ROUTE_HINT = /线|古道|穿越|徒步|Trail|环线|route/i;

interface Rel {
  id: number;
  name: string;
  network?: string;
  region: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/*
  ⚠ 必须用真正的哈希，不能用 base64 截断。
  base64 对相同前缀会产生相同前缀 —— 而所有 Overpass 查询都以
  `[out:json][timeout:120];relation(` 开头，截前 24 位就让**所有查询撞成一个 key**：
  第一次体检 30 条全部复用了同一条缓存，结果一模一样（ways 10/65, 49.2km）。
*/
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

async function overpassPost(query: string, attempts = 6): Promise<Record<string, unknown>> {
  const cache = path.join(GEO_DIR, `${sha(query)}.json`);
  if (fs.existsSync(cache)) {
    return JSON.parse(fs.readFileSync(cache, "utf8")) as Record<string, unknown>;
  }
  let lastErr: unknown = new Error("未尝试");
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "hikeer/0.1 (personal hiking route library)",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(150_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, unknown>;
      fs.mkdirSync(GEO_DIR, { recursive: true });
      fs.writeFileSync(cache, JSON.stringify(json));
      return json;
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await sleep(4_000 * (i + 1));
    }
  }
  throw lastErr;
}

function loadRelations(): Rel[] {
  if (!fs.existsSync(SCREEN_DIR)) return [];
  const out: Rel[] = [];
  for (const f of fs.readdirSync(SCREEN_DIR).filter((x) => x.endsWith(".json"))) {
    let d: { elements?: { type: string; id: number; tags?: Record<string, string> }[] };
    try {
      d = JSON.parse(fs.readFileSync(path.join(SCREEN_DIR, f), "utf8"));
    } catch {
      continue;
    }
    for (const el of d.elements ?? []) {
      if (el.type !== "relation") continue;
      const name = el.tags?.name;
      if (!name) continue;
      out.push({ id: el.id, name, network: el.tags?.network, region: f.replace(".json", "") });
    }
  }
  return out;
}

interface Verdict {
  id: number;
  name: string;
  region: string;
  ways: number;
  used: number;
  chainKm: number;
  jumped: boolean;
  verdict: "可用" | "勉强" | "不可用";
  note: string;
}

async function evaluate(rel: Rel): Promise<Verdict> {
  const q = `[out:json][timeout:120];relation(${rel.id});out geom;`;
  const d = await overpassPost(q);
  const el = (d.elements as Record<string, unknown>[] | undefined)?.find(
    (e) => e.type === "relation",
  );
  const ways: [number, number][][] = [];
  if (el) {
    for (const m of (el.members ?? []) as Record<string, unknown>[]) {
      if (m.type !== "way" || !m.geometry) continue;
      const pts = (m.geometry as { lat: number; lon: number }[]).map(
        (g) => [g.lat, g.lon] as [number, number],
      );
      if (pts.length >= 2) ways.push(pts);
    }
  }
  if (ways.length === 0) {
    return {
      id: rel.id, name: rel.name, region: rel.region,
      ways: 0, used: 0, chainKm: 0, jumped: false,
      verdict: "不可用", note: "关系里没有 way 几何",
    };
  }

  // chainWays 内部会打印跳变日志，体检时静音
  const origLog = console.log;
  console.log = () => {};
  let chained: { points: [number, number][]; used: number };
  try {
    chained = chainWays(ways);
  } finally {
    console.log = origLog;
  }

  let chainKm = 0;
  for (let i = 1; i < chained.points.length; i++) {
    chainKm += haversine(chained.points[i - 1], chained.points[i]);
  }
  let wayKm = 0;
  for (const w of ways) for (let i = 1; i < w.length; i++) wayKm += haversine(w[i - 1], w[i]);

  const jumped = wayKm > 0 && chainKm > wayKm * 1.05;
  const ratio = chained.used / ways.length;
  const verdict: Verdict["verdict"] = jumped
    ? "不可用"
    : ratio >= 0.95
      ? "可用"
      : ratio >= 0.8
        ? "勉强"
        : "不可用";

  return {
    id: rel.id, name: rel.name, region: rel.region,
    ways: ways.length, used: chained.used, chainKm,
    jumped, verdict,
    note: jumped ? "拼接有跳变" : ratio < 0.95 ? `仅 ${Math.round(ratio * 100)}% way 接上` : "连续",
  };
}

async function main() {
  const rels = loadRelations();
  if (rels.length === 0) {
    console.log(
      "\n没有候选清单。先跑：bash scripts/.list-regions.sh（把各区域 route=hiking 关系拉到 .cache/screen/）\n",
    );
    return;
  }
  console.log(`\n候选关系总数（各区域 route=hiking）：${rels.length}`);

  // 只保留"有名气的线路"，并且优先带 线/古道/穿越 这类命名的
  const hits = rels.filter((r) => FAMOUS.some((k) => r.name.includes(k)));
  const named = hits.filter((r) => ROUTE_HINT.test(r.name));
  const pick = (named.length >= LIMIT ? named : [...named, ...hits.filter((r) => !named.includes(r))])
    .slice(0, LIMIT);

  console.log(`命中知名线路关键字：${hits.length} 条；本次体检 ${pick.length} 条\n`);

  const out: Verdict[] = [];
  for (let i = 0; i < pick.length; i++) {
    const rel = pick[i];
    process.stdout.write(`  [${i + 1}/${pick.length}] ${rel.name.slice(0, 30)} … `);
    try {
      const v = await evaluate(rel);
      out.push(v);
      console.log(
        `${v.verdict}  ways ${v.used}/${v.ways}  ${v.chainKm.toFixed(1)}km  ${v.note}`,
      );
    } catch (e) {
      console.log(`✗ ${(e as Error).message.slice(0, 50)}`);
    }
    await sleep(1_200);
  }

  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(out, null, 2));

  const ok = out.filter((v) => v.verdict === "可用");
  const mid = out.filter((v) => v.verdict === "勉强");
  console.log(
    `\n体检完成：可用 ${ok.length} · 勉强 ${mid.length} · 不可用 ${out.length - ok.length - mid.length}`,
  );
  console.log(`报告：${path.relative(process.cwd(), REPORT)}\n`);
}

main();
