import type { Geometry } from "@/lib/schema";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";

/**
 * 天气条与天气面板共用的文案。
 *
 * WMO 天气码的措辞按码逐条列出来（而不是拼句子）：同一个码在图例、
 * 卡片 tooltip 和详情标题里出现，三处必须说同一件事。
 */
const COPY = copy({
  zh: {
    anchorFallback: "轨迹起点",
    dayLabel: "{n}日",
    monthDay: "{m} 月 {d} 日",

    "wmo.0": "晴",
    "wmo.1": "少云",
    "wmo.2": "多云",
    "wmo.3": "阴",
    "wmo.45": "雾",
    "wmo.48": "雾凇",
    "wmo.51": "小毛毛雨",
    "wmo.53": "毛毛雨",
    "wmo.55": "大毛毛雨",
    "wmo.56": "冻毛毛雨",
    "wmo.57": "冻毛毛雨",
    "wmo.61": "小雨",
    "wmo.63": "中雨",
    "wmo.65": "大雨",
    "wmo.66": "冻雨",
    "wmo.67": "强冻雨",
    "wmo.71": "小雪",
    "wmo.73": "中雪",
    "wmo.75": "大雪",
    "wmo.77": "雪粒",
    "wmo.80": "阵雨",
    "wmo.81": "强阵雨",
    "wmo.82": "暴雨",
    "wmo.85": "阵雪",
    "wmo.86": "强阵雪",
    "wmo.95": "雷暴",
    "wmo.96": "雷暴伴冰雹",
    "wmo.99": "强雷暴冰雹",

    sourceOpenMeteo: "Open-Meteo",
    sourceMetNo: "MET Norway（挪威气象局）",

    miniTitle: "{date} {weather}｜{max}°/{min}°｜降水 {precip}mm",
    miniWettest: "{d}日 {mm}mm",

    stripTitle: "{date} {weather}｜降水 {precip}mm｜最大风速 {wind}km/h",
    stripPoint: "预报点：{label}（地形海拔 {alt}m）。",
    stripPointNoAlt: "预报点：{label}。",
    stripNearTrailhead: " 这是登山口附近的预报，不是山顶的",
    stripPassNote:
      "—— 高原上「沟口下雨、垭口下雪」是常态，垭口日可能低 10℃ 以上。",
    stripWettest: " 其中 {date}降水 {mm}mm，值得留意。",
  },
  en: {
    anchorFallback: "Trailhead",
    dayLabel: "{n}",
    monthDay: "{month} {d}",

    "wmo.0": "Clear",
    "wmo.1": "Mostly clear",
    "wmo.2": "Partly cloudy",
    "wmo.3": "Overcast",
    "wmo.45": "Fog",
    "wmo.48": "Rime fog",
    "wmo.51": "Light drizzle",
    "wmo.53": "Drizzle",
    "wmo.55": "Heavy drizzle",
    "wmo.56": "Freezing drizzle",
    "wmo.57": "Freezing drizzle",
    "wmo.61": "Light rain",
    "wmo.63": "Rain",
    "wmo.65": "Heavy rain",
    "wmo.66": "Freezing rain",
    "wmo.67": "Heavy freezing rain",
    "wmo.71": "Light snow",
    "wmo.73": "Snow",
    "wmo.75": "Heavy snow",
    "wmo.77": "Snow grains",
    "wmo.80": "Rain showers",
    "wmo.81": "Heavy rain showers",
    "wmo.82": "Violent rain showers",
    "wmo.85": "Snow showers",
    "wmo.86": "Heavy snow showers",
    "wmo.95": "Thunderstorm",
    "wmo.96": "Thunderstorm with hail",
    "wmo.99": "Severe thunderstorm with hail",

    sourceOpenMeteo: "Open-Meteo",
    sourceMetNo: "MET Norway",

    miniTitle: "{date} {weather} | {max}°/{min}° | {precip} mm precipitation",
    miniWettest: "{d} {mm} mm",

    stripTitle: "{date} {weather} | {precip} mm precipitation | max wind {wind} km/h",
    stripPoint: "Forecast point: {label} ({alt} m terrain elevation).",
    stripPointNoAlt: "Forecast point: {label}.",
    stripNearTrailhead: " This is the forecast near the trailhead, not the summit",
    stripPassNote:
      " — rain in the valley and snow on the pass is the norm at altitude, and pass days can be 10°C colder.",
    stripWettest: " Watch {date}, with {mm} mm of precipitation.",
  },
});

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** 面板里的短日期：中文「11 月 28 日」，英文「Nov 28」。 */
export function monthDay(iso: string, locale: Locale): string {
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return pickCopy(locale, COPY)("monthDay", { m, d, month: MONTHS_EN[m - 1] });
}

