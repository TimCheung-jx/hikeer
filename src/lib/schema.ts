/**
 * hikeer 数据契约
 * ================
 *
 * 这是整个产品的核心资产：一条徒步路线到底由哪些字段构成。
 *（v1.7 起不再限于高原线，但字段设计仍按高原长线的复杂度打底。）
 * 界面、数据库、筛选逻辑全部从这里派生。改这里 = 改产品。
 *
 * 设计纪律（重要，勿违反）：
 *
 *  1. **未知就写 null，绝不猜。**
 *     AI 最容易犯的错是把缺失字段用常识补圆——比如"它在西藏，所以需要边防证"。
 *     但事实未必如此。所有可能拿不到的字段都是 nullable；
 *     界面会把它显式渲染成「未核实」，而不是隐藏。
 *     宁可告诉用户"我们不知道"，也不给一个自信的错误答案。
 *
 *  2. **每条信息可回溯。**
 *     provenance.sources 里每一项都带 fetchedAt。这样系统将来能判断
 *     "这条路线的窗口期信息是 3 年前抓的，该刷新了"。
 *
 *  3. **可信度支持逐字段覆盖。**
 *     里程和爬升通常可靠，人流量和马帮价格通常不可靠。
 *     provenance.fieldConfidence 允许对单个字段降级。
 *
 *  4. **units 写进字段名。**
 *     distanceKm / maxAltitudeM / driveHoursFromCity —— 避免"78 是公里还是英里"的歧义。
 */

// i18n-allow-bilingual：本文件是数据契约层，地区/状态等中文是数据值，双语在 regionGroupLabel 等函数里并排给。

import { z } from "zod";

import type { Locale } from "@/i18n/config";

/* ────────────────────────────  基础枚举  ──────────────────────────── */

/**
 * 界面上的地区切换 pill。与 province 分开，因为「川西」「川北」不是一个省。
 *
 * v1.7：路线库从"高原徒步"扩到全国热门徒步（香港/华南/华东/华北/西北），
 * 原来只有「其他」一个兜底会让 10 条新线全挤在一个 pill 里，等于没有筛选价值，
 * 所以补了四个地理大区 + 川北（古蜀道在广元，不属于川西）。
 *
 * v2.0：路线库再扩到世界热门徒步（日本/欧洲/大洋洲/南北美），
 * 境外部分用**洲 + 日本**这一级 —— 不细到国家，因为除日本外每条线都在
 * 不同国家/三国交界（TMB 跨法意瑞、GR20 在科西嘉）；也不粗到"境外"一档，
 * 那和没有筛选一样。日本与南亚单独列：前者是独立且热门的徒步目的地，
 * 后者（尼泊尔）是全球高海拔徒步的核心区，不能塞进「其他」。
 *
 * 顺序：先中国境内（按地理大区），再境外（按洲），最后兜底。
 * 0 条的地区由 RegionPills 隐藏，所以这里可以预先留好未来要扩的地区。
 */
export const REGION_GROUPS = [
  /* 中国境内 */
  "川西",
  "云南",
  "西藏",
  "华南",
  "华北",
  "华东",
  "西北",
  "川北",
  "中国台湾",
  /* 境外 */
  "日本",
  "韩国",
  "东南亚",
  "南亚",
  "中东",
  "欧洲",
  "大洋洲",
  "北美",
  "南美",
  "非洲",
  /* 兜底 */
  "其他",
] as const;
export const RegionGroupSchema = z.enum(REGION_GROUPS);

/**
 * 地区英文名。**顺序必须与 `REGION_GROUPS` 一一对应** ——
 * 组名本身是过滤用的数据值（URL 参数、data/i18n 的键），不能直接当译文键
 * （key 里带中文会被 check-ui-i18n 判违规），所以用同序数组映射。
 */
const REGION_GROUP_EN = [
  "West Sichuan",
  "Yunnan",
  "Tibet",
  "South China",
  "North China",
  "East China",
  "Northwest China",
  "North Sichuan",
  "Taiwan, China",
  "Japan",
  "South Korea",
  "Southeast Asia",
  "South Asia",
  "Middle East",
  "Europe",
  "Oceania",
  "North America",
  "South America",
  "Africa",
  "Other",
] as const;

// 长度必须相等：以后加地区时忘了补英文名，这里会编译报错
type _RegionGroupLenMatches =
  (typeof REGION_GROUP_EN)["length"] extends (typeof REGION_GROUPS)["length"] ? true : never;
const _regionGroupLenCheck: _RegionGroupLenMatches = true;
void _regionGroupLenCheck;

export function regionGroupLabel(group: RegionGroup, locale: Locale): string {
  if (locale === "zh") return group;
  const i = REGION_GROUPS.indexOf(group);
  return REGION_GROUP_EN[i] ?? group;
}

export const TRAIL_TYPES = ["环线", "穿越", "往返", "多点进出"] as const;
export const TrailTypeSchema = z.enum(TRAIL_TYPES);

/** trail type 的英文名，顺序与 `TRAIL_TYPES` 一一对应。 */
const TRAIL_TYPE_EN = ["Loop", "Traverse", "Out-and-back", "Multi-entry"] as const;

type _TrailTypeLenMatches =
  (typeof TRAIL_TYPE_EN)["length"] extends (typeof TRAIL_TYPES)["length"] ? true : never;
const _trailTypeLenCheck: _TrailTypeLenMatches = true;
void _trailTypeLenCheck;

export function trailTypeLabel(type: z.infer<typeof TrailTypeSchema>, locale: Locale): string {
  if (locale === "zh") return type;
  const i = TRAIL_TYPES.indexOf(type);
  return TRAIL_TYPE_EN[i] ?? type;
}

