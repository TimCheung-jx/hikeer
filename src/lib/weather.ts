import type { Route } from "@/lib/schema";
import type { WeatherDay } from "@/components/WeatherStrip";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";

/**
 * 多海拔天气与风险推算
 * ====================
 *
 * 问题：Open-Meteo 只给**一个高度**的预报（通常是登山口的地形海拔）。
 * 但高原徒步真正致命的不是登山口的天气，是**垭口的天气** ——
 * 沟口下雨、垭口下雪是常态，同一天可以差 10℃ 以上。
 *
 * 做法：拿登山口的预报，按**标准大气环境递减率**（−6.5℃/1000m）外推到
 * 营地与垭口高度。
 *
 * ⚠ **这是推算，不是预报。** 真实山地的气温直减率受逆温、坡向、云量影响，
 * 可能显著偏离 6.5℃/km。所以界面上必须把"哪个是实测、哪个是推算"分清楚 ——
 * 把推算值当预报用，会让人对垭口温度做出错误判断。
 */

/**
 * 大气环境递减率：每升高 1000m 降温 6℃（即规范 §3.5 的 -0.6℃/100m）。
 *
 * 干绝热率约 10℃/km、湿绝热率约 5-6℃/km，山地常用 6-6.5。
 * 这里取规范指定的 0.6 —— 对高原这种偏干燥的环境，它比 0.65 略保守一点点，
 * 而保守的方向是对的：把垭口估得暖一些会让人少带衣服。
 */
export const LAPSE_RATE_PER_KM = 6.0;

/**
 * 高度层、指标名与指标结论的文案。
 *
 * 这些字符串以前写死在函数里，英文页会整段漏出来 —— 现在按 locale 取。
 * 数字用 `{n}` 占位，交给 `interpolate` 填；数值本身不做本地化（℃ / km/h 两边一样）。
 */
const COPY = copy({
  zh: {
    bandStart: "起点",
    bandHighCamp: "最高营地",
    bandHighPoint: "全线最高点",
    bandSummit: "顶峰",
    bandPass: "最高点（垭口）",

    riskChill: "风寒 / 失温",
    riskIce: "结冰 / 路面",
    riskSnow: "降雪 / 能见度",
    riskWind: "大风",

    riskChillCritical: "最低体感 {n}℃，暴露超过 30 分钟即有冻伤风险",
    riskChillHigh: "最低体感 {n}℃，需全程防风层 + 面罩手套",
    riskChillWatch: "最低体感 {n}℃，注意防风",
    riskChillOk: "最低体感 {n}℃",

    riskIceCritical: "{n} 天有降水且气温过零，冰爪是必需装备而非可选",
    riskIceHigh: "{n} 天可能出现降水后结冰，建议携带冰爪",
    riskIceWatch: "最低 {n}℃，清晨阴面可能有暗冰",
    riskIceOk: "最低 {n}℃，结冰可能性低",

    riskSnowHigh: "{n} 天可能全天降雪，垭口能见度与路径识别会受影响",
    riskSnowWatch: "{n} 天可能降雪",
    riskSnowOk: "预报期内无明显降雪信号",

    riskWindCritical: "最大风速 {n} km/h，暴露路段可能无法通过",
    riskWindHigh: "最大风速 {n} km/h，暴露路段行进困难",
    riskWindWatch: "最大风速 {n} km/h",
    riskWindOk: "最大风速 {n} km/h",

    levelOk: "低",
    levelWatch: "留意",
    levelHigh: "高",
    levelCritical: "极高",
  },
  en: {
    bandStart: "Start",
    bandHighCamp: "Highest camp",
    bandHighPoint: "Route high point",
    bandSummit: "Summit",
    bandPass: "High point (pass)",

    riskChill: "Wind chill / hypothermia",
    riskIce: "Ice / trail surface",
    riskSnow: "Snowfall / visibility",
    riskWind: "High wind",

    riskChillCritical: "Wind chill down to {n}°C; more than 30 minutes of exposure risks frostbite",
    riskChillHigh: "Wind chill down to {n}°C; wear a windproof layer plus a face mask and gloves throughout",
    riskChillWatch: "Wind chill down to {n}°C; watch the wind",
    riskChillOk: "Wind chill down to {n}°C",

    riskIceCritical: "Precipitation with sub-zero temperatures on {n} days; crampons are required, not optional",
    riskIceHigh: "Ice may form after precipitation on {n} days; bring crampons",
    riskIceWatch: "Lows of {n}°C; hidden ice possible on shaded slopes in the morning",
    riskIceOk: "Lows of {n}°C; ice is unlikely",

    riskSnowHigh: "Snow possible all day on {n} days; visibility and route-finding on passes will suffer",
    riskSnowWatch: "Snow possible on {n} days",
    riskSnowOk: "No clear snowfall signal in the forecast period",

    riskWindCritical: "Peak wind {n} km/h; exposed sections may be impassable",
    riskWindHigh: "Peak wind {n} km/h; travel on exposed sections is difficult",
    riskWindWatch: "Peak wind {n} km/h",
    riskWindOk: "Peak wind {n} km/h",

    levelOk: "Low",
    levelWatch: "Watch",
    levelHigh: "High",
    levelCritical: "Extreme",
  },
});

