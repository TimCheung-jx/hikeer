/**
 * 轨迹与地形采集
 * ==============
 *
 * 把「这条线在地图上长什么样」变成数据。三个来源组合：
 *
 *   ① OpenStreetMap 的 hiking 路线关系  → 真实测绘轨迹（最可信）
 *   ② OpenStreetMap 的具名点位          → 当①不存在时，用真实点位连成示意折线
 *   ③ Open-Meteo 的 Copernicus DEM      → 沿轨迹采样真实高程，画出锯齿状剖面
 *
 * 全部免 key、免注册，数据许可分别是 ODbL（OSM）与 CC-BY（Open-Meteo）。
 *
 * ── 纪律 ──
 *
 * **宁可标 none，也不接一条不是这条线的轨迹。**
 * OSM 里有「贡嘎南坡山脊线」「贡嘎北坡山脊线」，它们都不是我们要的贡嘎大环线。
 * 接错轨迹比没有轨迹糟糕得多 —— 用户会照着它规划行程。
 * 所以只有关系名与线路名**明确对应**时才用 osm_relation，否则退到点位连线。
 *
 * 用法：
 *   pnpm tsx scripts/collect-geometry.ts            # 只报告，不写文件
 *   pnpm tsx scripts/collect-geometry.ts --write    # 写入 data/routes/*.json
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROUTES_DIR = path.join(process.cwd(), "data", "routes");
// ⚠ 必须 slice(2)：process.argv 的前两项是 node 路径与脚本路径，
// 不切掉的话 ONLY 永远非空（会把 node 和脚本名当成"要跑的路线 id"），
// 于是不带参数运行时一条都不会跑 —— 而且因为它"正常结束"，很难发现。
const ARGS = process.argv.slice(2);
const WRITE = ARGS.includes("--write");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

const UA = "hikeer/0.1 (personal hiking route library; contact: local)";

/**
 * Overpass 镜像与重试
 * ==================
 *
 * 公共 Overpass 实例经常临时过载（实测 overpass-api.de 会在几十分钟内
 * 从可用变成持续 504）。所以必须多镜像轮换 + 退避重试，
 * 否则一次采集跑到一半挂掉，数据会处于半新半旧的状态。
 *
 * ⚠ overpass.osm.ch 是**瑞士专属实例**：它对任何查询都返回 200 + 空结果，
 * 看起来像"这条线在 OSM 里没有"。用错镜像会造成静默的数据缺失，
 * 所以这里只用全球实例。
 */
const ENDPOINTS = [
  // 实测 kumi.systems 与 private.coffee 从本机持续超时（HTTP 000），
  // 留着只会让每次失败都白等 60 秒。真正可用的是下面这个。
  "https://overpass-api.de/api/interpreter",
];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ────────────────────────  每条路线的采集配置  ──────────────────────── */

interface WaypointSpec {
  /** 在 OSM 里搜索用的名称正则 */
  match: string;
  /** OSM 里期望的精确名字。命中它优先级最高 —— 避免把"哈巴雪山大本营"当成"哈巴雪山" */
  exact?: string;
  /** 显示名（OSM 里可能是藏文/拼音） */
  label: string;
  kind: "start" | "end" | "camp" | "pass" | "village" | "summit" | "water" | "poi";
  day: number | null;
}

interface RouteConfig {
  id: string;
  /** 明确对应的 OSM 关系 id。null 表示没有，用点位连线 */
  relationId: number | null;
  /** 关系名，用于报告时人工确认 */
  relationName?: string;
  /** 搜索范围 [south, west, north, east] */
  bbox: [number, number, number, number];
  /** 用点位连线时的有序点位（顺序 = 实际行程顺序） */
  waypoints?: WaypointSpec[];
  note?: string;
}

