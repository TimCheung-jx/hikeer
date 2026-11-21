/**
 * 世界热门徒步线路「几何体检」。
 *
 * ── 为什么先做这一步 ──
 * 扩库最大的浪费是「先花两天研究一条线，最后发现拿不到可信轨迹」。
 * 轨迹能不能拿到是**可计算的事实**：OSM 关系、way 数量、拼接连通度、总长。
 * 先算，再决定值不值得投入研究。
 *
 * 本脚本**不写 data/ 下任何文件**，只产出报告。
 *
 * 用法：
 *   pnpm tsx scripts/screen-world.ts                # 全部候选
 *   pnpm tsx scripts/screen-world.ts --only camino  # 只跑 id 含 camino 的
 *   pnpm tsx scripts/screen-world.ts --refresh      # 忽略缓存重查
 *
 * 产物：
 *   .cache/screen/world.json   体检报告
 */

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { chainWays, haversine } from "./collect-geometry";

const SCREEN_DIR = path.join(process.cwd(), ".cache", "screen");
const GEO_DIR = path.join(SCREEN_DIR, "world-geom");
const REPORT = path.join(SCREEN_DIR, "world.json");

const args = process.argv.slice(2);
const ONLY = args.includes("--only") ? String(args[args.indexOf("--only") + 1]) : null;
const REFRESH = args.includes("--refresh");

/* ──────────────────────  候选线路  ────────────────────── */

interface Candidate {
  /** 计划使用的路线 id（kebab-case） */
  id: string;
  /** 中文名，只用于报告 */
  label: string;
  /** 在 OSM 里搜 name / name:en 的子串（不区分大小写） */
  names: string[];
  /** [south, west, north, east] */
  bbox: [number, number, number, number];
  /** 合理总长区间（km）。用来把「城市公园环线」这类同名无关关系筛掉 */
  expectKm: [number, number];
}

