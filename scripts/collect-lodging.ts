/**
 * 采集起点/终点附近的可住点
 * ==========================
 *
 * 数据源：OpenStreetMap 的 `tourism=alpine_hut|wilderness_hut|hostel|guest_house|
 * hotel|camp_site`，且**必须有名字**。
 *
 * ── 为什么是 OSM，而不是订房网站 ──
 *
 * 订房网站的数据是「今天谁在卖」，我们回答的是「这附近有什么」。
 * 前者每天变、要 API key、还带着报价和空房率这些我们没有能力维护的字段；
 * 后者是地理事实，五年后仍然成立。用户真正需要的也是后者：
 * 决定「住在哪个村、几点出发」，而不是「哪家便宜两百块」。
 *
 * ── 刻意不采的东西 ──
 *
 * 不采价格、不采评分、不采预订链接。原因写在 schema 的 LodgingSchema 注释里：
 * 编一个价格出来是最容易让人踩坑的假信息。我们只给名字、类型、距离和
 * 可核对的 OSM 链接，剩下的交给用户自己去订。
 *
 * ── 用法 ──
 *
 *   pnpm tsx scripts/collect-lodging.ts                 # dry-run，全部路线
 *   pnpm tsx scripts/collect-lodging.ts --write         # 写回 data/routes/*.json
 *   pnpm tsx scripts/collect-lodging.ts <id> [<id>...]  # 只跑指定路线
 *   pnpm tsx scripts/collect-lodging.ts --refresh       # 忽略缓存
 *
 * 只改 `access.lodging` 一个字段，其它字段原样保留。
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { RouteSchema, type Route } from "../src/lib/schema";

const ROOT = path.resolve(import.meta.dirname, "..");
const ROUTES_DIR = path.join(ROOT, "data", "routes");
const CACHE_DIR = path.join(ROOT, ".cache", "lodging");
const TODAY = new Date().toISOString().slice(0, 10);

const ARGS = process.argv.slice(2);
const WRITE = ARGS.includes("--write");
const REFRESH = ARGS.includes("--refresh");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

/** 端点周边多大范围算「附近」。6 km 大致覆盖一个登山口村镇加周边一条沟 */
const RADIUS_M = 6_000;
/** 每个端点最多留几个 */
const PER_ENDPOINT = 4;
/** 整条路线最多留几个 —— 多了会把界面变成酒店列表 */
const MAX_TOTAL = 6;

const TAGS =
  "alpine_hut|wilderness_hut|hostel|guest_house|hotel|camp_site|chalet|motel|apartment";

/** tourism 的值有十几种，统一到五类。认不出来的返回 null（宁可不显示也不归错类） */
function kindOf(tourism: string): "山屋" | "客栈/民宿" | "酒店" | "青旅" | "营地" | null {
  switch (tourism) {
    case "alpine_hut":
    case "wilderness_hut":
      return "山屋";
    case "hostel":
      return "青旅";
    case "guest_house":
    case "chalet":
    case "apartment":
      return "客栈/民宿";
    case "hotel":
    case "motel":
      return "酒店";
    case "camp_site":
      return "营地";
    default:
      return null;
  }
}