/**
 * 取天气的锚点坐标：优先轨迹起点（登山口），其次第一个具名点位。
 *
 * 卡片和详情都要用它，所以放在这里共用 —— 两处算出不同的坐标，
 * 会在同一个页面上显示两个不同地点的天气。
 */
export function weatherAnchor(
  geometry: Geometry,
  locale: Locale,
): { lat: number; lon: number; label: string } | null {
  if (geometry.track.length > 0) {
    const start =
      geometry.waypoints.find((w) => w.kind === "start") ?? geometry.waypoints[0];
    return {
      lat: geometry.track[0][0],
      lon: geometry.track[0][1],
      label: start?.name ?? pickCopy(locale, COPY)("anchorFallback"),
    };
  }
  if (geometry.waypoints.length > 0) {
    const start = geometry.waypoints.find((w) => w.kind === "start") ?? geometry.waypoints[0];
    return { lat: start.lat, lon: start.lon, label: start.name };
  }
  return null;
}

/**
 * 未来 7 天天气
 * ============
 *
 * 数据来自 Open-Meteo（免 key、免注册，CC-BY）。
 *
 * 两个必须说清楚的事：
 *
 * ① **这是登山口附近的预报，不是山顶的。** 高原上"沟口下雨、垭口下雪"是常态，
 *    一张不标位置的天气条会让人误以为整条线都是这个天气。
 *    所以这里显式标出坐标与地形海拔，让用户自己判断该打多少折扣。
 *
 * ② **只有近 7 天，而徒步通常提前几周规划。** 所以这条信息只在出发日临近时才有意义，
 *    界面上不喧宾夺主 —— 它是"临行前再看一眼"的东西，不是规划依据。
 */

const WMO: Record<number, { icon: string }> = {
  0: { icon: "☀" },
  1: { icon: "🌤" },
  2: { icon: "⛅" },
  3: { icon: "☁" },
  45: { icon: "🌫" },
  48: { icon: "🌫" },
  51: { icon: "🌦" },
  53: { icon: "🌦" },
  55: { icon: "🌦" },
  56: { icon: "🌧" },
  57: { icon: "🌧" },
  61: { icon: "🌦" },
  63: { icon: "🌧" },
  65: { icon: "🌧" },
  66: { icon: "🌧" },
  67: { icon: "🌧" },
  71: { icon: "🌨" },
  73: { icon: "🌨" },
  75: { icon: "❄" },
  77: { icon: "🌨" },
  80: { icon: "🌦" },
  81: { icon: "🌧" },
  82: { icon: "⛈" },
  85: { icon: "🌨" },
  86: { icon: "❄" },
  95: { icon: "⛈" },
  96: { icon: "⛈" },
  99: { icon: "⛈" },
};

/** 天气代码 → 图标。卡片和详情面板共用，避免两处对同一份 WMO 码给出不同图标 */
export function WMO_ICON(code: number): string {
  return WMO[code]?.icon ?? "·";
}

/** 天气代码 → 该语言的描述 */
export function wmoLabel(code: number, locale: Locale): string {
  return pickCopy(locale, COPY)(`wmo.${code}`) || "—";
}

export interface WeatherDay {
  date: string;
  code: number;
  tMax: number;
  tMin: number;
  precip: number;
  windMax: number;
}

interface OpenMeteoResponse {
  elevation?: number;
  daily?: {
    time: string[];
    weathercode: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_sum: number[];
    windspeed_10m_max?: number[];
  };
}