const CANDIDATES: Candidate[] = [
  /* ── 日本 ── */
  {
    id: "kumano-kodo-nakahechi",
    label: "熊野古道 中边路",
    names: ["Kumano Kodo", "熊野古道", "Nakahechi"],
    bbox: [33.55, 135.4, 34.15, 136.05],
    expectKm: [30, 120],
  },

  /* ── 尼泊尔 ── */
  {
    id: "everest-base-camp",
    label: "EBC 珠峰大本营",
    names: ["Everest Base Camp", "EBC Trek", "Sagarmatha"],
    bbox: [27.6, 86.6, 28.15, 87.05],
    expectKm: [90, 200],
  },
  {
    id: "annapurna-base-camp",
    label: "ABC 安纳普尔纳大本营",
    names: ["Annapurna Base Camp", "Annapurna Sanctuary", "ABC Trek"],
    bbox: [28.35, 83.6, 28.65, 84.05],
    expectKm: [60, 150],
  },
  {
    id: "annapurna-circuit",
    label: "安纳普尔纳大环线",
    names: ["Annapurna Circuit", "Annapurna Round"],
    bbox: [28.3, 83.6, 28.85, 84.5],
    expectKm: [150, 280],
  },
  {
    id: "langtang-valley",
    label: "朗塘河谷",
    names: ["Langtang Valley", "Langtang Trek"],
    bbox: [28.05, 85.4, 28.35, 85.75],
    expectKm: [50, 120],
  },

  /* ── 欧洲 ── */
  {
    id: "camino-frances",
    label: "圣地亚哥朝圣之路（法国之路）",
    names: ["Camino Frances", "Camino Francés", "Camino de Santiago"],
    bbox: [42.4, -2.2, 43.3, -1.0],
    expectKm: [700, 850],
  },
  {
    id: "tour-du-mont-blanc",
    label: "环勃朗峰",
    names: ["Tour du Mont Blanc", "Tour du Mont-Blanc", "TMB"],
    bbox: [45.6, 6.6, 46.1, 7.15],
    expectKm: [140, 200],
  },
  {
    id: "gr20-corsica",
    label: "科西嘉 GR20",
    names: ["GR20", "GR 20"],
    bbox: [41.35, 8.55, 42.75, 9.55],
    expectKm: [160, 200],
  },
  {
    id: "alta-via-1",
    label: "多洛米蒂 Alta Via 1",
    names: ["Alta Via 1", "Alta Via n. 1"],
    bbox: [46.2, 11.7, 46.9, 12.5],
    expectKm: [100, 160],
  },
  {
    id: "west-highland-way",
    label: "西高地步道",
    names: ["West Highland Way"],
    bbox: [55.6, -5.0, 56.8, -4.0],
    expectKm: [140, 170],
  },
  {
    id: "laugavegur",
    label: "冰岛 Laugavegur",
    names: ["Laugavegur", "Laugavegurinn"],
    bbox: [63.55, -19.6, 64.15, -18.5],
    expectKm: [45, 80],
  },
  {
    id: "kungsleden",
    label: "瑞典国王之路",
    names: ["Kungsleden", "King's Trail"],
    bbox: [67.5, 15.5, 68.5, 19.0],
    expectKm: [300, 480],
  },

  /* ── 大洋洲 ── */
  {
    id: "milford-track",
    label: "新西兰米尔福德步道",
    names: ["Milford Track"],
    bbox: [-45.0, 166.8, -44.5, 167.4],
    expectKm: [45, 65],
  },
  {
    id: "routeburn-track",
    label: "新西兰路特本步道",
    names: ["Routeburn Track"],
    bbox: [-45.0, 168.0, -44.5, 168.6],
    expectKm: [25, 45],
  },
  {
    id: "kepler-track",
    label: "新西兰开普勒步道",
    names: ["Kepler Track"],
    bbox: [-45.6, 167.3, -45.2, 167.9],
    expectKm: [45, 70],
  },
  {
    id: "tongariro-northern-circuit",
    label: "新西兰汤加里罗北环线",
    names: ["Tongariro Northern Circuit", "Tongariro Crossing"],
    bbox: [-39.4, 175.4, -38.9, 175.9],
    expectKm: [30, 60],
  },
  {
    id: "overland-track",
    label: "澳洲塔斯马尼亚 Overland Track",
    names: ["Overland Track"],
    bbox: [-42.0, 145.8, -41.5, 146.3],
    expectKm: [55, 90],
  },

  /* ── 南美 ── */
  {
    id: "torres-del-paine-w",
    label: "巴塔哥尼亚 W 线",
    names: ["Torres del Paine", "W Trek"],
    bbox: [-51.2, -73.4, -50.7, -72.7],
    expectKm: [55, 95],
  },
  {
    id: "inca-trail",
    label: "印加古道",
    names: ["Inca Trail", "Camino Inca"],
    bbox: [-13.45, -72.55, -13.05, -72.15],
    expectKm: [35, 60],
  },
  {
    id: "laguna-de-los-tres",
    label: "巴塔哥尼亚 三湖",
    names: ["Laguna de los Tres", "Laguna Torres"],
    bbox: [-49.5, -73.1, -49.1, -72.7],
    expectKm: [15, 40],
  },

  /* ── 北美 ── */
  {
    id: "john-muir-trail",
    label: "约翰缪尔步道",
    names: ["John Muir Trail"],
    bbox: [36.2, -119.5, 38.2, -118.0],
    expectKm: [300, 380],
  },
  {
    id: "wonderland-trail",
    label: "雷尼尔山 Wonderland",
    names: ["Wonderland Trail"],
    bbox: [46.7, -121.95, 47.0, -121.55],
    expectKm: [130, 170],
  },

  /* ── 非洲 / 中东 ── */
  {
    id: "kilimanjaro-machame",
    label: "乞力马扎罗 马查梅线",
    names: ["Machame", "Kilimanjaro"],
    bbox: [-3.35, 37.2, -2.85, 37.65],
    expectKm: [40, 90],
  },
  {
    id: "lycian-way",
    label: "土耳其利西亚之路",
    names: ["Lycian Way", "Likya Yolu"],
    bbox: [36.1, 29.1, 36.8, 30.6],
    expectKm: [400, 560],
  },

  /* ── 高加索 ── */
  {
    id: "transcaucasian-trail",
    label: "外高加索步道（格鲁吉亚段）",
    names: ["Transcaucasian Trail", "Transcaucasian"],
    bbox: [41.0, 42.0, 43.5, 46.0],
    expectKm: [100, 700],
  },
];

/* ──────────────────────  Overpass  ────────────────────── */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

async function overpassPost(query: string, attempts = 5): Promise<Record<string, unknown>> {
  const cache = path.join(GEO_DIR, `${sha(query)}.json`);
  if (!REFRESH && fs.existsSync(cache)) {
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
        signal: AbortSignal.timeout(180_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, unknown>;
      fs.mkdirSync(GEO_DIR, { recursive: true });
      fs.writeFileSync(cache, JSON.stringify(json));
      return json;
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await sleep(5_000 * (i + 1));
    }
  }
  throw lastErr;
}