const CONFIG: RouteConfig[] = [
  {
    id: "kailash-kora",
    relationId: 1661963,
    relationName: "冈仁波齐外环",
    bbox: [30.6, 80.9, 31.3, 81.6],
    note: "OSM 关系「冈仁波齐外环」与本线一致（塔尔钦起止的转山环线）。",
  },
  {
    id: "meili-kora",
    relationId: 10548105,
    relationName: "梅里外转徒步",
    bbox: [27.9, 98.2, 29.0, 99.2],
    note: "OSM 关系「梅里外转徒步」与本线一致。",
  },
  {
    id: "qizanggou",
    relationId: 12390888,
    relationName: "七藏沟徒步",
    bbox: [32.2, 103.0, 33.2, 104.0],
    note: "OSM 关系「七藏沟徒步」与本线一致。",
  },
  {
    id: "tiger-leaping-high-trail",
    relationId: 18731549,
    relationName: "虎跳峡徒步",
    bbox: [26.9, 99.9, 27.5, 100.4],
    note: "OSM 关系「虎跳峡徒步」对应高路主线。",
  },
  {
    id: "genie-snow-mountain",
    relationId: 19324226,
    relationName: "甘孜格聂C线",
    bbox: [29.2, 99.2, 30.2, 100.1],
    note: "OSM 关系「甘孜格聂C线」与本库收录的走法一致。",
  },
  {
    // 雨崩不接关系：OSM 里是冰湖线/神瀑线/尼农线等**单日支线**，
    // 拼起来会在村寨处产生断裂，反而不如点位连线诚实。
    id: "yubeng",
    relationId: null,
    bbox: [28.30, 98.70, 28.55, 99.00],
    waypoints: [
      { match: "^西当", label: "西当温泉（徒步起点）", kind: "start", day: 1 },
      { match: "南宗垭口", label: "南宗垭口", kind: "pass", day: 1 },
      { match: "上雨崩", label: "上雨崩村", kind: "village", day: 1 },
      { match: "冰湖", label: "冰湖", kind: "poi", day: 2 },
      { match: "笑农", label: "笑农大本营", kind: "camp", day: 2 },
      { match: "下雨崩", label: "下雨崩村", kind: "village", day: 3 },
      { match: "神瀑", label: "神瀑", kind: "poi", day: 3 },
      { match: "尼农", label: "尼农村（出山口）", kind: "end", day: 4 },
    ],
    note: "OSM 只有单日支线（冰湖/神瀑/尼农），拼接会产生断裂，故用真实点位连成示意折线。",
  },
  {
    id: "changpinggou-bipenggou-traverse",
    relationId: null,
    bbox: [30.95, 102.75, 31.45, 103.20],
    waypoints: [
      { match: "长坪沟", label: "长坪沟口", kind: "start", day: 1 },
      { match: "木骡子", label: "木骡子营地", kind: "camp", day: 1 },
      { match: "叉子沟尾营地", label: "叉子沟尾营地", kind: "camp", day: 2 },
      { match: "叉子沟垭口", label: "叉子沟垭口（最高点）", kind: "pass", day: 3 },
      { match: "上海子", exact: "上海子游人接待站", label: "上海子（毕棚沟侧出山）", kind: "end", day: 4 },
    ],
    note: "无对应 OSM 关系；用 OSM 具名点位（含 camp_site / saddle）连成示意折线。",
  },
  {
    id: "yading-grand-loop",
    relationId: null,
    bbox: [28.20, 100.15, 28.60, 100.55],
    waypoints: [
      { match: "冲古寺", label: "冲古寺（起终点）", kind: "start", day: 1 },
      { match: "波拥措", label: "波拥措", kind: "poi", day: 2 },
      { match: "洛绒牛场", label: "洛绒牛场", kind: "camp", day: 3 },
      { match: "蛇湖營地|蛇湖营地", label: "蛇湖营地", kind: "camp", day: 5 },
      { match: "蛇湖垭口", label: "蛇湖垭口", kind: "pass", day: 5 },
      { match: "五色海", label: "五色海", kind: "poi", day: 6 },
      { match: "牛奶海", label: "牛奶海", kind: "poi", day: 6 },
      { match: "卡斯村", label: "卡斯村（备用出山）", kind: "village", day: 7 },
    ],
    note: "无对应 OSM 关系；用 OSM 具名点位连成示意折线，可看出环线绕三神山的形态。",
  },
  {
    id: "gongga-loop",
    relationId: null,
    bbox: [29.3, 101.60, 30.0, 102.20],
    waypoints: [
      { match: "格西草原", label: "格西草原（起点）", kind: "start", day: 1 },
      { match: "日乌且", label: "日乌且", kind: "camp", day: 2 },
      { match: "日达曼", label: "日达曼垭口", kind: "pass", day: 3 },
      { match: "贡嘎寺", label: "贡嘎寺", kind: "poi", day: 4 },
      { match: "子梅村", label: "子梅村", kind: "village", day: 5 },
      { match: "巴望海|巴王海", label: "巴望海（出山）", kind: "end", day: 5 },
    ],
    note: "⚠ 刻意**没有**使用 OSM 的「贡嘎南坡山脊线」「贡嘎北坡山脊线」等关系 —— 那是别的线，不是本库收录的贡嘎大环线。此处为具名点位连线。",
  },
  {
    id: "siguniang-dafeng",
    relationId: null,
    bbox: [30.95, 102.75, 31.25, 103.00],
    waypoints: [
      { match: "四姑娘山", label: "四姑娘山镇（日隆）", kind: "start", day: 1 },
      { match: "海子沟", label: "海子沟", kind: "poi", day: 1 },
      { match: "大峰|大姑娘", label: "大峰（5025m）", kind: "summit", day: 3 },
    ],
    note: "无对应 OSM 关系；用具名点位连成示意折线。",
  },
  {
    id: "yala-xueshan-traverse",
    relationId: null,
    bbox: [30.20, 101.30, 30.60, 101.90],
    waypoints: [
      { match: "中谷村", label: "中谷村（起点）", kind: "start", day: 1 },
      { match: "雅拉友措|雅拉雍措", label: "雅拉友措", kind: "poi", day: 2 },
      { match: "雅拉雪山|亚拉雪山", label: "雅拉雪山", kind: "summit", day: 3 },
      { match: "塔公", label: "塔公（出山）", kind: "end", day: 4 },
    ],
    note: "OSM 的「甘孜雅拉温泉线」与本库收录的穿越走法不同，故未采用；此处为具名点位连线。",
  },
  {
    id: "haba-snow-mountain",
    relationId: null,
    bbox: [27.20, 100.00, 27.50, 100.30],
    waypoints: [
      { match: "^哈巴$|哈巴村", exact: "哈巴", label: "哈巴村（起点）", kind: "start", day: 1 },
      { match: "哈巴雪山大本营", exact: "哈巴雪山大本营", label: "哈巴雪山大本营", kind: "camp", day: 2 },
      { match: "^哈巴雪山$", exact: "哈巴雪山", label: "哈巴雪山（5396m）", kind: "summit", day: 3 },
    ],
    note: "无对应 OSM 关系；点位稀疏，仅能示意方位。",
  },
  {
    id: "baima-xueshan-traverse",
    relationId: null,
    bbox: [28.10, 98.90, 28.60, 99.40],
    waypoints: [
      { match: "红坡", label: "红坡村（起点）", kind: "start", day: 1 },
      { match: "白马雪山", label: "白马雪山", kind: "summit", day: 2 },
      { match: "普金", label: "普金垭口", kind: "pass", day: 3 },
    ],
    note: "无对应 OSM 关系；点位稀疏，仅能示意方位。",
  },
  {
    id: "cangshan-yudai-trail",
    relationId: null,
    bbox: [25.55, 100.04, 25.85, 100.36],
    waypoints: [
      { match: "感通索道上站", exact: "苍山感通索道上站", label: "感通索道上站（起点）", kind: "start", day: 1 },
      { match: "中和峰", exact: "中和峰", label: "中和峰", kind: "summit", day: 1 },
      { match: "中和村", exact: "中和村", label: "中和村（终点）", kind: "end", day: 1 },
    ],
    note: "无对应 OSM 关系；点位稀疏，仅能示意方位。",
  },
  {
    id: "taniantaweng-traverse",
    relationId: null,
    bbox: [28.70, 98.30, 29.60, 99.40],
    waypoints: [
      { match: "拉岗", exact: "拉岗", label: "拉岗村（起点）", kind: "start", day: 1 },
      { match: "大米勇", exact: "大米勇", label: "大米勇（他念他翁主峰）", kind: "summit", day: 3 },
      { match: "一字泵", label: "一字泵营地", kind: "camp", day: 1 },
      { match: "切坛", label: "切坛营地", kind: "camp", day: 2 },
      { match: "南加曲隆", label: "南加曲隆营地", kind: "camp", day: 3 },
      { match: "乌格曲隆", label: "乌格曲隆措", kind: "camp", day: 4 },
      { match: "地泵", label: "地泵", kind: "camp", day: 5 },
      { match: "班藏村|巴藏村", label: "班藏村（出山）", kind: "end", day: 7 },
    ],
    note: "OSM 里另有「他念他翁盐登线」，但与拉岗—班藏走法不同，未采用；此处为具名点位连线。",
  },
];