/**
 * 天气预报：两个源，自动降级
 * ========================
 *
 * 天气是这个产品**运行时唯一的外部依赖**（高程和轨迹在采集时就落库了，
 * 运行时不再请求）。所以它是真正需要容灾的那个点。
 *
 *   首选  Open-Meteo      免 key，数据形状和本库直接对齐
 *   备选  MET Norway      免 key，挪威气象局，全球覆盖
 *
 * ── 两个源的数据不一样，所以必须标出来 ──
 *
 * 它们给的是**不同的预报**，数值会有出入。静默切换会让用户以为
 * "预报变了"，而实际是换了家机构。所以结果里带 `source`，界面上标出来。
 *
 * ── 适配时踩到的两个坑 ──
 *
 *   ① **风速单位不同**：MET Norway 用 m/s，Open-Meteo 用 km/h。差 3.6 倍，
 *      不换算的话风速会小到看不出垭口大风。
 *   ② **时间是 UTC**：MET Norway 返回 UTC 时间戳，要按**当地日期**分组，
 *      否则跨日的温度和降水会归错天。这里显式转成 Asia/Shanghai。
 */

export type WeatherSource = "open-meteo" | "met-no";

export function weatherSourceLabel(source: WeatherSource, locale: Locale): string {
  const t = pickCopy(locale, COPY);
  return source === "open-meteo" ? t("sourceOpenMeteo") : t("sourceMetNo");
}

export interface WeatherResult {
  days: WeatherDay[];
  /** 预报点的地形海拔。MET Norway 不一定给 */
  demElevation: number | null;
  source: WeatherSource;
}

function parseOpenMeteo(j: OpenMeteoResponse): WeatherResult | null {
  if (!j.daily?.time?.length) return null;
  const days: WeatherDay[] = j.daily.time.map((t, i) => ({
    date: t,
    code: j.daily!.weathercode[i],
    tMax: j.daily!.temperature_2m_max[i],
    tMin: j.daily!.temperature_2m_min[i],
    precip: j.daily!.precipitation_sum[i],
    windMax: j.daily!.windspeed_10m_max?.[i] ?? 0,
  }));
  return { days, demElevation: j.elevation ?? null, source: "open-meteo" };
}

export async function fetchOpenMeteo(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<WeatherResult | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max` +
    `&timezone=Asia%2FShanghai&forecast_days=7`;

  const res = await fetch(url, { next: { revalidate: 1800 }, signal });
  if (!res.ok) return null;
  return parseOpenMeteo((await res.json()) as OpenMeteoResponse);
}

/**
 * 一次取多个点。Open-Meteo 支持逗号分隔的经纬度，返回同序数组。
 *
 * 列表页有 100+ 条路线，逐条请求就是 100+ 个外部连接 —— 服务器上实测
 * 每个都超时 10s，整页被拖死。批量后最多 5 个请求。
 */
export async function fetchOpenMeteoBatch(
  points: { lat: number; lon: number }[],
  signal?: AbortSignal,
): Promise<(WeatherResult | null)[]> {
  if (points.length === 0) return [];
  const lat = points.map((p) => p.lat.toFixed(4)).join(",");
  const lon = points.map((p) => p.lon.toFixed(4)).join(",");
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max` +
    `&timezone=Asia%2FShanghai&forecast_days=7`;

  const res = await fetch(url, { next: { revalidate: 1800 }, signal });
  if (!res.ok) return points.map(() => null);
  const json = (await res.json()) as OpenMeteoResponse | OpenMeteoResponse[];
  const list = Array.isArray(json) ? json : [json];
  return points.map((_, i) => (list[i] ? parseOpenMeteo(list[i]) : null));
}

/**
 * MET Norway 的 symbol_code → WMO 天气码。
 *
 * ⚠ **顺序即优先级，不能随便排。**
 *
 * 这是一串正则依次匹配、取第一个命中的。更具体的必须排在更宽泛的前面 ——
 * 否则 `/^rain/` 会把 `rainshowers_day`（阵雨）也吃掉，显示成"中雨"。
 * 这个错误不会报任何异常，只会让图标和文案悄悄错掉。
 *
 * 单元测试就是冲着这一点写的（scripts/test.ts「天气源适配」）：
 * 加进去第一次跑就抓到了 `rainshowers → 63` 这个错误。
 */
