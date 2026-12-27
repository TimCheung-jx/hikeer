/**
 * 几何指标派生
 * ============
 *
 * `data/routes/*.json` 里只存**原始事实**：轨迹点、高程采样、官方声明里程。
 * 这一层把它们派生成页面和 CI 都要用的几个结论值，写进 `data/hikeer.db` 的 doc 列
 * （JSON 文件本身不被改写 —— 它仍是唯一权威数据源，可以 diff、可以 review）。
 *
 * 为什么必须有这一层
 * ------------------
 * 质检报告（2026-11-24）里的四类问题，根子是同一件事：**三套里程没有统一口径**。
 *
 *   ① `geometry.track`        按里程等距抽稀到 400 点的折线 —— 弦长必然偏短
 *                             （GR10 官方 926km / 轨迹弦长 629km，−32%）
 *   ② `geometry.elevation`    沿**未抽稀**原始折线累计的里程
 *   ③ `intensity.distanceKm`  官方/声明里程，也是用户看到的那个大数字
 *
 * 三者不同源，于是同一屏能出现三个"总里程"。修法不是把数字改一致（那是编数据），
 * 而是**把口径显式化**：
 *
 *   · 剖面 x 轴的终点固定成 `profileKm`（优先官方里程），
 *     高程采样按比例缩放过去 —— 这样剖面与地图游标读的是同一根轴（报告 §1.2）
 *   · `lengthKm`（图示轨迹弦长）与 `rawLengthKm`（原始折线长度）都保留下来，
 *     谁也没被抹掉；差值就是"图上线有多长"与"实际要走多远"的差
 *   · `coverage` = 原始折线长度 / 官方里程 —— 小于 1 就是在说"这条几何只覆盖了一段"
 *   · `profileQuality` 把"这份剖面能不能当地形事实"变成一个可标注的等级
 *
 * 等级怎么定（都能用数据回答，不需要人判断）：
 *
 *   surveyed   可信来源采的几何（osm_relation / osm_routed / official_gis），
 *              覆盖率 ≥ 85%，高程点 ≥ 20 个，且剖面峰与官方最高海拔相差 ≤ 80m
 *   schematic  其余 —— 能画个形状，但不能宣称"地形最高点是 X"
 *   none       高程点 < 4 个，连形状都不可信
 *
 * 80m 的容差不是随手取的：DEM 采样点密度有限，峰顶往往正好落在两个采样点之间；
 * 实测约翰缪尔步道 4,421m 官方 vs 4,355m 剖面（差 66m）是同一座山，而 TMB
 * 2,600m vs 1,602m 是"官方值 vs 直线连线的地形"，必须区分开。
 */

import type { Geometry, ProfileQuality, Route } from "./schema";

/** 剖面峰与官方最高海拔的容差（米）。见文件头注释。 */
export const PROFILE_ALT_TOLERANCE_M = 80;

/** "几何基本覆盖了整条路线"的覆盖率下限。 */
export const COVERAGE_SURVEYED = 0.85;
/** 低于此覆盖率时不将逐日记录定位到整条轨迹。 */
export const COVERAGE_FLOOR = 0.5;

/** 高程点少于此数，剖面连形状都不可信。 */
export const MIN_ELEVATION_POINTS = 4;

/** 高程点达到此数，剖面才能在覆盖率足够时被判为 surveyed。 */
export const SURVEYED_MIN_ELEVATION_POINTS = 20;

/** 可信几何来源。与 `scripts/derive-metrics.ts` 的 TRUSTED 保持一致。 */
const TRUSTED_GEOMETRY = new Set(["osm_relation", "osm_routed", "official_gis"]);

const R = 6371;

