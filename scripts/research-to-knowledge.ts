/**
 * 把调研 JSON（研究口径）转成知识层草稿（本项目 schema 口径）。
 *
 * 为什么要有这一步
 * ================
 * 调研产出的是「事实 + 出处」，字段是研究口径：`permits` / `currentStatus` /
 * `season.climate` / `intensity.ascentM` …… 而本项目要的是 `permit.requirements` /
 * `permit.status` / `season.bestMonths` / `intensity.totalAscentM`。
 *
 * 其中**大头是出处**：一条世界路线动辄 15–30 条来源，手工誊写既费时又容易
 * 把 URL 抄错（抄错的 URL 比没有更糟——它看起来像可复核的入口）。所以这部分
 * 必须机器转。
 *
 * 但**判断类字段机器给不了**：难度分级、装备清单、亮点、人群画像、推荐月份
 * 的取舍，这些是编者的判断，写在 EDITORIAL 里，由人填。
 *
 * 产物是草稿：只在 `research/knowledge/<id>.json` **不存在**时生成，
 * 绝不覆盖已经人工审定过的版本。草稿补完 editorial 后跑
 * `pnpm tsx scripts/apply-knowledge.ts <id>` 校验并合并。
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const RESEARCH_DIR = path.join(ROOT, "research");
const OUT_DIR = path.join(ROOT, "research", "knowledge");

type Conf = "high" | "medium" | "low";

interface ResearchSource {
  title: string;
  url: string;
  site: string;
  type: string;
  publishedAt?: string | null;
  fetchedAt?: string;
}

interface ResearchPermit {
  name?: string;
  mandatory?: boolean | null;
  cost?: string | null;
  where?: string | null;
  leadTime?: string | null;
  note?: string | null;
  sourceUrl?: string | null;
}

interface ResearchRoute {
  id: string;
  name: string;
  permits?: ResearchPermit[];
  currentStatus?: { verdict?: string; note?: string | null; sourceUrl?: string | null };
  season?: Record<string, unknown>;
  intensity?: Record<string, unknown>;
  access?: Record<string, unknown>;
  logistics?: Record<string, unknown>;
  safety?: Record<string, unknown>;
  experience?: Record<string, unknown>;
  sources?: ResearchSource[];
}

/**
 * 来源类型映射。
 * 调研用的是「官方-地方旅游局」这种中文细分标签，而 schema 只允许 6 个枚举值，
 * 所以必须收敛。顺序即优先级：越具体的匹配放前面。
 */
const SOURCE_TYPE_RULES: Array<[RegExp, string]> = [
  [/地图|轨迹|osm|gpx|wikiloc|gps/i, "地图/轨迹库"],
  [/个人|博客|blog|游记|日记|vlog/i, "个人游记"],
  [/商业|俱乐部|旅行社|tour\s*operator|expedition/i, "商业俱乐部"],
  [/攻略|汇总|指南集|alltrails|komoot|wikivoyage/i, "攻略集合站"],
  // 「官方-机场 / 官方-交通运营方 / 官方-地方旅游局」→ 景区/管理方
  [/机场|交通|铁路|巴士|公交|航空|旅游局|观光|観光|公园管理|景区|管理方|协会/i, "景区/管理方"],
  // 剩下的官方（政府、部委、公告）→ 官方公告
  [/官方|政府|県|县|市|部|局|署|公告|通知|公告/i, "官方公告"],
];

function mapSourceType(raw: string): string {
  for (const [re, mapped] of SOURCE_TYPE_RULES) if (re.test(raw)) return mapped;
  return "攻略集合站";
}