/* ────────────────────────  网络  ──────────────────────── */

const CACHE_DIR = path.join(process.cwd(), ".cache", "geo");

function cachePath(key: string): string {
  const h = crypto.createHash("sha1").update(key).digest("hex").slice(0, 16);
  return path.join(CACHE_DIR, `${h}.json`);
}

/**
 * 用 curl 而不是 Node 的 fetch 访问 Overpass。
 *
 * 实测同一个查询、同一个时刻：curl 1.2 秒返回 200，而 Node 的 undici
 * 反复 "fetch failed" 或拿到 504。公共 Overpass 对 HTTP/2 与连接复用的
 * 处理不一致，curl 走 HTTP/1.1 更稳。既然它已经被验证可用，就不跟运行时较劲。
 *
 * 所有响应都落盘缓存 —— 采集脚本要反复调参重跑，没有缓存会既慢又给对方服务器添麻烦。
 */
function curlPost(url: string, data: string, timeoutSec: number): string {
  return execFileSync(
    "curl",
    [
      "-sS",
      "--max-time", String(timeoutSec),
      "-H", `User-Agent: ${UA}`,
      "-X", "POST",
      "--data-urlencode", `data=${data}`,
      url,
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
}

function curlGet(url: string, timeoutSec: number, attempts = 3): string {
  let lastErr: Error = new Error("未尝试");
  for (let i = 0; i < attempts; i++) {
    try {
      return execFileSync(
        "curl",
        ["-sS", "--max-time", String(timeoutSec), "-H", `User-Agent: ${UA}`, url],
        { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
      );
    } catch (e) {
      lastErr = e as Error;
      // 公共 DEM 服务偶发超时，退避后重试；一次失败就丢掉整条线的地形剖面不划算
      execFileSync("sleep", [String(2 * (i + 1))]);
    }
  }
  throw lastErr;
}

async function overpass(query: string, attempts = 4): Promise<{ elements: unknown[] }> {
  const cached = cachePath(`overpass:${query}`);
  if (fs.existsSync(cached)) {
    return JSON.parse(fs.readFileSync(cached, "utf8")) as { elements: unknown[] };
  }

  let lastErr: Error = new Error("未尝试任何镜像");
  for (let i = 0; i < attempts; i++) {
    const ep = ENDPOINTS[i % ENDPOINTS.length];
    try {
      const text = curlPost(ep, query, 60);
      if (text.trim().startsWith("{")) {
        const json = JSON.parse(text) as { elements: unknown[] };
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(cached, JSON.stringify(json));
        return json;
      }
      const hint = text.replace(/\s+/g, " ").match(/<h1>([^<]*)<\/h1>|error[^<]{0,120}/i)?.[0] ?? text.slice(0, 120);
      lastErr = new Error(`${ep} 返回非 JSON：${hint}`);
    } catch (e) {
      lastErr = e as Error;
    }
    if (i < attempts - 1) await sleep(1500 * (i + 1));
  }
  throw lastErr;
}

/** 取 OSM 关系的高程轨迹点（按成员顺序拼接） */
async function fetchRelationTrack(id: number): Promise<{ name: string; points: [number, number][] }> {
  const q = `[out:json][timeout:100];relation(${id});out geom;`;
  const d = await overpass(q);
  const rel = (d.elements as Record<string, unknown>[]).find((e) => e.type === "relation");
  if (!rel) throw new Error(`关系 ${id} 不存在`);

  const tags = (rel.tags ?? {}) as Record<string, string>;
  const points: [number, number][] = [];
  for (const m of (rel.members ?? []) as Record<string, unknown>[]) {
    if (m.type !== "way" || !m.geometry) continue;
    for (const g of m.geometry as { lat: number; lon: number }[]) {
      points.push([g.lat, g.lon]);
    }
  }
  return { name: tags.name ?? `relation/${id}`, points };
}

/**
 * 按名称正则批量查 OSM 具名点位。
 *
 * **一次请求查完整条路线的所有点位** —— 之前是每个点位发一次请求，
 * 15 条线要发上百次，Overpass 很快就超时了。合并成一次既快又不给对方添麻烦。
 */
async function fetchWaypointNodes(
  specs: WaypointSpec[],
  bbox: [number, number, number, number],
): Promise<Map<WaypointSpec, { name: string; lat: number; lon: number; osmId: string }>> {
  const [s, w, n, e] = bbox;
  // Overpass 用 POSIX ERE：不支持 (?:...) 非捕获组，普通括号可以
  const regex = specs.map((sp) => `(${sp.match})`).join("|");
  const q = `[out:json][timeout:60];node["name"~"${regex}"](${s},${w},${n},${e});out tags center;`;
  const d = await overpass(q);

  const nodes = (d.elements as Record<string, unknown>[]).map((el) => {
    const t = (el.tags ?? {}) as Record<string, string>;
    return {
      name: t.name ?? "",
      lat: el.lat as number,
      lon: el.lon as number,
      osmId: `node/${el.id}`,
    };
  });

  const out = new Map<WaypointSpec, { name: string; lat: number; lon: number; osmId: string }>();
  for (const spec of specs) {
    const re = new RegExp(spec.match);
    const cands = nodes.filter((nd) => re.test(nd.name));
    if (cands.length === 0) continue;

    /*
     * 优先取**精确同名**的点。
     *
     * 这条规则是被真实错误逼出来的：搜「哈巴雪山」会同时命中
     * 「哈巴雪山」（山峰）、「哈巴雪山大本营」「哈巴雪山新大本营」（营地）。
     * 只按 OSM id 排序的话，可能把营地当成了山峰 —— 轨迹就画错了。
     * 精确同名几乎没有歧义，先用它，剩下的才退到"取最早录入的"。
     */
    const exact = cands.find((nd) => nd.name === spec.exact);
    const hit =
      exact ??
      cands.sort((a, b) => Number(a.osmId.split("/")[1]) - Number(b.osmId.split("/")[1]))[0];
    out.set(spec, hit);
  }
  return out;
}

/**
 * 步行路由：在已验证的点位之间，沿 OSM 实测山径求解路径。
 *
 * 为什么用路由而不是找现成 GPX：
 *   现成的 GPX 要么要登录（两步路 / Wikiloc），要么根本找不到。
 *   而 OSM 里已经测绘了大量山径（highway=path），
 *   `routing.openstreetmap.de` 的 foot 档位就是沿着这些山径求解的 ——
 *   免费、免 key、几何是真的。
 *
 * ⚠ 它求解出的是"OSM 里已测绘山径上的路径"，**不一定等于实际徒步路线**：
 *   真实路线可能包含未测绘的野径、也无从知道当年那支队伍走了哪条支沟。
 *   所以它是 osm_routed，与 osm_relation（别人真实走过的轨迹）分开记。
 */
async function routeOnFoot(
  points: [number, number][],
): Promise<{ track: [number, number][]; totalKm: number; badSegments: number } | null> {
  if (points.length < 2) return null;

  const track: [number, number][] = [];
  let totalKm = 0;
  let badSegments = 0;

  /*
   * **逐段路由，而不是整条一次性求解。**
   *
   * 一次性求解时，只要有一段山径在 OSM 里不连通，引擎就会整条绕远路 ——
   * 实测长坪沟因此算出 62.8 km，而这条线实际是 35.7 km：
   * 它绕开了叉子沟垭口，走了山下的公路。
   * 那种轨迹比直线更危险，因为它看起来像真的。
   *
   * 逐段之后，可以单独识别"绕远的那一段"并处理它。
   */
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const straight = haversine(a, b);
    const url =
      `https://routing.openstreetmap.de/routed-foot/route/v1/foot/` +
      `${a[1].toFixed(5)},${a[0].toFixed(5)};${b[1].toFixed(5)},${b[0].toFixed(5)}` +
      `?overview=full&geometries=geojson`;

    let seg: [number, number][] | null = null;
    try {
      const ck = cachePath(`osrm:${url}`);
      let raw: string;
      if (fs.existsSync(ck)) {
        raw = fs.readFileSync(ck, "utf8");
      } else {
        raw = curlGet(url, 60);
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(ck, raw);
      }
      const d = JSON.parse(raw) as {
        code?: string;
        routes?: { distance: number; geometry: { coordinates: [number, number][] } }[];
      };
      if (d.code === "Ok" && d.routes?.length) {
        const km = d.routes[0].distance / 1000;
        const ratio = straight > 0.05 ? km / straight : 1;
        /*
         * 绕行比守卫。山径蜿蜒 1.5~2 倍很正常（盘山路、之字形爬升），
         * 但超过 3 倍几乎只可能是"这段山径在 OSM 里不连通，引擎绕了远路"。
         * 那种情况下宁可画直线 —— 直线至少不会假装自己贴着路走。
         */
        if (ratio <= 2.2) {
          seg = d.routes[0].geometry.coordinates.map(
            ([lon, lat]) => [lat, lon] as [number, number],
          );
          totalKm += km;
        } else {
          badSegments += 1;
          console.log(
            `     ⚠ 第 ${i + 1} 段绕行 ${ratio.toFixed(1)} 倍（${km.toFixed(0)}km vs 直线 ${straight.toFixed(0)}km），判定山径不连通，该段退回直线`,
          );
        }
      }
    } catch {
      /* 单段失败就退回直线，不影响其他段 */
    }

    if (seg) {
      track.push(...(track.length > 0 ? seg.slice(1) : seg));
    } else {
      // 直线兜底：起终点本身是真实点位，只是中间没有形状
      track.push(a);
      if (i === points.length - 2) track.push(b);
      totalKm += straight;
    }
  }

  return { track, totalKm, badSegments };
}

/**
 * 沿轨迹等距取 n 个点，向 Open-Meteo 查真实地形高程。
 * 一次最多 100 个坐标，所以要分块。
 */
async function sampleElevation(
  points: [number, number][],
  n: number,
): Promise<{ km: number; altM: number }[]> {
  const idx = Array.from({ length: n }, (_, i) => Math.round((i * (points.length - 1)) / (n - 1)));
  const picked = idx.map((i) => points[i]);

  // 累计里程
  const cum: number[] = [0];
  for (let i = 1; i < picked.length; i++) {
    cum.push(cum[i - 1] + haversine(picked[i - 1], picked[i]));
  }

  const out: { km: number; altM: number }[] = [];
  const CHUNK = 90;
  for (let start = 0; start < picked.length; start += CHUNK) {
    const chunk = picked.slice(start, start + CHUNK);
    const lats = chunk.map((p) => p[0].toFixed(5)).join(",");
    const lons = chunk.map((p) => p[1].toFixed(5)).join(",");
    const j = { elevation: await fetchElevations(lats.split(",").map(Number), lons.split(",").map(Number)) };
    j.elevation.forEach((altM, k) => {
      out.push({ km: Math.round(cum[start + k] * 10) / 10, altM });
    });
    await sleep(400);
  }
  return out;
}

/**
 * 采样三维地形网格
 * ================
 *
 * 剖面只需要沿轨迹的一条线，三维地形要的是**面**。所以这里在路线外接框上
 * 铺一块网格，逐点向 Open-Meteo 的 DEM 取高程。
 *
 * 网格形状按实际公里数算，不按度数：纬度 1° ≈ 111km，而经度 1° 在 30°N
 * 只有 111×cos(30°) ≈ 96km。直接按度数均分的话，画出来的地形会被**东西向压扁**。
 */
/**
 * 向 Open-Meteo 取一批高程，带**限流退避**。
 *
 * 免费档有每分钟请求上限，超了会返回
 * `{"error":true,"reason":"Minutely API request limit exceeded"}`。
 * 这个错误必须单独识别并等待重试 —— 当成普通失败跳过的话，
 * 后面每条线都会连着失败，最后得到一堆"没有地形"的路线，
 * 而真实原因是我们自己把接口打爆了。
 */
async function fetchElevations(
  lats: number[],
  lons: number[],
  attempts = 4,
): Promise<number[]> {
  const url =
    `https://api.open-meteo.com/v1/elevation?latitude=${lats.map((v) => v.toFixed(5)).join(",")}` +
    `&longitude=${lons.map((v) => v.toFixed(5)).join(",")}`;

  const ck = cachePath(`dem:${url}`);
  if (fs.existsSync(ck)) {
    return (JSON.parse(fs.readFileSync(ck, "utf8")) as { elevation: number[] }).elevation;
  }

  let lastErr: Error = new Error("未尝试");
  for (let i = 0; i < attempts; i++) {
    try {
      const raw = curlGet(url, 60);
      const j = JSON.parse(raw) as { elevation?: number[]; reason?: string };
      if (Array.isArray(j.elevation)) {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(ck, JSON.stringify(j));
        return j.elevation;
      }
      const reason = j.reason ?? raw.slice(0, 120);
      lastErr = new Error(reason);

      /*
       * 小时级限流必须**立刻停下**，不能等。
       *
       * Open-Meteo 免费档有两道闸：分钟级与小时级。分钟级的等 20 秒就过去了，
       * 但小时级的要等最多一小时 —— 用 20 秒退避空转只会把整个采集卡死在这里，
       * 而且看起来像"卡住"而不是"被限流"，极难排查（实测就这样空转了十几分钟）。
       *
       * 响应本身是落盘缓存的，所以直接退出、过一小时再跑同一个命令即可断点续采，
       * 已完成的不会重取。
       */
      if (/hourly/i.test(reason)) {
        throw new Error(
          `Open-Meteo 小时级配额已用尽：${reason}\n` +
            `  已完成的网格都已缓存，过一段时间重新运行同一条命令即可断点续采。`,
        );
      }

      const waitMs = /limit exceeded/i.test(reason) ? 20_000 : 3_000;
      console.log(`     · DEM 限流/异常（${reason.slice(0, 48)}），${waitMs / 1000}s 后重试`);
      await sleep(waitMs);
    } catch (e) {
      lastErr = e as Error;
      await sleep(3_000);
    }
  }
  throw lastErr;
}

async function sampleTerrain(
  points: [number, number][],
  target = 420,
): Promise<{ bbox: [number, number, number, number]; nx: number; ny: number; alts: number[] } | null> {
  if (points.length < 2) return null;

  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;

  // 留 8% 边距，免得轨迹贴着图边
  const padLat = (Math.max(...lats) - Math.min(...lats)) * 0.08 + 0.01;
  const padLon = (Math.max(...lons) - Math.min(...lons)) * 0.08 + 0.01;
  const S = Math.min(...lats) - padLat;
  const N = Math.max(...lats) + padLat;
  const W = Math.min(...lons) - padLon;
  const E = Math.max(...lons) + padLon;

  // 按公里数算格数，保证格子在东西/南北方向一样宽
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const widthKm = (E - W) * kmPerDegLon;
  const heightKm = (N - S) * kmPerDegLat;
  const area = Math.max(widthKm * heightKm, 1);

  let nx = Math.max(8, Math.round(Math.sqrt((target * widthKm) / heightKm)));
  let ny = Math.max(8, Math.round(target / nx));
  nx = Math.min(nx, 40);
  ny = Math.min(ny, 40);

  const latsAll: number[] = [];
  const lonsAll: number[] = [];
  // 行优先，从南到北 —— 与 alts 的下标约定一致
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      latsAll.push(S + ((N - S) * iy) / (ny - 1));
      lonsAll.push(W + ((E - W) * ix) / (nx - 1));
    }
  }

  const alts: number[] = [];
  const CHUNK = 100; // Open-Meteo 单次上限
  for (let k = 0; k < latsAll.length; k += CHUNK) {
    const la = latsAll.slice(k, k + CHUNK).map((v) => v.toFixed(5)).join(",");
    const lo = lonsAll.slice(k, k + CHUNK).map((v) => v.toFixed(5)).join(",");
    const elev = await fetchElevations(
      latsAll.slice(k, k + CHUNK),
      lonsAll.slice(k, k + CHUNK),
    );
    alts.push(...elev.map((v) => Math.round(v)));
    // 块间留够间隔，别去撞对方的每分钟上限
    await sleep(900);
  }

  if (alts.length !== nx * ny) return null;
  const area2 = area; // 仅用于避免未使用告警
  void area2;
  return {
    bbox: [
      Number(S.toFixed(5)),
      Number(W.toFixed(5)),
      Number(N.toFixed(5)),
      Number(E.toFixed(5)),
    ],
    nx,
    ny,
    alts,
  };
}