/** 1-5 难度。1=新手可走，5=需要技术经验与充分适应。 */
export const DifficultySchema = z.number().int().min(1).max(5);

/** 可信度：high=多源一致 / medium=单一可信源 / low=孤源或存疑 */
export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;
export const ConfidenceSchema = z.enum(CONFIDENCE_LEVELS);

/** 人流量。高原长线上这直接决定马帮/营地/客栈要不要提前订。 */
export const CROWD_LEVELS = ["none", "few", "moderate", "many", "packed"] as const;
export const CrowdLevelSchema = z.enum(CROWD_LEVELS);

export const GUIDE_REQUIREMENTS = ["required", "recommended", "not_needed"] as const;
export const GuideRequirementSchema = z.enum(GUIDE_REQUIREMENTS);

/**
 * 准入状态。
 *
 * 为什么必须独立成一个字段：
 * `permit.required: true` 装不下真实差异 ——「季节性封山」「临时闭园」
 * 「行政管控」「禁止进入」对"我能不能去"的含义完全不同，
 * 却都会退化成同一句"需许可"。
 *
 * 冈仁波齐就是活例子：它在开山期内因暴雪闭园过两次，
 * 用 required 完全看不出来，而闭园当天去了就是白跑一趟。
 *
 * ── managed 与 forbidden 的边界（这一条必须写死，否则每个人解释不同）──
 *
 *   判定标准：**普通徒步者有没有「可用的合法进入通道」？**
 *
 *     managed   有通道。报备/审批/许可/持证向导/购票预约都算，
 *               哪怕很麻烦、很贵、要等很久。
 *     forbidden 没有通道。官方禁止，或审批只对科学考察、生态监测、
 *               文物保护、应急救援等法定特殊需求开放，旅游徒步不在其列。
 *
 *   边界情形「法条上规定了审批、但没有公开办理入口」：
 *   算 managed，并在 statusNote 里明确写"未查到可操作的审批入口"。
 *   理由：法律上通道是存在的，把它记为 forbidden 会掩盖"可以依法申请"这个事实。
 *
 * ── 关于「官方封闭令未解除、但实际已通行」──
 *
 *   这条极常见（虎跳峡、贡嘎、哈巴都撞到过）。判定原则：
 *   **status 记录的是官方准入状态，不是执法实况。**
 *   实际通行情况写进 statusNote，卡片上不体现为"可以去了"。
 *   理由是后果不对称：误判"能去"导致的是罚款、救援费自担、事故无保障；
 *   误判"不能去"只是少去一个地方。前者远比后者严重。
 *
 *   两档都会渲染成红色 danger，配色上不做区分 —— 它们对用户
 *   都是"别直接去"，差别只在"要不要试着申请"。
 */
export const PERMIT_STATUSES = [
  "open", // 正常开放
  "seasonal_closed", // 季节性封山：有固定开闭时间表，挑对月份就行
  "temp_closed", // 临时闭园：天气/抢修等，恢复时间待定 —— 最难防备
  "managed", // 行政管控：需报备/审批，或官方限制组织进山
  "forbidden", // 禁止进入：法律明确禁止（如保护区核心区）
] as const;
export const PermitStatusSchema = z.enum(PERMIT_STATUSES);

/** 月份用 1-12 整数，不用字符串，方便筛选与排序。 */
export const MonthSchema = z.number().int().min(1).max(12);

/** 日期一律 ISO 8601（YYYY-MM-DD），避免时区歧义。 */
export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须是 YYYY-MM-DD 格式");

/* ────────────────────  时间约束（v1.3）  ──────────────────── */

/**
 * 时间约束
 * ========
 *
 * 为什么需要它：`season.bestMonths / closedMonths` 只能表达"几月"，
 * 而真实世界里的约束是**带日期的**：
 *
 *   · 四姑娘山大峰 11-01 封山 —— 10 月 28 日去可以，11 月 5 日去不行，
 *     但两者都在"11 月"，月份粒度永远说不清
 *   · 冈仁波齐 2026-09-26 因暴雪闭园，恢复时间未公告 ——
 *     这是个**开口的**时段，不是"某几个月"
 *   · 松潘县防火期 2026-11-01 ~ 2027-05-31 —— 跨年、且每年重复
 *   · 四姑娘山登山大会期间涉赛区域手续暂停 —— 一次性、只有几天
 *
 * 所以这里用「时段」而不是「月份」重新建模，目标是让
 * 「我 10 月 20 日出发、走 4 天，这条线能不能进」变成**可以算的**。
 *
 * ── 与 season 的分工（很重要，不要混）──
 *
 *   season  回答「什么时候去**最好**」——体验质量，月份粒度
 *   windows 回答「什么时候**根本进不去 / 要额外手续 / 有明确风险**」——硬约束，日期粒度
 *
 *   例：某条线 bestMonths=[9,10]，同时 windows 里有一个 11-01~04-30 的 blocked。
 *   两者不冲突，各自回答不同的问题。
 *
 * ── 诚实性要求 ──
 *
 *   拿不准的时段**宁可不要写**。一个编出来的日期区间，
 *   比"我们没有这条线的时段数据"危险得多 —— 前者会让人按错误的日子规划行程。
 *   `to: null` 表示「截至最后一次核实，该约束仍未结束」，不是"永远"。
 */

/** 约束强度 */
export const WINDOW_LEVELS = [
  "blocked", // 不能进入
  "restricted", // 可以进入，但需要额外手续（报备/审批/持证向导/保险/通行证）
  "advisory", // 可以进入，但有明确且被官方指出的风险
] as const;
export const WindowLevelSchema = z.enum(WINDOW_LEVELS);

