/**
 * 把一个 bbox 里**所有**带名字的徒步/步道关系列出来，供人工挑选用。
 *
 * 为什么需要这个脚本：
 * `screen-world.ts` 是按「名字对不对得上」自动挑关系的，但长线在 OSM 里的命名
 * 千奇百怪 —— 实测踩到的几种：
 *   · 环勃朗峰根本没有叫 "Tour du Mont Blanc" 的关系，搜 "TMB" 却匹配到一条缆车
 *   · 西高地之路被切成若干段，搜到的只是其中一段 13.2km
 *   · 沃克高路线在 OSM 里叫 "skitour: Haute Route Chamonix-Zermatt"（是滑雪线）
 *   · 米尔福德步道连同名关系都没有
 * 自动匹配对这些全部失效，只能把候选摊开来看，人工挑 relId 拼 relationIds。
 *
 * 用法：
 *   pnpm tsx scripts/list-relations.ts <south> <west> <north> <east> [名称正则]
 * 例：
 *   pnpm tsx scripts/list-relations.ts 45.55 6.55 46.15 7.35 "Mont Blanc|TMB|Tour du"
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const CACHE = path.join(process.cwd(), ".cache", "screen", "explore");
fs.mkdirSync(CACHE, { recursive: true });

const args = process.argv.slice(2);
if (args.length < 4) {
  console.error("用法: pnpm tsx scripts/list-relations.ts <south> <west> <north> <east> [名称正则]");
  process.exit(1);
}
const [s, w, n, e] = args.slice(0, 4).map(Number);
const pattern = args[4] ?? null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (x: string) => createHash("sha256").update(x).digest("hex").slice(0, 24);

async function overpass(query: string): Promise<Record<string, unknown>> {
  const cache = path.join(CACHE, `${sha(query)}.json`);
  if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, "utf8")) as Record<string, unknown>;
  let lastErr: unknown = new Error("未尝试");
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "hikeer/0.1 (personal hiking route library)" },
        body: new URLSearchParams({ data: query }).toString(),
      });
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, unknown>;
      fs.writeFileSync(cache, JSON.stringify(json));
      return json;
    } catch (err) {
      lastErr = err;
      await sleep(3000 * (i + 1));
    }
  }
  throw lastErr;
}

interface El {
  type: string;
  id: number;
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
}

async function main() {
  const bboxFilter = `(${s},${w},${n},${e})`;
  const nameFilter = pattern ? `["name"~"${pattern}",i]` : "";
  const q = `[out:json][timeout:180];
rel["route"~"hiking|foot|walking|pilgrimage"]${nameFilter}${bboxFilter};
out tags;
rel["route"="hiking"]["name:en"~"${pattern ?? "."}",i]${bboxFilter};
out tags;`;

  console.log(`\n  区域 [${s}, ${w}, ${n}, ${e}]${pattern ? `  名称 ~ /${pattern}/i` : ""}\n`);
  const d = await overpass(q);
  const els = (d.elements ?? []) as El[];
  const seen = new Set<number>();
  const rows: { id: number; name: string; route: string; members: number }[] = [];
  for (const el of els) {
    if (el.type !== "relation" || seen.has(el.id)) continue;
    seen.add(el.id);
    const tags = el.tags ?? {};
    rows.push({
      id: el.id,
      name: tags.name ?? tags["name:en"] ?? "(未命名)",
      route: tags.route ?? "-",
      members: (el.members ?? []).length,
    });
  }
  // 成员多的排前面——完整关系通常成员远多于碎段
  rows.sort((a, b) => b.members - a.members);
  if (rows.length === 0) {
    console.log("  （没有匹配的关系）");
  } else {
    console.log("  relId       成员  route        名称");
    console.log("  " + "─".repeat(78));
    for (const r of rows) {
      console.log(`  ${String(r.id).padEnd(11)} ${String(r.members).padStart(4)}  ${r.route.padEnd(12)} ${r.name}`);
    }
  }
  const out = path.join(CACHE, `list-${s}-${w}-${n}-${e}.json`);
  fs.writeFileSync(out, JSON.stringify(rows, null, 2));
  console.log(`\n  共 ${rows.length} 个关系，已写 ${out}\n`);
}

void main();
