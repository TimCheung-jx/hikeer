/**
 * 来源可达性抽查
 * ==============
 *
 * 对着 `data/routes/*.json` 把每个 `sources[].url` 真发一次请求。
 *
 * 为什么需要它：这个库的全部价值建立在"每条信息都能点回原文"之上。
 * 一个 404 的链接看起来像有出处、实际不可核查 —— 比明写"无来源"更糟。
 * AI 采数据时最容易犯的错就是编出一个"格式正确"的 URL，所以这一步必须自动化。
 *
 * 判定口径：
 *   · 2xx / 3xx        → ok
 *   · 401 / 403 / 429  → blocked（网站防爬，不代表链接假，需人工看）
 *   · 404 / 410 / 5xx  → 可疑（高概率是编的或已删除）
 *   · 网络错误         → unreachable（可能是本机网络/墙，不算证据）
 *
 * 用法：pnpm tsx scripts/check-sources.ts [--only <routeId>] [--all]
 *   默认只查最近新增的路线（--all 查全部 25 条）。
 */

import fs from "node:fs";
import path from "node:path";

const ROUTES_DIR = path.join(process.cwd(), "data", "routes");
const args = process.argv.slice(2);
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const ALL = args.includes("--all");

/**
 * 默认只查这批新增路线（避免每次跑 100+ 请求）。
 *
 * 2026-10-27 按「没有轨迹/地图的路线不收录」政策删除了 8 条无轨迹路线，
 * 这里只剩香港两条。
 */
const NEW_IDS = new Set([
  "maclehose-trail",
  "lantau-trail",
]);

interface Source {
  title: string;
  url: string;
}

async function probe(url: string): Promise<{ status: number | string; ok: boolean; verdict: string }> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        // 有些站直接拒绝没有 UA 的请求
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
    });
    clearTimeout(timer);
    const s = res.status;
    if (s >= 200 && s < 400) return { status: s, ok: true, verdict: "ok" };
    if (s === 401 || s === 403 || s === 429) return { status: s, ok: true, verdict: "blocked" };
    return { status: s, ok: false, verdict: "可疑" };
  } catch (e) {
    return { status: (e as Error).name, ok: true, verdict: "unreachable" };
  }
}

async function main() {
  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .filter((f) => {
      const id = path.basename(f, ".json");
      if (ONLY) return id === ONLY;
      if (ALL) return true;
      return NEW_IDS.has(id);
    });

  if (files.length === 0) {
    console.error("没有匹配的路线文件（新数据还没写出来？）");
    process.exit(1);
  }

  const suspicious: string[] = [];
  let total = 0;
  let okCount = 0;

  for (const f of files.sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(ROUTES_DIR, f), "utf8"));
    const sources: Source[] = d.provenance?.sources ?? [];
    console.log(`\n${d.name}  (${sources.length} 条)`);

    for (const s of sources) {
      total++;
      const r = await probe(s.url);
      if (r.ok) okCount++;
      else suspicious.push(`${d.name} — ${s.url}`);
      const mark = r.ok ? (r.verdict === "ok" ? "✓" : "~") : "✗";
      console.log(`  ${mark} [${r.status}] ${r.verdict.padEnd(11)} ${s.title.slice(0, 40)}`);
    }
  }

  console.log(`\n合计 ${total} 条来源，可达 ${okCount} 条，可疑 ${suspicious.length} 条`);
  if (suspicious.length > 0) {
    console.error("\n✗ 可疑链接（需人工核实，404/410/5xx 高概率是编造或已删除）：");
    for (const s of suspicious) console.error(`  - ${s}`);
    process.exit(1);
  }
  console.log("✓ 没有发现可疑链接");
}

void main();