export type BandKind = "start" | "camp" | "pass";

export interface AltitudeBand {
  key: string;
  label: string;
  altM: number;
  kind: BandKind;
  /** 该高度的名称（营地名 / 垭口名） */
  place: string | null;
}

/**
 * 从路线数据里挑出有意义的几个高度层。
 *
 * 最多三层：起点 / 最高的营地 / 最高点（垭口或顶峰）。再多就成了噪音 ——
 * 用户要的是"我这一天会在哪几个高度待着"，不是一份高程表。
 */
export function altitudeBands(route: Route, locale: Locale): AltitudeBand[] {
  const t = pickCopy(locale, COPY);
  const bands: AltitudeBand[] = [];

  const profile = route.altitudeProfile;
  if (profile[0]?.day === 1) {
    const first = profile[0];
    if (first.campAltM !== null) {
      bands.push({
        key: "start",
        label: t("bandStart"),
        altM: first.campAltM,
        kind: "start",
        place: first.campName,
      });
    }
  }

  // 最高的营地（按营地海拔）
  const camps = profile
    .filter((d) => d.campAltM !== null)
    .sort((a, b) => (b.campAltM ?? 0) - (a.campAltM ?? 0));
  if (camps.length > 0 && camps[0].campAltM !== null) {
    const campAlt = camps[0].campAltM;
    if (campAlt !== bands[0]?.altM) {
      bands.push({
        key: "highcamp",
        label: t("bandHighCamp"),
        altM: campAlt,
        kind: "camp",
        place: camps[0].campName,
      });
    }
  }

  // 全线最高点：先用强度里的最高海拔，它才是"垭口/顶峰"那个数
  const maxAlt = route.intensity.maxAltitudeM;
  if (maxAlt !== null && maxAlt > (bands[bands.length - 1]?.altM ?? 0)) {
    // 找有没有具名垭口/顶峰点位可以对上
    const pass = route.geometry.waypoints.find(
      (w) => (w.kind === "pass" || w.kind === "summit") && Math.abs((w.altitudeM ?? 0) - maxAlt) < 300,
    );
    bands.push({
      key: "highpoint",
      /*
       * 只有真的对上具名垭口/顶峰点位时才敢说「垭口」。
       * 以前不管对不对得上都写「最高点（垭口）」，于是安纳普尔纳大本营
       * （终点是营地）和圣地亚哥朝圣之路（最高点是铁十字架）也被标成「垭口」——
       * 一个查得到的地方被我们改了个性质，比留空更糟。
       */
      label: !pass ? t("bandHighPoint") : pass.kind === "summit" ? t("bandSummit") : t("bandPass"),
      altM: maxAlt,
      kind: "pass",
      place: pass?.name ?? null,
    });
  }

  return bands;
}

/* ────────────────────────  温度外推  ──────────────────────── */

export interface AdjustedDay extends WeatherDay {
  /** 外推到目标高度后的最高/最低温 */
  tMaxAdj: number;
  tMinAdj: number;
  /** 外推后的体感温度（风寒） */
  windChillAdj: number;
}

/**
 * 把预报外推到目标高度。
 *
 * 只外推**温度**。降水不随高度线性变化（迎风坡效应远大于高度效应），
 * 拿递减率去改降水量是假精确 —— 所以降水原样保留，并在界面上说明。
 */
export function adjustToAltitude(
  days: WeatherDay[],
  refAltM: number | null,
  targetAltM: number,
): AdjustedDay[] {
  const deltaC = refAltM === null ? 0 : ((targetAltM - refAltM) / 1000) * LAPSE_RATE_PER_KM;
  return days.map((d) => {
    const tMaxAdj = d.tMax - deltaC;
    const tMinAdj = d.tMin - deltaC;
    return {
      ...d,
      tMaxAdj,
      tMinAdj,
      windChillAdj: windChill(tMinAdj, d.windMax),
    };
  });
}

/**
 * 风寒指数（JAG/TI 公式，加拿大/美国气象部门标准）。
 * T 为摄氏度，V 为风速 km/h，返回体感温度。
 */
export function windChill(tC: number, vKmh: number): number {
  if (vKmh < 4.8) return tC; // 风速过低时公式不适用
  const v = Math.pow(vKmh, 0.16);
  return 13.12 + 0.6215 * tC - 11.37 * v + 0.3965 * tC * v;
}