/**
 * 时段形态。两种，因为现实里就是两种：
 *   dates  —— 具体日期（一次性事件："2026-09-26 起闭园"）
 *   annual —— 每年重复的月日区间（防火期、季节性封山）
 */
export const TimeSpanSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("dates"),
    from: IsoDateSchema,
    /** null = 截至核实日仍未结束（恢复时间未公告）。绝不写成"永远" */
    to: IsoDateSchema.nullable(),
  }),
  z.object({
    type: z.literal("annual"),
    fromMonth: z.number().int().min(1).max(12),
    fromDay: z.number().int().min(1).max(31),
    /** 支持跨年：如 11-01 ~ 次年 05-31 */
    toMonth: z.number().int().min(1).max(12),
    toDay: z.number().int().min(1).max(31),
  }),
]);

export const TimeWindowSchema = z.object({
  level: WindowLevelSchema,
  span: TimeSpanSchema,
  /** 为什么有这个约束。要能被用户直接读懂，不要写"相关政策规定"这种废话 */
  reason: z.string().min(1),
  /** 依据出处。nullable 但**强烈建议填** —— 没有出处的时段无法复核 */
  sourceUrl: z.string().url().nullable(),
  /** 这个约束是否只影响部分区域（如"仅涉赛区域手续暂停"） */
  scope: z.string().nullable(),
});

export type WindowLevel = z.infer<typeof WindowLevelSchema>;
export type TimeSpan = z.infer<typeof TimeSpanSchema>;
export type TimeWindow = z.infer<typeof TimeWindowSchema>;

const WINDOW_LEVEL_LABEL_I18N: Record<Locale, Record<WindowLevel, string>> = {
  zh: { blocked: "不可进入", restricted: "需额外手续", advisory: "有明确风险" },
  en: { blocked: "Entry prohibited", restricted: "Extra permit required", advisory: "Known hazard" },
};

/** 时间约束的性质。locale 必传：这是用户可见文案，不能只在组件里拼。 */
export function windowLevelLabel(level: WindowLevel, locale: Locale): string {
  return WINDOW_LEVEL_LABEL_I18N[locale][level];
}

/** @deprecated 用 `windowLevelLabel(level, locale)`；保留到所有调用方迁移完。 */
export const WINDOW_LEVEL_LABEL: Record<WindowLevel, string> = WINDOW_LEVEL_LABEL_I18N.zh;

/**
 * 准入要求（v1.5）
 * ================
 *
 * 之前这些信息全在 `permit.how` 里，是一段两三千字的叙述 ——
 * 对规划行程的人来说，那是**信息墙**：真正要的三个数字
 * （去哪办、多少钱、要多久）埋在中间，得逐字读完才找得到。
 *
 * 所以拆成"**一项要求一行**"的结构。一类证件一行，
 * 每行只放能在 3 秒内读完的字段，原文仍然保留在 note 里可以展开。
 *
 * ⚠ 抽字段时同样守纪律：原文没写的就 null，不要用"一般都需要"补。
 */
export const PermitRequirementSchema = z.object({
  /** 要求名称，如「边防证」「景区门票」「登山报备」 */
  name: z.string().min(1),
  /** 是否强制。null = 原文没说清 */
  mandatory: z.boolean().nullable(),
  /** 是否免费 */
  free: z.boolean().nullable(),
  /** 费用描述，如「150 元/人次」 */
  cost: z.string().nullable(),
  /** 去哪办 / 在哪办 */
  where: z.string().nullable(),
  /** 提前多久 / 办理耗时，如「建议提前 5-7 天」「户籍地即时办」 */
  leadTime: z.string().nullable(),
  /** 所需材料 */
  materials: z.array(z.string()).default([]),
  /** 年龄或身体条件限制 */
  ageLimit: z.string().nullable(),
  /** 补充说明（可以是原文摘录） */
  note: z.string().nullable(),
  /** 依据来源 */
  sourceUrl: z.string().url().nullable(),
});
export type PermitRequirement = z.infer<typeof PermitRequirementSchema>;

/* ────────────────────  轨迹与地形（v1.4）  ──────────────────── */

/**
 * 轨迹几何
 * ========
 *
 * 户外人看一条线，第一件事是在地图上看它长什么样。所以这一节是卡片的主角之一。
 *
 * ── 三个数据源，必须标明用的是哪个 ──
 *
 *   osm_relation   OpenStreetMap 里**真实测绘的路线关系** —— 别人真实走过的轨迹
 *   osm_routed     用步行路由引擎，在**已验证的点位**之间沿 OSM 实测山径求解出的路径。
 *                  几何是真的（贴着山径走），但"走哪条山径"是求解出来的，
 *                  不一定等于实际徒步路线（真实路线可能包含未测绘的野径段）。
 *   official_gis   政府/景区**官方开放数据**里的测绘线（v1.7 新增）。
 *                  目前来源是香港「空間數據共享平台」的渔护署远足径图层，
 *                  带官方逐段里程，可信度高于 OSM。
 *   osm_waypoints  点位之间的**直线**连线。纯示意，绕山的弯道全被拉直了。
 *   none           没有几何数据
 *
 * ⚠ 绝不允许把 `osm_waypoints` 渲染得像真实轨迹。地图上用虚线 + 明确标注区分，
 * 因为"看起来像轨迹"的示意图会让人误以为我们掌握了精确路径。
 *
 * 高程来自 Open-Meteo 的 Copernicus DEM（真实地形数据，非插值），沿轨迹采样 ——
 * 这正是"海拔曲线为什么应该是锯齿状"的答案。
 */

export const GEOMETRY_QUALITIES = [
  "official_gis",
  "osm_relation",
  "osm_routed",
  "osm_waypoints",
  "none",
] as const;
export const GeometryQualitySchema = z.enum(GEOMETRY_QUALITIES);
export type GeometryQuality = z.infer<typeof GeometryQualitySchema>;

