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
 * ⚠ 这里其实同时存在**三套里程**，必须显式换算，不能混用：
 *
 *   ① `cum[i]`         沿 400 点抽稀轨迹累计 —— 会系统性偏短（抽稀切掉折返）
 *   ② `elevation[].km` 沿**未抽稀的原始折线**累计 —— 采集时算的
 *   ③ 路线里程          逐日里程合计 —— 用户实际要走的路程，也是剖面 x 轴
 *
 * 三者比例并不相同。实测约翰缪尔步道：抽稀轨迹 258.2km / 原始折线 335.8km /
 * 路线 340km —— 如果拿 ②的公里数去查 ①的累计，剖面只会画到路线的 77%，
 * 而且不报错：曲线的右端被截断，KPI 写着 4,421m，剖面最高只到 3,715m。
 * 这种"两处数字对不上"的 bug 用户一眼能看出来，代码里却毫无痕迹。
 *
 * 所以下面每次查高程都做两次换算（路线 → 轨迹 → 原始折线），一步都不能省。
 */

export interface TrackPoint {
  lat: number;
  lon: number;
  /** 累计里程 km */
  dist: number;
  /** 地形高程 m。null = 该点没有 DEM 采样 */
  ele: number | null;
  /** 坡度 %（正=上坡）。由相邻采样点算得，null = 无法计算 */
  grade: number | null;
  /** 所属行程日。null = 无法归属（没有逐日里程，或超出总里程） */
  dayId: number | null;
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
 * 把轨迹点、高程采样、逐日里程合并成一条带标注的轨迹。
 *
 * 高程按里程就近取值 —— 不做插值。插值会在两个采样点之间"造"出
 * 一个不存在的高程，而这条线的采样本就稀疏，插出来的数字看着精确、其实没有依据。
 */
export function buildTrackProfile(geometry: Geometry, days: AltitudeDay[]): TrackPoint[] {
  const { track, elevation } = geometry;
  if (track.length === 0) return [];

  // 轨迹自身的累计里程
  const cum: number[] = [0];
  for (let i = 1; i < track.length; i++) {
    cum.push(cum[i - 1] + haversine(track[i - 1], track[i]));
  }
  const trackTotal = cum[cum.length - 1];

  /*
   * ⚠ 里程轴统一到**路线里程**，不是轨迹里程。
   *
   * 这两者经常差得很远，实测：
   *   亚丁大环线  轨迹 39.7km  逐日合计 74.2km
   *   雨崩       轨迹 32.5km  逐日合计 50.0km
   * 因为 osm_routed 是在已测绘山径上求解的，会抄近道；osm_waypoints 更是直线。
   *
   * 用轨迹里程当轴会同时坏两件事：
   *   ① 剖面的 x 轴到 39.7km 就结束，而 KPI 卡上写着 74.2km ——
   *      同一屏出现两个"总里程"
   *   ② 逐日累计里程累加到 74km 时轨迹只有 39.7km，
   *      `pointAtKm` 把**后面的营地和按天高亮全夹到轨迹末端**
   *
   * 所以按比例把轨迹里程映射到路线里程：轴的读数以用户实际要走的路程为准，
   * 轨迹的形状按比例拉伸。几何本身的不确定性已经由 quality 标注了。
   *
   * 路线里程缺失时（没有逐日数据）退回轨迹里程 —— 不猜。
   */
  const routeTotal = days.reduce((n, d) => n + (d.distanceKm ?? 0), 0);
  const scale =
    routeTotal > 0 && trackTotal > 0 ? routeTotal / trackTotal : 1;

  // 逐日里程区间（累加得到每日的起止公里数）
  const dayRanges: { day: number; from: number; to: number }[] = [];
  let acc = 0;
  for (const d of days) {
    if (d.distanceKm === null) continue;
    dayRanges.push({ day: d.day, from: acc, to: acc + d.distanceKm });
    acc += d.distanceKm;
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
   * ⚠ 必须先把路线里程换回轨迹里程再查 —— `elevation[].km` 是 DEM 采样时
   * 按轨迹算出来的，和我们现在的里程轴差一个 scale。
   * 不换算的话，整条高程曲线会相对里程轴错位。
   */
  /*
   * `elevation[].km` 的终点是**原始折线**的总长，和抽稀后的轨迹总长不是一回事。
   * 两者比值见上：约翰缪尔 1.30、GR20 1.23、仙境步道 1.25。
   * 不换算就等于把整条高程曲线挤进前 `trackTotal/elevTotal` 那段轴上。
   */
  const elevTotal = elevation.length > 0 ? elevation[elevation.length - 1].km : 0;
  const elevScale = elevTotal > 0 && trackTotal > 0 ? elevTotal / trackTotal : 1;

  const eleAt = (routeKm: number): number | null => {
    if (elevation.length === 0) return null;
    const trackKm = (scale > 0 ? routeKm / scale : routeKm) * elevScale;
    let best = elevation[0];
    let bd = Infinity;
    for (const e of elevation) {
      const d = Math.abs(e.km - trackKm);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best.altM;
  };

  const out: TrackPoint[] = track.map(([lat, lon], i) => {
    const dist = cum[i] * scale;
    return { lat, lon, dist, ele: null, grade: null, dayId: dayOf(dist) };
  });

  // 高程按里程就近赋值
  for (const p of out) p.ele = eleAt(p.dist);

  /*
   * 坡度：高差 / 水平距离。
   *
   * 分母用的是**路线里程**（已按比例拉伸），所以算出来的是"这条线实际要走
   * 74km 时的平均坡度"，而不是"求解出的 40km 短路径上的坡度" —— 后者会
   * 把坡度高估近一倍。用户爬的是真实路程，坡度就该按真实路程算。
   *
   * 跨度太小时不计算：分母趋零会把坡度算成天文数字。
   */
  for (let i = 0; i < out.length; i++) {
    const j = Math.min(i + 1, out.length - 1);
    const dDist = out[j].dist - out[i].dist;
    if (dDist < 0.05 || out[i].ele === null || out[j].ele === null) continue;
    const dEle = out[j].ele! - out[i].ele!;
    out[i].grade = (dEle / (dDist * 1000)) * 100;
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
    const note = dayOfPeak?.note ?? "";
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
  const seg = profile[hi].dist - profile[lo].dist;
  const t = seg > 0 ? (k - profile[lo].dist) / seg : 0;
  const a = profile[lo];
  const b = profile[hi];
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    dist: k,
    ele: a.ele,
    grade: a.grade,
    dayId: a.dayId,
  };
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

export const SLOPE_COLOR: Record<SlopeBand, string> = {
  flat: "#94a3b8",
  gentle: "#059669",
  steep: "#d97706",
  very_steep: "#dc2626",
};

export const SLOPE_LABEL: Record<SlopeBand, string> = {
  flat: "平缓 <5%",
  gentle: "缓坡 5–12%",
  steep: "陡坡 12–25%",
  very_steep: "极陡 >25%",
};