const SYMBOL_TO_WMO: [RegExp, number][] = [
  [/^clearsky/, 0],
  [/^fair/, 1],
  [/^partlycloudy/, 2],
  [/^cloudy/, 3],
  [/^fog/, 45],

  // 雷暴：必须排在所有雨之前
  [/thunder/, 95],

  // 雨夹雪：必须排在雨和雪之前
  [/^heavysleet/, 67],
  [/^sleet/, 66],

  // 阵性降水：必须排在对应的一般降水之前
  [/^heavyrainshowers/, 82],
  [/^lightrainshowers/, 80],
  [/^rainshowers/, 81],
  [/^lightsnowshowers/, 85],
  [/^snowshowers/, 86],

  // 一般降水
  [/^heavyrain/, 65],
  [/^lightrain/, 61],
  [/^rain/, 63],
  [/^heavysnow/, 75],
  [/^lightsnow/, 71],
  [/^snow/, 73],
];

export function symbolToWmo(code: string): number {
  const c = code.replace(/_(day|night|polartwilight)$/, "");
  for (const [re, wmo] of SYMBOL_TO_WMO) if (re.test(c)) return wmo;
  return 3; // 认不出来就当"阴"，但不编一个具体天气
}

interface MetNoResponse {
  geometry?: { coordinates?: [number, number, number] };
  properties?: {
    timeseries?: {
      time: string;
      data: {
        instant?: { details?: { air_temperature?: number; wind_speed?: number } };
        next_1_hours?: {
          summary?: { symbol_code?: string };
          details?: { precipitation_amount?: number };
        };
        next_6_hours?: {
          summary?: { symbol_code?: string };
          details?: { precipitation_amount?: number };
        };
      };
    }[];
  };
}

export async function fetchMetNo(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<WeatherResult | null> {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;

  /*
   * MET Norway 要求带可识别的 User-Agent，否则可能被拒。
   * 用 Next 的缓存避免频繁打对方接口 —— 他们的使用条款明确要求这一点。
   */
  const res = await fetch(url, {
    headers: { "User-Agent": "hikeer/0.1 (personal hiking decision tool)" },
    next: { revalidate: 1800 },
    signal,
  });
  if (!res.ok) return null;
  const j = (await res.json()) as MetNoResponse;
  const series = j.properties?.timeseries;
  if (!series?.length) return null;

  // 按**当地日期**分组。MET Norway 给的是 UTC，直接切字符串会把跨日的数据归错天
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const byDay = new Map<
    string,
    { temps: number[]; precip: number; windMax: number; codes: number[] }
  >();

  for (const entry of series) {
    const date = fmt.format(new Date(entry.time));
    const inst = entry.data.instant?.details ?? {};
    const hourly = entry.data.next_1_hours ?? entry.data.next_6_hours;
    const spanHours = entry.data.next_1_hours ? 1 : 6;

    let bucket = byDay.get(date);
    if (!bucket) {
      bucket = { temps: [], precip: 0, windMax: 0, codes: [] };
      byDay.set(date, bucket);
    }

    if (inst.air_temperature !== undefined) bucket.temps.push(inst.air_temperature);
    // ⚠ m/s → km/h。不换算的话风速会小 3.6 倍，垭口大风会被抹平
    if (inst.wind_speed !== undefined) {
      bucket.windMax = Math.max(bucket.windMax, inst.wind_speed * 3.6);
    }
    bucket.precip += (hourly?.details?.precipitation_amount ?? 0) * spanHours;
    if (hourly?.summary?.symbol_code) {
      bucket.codes.push(symbolToWmo(hourly.summary.symbol_code));
    }
  }

  /*
   * 丢掉可能残缺的首日。
   *
   * MET Norway 的时间序列从**当前时刻**开始，不是从当地零点开始。
   * 实测某次首日只有 21:00 之后的 3 个小时，于是那天显示成
   * "-11.7/-14.6℃" —— 一个异常窄的范围，而它只是**半夜三小时的极值**，
   * 拿它当"当天温度区间"是错的。
   *
   * 判据：首日样本数明显少于次日 → 说明它是从中间开始的。
   */
  const entries = [...byDay.entries()].filter(([, b]) => b.temps.length > 0);
  if (
    entries.length > 1 &&
    entries[1][1].temps.length > entries[0][1].temps.length
  ) {
    entries.shift();
  }

  const days: WeatherDay[] = entries
    .slice(0, 7)
    .map(([date, b]) => ({
      date,
      // 一天里取"最坏"的天气码，而不是平均 —— 预报有雨就该显示雨
      code: b.codes.length ? Math.max(...b.codes) : 3,
      tMax: Math.max(...b.temps),
      tMin: Math.min(...b.temps),
      precip: Math.round(b.precip * 10) / 10,
      windMax: Math.round(b.windMax),
    }));

  if (days.length === 0) return null;

  return {
    days,
    demElevation: j.geometry?.coordinates?.[2] ?? null,
    source: "met-no",
  };
}

/**
 * 取未来 7 天预报：先试 Open-Meteo，失败再试 MET Norway。
 *
 * 两个源都拿不到时返回 null —— 界面上会说明"取不到天气"，
 * 而不是显示一片空白让人以为"这几天没天气"。
 */
export async function fetchWeather(lat: number, lon: number): Promise<WeatherResult | null> {
  const key = weatherKey(lat, lon);
  const cached = readCache(key);
  if (cached !== undefined) return cached;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    let result: WeatherResult | null = null;
    try {
      result = await fetchOpenMeteo(lat, lon, signal);
    } catch {
      /* 落到备选 */
    }
    if (!result && !signal.aborted) {
      try {
        result = await fetchMetNo(lat, lon, signal);
      } catch {
        /* 两个源都拿不到 —— 缓存住这个失败，别每个请求都再试 */
      }
    }
    runtime.set(key, { at: Date.now(), result });
    return result;
  })().finally(() => inFlight.delete(key));

  inFlight.set(key, job);
  return job;
}

