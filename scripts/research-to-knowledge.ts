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
  /*
   * 英文标签必须排在最前。西班牙那批调研用的是 `official` / `official-tourism` /
   * `guide` 这种写法，中文正则一条都匹配不上，会**全部落到最后的默认值
   * 「攻略集合站」**——于是官方朝圣者办公室、西班牙文化部、国民警卫队的页面
   * 全被标成二手攻略站，来源可信度当场失真。
   * 顺序还要注意：`official-tourism` 必须先于 `official`，否则前者被后者吃掉。
   */
  [/official[-_\s]?tourism|tourisme|tourism|turismo/i, "景区/管理方"],
  [/official|\bgov\b|gouv|gobierno|ministerio|xunta|conselleria|patrimonio/i, "官方公告"],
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
  /** 调研里的 nearestAirport 常是 {name, code} 对象，str() 会返回 null；需要时在此直接补一段文字 */
  nearestAirport?: string | null;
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

  // ── 圣地亚哥朝圣之路 · 法国线 ────────────────────────────────
  // 关键取舍：官方（Turespaña）只写「Distance: 930 km. Stages: about 32.」，
  // 而 930 km 含 Aragón 支线（官方单列 150 km），两支在 Puente la Reina 汇合。
  // 930 − 150 = 780 km 才是经典法线主线 —— 这是**推算**，不是原文数字，
  // 所以里程标 low。天数同理：官方「约 32 段」是分段数，不是行程建议，
  // 30–35 天是编者按 780 km / 每天 22–26 km 定的。
  "camino-frances": {
    summary: "从法国边境的圣让皮耶德波尔走到圣地亚哥，780 km 的朝圣主线。",
    daysMin: 30,
    daysMax: 35,
    difficulty: 2,
    difficultyRationale:
      "单日强度不高（常见 20–25 km、爬升温和、每天都有村镇），难的是连续 30 天以上的累积消耗、足部损伤和 Meseta 段的无聊。",
    okMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    closedMonths: [],
    seasonNote:
      "全线全年开放，官方未宣布任何封闭月份，也未指定推荐月份。可引的官方提示只有国民警卫队《Decálogo》建议尽量避免 11 月至 3 月独行、尽量在白天行进。冬季部分山区庇护所关闭，7–8 月 Meseta 段高温。2027 年为 Jacobeo 圣年（Real Decreto-ley 8/2025 列为特殊公共利益事件），人流会显著增加。",
    guideRequired: "not_needed",
    lightPackPossible: true,
    satelliteRequired: false,
    signalCoverage: "沿途村镇有信号，山区与 Meseta 段有盲区。紧急电话 112。",
    gear: [
      "徒步鞋（以轻便耐磨为先，不必重装登山靴）",
      "防水外套与薄雨披",
      "速干衣裤",
      "抓绒或薄羽绒（春秋清晨与加利西亚段）",
      "登山杖（长下坡护膝）",
      "睡袋内胆（住公立庇护所 albergue）",
      "头灯",
      "水壶或水袋",
      "防晒与宽檐帽（Meseta 无遮荫）",
      "急救包与足部护理（水泡是这条线最高发的伤）",
    ],
    highlights: [
      "圣地亚哥大教堂与朝圣者弥撒",
      "Pamplona 老城与海明威路线",
      "Burgos 大教堂",
      "León 大教堂的彩窗",
      "Meseta 高原的辽阔与空旷",
      "O Cebreiro 山口进入加利西亚",
      "抵达 Santiago 的 Praza do Obradoiro",
    ],
    photographySpots: [
      "Roncesvalles 修道院晨雾",
      "Puente la Reina 的六拱桥",
      "Meseta 的孤树与长直路",
      "León 大教堂彩窗",
      "O Cebreiro 石屋",
      "Santiago 大教堂正面与朝圣者广场",
    ],
    suitableFor: [
      "第一次走长距离的人",
      "喜欢人文、村镇与同伴多过荒野独处的人",
      "能接受 30 天以上连续行走与单调路段的人",
    ],
    crowdLevel: "many",
    crowdNote: "夏季与 Jacobeo 圣年（2027）人最多；公立庇护所先到先得，旺季需早起抢床位。",
    reviewSummary:
      "里程为推算值：官方页写 930 km / 约 32 段，同页把 Aragón 支线（150 km）单列，扣除得主线约 780 km；页面另一处写「after another 800 kilometres」，与推算值接近但非原文数字。累计爬升与最高海拔官方无数据。全线徒步无需许可证：Credencial 是教会护照（朝圣者办公室原文「The Credencial does not generate any rights to the pilgrim」），用于住教会庇护所与申请 Compostela；Compostela 需同一路线连续步行 ≥100 km 且最后一段走进 Santiago 大教堂。",
    confidence: "high",
    needsReview: false,
    fieldConfidence: {
      "intensity.distanceKm": "low",
      "intensity.daysMin": "low",
      "intensity.daysMax": "low",
      "season.bestMonths": "low",
    },
  },

  // ── EBC 珠峰大本营 ─────────────────────────────────────────
  // 只有天数和最高海拔是官方数字（NTB 原文「The two-week trek」「EBC 海拔 5,350m」）。
  // 里程和爬升官方确实没有，不编 —— 但轨迹仍是自己采的，所以把「这条线有多长」
  // 留在 geometry.note 里说清楚，intensity.distanceKm 保持 null。
  "everest-base-camp": {
    summary: "从卢卡拉走进萨加玛塔国家公园，沿夏尔巴村落抵达珠峰大本营。",
    daysMin: 12,
    daysMax: 16,
    difficulty: 5,
    difficultyRationale:
      "单日爬升常见 600–900 m，全程在 2,600–5,350 m 之间；真正的难点是高原适应与急性高原病（AMS/HAPE/HACE）风险 —— 本线从卢卡拉（2,860 m）直接向上，适应时间比多数路线更紧。",
    // 官方 Best Season 原文「October-November and March-May」；12–2 月有雪、
    // 6–9 月雨季但从未宣布封闭 —— 所以其余月份进 okMonths 而不是 closedMonths。
    okMonths: [12, 1, 2, 6, 7, 8, 9],
    closedMonths: [],
    seasonNote:
      "NTB《Sagarmatha National Park》官方 Best Season 原文：October-November and March-May。12–2 月有雪、白天约 5°C；6–9 月为雨季。官方未宣布任何月份封闭。",
    guideRequired: "required",
    lightPackPossible: true,
    satelliteRequired: true,
    signalCoverage: "Namche 以上信号断续，Gorak Shep 与 EBC 基本无信号；建议自备卫星通讯。紧急电话 112（加德满都）；高山病可就近联系 HRA 的 Everest ER（Pheriche）。",
    gear: [
      "分层保暖（Gorak Shep 夜间可到 -15°C，羽绒或厚抓绒必备）",
      "防风防水外层",
      "高帮徒步靴（碎石与冰面）",
      "登山杖",
      "头灯",
      "睡袋（客栈被子普遍不足）",
      "防晒与墨镜（雪面反射强，需 CAT 3–4）",
      "水净化（药片或滤水器）",
      "高原反应药（遵医嘱，勿自行滥用）",
      "现金 NPR（山上无 ATM，汇率差）",
    ],
    highlights: [
      "珠峰（8,848 m）与昆布冰川",
      "珠峰大本营（5,350 m）",
      "Kala Patthar 日出观景台",
      "Namche Bazaar 集市与夏尔巴文化",
      "Tengboche 寺与阿玛达布朗峰（6,812 m）",
      "昆布地区的吊桥与杜鹃林",
    ],
    photographySpots: [
      "Kala Patthar 看珠峰日照金山",
      "Tengboche 寺背靠阿玛达布朗",
      "Namche Bazaar 山谷夜景",
      "Thukla Pass 的纪念石堆",
      "Khumbu 冰川与冰塔林（EBC 观景点）",
      "Pangboche 老寺",
    ],
    suitableFor: [
      "有高海拔徒步经验者（建议先走过 4,000 m 以上路线）",
      "能把行程留出适应日、不硬赶进度的人",
      "能接受简陋住宿与高海拔睡眠质量下降的人",
    ],
    crowdLevel: "many",
    crowdNote: "10–11 月与 3–5 月是旺季，Namche 以上客栈与 Lukla 航班都紧张；Lukla 航班受天气影响常连续取消。",
    reviewSummary:
      "NTB 原文给出两项官方数字：天数（The two-week trek）与 EBC 海拔 5,350 m；全程距离与累计爬升官方无数据，故留空。轨迹为沿线真实聚落点位求解 + 直线连接（OSM 无可用完整徒步关系），地图标注「虚线 = 点位示意连线」。向导要求官方文档自相矛盾：NTB《Trekking in Nepal》仍写可独自徒步，但 2023-03-31 修订版 TIMS 要求 EBC/ABC/AC 必须持证向导 + 注册旅行社 —— 本站采用修订版 TIMS 页，标为「强制向导」。Khumbu 乡镇费金额取自 Kantipur 报道（官网抓取失败）。",
    confidence: "medium",
    needsReview: true,
    nearestAirport: "加德满都 KTM 转机至卢卡拉 LUA（约 30 分钟，受天气影响大）；或加德满都乘车至 Jiri 后步行进入",
    fieldConfidence: {
      "intensity.distanceKm": "low",
      "intensity.totalAscentM": "low",
      "permit.requirements": "medium",
    },
  },

  // ── ABC 安纳普尔纳大本营 ───────────────────────────────────
  // 四个强度字段官方全无（NTB 的 /annapurna-base-camp 直接 404），
  // 所以 distanceKm / totalAscentM / maxAltitudeM 一律 null；
  // 天数是编者按通行行程给的 7–11 天。
  "annapurna-base-camp": {
    summary: "沿 Modi Khola 峡谷上行，走到被 7,000 m 级群峰围住的安纳普尔纳大本营。",
    daysMin: 7,
    daysMax: 11,
    difficulty: 4,
    difficultyRationale:
      "总爬升集中在前 4 天，从 Nayapul（约 1,000 m）升到 ABC（约 4,100 m）；难点是连续的大台阶（Chhomrong 一带）、雨季的蚂蟥与湿滑石阶，以及 ABC 的低温。",
    okMonths: [12, 1, 2, 6, 7, 8],
    closedMonths: [],
    seasonNote:
      "NTB《Annapurna Conservation Area》官方 Best Season 原文：March-May; September-November。官方未列封闭月份。6–9 月为季风降雨（蚂蟥、滑坡风险）；12–2 月高海拔寒冷积雪，ABC 一带客栈多关闭。",
    guideRequired: "required",
    lightPackPossible: true,
    satelliteRequired: false,
    signalCoverage: "Chhomrong 以下信号断续，Bamboo 以上基本无信号。紧急电话 112。",
    gear: [
      "防水外层与防水裤（峡谷湿热，雨季常下雨）",
      "抓绒或薄羽绒（ABC 夜间可到 -10°C）",
      "速干衣裤（低海拔湿热）",
      "徒步鞋（大量石阶，抓地要好）",
      "登山杖（台阶下坡护膝）",
      "头灯",
      "睡袋（客栈被子不足）",
      "水净化（药片或滤水器）",
      "防蚂蟥（雨季：绑腿、盐、驱虫剂）",
      "现金 NPR（山上无 ATM）",
    ],
    highlights: [
      "安纳普尔纳大本营（约 4,100 m）的环形雪峰",
      "Poon Hill 日出（行程变体）",
      "Ghandruk 的古荣族村落",
      "Chhomrong 看安纳普尔纳南峰",
      "Jhinu Danda 温泉",
      "杜鹃林（3–4 月盛花）",
    ],
    photographySpots: [
      "Poon Hill 看道拉吉里与安纳普尔纳南峰",
      "ABC 看安纳普尔纳 I 峰日照金山",
      "Ghandruk 石屋与梯田",
      "Chhomrong 的阶梯村落",
      "Bamboo 一带的竹林雾景",
      "Machhapuchhre（鱼尾峰）",
    ],
    suitableFor: [
      "有 4 天以上徒步经验、能连续爬升的人",
      "想用一周左右拿到高海拔大本营体验的人",
      "能接受湿滑石阶与客栈住宿的人",
    ],
    crowdLevel: "many",
    crowdNote: "10–11 月与 3–5 月旺季，Chhomrong 至 ABC 的客栈床位紧张；ABC 本身床位有限，常在下午就被占满。",
    reviewSummary:
      "强度四项（距离、累计爬升、建议天数、最高海拔）官方全部没有：NTB 的 annapurna-base-camp 专页返回 404，《Annapurna Conservation Area》页只给季节、交通与 ACAP 费用。本站只保留编者给的 7–11 天，其余留空。轨迹为沿线真实聚落点位求解 + 直线连接，且 DEM 沿直线采样会削平峰谷，故不据此填最高海拔。向导要求：2023-03-31 修订版 TIMS 要求 ABC 必须持证向导 + 注册旅行社（与 NTB《Trekking in Nepal》旧文冲突，采用 TIMS 页）。",
    confidence: "medium",
    needsReview: true,
    nearestAirport: "博卡拉 PKR（加德满都飞 30 分钟或公路 202 km），再乘车至 Nayapul",
    fieldConfidence: {
      "intensity.distanceKm": "low",
      "intensity.totalAscentM": "low",
      "intensity.maxAltitudeM": "low",
      "intensity.daysMin": "low",
      "intensity.daysMax": "low",
    },
  },

  // ── 安纳普尔纳大环线 ───────────────────────────────────────
  // 同名陷阱：最高点 Thorong La 垭口海拔官方未发布（HRA 只给垭口下方的
  // Thorong Phedi 4,550 m），所以 maxAltitudeM 也不填 —— 宁可空着，
  // 也不把 5,416 这个到处能看到的数字当成"有出处"。
  "annapurna-circuit": {
    summary: "绕安纳普尔纳峰一整圈，从亚热带峡谷走到青藏高原边缘再翻回。",
    daysMin: 12,
    daysMax: 18,
    difficulty: 5,
    difficultyRationale:
      "海拔跨度从 Besisahar 约 760 m 到 Thorong La 垭口 5,000 m 以上，是这批路线里海拔落差最大的一条；翻垭口当天要凌晨出发、走 8–10 小时，且垭口天气说变就变。",
    okMonths: [12, 1, 2, 6, 7, 8],
    closedMonths: [],
    seasonNote:
      "NTB《Annapurna Conservation Area》官方 Best Season 原文：March-May; September-November。官方未宣布 Thorong La 冬季封闭，但高海拔垭口可能积雪，冬季翻垭口风险高。季风期 Manang / Mustang 属雨影区，相对可走（NTB《Trekking in Nepal》）。",
    guideRequired: "required",
    lightPackPossible: false,
    satelliteRequired: true,
    signalCoverage: "大部分村落有信号，Thorong La 两侧与 Mustang 段有较长盲区。紧急电话 112；HRA 的 Thorong Phedi 诊所已停诊，最近医疗点在 Jomsom 与 Pokhara。",
    gear: [
      "分层保暖（垭口可到 -20°C，羽绒必备）",
      "防风防水外层与防水裤",
      "高帮徒步靴",
      "登山杖",
      "头灯（翻垭口凌晨出发）",
      "睡袋（客栈被子不足）",
      "墨镜与防晒（雪面反射）",
      "水净化（药片或滤水器）",
      "高原反应药（遵医嘱）",
      "现金 NPR（山上无 ATM；Mustang 段换汇点少）",
    ],
    highlights: [
      "Thorong La 垭口",
      "Manang 与 Mustang 的雨影区地貌",
      "Muktinath 寺（印度教与佛教圣地）",
      "Jomsom 的风与卡利甘达基河谷",
      "Tatopani 温泉",
      "从亚热带到高原的垂直植被带变化",
    ],
    photographySpots: [
      "Thorong La 垭口的经幡与雪山",
      "Manang 看安纳普尔纳 II/III/IV 峰",
      "Muktinath 寺",
      "卡利甘达基河谷的风蚀地貌",
      "Upper Pisang 的村落与雪山",
      "Tilicho 湖（行程变体）",
    ],
    suitableFor: [
      "有多次高海拔徒步经验者",
      "能接受 5,000 m 以上垭口与凌晨出发的人",
      "喜欢地貌与人文变化胜过单点风景的人",
    ],
    crowdLevel: "moderate",
    crowdNote: "10–11 月与 3–5 月为主季；翻垭口前一晚 Thorong Phedi / High Camp 床位紧张，需早到。",
    reviewSummary:
      "强度四项官方全部没有：NTB 的 annapurna-circuit 专页返回 404，《Annapurna Conservation Area》页未给距离、爬升、天数与最高海拔；HRA 只给 Thorong Phedi 4,550 m（垭口下方），未给 Thorong La 垭口海拔，故最高海拔也留空。本站只保留编者给的 12–18 天。轨迹为沿线真实聚落点位求解 + 直线连接（OSM 关系 1187310 仅 46% way 连通），地图标注「虚线 = 点位示意连线」。主线不需限制区许可；绕 Nar/Phu 侧线需另办 Manang 限制区许可。",
    confidence: "medium",
    needsReview: true,
    nearestAirport: "博卡拉 PKR，再乘车至 Besisahar（起点）或从 Jomsom 飞回博卡拉",
    fieldConfidence: {
      "intensity.distanceKm": "low",
      "intensity.totalAscentM": "low",
      "intensity.maxAltitudeM": "low",
      "intensity.daysMin": "low",
      "intensity.daysMax": "low",
    },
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
  // 调研口径不统一：日本/欧洲用 recommendedMonths，尼泊尔用 bestMonths。两个都认。
  const bestMonths = parseMonths(season.recommendedMonths ?? season.bestMonths);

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
      nearestAirport: ed.nearestAirport ?? str(access.nearestAirport),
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