/* ──────────────────────  流程  ────────────────────── */

interface Found {
  id: number;
  name: string;
  routeTag: string | null;
  /** 关系成员里的 way 数（out tags 查到的用 -1 表示未知） */
  members: number;
}

interface Verdict {
  candidate: string;
  label: string;
  relId: number;
  relName: string;
  ways: number;
  used: number;
  km: number;
  /** 多段关系时的全部关系 id（顺序 = 行走顺序）；单关系时只有 1 个 */
  relIds: number[];
  verdict: "可用" | "勉强" | "不可用";
  note: string;
}

/** 第一步：按名字找到候选 OSM 关系 */
async function findRelations(c: Candidate): Promise<Found[]> {
  const [s, w, n, e] = c.bbox;
  const bbox = `${s},${w},${n},${e}`;
  const parts: string[] = [];
  for (const name of c.names) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const tag of ["name", "name:en", "name:ja", "name:zh"]) {
      parts.push(`relation["route"]["${tag}"~"${esc}",i](${bbox});`);
    }
  }
  const q = `[out:json][timeout:180];(\n${parts.join("\n")}\n);out tags;`;
  const d = await overpassPost(q);
  const els = (d.elements ?? []) as { type: string; id: number; tags?: Record<string, string> }[];
  return els
    .filter((el) => el.type === "relation")
    .map((el) => ({
      id: el.id,
      name: el.tags?.name ?? el.tags?.["name:en"] ?? `(未命名 ${el.id})`,
      routeTag: el.tags?.route ?? null,
      members: -1,
    }));
}

/**
 * 长距离步道在 OSM 里常被拆成有序分段关系：
 *   "Camino Francés - 01" / "- 02" …（圣地亚哥 30+ 段）
 *   "Milford Track" 则常常只有一条。
 * 先按「去掉段号后的基名」分组，同组且带序号的就拼起来评估。
 */
function segmentKey(name: string): { base: string; seq: number | null } {
  const pats: [RegExp, number][] = [
    [/^(.*?)\s*[-–—]\s*(\d{1,2})\s*$/, 2],
    [/^(.*?)\s+(?:part|segment|stage|etappe|etapa|段|区間)\s*(\d{1,3})\s*$/i, 2],
    [/^(.*?)\s*\((\d{1,2})\)\s*$/, 2],
  ];
  for (const [re, gi] of pats) {
    const m = name.match(re);
    if (m) return { base: m[1].trim(), seq: Number(m[gi]) };
  }
  return { base: name.trim(), seq: null };
}

/** 拉一条关系的 way 几何 */
async function relWays(relId: number): Promise<[number, number][][]> {
  const q = `[out:json][timeout:180];relation(${relId});out geom;`;
  const d = await overpassPost(q);
  const el = ((d.elements ?? []) as Record<string, unknown>[]).find((x) => x.type === "relation");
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
  return ways;
}

/** 已经拿到 way 列表时，只做拼接与判定（供单关系与多段拼合共用） */
function evaluateWays(
  c: Candidate,
  relName: string,
  relId: number,
  relIds: number[],
  ways: [number, number][][],
): Verdict {
  const base = { candidate: c.id, label: c.label, relId, relName, relIds };
  if (ways.length === 0) {
    return { ...base, ways: 0, used: 0, km: 0, verdict: "不可用", note: "关系里没有 way 几何" };
  }
  const origLog = console.log;
  console.log = () => {};
  let chained: { points: [number, number][]; used: number };
  try {
    chained = chainWays(ways);
  } finally {
    console.log = origLog;
  }
  let km = 0;
  for (let i = 1; i < chained.points.length; i++)
    km += haversine(chained.points[i - 1], chained.points[i]);
  let wayKm = 0;
  for (const w of ways) for (let i = 1; i < w.length; i++) wayKm += haversine(w[i - 1], w[i]);
  const jumped = wayKm > 0 && km > wayKm * 1.05;
  const ratio = chained.used / ways.length;
  const inRange = km >= c.expectKm[0] && km <= c.expectKm[1];
  let verdict: Verdict["verdict"];
  let note: string;
  if (jumped) {
    verdict = "不可用";
    note = "拼接有跳变";
  } else if (ratio < 0.8) {
    verdict = "不可用";
    note = `仅 ${Math.round(ratio * 100)}% way 接上`;
  } else if (!inRange) {
    verdict = "勉强";
    note = `${km.toFixed(1)}km 不在预期 ${c.expectKm[0]}–${c.expectKm[1]}km`;
  } else if (ratio >= 0.95) {
    verdict = "可用";
    note = "连续";
  } else {
    verdict = "勉强";
    note = `${Math.round(ratio * 100)}% way 接上`;
  }
  return { ...base, ways: ways.length, used: chained.used, km, verdict, note };
}

