import type { Locale } from "@/i18n/config";
import { slopeColors } from "@/lib/palette";
import type { AltitudeDay, Geometry, Waypoint } from "@/lib/schema";

/**
 * 轨迹几何计算
 * ============
 *
 * 产品规范 §3.1 要求地图轨迹带上 `[lat, lng, ele, dist, day_id]` ——
 * 也就是说每个轨迹点都要知道自己在**第几公里、第几天、多高、坡度多少**。
 *
 * 这四样东西原本分散在三处：`geometry.track` 有坐标、`geometry.elevation` 有高程、
 * `altitudeProfile` 有逐日里程、`waypoints` 有具名点位。地图和剖面要联动，
 * 就必须先把它们**对齐到同一条里程轴上**。这个文件只干这一件事。
 *
 * ⚠ v2.1 起「同一条里程轴」有了明确含义：**轴 = `intensity.distanceKm`
 * （官方/声明里程）**，取不到时退回 `geometry.profileKm`、逐日合计、最后是
 * 轨迹弦长。选官方里程当轴，是因为它就是页面上那个大数字，也是用户心里的
 * "这条线多长"；剖面、地图游标、逐日高亮全部按它读，三者才不会各说各话。
 *
 * 数据侧已经把 `elevation[].km` 等比缩放到 `geometry.profileKm` 这条轴上
 * （见 `scripts/normalize-geometry.ts`），所以查高程不再需要"轨迹→原始折线"
 * 的二段换算 —— 但**旧数据可能没缩放过**，因此这里仍按 `profileKm` 与轴的
 * 比值兜一次底，代价只有一次乘法。
 */

// i18n-allow-bilingual：本文件的中文只出现在「解析中文数据」的正则里（垭口名提取），不是界面文案；
// 坡度图例走 slopeLabel(band, locale)。


export interface TrackPoint {
  lat: number;
  lon: number;
  /** 累计里程 km（已映射到路线里程轴） */
  dist: number;
  /** 地形高程 m。null = 该点没有 DEM 采样 */
  ele: number | null;
  /** 坡度 %（正=上坡）。由相邻采样点算得，null = 无法计算 */
  grade: number | null;
  /** 所属行程日。null = 无法归属（没有逐日里程，或超出总里程） */
  dayId: number | null;
  /**
   * true = 这个点是折线的**新一段起点**：它与上一个点之间的跨度不是路
   * （OSM 分片顺序错乱，见 schema 的 `geometry.breaks`）。
   * 地图必须在此断开，不能把两点连成一条直线。
   */
  breakBefore: boolean;
}

export interface Milestone {
  name: string;
  kind: Waypoint["kind"] | "start" | "end";
  dist: number;
  ele: number | null;
  /** 距轨迹的偏离距离 km。> 3 说明它在"顺路之外" */
  offTrackKm: number;
  dayId: number | null;
}

const R = 6371;