/* ────────────────────────  风险指标  ──────────────────────── */

export type RiskLevel = "ok" | "watch" | "high" | "critical";

export interface Risk {
  key: string;
  /** 指标名 */
  label: string;
  level: RiskLevel;
  /** 一句话结论 */
  detail: string;
}

export function riskLevelLabel(level: RiskLevel, locale: Locale): string {
  const t = pickCopy(locale, COPY);
  return level === "ok"
    ? t("levelOk")
    : level === "watch"
      ? t("levelWatch")
      : level === "high"
        ? t("levelHigh")
        : t("levelCritical");
}

/**
 * 从天气 + 高度推出几个会实际改变决策的风险指标。
 *
 * ⚠ 这些指标是从**预报 + 递减率推算**来的，不是实地观测。
 * 它们的用途是"出发前该不该多带一件"，不是"要不要出发"。
 * 界面上必须带这个限定 —— 把推算的风险指标说成权威结论，是拿人命开玩笑。
 */
export function riskIndicators(days: AdjustedDay[], altM: number, locale: Locale): Risk[] {
  if (days.length === 0) return [];

  const t = pickCopy(locale, COPY);
  const n = (v: number) => String(Math.round(v));

  const risks: Risk[] = [];
  const minT = Math.min(...days.map((d) => d.tMinAdj));
  const maxWind = Math.max(...days.map((d) => d.windMax));
  const maxPrecip = Math.max(...days.map((d) => d.precip));
  const minChill = Math.min(...days.map((d) => d.windChillAdj));
  const wetFreezingDays = days.filter((d) => d.precip >= 1 && d.tMinAdj <= 0).length;

  /* 风寒 —— 高原上真正让人失温的是风，不是绝对温度 */
  risks.push(
    minChill <= -30
      ? { key: "chill", label: t("riskChill"), level: "critical", detail: t("riskChillCritical", { n: n(minChill) }) }
      : minChill <= -20
        ? { key: "chill", label: t("riskChill"), level: "high", detail: t("riskChillHigh", { n: n(minChill) }) }
        : minChill <= -10
          ? { key: "chill", label: t("riskChill"), level: "watch", detail: t("riskChillWatch", { n: n(minChill) }) }
          : { key: "chill", label: t("riskChill"), level: "ok", detail: t("riskChillOk", { n: n(minChill) }) },
  );

  /* 结冰 —— 有降水 + 气温过零，路面和碎石坡会变成冰面 */
  risks.push(
    wetFreezingDays >= 3
      ? { key: "ice", label: t("riskIce"), level: "critical", detail: t("riskIceCritical", { n: wetFreezingDays }) }
      : wetFreezingDays >= 1
        ? { key: "ice", label: t("riskIce"), level: "high", detail: t("riskIceHigh", { n: wetFreezingDays }) }
        : minT <= -5
          ? { key: "ice", label: t("riskIce"), level: "watch", detail: t("riskIceWatch", { n: n(minT) }) }
          : { key: "ice", label: t("riskIce"), level: "ok", detail: t("riskIceOk", { n: n(minT) }) },
  );

  /* 降雪 —— 降水 + 低温 */
  const snowDays = days.filter((d) => d.precip >= 1 && d.tMaxAdj <= 0).length;
  risks.push(
    snowDays >= 3
      ? { key: "snow", label: t("riskSnow"), level: "high", detail: t("riskSnowHigh", { n: snowDays }) }
      : snowDays >= 1
        ? { key: "snow", label: t("riskSnow"), level: "watch", detail: t("riskSnowWatch", { n: snowDays }) }
        : { key: "snow", label: t("riskSnow"), level: "ok", detail: t("riskSnowOk") },
  );

  /*
   * 大风 —— 山脊、垭口、海岬这类**暴露路段**的大风会让「能走」变成「走不动」。
   * 标签不写「垭口」：库里已经有麦理浩径这种最高点不到 1000 米的沿海线，
   * 对它说「垭口段可能无法通过」是在描述一条它没有的地形。
   */
  risks.push(
    maxWind >= 60
      ? { key: "wind", label: t("riskWind"), level: "critical", detail: t("riskWindCritical", { n: n(maxWind) }) }
      : maxWind >= 40
        ? { key: "wind", label: t("riskWind"), level: "high", detail: t("riskWindHigh", { n: n(maxWind) }) }
        : maxWind >= 25
          ? { key: "wind", label: t("riskWind"), level: "watch", detail: t("riskWindWatch", { n: n(maxWind) }) }
          : { key: "wind", label: t("riskWind"), level: "ok", detail: t("riskWindOk", { n: n(maxWind) }) },
  );

  void altM;
  void maxPrecip;
  return risks;
}
