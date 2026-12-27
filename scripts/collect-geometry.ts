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

import { retainBends } from "./lib/track-sampling";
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
/**
 * 只补高程，不动轨迹（v1.9）。
 *
 * 用在"轨迹本身没问题、只是当初 DEM 采样失败导致没有剖面"的路线：
 * 重跑完整采集会把轨迹重新算一遍，反而可能引入变化；这里直接复用文件里的 track。
 */
const ELEV_ONLY = ARGS.includes("--elev-only");
/*
 * --waypoints-only：跳过「按名称抓 way」那一步，直接用点位连线。
 *
 * 为什么需要它：按名称抓 way 的 Overpass 查询要在一大片 bbox 里做正则名称扫描，
 * 服务端过载时会挂到 curl 超时（实测单次 60s、连试 4 次 = 4 分钟/条），
 * 而同一批路线解析具名点位只需一两秒。缺几何的世界长线有 27 条，
 * 每条先白等 4 分钟再退到点位，纯浪费。这个开关让「先让路线有地图」和
 * 「以后再升级成真实轨迹」分成两次运行。
 */
const WAYPOINTS_ONLY = ARGS.includes("--waypoints-only");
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
  /**
   * 多段 OSM 关系（v1.7）。长距离步道在 OSM 里常被拆成分段关系：
   * 麦理浩径 10 段、凤凰径 12 段。顺序 = 实际行走顺序。
   * **必须全部段成功才采用** —— 拼半条线会让人以为这条线就那么长。
   */
  relationIds?: number[];
  /**
   * 官方开放数据（v1.7）。
   * 香港渔护署把「郊野公園的遠足徑」发布在「空間數據共享平台」，
   * 是带**官方逐段里程**的测绘折线，可信度高于 OSM。
   */
  officialGis?: {
    queryUrl: string;
    /** TRAIL_NAME_TC LIKE 的模式，如 "%鳳凰%" */
    trailPattern: string;
    /** 数据集主页，写进 geometry.sources 供回溯 */
    datasetUrl: string;
    title: string;
    license: string | null;
  };
  /** 按名称抓 OSM way 再拼（v1.7）。用于"有 way 但关系不完整"的线路。 */
  wayMatch?: { regex: string };
  /**
   * 有界桥接（v1.9）：关系里的 way 分成多个连通分量、但分量间只差**共享节点**时，
   * 允许用直线把相邻分量接起来。单位 km。超过这个缺口就判定数据缺失、拒绝拼。
   */
  bridgeComponentsKm?: number;
  /** 关系名，用于报告时人工确认 */
  relationName?: string;
  /** 搜索范围 [south, west, north, east] */
  bbox: [number, number, number, number];
  /** 用点位连线时的有序点位（顺序 = 实际行程顺序） */
  waypoints?: WaypointSpec[];
  note?: string;
}