export function haversine(a: [number, number], b: [number, number]): number {
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 一条路线该用多长的里程轴。
 *
 * 优先级：官方声明里程 → 剖面轴（数据侧写好的）→ 逐日合计 → 轨迹弦长。
 * 与 `buildTrackProfile` 内部完全同一套规则，UI 上要显示"共多少公里"时
 * 请用这个函数，不要各自再推一遍。
 */
export function routeAxisKm(
  geometry: Geometry,
  days: AltitudeDay[] = [],
  distanceKm: number | null = null,
): number {
  if (distanceKm !== null && distanceKm > 0) return distanceKm;
  if (geometry.profileKm !== null && geometry.profileKm > 0) return geometry.profileKm;
  const daySum = days.reduce((n, d) => n + (d.distanceKm ?? 0), 0);
  if (daySum > 0) return daySum;
  return geometry.lengthKm ?? 0;
}

/**
 * 把轨迹点、高程采样、逐日里程合并成一条带标注的轨迹。
 *
 * 高程按里程就近取值 —— 不做插值。插值会在两个采样点之间"造"出
 * 一个不存在的高程，而这条线的采样本就稀疏，插出来的数字看着精确、其实没有依据。
 */
export function buildTrackProfile(
  geometry: Geometry,
  days: AltitudeDay[],
  /** 官方声明里程。传进来就用它当轴；不传则按 routeAxisKm 的退路走 */
  distanceKm: number | null = null,
): TrackPoint[] {
  const { track, elevation } = geometry;
  if (track.length === 0) return [];

  /*
   * 轨迹自身的累计里程 —— **跳过断点**。
   *
   * 断点那一段不是路（GR11 有 432km 的拼接跳跃），算进累计里程会让弦长
   * 凭空多出几百公里，比官方里程还长，比例缩放就全错了。
   */
  const breakSet = new Set(geometry.breaks ?? []);
  const measured = geometry.trackKm;
  const cum: number[] = [0];
  for (let i = 1; i < track.length; i++) {
    const step = breakSet.has(i) ? 0 : measured
      ? measured[i] - measured[i - 1] : haversine(track[i - 1], track[i]);
    cum.push(cum[i - 1] + step);
  }
  const trackTotal = cum[cum.length - 1];

  /*
   * ⚠ 里程轴统一到**路线里程**，不是轨迹里程。
   *
   * 这两者经常差得很远，实测：GR10 官方 926km、400 点轨迹弦长只有 629km；
   * 亚丁大环线 逐日 74km、轨迹 40km。轨迹被抽稀过，弦长必然偏短。
   *
   * 用轨迹里程当轴会同时坏三件事：
   *   ① 剖面的 x 轴提前结束，而 KPI 卡上写着另一个"总里程"
   *   ② 逐日累计里程跑到轨迹末端之外，营地与按天高亮全被夹到末点
   *   ③ 地图游标与剖面读数对不上（质检报告 §1.2 的 27 条就是这件事）
   *
   * 所以按比例把轨迹里程映射到路线里程：轴的读数以用户实际要走的路程为准，
   * 轨迹的形状按比例拉伸。几何本身的不确定性由 quality / profileQuality 标注。
   */
  const axisKm = routeAxisKm(geometry, days, distanceKm);
  const scale = axisKm > 0 && trackTotal > 0 ? axisKm / trackTotal : 1;

  // 逐日里程区间（累加得到每日的起止公里数）
  const dayRanges: { day: number; from: number; to: number }[] = [];
  let acc = 0;
  for (const d of days) {
    if (d.distanceKm === null) continue;
    dayRanges.push({ day: d.day, from: acc, to: acc + d.distanceKm });
    acc += d.distanceKm;
  }

  /*
   * 逐日区间也要缩放到同一根轴上：数据里逐日里程合计（如 183.6km）
   * 与官方里程（200km）本来就可能不等，不缩放的话最后一天会提前结束。
   * 缩放是等比的，日与日的相对长度不变。
   */
  if (acc > 0 && axisKm > 0 && Math.abs(axisKm - acc) > 0.05) {
    const k = axisKm / acc;
    for (const r of dayRanges) {
      r.from *= k;
      r.to *= k;
    }
  }

  /*
   * ⚠ 区间比较同样要带容差。
   *
   * `km` 和 `r.to` 都是算出来的浮点。少了容差，"某天的最后一个点"
   * 可能落到区间外、被判成 null —— 那一天在地图上就会缺一小截高亮。
   * 这类丢失不会报错，只会静默少一点东西。
   */
  const dayOf = (km: number): number | null => {
    const EPS = 1e-6;
    for (const r of dayRanges) if (km >= r.from - EPS && km <= r.to + EPS) return r.day;
    return null;
  };

  /**
   * 取某个**路线里程**处的地形高程。
   *
   * `elevation[].km` 的终点是 `geometry.profileKm`（数据侧归一化后应等于轴长）。
   * 若两者不等（旧数据未归一化），按比值把读数映射过去，整条曲线不会错位。
   */
  const elevTotal = elevation.length > 0 ? elevation[elevation.length - 1].km : 0;
  const elevScale = elevTotal > 0 && axisKm > 0 ? elevTotal / axisKm : 1;

  const eleAt = (routeKm: number): number | null => {
    if (elevation.length === 0) return null;
    const elevKm = routeKm * elevScale;
    let best = elevation[0];
    let bd = Infinity;
    for (const e of elevation) {
      const d = Math.abs(e.km - elevKm);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best.altM;
  };

  const out: TrackPoint[] = track.map(([lat, lon], i) => {
    const dist = cum[i] * scale;
    return {
      lat,
      lon,
      dist,
      ele: null,
      grade: null,
      dayId: dayOf(dist),
      breakBefore: breakSet.has(i),
    };
  });

  // 高程按里程就近赋值
  for (const p of out) p.ele = eleAt(p.dist);

  // 用海拔采样点之间的距离计算坡度。不能把全部高差归到相邻的两个地图点。
  if (geometry.profileQuality !== "surveyed" || breakSet.size || !elevTotal) return out;
  // 原始里程有时只保留一位小数。同一位置的多个读数只在估算坡度时取均值。
  const samples: { km: number; altM: number; count: number }[] = [];
  for (const { km, altM } of elevation) {
    const last = samples.at(-1);
    if (last && last.km === km) {
      last.count++;
      last.altM += (altM - last.altM) / last.count;
    } else {
      samples.push({ km, altM, count: 1 });
    }
  }
  let right = 1;
  for (let i = 0; i + 1 < out.length; i++) {
    const start = out[i].dist * elevScale;
    const end = out[i + 1].dist * elevScale;
    if (end <= start) continue;
    while (right < samples.length && samples[right].km <= start) right++;
    let rise = 0;
    let covered = 0;
    for (let j = right; j < samples.length && samples[j - 1].km < end; j++) {
      const a = samples[j - 1], b = samples[j];
      const span = b.km - a.km;
      if (span < 0.05) continue;
      const overlap = Math.min(end, b.km) - Math.max(start, a.km);
      rise += (b.altM - a.altM) * overlap / span;
      covered += overlap;
    }
    if (covered > 0 && covered >= end - start - 1e-9) out[i].grade = rise * elevScale / (covered * 10);
  }

  return out;
}

/**
 * 里程碑
 * ======
 *
 * 规范 §3.1 要求剖面上标注 `塔钦 0km`、`止热寺 20km`、`卓玛拉垭口 5,630m 30km`。
 *
 * ── 为什么不只用 OSM 点位 ──
 *
 * 最初只拿 `geometry.waypoints` 当里程碑，结果**5 条 OSM 关系路线一个标注都没有** ——
 * 采集脚本原先只在"没有测绘轨迹"时才去取具名点，因为它把点位当成轨迹的替代品。
 * 但点位和轨迹是两件独立的事：轨迹是线，点位是**里程碑**。
 *
 * 而且 OSM 里的具名点并不总是我们要的那几个 —— 外转经路上最重要的是
 * 「说拉垭口」「甲兴」，这些未必被测绘标注。
 *
 * 所以改成**从我们自己的数据里取**，三路合并：
 *
 *   ① 逐日营地  来自 `altitudeProfile.campName` + `campAltM` —— 这些名字是从
 *               官方公告和游记里核实过的，海拔也是核实过的
 *   ② 全线最高点 在轨迹上按 DEM 高程取极值定位 —— 翻垭口那天最关键的一个点
 *   ③ OSM 具名点 前面两者覆盖不到的真实点位（如蛇湖垭口），作为补充
 *
 * 三路都用 mark 标出来源，图上可以区分"核实的营地"与"测绘的点位"。
 */
export type MilestoneSource = "camp" | "highpoint" | "osm";

export interface Milestone {
  name: string;
  kind: Waypoint["kind"] | "camp" | "pass";
  dist: number;
  ele: number | null;
  /** 距轨迹的偏离距离 km。> 3 说明它在"顺路之外" */
  offTrackKm: number;
  dayId: number | null;
  source: MilestoneSource;
}

/**
 * 从自由文本里抠出来的山口名要洗一遍。
 *
 * 中文没有词边界，`([\u4e00-\u9fa5]{2,6}(?:垭口|山口))` 会把前面的动词和
 * 状语一起吞进来 —— 实测抠出了「程最高点说拉垭口」「越长海垭口」「接近普金垭口」
 * 这种带前缀的结果。地名本身是 2-4 个字，前缀是噪声。
 *
 * 这里只剥离**已观察到的**前缀，不做通用分词 —— 通用分词会误伤
 * 「长海」「道拐」这类以常用字开头的真地名。
 */
const PASS_PREFIX = /^(全程最高点|程最高点|最高点|接近|经过|越过|翻越|翻|越|过)/;

function cleanPassName(raw: string): string {
  let s = raw;
  for (let i = 0; i < 5; i++) {
    const next = s.replace(PASS_PREFIX, "");
    if (next === s || next.length < 3) break;
    s = next;
  }
  return s;
}

export function buildMilestones(
  waypoints: Waypoint[],
  profile: TrackPoint[],
  days: AltitudeDay[] = [],
): Milestone[] {
  if (profile.length === 0) return [];
  const total = profile[profile.length - 1].dist;

  const out: Milestone[] = [];

  /* ① 逐日营地：一天结束时所在的位置 */
  let acc = 0;
  for (const d of days) {
    if (d.distanceKm === null) continue;
    acc += d.distanceKm;
    // 最后一天的营地就是终点，不重复标
    if (acc >= total - 0.5 || !d.campName) continue;
    const p = pointAtKm(profile, acc);
    out.push({
      name: d.campName.replace(/（.*?）|\/.*$/g, "").slice(0, 12),
      kind: "camp",
      dist: acc,
      ele: d.campAltM ?? p?.ele ?? null,
      offTrackKm: 0,
      dayId: d.day,
      source: "camp",
    });
  }

  /* ② 全线最高点：在轨迹上按 DEM 高程取极值 —— 那就是翻垭口的位置 */
  let hi = profile[0];
  for (const p of profile) if ((p.ele ?? -1) > (hi.ele ?? -1)) hi = p;
  if (hi.ele !== null) {
    /*
     * 给最高点找名字。
     *
     * 名字只能从**当日 note 里已经写明的**垭口/山口取 —— 取不到就退回
     * 「全线最高 XXXXm」，绝不自己编一个名字。
     * 冈仁波齐的 note 里写着「翻卓玛拉山口(5,630m)」，所以能取到；
     * 取不到的路线就老实写海拔。
     *
     * 优先匹配「翻X山口」这种带动作的写法 —— 它比裸露的地名更确定是这个点。
     */
    const dayOfPeak = days.find((d) => d.day === hi.dayId);
    const note = (dayOfPeak?.note ?? "").replace(/登山口/g, " ");
    const rawName =
      note.match(/翻([\u4e00-\u9fa5]{2,8}(?:垭口|山口|达坂))/)?.[1] ??
      note.match(/([\u4e00-\u9fa5]{2,8}(?:垭口|山口|达坂))/)?.[1] ??
      null;
    const named = rawName ? cleanPassName(rawName) : null;
    /*
     * 取不到名字就**不建里程碑**。
     *
     * 最高点在曲线上本来就有一个标记点标着海拔（剖面组件里画的），
     * 再建一个叫"全线最高 XXXXm"的里程碑，两者永远落在同一位置 ——
     * 一处显示两遍同一个数字。要么有名字，要么交给那个标记点。
     */
    if (named) {
      out.push({
        name: named,
        kind: "pass",
        dist: hi.dist,
        ele: hi.ele,
        offTrackKm: 0,
        dayId: hi.dayId,
        source: "highpoint",
      });
    }
  }

  /* ③ OSM 具名点：作为补充。离轨迹太远的不画在剖面上（会误导位置） */
  for (const w of waypoints) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < profile.length; i++) {
      const d = haversine([profile[i].lat, profile[i].lon], [w.lat, w.lon]);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestD > 5) continue;
    const p = profile[bestIdx];
    // 与已有里程碑离得太近就跳过，免得剖面上标签叠在一起
    if (out.some((m) => Math.abs(m.dist - p.dist) < total * 0.04)) continue;
    out.push({
      name: w.name.replace(/[（(].*?[)）]/g, "").slice(0, 12),
      kind: w.kind,
      dist: p.dist,
      ele: p.ele ?? w.altitudeM,
      offTrackKm: bestD,
      dayId: p.dayId,
      source: "osm",
    });
  }

  return out.sort((a, b) => a.dist - b.dist);
}