/**
 * 剖面可信度（v2.1）。
 *
 * 为什么要单独一个字段而不是从 quality 推：同一份几何可能"来源可信但只覆盖半条线"
 * （例如只测绘了 EBC 最后一段）。可信度是 quality × coverage × 高程点数的函数，
 * 落到数据里，UI 就不用各自推一套。
 */
export const PROFILE_QUALITIES = ["surveyed", "schematic", "none"] as const;
export const ProfileQualitySchema = z.enum(PROFILE_QUALITIES);
export type ProfileQuality = z.infer<typeof ProfileQualitySchema>;

export const WAYPOINT_KINDS = [
  "start",
  "end",
  "camp",
  "pass",
  "village",
  "summit",
  "water",
  "poi",
] as const;

export const WaypointSchema = z.object({
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** 地形海拔，来自 DEM 采样。与手填的营地海拔可能不同 —— 两者都保留 */
  altitudeM: z.number().nullable(),
  kind: z.enum(WAYPOINT_KINDS),
  day: z.number().int().positive().nullable(),
  /** OSM 对象标识，如 "node/1234567"。**每个点位都要能回溯到它** */
  osmId: z.string().nullable(),
  note: z.string().nullable(),
});

/**
 * 三维地形网格（v1.6）
 * ==================
 *
 * `geometry.elevation` 是**沿轨迹的一条线**，做得了剖面，做不了三维地形 ——
 * 三维要的是**面**。所以这里额外采样一块覆盖全线的 DEM 网格。
 *
 * 数据来自 Open-Meteo 的 Copernicus DEM：给定任意经纬度就返回该点地形高程，
 * 所以网格是我们自己铺的，分辨率也是自己定的 —— 不是拿来的瓦片。
 *
 * ⚠ 网格是**地形**高程，不含植被与建筑。渲染出的三维地形是真实地表起伏，
 * 但不是卫星影像，别让它看起来像"实景"。
 */
export const TerrainSchema = z.object({
  /** 覆盖范围 [south, west, north, east] */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  /** 经度方向列数 */
  nx: z.number().int().positive(),
  /** 纬度方向行数 */
  ny: z.number().int().positive(),
  /** 行优先（南→北）的高程数组，单位米。长度 = nx * ny */
  alts: z.array(z.number().int()),
  /** 数据来源与许可 */
  source: z.string().nullable(),
});
export type Terrain = z.infer<typeof TerrainSchema>;

export const GeometrySchema = z.object({
  quality: GeometryQualitySchema,
  /** 与轨迹点对应的原始累计里程，断点两侧里程相同。 */
  trackKm: z.array(z.number().nonnegative()).optional(),
  /** 轨迹折线 [lat, lon][]，按里程抽稀并保留转弯与分段端点。 */
  track: z.array(z.tuple([z.number(), z.number()])).default([]),
  waypoints: z.array(WaypointSchema).default([]),
  /** 沿轨迹的等距高程采样，用于绘制真实地形剖面 */
  elevation: z.array(z.object({ km: z.number(), altM: z.number() })).default([]),

  /*
   * ── 几何长度台账（v2.1，质检报告 §1.1/1.2 的闭环）──
   *
   * 一条路线现在有三个"长度"：声明里程、原始折线长度、简化轨迹弦长。
   * 它们本来就该不同 —— 声明里程是官方口径，原始折线是真实走向的估计，
   * 简化轨迹是**画图与导出能承受的点数**下的弦长。以前页面把三者混着用，
   * 于是地图、剖面、GPX 各说各话。现在把三者都存下来，UI 按场景各取所需：
   *
   *   lengthKm      简化轨迹（track）的弦长 —— 地图/GPX 实际长度
   *   rawLengthKm   原始折线累计长度 —— 判断"轨迹覆盖了路线多少"的分母分子
   *   profileKm     剖面 x 轴终点 = distanceKm ?? rawLengthKm
   *                 （elevation[].km 已按此轴等比缩放，所以剖面与里程轴闭合）
   *   coverage      rawLengthKm / distanceKm，<1 说明几何只覆盖了一段
   *
   * 全部可为 null：老数据没算过时 UI 走降级路径，不能因为缺字段报错。
   */
  lengthKm: z.number().nonnegative().nullable().default(null),
  rawLengthKm: z.number().nonnegative().nullable().default(null),
  profileKm: z.number().nonnegative().nullable().default(null),
  coverage: z.number().nonnegative().nullable().default(null),

  /**
   * 剖面的可信度（v2.1）：
   *   surveyed    受信几何 + 覆盖 ≥85% + 高程点 ≥20 —— 剖面可当实测地形看
   *   schematic   有高程点但几何是示意/不完整 —— 只能当"示意剖面"，不得宣称地形峰值
   *   none        高程点 <4 —— 不画地形，只列已知点位
   */
  profileQuality: ProfileQualitySchema.nullable().default(null),
  /** 剖面最高点（沿轨迹的 DEM/文件高程最大值），与 intensity.maxAltitudeM 对照 */
  profileMaxAltM: z.number().nullable().default(null),
  /** |profileMaxAltM − intensity.maxAltitudeM| ≤ 80m 时为 true */
  profileConsistent: z.boolean().nullable().default(null),

  /*
   * ── 折线断点（v2.1）──
   *
   * `track` 是从 OSM/GPX 拼出来的折线，个别路线的分片顺序是错的，
   * 于是会出现"从比利牛斯西端一步跳到地中海边"这类 400km 的直线跳跃
   * （实测 GR11 432km、Via Alpina 270km、西南海岸步道 61km）。
   *
   * 这些点**不是路**，画成实线就是在编一条不存在的路。数组里存的是
   * 断点后一个点在 `track` 中的下标 —— 地图据此把折线拆成多段绘制（断开，
   * 不连线），弦长统计也不再把这些跳跃算进里程。
   */
  breaks: z.array(z.number().int().nonnegative()).nullable().default(null),

  /** 数据来源与许可，必须显示在地图上 */
  attribution: z.string().nullable(),
  /** OSM 对象标识，用于回溯 */
  osmIds: z.array(z.string()).default([]),
  /**
   * 几何的来源出处（v1.7）。**非 OSM 来源必须填** —— 否则就是"一条没人知道哪来的轨迹"。
   * OSM 来源的历史数据留空（attribution + osmIds 已能回溯）。
   */
  sources: z
    .array(
      z.object({
        title: z.string().min(1),
        url: z.string().url(),
        license: z.string().nullable(),
        fetchedAt: z.string(),
      }),
    )
    .default([]),
  note: z.string().nullable(),

  /**
   * 三维地形网格。null = 还没采。给了它才能画三维地形。
   */
  terrain: TerrainSchema.nullable().default(null),
}).refine(({ trackKm, track, breaks }) => {
  if (!trackKm) return true;
  const gaps = new Set(breaks);
  return trackKm.length === track.length && trackKm.every((km, i) =>
    i === 0 ? km === 0 : gaps.has(i) ? km === trackKm[i - 1] : km >= trackKm[i - 1]);
}, { message: "trackKm 必须与轨迹逐点对应，从零递增且断点不累计里程" });
export type Geometry = z.infer<typeof GeometrySchema>;
export type Waypoint = z.infer<typeof WaypointSchema>;


