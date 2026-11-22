/**
 * 从 Wikimedia Commons 采集路线实景照片。
 *
 * **为什么是 Commons，不是别的图床**
 *
 * 这个项目对「可追溯」的要求是硬的：每个准入判定都要能点回官方公告。
 * 照片同理 —— 随手抓一张搜索引擎的图，既不知道作者也不知道许可，
 * 等于在自己的站上放了一张来源不明的图。Commons 上每张图都自带
 * 作者、许可协议、文件页，而且绝大多数是 CC 授权，可以合法展示，
 * 只要按协议署名。
 *
 * 所以 `photos[]` 里 author / license / pageUrl 是必填的：
 * 缺了任何一项，这张图就不该出现在页面上。宁可不上图。
 *
 * **采集策略**
 *
 * 1. 文本搜索：用路线名与别名（英文优先）在 Commons 的 File 命名空间搜。
 *    对知名路线（Tour du Mont Blanc、Milford Track）命中率很高。
 * 2. 过滤：必须是位图、够大、横幅比例、不是地图/示意图、有许可信息。
 *    「不是地图」这条很重要 —— Commons 上大量路线图也叫 "Tour du Mont Blanc"，
 *    但我们已经有真实地图了，再来一张示意图只会混淆。
 * 3. 排序：标题里含路线关键词的优先，其次分辨率高的。
 *
 * 用法：
 *   pnpm tsx scripts/collect-photos.ts                 # dry-run，看会采到什么
 *   pnpm tsx scripts/collect-photos.ts --write         # 写入 data/routes/*.json
 *   pnpm tsx scripts/collect-photos.ts tour-du-mont-blanc --write
 *   pnpm tsx scripts/collect-photos.ts --refresh       # 忽略缓存
 *
 * 写入方式与 collect-geometry 一致：只改 `photos` 一个字段，其余原样保留。
 * 采不到就写空数组 —— 空数组表示「还没采到」，界面不显示入口，
 * 而不是显示一个空画廊。
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { RouteSchema, type Photo } from "../src/lib/schema";

const ROOT = process.cwd();
const ROUTES_DIR = path.join(ROOT, "data", "routes");
const CACHE_DIR = path.join(ROOT, ".cache", "photos");

const ARGS = process.argv.slice(2);
const WRITE = ARGS.includes("--write");
const REFRESH = ARGS.includes("--refresh");
const ONLY = ARGS.filter((a) => !a.startsWith("--"));

const TODAY = "2026-11-22";
const MAX_PHOTOS = 6;
const UA = "hikeer/0.1 (https://hikeer.vip; hiking route library)";

/* ────────────────────────  网络  ──────────────────────── */

/**
 * curl 取文本。
 *
 * 用 curl 而不是 Node 的 fetch：这台机器上 fetch 偶尔会在 TLS 阶段挂住
 * 而 curl 正常，采集脚本已经在几何那边吃过一次亏。
 *
 * 显式清掉代理环境变量：本机的 127.0.0.1:1097 代理经常是死的，
 * 继承到子进程里会让每个请求都以「Failed to connect to 127.0.0.1 port 1097」
 * 失败，而报错信息完全看不出是代理的问题。
 */
/**
 * 本机代理。**Commons 的 API 域名在这台机器上直连不通**
 * （`commons.wikimedia.org` 一律 000 超时，而图片 CDN `upload.wikimedia.org`
 * 直连正常），必须走代理。代理本身会时不时挂掉、过一阵又被拉起来，
 * 所以每个采集脚本都要先探一下，别假定它一定在或一定不在。
 */
const PROXY_CANDIDATES = [
  "http://127.0.0.1:1097",
  "http://127.0.0.1:7890",
  "http://127.0.0.1:1080",
];