/* ────────────────────────  运行时缓存与批量取数  ──────────────────────── */

/**
 * 为什么要自己做一层缓存
 * ---------------------
 *
 * ① **天气是列表页最大的外部依赖。** 每条路线一次请求，服务器上每个都
 *    10s 超时 —— 整页 TTFB 被拖到秒级。这里改成批量 + 2.5s 超时。
 * ② **失败必须负缓存。** 网络不通时若每个请求都重试，"慢"会变成"永远慢"。
 * ③ **TTL 要短于"天气变化"但长于"用户刷新"。** 30 分钟足够。
 */
const OK_TTL_MS = 30 * 60 * 1000;
const FAIL_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 2_500;
const BATCH_SIZE = 25;

interface CachedWeather {
  at: number;
  result: WeatherResult | null;
}

const runtime = new Map<string, CachedWeather>();
const inFlight = new Map<string, Promise<WeatherResult | null>>();

export function weatherKey(lat: number, lon: number): string {
  // 坐标取 3 位小数：同一登山口的路线共用一次预报（~100m 精度）
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

/** undefined = 没有可用缓存；null = 缓存住了"取不到" */
function readCache(key: string): WeatherResult | null | undefined {
  const entry = runtime.get(key);
  if (!entry) return undefined;
  const ttl = entry.result ? OK_TTL_MS : FAIL_TTL_MS;
  return Date.now() - entry.at < ttl ? entry.result : undefined;
}

/**
 * 批量取一批坐标的天气。命中缓存的不发请求；未命中的按 25 个一批并发。
 * **永不抛异常**：整批失败就当作"没有天气"，页面照常渲染。
 */
export async function fetchWeatherBatch(
  points: { lat: number; lon: number }[],
): Promise<Map<string, WeatherResult>> {
  const out = new Map<string, WeatherResult>();
  const need: { key: string; lat: number; lon: number }[] = [];
  const seen = new Set<string>();

  for (const point of points) {
    const key = weatherKey(point.lat, point.lon);
    if (seen.has(key)) continue;
    seen.add(key);

    const cached = readCache(key);
    if (cached !== undefined) {
      if (cached) out.set(key, cached);
      continue;
    }
    need.push({ key, lat: point.lat, lon: point.lon });
  }

  const chunks: (typeof need)[] = [];
  for (let i = 0; i < need.length; i += BATCH_SIZE) chunks.push(need.slice(i, i + BATCH_SIZE));

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const results = await fetchOpenMeteoBatch(chunk, AbortSignal.timeout(FETCH_TIMEOUT_MS));
        chunk.forEach((item, i) => {
          const result = results[i] ?? null;
          runtime.set(item.key, { at: Date.now(), result });
          if (result) out.set(item.key, result);
        });
      } catch {
        const at = Date.now();
        for (const item of chunk) runtime.set(item.key, { at, result: null });
      }
    }),
  );

  return out;
}