function haversine(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/*
 * 本机代理是「时好时坏」的：直连 Overpass 大多数时候能通，但会挂到 90 秒；
 * 走代理有时更快。这里不自动探测 —— Overpass 的连接问题换代理也解决不了，
 * 真正的瓶颈是对方服务端过载。老老实实重试 + 长超时。
 */
function curlPost(url: string, body: string, timeoutSec: number): string {
  const env = { ...process.env };
  for (const k of ["http_proxy", "https_proxy", "all_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"]) {
    delete env[k];
  }
  delete env.NODE_USE_ENV_PROXY;
  return execFileSync(
    "curl",
    [
      "-sS",
      "--max-time",
      String(timeoutSec),
      "-H",
      "User-Agent: hikeer/0.1 (https://hikeer.vip; hiking route library)",
      "-X",
      "POST",
      "--data-urlencode",
      `data=${body}`,
      url,
    ],
    { encoding: "utf8", env, maxBuffer: 32 * 1024 * 1024 },
  );
}

async function overpass(query: string): Promise<{ elements: Record<string, unknown>[] }> {
  const ck = path.join(
    CACHE_DIR,
    `${crypto.createHash("sha256").update(query).digest("hex")}.json`,
  );
  if (!REFRESH && fs.existsSync(ck)) {
    return JSON.parse(fs.readFileSync(ck, "utf8"));
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const raw = curlPost(
        "https://overpass-api.de/api/interpreter",
        query,
        attempt === 0 ? 60 : 90,
      );
      const j = JSON.parse(raw) as { elements?: Record<string, unknown>[] };
      if (!Array.isArray(j.elements)) throw new Error(`返回里没有 elements：${raw.slice(0, 120)}`);
      const out = { elements: j.elements };
      fs.writeFileSync(ck, JSON.stringify(out));
      return out;
    } catch (e) {
      lastErr = e;
      const wait = 5 + attempt * 10;
      console.log(`     · Overpass 失败（${String(e).slice(0, 60)}），${wait}s 后重试`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** 取路线两端坐标：优先 waypoints，其次 track 的首末点 */
function endpoints(route: Route): { at: "起点" | "终点"; lat: number; lon: number }[] {
  const wps = route.geometry.waypoints ?? [];
  if (wps.length >= 2) {
    const a = wps[0];
    const b = wps[wps.length - 1];
    if (a.lat !== b.lat || a.lon !== b.lon) {
      return [
        { at: "起点", lat: a.lat, lon: a.lon },
        { at: "终点", lat: b.lat, lon: b.lon },
      ];
    }
    return [{ at: "起点", lat: a.lat, lon: a.lon }];
  }
  // track 是 [lat, lon] 元组，不是对象 —— 别和 waypoints 的字段名混了
  const t = route.geometry.track ?? [];
  if (t.length === 0) return [];
  const a = t[0];
  const b = t[t.length - 1];
  const out: { at: "起点" | "终点"; lat: number; lon: number }[] = [
    { at: "起点", lat: a[0], lon: a[1] },
  ];
  // 环线首末点重合时不要重复查两遍同一个圆
  if (haversine([a[0], a[1]], [b[0], b[1]]) > 1) {
    out.push({ at: "终点", lat: b[0], lon: b[1] });
  }
  return out;
}

async function collectForRoute(route: Route) {
  const eps = endpoints(route);
  if (eps.length === 0) {
    return { lodging: [] as Route["access"]["lodging"], note: "没有几何坐标" };
  }

  const parts = eps
    .map(
      (e) =>
        `nwr["tourism"~"^(${TAGS})$"]["name"](around:${RADIUS_M},${e.lat.toFixed(5)},${e.lon.toFixed(5)});`,
    )
    .join("");
  const query = `[out:json][timeout:60];(${parts});out center tags;`;
  const d = await overpass(query);

  type Cand = Route["access"]["lodging"][number] & { _d: number };
  const cands: Cand[] = [];
  for (const el of d.elements) {
    const tags = (el.tags ?? {}) as Record<string, string>;
    const name = tags.name?.trim();
    const kind = kindOf(tags.tourism ?? "");
    if (!name || !kind) continue;
    const lat = (el.lat as number | undefined) ?? ((el.center as { lat: number })?.lat ?? null);
    const lon = (el.lon as number | undefined) ?? ((el.center as { lon: number })?.lon ?? null);
    if (lat === null || lon === null) continue;

    // 归到最近的那个端点
    let best = { at: eps[0].at, d: Number.POSITIVE_INFINITY };
    for (const e of eps) {
      const dd = haversine([lat, lon], [e.lat, e.lon]);
      if (dd < best.d) best = { at: e.at, d: dd };
    }
    cands.push({
      name,
      kind,
      distanceKm: Math.round(best.d * 10) / 10,
      at: best.at,
      url: `https://www.openstreetmap.org/${String(el.type)}/${String(el.id)}`,
      _d: best.d,
    });
  }

  /*
   * 先按「同名系列」去重。
   *
   * 大镇上常常是一整排连锁酒店：环勃朗峰起点 Les Houches 最近的四个点全是
   * 「Ibis / Hôtel Ibis Budget / Ibis styles / Hôtel Ibis Styles」——
   * 四条一模一样的信息占满了名额，用户看不出这一带还有什么。
   * 因此把名字里的酒店通用词剥掉，品牌部分相同的只留最近的那一个。
   */
  const nameKey = (n: string): string =>
    n
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\b(hotel|hostel|guesthouse|guest house|auberge|inn|lodge|hut|refuge)\b/g, "")
      .replace(/ゲストハウス|旅館|民宿|客栈|宾馆|饭店|酒店|山屋/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .join(" ");

  const byName = new Map<string, Cand>();
  for (const c of cands) {
    const k = `${nameKey(c.name)}@${c.at}`;
    const prev = byName.get(k);
    if (!prev || c._d < prev._d) byName.set(k, c);
  }
  const uniq = [...byName.values()];

  /*
   * 每个端点各取最近的 N 个，再合并去重。
   *
   * 只按距离全局取前 6 个会出事：线性路线里起点是个大镇、终点是荒山，
   * 结果 6 个名额全被起点镇上的酒店占满，用户看不到「终点附近能住哪」——
   * 而那恰恰是最需要知道的一段。
   */
  const picked: Cand[] = [];
  for (const e of eps) {
    picked.push(
      ...uniq
        .filter((c) => c.at === e.at)
        .sort((a, b) => a._d - b._d)
        .slice(0, PER_ENDPOINT),
    );
  }
  /*
   * 最后一道锁：同一个端点、同一个类型、相距 400 m 以内只留最近的那一个。
   *
   * 上一道按名字去重挡不住「Ibis / Ibis Budget / Ibis Styles」这种同品牌不同后缀，
   * 而它们在 OSM 里是四个独立对象、名字也真的不一样。按「同类型 + 挨得近」
   * 收敛更实在：用户想知道的不是「这一片有三家连锁」，而是「这一片能住」。
   */
  const seen = new Set<string>();
  const kept: Cand[] = [];
  for (const c of picked.sort((a, b) => a._d - b._d)) {
    const k = `${c.name}@${c.at}`;
    if (seen.has(k)) continue;
    const crowded = kept.some((x) => x.at === c.at && x.kind === c.kind && Math.abs(x._d - c._d) < 0.4);
    if (crowded) continue;
    seen.add(k);
    kept.push(c);
    if (kept.length >= MAX_TOTAL) break;
  }
  const lodging = kept.map(({ _d, ...rest }) => rest);

  return { lodging, note: `${d.elements.length} 个候选 → 留 ${lodging.length} 个` };
}

async function main() {
  console.log("\nhikeer · 起点附近住宿采集\n");

  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .filter((f) => (ONLY.length ? ONLY.includes(f.replace(/\.json$/, "")) : true))
    .sort();

  let ok = 0;
  let empty = 0;
  for (const f of files) {
    const file = path.join(ROUTES_DIR, f);
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    const parsed = RouteSchema.safeParse(raw);
    if (!parsed.success) {
      console.log(`  ✗ ${f}: schema 不通过，跳过`);
      continue;
    }
    const route = parsed.data;
    console.log(`  ── ${route.name} (${route.id}) ──`);
    try {
      const { lodging, note } = await collectForRoute(route);
      if (lodging.length === 0) {
        empty += 1;
        console.log(`     · 附近没有标注过的可住点（${note}）`);
      } else {
        ok += 1;
        console.log(`     ✓ ${lodging.length} 个（${note}）`);
        for (const l of lodging) {
          console.log(`        · ${l.at} ${String(l.distanceKm).padStart(4)}km  ${l.kind}  ${l.name}`);
        }
      }
      if (WRITE) {
        // 只改 access.lodging，其余字段原样保留（避免 RouteSchema 默认值回填污染文件）
        const access = (raw.access ?? {}) as Record<string, unknown>;
        raw.access = { ...access, lodging };
        fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
      }
    } catch (e) {
      console.log(`     ✗ 采集失败：${String(e).slice(0, 90)}`);
    }
  }

  console.log(
    `\n完成：${ok} 条采到住宿 · ${empty} 条附近没有标注${WRITE ? "（已写入）" : "（dry-run，未写文件）"}\n`,
  );
}

await main();