function detectProxy(): string | null {
  for (const p of PROXY_CANDIDATES) {
    try {
      const code = execFileSync(
        "curl",
        ["-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "3", "-x", p, "https://commons.wikimedia.org/w/api.php?action=query"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      if (code === "200") return p;
    } catch {
      /* 这个端口没代理，试下一个 */
    }
  }
  return null;
}

let PROXY: string | null = null;

function curlGet(url: string): string {
  const env = { ...process.env };
  for (const k of [
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NODE_USE_ENV_PROXY",
  ]) {
    delete env[k];
  }
  const args = ["-sS", "--max-time", "45", "-H", `User-Agent: ${UA}`];
  if (PROXY) args.push("-x", PROXY);
  args.push(url);
  return execFileSync("curl", args, {
    encoding: "utf8",
    env,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * 请求间隔。
 *
 * Wikimedia 对无 key 的 API 调用有速率限制，连续打会返回
 * 「You are making too many requests to the API」。实测 1.5 秒一次是安全的，
 * 一条路线 3–4 次请求，56 条大概两三分钟 —— 慢一点比被限流强。
 */
const REQUEST_GAP_MS = 1500;
let lastRequestAt = 0;

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

/** 两次请求之间至少隔 REQUEST_GAP_MS，避免自己把自己限流 */
async function throttle(): Promise<void> {
  const wait = lastRequestAt + REQUEST_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

function cachePath(key: string): string {
  const h = crypto.createHash("sha256").update(key).digest("hex").slice(0, 40);
  return path.join(CACHE_DIR, `${h}.json`);
}

async function fetchJson(url: string): Promise<unknown> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const ck = cachePath(url);
  if (!REFRESH && fs.existsSync(ck)) {
    return JSON.parse(fs.readFileSync(ck, "utf8"));
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle();
    const raw = curlGet(url);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /*
       * 不是 JSON 的返回基本只有两种：限流说明文本、以及 5xx 错误页。
       * 原样把开头打出来 —— 上一版把这里吞成「搜不到照片」，
       * 于是一整轮采集全空还看不出是被限流了。
       */
      if (/too many requests|ratelimited/i.test(raw)) {
        console.log("     · 被 Wikimedia 限流，等 20 秒重试");
        await sleep(20_000);
        continue;
      }
      throw new Error(`Commons 返回非 JSON：${raw.slice(0, 140)}`);
    }
    const err = (parsed as { error?: { code?: string; info?: string } }).error;
    if (err) {
      if (/rate|throttl/i.test(`${err.code ?? ""} ${err.info ?? ""}`)) {
        console.log("     · 被 Wikimedia 限流，等 20 秒重试");
        await sleep(20_000);
        continue;
      }
      throw new Error(`Commons API 报错：${err.code ?? ""} ${err.info ?? ""}`);
    }
    fs.writeFileSync(ck, JSON.stringify(parsed));
    return parsed;
  }
  throw new Error("Commons API 连续 3 次限流，放弃这次查询");
}

/* ────────────────────────  Commons  ──────────────────────── */

interface CommonsPage {
  title?: string;
  imageinfo?: {
    thumburl?: string;
    descriptionurl?: string;
    url?: string;
    width?: number;
    height?: number;
    mime?: string;
    extmetadata?: Record<string, { value?: unknown }>;
  }[];
}

/** extmetadata 的值经常是 HTML 片段（作者名里带 <a> 标签），要剥成纯文本 */
function stripHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function meta(page: CommonsPage, key: string): string | null {
  const v = page.imageinfo?.[0]?.extmetadata?.[key]?.value;
  if (v === null || v === undefined) return null;
  const s = stripHtml(String(v));
  return s.length > 0 ? s : null;
}

/**
 * 文件名里出现这些词的一律不要：我们要的是风景，不是地图。
 *
 * 为什么专门排除地图：Commons 上每条知名路线都有一堆 GPS 轨迹图和示意地图，
 * 它们和路线名高度相关，搜索排序里经常排在实景照片前面。但这个站点
 * 已经有真实地形图和剖面了，再放一张示意图上去只会让人以为地图有两套。
 */
/**
 * 标题里出现这些词的排除。
 *
 * 分三类：
 * ① 地图/示意图 —— 本站已有真实地形图，再来一张示意图会让人以为地图有两套。
 * ② 路标/指示牌/道路 —— Commons 上「步道」类目里大量照片拍的是路标杆、
 *    法国 RD 省道、停车场指示牌。它们确实是「这条线上的东西」，但用户点开
 *    实景是想看风景，不是看一块写着 GR5 的木牌。
 * ③ 人物特写 —— 「Woman in Camino de Santiago」这类照片主体是人，
 *    出现在风景画廊里会让人以为点错了页面。
 */
const NON_SCENERY =
  /\b(map|carte|karte|mapa|mappa|mappe|topograph\w*|location|sketch|diagram|route map|itinerary|profile)\b|\b(balise|sign|signpost|panneau|marker|plaque|board|poster|stamp|coin|logo|badge)\b|\b(man|woman|men|women|people|person|portrait|selfie|hiker|climber|tourist)\b|\b(rd|rn|d)\s?\d{2,4}\b|\b(painting|mural|fresco|drawing|engraving|lithograph|woodblock|manuscript|illustration|woodcut|sketchbook)\b|\b(dynasty|han|tang|song|ming|qing)\b|migration route/i;

/** 标题里没有实景线索的也排除 */
const BAD_TITLE = /\.(svg|gif)$/i;

function toPhoto(page: CommonsPage, why?: Map<string, number>): Photo | null {
  const drop = (reason: string): null => {
    if (why) why.set(reason, (why.get(reason) ?? 0) + 1);
    return null;
  };
  const info = page.imageinfo?.[0];
  const title = page.title;
  if (!info || !title) return drop("没有 imageinfo");
  if (!info.thumburl || !info.descriptionurl) return drop("缺缩略图/文件页");
  if (!info.mime?.startsWith("image/")) return drop("不是图片");
  if (BAD_TITLE.test(title)) return drop("svg/gif");
  if (NON_SCENERY.test(title.replace(/^File:/, ""))) return drop("标题像地图/示意");
  const w = info.width ?? 0;
  const h = info.height ?? 0;
  // 竖构图在画廊里会把版式拉垮，且路线风景大多是横幅；要求至少接近 4:3
  if (w < 1000 || h <= 0 || w / h < 1.1) return drop("尺寸/构图不合适");

  const license = meta(page, "LicenseShortName");
  if (!license) return drop("没有许可信息");

  return {
    title: title.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, ""),
    thumbUrl: info.thumburl,
    pageUrl: info.descriptionurl,
    author: meta(page, "Artist"),
    license,
    licenseUrl: meta(page, "LicenseUrl"),
    fetchedAt: TODAY,
  };
}

/**
 * 按关键词搜图。
 *
 * `gsrsearch` 里显式加 `filetype:bitmap` —— 不加的话会混进 PDF、SVG、
 * 甚至视频缩略图，后面还要再过滤一遍。
 */
async function searchByText(term: string): Promise<CommonsPage[]> {
  const q = encodeURIComponent(`filetype:bitmap ${term}`);
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&format=json` +
    `&generator=search&gsrsearch=${q}&gsrnamespace=6&gsrlimit=30` +
    `&prop=imageinfo&iiprop=url|extmetadata|size|mime&iiurlwidth=1000`;
  const j = (await fetchJson(url)) as { query?: { pages?: Record<string, CommonsPage> } };
  return Object.values(j.query?.pages ?? {});
}

/** 取路线的英文检索词：别名里的 ASCII 名优先，其次中文名 */
/**
 * 中国路线的手工检索词。
 *
 * 这些路线的别名全是中文，Commons 的类目名却是「Siguniang」「Mount Wutai」
 * 这类英文/拼音写法，靠中文名一条都搜不到（8 条中国线全空就是这么来的）。
 * 每条给一到两个 Commons 上确实存在的写法 —— 这里不猜，是先搜过再写下来的。
 */
const TERM_OVERRIDES: Record<string, string[]> = {
  "baima-xueshan-traverse": ["Baima Snow Mountain", "白马雪山"],
  "cangshan-yudai-trail": ["Cangshan", "Dali Cangshan"],
  "changpinggou-bipenggou-traverse": ["Changping Valley", "Siguniang"],
  "qizanggou": ["Qizang", "Zhagana Sichuan"],
  "siguniang-dafeng": ["Siguniang", "Mount Siguniang"],
  "wusun-gudao": ["Wusun", "Tianshan Kyrgyz"],
  "wutai-loop": ["Mount Wutai", "Wutai Shan"],
  "yala-xueshan-traverse": ["Yala Mountain Sichuan", "雅拉雪山"],
  // 意大利/冰岛/罗马尼亚这三条的别名排序会把缩写或长地名排到最前，
  // 而 Commons 上的标题写的是 "GR 20"（中间有空格）、"Laugavegur"、"Fagaras"。
  "gr20-corsica": ["Corsica mountains", "GR 20"],
  "laugavegur": ["Laugavegur", "Landmannalaugar"],
  "fagaras-ridge": ["Fagaras", "Fagaras Mountains"],
  "aconcagua-base-camp": ["Aconcagua", "Plaza de Mulas"],
  "daisetsuzan": ["Daisetsuzan", "Asahidake"],
  "fansipan": ["Fansipan", "Sapa Vietnam"],
  "fimmvorduhals": ["Fimmvörðuháls", "Thorsmork"],
  "hallasan-seongpanak": ["Hallasan", "Hallasan National Park"],
  "yakushima-arakawa": ["Yakushima", "Jomon Sugi"],
};

function searchTerms(id: string, name: string, aliases: string[]): string[] {
  const override = TERM_OVERRIDES[id];
  if (override) return override.slice(0, 4);
  const ascii = aliases.filter((a) => /[A-Za-z]{3}/.test(a));
  // 名字越长越具体：'TMB' 这种缩写搜出来全是别的东西
  ascii.sort((a, b) => b.length - a.length);
  const terms = [...ascii, name].filter((t) => t.trim().length > 0);
  return terms.slice(0, 4);
}

/**
 * 打分排序。
 *
 * 判据很简单：标题里含检索词的原词（长度 ≥4 的词元）加分 ——
 * 搜 "Tour du Mont Blanc" 时，Blandine 拍的那张 "Massif du Mont-Blanc" 比
 * 一张恰好同名的肖像更可能是我们要的。
 */
function score(photo: Photo, terms: string[]): number {
  const t = photo.title.toLowerCase();
  let s = 0;
  for (const term of terms) {
    for (const word of term.toLowerCase().split(/[^a-z0-9]+/)) {
      if (word.length >= 4 && t.includes(word)) s += 2;
    }
  }
  if (photo.author) s += 1;
  return s;
}

async function collectForRoute(route: { id: string; name: string; aliases: string[] }): Promise<Photo[]> {
  const terms = searchTerms(route.id, route.name, route.aliases ?? []);
  const seen = new Set<string>();
  const cands: { photo: Photo; s: number; primary: number }[] = [];
  for (const term of terms) {
    let pages: CommonsPage[] = [];
    try {
      pages = await searchByText(term);
    } catch (e) {
      console.log(`     · 搜「${term}」失败：${(e as Error).message.slice(0, 80)}`);
      continue;
    }
    const why = new Map<string, number>();
    for (const p of pages) {
      const photo = toPhoto(p, why);
      if (!photo) continue;
      const k = photo.title.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const primaryTerm = terms[0] ? [terms[0]] : terms;
      cands.push({
        photo,
        s: score(photo, terms),
        primary: score(photo, primaryTerm),
      });
    }
    const dropped = [...why.entries()].map(([k, v]) => `${k}×${v}`).join("，");
    const kept = cands.length;
    console.log(`     · 搜「${term}」→ ${pages.length} 个文件，滤掉：${dropped || "无"}`);
  }
  /*
   * 只保留「标题里确实出现了路线关键词」的图。
   *
   * 不加这条时，搜 "Milford Track" 会混进 1906 年新西兰游记里的插页扫描图
   * （名字叫 "Emerald Hours in New Zealand… · Lowth · 208.jpg"，许可还是
   * Public domain，单看元数据完全合法）—— 一张黑白书页照出现在路线页上，
   * 比没有照片更糟。关键词打分 ≥2 才算命中。
   */
  cands.sort((a, b) => b.s - a.s);

  /*
   * 去重之后再按「同一位摄影师最多 2 张、同一系列标题最多 2 张」挑选。
   *
   * 不加这条时，环勃朗峰选出来的 6 张全是同一个人同一天拍的
   * "GR5 - GRP Tour du Pays du Mont Blanc (51052592351)" 系列连拍 ——
   * 六张缩略图摆在一起像是同一张图重复了六遍，画廊反而更没信息量。
   * 选照片的目标是「让人看到这条线的不同面貌」，不是「把搜索结果前 6 个填满」。
   */
  const picked: Photo[] = [];
  const perAuthor = new Map<string, number>();
  const perSeries = new Map<string, number>();
  /*
   * 门槛只看**主检索词**（terms[0]），不看过路词。
   *
   * 原来只要命中任意一个检索词就收。中国路线加手工检索词之后立刻出问题：
   * 搜「Wusun / Tianshan Kyrgyz」时，「Kyrgyzstan - Alatau mountains」只因为
   * 标题里有 kyrgyz 就被收进来 —— 那是吉尔吉斯斯坦的另一条山脉。
   * 主检索词才是这条路线的名字，其余词只用来排序加分。
   * 宁可一条线只出 1 张对的照片，也不要 6 张不对的。
   */
  for (const c of cands) {
    if (c.primary < 2) continue;
    const author = c.photo.author ?? "未知";
    const series = c.photo.title.toLowerCase().split(/[\s(]+/).slice(0, 3).join(" ");
    if ((perAuthor.get(author) ?? 0) >= 2) continue;
    if ((perSeries.get(series) ?? 0) >= 2) continue;
    perAuthor.set(author, (perAuthor.get(author) ?? 0) + 1);
    perSeries.set(series, (perSeries.get(series) ?? 0) + 1);
    picked.push(c.photo);
    if (picked.length >= MAX_PHOTOS) break;
  }
  return picked;
}

/* ────────────────────────  主流程  ──────────────────────── */

async function main(): Promise<void> {
  console.log("\nhikeer · 实景照片采集（Wikimedia Commons）\n");
  PROXY = detectProxy();
  console.log(
    PROXY
      ? `  代理：${PROXY}（Commons API 直连不通，必须走代理）`
      : "  代理：未探测到可用代理 —— Commons API 大概率直连不通，本脚本会全部失败",
  );
  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(ROUTES_DIR, f))
    .filter((f) => {
      const id = path.basename(f, ".json");
      return ONLY.length === 0 || ONLY.includes(id);
    })
    .sort();

  let withPhotos = 0;
  let empty = 0;
  for (const file of files) {
    const id = path.basename(file, ".json");
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    const route = RouteSchema.parse(raw);
    process.stdout.write(`  ── ${route.name} (${id}) ──\n`);
    const photos = await collectForRoute(route);
    if (photos.length === 0) {
      empty += 1;
      console.log("     ✗ 没搜到合适的实景图（不写占位图，界面会隐藏入口）");
      if (WRITE) {
        writeBack(file, raw, route, []);
      }
      continue;
    }
    withPhotos += 1;
    console.log(`     ✓ ${photos.length} 张：`);
    for (const p of photos) {
      console.log(
        `        · ${p.title.slice(0, 52)}  [${p.license} · ${(p.author ?? "未署名").slice(0, 24)}]`,
      );
    }
    if (WRITE) {
      writeBack(file, raw, route, photos);
    }
  }

  console.log(
    `\n完成。采到照片 ${withPhotos} 条，没有可用照片 ${empty} 条。` +
      (WRITE ? "" : "（dry-run，未写文件；加 --write 才写入）"),
  );
}

function writeBack(
  file: string,
  raw: Record<string, unknown>,
  route: { photos: unknown },
  photos: unknown,
): void {
  // 只覆盖 photos，其余字段按原文件原样写回（RouteSchema 的默认值不回填，
  // 否则一次采集会把 56 个文件的历史字段全部改写，diff 没法看）
  const next = { ...raw, photos };
  // 校验一次，确认写出去的东西仍然合法
  RouteSchema.parse({ ...route, photos });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
}

await main();