/* ────────────────────────  视图  ──────────────────────── */

/**
 * 卡片上的紧凑天气条。
 *
 * 用户明确要求天气上卡片，所以这里做了个小尺寸版本：
 * 只保留"哪天会下雨"这一个决策信息 —— 温度在高原上参考价值远低于降水，
 * 而降水是唯一会让人改计划的东西。降水日会被高亮。
 */
export function WeatherMini({ days, locale }: { days: WeatherDay[]; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const wettest = days.reduce((m, d) => (d.precip > m.precip ? d : m), days[0]);

  return (
    <div className="flex items-center gap-1">
      {days.map((d) => {
        const wet = d.precip >= 1;
        return (
          <span
            key={d.date}
            className={`flex w-[34px] flex-col items-center rounded-md py-0.5 ${
              wet ? "bg-brand-soft text-brand" : "text-ink-faint"
            }`}
            title={t("miniTitle", {
              date: d.date,
              weather: wmoLabel(d.code, locale),
              max: Math.round(d.tMax),
              min: Math.round(d.tMin),
              precip: d.precip,
            })}
          >
            <span className="font-mono text-ann leading-tight tabular-nums">
              {Number(d.date.slice(8, 10))}
            </span>
            <span className="text-aux leading-tight" aria-hidden>
              {WMO_ICON(d.code)}
            </span>
            <span className="font-mono text-ann leading-tight tabular-nums">
              {Math.round(d.tMax)}°
            </span>
          </span>
        );
      })}
      {wettest.precip >= 1 && (
        <span className="ml-auto shrink-0 font-mono text-ann tabular-nums text-brand">
          {t("miniWettest", {
            d: Number(wettest.date.slice(8, 10)),
            mm: wettest.precip.toFixed(0),
          })}
        </span>
      )}
    </div>
  );
}

export function WeatherStrip({
  days,
  demElevation,
  label,
  locale,
}: {
  days: WeatherDay[];
  demElevation: number | null;
  label: string;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  // 找出降水最强的一天 —— 高原徒步里真正会改变计划的是降水，不是温度
  const wettest = days.reduce((m, d) => (d.precip > m.precip ? d : m), days[0]);

  return (
    <div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          return (
            <div
              key={d.date}
              className={`rounded-lg px-1 py-1.5 text-center ${
                d.date === wettest.date && wettest.precip >= 5
                  ? "bg-brand-soft ring-1 ring-brand/25"
                  : "bg-paper"
              }`}
              title={t("stripTitle", {
                date: d.date,
                weather: wmoLabel(d.code, locale),
                precip: d.precip,
                wind: d.windMax,
              })}
            >
              <div className="font-mono text-ann tabular-nums text-ink-faint">
                {t("dayLabel", { n: Number(d.date.slice(8, 10)) })}
              </div>
              <div className="my-0.5 text-sub leading-none" aria-hidden>
                {WMO_ICON(d.code)}
              </div>
              <div className="font-mono text-ann tabular-nums text-ink-soft">
                {Math.round(d.tMax)}°
                <span className="text-ink-faint">/{Math.round(d.tMin)}°</span>
              </div>
              {d.precip >= 0.5 && (
                <div className="font-mono text-ann tabular-nums text-brand">
                  {d.precip.toFixed(0)}mm
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="mt-2 text-ann leading-relaxed text-ink-faint">
        {demElevation
          ? t("stripPoint", { label, alt: demElevation.toLocaleString("en-US") })
          : t("stripPointNoAlt", { label })}
        <span className="text-ink-soft">{t("stripNearTrailhead")}</span>
        {t("stripPassNote")}
        {wettest.precip >= 5 && (
          <span className="text-brand">
            {t("stripWettest", {
              date: monthDay(wettest.date, locale),
              mm: wettest.precip.toFixed(0),
            })}
          </span>
        )}
      </p>
    </div>
  );
}