/* ────────────────────────────  来源  ──────────────────────────── */

/**
 * 一条来源。这是"可回溯"的最小单元。
 * url 必填——没有链接的"来源"等于没有来源。
 */
export const SourceSchema = z.object({
  title: z.string().min(1),
  url: z.string().url(),
  /** 站点名，如「两步路」「知乎」「中国旅游新闻网」 */
  site: z.string().min(1),
  /** 来源类型：官方公告的可信度显著高于个人游记 */
  type: z.enum(["官方公告", "景区/管理方", "商业俱乐部", "个人游记", "攻略集合站", "地图/轨迹库"]),
  /** 原文发布时间。拿不到就 null —— 这正是最常拿不到的字段 */
  publishedAt: IsoDateSchema.nullable(),
  /** 我们抓取这条信息的时间。必填，用来判断信息是否过期 */
  fetchedAt: IsoDateSchema,
});

/* ────────────────────────  每日海拔剖面  ──────────────────────── */

/**
 * 逐日海拔。这是高原徒步最核心的一屏数据：
 * 一眼看出"第几天到 4,700、有没有留适应日"。
 */
export const AltitudeDaySchema = z.object({
  day: z.number().int().positive(),
  /** 当日晚间营地/住宿地海拔。若当日进出山则可为 null */
  campAltM: z.number().int().nullable(),
  /** 当日最高点海拔（垭口等） */
  maxAltM: z.number().int().nullable(),
  distanceKm: z.number().nonnegative().nullable(),
  ascentM: z.number().int().nonnegative().nullable(),
  /** 营地名，如「上日乌且营地」 */
  campName: z.string().nullable(),
  note: z.string().nullable(),
});

export const CampSchema = z.object({
  day: z.number().int().positive().nullable(),
  name: z.string().min(1),
  altitudeM: z.number().int().nullable(),
  /** 水源：如「有溪水，需过滤」 */
  water: z.string().nullable(),
  /** 营地条件：如「碎石地，避风一般」 */
  condition: z.string().nullable(),
  /** 是否有客栈/营地房，决定能否轻装 */
  hasLodge: z.boolean().nullable(),
});

/**
 * 实景照片（采集自 Wikimedia Commons）。
 *
 * **为什么 author / license / pageUrl 是必填**：Commons 上绝大多数图是 CC 授权，
 * 「署名」是使用条件而不是礼貌。只存图片 URL 不存作者和许可，等于把许可条款
 * 丢掉 —— 图一旦在 Commons 上被改名或删除，这几项就再也补不回来了。
 * 界面上每张图都挂着「作者 · 许可 · 原页」，既是合规，也符合本项目
 * 「每条信息都能追溯」的规矩。
 */
export const PhotoSchema = z.object({
  /** 文件页标题（已去掉 "File:" 前缀），用作 alt 与简短说明 */
  title: z.string().min(1),
  /** 展示用缩略图（800px 宽），直接给 <img src> */
  thumbUrl: z.string().url(),
  /** 原图文件页：点进去可以看到完整许可、作者与历史版本 */
  pageUrl: z.string().url(),
  /** 作者署名。Commons 上少数图确实没填作者，此时 null，不编一个 */
  author: z.string().nullable(),
  /** 许可协议简称，如 "CC BY-SA 4.0"、"Public domain" */
  license: z.string().min(1),
  /** 许可协议原文链接，合规展示时应可点 */
  licenseUrl: z.string().url().nullable(),
  /** 采集日期。Commons 上的文件会被替换/删除，记下采到的时间便于日后复核 */
  fetchedAt: IsoDateSchema,
});

/* ────────────────────────  主 schema：一条路线  ──────────────────────── */

