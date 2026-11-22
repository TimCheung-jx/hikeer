/**
 * annotate-geometry.ts —— 给「几何长度与声明里程对不上」的路线补一句实话。
 *
 * ── 为什么需要这个 ──
 * 长距离步道（GR10、Via Alpina、Via Dinarica…）在 OSM 里通常没有一条连续的
 * 路线关系，所谓 `osm_routed` 是「按途经点求解最短路网」——
 * 途经点稀疏时，求解器会抄近道，画出来的线比实际步道短 30–45%。
 *
 * 画出来是一条完整、连续、好看的线，看不出问题。
 * 但用户会照着它判断「今天要走多少」。
 *
 * 这里不改几何（改不出一份更好的），也不改里程（官方数字更可信），
 * 只在 `geometry.note` 里把差额写清楚 —— 那句话会显示在「来源与时效」的「轨迹：」一行。
 *
 * 用法：pnpm tsx scripts/annotate-geometry.ts [--write]
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ROUTES = path.join(ROOT, "data", "routes");
const WRITE = process.argv.includes("--write");

const TRUSTED = new Set(["osm_relation", "osm_routed", "official_gis"]);

/** 差多少算「对不上」。20% 是留给人眼判断的余量，不是精度声明。 */
const TOLERANCE = 0.2;

/** 这句话的标记，用来做幂等（重复运行不会叠加）。 */
const MARK = "注意：这条轨迹";

interface Row {
  id: string;
  quality: string;
  geomKm: number;
  claimedKm: number;
  diff: number;
}

function main(): void {
  const files = fs.readdirSync(ROUTES).filter((f) => f.endsWith(".json"));
  const rows: Row[] = [];
  let touched = 0;

  for (const f of files) {
    const file = path.join(ROUTES, f);
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, any>;
    const g = raw.geometry ?? {};
    const claimed = raw.intensity?.distanceKm;
    if (!TRUSTED.has(g.quality) || typeof claimed !== "number" || claimed <= 0) continue;

    const elevation = (g.elevation ?? []) as { km: number }[];
    if (elevation.length === 0) continue;
    const geomKm = elevation[elevation.length - 1].km;
    if (!(geomKm > 0)) continue;

    const diff = (geomKm - claimed) / claimed;
    if (Math.abs(diff) <= TOLERANCE) continue;

    rows.push({ id: raw.id, quality: g.quality, geomKm, claimedKm: claimed, diff });

    const pct = Math.round(Math.abs(diff) * 100);
    const dir = diff < 0 ? "短" : "长";
    const sentence =
      `${MARK}是按途经点求解出来的（${Math.round(geomKm)} km），` +
      `比本页里程 ${Math.round(claimed)} km ${dir} ${pct}%。` +
      `差别来自 OSM 上这条长线没有被整理成连续轨迹，求解器走的是最短可通行路网 —— ` +
      `轨迹看走向可以，不要拿它当实测里程。`;

    const note = typeof g.note === "string" ? g.note : "";
    if (note.includes(MARK)) {
      // 已经写过，但数字可能变了（重采过）：替换整句
      const cleaned = note.slice(0, note.indexOf(MARK)).trimEnd();
      g.note = `${cleaned} ${sentence}`.trim();
    } else {
      g.note = `${note} ${sentence}`.trim();
    }

    if (WRITE) {
      raw.geometry = g;
      fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
      touched += 1;
    }
  }

  rows.sort((a, b) => a.diff - b.diff);
  console.log(`\n  ${WRITE ? "写入" : "试算"}模式 · 容差 ±${TOLERANCE * 100}%\n`);
  for (const r of rows) {
    const sign = r.diff < 0 ? "短" : "长";
    console.log(
      `  ${r.id.padEnd(30)} 几何 ${String(Math.round(r.geomKm)).padStart(5)} km  ` +
        `声明 ${String(Math.round(r.claimedKm)).padStart(5)} km  ${sign} ${Math.round(Math.abs(r.diff) * 100)}%`,
    );
  }
  console.log(`\n  共 ${rows.length} 条对不上${WRITE ? `，已写入 ${touched} 条` : ""}\n`);
}

main();