const CONFIG: RouteConfig[] = [
  /*
    ── v1.7 新增：香港两条长距离步道，用**官方开放数据** ──

    渔护署在「空間數據共享平台 (CSDI)」发布了「郊野公園的遠足徑」，
    是带官方逐段里程的测绘折线。比 OSM 可靠：
    · 麦理浩径 OSM 拼出 99.8km（官方 100km）
    · 凤凰径 OSM 只能拼出 63.8km（官方 69.5km，两点处关系是分叉图）
    官方数据的逐段里程可以直接用来核对拼接是否正确。
  */
  /*
    ── 2026-10-30 新增候选（先过几何体检，再做准入调研）──
    两条的 OSM 关系在体检里都是 100% 连通：
    · 新疆乌孙古道 17573223：16/16 条 way，105.6km
    · 五台山环线  19309089：43/43 条 way，71.0km
  */
  {
    id: "wusun-gudao",
    relationId: 17573223,
    relationName: "新疆乌孙古道",
    bbox: [41.5, 80.5, 43.0, 82.5],
  },
  {
    id: "wutai-loop",
    relationId: 19309089,
    relationName: "五台山环线",
    bbox: [38.8, 113.2, 39.3, 113.8],
  },
  {
    id: "maclehose-trail",
    relationId: null,
    relationName: "麥理浩徑（官方開放數據）",
    bbox: [22.15, 113.85, 22.55, 114.45],
    officialGis: {
      queryUrl:
        "https://portal.csdi.gov.hk/server/rest/services/common/afcd_rcd_1665568199103_4360/FeatureServer/0/query",
      trailPattern: "%麥理浩%",
      datasetUrl: "https://portal.csdi.gov.hk/geoportal/?datasetId=afcd_rcd_1665568199103_4360",
      title: "漁農自然護理署《郊野公園的遠足徑》（空間數據共享平台 CSDI）",
      license: "香港特別行政區政府開放數據（DATA.GOV.HK）",
    },
    note:
      "轨迹来自香港渔护署官方开放数据「郊野公園的遠足徑」，按第 1–10 段拼接；" +
      "官方逐段里程合计 100.0 km，并已用官方里程核对几何长度。",
  },
  {
    id: "lantau-trail",
    relationId: null,
    relationName: "鳳凰徑（官方開放數據）",
    bbox: [22.19, 113.83, 22.34, 114.05],
    officialGis: {
      queryUrl:
        "https://portal.csdi.gov.hk/server/rest/services/common/afcd_rcd_1665568199103_4360/FeatureServer/0/query",
      trailPattern: "%鳳凰徑%",
      datasetUrl: "https://portal.csdi.gov.hk/geoportal/?datasetId=afcd_rcd_1665568199103_4360",
      title: "漁農自然護理署《郊野公園的遠足徑》（空間數據共享平台 CSDI）",
      license: "香港特別行政區政府開放數據（DATA.GOV.HK）",
    },
    note:
      "轨迹来自香港渔护署官方开放数据，按第 1–12 段拼接；官方逐段里程合计 69.5 km。" +
      "注意第七段部分路段自 2025-10-10 起因山泥倾泻官方局部封闭（见 permit.statusNote）。",
  },
  /*
    2026-10-27：「没有轨迹/地图的路线不收录」。
    徽杭古道、古蜀道、东西涌、武功山、库布齐、腾格里、乌兰布统、呼伦贝尔
    八条采集不到可信轨迹，已从 data/routes/ 删除。
    它们的配置一并移除，避免脚本里留着"能跑但没数据文件"的死条目。
  */
  {
    id: "kailash-kora",
    relationId: 1661963,
    relationName: "冈仁波齐外环",
    bbox: [30.6, 80.9, 31.3, 81.6],
    note: "OSM 关系「冈仁波齐外环」与本线一致（塔尔钦起止的转山环线）。",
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
    id: "siguniang-dafeng",
    relationId: null,
    bbox: [30.95, 102.75, 31.25, 103.00],
    /*
      本线是**往返**（原路进、原路出），不是穿越。
      所以示意折线按真实走法来回各走一遍，否则地图上是一条单程线，
      而卡片的官方里程 32km 是含返程的。
    */
    waypoints: [
      { match: "海子沟门票站", exact: "海子沟门票站", label: "海子沟门票站（徒步起点）", kind: "start", day: 2 },
      { match: "朝山坪", exact: "朝山坪（锅庄坪）", label: "朝山坪（锅庄坪）", kind: "poi", day: 2 },
      { match: "打尖包", exact: "打尖包", label: "打尖包", kind: "poi", day: 2 },
      { match: "鸡棚子", exact: "鸡棚子", label: "鸡棚子", kind: "poi", day: 2 },
      { match: "大峰大本营", exact: "大峰大本营", label: "大峰大本营", kind: "camp", day: 2 },
      { match: "大姑娘峰", exact: "大姑娘峰", label: "大峰（5025m，登顶）", kind: "summit", day: 3 },
      { match: "大峰大本营", exact: "大峰大本营", label: "大峰大本营（下撤）", kind: "camp", day: 3 },
      { match: "打尖包", exact: "打尖包", label: "打尖包（下撤）", kind: "poi", day: 3 },
      { match: "海子沟门票站", exact: "海子沟门票站", label: "海子沟门票站（出山）", kind: "end", day: 3 },
    ],
    note: "无对应 OSM 关系；用具名点位连成示意折线。",
  },
  {
    id: "yala-xueshan-traverse",
    relationId: null,
    bbox: [30.20, 101.30, 30.60, 101.90],
    /*
      官方走法（正穿）：中谷村 → 雅拉河谷 → 姊妹湖/雅拉友措 → 热浪谷 →
      塔公垭口 → 塔公草原牧道 → 多日阿嘎莫二村。
      OSM 里取得到的是中谷村、新店子、雅拉友措营地、塔公垭口、塔公镇；
      终点多日阿嘎莫二村未在 OSM 找到，故折线止于塔公镇（同属出山方向）。
    */
    waypoints: [
      { match: "中谷村", exact: "中谷村", label: "中谷村（起点）", kind: "start", day: 1 },
      { match: "新店子", exact: "新店子", label: "新店子一带", kind: "poi", day: 1 },
      { match: "雅拉友措", exact: "雅拉友措营地", label: "雅拉友措（姊妹湖）", kind: "poi", day: 2 },
      { match: "塔公垭口", exact: "塔公垭口", label: "塔公垭口", kind: "pass", day: 4 },
      { match: "塔公镇", exact: "塔公镇", label: "塔公镇（出山方向）", kind: "end", day: 4 },
    ],
    note: "OSM 的「甘孜雅拉温泉线」与本库收录的穿越走法不同，故未采用；此处为具名点位连线。",
  },

  {
    id: "baima-xueshan-traverse",
    relationId: null,
    bbox: [28.10, 98.90, 28.60, 99.40],
    /*
      官方走法：红坡村起点 → 环穿 → 白马雪山隧道口/G214 终点（约 4,040m）。
      OSM 里这条线上可用的真实地名很稀疏，只能取到下面几个；点位之间仍是直线，
      所以本线只能算"示意方位"，不能当轨迹用。
    */
    waypoints: [
      { match: "红坡", exact: "红坡", label: "红坡村（起点）", kind: "start", day: 1 },
      { match: "普金", exact: "普金", label: "普金一带", kind: "poi", day: 2 },
      { match: "白马雪山", exact: "白马雪山/ང་ད་མ་གངས་རི", label: "白马雪山主峰", kind: "summit", day: 2 },
      { match: "白马雪山东峰", exact: "白马雪山东峰", label: "白马雪山东峰", kind: "summit", day: 3 },
      { match: "白马雪山观景台", exact: "白马雪山观景台", label: "白马雪山观景台（隧道口一带终点）", kind: "end", day: 4 },
    ],
    note: "无对应 OSM 关系；点位稀疏，仅能示意方位。",
  },
  {
    id: "cangshan-yudai-trail",
    relationId: null,
    bbox: [25.55, 100.04, 25.85, 100.36],
    // 玉带云游路沿线真实地名（均为 OSM node），南端感通上站 → 北端中和一带
    waypoints: [
      { match: "感通索道上站", exact: "苍山感通索道上站", label: "感通索道上站（南端起点）", kind: "start", day: 1 },
      { match: "七龙女池", exact: "七龙女池", label: "七龙女池", kind: "poi", day: 1 },
      { match: "凤眼洞", exact: "凤眼洞", label: "凤眼洞", kind: "poi", day: 1 },
      { match: "中和村", exact: "中和村", label: "中和村（北端，中和寺下方）", kind: "end", day: 1 },
    ],
    note: "无对应 OSM 关系；点位稀疏，仅能示意方位。",
  },

  /*
    ══ v2.0：世界路线 ══

    2026-11-21 用 scripts/screen-world.ts 对 25 条世界热门路线做了几何体检：
    按 OSM 关系名在 bbox 内查 relation["route"]，用与麦理浩径相同的
    chainWays（欧拉路径）评估连通性，判据是「跳变」与「way 使用率」。
    全量跑完 53+ 次 Overpass 查询，结果是 可用 9 / 勉强 10 / 不可用或未找到 6。

    这里只收**可用**的 9 条：它们的 way 使用率 ≥96% 且无拼接跳变，
    可以直接把 OSM 关系当轨迹用。长度都落在该线的公认区间内（体检时逐条核过）。

    「勉强」的 10 条（ABC、Langtang、Camino Francés、TMB、West Highland Way、
    Laugavegur、Kungsleden、Overland Track、Laguna de los Tres、
    Transcaucasian Trail）未被收录，原因是同一个：
    **长线在 OSM 里被拆成分段关系或抓错了单段**，只取到其中一段会把
    一条 170km 的线画成 1.4km（TMB 实测如此）。等补到全部分段关系
    写成 relationIds[] 再收，宁可暂时不收，也不要画一条骗人的轨迹。

    「不可用」的 6 条（EBC、Milford Track 无同名关系；Annapurna Circuit 46%、
    Alta Via 1 69%、Machame 76%、Likya Yolu 70% 的 way 接不上）暂不收录。
  */
  {
    id: "kumano-kodo-nakahechi",
    relationId: 17094646,
    relationName: "熊野古道 中辺路",
    bbox: [33.55, 135.4, 34.15, 136.05],
    note: "OSM 关系「熊野古道 中辺路」130/130 条 way 全连通，体检长度 36.0 km。",
  },
  {
    id: "gr20-corsica",
    relationId: 12484370,
    relationName: "GR 20 Principale",
    bbox: [41.35, 8.55, 42.75, 9.55],
    note: "OSM 关系「GR 20 Principale」161/161 条 way 全连通，体检长度 183.6 km（公认约 180 km）。",
  },
  {
    id: "routeburn-track",
    relationId: 1385139,
    relationName: "GW - 06 Routeburn Track",
    bbox: [-45.0, 168.0, -44.5, 168.6],
    note: "OSM 关系「GW - 06 Routeburn Track」60/60 条 way 全连通，体检长度 31.5 km（DOC 公布 32 km）。",
  },
  {
    id: "kepler-track",
    relationId: 1385141,
    relationName: "GW - 08 Kepler Track",
    bbox: [-45.6, 167.3, -45.2, 167.9],
    note: "OSM 关系「GW - 08 Kepler Track」26/27 条 way 连通，体检长度 61.7 km（DOC 公布 60 km）。",
  },
  {
    id: "tongariro-northern-circuit",
    relationId: 173345,
    relationName: "GW - 02 Tongariro Northern Circuit",
    bbox: [-39.4, 175.4, -38.9, 175.9],
    note: "OSM 关系「GW - 02 Tongariro Northern Circuit」57/57 条 way 全连通，体检长度 44.6 km（DOC 公布 41 km，环线含支线差异）。",
  },
  {
    id: "torres-del-paine-w",
    relationId: 2203617,
    relationName: "La Ruta del W",
    bbox: [-51.2, -73.4, -50.7, -72.7],
    note: "OSM 关系「La Ruta del W」188/188 条 way 全连通，体检长度 72.1 km（CONAF 口径 W 线约 71 km）。",
  },
  {
    id: "inca-trail",
    relationId: 15703494,
    relationName: "Camino Inca a Machu Picchu",
    bbox: [-13.45, -72.55, -13.05, -72.15],
    note: "OSM 关系「Camino Inca a Machu Picchu」57/57 条 way 全连通，体检长度 40.2 km（秘鲁官方口径 43 km 含支线）。",
  },
  {
    id: "john-muir-trail",
    relationId: 1244828,
    relationName: "John Muir Trail",
    bbox: [36.2, -119.5, 38.2, -118.0],
    note: "OSM 关系「John Muir Trail」94/94 条 way 全连通，体检长度 335.8 km（公认约 340 km）。",
  },
  {
    id: "wonderland-trail",
    relationId: 4111743,
    relationName: "Wonderland Trail",
    bbox: [46.7, -121.95, 47.0, -121.55],
    note: "OSM 关系「Wonderland Trail」89/89 条 way 全连通，体检长度 139.0 km（NPS 公布 93 英里 ≈ 150 km，环线口径差异）。",
  },

  /*
    ══ 分段拼接：圣地亚哥朝圣之路 · 法国线 ══

    这条线在 OSM 里被拆成 6 段，而且**编号缺号、拼写不统一**：

      2163569  Camino Francés - 01（名字里没写端点，实为 Saint-Jean-Pied-de-Port → Logroño）
      2163558  Camino Francés - 03 Logroño a Burgos
      2163560  Camino Francés - 04 Burgos a León
      2163561  Camino Francés - 06 León a Cacabelos
      2163565  Camino Francés - 07 Cacabelos a Palas de Rei
      2163559  Camiño Francés - 08 Palas de Rei a Compostela

    缺 02 与 05，但**缺的是编号不是路**：01 的终点 Logroño 正好是 03 的起点，
    04→06、06→07、07→08 也都在同一城镇相接，拼起来是一条连续线。

    体检（screen-world.ts）当时只看到单段 163.3 km，原因有两个：
      ① 分段是按 ` - 01` 这类后缀分组的，而 ` - 03 Logroño a Burgos` 后缀里
         还带着地名，分组正则剥不掉，于是每段各算一组；
      ② 最后一段是加利亚语拼写 **Camiño**（不是 Camino），西语正则检索直接漏掉。
    第 ② 条正是「用别人给的名字去查数据」这种做法的典型翻车方式。
  */
  {
    id: "camino-frances",
    relationId: null,
    relationIds: [2163569, 2163558, 2163560, 2163561, 2163565, 2163559],
    relationName: "Camino Francés",
    bbox: [42.0, -9.7, 43.7, 2.0],
    note: "6 段 OSM 关系拼接；缺号 02/05 只是编号缺失，路线在 Logroño、León 等城镇连续相接。",
  },

  /*
    ══ 点位连线：尼泊尔三条 ══

    EBC、ABC、Annapurna Circuit 在 OSM 里都**没有完整的徒步关系**：
      · EBC 连同名关系都没有；
      · ABC 的关系 17548991 只有 24.1 km（真实约 100+ km）；
      · Annapurna Circuit 的关系 1187310 只有 46% 的 way 能接上。
    硬用它们会画出一条只有实际四分之一长的轨迹 —— 那比没有更糟。

    所以这三条改用**具名点位连线**：取沿线真实聚落节点，先让 OSRM 沿已测绘
    山径求解（成功即 osm_routed，剖面上的里程是真路径长度）；求解不出来才退回
    直线示意（osm_waypoints，界面上画虚线并标「点位示意连线」）。
    无论哪种，`geometry.note` 都会写明这条轨迹不是实测 GPX。

    点位选取的两条硬规矩：
      ① 只用**唯一**的名字。尼泊尔有 5 个地方叫 Deurali，用它必错；
      ② 名字要能命中 name 或 name:en —— 当地节点的 name 常是尼泊尔文
         （नाम्चे बजार），英文名只在 name:en 里。
  */
  {
    id: "everest-base-camp",
    relationId: null,
    bbox: [27.65, 86.65, 28.02, 87.00],
    waypoints: [
      { match: "^Lukla$", exact: "Lukla", label: "卢卡拉（Lukla，起点）", kind: "start", day: 1 },
      { match: "^Phakding$", exact: "Phakding", label: "帕克丁 Phakding", kind: "village", day: 1 },
      { match: "^Monjo$", exact: "Monjo", label: "Monjo（萨加玛塔公园检查站）", kind: "village", day: 2 },
      { match: "^Namche Bazaar$", exact: "Namche Bazaar", label: "南池市场 Namche Bazaar", kind: "village", day: 2 },
      { match: "^Tengboche$", exact: "Tengboche", label: "汤波切寺 Tengboche", kind: "village", day: 3 },
      { match: "^Pangboche$", exact: "Pangboche", label: "Pangboche", kind: "village", day: 4 },
      { match: "^Dingboche$", exact: "Dingboche", label: "丁伯切 Dingboche", kind: "village", day: 4 },
      { match: "^Lobuche$", exact: "Lobuche", label: "罗布切 Lobuche", kind: "village", day: 6 },
      { match: "^Gorak Shep$", exact: "Gorak Shep", label: "戈拉克谢普 Gorak Shep", kind: "village", day: 7 },
      { match: "^Everest Base Camp$", exact: "Everest Base Camp", label: "珠峰大本营 Everest Base Camp（终点）", kind: "end", day: 7 },
    ],
    note: "OSM 无可用徒步关系；轨迹由卢卡拉—EBC 沿线真实聚落点位求解/连线生成，非实测 GPX。",
  },
  {
    id: "annapurna-base-camp",
    relationId: null,
    bbox: [28.25, 83.72, 28.56, 84.00],
    waypoints: [
      { match: "^Nayapul$", exact: "Nayapul", label: "Nayapul（起点）", kind: "start", day: 1 },
      { match: "^Ghandruk$", exact: "Ghandruk", label: "甘杜克 Ghandruk", kind: "village", day: 1 },
      // 没有这个点的话 Ghandruk→Chhomrong 直线 5km、OSRM 绕 28km（6 倍），
      // 整条线会被判定"山径不连通"而降级成直线。这个岔路口一插，两段都能沿真实山径求解。
      { match: "^Komrong$", exact: "Komrong", label: "Komrong（山脊岔口）", kind: "village", day: 2 },
      { match: "^Chhomrong$", exact: "Chhomrong", label: "Chhomrong", kind: "village", day: 2 },
      { match: "^Bamboo$", exact: "Bamboo", label: "Bamboo", kind: "village", day: 3 },
      { match: "^Dovan$", exact: "Dovan", label: "Dovan", kind: "village", day: 3 },
      { match: "^Himalaya$", exact: "Himalaya", label: "Himalaya", kind: "village", day: 4 },
      { match: "^Annapurna Base Camp", label: "安纳普尔纳大本营 ABC（终点）", kind: "end", day: 5 },
    ],
    note: "OSM 无可用徒步关系；轨迹由 Nayapul—ABC 沿线真实聚落点位求解/连线生成，非实测 GPX。",
  },
  {
    id: "annapurna-circuit",
    relationId: null,
    bbox: [28.15, 83.60, 28.90, 84.45],
    waypoints: [
      { match: "^Besisahar$", exact: "Besisahar", label: "Besisahar（起点）", kind: "start", day: 1 },
      { match: "^Bhulbhule$", exact: "Bhulbhule", label: "Bhulbhule", kind: "village", day: 1 },
      { match: "^Chame$", exact: "Chame", label: "Chame", kind: "village", day: 3 },
      { match: "^Upper Pisang$", exact: "Upper Pisang", label: "Upper Pisang", kind: "village", day: 4 },
      { match: "^Manang$", exact: "Manang", label: "Manang（马南）", kind: "village", day: 5 },
      // Manang→Thorong Phedi 直线 13km，OSRM 绕 294km（22 倍）——中间这一段是
      // 峡谷里的单一山径，引擎找不到可路由路径就会绕整个行政区。两个补给村一插，
      // 每段都短到引擎能沿真实山径求解。
      { match: "^Yak Kharka$", exact: "Yak Kharka", label: "Yak Kharka", kind: "village", day: 7 },
      { match: "^Leddar$", exact: "Leddar", label: "Leddar（Churi Ledar）", kind: "village", day: 7 },
      { match: "^Thorong Phedi$", exact: "Thorong Phedi", label: "Thorong Phedi", kind: "village", day: 8 },
      { match: "^Thorong High Camp$", exact: "Thorong High Camp", label: "Thorong High Camp", kind: "camp", day: 8 },
      /*
       * 垭口本身必须是一个点位，不能只靠两端连线"路过"。
       *
       * 直线兜底段只在端点生成几何，中间的起伏一律被抹平 —— 不把 Thorong La
       * 单列出来，剖面就会从 High Camp 4,874m 一路平滑降到 Muktinath 3,735m，
       * 一条以"翻 5,416m 垭口"为最大难点的路线，在图上看不出翻过任何垭口。
       * 这也是点位示意连线的正确用法：宁可承认是示意，也不要画出错误的地形。
       * ele 取自 OSM 节点本身的标签（node/1345507422，ele=5416）。
       */
      { match: "^Thorong La$", exact: "Thorong La", label: "陀龙垭口 Thorong La", kind: "pass", day: 9 },
      { match: "^Muktinath$", exact: "Muktinath", label: "穆克蒂纳特 Muktinath（翻过垭口）", kind: "village", day: 9 },
      { match: "^Jomsom$", exact: "Jomsom", label: "Jomsom", kind: "village", day: 10 },
      { match: "^Tatopani$", exact: "Tatopani", label: "Tatopani（温泉）", kind: "village", day: 12 },
      { match: "^Nayapul$", exact: "Nayapul", label: "Nayapul（终点）", kind: "end", day: 14 },
    ],
    note: "OSM 无可用徒步关系（1187310 仅 46% way 连通）；轨迹由沿线真实聚落点位求解/连线生成，非实测 GPX。",
  },


  /*
    ── 世界长线（2026-11-21 第二批）────────────────────────────

    这 30 条在 OSM 里**基本没有可用的完整 route=hiking 关系**：
      · 有的根本没有关系（TMB / Milford / EBC 类）；
      · 有的是分段关系但缺段（Kungsleden「Etapp 2」、Overland「section 5」、
        C2C「西段」）；
      · 有的关系只接了 69%~76% 的 way（AV1、Machame）。
    残缺关系拼出来的轨迹会**缺整段路而不报错**，界面上却像一条完整轨迹，
    所以一律不采用残缺拼接。

    因此这 30 条走"两级"策略：
      ① 先按 way 名抓（`wayMatch`）—— 这些步道的路网在 OSM 里多半测过，
         只是没被组织成关系。抓出来必须过 `wayMatch` 的长度下限守卫，
         否则宁可不要（曾把 170km 的 TMB 抓成 0.1km 写进 JSON）。
      ② 抓不到就退回**具名点位连线**（`waypoints`）—— 界面上画虚线并标注
         「点位示意连线（非实际路径）」，宁可低估也不假装是实测轨迹。

    点位来源：官方/研究资料里逐日的中途营地与起终点；没有营地数据的
    （TMB / WHW / C2C / 朝圣之路等）按公开途经城镇顺序写，只是示意节点。
  */

  {
    id: "tour-du-mont-blanc",
    relationId: null,
    wayMatch: { regex: "Tour du Mont.?Blanc" },
    bbox: [45.55, 6.55, 46.15, 7.35],
    waypoints: [
      { match: "Les Houches", exact: "Les Houches", label: "Les Houches", kind: "start", day: null },
      { match: "Les Contamines-Montjoie", exact: "Les Contamines-Montjoie", label: "Les Contamines-Montjoie", kind: "camp", day: 1 },
      { match: "Courmayeur", exact: "Courmayeur", label: "Courmayeur", kind: "camp", day: 2 },
      { match: "La Fouly", exact: "La Fouly", label: "La Fouly", kind: "camp", day: 3 },
      { match: "Champex", exact: "Champex", label: "Champex", kind: "camp", day: 4 },
      { match: "Trient", exact: "Trient", label: "Trient", kind: "camp", day: 5 },
      { match: "Les Houches", exact: "Les Houches", label: "Les Houches", kind: "end", day: null },
    ],
    note: "TMB 环线；OSM 无完整关系，按 way 名抓取失败则退回点位示意",
  },
  {
    id: "walkers-haute-route",
    relationId: null,
    wayMatch: { regex: "Haute Route" },
    bbox: [45.8, 6.5, 46.3, 8.0],
    waypoints: [
      { match: "Chamonix", exact: "Chamonix", label: "Chamonix", kind: "start", day: null },
      { match: "Trient", exact: "Trient", label: "Trient", kind: "camp", day: 1 },
      { match: "Champex", exact: "Champex", label: "Champex", kind: "camp", day: 2 },
      { match: "Le Châble", exact: "Le Châble", label: "Le Châble", kind: "camp", day: 3 },
      { match: "Arolla", exact: "Arolla", label: "Arolla", kind: "camp", day: 4 },
      { match: "Zermatt", exact: "Zermatt", label: "Zermatt", kind: "end", day: null },
    ],
    note: "Chamonix–Zermatt 高路线；OSM 里没有完整徒步关系",
  },
  {
    id: "west-highland-way",
    relationId: null,
    wayMatch: { regex: "West Highland Way" },
    bbox: [55.85, -5.05, 57.05, -4.2],
    waypoints: [
      { match: "Milngavie", exact: "Milngavie", label: "Milngavie", kind: "start", day: null },
      { match: "Drymen", exact: "Drymen", label: "Drymen", kind: "camp", day: 1 },
      { match: "Rowardennan", exact: "Rowardennan", label: "Rowardennan", kind: "camp", day: 2 },
      { match: "Inverarnan", exact: "Inverarnan", label: "Inverarnan", kind: "camp", day: 3 },
      { match: "Tyndrum", exact: "Tyndrum", label: "Tyndrum", kind: "camp", day: 4 },
      { match: "Kinlochleven", exact: "Kinlochleven", label: "Kinlochleven", kind: "camp", day: 5 },
      { match: "Fort William", exact: "Fort William", label: "Fort William", kind: "end", day: null },
    ],
    note: "苏格兰西高地之路 154km；关系只覆盖 13km，按 way 名抓",
  },
  {
    id: "coast-to-coast-walk",
    relationId: null,
    wayMatch: { regex: "Coast to Coast" },
    bbox: [54.2, -3.75, 54.8, -0.5],
    waypoints: [
      { match: "St Bees", exact: "St Bees", label: "St Bees", kind: "start", day: null },
      { match: "Ennerdale Bridge", exact: "Ennerdale Bridge", label: "Ennerdale Bridge", kind: "camp", day: 1 },
      { match: "Borrowdale", exact: "Borrowdale", label: "Borrowdale", kind: "camp", day: 2 },
      { match: "Patterdale", exact: "Patterdale", label: "Patterdale", kind: "camp", day: 3 },
      { match: "Shap", exact: "Shap", label: "Shap", kind: "camp", day: 4 },
      { match: "Kirkby Stephen", exact: "Kirkby Stephen", label: "Kirkby Stephen", kind: "camp", day: 5 },
      { match: "Keld", exact: "Keld", label: "Keld", kind: "camp", day: 6 },
      { match: "Reeth", exact: "Reeth", label: "Reeth", kind: "camp", day: 7 },
      { match: "Richmond", exact: "Richmond", label: "Richmond", kind: "camp", day: 8 },
      { match: "Ingleby Cross", exact: "Ingleby Cross", label: "Ingleby Cross", kind: "camp", day: 9 },
      { match: "Grosmont", exact: "Grosmont", label: "Grosmont", kind: "camp", day: 10 },
      { match: "Robin Hood's Bay", exact: "Robin Hood's Bay", label: "Robin Hood's Bay", kind: "end", day: null },
    ],
    note: "Wainwright Coast to Coast 305km；OSM 分段无统一关系",
  },
  {
    id: "rota-vicentina",
    relationId: null,
    wayMatch: { regex: "Rota Vicentina|Historical Way" },
    bbox: [36.95, -9.05, 38.1, -8.55],
    waypoints: [
      { match: "Santiago do Cacém", exact: "Santiago do Cacém", label: "Santiago do Cacém", kind: "start", day: null },
      { match: "Porto Covo", exact: "Porto Covo", label: "Porto Covo", kind: "camp", day: 1 },
      { match: "Vila Nova de Milfontes", exact: "Vila Nova de Milfontes", label: "Vila Nova de Milfontes", kind: "camp", day: 2 },
      { match: "Almograve", exact: "Almograve", label: "Almograve", kind: "camp", day: 3 },
      { match: "Zambujeira do Mar", exact: "Zambujeira do Mar", label: "Zambujeira do Mar", kind: "camp", day: 4 },
      { match: "Odeceixe", exact: "Odeceixe", label: "Odeceixe", kind: "camp", day: 5 },
      { match: "Aljezur", exact: "Aljezur", label: "Aljezur", kind: "camp", day: 6 },
      { match: "Arrifana", exact: "Arrifana", label: "Arrifana", kind: "camp", day: 7 },
      { match: "Carrapateira", exact: "Carrapateira", label: "Carrapateira", kind: "camp", day: 8 },
      { match: "Sagres", exact: "Sagres", label: "Sagres", kind: "end", day: null },
    ],
    note: "葡萄牙西南海岸线；11 段关系拼不完整，改按 way 名",
  },
  {
    id: "camino-portugues",
    relationId: null,
    wayMatch: { regex: "Caminho Portugu|Camino Portugu" },
    bbox: [38.6, -9.6, 42.95, -8.0],
    waypoints: [
      { match: "Lisboa", exact: "Lisboa", label: "Lisboa", kind: "start", day: null },
      { match: "Santarém", exact: "Santarém", label: "Santarém", kind: "camp", day: 1 },
      { match: "Coimbra", exact: "Coimbra", label: "Coimbra", kind: "camp", day: 2 },
      { match: "Porto", exact: "Porto", label: "Porto", kind: "camp", day: 3 },
      { match: "Barcelos", exact: "Barcelos", label: "Barcelos", kind: "camp", day: 4 },
      { match: "Ponte de Lima", exact: "Ponte de Lima", label: "Ponte de Lima", kind: "camp", day: 5 },
      { match: "Valença", exact: "Valença", label: "Valença", kind: "camp", day: 6 },
      { match: "Tui", exact: "Tui", label: "Tui", kind: "camp", day: 7 },
      { match: "Redondela", exact: "Redondela", label: "Redondela", kind: "camp", day: 8 },
      { match: "Pontevedra", exact: "Pontevedra", label: "Pontevedra", kind: "camp", day: 9 },
      { match: "Caldas de Reis", exact: "Caldas de Reis", label: "Caldas de Reis", kind: "camp", day: 10 },
      { match: "Padrón", exact: "Padrón", label: "Padrón", kind: "camp", day: 11 },
      { match: "Santiago de Compostela", exact: "Santiago de Compostela", label: "Santiago de Compostela", kind: "end", day: null },
    ],
    note: "葡萄牙朝圣之路；与法国之路同样分段，按 way 名抓",
  },
  {
    id: "alta-via-1",
    relationId: null,
    wayMatch: { regex: "Alta Via ?1|Alta Via n. ?1" },
    bbox: [46.2, 11.55, 46.85, 12.45],
    waypoints: [
      { match: "di Braies / Pragser Wildsee", exact: "Lago di Braies / Pragser Wildsee", label: "Lago di Braies / Pragser Wildsee", kind: "start", day: null },
      { match: "Rifugio Biella", exact: "Rifugio Biella", label: "Rifugio Biella", kind: "camp", day: 1 },
      { match: "Rifugio Fanes", exact: "Rifugio Fanes", label: "Rifugio Fanes", kind: "camp", day: 2 },
      { match: "Rifugio Lagazuoi", exact: "Rifugio Lagazuoi", label: "Rifugio Lagazuoi", kind: "camp", day: 3 },
      { match: "Rifugio Nuvolau", exact: "Rifugio Nuvolau", label: "Rifugio Nuvolau", kind: "camp", day: 4 },
      { match: "Rifugio Città di Fiume", exact: "Rifugio Città di Fiume", label: "Rifugio Città di Fiume", kind: "camp", day: 5 },
      { match: "Palafavera", exact: "Palafavera", label: "Palafavera", kind: "camp", day: 6 },
      { match: "Rifugio Vazzoler", exact: "Rifugio Vazzoler", label: "Rifugio Vazzoler", kind: "camp", day: 7 },
      { match: "Rifugio Carestiato", exact: "Rifugio Carestiato", label: "Rifugio Carestiato", kind: "camp", day: 8 },
      { match: "Rifugio Sommariva al Pramperét", exact: "Rifugio Sommariva al Pramperét", label: "Rifugio Sommariva al Pramperét", kind: "camp", day: 9 },
      { match: "Rifugio Pian de Fontana", exact: "Rifugio Pian de Fontana", label: "Rifugio Pian de Fontana", kind: "camp", day: 10 },
      { match: "Rifugio 7° Alpini", exact: "Rifugio 7° Alpini", label: "Rifugio 7° Alpini", kind: "camp", day: 11 },
      { match: "Belluno", exact: "Belluno", label: "Belluno", kind: "end", day: null },
    ],
    note: "多洛米蒂 AV1；关系 177743 仅 69% way 接上，改用 way 名",
  },
  {
    id: "kungsleden",
    relationId: null,
    wayMatch: { regex: "Kungsleden" },
    bbox: [67.8, 17.0, 68.6, 18.9],
    waypoints: [
      { match: "Abisko", exact: "Abisko", label: "Abisko", kind: "start", day: null },
      { match: "Abiskojaure", exact: "Abiskojaure", label: "Abiskojaure", kind: "camp", day: 1 },
      { match: "Alesjaure", exact: "Alesjaure", label: "Alesjaure", kind: "camp", day: 2 },
      { match: "Tjäktja", exact: "Tjäktja", label: "Tjäktja", kind: "camp", day: 3 },
      { match: "Sälka", exact: "Sälka", label: "Sälka", kind: "camp", day: 4 },
      { match: "Singi", exact: "Singi", label: "Singi", kind: "camp", day: 5 },
      { match: "Kebnekaise fjällstation", exact: "Kebnekaise fjällstation", label: "Kebnekaise fjällstation", kind: "camp", day: 6 },
      { match: "Nikkaluokta", exact: "Nikkaluokta", label: "Nikkaluokta", kind: "end", day: null },
    ],
    note: "只覆盖 Abisko–Nikkaluokta 段 107km（全程 440km 分段多且难接）",
  },
  {
    id: "laugavegur",
    relationId: null,
    wayMatch: { regex: "Laugavegur" },
    /*
     * bbox 之前写成 [63.85 …]，把南半段整个切掉了 ——
     * Emstrur（约 63.79N）和 Þórsmörk（约 63.68N）都在框外，
     * 于是点位永远「未在 OSM 找到」，54km 的步道只剩 3 个点的折线。
     * 点位查询失败时先怀疑 bbox，再怀疑名字。
     */
    bbox: [63.55, -19.95, 64.35, -18.75],
    waypoints: [
      { match: "Landmannalaugar", exact: "Landmannalaugar", label: "Landmannalaugar", kind: "start", day: null },
      { match: "Hrafntinnusker", exact: "Hrafntinnusker", label: "Hrafntinnusker", kind: "camp", day: 1 },
      { match: "Álftavatn", exact: "Álftavatn", label: "Álftavatn", kind: "camp", day: 2 },
      // 冰岛语特殊字母（Þ/ó/ö）在 OSM 里两种写法都有，名字放宽到 ASCII 变体
      { match: "Emstrur|Emstrar", label: "Emstrur", kind: "camp", day: 3 },
      { match: "Þórsmörk|Thorsmork|Básar|Basär", label: "Þórsmörk", kind: "end", day: null },
    ],
    note: "冰岛 Laugavegur 54km；关系只有 2.3km",
  },
  {
    id: "julian-alps-trail",
    relationId: null,
    wayMatch: { regex: "Julian Alps Trail|Juliana Trail" },
    bbox: [46.25, 13.35, 46.65, 13.95],
    waypoints: [
      { match: "Kranjska Gora", exact: "Kranjska Gora", label: "Kranjska Gora", kind: "start", day: null },
      { match: "Mojstrana", exact: "Mojstrana", label: "Mojstrana", kind: "camp", day: 1 },
      { match: "Jesenice", exact: "Jesenice", label: "Jesenice", kind: "camp", day: 2 },
      { match: "Begunje na Gorenjskem", exact: "Begunje na Gorenjskem", label: "Begunje na Gorenjskem", kind: "camp", day: 3 },
      { match: "Bled", exact: "Bled", label: "Bled", kind: "camp", day: 4 },
      { match: "Goreljek", exact: "Goreljek", label: "Goreljek", kind: "camp", day: 5 },
      { match: "Stara Fužina", exact: "Stara Fužina", label: "Stara Fužina", kind: "camp", day: 6 },
      { match: "Podbrdo", exact: "Podbrdo", label: "Podbrdo", kind: "camp", day: 7 },
      { match: "Grahovo ob Bači", exact: "Grahovo ob Bači", label: "Grahovo ob Bači", kind: "camp", day: 8 },
      { match: "Most na Soči", exact: "Most na Soči", label: "Most na Soči", kind: "camp", day: 9 },
      { match: "Tolmin", exact: "Tolmin", label: "Tolmin", kind: "camp", day: 10 },
      { match: "Kobarid", exact: "Kobarid", label: "Kobarid", kind: "camp", day: 11 },
      { match: "Bovec", exact: "Bovec", label: "Bovec", kind: "camp", day: 12 },
      { match: "Log pod Mangartom", exact: "Log pod Mangartom", label: "Log pod Mangartom", kind: "camp", day: 13 },
      { match: "Kranjska Gora", exact: "Kranjska Gora", label: "Kranjska Gora", kind: "end", day: null },
    ],
    note: "斯洛文尼亚朱利安阿尔卑斯环线 270km；绕山脚、沿线无山屋",
  },
  {
    id: "peaks-of-the-balkans",
    relationId: null,
    wayMatch: { regex: "Peaks of the Balkans" },
    bbox: [42.15, 19.55, 42.75, 20.35],
    waypoints: [
      { match: "Theth", exact: "Theth", label: "Theth", kind: "start", day: null },
      { match: "Valbona", exact: "Valbona", label: "Valbona", kind: "camp", day: 1 },
      { match: "Çerem", exact: "Çerem", label: "Çerem", kind: "camp", day: 2 },
      { match: "Dobërdol", exact: "Dobërdol", label: "Dobërdol", kind: "camp", day: 3 },
      { match: "Milishevc", exact: "Milishevc", label: "Milishevc", kind: "camp", day: 4 },
      { match: "Kuqishtë", exact: "Kuqishtë", label: "Kuqishtë", kind: "camp", day: 5 },
      { match: "Vusanje", exact: "Vusanje", label: "Vusanje", kind: "camp", day: 6 },
      { match: "Plav", exact: "Plav", label: "Plav", kind: "end", day: null },
    ],
    note: "巴尔干三国跨境环线 192km",
  },
  {
    id: "fagaras-ridge",
    relationId: null,
    wayMatch: { regex: "Fagaras|Făgăraș|Fagarasului" },
    bbox: [45.35, 24.2, 45.85, 25.0],
    waypoints: [
      { match: "Turnu Roșu", exact: "Turnu Roșu", label: "Turnu Roșu", kind: "start", day: null },
      { match: "Cabana Suru", exact: "Cabana Suru", label: "Cabana Suru", kind: "camp", day: 1 },
      { match: "Cabana Negoiu", exact: "Cabana Negoiu", label: "Cabana Negoiu", kind: "camp", day: 2 },
      { match: "Bâlea Lac", exact: "Bâlea Lac", label: "Bâlea Lac", kind: "camp", day: 3 },
      { match: "Cabana Podragu", exact: "Cabana Podragu", label: "Cabana Podragu", kind: "camp", day: 4 },
      { match: "Fereastra Mică", exact: "Fereastra Mică", label: "Fereastra Mică", kind: "camp", day: 5 },
      { match: "Curmătura Brătilei", exact: "Curmătura Brătilei", label: "Curmătura Brătilei", kind: "camp", day: 6 },
      { match: "Cabana Plaiul Foii", exact: "Cabana Plaiul Foii", label: "Cabana Plaiul Foii", kind: "end", day: null },
    ],
    note: "罗马尼亚法格拉什山脊 92km",
  },
  {
    id: "long-trail",
    relationId: null,
    wayMatch: { regex: "Long Trail" },
    bbox: [42.55, -73.35, 45.05, -72.35],
    waypoints: [
      { match: "Journey's End", exact: "Journey's End", label: "Journey's End", kind: "start", day: null },
      { match: "Jay Camp", exact: "Jay Camp", label: "Jay Camp", kind: "camp", day: 1 },
      { match: "Taft Lodge", exact: "Taft Lodge", label: "Taft Lodge", kind: "camp", day: 2 },
      { match: "Montclair Glen Lodge", exact: "Montclair Glen Lodge", label: "Montclair Glen Lodge", kind: "camp", day: 3 },
      { match: "Stratton Pond ", exact: "Stratton Pond Shelter", label: "Stratton Pond Shelter", kind: "camp", day: 4 },
      { match: "Seth Warner ", exact: "Seth Warner Shelter", label: "Seth Warner Shelter", kind: "camp", day: 5 },
      { match: "马萨诸塞州界", exact: "马萨诸塞州界", label: "马萨诸塞州界", kind: "end", day: null },
    ],
    note: "佛蒙特长径 437.7km，全线无统一关系",
  },
  {
    id: "tahoe-rim-trail",
    relationId: null,
    wayMatch: { regex: "Tahoe Rim Trail" },
    bbox: [38.65, -120.35, 39.35, -119.65],
    waypoints: [
      { match: "Tahoe City", exact: "Tahoe City", label: "Tahoe City", kind: "start", day: null },
      { match: "Watson Lake", exact: "Watson Lake", label: "Watson Lake", kind: "camp", day: 1 },
      { match: "Marlette Peak", exact: "Marlette Peak", label: "Marlette Peak", kind: "camp", day: 2 },
      { match: "Hobart", exact: "Hobart", label: "Hobart", kind: "camp", day: 3 },
      { match: "Gray Lake", exact: "Gray Lake", label: "Gray Lake", kind: "camp", day: 4 },
      { match: "Middle Velma Lake", exact: "Middle Velma Lake", label: "Middle Velma Lake", kind: "camp", day: 5 },
      { match: "Richardson Lake", exact: "Richardson Lake", label: "Richardson Lake", kind: "camp", day: 6 },
      { match: "Tahoe City", exact: "Tahoe City", label: "Tahoe City", kind: "end", day: null },
    ],
    note: "太浩湖环线 265.5km",
  },
  {
    id: "timberline-trail",
    relationId: null,
    wayMatch: { regex: "Timberline Trail" },
    bbox: [45.3, -121.85, 45.5, -121.55],
    waypoints: [
      { match: "Timberline Lodge", exact: "Timberline Lodge", label: "Timberline Lodge", kind: "start", day: null },
      { match: "Ramona Falls", exact: "Ramona Falls", label: "Ramona Falls", kind: "camp", day: 1 },
      { match: "Elk Cove", exact: "Elk Cove", label: "Elk Cove", kind: "camp", day: 2 },
      { match: "Cloud Cap", exact: "Cloud Cap", label: "Cloud Cap", kind: "camp", day: 3 },
      { match: "Cairn Basin", exact: "Cairn Basin", label: "Cairn Basin", kind: "camp", day: 4 },
      { match: "Paradise Park", exact: "Paradise Park", label: "Paradise Park", kind: "camp", day: 5 },
      { match: "Timberline Lodge", exact: "Timberline Lodge", label: "Timberline Lodge", kind: "end", day: null },
    ],
    note: "胡德山环线 61.2km",
  },
  {
    id: "kalalau-trail",
    relationId: null,
    wayMatch: { regex: "Kalalau Trail" },
    bbox: [22.1, -159.75, 22.25, -159.45],
    waypoints: [
      { match: "Kēʻē Beach", exact: "Kēʻē Beach", label: "Kēʻē Beach", kind: "start", day: null },
      { match: "Hanakoa", exact: "Hanakoa", label: "Hanakoa", kind: "camp", day: 1 },
      { match: "Kalalau", exact: "Kalalau", label: "Kalalau", kind: "end", day: null },
    ],
    note: "可爱岛卡拉劳步道 17.7km 单程",
  },
  {
    id: "west-coast-trail",
    relationId: null,
    wayMatch: { regex: "West Coast Trail" },
    bbox: [48.45, -125.35, 48.95, -124.55],
    waypoints: [
      { match: "Pachena Bay", exact: "Pachena Bay", label: "Pachena Bay", kind: "start", day: null },
      { match: "Thrasher Cove", exact: "Thrasher Cove", label: "Thrasher Cove", kind: "camp", day: 1 },
      { match: "Camper Bay", exact: "Camper Bay", label: "Camper Bay", kind: "camp", day: 2 },
      { match: "Carmanah", exact: "Carmanah", label: "Carmanah", kind: "camp", day: 3 },
      { match: "Walbran", exact: "Walbran", label: "Walbran", kind: "camp", day: 4 },
      { match: "Tsusiat Falls", exact: "Tsusiat Falls", label: "Tsusiat Falls", kind: "camp", day: 5 },
      { match: "Michigan Creek", exact: "Michigan Creek", label: "Michigan Creek", kind: "camp", day: 6 },
      { match: "Gordon River", exact: "Gordon River", label: "Gordon River", kind: "end", day: null },
    ],
    note: "温哥华岛西海岸步道 75km",
  },
  {
    id: "maroon-bells-four-pass-loop",
    relationId: null,
    wayMatch: { regex: "Four Pass Loop|Maroon Bells" },
    bbox: [38.95, -107.05, 39.25, -106.75],
    waypoints: [
      { match: "Maroon Bells", exact: "Maroon Bells", label: "Maroon Bells 登山口", kind: "start", day: null },
      { match: "West Maroon Pass", label: "西马龙山口", kind: "pass", day: 1 },
      { match: "East Maroon Pass", label: "东马龙山口", kind: "pass", day: 2 },
      { match: "Maroon Peak", label: "马龙峰", kind: "summit", day: 3 },
      { match: "Maroon Bells", exact: "Maroon Bells", label: "Maroon Bells 登山口", kind: "end", day: null },
    ],
    note: "阿斯彭四垭口环线 41.8km",
  },
  {
    id: "milford-track",
    relationId: null,
    wayMatch: { regex: "Milford Track" },
    bbox: [-45.05, 167.6, -44.55, 168.25],
    waypoints: [
      { match: "Glade Wharf", exact: "Glade Wharf", label: "Glade Wharf", kind: "start", day: null },
      { match: "Clinton ", exact: "Clinton Hut", label: "Clinton Hut", kind: "camp", day: 1 },
      { match: "Mintaro ", exact: "Mintaro Hut", label: "Mintaro Hut", kind: "camp", day: 2 },
      { match: "Dumpling ", exact: "Dumpling Hut", label: "Dumpling Hut", kind: "camp", day: 3 },
      { match: "Sandfly Point", exact: "Sandfly Point", label: "Sandfly Point", kind: "end", day: null },
    ],
    note: "新西兰峡湾米尔福德步道 53.5km；OSM 无同名关系",
  },
  {
    id: "overland-track",
    relationId: null,
    wayMatch: { regex: "Overland Track" },
    bbox: [-42.15, 145.75, -41.55, 146.15],
    waypoints: [
      { match: "Ronny Creek", exact: "Ronny Creek", label: "Ronny Creek", kind: "start", day: null },
      { match: "Waterfall Valley ", exact: "Waterfall Valley Hut", label: "Waterfall Valley Hut", kind: "camp", day: 1 },
      { match: "Windermere ", exact: "Windermere Hut", label: "Windermere Hut", kind: "camp", day: 2 },
      { match: "Pelion ", exact: "Pelion Hut", label: "Pelion Hut", kind: "camp", day: 3 },
      { match: "Kia Ora ", exact: "Kia Ora Hut", label: "Kia Ora Hut", kind: "camp", day: 4 },
      { match: "Bert Nichols ", exact: "Bert Nichols Hut", label: "Bert Nichols Hut", kind: "camp", day: 5 },
      { match: "Narcissus ", exact: "Narcissus Hut", label: "Narcissus Hut", kind: "end", day: null },
    ],
    note: "塔斯马尼亚跨陆步道 65km；关系只有 section 5",
  },
  {
    id: "larapinta-trail",
    relationId: null,
    wayMatch: { regex: "Larapinta Trail" },
    bbox: [-24.6, 130.8, -23.1, 134.0],
    waypoints: [
      { match: "Alice Springs Telegraph Station", exact: "Alice Springs Telegraph Station", label: "Alice Springs Telegraph Station", kind: "start", day: null },
      { match: "Wallaby Gap", exact: "Wallaby Gap", label: "Wallaby Gap", kind: "camp", day: 1 },
      { match: "Simpsons Gap", exact: "Simpsons Gap", label: "Simpsons Gap", kind: "camp", day: 2 },
      { match: "Hugh Gorge", exact: "Hugh Gorge", label: "Hugh Gorge", kind: "camp", day: 3 },
      { match: "Counts Point", exact: "Counts Point", label: "Counts Point", kind: "camp", day: 4 },
      { match: "Ormiston Gorge", exact: "Ormiston Gorge", label: "Ormiston Gorge", kind: "camp", day: 5 },
      { match: "Redbank Gorge", exact: "Redbank Gorge", label: "Redbank Gorge", kind: "camp", day: 6 },
      { match: "Mount Sonder 顶峰", exact: "Mount Sonder 顶峰", label: "Mount Sonder 顶峰", kind: "end", day: null },
    ],
    note: "澳洲拉拉平塔步道 231km，12 段",
  },
  {
    id: "kilimanjaro-machame",
    relationId: null,
    wayMatch: { regex: "Machame" },
    bbox: [-3.35, 37.3, -2.95, 37.65],
    waypoints: [
      { match: "Machame Gate", exact: "Machame Gate", label: "Machame Gate", kind: "start", day: null },
      { match: "Machame Camp", exact: "Machame Camp", label: "Machame Camp", kind: "camp", day: 1 },
      { match: "Shira 2 Camp", exact: "Shira 2 Camp", label: "Shira 2 Camp", kind: "camp", day: 2 },
      { match: "Barranco Camp", exact: "Barranco Camp", label: "Barranco Camp", kind: "camp", day: 3 },
      { match: "Karanga Camp", exact: "Karanga Camp", label: "Karanga Camp", kind: "camp", day: 4 },
      { match: "Barafu Camp", exact: "Barafu Camp", label: "Barafu Camp", kind: "camp", day: 5 },
      { match: "Mweka Camp", exact: "Mweka Camp", label: "Mweka Camp", kind: "camp", day: 6 },
      { match: "Mweka Gate", exact: "Mweka Gate", label: "Mweka Gate", kind: "camp", day: 7 },
      { match: "Uhuru Peak", exact: "Uhuru Peak", label: "Uhuru Peak", kind: "end", day: null },
    ],
    note: "乞力马扎罗 Machame 线 62km；关系仅 76% way 接上",
  },
  {
    id: "mount-toubkal",
    relationId: null,
    wayMatch: { regex: "Toubkal|Tubkal" },
    bbox: [30.85, -8.05, 31.25, -7.75],
    waypoints: [
      { match: "Imlil", exact: "Imlil", label: "Imlil", kind: "start", day: null },
      { match: "Chamharouch", label: "Chamharouch", kind: "village", day: 1 },
      // OSM 里叫 "Bureau de Contrôle ... Refuge de Toubkal"，只匹配 Refuge 段
      { match: "de Toubkal|Refuge du Toubkal|Refuge Toubkal|Les Mouflons", label: "Refuge du Toubkal", kind: "camp", day: 1 },
      // 峰顶节点 name 是 "Jbel Toubkal جبل توبقال"，name:en 才是 "Toubkal"
      { match: "^Jbel Toubkal", exact: "Toubkal", label: "图卜卡勒峰", kind: "summit", day: 2 },
      { match: "Imlil", exact: "Imlil", label: "Imlil", kind: "end", day: null },
    ],
    note: "摩洛哥图卜卡勒峰 30km",
  },
  {
    id: "laguna-de-los-tres",
    /*
     * 唯一有可用关系的一条：rel/4485261「Sendero Laguna de los Tres」11.3km 单程，
     * 与官方往返 25km 口径吻合（往返 = 原路返回）。其余 29 条都只能走 wayMatch/点位。
     */
    relationId: 4485261,
    bbox: [-49.4, -73.1, -49.2, -72.75],
    waypoints: [
      { match: "El Chaltén", exact: "El Chaltén", label: "El Chaltén", kind: "start", day: null },
      { match: "Laguna Capri", exact: "Camping Laguna Capri", label: "Camping Laguna Capri", kind: "camp", day: 1 },
      { match: "Poincenot", exact: "Camping Poincenot", label: "Camping Poincenot", kind: "camp", day: 2 },
      { match: "de los Tres", exact: "Laguna de los Tres", label: "Laguna de los Tres", kind: "end", day: null },
    ],
    note: "巴塔哥尼亚菲茨罗伊三湖 25km 往返；OSM 有单程关系 4485261",
  },
  {
    id: "nakasendo",
    relationId: null,
    wayMatch: { regex: "中山道|Nakasend" },
    bbox: [35.4, 137.4, 35.6, 137.7],
    waypoints: [
      { match: "馬籠宿", exact: "馬籠宿", label: "馬籠宿", kind: "start", day: null },
      { match: "妻籠宿", exact: "妻籠宿", label: "妻籠宿", kind: "end", day: null },
    ],
    note: "只收录馬籠宿—妻籠宿 8km 精华段",
  },
  {
    id: "fuji-yoshida-trail",
    relationId: null,
    wayMatch: { regex: "富士山|Mount Fuji" },
    bbox: [35.33, 138.65, 35.47, 138.8],
    waypoints: [
      // OSM 里这个 locality 的 name 就是「五合目」，name:en 是 Fuji-Subaru Line Fifth station
      { match: "^五合目$", exact: "五合目", label: "富士スバルライン五合目", kind: "start", day: null },
      { match: "^本八合目$", label: "本八合目", kind: "camp", day: 1 },
      { match: "^富士山$", exact: "富士山", label: "富士山剑峰", kind: "summit", day: 2 },
      { match: "^五合目$", exact: "五合目", label: "富士スバルライン五合目", kind: "end", day: null },
    ],
    note: "富士吉田线：上山 6.8km + 下山 7km",
  },
  {
    id: "yushan-main-peak",
    relationId: null,
    wayMatch: { regex: "玉山" },
    bbox: [23.44, 120.88, 23.56, 121.02],
    waypoints: [
      { match: "塔塔加", exact: "塔塔加", label: "塔塔加", kind: "start", day: null },
      { match: "玉山塔塔加鞍部", label: "玉山登山口", kind: "poi", day: 1 },
      { match: "孟祿亭", label: "孟祿亭", kind: "poi", day: 1 },
      { match: "玉山前峰", label: "前峰登山口", kind: "poi", day: 1 },
      { match: "玉山西峰", label: "玉山西峰", kind: "summit", day: 1 },
      { match: "排雲", exact: "排雲山莊", label: "排雲山莊", kind: "camp", day: 1 },
      { match: "玉山主峰", exact: "玉山主峰", label: "玉山主峰", kind: "summit", day: 2 },
    ],
    note: "玉山主峰：塔塔加—排雲山莊—主峰",
  },
  {
    id: "jeju-olle-trail",
    relationId: null,
    wayMatch: { regex: "제주올레|Jeju Olle|올레" },
    bbox: [33.05, 126.1, 33.62, 126.98],
    waypoints: [
      { match: "제주", exact: "제주", label: "제주", kind: "start", day: null },
      { match: "성산", exact: "성산", label: "성산", kind: "camp", day: 1 },
      { match: "표선", exact: "표선", label: "표선", kind: "camp", day: 2 },
      { match: "서귀포", exact: "서귀포", label: "서귀포", kind: "camp", day: 3 },
      { match: "중문", exact: "중문", label: "중문", kind: "camp", day: 4 },
      { match: "대정", exact: "대정", label: "대정", kind: "camp", day: 5 },
      { match: "한림", exact: "한림", label: "한림", kind: "camp", day: 6 },
      { match: "애월", exact: "애월", label: "애월", kind: "camp", day: 7 },
      { match: "조천", exact: "조천", label: "조천", kind: "end", day: null },
    ],
    note: "济州偶来 27 段全网；抓不全时退回点位示意",
  },
  {
    id: "mount-kinabalu",
    relationId: null,
    wayMatch: { regex: "Kinabalu" },
    bbox: [6.0, 116.5, 6.16, 116.66],
    waypoints: [
      { match: "Timpohon Gate", exact: "Timpohon Gate", label: "Timpohon Gate", kind: "start", day: null },
      // Panalaban / Low's Peak 在 OSM 里没有同名节点；山名节点是 "Gunung Kinabalu"（name:en = Mount Kinabalu）
      { match: "Pondok Lowii", label: "Pondok Lowii", kind: "poi", day: 1 },
      { match: "Gunung Kinabalu", exact: "Mount Kinabalu", label: "京那巴鲁峰", kind: "summit", day: 2 },
      { match: "Timpohon Gate", exact: "Timpohon Gate", label: "Timpohon Gate", kind: "end", day: null },
    ],
    note: "沙巴神山：Timpohon Gate—Panalaban—Low's Peak",
  },
  {
    id: "mount-rinjani",
    relationId: null,
    wayMatch: { regex: "Rinjani" },
    bbox: [-8.46, 116.4, -8.24, 116.56],
    waypoints: [
      { match: "^Sembalun$|Sembalun Lawang", label: "Sembalun", kind: "start", day: null },
      // 火山口湖/营地裂点在 OSM 里没有同名节点，用火山本体做中段锚点
      { match: "^Rinjani$|Gunung Rinjani", label: "林贾尼火山", kind: "summit", day: 2 },
      { match: "^Senaru$", exact: "Senaru", label: "Senaru", kind: "end", day: null },
    ],
    note: "龙目岛林贾尼：Sembalun 上 / Senaru 下",
  },
  /*
   * ── 第二批世界长线（批量调研收编，2026-11-22） ──
   *
   * 这 24 条的共同点：OSM 里几乎没有一条完整关系 —— 要么被拆成十几段，
   * 要么只有英文名没有本地名，要么干脆没建关系。所以统一走两级策略：
   * 先按 way 名拼接（过长度守卫），拼不出来再退回具名点位示意连线。
   * 点位取自 logistics.camps 的逐日营地 + 起终点，最多 10 个；
   * 营地缺失的线（如 GR10/GR11）就只有起终点，画出来是一根直线 ——
   * 那是真实的信息状态，不是渲染 bug。
   */
  {
    id: "gr10-pyrenees",
    relationId: null,
    wayMatch: { regex: "GR ?10" },
    /* 北边界原来是 43.20，而 Hendaye 在 43.36N —— 起点被切在框外。长线 bbox 必须盖到两端。 */
    bbox: [42.3, -1.95, 43.42, 3.3],
    waypoints: [
      { match: "Hendaye", label: "Hendaye", kind: "start", day: null },
      { match: "Banyuls-sur-Mer", label: "Banyuls-sur-Mer", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "gr11-pyrenees",
    relationId: null,
    wayMatch: { regex: "GR ?11" },
    /* 同理：Cabo de Higuer 43.37N、Cap de Creus 3.32E 都在原来的框外。 */
    bbox: [42.25, -2.15, 43.42, 3.42],
    waypoints: [
      { match: "Cabo Higuer", label: "Cabo Higuer", kind: "start", day: null },
      { match: "Cap de Creus", label: "Cap de Creus", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "camino-del-norte",
    relationId: null,
    wayMatch: { regex: "Camino (del|de) Norte" },
    bbox: [42.8, -4.1, 43.6, -1.7],
    waypoints: [
      { match: "Irún", label: "Irún", kind: "start", day: null },
      { match: "San Sebastián", label: "San Sebastián", kind: "camp", day: 1 },
      { match: "Zarautz", label: "Zarautz", kind: "camp", day: 2 },
      { match: "Deba", label: "Deba", kind: "camp", day: 3 },
      { match: "Markina-Xemein", label: "Markina-Xemein", kind: "camp", day: 4 },
      { match: "Gernika", label: "Gernika", kind: "camp", day: 5 },
      { match: "Lezama", label: "Lezama", kind: "camp", day: 6 },
      { match: "Bilbao", label: "Bilbao", kind: "camp", day: 7 },
      { match: "Portugalete", label: "Portugalete", kind: "camp", day: 8 },
      { match: "Santiago de Compostela", label: "Santiago de Compostela", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "camino-primitivo",
    relationId: null,
    wayMatch: { regex: "Camino Primitivo" },
    /*
     * bbox 之前写成 [43,-6.4,43.5,-5.8]，只盖住 Oviedo→Tineo 这一段，
     * Santiago（约 -8.54E）在框外 —— 终点永远「未在 OSM 找到」，
     * 320km 的朝圣线被画成 58km 的头一段。长线 bbox 必须一路盖到终点。
     */
    bbox: [42.85, -8.6, 43.55, -5.75],
    waypoints: [
      { match: "Oviedo", label: "Oviedo", kind: "start", day: null },
      { match: "Grado", label: "Grado", kind: "camp", day: 1 },
      { match: "Salas", label: "Salas", kind: "camp", day: 2 },
      { match: "Tineo", label: "Tineo", kind: "camp", day: 3 },
      { match: "Borres", label: "Borres", kind: "camp", day: 4 },
      { match: "Berducedo", label: "Berducedo", kind: "camp", day: 5 },
      { match: "Grandas de Salime", label: "Grandas de Salime", kind: "camp", day: 6 },
      { match: "A Fonsagrada", label: "A Fonsagrada", kind: "camp", day: 7 },
      { match: "O Cádavo", label: "O Cádavo", kind: "camp", day: 8 },
      { match: "Santiago de Compostela", label: "Santiago de Compostela", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "south-west-coast-path",
    relationId: null,
    wayMatch: { regex: "South West Coast Path" },
    bbox: [50, -5.8, 51.3, -3],
    waypoints: [
      { match: "Minehead", label: "Minehead", kind: "start", day: null },
      { match: "Westward Ho!", label: "Westward Ho!", kind: "camp", day: 7 },
      { match: "Padstow", label: "Padstow", kind: "camp", day: 14 },
      { match: "St Ives", label: "St Ives", kind: "camp", day: 20 },
      { match: "The Lizard", label: "The Lizard", kind: "camp", day: 26 },
      { match: "Par", label: "Par", kind: "camp", day: 32 },
      { match: "Torcross", label: "Torcross", kind: "camp", day: 39 },
      { match: "Seaton", label: "Seaton", kind: "camp", day: 45 },
      { match: "South Haven Point", label: "South Haven Point", kind: "camp", day: 52 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "pennine-way",
    relationId: null,
    wayMatch: { regex: "Pennine Way" },
    bbox: [53, -2.6, 55.6, -1.4],
    waypoints: [
      { match: "Edale", label: "Edale", kind: "start", day: null },
      { match: "Crowden", label: "Crowden", kind: "camp", day: 1 },
      { match: "Standedge", label: "Standedge", kind: "camp", day: 2 },
      { match: "Calder Valley", label: "Calder Valley", kind: "camp", day: 3 },
      { match: "Ickornshaw", label: "Ickornshaw", kind: "camp", day: 4 },
      { match: "Malham", label: "Malham", kind: "camp", day: 5 },
      { match: "Horton in Ribblesdale", label: "Horton in Ribblesdale", kind: "camp", day: 6 },
      { match: "Hawes", label: "Hawes", kind: "camp", day: 7 },
      { match: "Tan Hill", label: "Tan Hill", kind: "camp", day: 8 },
      { match: "Kirk Yetholm", label: "Kirk Yetholm", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "offas-dyke-path",
    relationId: null,
    wayMatch: { regex: "Offa.s Dyke" },
    bbox: [51.6, -3.1, 53.4, -2.9],
    waypoints: [
      { match: "Sedbury Cliffs", label: "Sedbury Cliffs", kind: "start", day: null },
      { match: "Monmouth", label: "Monmouth", kind: "camp", day: 1 },
      { match: "Pandy", label: "Pandy", kind: "camp", day: 2 },
      { match: "Hay-on-Wye", label: "Hay-on-Wye", kind: "camp", day: 3 },
      { match: "Kington", label: "Kington", kind: "camp", day: 4 },
      { match: "Knighton", label: "Knighton", kind: "camp", day: 5 },
      { match: "Brompton Crossroads", label: "Brompton Crossroads", kind: "camp", day: 6 },
      { match: "Buttington Bridge", label: "Buttington Bridge", kind: "camp", day: 7 },
      { match: "Llanymynech", label: "Llanymynech", kind: "camp", day: 8 },
      { match: "Prestatyn", label: "Prestatyn", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "hadrians-wall-path",
    relationId: null,
    wayMatch: { regex: "Hadrian.s Wall" },
    bbox: [54.85, -3.3, 55.05, -1.6],
    waypoints: [
      { match: "Wallsend", label: "Wallsend", kind: "start", day: null },
      { match: "Heddon-on-the-Wall", label: "Heddon-on-the-Wall", kind: "camp", day: 1 },
      { match: "Chollerford", label: "Chollerford", kind: "camp", day: 2 },
      { match: "Steel Rigg", label: "Steel Rigg", kind: "camp", day: 3 },
      { match: "Walton", label: "Walton", kind: "camp", day: 4 },
      { match: "Carlisle", label: "Carlisle", kind: "camp", day: 5 },
      { match: "Bowness-on-Solway", label: "Bowness-on-Solway", kind: "camp", day: 6 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "yakushima-arakawa",
    relationId: null,
    wayMatch: { regex: "荒川登山道|Arakawa" },
    bbox: [30.28, 130.5, 30.4, 130.68],
    waypoints: [
      { match: "荒川", label: "荒川登山口", kind: "start", day: null },
      { match: "高塚", label: "高塚", kind: "camp", day: 1 },
      { match: "新高塚", label: "新高塚", kind: "camp", day: 1 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "daisetsuzan",
    relationId: null,
    wayMatch: { regex: "旭岳|黒岳|Daisetsuzan" },
    bbox: [43.62, 142.85, 43.75, 143.05],
    waypoints: [
      { match: "旭岳", label: "旭岳ロープウェイ姿見駅", kind: "start", day: null },
      { match: "黒岳", label: "黒岳", kind: "camp", day: 1 },
      { match: "白雲岳", label: "白雲岳避難", kind: "camp", day: null },
      { match: "裏旭", label: "裏旭", kind: "camp", day: null },
      { match: "黒岳", label: "黒岳ロープウェイ山麓駅", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "tateyama-kurobe",
    relationId: null,
    wayMatch: { regex: "立山|Tateyama" },
    bbox: [36.53, 137.55, 36.62, 137.72],
    waypoints: [
      { match: "室堂ターミナル", label: "室堂ターミナル", kind: "start", day: null },
      { match: "雷鳥沢", label: "雷鳥沢ヒュッテ", kind: "camp", day: 1 },
      { match: "雷鳥沢キャンプ場", label: "雷鳥沢キャンプ場", kind: "camp", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "xueshan-main-east",
    relationId: null,
    wayMatch: { regex: "雪山|雪山主峰|Xueshan" },
    /* bbox 原来东边界 121.08，而雪山主峰在 121.23 —— 顶被切在框外，只能找到登山口。 */
    bbox: [24.3, 120.93, 24.45, 121.3],
    waypoints: [
      { match: "雪山登山口|登山口", label: "雪山登山口", kind: "start", day: null },
      { match: "七卡", label: "七卡", kind: "camp", day: 1 },
      { match: "三六九|369", label: "三六九", kind: "camp", day: 1 },
      { match: "雪山主峰|Xueshan", label: "雪山主峰", kind: "summit", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "jiaming-lake",
    relationId: null,
    wayMatch: { regex: "嘉明湖|Jiaming" },
    bbox: [23.2, 120.95, 23.35, 121.1],
    waypoints: [
      { match: "向陽國家森林遊樂區", label: "向陽國家森林遊樂區登山口", kind: "start", day: null },
      { match: "向陽", label: "向陽", kind: "camp", day: 1 },
      { match: "嘉明湖", label: "嘉明湖", kind: "camp", day: 2 },
      { match: "嘉明湖營地", label: "嘉明湖營地", kind: "camp", day: 2 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "seoraksan-daecheongbong",
    relationId: null,
    wayMatch: { regex: "大青峰|Daecheongbong" },
    bbox: [38.1, 128.35, 38.22, 128.52],
    waypoints: [
      /* 남설악 查不到；비선대（小公园一侧的登山口）与 희운각대피소 都能查到。 */
      { match: "비선대|Biseondae", label: "비선대", kind: "start", day: null },
      { match: "희운각대피소|희운각|Huiungak", label: "희운각대피소", kind: "camp", day: null },
      { match: "대청봉|Daecheongbong", label: "대청봉", kind: "summit", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "hallasan-seongpanak",
    relationId: null,
    wayMatch: { regex: "城板岳|Seongpanak|성판악" },
    /* 西边界原来是 126.55，而白鹿潭在 126.533 —— 峰顶被切在框外。
     * 这条线的两个点一个在东（성판악 126.62）一个在西（백록담 126.53）。 */
    bbox: [33.3, 126.45, 33.45, 126.75],
    waypoints: [
      /* 진달래밭 在 OSM / Nominatim 里都查不到，去掉；성판악 与 백록담 都能查到。 */
      { match: "성판악|Seongpanak", label: "성판악", kind: "start", day: null },
      { match: "백록담|Baengnokdam", label: "백록담（火口湖）", kind: "summit", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "fansipan",
    relationId: null,
    wayMatch: { regex: "Fansipan|番西邦" },
    bbox: [22.3, 103.7, 22.4, 103.85],
    waypoints: [
      { match: "Trạm Tôn|Tram Ton", label: "Trạm Tôn", kind: "start", day: null },
      { match: "Fansipan", label: "Fansipan", kind: "summit", day: 1 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "high-sierra-trail",
    relationId: null,
    wayMatch: { regex: "High Sierra Trail" },
    bbox: [36.3, -118.8, 37.9, -118],
    waypoints: [
      { match: "Crescent Meadow Trailhead", label: "Crescent Meadow Trailhead", kind: "start", day: null },
      { match: "Bearpaw Meadow", label: "Bearpaw Meadow", kind: "camp", day: 1 },
      { match: "Big Arroyo Junction", label: "Big Arroyo Junction", kind: "camp", day: 2 },
      { match: "Moraine Lake", label: "Moraine Lake", kind: "camp", day: 3 },
      { match: "Junction Meadow", label: "Junction Meadow", kind: "camp", day: 4 },
      { match: "Crabtree Ranger Station", label: "Crabtree Ranger Station", kind: "camp", day: 5 },
      { match: "Trail Camp / Outpost Camp", label: "Trail Camp / Outpost Camp", kind: "camp", day: 6 },
      { match: "Whitney Portal", label: "Whitney Portal", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "mount-whitney",
    relationId: null,
    wayMatch: { regex: "Mount Whitney|Whitney" },
    bbox: [36.5, -118.35, 36.65, -118.1],
    waypoints: [
      { match: "Whitney Portal Trailhead", label: "Whitney Portal Trailhead", kind: "start", day: null },
      { match: "Outpost Camp", label: "Outpost Camp", kind: "camp", day: 1 },
      { match: "Trail Camp", label: "Trail Camp", kind: "camp", day: 1 },
      { match: "Mount Whitney Summit", label: "Mount Whitney Summit", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "grand-canyon-rim-to-rim",
    relationId: null,
    wayMatch: { regex: "Rim.to.Rim|North Kaibab|Bright Angel" },
    bbox: [35.95, -112.3, 36.35, -111.85],
    waypoints: [
      { match: "North Kaibab Trailhead", label: "North Kaibab Trailhead", kind: "start", day: null },
      { match: "Cottonwood Campground", label: "Cottonwood Campground", kind: "camp", day: 1 },
      { match: "Bright Angel Campground / Phantom Ranch", label: "Bright Angel Campground / Phantom Ranch", kind: "camp", day: 1 },
      { match: "Bright Angel Trailhead", label: "Bright Angel Trailhead", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "half-dome",
    relationId: null,
    wayMatch: { regex: "Half Dome" },
    bbox: [37.68, -119.6, 37.78, -119.45],
    waypoints: [
      { match: "Happy Isles Trailhead", label: "Happy Isles Trailhead", kind: "start", day: null },
      { match: "Yosemite Valley", label: "Yosemite Valley", kind: "camp", day: 1 },
      { match: "Half Dome ", label: "Half Dome", kind: "camp", day: 1 },
      { match: "Half Dome", label: "Half Dome", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "zion-narrows",
    relationId: null,
    wayMatch: { regex: "Zion Narrows|Narrows" },
    bbox: [37.2, -113.05, 37.4, -112.75],
    waypoints: [
      { match: "Chamberlain's Ranch", label: "Chamberlain's Ranch", kind: "start", day: null },
      { match: "Narrows 指定", label: "Narrows 指定", kind: "camp", day: 1 },
      { match: "Temple of Sinawava", label: "Temple of Sinawava", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "mount-assiniboine",
    relationId: null,
    wayMatch: { regex: "Assiniboine" },
    bbox: [50.85, -115.9, 51.1, -115.6],
    waypoints: [
      { match: "Sunshine Village Ski Area", label: "Sunshine Village Ski Area", kind: "start", day: null },
      { match: "Og Lake", label: "Og Lake", kind: "camp", day: 1 },
      { match: "Magog Lake", label: "Magog Lake", kind: "camp", day: 2 },
      { match: "出山", label: "出山", kind: "camp", day: 4 },
      { match: "Mount Shark / Spray Reservoir Trailhead", label: "Mount Shark / Spray Reservoir Trailhead", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "berg-lake-trail",
    relationId: null,
    wayMatch: { regex: "Berg Lake" },
    bbox: [53, -119.3, 53.2, -118.95],
    waypoints: [
      { match: "Berg Lake Trailhead", label: "Berg Lake Trailhead", kind: "start", day: null },
      { match: "Kinney Lake", label: "Kinney Lake", kind: "camp", day: 1 },
      { match: "Whitehorn", label: "Whitehorn", kind: "camp", day: 1 },
      { match: "Emperor Falls", label: "Emperor Falls", kind: "camp", day: 2 },
      { match: "Marmot", label: "Marmot", kind: "camp", day: 2 },
      { match: "Berg Lake", label: "Berg Lake", kind: "camp", day: 2 },
      { match: "Rearguard", label: "Rearguard", kind: "camp", day: 3 },
      { match: "Robson Pass", label: "Robson Pass", kind: "camp", day: 3 },
      { match: "Robson Pass / Berg Lake", label: "Robson Pass / Berg Lake", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "tonquin-valley",
    relationId: null,
    wayMatch: { regex: "Tonquin" },
    bbox: [52.6, -118.3, 52.85, -117.95],
    waypoints: [
      { match: "Portal Creek Trailhead", label: "Portal Creek Trailhead", kind: "start", day: null },
      { match: "Portal", label: "Portal", kind: "camp", day: 1 },
      { match: "Maccarib", label: "Maccarib", kind: "camp", day: 1 },
      { match: "Amethyst", label: "Amethyst", kind: "camp", day: 2 },
      { match: "Surprise Point", label: "Surprise Point", kind: "camp", day: 2 },
      { match: "Clitheroe", label: "Clitheroe", kind: "camp", day: 2 },
      { match: "Switchback", label: "Switchback", kind: "camp", day: 2 },
      { match: "Astoria", label: "Astoria", kind: "camp", day: 3 },
      { match: "Wates-Gibson ", label: "Wates-Gibson Hut", kind: "camp", day: 2 },
      { match: "Astoria Trailhead", label: "Astoria Trailhead", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  /*
   * ── 第三批世界长线（阿尔卑斯/北欧/巴尔干 + 拉美/非洲/大洋洲/中东，2026-11-22） ──
   *
   * 与上一批同样的两级策略。这批里有两条是超长纵走（Via Alpina 红线 2000km、
   * Via Dinarica 2000km），bbox 跨好几个国家，点位查询一定要走分批 + 四等分重试，
   * 否则一次查询直接 60 秒超时、一个点位都拿不到。
   */
  {
    id: "via-alpina-red-1",
    relationId: null,
    wayMatch: { regex: "Via Alpina" },
    bbox: [45.8, 6, 47.6, 14.5],
    waypoints: [
      { match: "Trieste", label: "Trieste", kind: "start", day: null },
      { match: "Sücka", label: "Sücka", kind: "camp", day: null },
      { match: "Lenk", label: "Lenk", kind: "camp", day: null },
      { match: "de Nice", label: "Refuge de Nice", kind: "camp", day: null },
      { match: "Monaco", label: "Monaco", kind: "camp", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "tre-cime-di-lavaredo",
    relationId: null,
    wayMatch: { regex: "Tre Cime|Drei Zinnen" },
    bbox: [46.58, 12.23, 46.68, 12.35],
    waypoints: [
      { match: "Rifugio Auronzo", label: "Rifugio Auronzo", kind: "start", day: null },
      { match: "Forcella Lavaredo", label: "Forcella Lavaredo", kind: "camp", day: 1 },
      { match: "Rifugio Locatelli", label: "Rifugio Locatelli", kind: "camp", day: 1 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "alta-via-2",
    relationId: null,
    wayMatch: { regex: "Alta Via ?2|Alta Via n. ?2" },
    /* Bressanone 46.72N → Feltre 46.02N，原框 [46.4,46.65] 把南北两端都切掉了。 */
    bbox: [45.95, 11.55, 46.78, 12.1],
    waypoints: [
      { match: "Bressanone", label: "Bressanone", kind: "start", day: null },
      { match: "Passo Cereda", label: "Passo Cereda", kind: "camp", day: 11 },
      { match: "Bivacco Feltre / Walter Bodo", label: "Bivacco Feltre / Walter Bodo", kind: "camp", day: 11 },
      { match: "Rifugio Bruno Boz", label: "Rifugio Bruno Boz", kind: "camp", day: 11 },
      { match: "Passo Pietena", label: "Passo Pietena", kind: "camp", day: 12 },
      { match: "Rifugio Giorgio Dal Piaz", label: "Rifugio Giorgio Dal Piaz", kind: "camp", day: 12 },
      { match: "Passo Croce d'Aune", label: "Passo Croce d'Aune", kind: "camp", day: 13 },
      { match: "Feltre", label: "Feltre", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "sentiero-degli-dei",
    relationId: null,
    wayMatch: { regex: "Sentiero degli Dei|Path of the Gods" },
    bbox: [40.6, 14.45, 40.68, 14.6],
    waypoints: [
      { match: "Bomerano", label: "Bomerano", kind: "start", day: null },
      { match: "Colle Serra", label: "Colle Serra", kind: "camp", day: 1 },
      { match: "Nocelle", label: "Nocelle", kind: "camp", day: 1 },
      { match: "Positano", label: "Positano", kind: "camp", day: 1 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "via-dinarica",
    relationId: null,
    wayMatch: { regex: "Via Dinarica" },
    bbox: [42, 13.5, 46.6, 20.5],
    waypoints: [
      { match: "Postojna", label: "Postojna", kind: "start", day: null },
      { match: "Bihać", label: "Bihać", kind: "camp", day: null },
      { match: "Mostar", label: "Mostar", kind: "camp", day: null },
      { match: "Sarajevo", label: "Sarajevo", kind: "camp", day: null },
      { match: "Foča", label: "Foča", kind: "camp", day: null },
      { match: "Žabljak", label: "Žabljak", kind: "camp", day: null },
      { match: "Valbona", label: "Valbona", kind: "camp", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "tatranska-magistrala",
    relationId: null,
    wayMatch: { regex: "Tatransk|Magistr" },
    bbox: [49.05, 19.6, 49.3, 20.25],
    waypoints: [
      { match: "Ždiar", label: "Ždiar", kind: "start", day: null },
      { match: "Chata pri Zelenom plese", label: "Chata pri Zelenom plese", kind: "camp", day: 1 },
      { match: "Zámkovského chata", label: "Zámkovského chata", kind: "camp", day: 2 },
      { match: "Popradské pleso", label: "Popradské pleso", kind: "camp", day: 3 },
      { match: "Podbanské", label: "Podbanské", kind: "camp", day: 4 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "jotunheimen-traverse",
    relationId: null,
    wayMatch: { regex: "Jotunheimen" },
    bbox: [61.45, 8.2, 61.7, 8.75],
    waypoints: [
      { match: "Gjendesheim", label: "Gjendesheim", kind: "start", day: null },
      { match: "Memurubu", label: "Memurubu", kind: "camp", day: 1 },
      { match: "Gjendebu", label: "Gjendebu", kind: "camp", day: 2 },
      { match: "Torfinnsbu", label: "Torfinnsbu", kind: "camp", day: 3 },
      { match: "Fondsbu", label: "Fondsbu", kind: "camp", day: 4 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "fimmvorduhals",
    relationId: null,
    wayMatch: { regex: "Fimmv.r.uh.ls|Fimmvorduhals" },
    bbox: [63.55, -19.75, 63.7, -19.3],
    waypoints: [
      { match: "Skógar", label: "Skógar", kind: "start", day: null },
      { match: "Baldvinsskáli", label: "Baldvinsskáli", kind: "camp", day: 1 },
      { match: "Fimmvörðuhálsskáli", label: "Fimmvörðuhálsskáli", kind: "camp", day: 1 },
      { match: "Þórsmörk", label: "Þórsmörk", kind: "camp", day: 2 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "huayhuash-circuit",
    relationId: null,
    wayMatch: { regex: "Huayhuash" },
    bbox: [-10.55, -77.05, -10.15, -76.75],
    waypoints: [
      { match: "Cuartelhuain", label: "Cuartelhuain", kind: "start", day: null },
      { match: "Mitacocha", label: "Laguna Mitacocha", kind: "camp", day: 2 },
      { match: "Carhuacocha", label: "Laguna Carhuacocha", kind: "camp", day: 3 },
      { match: "Trapecio", label: "Campamento Trapecio", kind: "camp", day: 4 },
      { match: "Elephante", label: "Campamento Elephante", kind: "camp", day: 5 },
      { match: "Huayllapa", label: "Huayllapa", kind: "camp", day: 6 },
      { match: "Whatia", label: "Campamento Whatia", kind: "camp", day: 7 },
      { match: "Jahuacocha", label: "Laguna Jahuacocha", kind: "camp", day: 8 },
      { match: "Matachan", label: "Matachan", kind: "camp", day: 9 },
      { match: "Llámac", label: "Llámac", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "ausangate-circuit",
    relationId: null,
    wayMatch: { regex: "Ausangate" },
    bbox: [-13.95, -71.35, -13.6, -71.05],
    waypoints: [
      { match: "Tinki", label: "Tinki", kind: "start", day: null },
      { match: "Upis", label: "Upis", kind: "camp", day: 1 },
      { match: "Pucacocha", label: "Pucacocha", kind: "camp", day: 2 },
      { match: "Phinaya", label: "Phinaya", kind: "camp", day: 3 },
      { match: "Otorongo Cocha", label: "Otorongo Cocha", kind: "camp", day: 4 },
      { match: "Pacchanta", label: "Pacchanta", kind: "camp", day: 5 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "salkantay-trek",
    relationId: null,
    wayMatch: { regex: "Salkantay" },
    bbox: [-13.45, -72.9, -13.1, -72.4],
    waypoints: [
      { match: "Mollepata/ Soraypampa", label: "Mollepata/ Soraypampa", kind: "start", day: null },
      { match: "Soraypampa", label: "Soraypampa", kind: "camp", day: 1 },
      { match: "Challway", label: "Challway", kind: "camp", day: 2 },
      { match: "La Playa", label: "La Playa", kind: "camp", day: 3 },
      { match: "Aguas Calientes", label: "Aguas Calientes", kind: "camp", day: 4 },
      { match: "Machu Picchu", label: "Machu Picchu", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "aconcagua-base-camp",
    relationId: null,
    wayMatch: { regex: "Aconcagua" },
    bbox: [-32.75, -70.2, -32.55, -69.95],
    waypoints: [
      { match: "Horcones", label: "Horcones 入口", kind: "start", day: null },
      { match: "Confluencia", label: "Confluencia", kind: "camp", day: 1 },
      { match: "Plaza de Mulas", label: "Plaza de Mulas", kind: "camp", day: 2 },
      { match: "Confluencia", label: "Confluencia（回程）", kind: "camp", day: 3 },
      { match: "Horcones", label: "Horcones（回程）", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "three-capes-track",
    relationId: null,
    wayMatch: { regex: "Three Capes" },
    /* 原来写成 [-43.65,146.75,-43.45,146.95]，那是塔斯马尼亚西南荒野，
     * 和 Three Capes（-43.15, 147.9）差了半个岛。 */
    bbox: [-43.25, 147.8, -42.95, 148.05],
    waypoints: [
      { match: "Denmans Cove", label: "Denmans Cove", kind: "start", day: null },
      { match: "Surveyors Cove", label: "Surveyors Cove", kind: "camp", day: 1 },
      { match: "Munro", label: "Munro", kind: "camp", day: 2 },
      { match: "Retakunna", label: "Retakunna", kind: "camp", day: 3 },
      { match: "Fortescue Bay", label: "Fortescue Bay", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "abel-tasman-coast-track",
    relationId: null,
    wayMatch: { regex: "Abel Tasman" },
    bbox: [-41.1, 172.95, -40.85, 173.15],
    waypoints: [
      { match: "Marahau", label: "Marahau", kind: "start", day: null },
      { match: "Anchorage ", label: "Anchorage Hut", kind: "camp", day: 1 },
      { match: "Bark Bay ", label: "Bark Bay Hut", kind: "camp", day: 2 },
      { match: "Awaroa ", label: "Awaroa Hut", kind: "camp", day: 3 },
      { match: "Whariwharangi Bay ", label: "Whariwharangi Bay Hut", kind: "camp", day: 4 },
      { match: "Wainui Bay", label: "Wainui Bay", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "simien-mountains",
    relationId: null,
    wayMatch: { regex: "Simien|Semien" },
    bbox: [13.1, 37.95, 13.4, 38.3],
    waypoints: [
      { match: "Sankaber", label: "Sankaber", kind: "start", day: null },
      { match: "Geech", label: "Geech", kind: "camp", day: 2 },
      { match: "Chenek", label: "Chenek", kind: "camp", day: 4 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "lycian-way",
    relationId: null,
    wayMatch: { regex: "Likya|Lycian" },
    bbox: [36.2, 29, 36.8, 30.6],
    waypoints: [
      { match: "Ölüdeniz", label: "Ölüdeniz", kind: "start", day: null },
      { match: "Faralya", label: "Faralya", kind: "camp", day: 1 },
      { match: "Kabak", label: "Kabak", kind: "camp", day: 2 },
      { match: "Alınca", label: "Alınca", kind: "camp", day: 3 },
      { match: "Yediburunlar", label: "Yediburunlar", kind: "camp", day: 4 },
      { match: "Bel", label: "Bel", kind: "camp", day: 5 },
      { match: "Patara", label: "Patara", kind: "camp", day: 6 },
      { match: "Geyikbayırı", label: "Geyikbayırı", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  /*
   * ── 第四批：喜马拉雅/喀喇昆仑/中亚（2026-11-22） ──
   *
   * 这批的 OSM 覆盖极不均匀：尼泊尔（Langtang/Manaslu/Gokyo）路网测得很细，
   * 印度拉达克/锡金与巴基斯坦 Baltoro 几乎只有河谷线；统一两级策略兜底。
   */
  {
    id: "langtang-valley",
    relationId: null,
    wayMatch: { regex: "Langtang" },
    bbox: [28.05, 85.35, 28.3, 85.7],
    waypoints: [
      { match: "Syabrubesi", label: "Syabrubesi", kind: "start", day: null },
      { match: "Lama Hotel", label: "Lama Hotel", kind: "camp", day: 2 },
      { match: "Langtang Village", label: "Langtang Village", kind: "camp", day: 3 },
      { match: "Kyanjin Gompa", label: "Kyanjin Gompa", kind: "camp", day: 4 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "manaslu-circuit",
    relationId: null,
    wayMatch: { regex: "Manaslu" },
    bbox: [28.2, 84.3, 28.65, 84.85],
    waypoints: [
      { match: "Soti Khola", label: "Soti Khola", kind: "start", day: null },
      { match: "Machhakhola", label: "Machhakhola", kind: "camp", day: 3 },
      { match: "Jagat", label: "Jagat", kind: "camp", day: 4 },
      { match: "Deng", label: "Deng", kind: "camp", day: 5 },
      { match: "Namrung", label: "Namrung", kind: "camp", day: 6 },
      { match: "Samagaon", label: "Samagaon", kind: "camp", day: 7 },
      { match: "Samdo", label: "Samdo", kind: "camp", day: 9 },
      { match: "Dharamsala / Larkya BC", label: "Dharamsala / Larkya BC", kind: "camp", day: 10 },
      { match: "Bimthang", label: "Bimthang", kind: "camp", day: 11 },
      { match: "Tilije", label: "Tilije", kind: "end", day: null },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "gokyo-lakes",
    relationId: null,
    wayMatch: { regex: "Gokyo" },
    bbox: [27.85, 86.6, 28.1, 86.85],
    waypoints: [
      { match: "Lukla", label: "Lukla", kind: "start", day: null },
      { match: "Phakding", label: "Phakding", kind: "camp", day: 1 },
      { match: "Namche Bazaar", label: "Namche Bazaar", kind: "camp", day: 2 },
      { match: "Dole", label: "Dole", kind: "camp", day: 4 },
      { match: "Machhermo", label: "Machhermo", kind: "camp", day: 5 },
      { match: "Gokyo", label: "Gokyo", kind: "camp", day: 6 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "markha-valley",
    relationId: null,
    wayMatch: { regex: "Markha" },
    bbox: [33.65, 77.2, 34.2, 77.75],
    waypoints: [
      { match: "Rumbak", label: "Rumbak", kind: "start", day: null },
      { match: "Leh", label: "Leh", kind: "camp", day: 1 },
      { match: "Yurutse", label: "Yurutse", kind: "camp", day: 4 },
      { match: "Skiu", label: "Skiu", kind: "camp", day: 5 },
      { match: "Markha", label: "Markha", kind: "camp", day: 6 },
      { match: "Hangkar", label: "Hangkar", kind: "camp", day: 7 },
      { match: "Thachungtse", label: "Thachungtse", kind: "camp", day: 8 },
      { match: "Nimaling", label: "Nimaling", kind: "camp", day: 9 },
      { match: "Shang Sumdo", label: "Shang Sumdo", kind: "camp", day: 9 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "goechala",
    relationId: null,
    wayMatch: { regex: "Goecha|Goechala" },
    bbox: [27.4, 88.15, 27.75, 88.65],
    waypoints: [
      { match: "Yuksom", label: "Yuksom", kind: "start", day: null },
      { match: "Sachen", label: "Sachen", kind: "camp", day: 2 },
      { match: "Tsoka", label: "Tsoka", kind: "camp", day: 3 },
      { match: "Dzongri", label: "Dzongri", kind: "camp", day: 4 },
      { match: "Thansing", label: "Thansing", kind: "camp", day: 5 },
      { match: "Lamuney", label: "Lamuney", kind: "camp", day: 6 },
      { match: "Kokchurang", label: "Kokchurang", kind: "camp", day: 7 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "hampta-pass",
    relationId: null,
    wayMatch: { regex: "Hampta" },
    bbox: [32.2, 77.1, 32.45, 77.4],
    waypoints: [
      /* 这条路线的营地全是音译，OSM 写法不统一，每个词都给两三种拼法。 */
      { match: "Jobra|Jobri|Jogidugh", label: "Jobra", kind: "start", day: null },
      { match: "Chika|Chikka", label: "Chika", kind: "camp", day: 1 },
      { match: "Balu ?ka ?Ghera|Balu Ka Gera", label: "Balu ka Ghera", kind: "camp", day: 2 },
      { match: "Hampta", label: "Hampta 垭口", kind: "pass", day: 3 },
      { match: "Shea ?Goru|Shia Goru", label: "Shea Goru", kind: "camp", day: 3 },
      { match: "Chatru|Chatru Road", label: "Chatru", kind: "end", day: 4 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "k2-base-camp",
    relationId: null,
    wayMatch: { regex: "K2|Godwin.Austen|Baltoro" },
    bbox: [35.55, 76.05, 35.95, 76.6],
    waypoints: [
      { match: "Askole", label: "Askole", kind: "start", day: null },
      { match: "Skardu", label: "Skardu", kind: "camp", day: 1 },
      { match: "Jhola", label: "Jhola", kind: "camp", day: 3 },
      { match: "Paiyu", label: "Paiyu", kind: "camp", day: 4 },
      { match: "Khoburtse", label: "Khoburtse", kind: "camp", day: 6 },
      { match: "Urdukas", label: "Urdukas", kind: "camp", day: 7 },
      { match: "Goro II", label: "Goro II", kind: "camp", day: 8 },
      { match: "Concordia", label: "Concordia", kind: "camp", day: 9 },
      { match: "K2 Base Camp", label: "K2 Base Camp", kind: "camp", day: 10 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
  },
  {
    id: "ala-kul",
    relationId: null,
    wayMatch: { regex: "Ala.?Kul|Alakol" },
    bbox: [42.3, 78.3, 42.65, 78.7],
    waypoints: [
      { match: "Karakol", label: "Karakol", kind: "start", day: null },
      { match: "Sirota", label: "Sirota", kind: "camp", day: 1 },
      { match: "Ala-Kul 湖畔", label: "Ala-Kul 湖畔", kind: "camp", day: 1 },
      { match: "Altyn-Arashan", label: "Altyn-Arashan", kind: "camp", day: 2 },
      { match: "Ak-Suu", label: "Ak-Suu", kind: "camp", day: 3 },
    ],
    note: "批量调研收编；关系多为分段或缺名，先按 way 名拼接，再退回点位示意",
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

/**
 * 本机代理探测（Nominatim 直连不通，必须走代理）。
 *
 * 返回 null 表示没有可用代理 —— 这时整个 Nominatim 兜底都会被跳过，
 * 不能因为「地理编码不可用」就让采集脚本崩掉。
 */
let GEO_PROXY: string | null | undefined;
function detectGeoProxy(): string | null {
  if (GEO_PROXY !== undefined) return GEO_PROXY;
  /*
   * 先试直连，再试代理。
   *
   * 早先的版本只试代理，于是「直连通了、代理没开」的时候整个地理编码兜底被跳过，
   * 点位一个都解析不出来，日志还只有一行「Overpass 没找到」——
   * 看起来像 OSM 里没有这个地名，实际是我们自己没去查。
   * 返回 "" 表示直连可用（走不到代理分支）。
   */
  for (const cand of ["", "http://127.0.0.1:1097", "http://127.0.0.1:7890", "http://127.0.0.1:1080"]) {
    try {
      const args = ["-sS", "--max-time", "5"];
      if (cand) args.push("-x", cand);
      args.push("-o", "/dev/null", "-w", "%{http_code}", "https://nominatim.openstreetmap.org/status");
      const out = execFileSync(
        "curl",
        args,
        {
          encoding: "utf8",
          env: { ...process.env, http_proxy: "", https_proxy: "", all_proxy: "", NODE_USE_ENV_PROXY: "" },
        },
      );
      if (out.trim() === "200") {
        GEO_PROXY = cand;
        console.log(`     · 地理编码${cand ? `走代理 ${cand}` : "直连可用"}`);
        return GEO_PROXY;
      }
    } catch {
      /* 试下一个 */
    }
  }
  GEO_PROXY = null;
  return null;
}

/**
 * 用 Nominatim 按地名反查坐标（Overpass 名称匹配失败时的兜底）。
 *
 * `bounded=1` + `viewbox` 把结果限制在这条路线的 bbox 内 —— 否则
 * 「Oasis」「Summit」这种常见词会返回地球另一端的同名地点。
 * 公共实例限 1 请求/秒，调用方负责 sleep。
 */
function geocodeName(
  name: string,
  bbox: [number, number, number, number],
): { lat: number; lon: number } | null {
  const proxy = detectGeoProxy();
  if (proxy === null) return null;
  const proxyArgs = proxy ? ["-x", proxy] : [];
  const [s, w, n, e] = bbox;

  /*
   * 两段式查询。
   *
   * 第一段 `bounded=1` + `viewbox`：严格限制在这条路线的 bbox 内，
   * 用来挡掉「Oasis」「Summit」这种全世界都有的名字。
   *
   * 但 bbox 是我们自己写的、经常写小了 —— 实测 Gjendesheim 在 8.81E，
   * 而 jotunheimen 的 bbox 东界只到 8.75，`bounded=1` 于是返回空数组，
   * 日志却只写「Nominatim 也没找到」，看起来像 OSM 里没这个地方。
   * 所以第二段去掉 bounded 再查一次，然后**自己校验坐标**：
   * 结果必须落在 bbox 向外扩 150 km 的范围内，否则宁可不要。
   * 150 km 足够容下一个写小的 bbox，又不足以跨国家撞到同名地。
   */
  const cLat = (s + n) / 2;
  const cLon = (w + e) / 2;
  const nearEnough = (lat: number, lon: number) => {
    const dLat = Math.abs(lat - cLat) * 111;
    const dLon = Math.abs(lon - cLon) * 111 * Math.cos((cLat * Math.PI) / 180);
    return Math.hypot(dLat, dLon) <= 150;
  };

  const buildUrl = (bounded: boolean) =>
    "https://nominatim.openstreetmap.org/search?format=json&limit=1" +
    (bounded ? "&bounded=1" : "") +
    `&viewbox=${w},${n},${e},${s}&q=${encodeURIComponent(name)}`;

  const query = (url: string): { lat: number; lon: number } | null => {
    try {
      const out = execFileSync(
        "curl",
        ["-sS", "--max-time", "20", ...proxyArgs, "-H", `User-Agent: ${UA}`, url],
        {
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, http_proxy: "", https_proxy: "", all_proxy: "", NODE_USE_ENV_PROXY: "" },
        },
      );
      const arr = JSON.parse(out) as { lat: string; lon: string }[];
      if (!Array.isArray(arr) || arr.length === 0) return null;
      const lat = Number(arr[0].lat);
      const lon = Number(arr[0].lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      return { lat, lon };
    } catch {
      return null;
    }
  };

  const hit = query(buildUrl(true));
  if (hit) return hit;

  // bbox 内没有 → 去掉 bounded 再查，但坐标必须离 bbox 中心 150 km 以内
  const loose = query(buildUrl(false));
  if (loose && nearEnough(loose.lat, loose.lon)) {
    console.log(`     · 「${name}」不在 bbox 内，按 150 km 容差采用 ${loose.lat.toFixed(4)},${loose.lon.toFixed(4)}（bbox 可能写小了）`);
    return loose;
  }
  return null;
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
 * 一次查询取多个关系，返回**每条关系的 way 几何**（v1.7）。
 *
 * 为什么返回 way 而不是拼好的点串：OSM 关系里 way 的**成员顺序不保证是地理顺序**
 * （麦理浩径第 4 段 10/23 处接不上、第 6 段 7/24 处接不上），
 * 直接按成员顺序拼会来回折返、长度翻倍。所以交给上层做连续性重排。
 */
async function fetchRelationsWays(
  ids: number[],
): Promise<Map<number, { name: string; ways: [number, number][][] }>> {
  const q = `[out:json][timeout:300];relation(id:${ids.join(",")});out geom;`;
  const d = await overpass(q);
  const out = new Map<number, { name: string; ways: [number, number][][] }>();
  for (const el of d.elements as Record<string, unknown>[]) {
    if (el.type !== "relation") continue;
    const id = Number(el.id);
    const tags = (el.tags ?? {}) as Record<string, string>;
    const ways: [number, number][][] = [];
    for (const m of (el.members ?? []) as Record<string, unknown>[]) {
      if (m.type !== "way" || !m.geometry) continue;
      const pts = (m.geometry as { lat: number; lon: number }[]).map(
        (g) => [g.lat, g.lon] as [number, number],
      );
      if (pts.length >= 2) ways.push(pts);
    }
    out.set(id, { name: tags.name ?? `relation/${id}`, ways });
  }
  return out;
}

/**
 * 把一堆 way 拼成一条按地理顺序的连续折线 —— 用**欧拉路径**，不是贪心。
 *
 * 把每条 way 看成一条边、端点看成结点：连续步道在图上就是一条
 * **每条边恰好走一次的路径**。只要图连通、奇数度结点 ≤ 2，Hierholzer 必定一遍走完。
 * 贪心（"接上最近的未用 way"）在密集路网里会走进死胡同：实测麦理浩径第 10 段
 * 38 条 way 只用上 23 条，整条算出 84km（实际 100km）。
 *
 * 图有分叉时欧拉路径不适用，Hierholzer 会拼出不相邻的边序列 ——
 * 所以加一道自检：**拼接长度不得超过"用到的 way 长度之和"**（连续折线不可能更长），
 * 超了就退回最长连通链。偏短好过跳变：跳变会在地图上画出不存在的直线段。
 */
export function chainWays(ways: [number, number][][]): { points: [number, number][]; used: number } {
  const KEY = (pt: [number, number]) => `${pt[0].toFixed(5)},${pt[1].toFixed(5)}`; // ≈1m 合并共享端点
  const edges = ways.map((w) => ({ a: KEY(w[0]), b: KEY(w[w.length - 1]), w }));
  const adj = new Map<string, number[]>();
  for (let i = 0; i < edges.length; i++) {
    for (const k of [edges[i].a, edges[i].b]) {
      if (!adj.has(k)) adj.set(k, []);
      adj.get(k)!.push(i);
    }
  }
  if (adj.size === 0) return { points: [], used: 0 };

  // 并查集：只在最大连通分量里走
  const parent = new Map<string, string>();
  for (const k of adj.keys()) parent.set(k, k);
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r && parent.get(r) !== undefined) r = parent.get(r)!;
    return r;
  };
  for (const e of edges) {
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const compSize = new Map<string, number>();
  for (const k of adj.keys()) {
    const r = find(k);
    compSize.set(r, (compSize.get(r) ?? 0) + 1);
  }
  const mainRoot = [...compSize.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  if (mainRoot === undefined) return { points: [], used: 0 };
  const inMain = (i: number) => find(edges[i].a) === mainRoot;

  const localAdj = new Map<string, number[]>();
  const deg = new Map<string, number>();
  for (let i = 0; i < edges.length; i++) {
    if (!inMain(i)) continue;
    for (const k of [edges[i].a, edges[i].b]) {
      if (!localAdj.has(k)) localAdj.set(k, []);
      localAdj.get(k)!.push(i);
      deg.set(k, (deg.get(k) ?? 0) + 1);
    }
  }
  const odd = [...deg.entries()].filter(([, d]) => d % 2 === 1).map(([k]) => k);
  const startNode = odd[0] ?? [...deg.keys()][0]!;

  const usedEdge = new Array<boolean>(edges.length).fill(false);
  const stack: { node: string; via: number | null }[] = [{ node: startNode, via: null }];
  const reversedPath: number[] = [];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const next = (localAdj.get(top.node) ?? []).find((i) => !usedEdge[i]);
    if (next === undefined) {
      stack.pop();
      if (top.via !== null) reversedPath.push(top.via);
      continue;
    }
    usedEdge[next] = true;
    const e = edges[next];
    stack.push({ node: e.a === top.node ? e.b : e.a, via: next });
  }
  const edgeOrder = reversedPath.reverse();

  const points: [number, number][] = [];
  for (const ei of edgeOrder) {
    const w = edges[ei].w;
    let seq = w;
    if (points.length > 0) {
      const last = points[points.length - 1];
      const dStart = Math.hypot(last[0] - w[0][0], last[1] - w[0][1]);
      const dEnd = Math.hypot(last[0] - w[w.length - 1][0], last[1] - w[w.length - 1][1]);
      if (dEnd < dStart) seq = [...w].reverse();
    }
    for (const pt of seq) {
      const last = points[points.length - 1];
      if (last && last[0] === pt[0] && last[1] === pt[1]) continue;
      points.push(pt);
    }
  }

  // 自检：连续折线不可能长于各段之和；超了就是有跳变
  let waySumKm = 0;
  for (const ei of edgeOrder) {
    const w = edges[ei].w;
    for (let i = 1; i < w.length; i++) waySumKm += haversine(w[i - 1], w[i]);
  }
  let chainKm = 0;
  for (let i = 1; i < points.length; i++) chainKm += haversine(points[i - 1], points[i]);
  if (waySumKm > 0 && chainKm > waySumKm * 1.05) {
    console.log(
      `     · 欧拉拼接出现跳变（${chainKm.toFixed(1)}km > way 之和 ${waySumKm.toFixed(1)}km），退回最长连通链`,
    );
    return greedyChain(ways);
  }
  return { points, used: usedEdge.filter(Boolean).length };
}

/**
 * 有界桥接：按连通分量分组 → 每个分量内部用 chainWays 拼 → 分量之间按最近端点接龙。
 *
 * 为什么需要：OSM 关系里相邻 way 偶尔没共享节点（编辑遗留），于是被切成十几个分量。
 * 这时"只取最大分量"会丢掉大半条线（梅里外转 65 条 way 只接上 10 条、49km / 实际 152km）；
 * 而无脑桥接又会把**真的缺失数据**（格聂C 有 10km 空洞）连成一条假轨迹。
 *
 * 所以阈值是关键：`maxBridgeKm` 以内认为是缺节点，桥接；超过就停，并把剩余分量数报出来，
 * 由上层决定不采用。桥接处会记录缺口距离，写进 note 供复查。
 */
export function chainWithBridges(
  ways: [number, number][][],
  maxBridgeKm: number,
): { points: [number, number][]; used: number; bridges: number[]; leftover: number } {
  const key = (p: [number, number]) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

  // 分组：端点共享即为同一分量
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r && parent.get(r) !== undefined) r = parent.get(r)!;
    return r;
  };
  for (const w of ways) {
    for (const k of [key(w[0]), key(w[w.length - 1])]) if (!parent.has(k)) parent.set(k, k);
  }
  for (const w of ways) {
    const a = find(key(w[0]));
    const b = find(key(w[w.length - 1]));
    if (a !== b) parent.set(a, b);
  }
  const groups = new Map<string, number[]>();
  ways.forEach((w, i) => {
    const r = find(key(w[0]));
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });

  const comps = [...groups.values()].map((idxs) => {
    const chained = chainWays(idxs.map((i) => ways[i]));
    return { pts: chained.points, used: idxs.length, len: lineKm(chained.points) };
  });
  comps.sort((a, b) => b.len - a.len);
  if (comps.length === 0) return { points: [], used: 0, bridges: [], leftover: 0 };

  const pts: [number, number][] = [...comps[0].pts];
  const done = new Set<number>([0]);
  const bridges: number[] = [];

  for (;;) {
    const tail = pts[pts.length - 1];
    let best: { i: number; d: number; flip: boolean } | null = null;
    for (let i = 0; i < comps.length; i++) {
      if (done.has(i)) continue;
      const c = comps[i];
      /*
        方向约定（这里错过一次，值得写清楚）：
        flip=false → 接 c.pts[0]，顺序追加（c.pts 本身从首点开始）
        flip=true  → 接 c.pts[最后一点]，追加**反转后**的数组
        之前把 end 取成 `flip ? pts[0] : pts[last]`，和在用的 seq 方向相反，
        结果桥一次之后所有分量都"超出阈值"，误判成数据缺失。
      */
      for (const flip of [false, true]) {
        const end = flip ? c.pts[c.pts.length - 1] : c.pts[0];
        const d = haversine(tail, end);
        if (!best || d < best.d) best = { i, d, flip };
      }
    }
    if (!best || best.d > maxBridgeKm) break;
    const c = comps[best.i];
    const seq = best.flip ? [...c.pts].reverse() : c.pts;
    for (let k = 0; k < seq.length; k++) pts.push(seq[k]);
    bridges.push(best.d);
    done.add(best.i);
  }

  return {
    points: pts,
    used: comps.filter((_, i) => done.has(i)).reduce((a, c) => a + c.used, 0),
    bridges,
    leftover: comps.length - done.size,
  };
}

function lineKm(pts: [number, number][]): number {
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += haversine(pts[i - 1], pts[i]);
  return km;
}

/** 贪心建最长连通链：保证连续、可能少走分叉。仅作为欧拉失败时的兜底。 */
function greedyChain(ways: [number, number][][]): { points: [number, number][]; used: number } {
  const distM = (a: [number, number], b: [number, number]) => {
    const dLat = (a[0] - b[0]) * 111_000;
    const dLon = (a[1] - b[1]) * 111_000 * Math.cos((a[0] * Math.PI) / 180);
    return Math.hypot(dLat, dLon);
  };
  // 200m 而不是 60m：真实数据偶有几十米级的接点缺失，放宽能把小缺口接上
  const TOL = 200;
  let best: { points: [number, number][]; used: number } = { points: [], used: 0 };
  for (let si = 0; si < ways.length; si++) {
    for (const rev of [false, true]) {
      const used = new Set<number>([si]);
      let chain: [number, number][] = rev ? [...ways[si]].reverse() : [...ways[si]];
      for (;;) {
        const tail = chain[chain.length - 1];
        let picked = -1;
        let flip = false;
        let bestD = Infinity;
        for (let i = 0; i < ways.length; i++) {
          if (used.has(i)) continue;
          const w = ways[i];
          const cands: [[number, number], boolean][] = [
            [w[0], false],
            [w[w.length - 1], true],
          ];
          for (const [cand, isFlip] of cands) {
            const d = distM(tail, cand);
            if (d <= TOL && d < bestD) {
              bestD = d;
              picked = i;
              flip = isFlip;
            }
          }
        }
        if (picked < 0) break;
        used.add(picked);
        const next = flip ? [...ways[picked]].reverse() : ways[picked];
        for (let i = 1; i < next.length; i++) chain.push(next[i]);
      }
      if (chain.length > best.points.length) best = { points: chain, used: used.size };
    }
  }
  return best;
}

/**
 * 用 Node 内置 fetch 取文本（v1.7）。
 *
 * 为什么不用脚本原有的 curlGet：实测本机的 **curl（LibreSSL）连 portal.csdi.gov.hk
 * 一律 SSL_ERROR_SYSCALL / HTTP 000，而同一台机器上 Node 的 fetch 正常返回**。
 * 换客户端比换镜像靠谱 —— 这不是对方服务器的问题。
 */
async function httpGetText(url: string, attempts = 4): Promise<string> {
  let lastErr: unknown = new Error("未尝试");
  for (let i = 0; i < attempts; i++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 90_000);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { "User-Agent": UA, Accept: "application/json,text/plain,*/*" },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await sleep(2_000 * (i + 1));
    }
  }
  throw lastErr;
}

/**
 * 从官方开放数据（ArcGIS FeatureServer）抓一条步道的几何（v1.7）。
 *
 * 香港渔护署的远足径数据返回 GeoJSON，字段里有**官方逐段里程 MEASURE_LEN** ——
 * 这是校验拼接正确性的硬标准：OSM 只能跟"官方标称总里程"比，这里能逐段比。
 */
async function fetchOfficialGis(gis: NonNullable<RouteConfig["officialGis"]>): Promise<{
  track: [number, number][];
  officialKm: number;
  sectionCount: number;
  sources: { title: string; url: string; license: string | null; fetchedAt: string }[];
}> {
  const params = [
    `where=${encodeURIComponent(`TRAIL_NAME_TC LIKE '${gis.trailPattern}'`)}`,
    "outFields=TRAIL_ID,TRAIL_NAME_TC,SECTION_NO,MEASURE_LEN",
    "outSR=4326",
    "returnGeometry=true",
    "f=geojson",
  ].join("&");
  const url = `${gis.queryUrl}?${params}`;

  const cache = cachePath(`gis:${url}`);
  let raw: string;
  if (fs.existsSync(cache)) {
    raw = fs.readFileSync(cache, "utf8");
  } else {
    raw = await httpGetText(url);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cache, raw);
  }

  const parsed = JSON.parse(raw) as {
    features?: {
      /** f=json 时属性在 attributes；f=geojson 时在 properties —— 两种都兜住 */
      attributes?: Record<string, unknown>;
      properties?: Record<string, unknown>;
      geometry: { type: string; coordinates: unknown };
    }[];
  };
  const feats = parsed.features ?? [];
  if (feats.length === 0) throw new Error("官方查询返回 0 个要素");

  const toLatLon = (c: unknown): [number, number] | null => {
    if (!Array.isArray(c) || c.length < 2) return null;
    const [lon, lat] = c as number[];
    if (typeof lat !== "number" || typeof lon !== "number") return null;
    return [lat, lon];
  };

  const sections = feats
    .map((f) => {
      const a = f.properties ?? f.attributes ?? {};
      const ways: [number, number][][] = [];
      const g = f.geometry;
      if (g?.type === "LineString") {
        const pts = (g.coordinates as unknown[])
          .map(toLatLon)
          .filter((x): x is [number, number] => !!x);
        if (pts.length >= 2) ways.push(pts);
      } else if (g?.type === "MultiLineString") {
        for (const line of g.coordinates as unknown[][]) {
          const pts = line.map(toLatLon).filter((x): x is [number, number] => !!x);
          if (pts.length >= 2) ways.push(pts);
        }
      }
      return {
        section: Number(a.SECTION_NO ?? 0),
        officialM: Number(a.MEASURE_LEN ?? 0),
        ways,
      };
    })
    .filter((x) => x.ways.length > 0)
    .sort((a, b) => a.section - b.section);

  if (sections.length === 0) throw new Error("官方要素里没有可用几何");

  // 先把每段各自拼成连续折线（段内用欧拉路径）
  const sectionParts = sections.map((sec) => chainWays(sec.ways).points);
  const officialKm = sections.reduce((a, s) => a + s.officialM / 1000, 0);

  /*
    段序拼装：**首段有两种朝向，都要试**。

    官方数据里几何的点序不一定与属性里的「起点→终点」一致 ——
    实测凤凰径第 1 段属性写「梅窩→南山」，但几何是从南山画到梅窩的。
    如果只按"接上上一段"贪心，首段朝向一错，整条链就歪了（原来是 1.7km 的接缝）。

    做法：分别以首段正向 / 反向为起点，逐段按最近端点接龙，统计**接缝总长**，
    取更小的那个。接缝总长是可量化的错误指标，不需要人工判断哪一头是起点。
  */
  const assemble = (reverseFirst: boolean) => {
    const parts: [number, number][][] = [];
    let prevTail: [number, number] | null = null;
    let gapSum = 0;
    sectionParts.forEach((raw, i) => {
      let pts = raw;
      if (i === 0 && reverseFirst) pts = [...pts].reverse();
      if (prevTail && pts.length >= 2) {
        const dHead = haversine(prevTail, pts[0]);
        const dTail = haversine(prevTail, pts[pts.length - 1]);
        if (dTail < dHead) pts = [...pts].reverse();
        gapSum += Math.min(dHead, dTail);
      }
      parts.push(pts);
      prevTail = pts[pts.length - 1];
    });

    const track: [number, number][] = [];
    for (const part of parts) {
      for (const pt of part) {
        const last = track[track.length - 1];
        if (last && last[0] === pt[0] && last[1] === pt[1]) continue;
        track.push(pt);
      }
    }
    return { track, gapSum };
  };

  const forward = assemble(false);
  const backward = assemble(true);
  const best = forward.gapSum <= backward.gapSum ? forward : backward;
  const track = best.track;
  if (best.gapSum > 0.5) {
    console.log(`       · 段间接缝合计 ${best.gapSum.toFixed(2)} km（官方数据分段处的小缺口）`);
  }

  return {
    track,
    officialKm: Math.round(officialKm * 10) / 10,
    sectionCount: sections.length,
    sources: [
      { title: gis.title, url: gis.datasetUrl, license: gis.license, fetchedAt: TODAY },
    ],
  };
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

  /*
   * **分批查，别把全部点位塞进一次 Overpass。**
   *
   * Overpass 的代价大致随「bbox 内节点数 × 正则复杂度」增长。中国的路线
   * bbox 小、点位少，一次查完没问题；但里斯本→圣地亚哥这种 400 公里、
   * bbox 跨 4 个纬度、13 个点位的查询会直接跑到 60 秒超时 ——
   * 服务端已经返回了 900KB 数据还没收尾。整条线因此一个点都拿不到。
   *
   * 每批 4 个名字，既能压住单次响应大小，也不会把请求数涨太多
   * （13 个点位 = 4 次请求）。批与批之间串行，避免自己挤爆服务器。
   */
  const CHUNK = 4;

  // Overpass 用 POSIX ERE：不支持 (?:...) 非捕获组，普通括号可以
  const regex = specs.map((sp) => `(${sp.match})`).join("|");
  /*
   * **同时查 `name` 与 `name:en`。**
   *
   * 中国境内的点位 `name` 就是中文，只查 name 够用；到尼泊尔立刻失效 ——
   * 南池市场的节点名是「नाम्चे बजार」，英文名只存在 `name:en` 里，
   * 只按 name 匹配的话整条点位链一个点都找不到。
   * 两个标签各查一次再合并，对已有路线无影响（它们 name 本来就命中）。
   */
  const nodes: {
    name: string;
    nameRaw: string;
    nameEn: string;
    lat: number;
    lon: number;
    osmId: string;
  }[] = [];

  /**
   * 在一个 bbox 里查一批名字；超时就把 bbox 四等分再试。
   *
   * 为什么需要它：分批只能压住「名字数量」，压不住「bbox 里有多少节点」。
   * 里斯本→圣地亚哥跨 4 个纬度、济州整岛跨半个经度，即使一次只查 4 个名字，
   * 服务端仍要在几十万个节点上跑正则，直接撞 60 秒超时。四等分之后每个子区域的
   * 节点数降到 1/4，通常就能在时限内返回。最多拆两层（16 块）——
   * 再拆下去请求数就得不偿失了，真到那一步说明这个 bbox 根本不该用。
   */
  async function queryPart(
    part: string,
    box: [number, number, number, number],
    depth: number,
  ): Promise<void> {
    const [bs, bw, bn, be] = box;
    const q =
      `[out:json][timeout:60];(` +
      `node["name"~"${part}"](${bs},${bw},${bn},${be});` +
      `node["name:en"~"${part}"](${bs},${bw},${bn},${be});` +
      `);out tags center;`;
    try {
      const d = await overpass(q);
      nodes.push(...collectNodes(d.elements as Record<string, unknown>[]));
    } catch (e) {
      if (depth <= 0) throw e;
      const mlat = (bs + bn) / 2;
      const mlon = (bw + be) / 2;
      console.log(
        `     · 点位查询超时，把 bbox 拆成 4 块重试（剩 ${depth - 1} 层）`,
      );
      const cells: [number, number, number, number][] = [
        [bs, bw, mlat, mlon],
        [bs, mlon, mlat, be],
        [mlat, bw, bn, mlon],
        [mlat, mlon, bn, be],
      ];
      for (const c of cells) await queryPart(part, c, depth - 1);
    }
  }

  for (let i = 0; i < specs.length; i += CHUNK) {
    const part = specs.slice(i, i + CHUNK).map((sp) => `(${sp.match})`).join("|");
    await queryPart(part, [s, w, n, e], 2);
  }

  function collectNodes(elements: Record<string, unknown>[]) {
    return elements.map((el) => {
    const t = (el.tags ?? {}) as Record<string, string>;
    const name = t.name ?? "";
    const nameEn = t["name:en"] ?? "";
    /*
     * 展示用的名字：本地文字里没有拉丁字母时（尼泊尔/日本等），
     * 优先用 name:en，否则 note 里会出现一串看不懂的字。
     */
    const display = /[A-Za-z]/.test(name) ? name : nameEn || name;
    return {
      name: display,
      nameRaw: name,
      nameEn,
      lat: el.lat as number,
      lon: el.lon as number,
      osmId: `node/${el.id}`,
    };
    });
  }

  const out = new Map<WaypointSpec, { name: string; lat: number; lon: number; osmId: string }>();
  for (const spec of specs) {
    const re = new RegExp(spec.match);
    const cands = nodes.filter((nd) => re.test(nd.name) || re.test(nd.nameRaw) || re.test(nd.nameEn));
    if (cands.length === 0) continue;

    /*
     * 优先取**精确同名**的点。
     *
     * 这条规则是被真实错误逼出来的：搜「哈巴雪山」会同时命中
     * 「哈巴雪山」（山峰）、「哈巴雪山大本营」「哈巴雪山新大本营」（营地）。
     * 只按 OSM id 排序的话，可能把营地当成了山峰 —— 轨迹就画错了。
     * 精确同名几乎没有歧义，先用它，剩下的才退到"取最早录入的"。
     *
     * 跨国之后同名歧义变多：尼泊尔有 5 个地方叫 Deurali。所以调用方
     * 应尽量挑唯一的名字（如南池市场、Thorong Phedi），不要用 Deurali 这种。
     */
    const exact = cands.find(
      (nd) => nd.name === spec.exact || nd.nameRaw === spec.exact || nd.nameEn === spec.exact,
    );
    const hit =
      exact ??
      cands.sort((a, b) => Number(a.osmId.split("/")[1]) - Number(b.osmId.split("/")[1]))[0];
    out.set(spec, { name: hit.name, lat: hit.lat, lon: hit.lon, osmId: hit.osmId });
  }

  /*
   * 兜底：Overpass 一个都没对上的点位，改用 Nominatim 按名字反查。
   *
   * 为什么需要它：OSM 节点名常和研究给的官方名不一样 ——
   *「성판악탐방지원센터」在 OSM 里叫「성판악」，尼泊尔同一个村子有好几种拼法。
   * name 正则全落空时整条线就「无几何数据」，但那不代表地名不存在，
   * 只代表写法不同。Nominatim 自带拼写容错，把这些点找回来。
   */
  const missing = specs.filter((sp) => !out.has(sp));
  if (missing.length > 0 && detectGeoProxy()) {
    console.log(`     · ${missing.length} 个点位 Overpass 没找到，改用 Nominatim 反查`);
    for (const sp of missing) {
      const label = sp.label || sp.match;
      /*
       * 送进 Nominatim 的必须是干净地名。
       *
       * sp.label 是给人看的，常带中文注释或括号，比如「백록담（火口湖）」
       * 「Horcones 入口」 —— 整串丢给地理编码器一条都匹配不上，
       * 日志里就会看到「Nominatim 也没找到」，看着像 OSM 没这个地名，
       * 其实是查询串里混进了中文。取 match 的第一个备选即可。
       */
      const geoName = (sp.exact ?? sp.match).split("|")[0].trim();
      const hit = geocodeName(geoName, [s, w, n, e]);
      if (hit) {
        out.set(sp, { name: label, lat: hit.lat, lon: hit.lon, osmId: "nominatim" });
        console.log(`     ✓ ${label} → ${hit.lat.toFixed(4)},${hit.lon.toFixed(4)}  (nominatim)`);
      } else {
        console.log(`     · 点位「${label}」Nominatim 也没找到`);
      }
      await sleep(1_200);
    }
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
        if (ratio <= 2.2 && ratio >= 0.95) {
          seg = d.routes[0].geometry.coordinates.map(
            ([lon, lat]) => [lat, lon] as [number, number],
          );
          totalKm += km;
        } else if (ratio < 0.95) {
          /*
           * **下界守卫**（2026-11-21 补）。任何真实路径都不可能短于两点之间的
           * 直线距离（三角不等式），所以 ratio < 1 只可能是一个原因：
           * 引擎把两个端点都吸附到了同一个最近的可路由节点上 —— 也就是说
           * 这段路在它的步行图里**根本没有连通**。
           *
           * 这条是被 EBC 逼出来的：Lobuche→Gorak Shep 直线 3.9 km，
           * OSRM 返回 77 m；Gorak Shep→EBC 直线 2.7 km，返回 0 m。
           * 旧代码只守上界（防绕远），于是这两段被当成「完美连通」，
           * 日志打印「全部路段均沿已测绘山径连通」，而轨迹实际在半路就断了 ——
           * 一条看起来完整、实则少了最后 7 公里的线。这种错误不会报错，
           * 只会在用户照着它走的时候暴露。
           */
          badSegments += 1;
          console.log(
            `     ⚠ 第 ${i + 1} 段路由只有 ${km.toFixed(2)}km，短于直线 ${straight.toFixed(1)}km —— 端点未被真正连通（吸附到了同一节点），该段退回直线`,
          );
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
      /*
       * 求解段的起点是 OSRM 把 a **吸附**到最近可路由节点后的位置，可能离 a 很远。
       * 如果直接 `seg.slice(1)`，a 本身就从轨迹里消失了：实测安纳普尔纳环线
       * 第 9 段（High Camp→Thorong La）兜底成直线、第 10 段（Thorong La→Muktinath）
       * 求解成功，于是 Thorong La 这个点位被整段跳过 —— 翻垭口的路在轨迹里不存在，
       * 剖面最高只到 4,880m（High Camp），而垭口是 5,416m。
       * 修法：求解段之前若上一点离 a 太远，先把 a 补进去。
       */
      const last = track[track.length - 1];
      if (last && haversine(last, a) > 0.05) track.push(a);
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
  // 按里程取点，不按索引 —— 理由见 indicesByDistance 的注释（EBC / 安纳普尔纳环线的坑）
  const idx = indicesByDistance(points, n);
  const picked = idx.map((i) => points[i]);

  /*
    里程必须按**完整轨迹**累计，再取采样点对应的里程。

    以前是"先抽稀、再在抽稀后的点之间量距离"，等于用 140 条（或 400 个点）弦线
    去近似一条满是回头弯的山径 —— 弦线切掉拐弯，长度系统性偏短。
    实测凤凰径：完整折线 66.4km，抽稀后只量出 53.4km（−20%）。
    高程剖面横轴标的就是里程，偏 20% 等于把"第 40 公里"标成"第 32 公里"。
  */
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + haversine(points[i - 1], points[i]));
  }
  const sampledKm = idx.map((i) => cum[i] ?? 0);

  const out: { km: number; altM: number }[] = [];
  const CHUNK = 90;
  for (let start = 0; start < picked.length; start += CHUNK) {
    const chunk = picked.slice(start, start + CHUNK);
    const lats = chunk.map((p) => p[0].toFixed(5)).join(",");
    const lons = chunk.map((p) => p[1].toFixed(5)).join(",");
    const j = { elevation: await fetchElevations(lats.split(",").map(Number), lons.split(",").map(Number)) };
    j.elevation.forEach((altM, k) => {
      out.push({ km: Math.round((sampledKm[start + k] ?? 0) * 10) / 10, altM });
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
/*
 * DEM 源降级链
 * ============
 *
 * Open-Meteo 的 Copernicus DEM 免费档有**日请求上限**。一条 300km 的线要 400+ 个
 * 高程点、再加一块三维地形网格，几条线连着采就把日限打爆了 —— 实测撞过两次
 * `Daily API request limit exceeded. Please try again tomorrow.`，而且这个
 * 「明天再来」是字面意思：离重置还有 18 小时。
 *
 * 打爆之后旧的实现会把 elevation 写成空数组、照样 `--write` 落盘 ——
 * 结果是一条地图上看得到轨迹、剖面上却没有山的路线。数据看着"有"，其实是残的。
 *
 * 所以加一条备选源：opentopodata.org 的 SRTM 30m（免费、无需 key、100 点/请求、
 * 1 请求/秒）。两者在喜马拉雅实测差 5~20m（Thorong High Camp：
 * Copernicus 4874m / SRTM 4879m；Thorong La：5416 官方 / 5396 SRTM），剖面够用。
 *
 * **同一条线内不允许混用两个源**：混用会让"这个数字哪来的"说不清。
 * 所以每条线开始前把 demUsed 清空，取高程时先试 Copernicus、到日限就整条切 SRTM，
 * 并把实际用过的源写进 attribution。
 */
type DemProvider = "copernicus" | "srtm30m";
let demUsed = new Set<DemProvider>();
const DEM_LABEL: Record<DemProvider, string> = {
  copernicus: "Open-Meteo / Copernicus DEM",
  srtm30m: "SRTM 30m（opentopodata.org）",
};
function demCredit(): string {
  if (demUsed.size === 0) return DEM_LABEL.copernicus;
  return [...demUsed].map((p) => DEM_LABEL[p]).join(" + ");
}

/**
 * 本轮进程内 Copernicus 是否已经确定额度用尽。
 *
 * 和 `demUsed` 不同：`demUsed` 每条路线会重置（署名要按线记），
 * 这个标志**全程有效**。原因是 Copernicus 的额度是账号级的，
 * 一条线撞满之后后面每条线必然也满；如果每条都先老老实实重试 4 次
 * 20 秒退避才发现，采 5 条线光等待就要二十分钟，纯浪费。
 */
let copernicusExhausted = false;

/** 取高程的统一入口：Copernicus 优先，额度满了之后整轮改用 SRTM。 */
async function fetchElevations(lats: number[], lons: number[]): Promise<number[]> {
  if (demUsed.has("srtm30m") || copernicusExhausted) {
    demUsed.add("srtm30m");
    return fetchElevationsSrtm(lats, lons);
  }
  try {
    const alts = await fetchElevationsCopernicus(lats, lons);
    demUsed.add("copernicus");
    return alts;
  } catch (e) {
    /*
     * Open-Meteo 会返回两种额度错误：Daily API request limit exceeded
     * 和 Hourly API request limit exceeded。原来只匹配 daily，
     * 于是撞到 hourly 上限时不会切备选源，整条线的高程直接采空
     * （14 条路线因此没有剖面，但文件照样写了）。
     * 两种都要落到 SRTM 兜底。
     */
    if (/daily|hourly|limit/i.test(String(e))) {
      copernicusExhausted = true;
      console.log(`     · Open-Meteo DEM 额度已满 → 本轮改用 ${DEM_LABEL.srtm30m}`);
      const alts = await fetchElevationsSrtm(lats, lons);
      demUsed.add("srtm30m");
      return alts;
    }
    throw e;
  }
}

/**
 * 备选源：opentopodata 公共 API。限 1 请求/秒、100 点/请求。
 *
 * **SRTM 30m 只覆盖 56°S–60°N**，冰岛（63.9N）这种高纬度路线会整段返回 null。
 * 那正是 `laugavegur` 一直没有海拔剖面的原因 ——
 * 报错信息是「有 4 个点没有高程数据」，看着像偶发，其实是数据集覆盖不到。
 * 所以按 `srtm30m → aster30m` 依次试（ASTER 覆盖 83°S–83°N）。
 * 空值绝不当 0 米用：宁可报错，也不能把整条线画成海平面。
 */
const DATASETS = ["srtm30m", "aster30m"] as const;

async function fetchElevationsSrtm(lats: number[], lons: number[]): Promise<number[]> {
  const CHUNK = 100;
  const out: number[] = [];
  out: for (let start = 0; start < lats.length; start += CHUNK) {
    const ls = lats.slice(start, start + CHUNK).map((v) => v.toFixed(5));
    const lns = lons.slice(start, start + CHUNK).map((v) => v.toFixed(5));
    const locations = ls.map((la, i) => `${la},${lns[i]}`).join("|");
    for (const ds of DATASETS) {
      const url = `https://api.opentopodata.org/v1/${ds}?locations=${locations}`;
      const ck = cachePath(`dem-${ds}:${url}`);
      if (fs.existsSync(ck)) {
        out.push(...(JSON.parse(fs.readFileSync(ck, "utf8")) as { alts: number[] }).alts);
        continue out;
      }
      const raw = curlGet(url, 90);
      const j = JSON.parse(raw) as {
        status?: string;
        results?: { elevation: number | null }[];
        error?: string;
      };
      if (j.status !== "OK" || !Array.isArray(j.results)) {
        throw new Error(`opentopodata 返回异常：${j.error ?? raw.slice(0, 120)}`);
      }
      const alts = j.results.map((r) => r.elevation);
      const nulls = alts.filter((v) => v === null).length;
      if (nulls > 0) {
        // 空值通常是数据集覆盖不到这个纬度（SRTM 只到 60°N），换下一个数据集
        await sleep(1_200);
        continue;
      }
      const nums = alts as number[];
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(ck, JSON.stringify({ alts: nums }));
      out.push(...nums);
      await sleep(1_200); // 公共 API 限 1 请求/秒
      continue out;
    }
    throw new Error(
      `opentopodata 的 ${DATASETS.join(" / ")} 都没有这批点的高程（空值不能当 0 米用）`,
    );
  }
  return out;
}

async function fetchElevationsCopernicus(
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
export function haversine(a: [number, number], b: [number, number]): number {
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 按**里程**等距取 n 个点的下标。
 *
 * 为什么不能按**索引**等分：这条轨迹是「OSRM 求解段 + 直线兜底段」拼起来的，
 * 两种段的点密度差几个数量级 —— 一条 225km 的线里，求解段上万点、兜底段一段 1 个点。
 * 按索引等分等于按点的多少分配采样预算，兜底段（往往正好是没被测绘图、最难的那几段）
 * 会被整段跳过。实测安纳普尔纳大环线：按索引抽稀后 Thorong High Camp
 * 离最近的轨迹点有 9.5 km，翻 5,000m 垭口那段在图上直接消失；
 * 高程采样同样按索引取点，于是剖面最高只画到 4,150m，而垭口实际约 5,416m。
 *
 * 这类错误不抛异常、不报警，只是把最危险的一段悄悄抹平。
 */
function indicesByDistance(pts: [number, number][], n: number): number[] {
  if (pts.length <= n) return pts.map((_, i) => i);
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
  }
  const total = cum[cum.length - 1];
  if (!(total > 0)) {
    const step = (pts.length - 1) / (n - 1);
    return Array.from({ length: n }, (_, i) => Math.round(i * step));
  }
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = (i / (n - 1)) * total;
    while (j < pts.length - 1 && cum[j] < target) j++;
    // 相邻采样落到同一个点时不要重复（重复点会让下游出现零长度线段）
    if (out.length === 0 || out[out.length - 1] !== j) out.push(j);
  }
  if (out[out.length - 1] !== pts.length - 1) out.push(pts.length - 1);
  return out;
}

/* ────────────────────────  主流程  ──────────────────────── */

const TARGET_TRACK_POINTS = 400;
const ELEVATION_SAMPLES_MIN = 140;
const ELEVATION_SAMPLES_MAX = 420;
/**
 * DEM 采样点数按线路长度自适应。
 *
 * 固定 140 点在短线上够用（36km 的熊野古道 = 每 260m 一个采样），
 * 但长线会把地形削平：安纳普尔纳大环线 225km / 140 点 = 每 1.6km 一个采样，
 * Thorong La（约 5,416m）这种一公里宽的垭口直接被跳过 ——
 * 剖面画出来最高只到 4,167m，比真实垭口低了 1,250m，
 * 一条以"翻 5,000m 垭口"为核心的路线，显示成了一条缓坡。
 *
 * 这种错误不抛异常、不报警，只是悄悄把最险的一段画平。
 * 改成每 0.6km 一个采样，下限 140、上限 420（上限是文件体积与渲染的共同折中）。
 */
function elevationSampleCount(lengthKm: number): number {
  return Math.min(
    ELEVATION_SAMPLES_MAX,
    Math.max(ELEVATION_SAMPLES_MIN, Math.round(lengthKm / 0.6)),
  );
}
/** 采集当天，写进 geometry.sources[].fetchedAt 供回溯 */
const TODAY = new Date().toISOString().slice(0, 10);

async function processRoute(cfg: RouteConfig) {
  const file = path.join(ROUTES_DIR, `${cfg.id}.json`);
  if (!fs.existsSync(file)) return console.log(`  ✗ ${cfg.id}: 文件不存在`);
  const route = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  const name = String(route.name ?? cfg.id);

  console.log(`\n  ── ${name} (${cfg.id}) ──`);

  let track: [number, number][] = [];
  let quality: "official_gis" | "osm_relation" | "osm_routed" | "osm_waypoints" | "none" = "none";
  const osmIds: string[] = [];
  const waypoints: Record<string, unknown>[] = [];
  /** 非 OSM 来源的出处（官方开放数据等），写进 geometry.sources 供回溯 */
  let geometrySources: { title: string; url: string; license: string | null; fetchedAt: string }[] = [];

  const prior = route.geometry as { quality?: string; track?: unknown[]; breaks?: number[] } | undefined;
  if (prior?.quality === "osm_waypoints" && prior.track && prior.breaks?.length === prior.track.length - 1) {
    return console.log("  · 仅保留独立航点，需人工核实后导入轨迹");
  }
  if (ELEV_ONLY) {
    const prev = route.geometry as
      | {
          track?: [number, number][];
          quality?: string;
          waypoints?: Record<string, unknown>[];
          osmIds?: string[];
          sources?: { title: string; url: string; license: string | null; fetchedAt: string }[];
          note?: string | null;
          attribution?: string | null;
        }
      | undefined;
    if (!prev?.track || prev.track.length < 2) {
      console.log("     ✗ 没有可复用的轨迹（--elev-only 只补高程）");
      return;
    }
    if ((route.geometry as { breaks?: number[] }).breaks?.length) {
      console.log("     ✗ 分段轨迹须按原始分段文件采样，不能跨断点补高程");
      return;
    }
    track = prev.track;
    quality = (prev.quality ?? "none") as typeof quality;
    // 名称点位 / 来源 / 归属都保留，别因为补高程把它们弄丢
    for (const w of prev.waypoints ?? []) waypoints.push(w);
    for (const o of prev.osmIds ?? []) osmIds.push(o);
    geometrySources = prev.sources ?? [];
    console.log(`     · 复用现有轨迹 ${track.length} 点（quality=${quality}），只补高程与地形`);
  }

  /* ⓪ 官方开放数据（最高优先级：带官方逐段里程，可逐段核对） */
  if (!ELEV_ONLY && cfg.officialGis) {
    try {
      const gis = await fetchOfficialGis(cfg.officialGis);
      geometrySources = gis.sources;
      track = gis.track;
      quality = "official_gis";
      let calcKm = 0;
      for (let i = 1; i < track.length; i++) calcKm += haversine(track[i - 1], track[i]);
      console.log(
        `     ✓ 官方开放数据：${gis.sectionCount} 段拼成 ${track.length} 点；` +
          `官方里程 ${gis.officialKm} km，几何量得 ${calcKm.toFixed(1)} km`,
      );
      const dev = (calcKm - gis.officialKm) / gis.officialKm;
      if (Math.abs(dev) > 0.02) {
        console.log(`     ⚠ 几何长度与官方里程偏差 ${(dev * 100).toFixed(1)}%`);
      }
    } catch (e) {
      console.log(`     ✗ 官方开放数据获取失败: ${(e as Error).message.slice(0, 80)}`);
    }
    await sleep(600);
  }

  /* ⓪b 按名称抓 OSM way（关系不完整时的替代路径） */
  if (!ELEV_ONLY && !WAYPOINTS_ONLY && quality === "none" && cfg.wayMatch) {
    try {
      const [s0, w0, n0, e0] = cfg.bbox;
      const q = `[out:json][timeout:180];way["name"~"${cfg.wayMatch.regex}",i](${s0},${w0},${n0},${e0});out geom;`;
      const d = await overpass(q);
      const ways: [number, number][][] = [];
      for (const el of d.elements as Record<string, unknown>[]) {
        if (el.type !== "way" || !el.geometry) continue;
        const tags = el.tags as Record<string, string> | undefined;
        if (!tags?.highway || tags.foot === "no") continue;
        if (["private", "no"].includes(tags.access) && !["yes", "designated", "permissive"].includes(tags.foot)) continue;
        const pts = (el.geometry as { lat: number; lon: number }[]).map(
          (g) => [g.lat, g.lon] as [number, number],
        );
        if (pts.length >= 2) ways.push(pts);
        osmIds.push(`way/${el.id}`);
      }
      if (ways.length > 0) {
        const chained = chainWays(ways);
        let chainedKm = 0;
        for (let i = 1; i < chained.points.length; i++) {
          chainedKm += haversine(chained.points[i - 1], chained.points[i]);
        }
        console.log(
          `     · 按名称命中 ${ways.length} 条 way，${chained.used} 条接上，拼成 ${chained.points.length} 点 / ${chainedKm.toFixed(1)} km`,
        );
        /*
         * **长度下限守卫。**
         *
         * 按名称抓 way 最危险的失败模式不是抓不到，而是**抓到一点点**：
         * 环勃朗峰只命中 2 条 way、拼出 0.1 km，照样被写进 JSON，
         * 界面上这条 170 km 的大环线就成了一个 100 米的小点。
         *
         * 这类错误不抛异常、不报警 —— 和「绕行比只有上界」「抽稀按索引」
         * 是同一类错误：**校验只写了"成功"的那一半条件**。
         *
         * 判据：拼出的长度不到已核实里程的 70%（无核实值时用 2 km 绝对下限）
         * 就不采用，让后面的点位兜底接手。宁可画示意图，也不给假装是轨迹的碎片。
         */
        const knownKm = (route.intensity as { distanceKm: number | null }).distanceKm;
        const minKm = knownKm ? Math.max(knownKm * 0.7, 1) : 2;
        if (chainedKm < minKm) {
          console.log(
            `     ✗ 拼出的轨迹只有 ${chainedKm.toFixed(1)} km，不到下限 ${minKm.toFixed(1)} km（已知里程 ${knownKm ?? "—"} km），不采用`,
          );
        } else if (chained.points.length >= 2) {
          track = chained.points;
          quality = "osm_relation";
        }
      }
    } catch (e) {
      console.log(`     ✗ 按名称抓 way 失败: ${(e as Error).message.slice(0, 70)}`);
    }
    await sleep(900);
  }

  /* ① OSM 关系（单段，或多段拼接）—— 有官方数据时跳过 */
  const relIds = cfg.relationIds ?? (cfg.relationId !== null ? [cfg.relationId] : []);

  if (!ELEV_ONLY && quality === "none" && relIds.length === 1) {
    try {
      /*
        单关系也必须做连续性重排，不能按成员顺序直接拼。
        徽杭古道按成员顺序拼出的折线最大相邻间距 3.62km（等于地图上拉了一条直线），
        因为它和香港那两条一样，way 的成员顺序不是地理顺序。
      */
      const found = await fetchRelationsWays([relIds[0]]);
      const rel = found.get(relIds[0]);
      if (!rel || rel.ways.length === 0) throw new Error("关系里没有可用的 way 几何");
      const chained = cfg.bridgeComponentsKm
        ? chainWithBridges(rel.ways, cfg.bridgeComponentsKm)
        : { ...chainWays(rel.ways), bridges: [] as number[], leftover: 0 };

      if ("bridges" in chained && chained.bridges.length > 0) {
        console.log(
          `     · 桥接 ${chained.bridges.length} 处缺节点，最大缺口 ${(Math.max(...chained.bridges) * 1000).toFixed(0)} m`,
        );
      }
      if (chained.leftover > 0) {
        /*
          还有分量超出桥接阈值 = 关系里确实缺了一段路。
          这时整条不采用：拼出来的轨迹会有一段不存在的直线，
          而剖面上的里程也会凭空变化。
        */
        console.log(
          `     ✗ 仍有 ${chained.leftover} 个分量超出桥接阈值（数据缺失），不采用残缺轨迹`,
        );
      } else {
        if (chained.used < rel.ways.length) {
          console.log(`     · 关系 ${relIds[0]}：${chained.used}/${rel.ways.length} 条 way 接上`);
        }
        track = chained.points;
        quality = "osm_relation";
        osmIds.push(`relation/${relIds[0]}`);
        console.log(
          `     ✓ OSM 关系「${rel.name}」 ${rel.ways.length} 条 way → 原始 ${chained.points.length} 点`,
        );
      }
    } catch (e) {
      console.log(`     ✗ 关系 ${relIds[0]} 获取失败: ${(e as Error).message}`);
    }
    await sleep(1200);
  } else if (!ELEV_ONLY && quality === "none" && relIds.length > 1) {
    try {
      let found: Map<number, { name: string; ways: [number, number][][] }>;
      try {
        found = await fetchRelationsWays(relIds);
      } catch (batchErr) {
        // 批量查询对公共 Overpass 偏重（实测 10 段一起会吃 502），退回逐段取
        console.log(`     · 批量查询失败，改为逐段获取（较慢）：${(batchErr as Error).message.slice(0, 60)}`);
        found = new Map();
        for (const id of relIds) {
          try {
            const rel = await fetchRelationsWays([id]);
            const hit = rel.get(id);
            if (hit && hit.ways.length > 0) found.set(id, hit);
          } catch (e) {
            console.log(`       ✗ 关系 ${id} 失败：${(e as Error).message.slice(0, 60)}`);
          }
          await sleep(1_500);
        }
      }

      const missing = relIds.filter((id) => !found.has(id));
      const empty = relIds.filter((id) => (found.get(id)?.ways.length ?? 0) === 0);
      if (missing.length > 0 || empty.length > 0) {
        // 缺段就整体不采用：拼半条线会让人以为这条线就那么长
        console.log(`     ✗ 分段关系不完整（缺 ${missing.length} 段、空 ${empty.length} 段），不采用残缺拼接`);
      } else {
        const parts: [number, number][][] = [];
        let prevTail: [number, number] | null = null;
        for (const id of relIds) {
          const rel = found.get(id)!;
          const chained = chainWays(rel.ways);
          let pts = chained.points;
          // 段间朝向：本段两个端点里离上一段出口更近的那端作为入口
          if (prevTail && pts.length >= 2) {
            const dHead = haversine(prevTail, pts[0]);
            const dTail = haversine(prevTail, pts[pts.length - 1]);
            if (dTail < dHead) pts = [...pts].reverse();
          }
          parts.push(pts);
          prevTail = pts[pts.length - 1];
          osmIds.push(`relation/${id}`);
        }
        const merged: [number, number][] = [];
        for (const part of parts) {
          for (const pt of part) {
            const last = merged[merged.length - 1];
            if (last && last[0] === pt[0] && last[1] === pt[1]) continue;
            merged.push(pt);
          }
        }
        track = merged;
        quality = "osm_relation";
        console.log(`     ✓ ${relIds.length} 段关系拼接成「${cfg.relationName ?? cfg.id}」，原始 ${merged.length} 点`);
      }
    } catch (e) {
      console.log(`     ✗ 多段关系获取失败: ${(e as Error).message}`);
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
  let trackKm: number[] | undefined;
  let elevation: { km: number; altM: number }[] = [];
  demUsed = new Set<DemProvider>();

  let terrainData: {
    bbox: [number, number, number, number];
    nx: number;
    ny: number;
    alts: number[];
    source: string;
  } | null = null;
  if (track.length >= 2) {
    /*
      抽稀前先量一次真实长度。
      抽稀是有代价的：400 个点去近似一条满是回头弯的山径，弦线会削掉一部分长度。
      把两个数都打出来，才能判断"里程对不上"是采集问题还是抽稀问题。
      同时：**里程与高程按完整轨迹算，抽稀只影响画图**（见下面的 sampleElevation）。
    */
    const fullTrack = track;
    const cum = [0];
    for (let i = 1; i < track.length; i++) cum.push(cum[i - 1] + haversine(track[i - 1], track[i]));
    const rawKm = cum[cum.length - 1];
    if (!ELEV_ONLY) {
      const anchors = indicesByDistance(track, TARGET_TRACK_POINTS);
      const indices = quality === "osm_waypoints" ? anchors : retainBends(track, anchors, rawKm);
      track = indices.map(i => fullTrack[i]);
      if (quality !== "osm_waypoints") trackKm = indices.map(i => cum[i]);
    }
    console.log(
      `     · 抽稀至 ${track.length} 点；原始折线 ${rawKm.toFixed(1)} km`,
    );
    try {
      const samples = elevationSampleCount(rawKm);
      elevation = await sampleElevation(fullTrack, samples);
      const alts = elevation.map((e) => e.altM);
      console.log(
        `     ✓ DEM 采样 ${elevation.length} 点，海拔 ${Math.min(...alts)}~${Math.max(...alts)} m`,
      );
      /*
       * 点位海拔也走统一的 DEM 降级链。
       *
       * 这里原来直连 Open-Meteo：日限一满，整条线的 14 个点位海拔全变成 null，
       * 而轨迹高程用的是备选源、照样有数 —— 结果同一页上"轨迹有海拔、点位没海拔"。
       * 现在统一走 fetchElevations，怎么降级都对得上。
       */
      if (waypoints.length > 0) {
        const wAlts = await fetchElevations(
          waypoints.map((w) => w.lat as number),
          waypoints.map((w) => w.lon as number),
        );
        waypoints.forEach((w, i) => {
          w.altitudeM = wAlts[i] ?? null;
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
          source: `${demCredit()}（地形高程，不含植被与建筑）`,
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
    trackKm,
    track: track.map((p) => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))]),
    waypoints,
    elevation,
    /*
      归属必须随来源变。
      官方开放数据的轨迹不是 OSM 的 —— 如果这里仍写 "© OpenStreetMap contributors"，
      既错标了版权，也抹掉了真正该署名的发布机构。
    */
    attribution:
      quality === "none"
        ? null
        : quality === "official_gis"
          ? `轨迹 © 漁農自然護理署 / 空間數據共享平台 CSDI（香港政府開放數據）；地形高程 © ${demCredit()}`
          : `轨迹与点位 © OpenStreetMap contributors（ODbL）；地形高程 © ${demCredit()}`,
    osmIds,
    sources: geometrySources,
    note: cfg.note ?? null,
    terrain: terrainData,
  };

  if (WRITE) {
    /*
      ⚠ 采集失败时绝不能写文件。

      2026-10-27 起「没有轨迹/地图的路线不收录」是 ingest 的硬校验：
      如果这里把 quality=none 写进去，下一次 ingest 就会直接失败，
      而且原来可能还凑合的轨迹也被覆盖掉了 —— 一次失败的采集不该产生副作用。
    */
    if (quality === "none") {
      console.log("     ✗ 采集未得到可信轨迹，不写入（保留原数据）");
      return;
    }
    route.geometry = ELEV_ONLY
      ? { ...(route.geometry as object), elevation, terrain: terrainData ?? (route.geometry as { terrain?: unknown }).terrain }
      : geometry;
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

/*
  只有直接运行时才执行 main()。
  否则被 `import { chainWays } from "./collect-geometry"` 引用（筛查脚本要用同一个拼接实现）
  就会把整个采集流程跑一遍 —— 这类"import 即执行"的坑很难在 review 时看出来。
*/
if (process.argv[1] && process.argv[1].endsWith("collect-geometry.ts")) {
  main();
}