/**
 * 起点/终点附近的可住点
 * ----------------------
 *
 * 采集口径见 `scripts/collect-lodging.ts`：OSM 里 `tourism=alpine_hut|hostel|
 * guest_house|hotel|camp_site` 且**有名字**的对象，按到起点/终点的直线距离取最近的几个。
 *
 * ⚠ 刻意不带的东西：价格、评分、预订链接、推荐语。
 * OSM 里这些字段要么没有、要么过期得比我们更新它还快；
 * 编一个价格出来是最容易让用户踩坑的假信息（「agoda 上写 200，到店 400」）。
 * 预订请自己查 —— 我们只负责告诉你「这附近有 14 家可住」。
 */
const LodgingSchema = z.object({
  name: z.string(),
  /** 统一到五类，源数据里 tourism 的值有十几种 */
  kind: z.enum(["山屋", "客栈/民宿", "酒店", "青旅", "营地"]),
  /** 到对应端点的直线距离（公里）。只是排序依据，不是步行距离 */
  distanceKm: z.number().nonnegative(),
  /** 这个点靠近哪一端 */
  at: z.enum(["起点", "终点"]),
  /** OSM 对象页，用于核对 */
  url: z.string().url(),
});
export type Lodging = z.infer<typeof LodgingSchema>;