/** 里程 → 轨迹点（线性插值坐标，高程取最近点） */
export function pointAtKm(profile: TrackPoint[], km: number): TrackPoint | null {
  if (profile.length === 0) return null;
  const total = profile[profile.length - 1].dist;
  const k = Math.max(0, Math.min(km, total));

  let lo = 0;
  let hi = profile.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (profile[mid].dist <= k) lo = mid;
    else hi = mid;
  }
  if (k === total) return profile[profile.length - 1];
  if (profile[hi].breakBefore) return profile[lo];
  const seg = profile[hi].dist - profile[lo].dist;
  const t = seg > 0 ? (k - profile[lo].dist) / seg : 0;
  const a = profile[lo];
  const b = profile[hi];
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    dist: k,
    ele: t < 0.5 ? a.ele : b.ele,
    grade: a.grade,
    dayId: a.dayId,
    breakBefore: false,
  };
}

/**
 * 把轨迹按断点切成若干段。
 *
 * 地图必须**分段绘制**：断点两边不是连着走的两步，而是一段缺失的路。
 * 画成实线等于替数据编了一条不存在的路（GR11 那条会横穿法国南部）。
 */
export function trackSegments(profile: TrackPoint[]): TrackPoint[][] {
  if (profile.length === 0) return [];
  const segs: TrackPoint[][] = [];
  let cur: TrackPoint[] = [];
  for (const p of profile) {
    if (p.breakBefore && cur.length > 0) {
      segs.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length > 0) segs.push(cur);
  return segs;
}

/** 某段里程内的轨迹点，用于高亮某一天 */
export function sliceByKm(profile: TrackPoint[], from: number, to: number): TrackPoint[] {
  return profile.filter((p) => p.dist >= from && p.dist <= to);
}

/** 坡度分级。用来给剖面刷"陡坡热力"色，不是难度评级 */
export type SlopeBand = "flat" | "gentle" | "steep" | "very_steep";

export function slopeBand(grade: number | null): SlopeBand {
  if (grade === null) return "flat";
  const g = Math.abs(grade);
  if (g < 5) return "flat";
  if (g < 12) return "gentle";
  if (g < 25) return "steep";
  return "very_steep";
}

/* 坡度色带只留 4 档（质检报告 §2.6：图上 6 色、图例 4 档，读者对不上），
   颜色一律取 palette 里的语义常量 —— 这里以前是裸 hex，属于 JS 侧第二套色系。 */
export const SLOPE_COLOR: Record<SlopeBand, string> = {
  flat: slopeColors.flat,
  gentle: slopeColors.gentle,
  steep: slopeColors.steep,
  very_steep: slopeColors.verySteep,
};

const SLOPE_LABEL_I18N: Record<Locale, Record<SlopeBand, string>> = {
  zh: {
    flat: "平缓 <5%",
    gentle: "缓坡 5–12%",
    steep: "陡坡 12–25%",
    very_steep: "极陡 >25%",
  },
  en: {
    flat: "Flat <5%",
    gentle: "Gentle 5–12%",
    steep: "Steep 12–25%",
    very_steep: "Very steep >25%",
  },
};

export function slopeLabel(band: SlopeBand, locale: Locale): string {
  return SLOPE_LABEL_I18N[locale][band];
}

/** @deprecated 用 `slopeLabel(band, locale)`。 */
export const SLOPE_LABEL: Record<SlopeBand, string> = SLOPE_LABEL_I18N.zh;