/** 两点球面距离（km）。与 `trackmath.haversine` 同一公式，刻意重复一份。 */
function haversine(a: [number, number], b: [number, number]): number {
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 断点判据：相邻两点间距超过 `max(BREAK_FLOOR_KM, BREAK_MEDIAN_FACTOR × 中位间距)`。
 *
 * 为什么用相对判据而不是"绝对 ≤2km"：轨迹被等距抽稀到 400 点后，**正常**相邻间距
 * 本身就随路线总长变化 —— 2574km 的 Via Alpina 中位间距 5.3km，拿 2km 当阈值
 * 会把整条线判成断的（57 条全报警），断言就失去意义。相对判据只在"某一段突然
 * 比它自己的常态大好几倍"时才响，正好是拼接顺序错误的样子。
 */
export const BREAK_FLOOR_KM = 10;
export const BREAK_MEDIAN_FACTOR = 3;

/**
 * 找出折线里的拼接断点，返回**断点后一个点的下标**。
 *
 * 实测命中的三条（2026-11-25）：GR11 第 256 点 432km（西端一步跳到地中海）、
 * Via Alpina 尾部 269/161/127km、西南海岸步道第 175 点 61km。它们是 OSM
 * 关系分片顺序错乱留下的痕迹，不是路。
 */
export function findBreaks(track: [number, number][]): number[] {
  if (track.length < 3) return [];
  const gaps: number[] = [];
  for (let i = 1; i < track.length; i++) gaps.push(haversine(track[i - 1], track[i]));
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const limit = Math.max(BREAK_FLOOR_KM, BREAK_MEDIAN_FACTOR * median);

  const breaks: number[] = [];
  for (let i = 0; i < gaps.length; i++) if (gaps[i] > limit) breaks.push(i + 1);
  return breaks;
}

/**
 * 折线弦长（km），**跳过断点**。
 *
 * 断点那一段不是路：把它算进里程只会凭空多出几百公里（GR11 会从 588km
 * 变成 1020km，比官方 803.9km 还长）。少于两个点返回 null。
 */
export function polylineLengthKm(
  track: [number, number][],
  breaks: number[] = [],
): number | null {
  if (track.length < 2) return null;
  const skip = new Set(breaks);
  let sum = 0;
  for (let i = 1; i < track.length; i++) {
    if (skip.has(i)) continue;
    sum += haversine(track[i - 1], track[i]);
  }
  return sum;
}

/**
 * 从原始几何派生出页面/CI 需要的结论值。
 *
 * 幂等：对已经派生过的几何再调用一次不会把高程轴再缩放一遍
 * （靠 `rawLengthKm` 与高程终点是否已经相等来判断）。
 */
export function deriveGeometryMetrics(geometry: Geometry, intensity: Route["intensity"]): Geometry {
  /*
   * 断点先算：弦长要跳过它们，UI 也要拿它把折线拆成多段画。
   *
   * 只对**可信几何**做断点切分。示意几何（osm_waypoints）本身就是"点位连线"，
   * 点与点之间留几公里直线是它的构造方式（TMB 318 点、最大间距 19km），
   * 不是拼接错误；把它切成碎片反而比一条示意线更令人误解。
   */
  const detected = TRUSTED_GEOMETRY.has(geometry.quality) ? findBreaks(geometry.track) : [];
  // 人工标记的断点也适用于点位示意，不能被自动检测覆盖。
  const declared = (geometry.breaks ?? []).filter(i => i > 0 && i < geometry.track.length);
  const breaks = [...new Set([...declared, ...detected])].sort((a, b) => a - b);
  const breakList = breaks.length > 0 ? breaks : null;
  const lengthKm = polylineLengthKm(geometry.track, breaks);

  const elevTotalKm =
    geometry.elevation.length > 0 ? geometry.elevation[geometry.elevation.length - 1].km : null;

  /*
   * 原始折线长度：优先用分段累计里程，缺失时用高程采样的终点里程 —— 它是沿着**未抽稀**的原始折线
   * 累计出来的，正是"实际采集到的路有多长"。没有高程采样时退回弦长。
   */
  const rawLengthKm = geometry.trackKm?.at(-1) ?? (elevTotalKm !== null && elevTotalKm > 0 ? elevTotalKm : lengthKm);

  const distanceKm =
    intensity.distanceKm !== null && intensity.distanceKm > 0 ? intensity.distanceKm : null;

  /*
   * 剖面轴长：优先官方里程。没有官方里程时才用自己的几何长度 ——
   * 那时剖面轴与图示轨迹本来是同一个东西，不存在"两把尺子"。
   */
  const profileKm = distanceKm ?? rawLengthKm;

  const coverage =
    distanceKm !== null && rawLengthKm !== null
      ? rawLengthKm / distanceKm
      : null;

  const profileMaxAltM =
    geometry.elevation.length > 0
      ? geometry.elevation.reduce((m, e) => Math.max(m, e.altM), -Infinity)
      : null;

  const officialMaxAltM = intensity.maxAltitudeM;

  const profileConsistent =
    profileMaxAltM !== null && officialMaxAltM !== null
      ? Math.abs(profileMaxAltM - officialMaxAltM) <= PROFILE_ALT_TOLERANCE_M
      : null;

  let profileQuality: ProfileQuality;
  if (geometry.elevation.length < MIN_ELEVATION_POINTS || profileKm === null || profileKm <= 0) {
    profileQuality = "none";
  } else if (
    breaks.length === 0 &&
    TRUSTED_GEOMETRY.has(geometry.quality) &&
    new Set(geometry.elevation.map(e => e.km)).size >= SURVEYED_MIN_ELEVATION_POINTS &&
    coverage !== null &&
    coverage >= COVERAGE_SURVEYED &&
    profileConsistent !== false
  ) {
    profileQuality = "surveyed";
  } else {
    profileQuality = "schematic";
  }

  /*
   * 把高程采样的 km 轴等比缩放到 profileKm。
   *
   * 这一步就是报告 §1.2 的修法：数据采集时高程沿原始折线累计（GR20 到 183.6km），
   * 而官方里程是 200km；不缩放的话剖面在 183.6km 处就结束，右边空出一截，
   * 地图游标走到 190km 时剖面已经没东西可读。
   *
   * 缩放是等比映射，曲线形状不变、每点的高程值不变，只是横坐标换了刻度。
   */
  let elevation = geometry.elevation;
  const alreadyScaled =
    geometry.rawLengthKm !== null &&
    elevTotalKm !== null &&
    Math.abs(elevTotalKm - geometry.rawLengthKm) > 0.01;

  if (
    !alreadyScaled &&
    elevTotalKm !== null &&
    elevTotalKm > 0 &&
    profileKm !== null &&
    profileKm > 0 &&
    Math.abs(profileKm - elevTotalKm) > 0.01
  ) {
    const k = profileKm / elevTotalKm;
    elevation = geometry.elevation.map((e) => ({ km: e.km * k, altM: e.altM }));
  }

  return {
    ...geometry,
    elevation,
    lengthKm,
    rawLengthKm,
    profileKm,
    coverage,
    profileQuality,
    profileMaxAltM,
    profileConsistent,
    breaks: breakList,
  };
}