export const RouteSchema = z.object({
  /* ── A. 基础识别 ────────────────────────────────────────────── */
  /** 稳定标识，用于文件名与 URL。一旦发布不要再改 */
  id: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "id 必须是 kebab-case，如 qizanggou"),
  name: z.string().min(1),
  /** 别名 / 英文名 / 俗称，帮助搜索命中 */
  aliases: z.array(z.string()).default([]),

  location: z.object({
    regionGroup: RegionGroupSchema,
    /** 省 / 自治区 */
    province: z.string().min(1),
    /** 更精确的位置，如「甘孜州·稻城县」 */
    area: z.string().min(1),
    startPoint: z.string().nullable(),
    endPoint: z.string().nullable(),
  }),

  trail: z.object({
    type: TrailTypeSchema,
    /** 一句话概括，≤60 字。卡片和详情头部都用它 */
    summary: z.string().max(80),
  }),

  /* ── B. 强度与海拔 ──────────────────────────────────────────── */
  intensity: z.object({
    distanceKm: z.number().positive().nullable(),
    totalAscentM: z.number().int().nonnegative().nullable(),
    totalDescentM: z.number().int().nonnegative().nullable(),
    /** 天数区间（含进山出山）。有些路线 6 天和 8 天版本都存在 */
    daysMin: z.number().int().positive().nullable(),
    daysMax: z.number().int().positive().nullable(),
    maxAltitudeM: z.number().int().positive().nullable(),
    difficulty: DifficultySchema.nullable(),
    /** 为什么是这个难度。不是干给一个分，而是给理由 */
    difficultyRationale: z.string().nullable(),
    /** 建议适应天数。高原线独有的关键字段 */
    acclimatizationDays: z.number().int().nonnegative().nullable(),
  }),

  /** 逐日海拔剖面。空数组 = 尚未核到 */
  /** 参考走法未与轨迹逐段配准，不参与位置推算。 */
  exampleItinerary: z.boolean().optional(),
  altitudeProfile: z.array(AltitudeDaySchema).default([]),

  /* ── C. 窗口期与封山 ────────────────────────────────────────── */
  season: z.object({
    bestMonths: z.array(MonthSchema).default([]),
    okMonths: z.array(MonthSchema).default([]),
    /** 封山 / 雪季 / 雨季不可行。冈仁波齐这类有官方开山日期的，这里必须有值 */
    closedMonths: z.array(MonthSchema).default([]),
    /** 如「雨季 7-8 月塌方，10 月中旬后垭口积雪」 */
    note: z.string().nullable(),
  }),

  /* ── D. 准入与许可 ⚠ 一票否决项 ─────────────────────────────── */

  permit: z.object({
    required: z.boolean().nullable(),
    /** 边防证 / 入藏函 / 进山证 / 保护区备案 */
    types: z.array(z.string()).default([]),
    /** 具体怎么办、去哪办、要多久。只写"需要边防证"没有用 */
    how: z.string().nullable(),
    guideRequired: GuideRequirementSchema.nullable(),
    horseRequired: z.boolean().nullable(),
    /**
     * 当前准入状态。null = 未核实。
     *
     * ⚠ 绝不要把 null 渲染成"正常开放" —— 那是这个产品里最危险的一类错误：
     * 把"我们不知道"显示成"没问题"。界面上 null 必须显示成「状态未核实」。
     */
    /**
     * 结构化的准入要求，一项一行。空数组 = 还没有结构化（退回显示 how 全文）。
     * 见 PermitRequirementSchema 上方注释：这是为了消除"信息墙"。
     */
    requirements: z.array(PermitRequirementSchema).default([]),
    itinerarySuspended: z.boolean().optional(), // 原行程停用，地区本身可能仍开放
    status: PermitStatusSchema.nullable(),
    /** 状态的依据：生效时间、预计恢复时间、公告出处。闭园状态会过期，这里要写清楚是什么时候的事 */
    statusNote: z.string().nullable(),
    /**
     * ★ v1.4 新增：**确定当前 `status` 的那一条来源**，必须等于 `sources[].url` 之一。
     *
     * 为什么必须结构化：
     *
     * `status` 是整个产品里最要紧也最易变的字段，而在此之前它**没有可审计的依据链**——
     * `statusNote` 是自由文本，提到多份公告，但读者/程序都无法回答
     * "这个「禁止进入」到底是哪份公告定的、那份公告多旧"。
     *
     * 允许 null：表示"我们说不清是哪一条定的"。**留空比填错好** ——
     * 填一个看起来合理的 URL，等于给读者一个假的核查入口，
     * 那比明确说"未关联依据"糟糕得多。
     *
     * 交叉校验见文件末尾的 `RouteSchema.superRefine`：必须命中 sources 里的 url。
     */
    statusSourceUrl: z.string().url().nullable().default(null),
    note: z.string().nullable(),
  }),

  /**
   * 时间约束（v1.3）。**可以为空数组** —— 空表示"我们没有这条线的时段数据"，
   * 由引擎渲染成「不确定」，而不是「没问题」。
   *
   * 这一节是「我 X 月 X 日出发能不能走」这个功能的数据基础。
   */
  windows: z.array(TimeWindowSchema).default([]),

  /**
   * 轨迹几何与地形剖面（v1.4）。
   *
   * ⚠ 给了默认值而不是必填：几何采集是**逐条逐步**进行的，
   * 采集到一半时先入库是完全正常的中间状态。
   * 默认值 `quality: "none"` 的语义是"没有几何数据"——
   * 这本来就是诚实答案，不是掩盖。
   */
  geometry: GeometrySchema.default({
    quality: "none",
    track: [],
    waypoints: [],
    elevation: [],
    attribution: null,
    osmIds: [],
    sources: [],
    note: null,
    terrain: null,
    lengthKm: null,
    rawLengthKm: null,
    profileKm: null,
    coverage: null,
    profileQuality: null,
    profileMaxAltM: null,
    profileConsistent: null,
    breaks: null,
  }),

  
/* ── E. 进山交通与起点住宿 ──────────────────────────────────── */
  access: z.object({
    nearestCity: z.string().nullable(),
    nearestAirport: z.string().nullable(),
    /** 从集散城市到登山口的车程（小时） */
    driveHoursFromCity: z.number().nonnegative().nullable(),
    selfDriveOk: z.boolean().nullable(),
    charterNeeded: z.boolean().nullable(),
    /**
     * 地面交通的具体说法（哪趟车、多久、多少钱、末班几点）。
     * 这是人工核过的文字，不是关键词拼装 —— 「有火车」和「有 18:40 的末班车」
     * 对行程安排是不同的信息。
     */
    note: z.string().nullable(),
    /**
     * 起点/终点附近标注过的可住点。
     *
     * 数据来自 OpenStreetMap 的 `tourism=*` 对象，**不是推荐榜单**：
     * 它回答的是「这个登山口附近有什么」，不回答「哪家好」。
     * 所以不排序、不打分、不写价格，只给名字、类型、距离和可核对的 OSM 链接。
     * 排序按距离 —— 唯一不带主观判断的排序依据。
     */
    lodging: z.array(LodgingSchema).default([]),
  }),

  /* ── F. 营地与补给 ──────────────────────────────────────────── */
  logistics: z.object({
    camps: z.array(CampSchema).default([]),
    resupplyPoints: z.string().nullable(),
    waterSources: z.string().nullable(),
    /** 能否轻装（马帮驮包 / 沿途客栈）。决定要背多少 */
    lightPackPossible: z.boolean().nullable(),
  }),

  /* ── G. 下撤与通讯 ──────────────────────────────────────────── */
  safety: z.object({
    escapeRoutes: z.array(z.string()).default([]),
    nearestHospital: z.string().nullable(),
    rescueNote: z.string().nullable(),
    /** 是否建议/必须带卫星通讯设备 */
    satelliteRequired: z.boolean().nullable(),
    signalCoverage: z.string().nullable(),
  }),

  /* ── H. 体验与装备 ──────────────────────────────────────────── */
  experience: z.object({
    highlights: z.array(z.string()).default([]),
    photographySpots: z.array(z.string()).default([]),
    gearEssential: z.array(z.string()).default([]),
    suitableFor: z.array(z.string()).default([]),
  }),

  /* ── I. 来源与可信度 ★ ──────────────────────────────────────── */
  provenance: z.object({
    /** 至少一条。空数组的路线不允许入库 */
    sources: z.array(SourceSchema).min(1, "至少需要一条来源，否则这条路线不可回溯"),
    /** 去过的人怎么说 */
    reviewSummary: z.string().nullable(),
    crowdLevel: CrowdLevelSchema.nullable(),
    crowdNote: z.string().nullable(),
    lastVerifiedAt: IsoDateSchema,
    /** 整体可信度 */
    confidence: ConfidenceSchema,
    /** 逐字段可信度覆盖：{ "provenance.crowdLevel": "low" } */
    fieldConfidence: z.record(z.string(), ConfidenceSchema).default({}),
    /** 标记为待核实，卡片上会显示 ⚑ */
    needsReview: z.boolean().default(false),
  }),

  /* ── J. 实景照片（独立采集，允许为空） ────────────────────── */
  /**
   * 由 `scripts/collect-photos.ts` 从 Wikimedia Commons 采集。
   * 空数组表示这条路线还没采到可用的实景图 —— 界面会不显示入口，
   * 而不是显示一个空画廊。
   */
  photos: z.array(PhotoSchema).default([]),
})
  /*
    ── 交叉校验：准入状态的依据必须真的在 sources 里 ──

    这是本 schema 里唯一一处跨字段约束，理由是它防的错特别隐蔽：
    `permit.statusSourceUrl` 如果指向一个 sources 里不存在的 URL，
    界面上就会出现一个**点不开的核查入口** —— 看起来有出处，实际是假的。
    那种"看起来可核查"比明确标注"未关联依据"更危险。

    同理，若 `status` 已经确定却完全没有关联依据，不报错（历史数据允许），
    但摄入报告会把它列为待补 —— 见 scripts/ingest.ts。
  */
  .superRefine((route, ctx) => {
    const url = route.permit.statusSourceUrl;
    if (url && !route.provenance.sources.some((s) => s.url === url)) {
      ctx.addIssue({
        code: "custom",
        path: ["permit", "statusSourceUrl"],
        message:
          `statusSourceUrl 指向的链接不在 provenance.sources 里（${url}）。` +
          `准入状态的依据必须是已收录的来源，否则界面会给出一个假的核查入口。`,
      });
    }
  });