/** 研究口径的 5 档判定 → schema 的 PermitStatus（两套枚举不是一回事，必须显式映射）。 */
function mapStatus(verdict?: string): string | null {
  switch (verdict) {
    case "open":
      return "open";
    case "advisory":
      // advisory 是「能进但有风险」，不是管控；风险交给 windows 表达
      return "open";
    case "restricted":
      return "managed";
    case "blocked":
      return "forbidden";
    default:
      return null;
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** 从推荐月份里抠出 1–12 的月号。研究口径可能是数组、也可能是「3–5、10–11 月」这种串。 */
function parseMonths(v: unknown): number[] {
  if (Array.isArray(v)) {
    const out = new Set<number>();
    for (const m of v) if (typeof m === "number" && m >= 1 && m <= 12) out.add(m);
    return [...out].sort((a, b) => a - b);
  }
  const s = str(v);
  if (!s) return [];
  const out = new Set<number>();
  // 「3-5月」「10–11 月」→ 展开区间
  for (const m of s.matchAll(/(\d{1,2})\s*[-–~至]\s*(\d{1,2})/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 1 && b <= 12 && a <= b) for (let i = a; i <= b; i++) out.add(i);
  }
  for (const m of s.matchAll(/(\d{1,2})\s*月/g)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 12) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** 拼接多段研究文字，去掉重复与空段，过长时截断在句号处。 */
function joinProse(parts: Array<unknown>, maxLen = 320): string | null {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const p of parts) {
    const s = str(p);
    if (!s) continue;
    const key = s.slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(s);
  }
  if (kept.length === 0) return null;
  let out = kept.join(" ");
  if (out.length > maxLen) {
    const cut = out.slice(0, maxLen);
    const lastStop = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf("；"), cut.lastIndexOf(". "));
    out = (lastStop > maxLen * 0.5 ? cut.slice(0, lastStop + 1) : cut) + "…";
  }
  return out;
}

function buildSources(raw: ResearchSource[] | undefined): ResearchSource[] {
  const out: ResearchSource[] = [];
  const seen = new Set<string>();
  for (const s of raw ?? []) {
    if (!s.url || !/^https?:\/\//.test(s.url)) continue;
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    out.push({
      title: s.title || s.site || s.url,
      url: s.url,
      site: s.site || "（未标注站点）",
      type: mapSourceType(s.type ?? ""),
      publishedAt: str(s.publishedAt),
      fetchedAt: str(s.fetchedAt) ?? "2026-11-21",
    });
  }
  return out;
}

/**
 * 编者判断字段。机器给不了，必须人填。
 * 没填的保持 null / 空数组——空着比编一个强。
 */
interface Editorial {
  summary: string;
  /** 官方没给天数时由编者按通行行程写死；给了就以它为准，不要两边各写一份 */
  daysMin?: number | null;
  daysMax?: number | null;
  difficulty?: number | null;
  difficultyRationale?: string | null;
  acclimatizationDays?: number | null;
  okMonths?: number[];
  closedMonths?: number[];
  seasonNote?: string;
  lightPackPossible?: boolean | null;
  satelliteRequired?: boolean | null;
  signalCoverage?: string | null;
  guideRequired?: "required" | "recommended" | "not_needed" | null;
  gear?: string[];
  highlights?: string[];
  suitableFor?: string[];
  photographySpots?: string[];
  crowdLevel?: "none" | "few" | "moderate" | "many" | "packed" | null;
  crowdNote?: string | null;
  reviewSummary?: string | null;
  confidence?: Conf;
  needsReview?: boolean;
  fieldConfidence?: Record<string, Conf>;
}

/** 按 id 填。缺的项在生成时可留空，之后人工补。 */
const EDITORIAL: Record<string, Editorial> = {
  // ── 百内 W 线 ────────────────────────────────────────────────
  // 官方（CONAF / 公园公报）只给了分段长度，没给 W 线总里程与爬升 ——
  // 所以「多少公里」这件事本站用自己采集的 OSM 轨迹实测值兜底（见 geometry.note），
  // 并在 fieldConfidence 里标 low，避免让人以为是官方数字。
  "torres-del-paine-w": {
    summary: "智利巴塔哥尼亚的 W 形穿越：格雷冰川、法国谷与百内塔一次走完。",
    daysMin: 4,
    daysMax: 5,
    difficulty: 4,
    difficultyRationale:
      "官方建议 4–6 天、单日最长 8 小时；难点是巴塔哥尼亚的强风与说变就变的天气，不是技术地形。",
    okMonths: [10, 11, 3, 4],
    closedMonths: [],
    seasonNote:
      "公园全年开放。旺季 2026-09-16–2027-04-30 可独立徒步；冬季 2026-05-01–2026-09-15 必须持认证向导。山屋与营地必须提前订好，无确认预订不得进入山区。",
    guideRequired: null,
    lightPackPossible: false,
    satelliteRequired: false,
    signalCoverage: "园内步道无手机信号与网络，连续数日失联。",
    gear: [
      "防风硬壳（巴塔哥尼亚的风是主要风险）",
      "防水外层与防水裤",
      "保暖层（抓绒 / 薄羽绒）",
      "登山鞋（碎石与湿滑木栈道）",
      "登山杖",
      "头灯与备用电池",
      "睡袋（住营地时）",
      "防晒与墨镜（臭氧层薄、风大）",
      "急救包",
    ],
    highlights: [
      "百内塔（Las Torres）三塔日出",
      "格雷冰川与格雷湖",
      "法国谷（Valle del Francés）",
      "Cuernos 角峰与 Pehoé 湖",
      "巴塔哥尼亚的强风与变幻天气本身",
    ],
    photographySpots: [
      "百内塔日出观景台",
      "格雷冰川观景台",
      "法国谷英国观景台（Mirador Británico）",
      "Pehoé 湖畔 Cuernos 角峰",
      "Torres 营地夜空",
    ],
    suitableFor: [
      "有 4 天以上重装经验者",
      "能接受强风与连续阴雨、行程可能被天气打断的人",
      "想一次看全冰川与花岗岩塔的摄影者",
    ],
    crowdLevel: "many",
    crowdNote: "旺季山屋与营地容量有限，热门日期需提前数月预订；无预订者不得进山。",
    reviewSummary:
      "园方 2026-2027 季公报确认旺季可独立徒步、仅 Pingo-Zapata 步道关闭。W 线总里程与累计爬升官网未公布，本站里程取自己采集的 OSM 轨迹实测值，故标为低置信。住宿必须经 Las Torres 与 Vértice 两家特许经营商预订。",
    confidence: "high",
    needsReview: false,
    fieldConfidence: { "intensity.distanceKm": "low", "intensity.totalAscentM": "low" },
  },

  // ── 约翰缪尔步道 ────────────────────────────────────────────
  "john-muir-trail": {
    summary: "从优胜美地谷走到惠特尼峰，340 km 的美国荒野纵走经典。",
    daysMin: 18,
    daysMax: 25,
    difficulty: 5,
    difficultyRationale:
      "340 km、通常 3 周，全程海拔 1,200–4,421 m。真正难的不是技术地形，是许可抽签、补给安排和高海拔适应。",
    okMonths: [7, 8, 9],
    closedMonths: [],
    seasonNote:
      "许可预订只覆盖 5–10 月；11 月至次年 4 月为冬季非配额期，许可仍必需但步道积雪、路径难辨。SEKI 2026 配额季 2026-05-22–2026-09-26。",
    guideRequired: "not_needed",
    lightPackPossible: false,
    satelliteRequired: false,
    signalCoverage: "NPS 未说明信号覆盖；荒野内不应依赖手机，建议自备卫星通讯。",
    gear: [
      "熊罐（Yosemite 全境强制，禁止挂食）",
      "帐篷与 -5℃ 级睡袋",
      "防水外层与保暖层",
      "炉具与燃料",
      "登山鞋",
      "登山杖",
      "头灯与备用电池",
      "急救包",
      "卫星通讯设备（建议）",
    ],
    highlights: [
      "惠特尼峰（4,421 m，美国本土最高点）",
      "Rae Lakes 与六十湖盆地",
      "Muir Pass 与 Muir Hut",
      "Evolution Basin 冰蚀谷",
      "Ansel Adams Wilderness",
    ],
    photographySpots: [
      "Rae Lakes 晨雾",
      "Muir Pass 石屋",
      "Evolution Lake",
      "千岛湖（Thousand Island Lake）",
      "惠特尼峰顶",
    ],
    suitableFor: [
      "有两周以上重装经验者",
      "能连续多日高海拔行走、适应良好者",
      "愿意提前半年规划许可与补给的人",
    ],
    crowdLevel: "many",
    crowdNote: "南向许可 60% 靠提前 24 周抽签、40% 靠提前 7 天；Donohue Pass 出口每天仅 45 人。",
    reviewSummary:
      "NPS 与 SEKI 官方数据：211 mi（约 340 km）、最高点惠特尼峰 4,421 m、南向一张 Yosemite wilderness permit 即可全线，强制熊罐、全程露营无山屋。累计爬升官方未给。",
    confidence: "high",
    needsReview: false,
    fieldConfidence: { "intensity.totalAscentM": "low" },
  },
};

function buildKnowledge(r: ResearchRoute): Record<string, unknown> {
  const ed = EDITORIAL[r.id];
  if (!ed) return {}; // 没填 editorial 的不生成，避免产出一堆半成品
  const inten = (r.intensity ?? {}) as Record<string, unknown>;
  const season = (r.season ?? {}) as Record<string, unknown>;
  const access = (r.access ?? {}) as Record<string, unknown>;
  const logi = (r.logistics ?? {}) as Record<string, unknown>;
  const safety = (r.safety ?? {}) as Record<string, unknown>;
  const exp = (r.experience ?? {}) as Record<string, unknown>;

  const days = num(inten.days);
  const bestMonths = parseMonths(season.recommendedMonths);

  return {
    id: r.id,
    name: r.name,
    trail: { summary: ed.summary },
    intensity: {
      distanceKm: num(inten.distanceKm),
      totalAscentM: num(inten.ascentM),
      totalDescentM: num(inten.descentM),
      daysMin: ed.daysMin ?? days,
      daysMax: ed.daysMax ?? days,
      maxAltitudeM: num(inten.maxAltitudeM),
      difficulty: ed.difficulty ?? null,
      difficultyRationale: ed.difficultyRationale ?? null,
      acclimatizationDays: ed.acclimatizationDays ?? null,
    },
    season: {
      bestMonths,
      okMonths: ed.okMonths ?? [],
      closedMonths: ed.closedMonths ?? [],
      note: ed.seasonNote ?? joinProse([season.climate, season.typhoon, season.rainySeason, season.note], 400),
    },
    permit: {
      required: (r.permits ?? []).some((p) => p.mandatory === true),
      types: [],
      how: joinProse((r.permits ?? []).map((p) => p.name), 200) ?? "",
      requirements: (r.permits ?? []).map((p) => ({
        name: p.name ?? "（未命名要求）",
        mandatory: p.mandatory ?? null,
        free: p.cost === null || /免费|无|0/.test(p.cost ?? "") ? true : null,
        cost: str(p.cost),
        where: str(p.where),
        leadTime: str(p.leadTime),
        materials: [],
        ageLimit: null,
        note: str(p.note),
        sourceUrl: str(p.sourceUrl),
      })),
      guideRequired: ed.guideRequired ?? null,
      horseRequired: null,
      status: mapStatus(r.currentStatus?.verdict),
      statusNote: joinProse([r.currentStatus?.note], 400),
      statusSourceUrl: str(r.currentStatus?.sourceUrl),
      note: null,
    },
    access: {
      nearestCity: str(access.nearestCity),
      nearestAirport: str(access.nearestAirport),
      driveHoursFromCity: null,
      selfDriveOk: null,
      charterNeeded: null,
      note: joinProse([access.toTrailhead, access.airportNote, access.note], 400),
    },
    logistics: {
      camps: [],
      resupplyPoints: joinProse([logi.supplies, logi.lodging], 300),
      waterSources: joinProse([logi.water, logi.supplies], 300),
      lightPackPossible: ed.lightPackPossible ?? null,
    },
    safety: {
      escapeRoutes: [],
      nearestHospital: null,
      rescueNote: joinProse([safety.emergency, safety.rescue, safety.hazards], 400),
      satelliteRequired: ed.satelliteRequired ?? null,
      signalCoverage: ed.signalCoverage ?? joinProse([safety.comms], 200),
    },
    experience: {
      highlights: ed.highlights ?? [],
      photographySpots: ed.photographySpots ?? [],
      gearEssential: ed.gear ?? [],
      suitableFor: ed.suitableFor ?? [],
    },
    provenance: {
      sources: buildSources(r.sources),
      reviewSummary: ed.reviewSummary ?? null,
      crowdLevel: ed.crowdLevel ?? null,
      crowdNote: ed.crowdNote ?? null,
      lastVerifiedAt: "2026-11-21",
      confidence: ed.confidence ?? "low",
      fieldConfidence: ed.fieldConfidence ?? {},
      needsReview: ed.needsReview ?? true,
    },
  };
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const files = fs.readdirSync(RESEARCH_DIR).filter((f) => f.endsWith(".json"));

  let written = 0;
  let skipped = 0;
  const noEditorial: string[] = [];

  for (const f of files) {
    const p = path.join(RESEARCH_DIR, f);
    let data: { routes?: ResearchRoute[] };
    try {
      data = JSON.parse(fs.readFileSync(p, "utf8"));
    } catch {
      console.log(`  · 跳过（不是合法 JSON）：${f}`);
      continue;
    }
    for (const r of data.routes ?? []) {
      if (!r.id) continue;
      const outPath = path.join(OUT_DIR, `${r.id}.json`);
      if (fs.existsSync(outPath)) {
        skipped += 1;
        continue;
      }
      const knowledge = buildKnowledge(r);
      if (Object.keys(knowledge).length === 0) {
        if (!noEditorial.includes(r.id)) noEditorial.push(r.id);
        continue;
      }
      fs.writeFileSync(outPath, JSON.stringify(knowledge, null, 2) + "\n");
      written += 1;
      console.log(`  ✓ 生成草稿 ${r.id}`);
    }
  }

  console.log(`\n生成 ${written} 条 · 已存在跳过 ${skipped} 条`);
  if (noEditorial.length) {
    console.log(`\n以下路线还没有 EDITORIAL（判断类字段无法自动填），需先补：`);
    for (const id of noEditorial) console.log(`  · ${id}`);
  }
  console.log("");
}

main();
