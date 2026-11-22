/**
 * 在一个 bbox 里按名字正则找 OSM 节点，列出它们的真实写法。
 *
 * 用法：
 *   pnpm tsx scripts/find-place.ts "<s,w,n,e>" "<regex>" ["<s,w,n,e>" "<regex>" ...]
 *
 * 存在的理由：研究给出的地名是官方全称（「성판악탐방지원센터」「Campamento
 * Cuartelhuain」），OSM 节点常常是简称或另一种拼法。点位匹配不上时，
 * 靠猜改字符串是碰运气；先把这个框里所有含关键字的节点列出来，
 * 照着真实写法改，一次就能对上。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const UA = "hikeer/0.1 (personal hiking route library; contact: local)";
const CACHE_DIR = path.join(process.cwd(), ".cache", "screen", "find-place");
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function cachePath(key: string): string {
  const h = crypto.createHash("sha256").update(key).digest("hex");
  return path.join(CACHE_DIR, `${h}.json`);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function overpass(q: string): Promise<Record<string, unknown>> {
  const ck = cachePath(q);
  if (fs.existsSync(ck)) return JSON.parse(fs.readFileSync(ck, "utf8")) as Record<string, unknown>;
  let lastErr: Error | null = null;
  for (const ep of ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = execFileSync(
          "curl",
          ["-sS", "--max-time", "90", "-H", `User-Agent: ${UA}`, "-X", "POST", "--data-urlencode", `data=${q}`, ep],
          { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, http_proxy: "", https_proxy: "", all_proxy: "", NODE_USE_ENV_PROXY: "" } },
        );
        const j = JSON.parse(out) as Record<string, unknown>;
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(ck, out);
        return j;
      } catch (e) {
        lastErr = e as Error;
        await sleep(3000);
      }
    }
  }
  throw lastErr ?? new Error("Overpass 全部失败");
}

const args = process.argv.slice(2);
if (args.length === 0 || args.length % 2 !== 0) {
  console.error('用法：pnpm tsx scripts/find-place.ts "<s,w,n,e>" "<regex>" [...]');
  process.exit(1);
}

for (let i = 0; i < args.length; i += 2) {
  const bbox = args[i];
  const re = args[i + 1];
  const q = `[out:json][timeout:120];(node["name"~"${re}"]({bbox});node["name:en"~"${re}"]({bbox}););out tags center;`.replace("{bbox}", bbox);
  console.log(`\n── ${re}  @ ${bbox} ──`);
  try {
    const d = await overpass(q);
    const els = (d.elements ?? []) as Record<string, unknown>[];
    const rows = els.map((el) => {
      const t = (el.tags ?? {}) as Record<string, string>;
      const c = (el.center ?? el) as { lat?: number; lon?: number };
      return { name: t.name ?? "", en: t["name:en"] ?? "", place: t.place ?? t.tourism ?? t.natural ?? "", lat: c.lat, lon: c.lon, id: el.id };
    });
    rows.sort((a, b) => a.name.localeCompare(b.name));
    for (const r of rows.slice(0, 40)) {
      console.log(`   ${String(r.name).padEnd(30)} en=${String(r.en).padEnd(26)} ${String(r.place).padEnd(14)} ${r.lat?.toFixed(5)},${r.lon?.toFixed(5)}  node/${r.id}`);
    }
    if (rows.length === 0) console.log("   （没有匹配）");
  } catch (e) {
    console.log(`   ✗ ${(e as Error).message.slice(0, 100)}`);
  }
}