export type Route = z.infer<typeof RouteSchema>;
export type AltitudeDay = z.infer<typeof AltitudeDaySchema>;
export type Camp = z.infer<typeof CampSchema>;
export type Photo = z.infer<typeof PhotoSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type RegionGroup = z.infer<typeof RegionGroupSchema>;
export type Confidence = z.infer<typeof ConfidenceSchema>;
export type CrowdLevel = z.infer<typeof CrowdLevelSchema>;
export type PermitStatus = z.infer<typeof PermitStatusSchema>;

/* ────────────────────────────  展示辅助  ──────────────────────────── */

const CROWD_LABEL_I18N: Record<Locale, Record<CrowdLevel, string>> = {
  zh: { none: "无人", few: "少", moderate: "中等", many: "多", packed: "爆满" },
  en: { none: "Empty", few: "Quiet", moderate: "Moderate", many: "Busy", packed: "Packed" },
};

export function crowdLabel(level: CrowdLevel, locale: Locale): string {
  return CROWD_LABEL_I18N[locale][level];
}

/** @deprecated 用 `crowdLabel(level, locale)`。 */
export const CROWD_LABEL: Record<CrowdLevel, string> = CROWD_LABEL_I18N.zh;

const CONFIDENCE_LABEL_I18N: Record<Locale, Record<Confidence, string>> = {
  zh: { high: "高", medium: "中", low: "低" },
  en: { high: "High", medium: "Medium", low: "Low" },
};

export function confidenceLabel(level: Confidence, locale: Locale): string {
  return CONFIDENCE_LABEL_I18N[locale][level];
}

/** @deprecated 用 `confidenceLabel(level, locale)`。 */
export const CONFIDENCE_LABEL: Record<Confidence, string> = CONFIDENCE_LABEL_I18N.zh;

type GuideRequirement = z.infer<typeof GuideRequirementSchema>;

const GUIDE_LABEL_I18N: Record<Locale, Record<GuideRequirement, string>> = {
  zh: { required: "强制向导", recommended: "建议向导", not_needed: "无需向导" },
  en: { required: "Guide required", recommended: "Guide recommended", not_needed: "No guide needed" },
};

export function guideLabel(value: GuideRequirement, locale: Locale): string {
  return GUIDE_LABEL_I18N[locale][value];
}

/** @deprecated 用 `guideLabel(value, locale)`。 */
export const GUIDE_LABEL: Record<GuideRequirement, string> = GUIDE_LABEL_I18N.zh;

const PERMIT_STATUS_LABEL_I18N: Record<Locale, Record<PermitStatus, string>> = {
  zh: {
    open: "正常开放",
    seasonal_closed: "季节性封山",
    temp_closed: "临时闭园",
    managed: "行政管控",
    forbidden: "禁止进入",
  },
  en: {
    open: "Open",
    seasonal_closed: "Seasonally closed",
    temp_closed: "Temporarily closed",
    managed: "Managed access",
    forbidden: "Entry prohibited",
  },
};

export function permitStatusLabel(status: PermitStatus, locale: Locale): string {
  return PERMIT_STATUS_LABEL_I18N[locale][status];
}

/** @deprecated 用 `permitStatusLabel(status, locale)`。 */
export const PERMIT_STATUS_LABEL: Record<PermitStatus, string> = PERMIT_STATUS_LABEL_I18N.zh;

/**
 * 状态的严重度，决定卡片上用哪种颜色。
 *
 * `temp_closed` 与 `forbidden` / `managed` 同级为 danger，而 `seasonal_closed`
 * 只是 warn —— 因为"挑对月份就能去"和"现在就是去不了"是两回事。
 * 把这两者用同一种红色表示，会让"季节性"这条线被无谓地劝退。
 *
 * `null` 单独一档 unknown：它既不是安全也不是危险，而是"我们不知道"。
 */
export function permitStatusSeverity(
  s: PermitStatus | null,
): "unknown" | "ok" | "warn" | "danger" {
  switch (s) {
    case null:
      return "unknown";
    case "open":
      return "ok";
    case "seasonal_closed":
      return "warn";
    default:
      return "danger";
  }
}

/** 除「正常开放」外，其余状态都值得在卡片上占用一级视觉位置 */
export function statusNeedsAttention(s: PermitStatus | null): boolean {
  return permitStatusSeverity(s) !== "ok";
}

/**
 * 一条路线的"硬门槛"标签。卡片上以 ⚠ 高亮显示，
 * 因为它决定的是"我能不能去"，而不是"我想不想去"。
 */
/**
 * 硬门槛标签（"这条线必须办什么"）。
 *
 * 两个来源：`permit.types` 是数据（已由 localizeRoute 翻好，原样透传），
 * 下面四条是**由布尔字段推导出的规则** —— 规则文案在代码里，所以必须本地化。
 */
export function hardGates(route: Route, locale: Locale = "zh"): string[] {
  const gates: string[] = [];
  const { permit } = route;
  if (permit.types.length > 0) gates.push(...permit.types);
  if (permit.required === true && permit.types.length === 0) {
    gates.push(locale === "zh" ? "需许可" : "Permit required");
  }
  if (permit.guideRequired === "required") {
    gates.push(locale === "zh" ? "需向导" : "Guide required");
  }
  if (permit.horseRequired === true) {
    gates.push(locale === "zh" ? "需马帮" : "Packhorse required");
  }
  if (route.safety.satelliteRequired === true) {
    gates.push(locale === "zh" ? "需卫星通讯" : "Satellite messenger required");
  }
  return gates;
}