/* ────────────────────────  几何工具  ──────────────────────── */

const R = 6371;
function haversine(a: [number, number], b: [number, number]): number {
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 均匀抽稀到最多 max 个点（比 DP 简单可靠，轨迹显示够用） */
function decimate(pts: [number, number][], max: number): [number, number][] {
  if (pts.length <= max) return pts;
  const step = (pts.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => pts[Math.round(i * step)]);
}

/* ────────────────────────  主流程  ──────────────────────── */

const TARGET_TRACK_POINTS = 400;
const ELEVATION_SAMPLES = 140;

async function processRoute(cfg: RouteConfig) {
  const file = path.join(ROUTES_DIR, `${cfg.id}.json`);
  if (!fs.existsSync(file)) return console.log(`  ✗ ${cfg.id}: 文件不存在`);
  const route = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  const name = String(route.name ?? cfg.id);

  console.log(`\n  ── ${name} (${cfg.id}) ──`);

  let track: [number, number][] = [];
  let quality: "osm_relation" | "osm_routed" | "osm_waypoints" | "none" = "none";
  const osmIds: string[] = [];
  const waypoints: Record<string, unknown>[] = [];

  /* ① 先试 OSM 关系 */
  if (cfg.relationId !== null) {
    try {
      const rel = await fetchRelationTrack(cfg.relationId);
      track = rel.points;
      quality = "osm_relation";
      osmIds.push(`relation/${cfg.relationId}`);
      console.log(`     ✓ OSM 关系「${rel.name}」 原始 ${rel.points.length} 点`);
    } catch (e) {
      console.log(`     ✗ 关系 ${cfg.relationId} 获取失败: ${(e as Error).message}`);
    }
    await sleep(1200);
  }

  /* ② 没有关系则用具名点位 */
  if (quality === "none" && cfg.waypoints) {
    try {
      const found = await fetchWaypointNodes(cfg.waypoints, cfg.bbox);
      for (const wp of cfg.waypoints) {
        const n = found.get(wp);
        if (!n) {
          console.log(`     · 点位「${wp.label}」未在 OSM 找到`);
          continue;
        }
        waypoints.push({
          name: wp.label,
          lat: Number(n.lat.toFixed(5)),
          lon: Number(n.lon.toFixed(5)),
          altitudeM: null, // 稍后由 DEM 填
          kind: wp.kind,
          day: wp.day,
          osmId: n.osmId,
          note: n.name !== wp.label ? `OSM 名称：${n.name}` : null,
        });
        osmIds.push(n.osmId);
        console.log(`     ✓ ${wp.label} → ${n.lat.toFixed(4)},${n.lon.toFixed(4)}  (${n.osmId})`);
      }
    } catch (e) {
      console.log(`     ✗ 点位批量查询失败: ${(e as Error).message}`);
    }
    await sleep(900);
    if (waypoints.length >= 2) {
      // 先试沿真实山径求解；失败才退回直线示意
      try {
        const routed = await routeOnFoot(
          waypoints.map((w) => [w.lat as number, w.lon as number]),
        );
        if (routed && routed.track.length > 2) {
          track = routed.track;
          /*
           * 只要**有任何一段**因为山径不连通而退回直线，整条轨迹就降级标成
           * `osm_waypoints`（点位示意） —— 界面上会画虚线。
           *
           * 这是刻意"低报"：一条 80% 真实山径 + 20% 直线的混合轨迹，
           * 如果标成"沿山径求解"，用户会以为整条都能照着走；
           * 标成"点位示意"最多是低估了它，而低估不会让人在山里迷路。
           */
          quality = routed.badSegments === 0 ? "osm_routed" : "osm_waypoints";
          if (routed.badSegments > 0) {
            console.log(`     · ${routed.badSegments} 段退回直线 → 整条降级为「点位示意」`);
          }
          // 与已核实的里程对比 —— 差太多说明有段绕远了，值得人工看一眼
          const known = (route.intensity as { distanceKm: number | null }).distanceKm;
          if (known && routed.totalKm > known * 1.6) {
            console.log(
              `     ⚠ 路由总长 ${routed.totalKm.toFixed(0)}km 远大于已核实里程 ${known}km，请检查是否有段绕远`,
            );
          }
          if (routed.badSegments === 0) console.log("     · 全部路段均沿已测绘山径连通");
        }
      } catch (e) {
        console.log(`     · 步行路由失败，退回直线示意：${(e as Error).message.slice(0, 60)}`);
      }
      if (quality === "none") {
        track = waypoints.map((w) => [w.lat as number, w.lon as number]);
        quality = "osm_waypoints";
      }
    }
  }

  if (quality === "none") {
    console.log(`     → 无几何数据（quality=none）`);
  }

  /* ③ 抽稀 + 采样真实高程 */
  let elevation: { km: number; altM: number }[] = [];
  let terrainData: {
    bbox: [number, number, number, number];
    nx: number;
    ny: number;
    alts: number[];
    source: string;
  } | null = null;
  if (track.length >= 2) {
    track = decimate(track, TARGET_TRACK_POINTS);
    try {
      elevation = await sampleElevation(track, ELEVATION_SAMPLES);
      const alts = elevation.map((e) => e.altM);
      console.log(
        `     ✓ DEM 采样 ${elevation.length} 点，海拔 ${Math.min(...alts)}~${Math.max(...alts)} m`,
      );
      // 点位海拔直接用同一次 DEM 服务查（点位少，单独查更准）
      if (waypoints.length > 0) {
        const lats = waypoints.map((w) => (w.lat as number).toFixed(5)).join(",");
        const lons = waypoints.map((w) => (w.lon as number).toFixed(5)).join(",");
        const wpUrl = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
        const wpCache = cachePath(`elev:${wpUrl}`);
        const raw = fs.existsSync(wpCache) ? fs.readFileSync(wpCache, "utf8") : curlGet(wpUrl, 60);
        if (!fs.existsSync(wpCache)) {
          fs.mkdirSync(CACHE_DIR, { recursive: true });
          fs.writeFileSync(wpCache, raw);
        }
        const j = JSON.parse(raw) as { elevation: number[] };
        waypoints.forEach((w, i) => {
          w.altitudeM = j.elevation?.[i] ?? null;
        });
      }
    } catch (e) {
      console.log(`     ✗ DEM 采样失败: ${(e as Error).message}`);
    }
    await sleep(600);

    // 三维地形网格
    try {
      const terrain = await sampleTerrain(track);
      if (terrain) {
        terrainData = {
          ...terrain,
          source: "Copernicus DEM via Open-Meteo（地形高程，不含植被与建筑）",
        };
        const t = terrain.alts;
        console.log(
          `     ✓ 三维地形 ${terrain.nx}×${terrain.ny} 网格，海拔 ${Math.min(...t)}~${Math.max(...t)} m`,
        );
      }
    } catch (e) {
      console.log(`     ✗ 三维地形采样失败: ${(e as Error).message.slice(0, 70)}`);
    }
    await sleep(400);
  }

  const geometry = {
    quality,
    track: track.map((p) => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]),
    waypoints,
    elevation,
    attribution:
      quality === "none"
        ? null
        : "轨迹与点位 © OpenStreetMap contributors（ODbL）；地形高程 © Open-Meteo / Copernicus DEM",
    osmIds,
    note: cfg.note ?? null,
    terrain: terrainData,
  };

  if (WRITE) {
    route.geometry = geometry;
    fs.writeFileSync(file, JSON.stringify(route, null, 2) + "\n");
    console.log(`     → 已写入（track ${geometry.track.length} 点, waypoints ${waypoints.length}, elev ${elevation.length}）`);
  } else {
    console.log(
      `     → [dry-run] quality=${quality}, track=${geometry.track.length}, waypoints=${waypoints.length}, elev=${elevation.length}`,
    );
  }
}

async function main() {
  console.log(`\nhikeer · 轨迹与地形采集${WRITE ? "" : "（dry-run，不写文件）"}\n`);
  const list = ONLY.length > 0 ? CONFIG.filter((c) => ONLY.includes(c.id)) : CONFIG;
  for (const cfg of list) {
    try {
      await processRoute(cfg);
    } catch (e) {
      console.log(`  ✗ ${cfg.id} 失败: ${(e as Error).message}`);
    }
    await sleep(800);
  }
  console.log("\n完成。\n");
}

main();