/** 第二步：拉几何、拼接、量长度 */
async function evaluate(c: Candidate, rel: Found): Promise<Verdict> {
  const q = `[out:json][timeout:180];relation(${rel.id});out geom;`;
  const d = await overpassPost(q);
  const el = ((d.elements ?? []) as Record<string, unknown>[]).find(
    (x) => x.type === "relation",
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

  return evaluateWays(c, rel.name, rel.id, [rel.id], ways);
}

async function main() {
  const list = ONLY ? CANDIDATES.filter((c) => c.id.includes(ONLY)) : CANDIDATES;
  console.log(`\n候选 ${list.length} 条世界热门线路\n`);

  const out: Verdict[] = [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    process.stdout.write(`[${i + 1}/${list.length}] ${c.label} … `);
    try {
      const found = await findRelations(c);
      if (found.length === 0) {
        console.log("✗ OSM 里没找到同名关系");
        continue;
      }
      // 按基名分组；同组带序号的按序号拼成一条线
      const groups = new Map<string, Found[]>();
      for (const rel of found) {
        const { base } = segmentKey(rel.name);
        const arr = groups.get(base) ?? [];
        arr.push(rel);
        groups.set(base, arr);
      }
      // 只评估成员数最多的前 3 组，避免对每个小关系都发一次重查询
      const picked = [...groups.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 3);

      const verdicts: Verdict[] = [];
      for (const [base, rels] of picked) {
        try {
          const withSeq = rels
            .map((r) => ({ r, seq: segmentKey(r.name).seq }))
            .filter((x) => x.seq !== null)
            .sort((a, b) => (a.seq as number) - (b.seq as number));
          if (withSeq.length >= 2) {
            // 多段拼接：把所有段的 way 按段序合并后一起 chain
            const all: [number, number][][] = [];
            for (const { r } of withSeq) {
              all.push(...(await relWays(r.id)));
              await sleep(600);
            }
            const v = evaluateWays(c, base, withSeq[0].r.id, withSeq.map((x) => x.r.id), all);
            verdicts.push(v);
            console.log(`      段 ${withSeq.length} 条拼合 → ${v.verdict} ${v.km.toFixed(1)}km`);
          } else {
            verdicts.push(await evaluate(c, rels[0]));
          }
        } catch {
          /* 单组失败不影响其他 */
        }
        await sleep(800);
      }
      if (verdicts.length === 0) {
        console.log(`找到 ${found.length} 个关系，但几何都取不到`);
        continue;
      }
      const mid = (c.expectKm[0] + c.expectKm[1]) / 2;
      verdicts.sort((a, b) => {
        const rank = (v: Verdict) => (v.verdict === "可用" ? 0 : v.verdict === "勉强" ? 1 : 2);
        const dr = rank(a) - rank(b);
        return dr !== 0 ? dr : Math.abs(a.km - mid) - Math.abs(b.km - mid);
      });
      const best = verdicts[0];
      out.push(best);
      console.log(
        `${best.verdict}  rel ${best.relId}  ${best.relName.slice(0, 28)}  ` +
          `ways ${best.used}/${best.ways}  ${best.km.toFixed(1)}km  ${best.note}`,
      );
    } catch (e) {
      console.log(`✗ ${(e as Error).message.slice(0, 60)}`);
    }
    await sleep(1_500);
  }

  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(out, null, 2));

  const ok = out.filter((v) => v.verdict === "可用");
  const mid = out.filter((v) => v.verdict === "勉强");
  console.log(
    `\n体检完成：可用 ${ok.length} · 勉强 ${mid.length} · 不可用/未找到 ${list.length - ok.length - mid.length}`,
  );
  console.log(`报告：${path.relative(process.cwd(), REPORT)}\n`);
  if (ok.length) {
    console.log("可用清单：");
    for (const v of ok) console.log(`  ${v.candidate.padEnd(28)} rel ${v.relId}  ${v.km.toFixed(1)}km  ${v.relName}`);
  }
}

main();
