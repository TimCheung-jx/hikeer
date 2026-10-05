import { addDays } from "@/lib/availability";
import type { Geometry } from "@/lib/schema";

/**
 * 取天气的锚点坐标：优先轨迹起点（登山口），其次第一个具名点位。
 *
 * 卡片和详情都要用它，所以放在这里共用 —— 两处算出不同的坐标，
 * 会在同一个页面上显示两个不同地点的天气。
 */
export function weatherAnchor(
  geometry: Geometry,
): { lat: number; lon: number; label: string } | null {
  if (geometry.track.length > 0) {
    const start =
      geometry.waypoints.find((w) => w.kind === "start") ?? geometry.waypoints[0];
    return {
      lat: geometry.track[0][0],
      lon: geometry.track[0][1],
      label: start?.name ?? "轨迹起点",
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

const WMO: Record<number, { label: string; icon: string }> = {
  0: { label: "晴", icon: "☀" },
  1: { label: "少云", icon: "🌤" },
  2: { label: "多云", icon: "⛅" },
  3: { label: "阴", icon: "☁" },
  45: { label: "雾", icon: "🌫" },
  48: { label: "雾凇", icon: "🌫" },
  51: { label: "小毛毛雨", icon: "🌦" },
  53: { label: "毛毛雨", icon: "🌦" },
  55: { label: "大毛毛雨", icon: "🌦" },
  56: { label: "冻毛毛雨", icon: "🌧" },
  57: { label: "冻毛毛雨", icon: "🌧" },
  61: { label: "小雨", icon: "🌦" },
  63: { label: "中雨", icon: "🌧" },
  65: { label: "大雨", icon: "🌧" },
  66: { label: "冻雨", icon: "🌧" },
  67: { label: "强冻雨", icon: "🌧" },
  71: { label: "小雪", icon: "🌨" },
  73: { label: "中雪", icon: "🌨" },
  75: { label: "大雪", icon: "❄" },
  77: { label: "雪粒", icon: "🌨" },
  80: { label: "阵雨", icon: "🌦" },
  81: { label: "强阵雨", icon: "🌧" },
  82: { label: "暴雨", icon: "⛈" },
  85: { label: "阵雪", icon: "🌨" },
  86: { label: "强阵雪", icon: "❄" },
  95: { label: "雷暴", icon: "⛈" },
  96: { label: "雷暴伴冰雹", icon: "⛈" },
  99: { label: "强雷暴冰雹", icon: "⛈" },
};

/** 天气代码 → 图标。卡片和详情面板共用，避免两处对同一份 WMO 码给出不同图标 */
export function WMO_ICON(code: number): string {
  return WMO[code]?.icon ?? "·";
}

/** 天气代码 → 中文描述 */
export function WMO_LABEL(code: number): string {
  return WMO[code]?.label ?? "—";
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

export const WEATHER_SOURCE_LABEL: Record<WeatherSource, string> = {
  "open-meteo": "Open-Meteo",
  "met-no": "MET Norway（挪威气象局）",
};

export interface WeatherResult {
  days: WeatherDay[];
  /** 预报点的地形海拔。MET Norway 不一定给 */
  demElevation: number | null;
  source: WeatherSource;
}

export async function fetchOpenMeteo(lat: number, lon: number): Promise<WeatherResult | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max` +
    `&timezone=Asia%2FShanghai&forecast_days=7`;

  const res = await fetch(url, { next: { revalidate: 3600 } });
  if (!res.ok) return null;
  const j = (await res.json()) as OpenMeteoResponse;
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

export async function fetchMetNo(lat: number, lon: number): Promise<WeatherResult | null> {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;

  /*
   * MET Norway 要求带可识别的 User-Agent，否则可能被拒。
   * 用 Next 的缓存避免频繁打对方接口 —— 他们的使用条款明确要求这一点。
   */
  const res = await fetch(url, {
    headers: { "User-Agent": "hikeer/0.1 (personal hiking decision tool)" },
    next: { revalidate: 3600 },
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
  try {
    const primary = await fetchOpenMeteo(lat, lon);
    if (primary) return primary;
  } catch {
    /* 落到备选 */
  }
  try {
    return await fetchMetNo(lat, lon);
  } catch {
    return null;
  }
}

/* ────────────────────────  视图  ──────────────────────── */

/**
 * 卡片上的紧凑天气条。
 *
 * 用户明确要求天气上卡片，所以这里做了个小尺寸版本：
 * 只保留"哪天会下雨"这一个决策信息 —— 温度在高原上参考价值远低于降水，
 * 而降水是唯一会让人改计划的东西。降水日会被高亮。
 */
export function WeatherMini({ days }: { days: WeatherDay[] }) {
  const wettest = days.reduce((m, d) => (d.precip > m.precip ? d : m), days[0]);

  return (
    <div className="flex items-center gap-1">
      {days.map((d) => {
        const w = WMO[d.code] ?? { label: "—", icon: "·" };
        const wet = d.precip >= 1;
        return (
          <span
            key={d.date}
            className={`flex w-[34px] flex-col items-center rounded-md py-0.5 ${
              wet ? "bg-brand-soft text-brand" : "text-ink-faint"
            }`}
            title={`${d.date} ${w.label}｜${Math.round(d.tMax)}°/${Math.round(d.tMin)}°｜降水 ${d.precip}mm`}
          >
            <span className="font-mono text-[9.5px] leading-tight tabular-nums">
              {Number(d.date.slice(8, 10))}
            </span>
            <span className="text-[12px] leading-tight" aria-hidden>
              {w.icon}
            </span>
            <span className="font-mono text-[9.5px] leading-tight tabular-nums">
              {Math.round(d.tMax)}°
            </span>
          </span>
        );
      })}
      {wettest.precip >= 1 && (
        <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-brand">
          {Number(wettest.date.slice(8, 10))}日 {wettest.precip.toFixed(0)}mm
        </span>
      )}
    </div>
  );
}

export function WeatherStrip({
  days,
  demElevation,
  label,
}: {
  days: WeatherDay[];
  demElevation: number | null;
  label: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  // 找出降水最强的一天 —— 高原徒步里真正会改变计划的是降水，不是温度
  const wettest = days.reduce((m, d) => (d.precip > m.precip ? d : m), days[0]);

  return (
    <div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const w = WMO[d.code] ?? { label: "—", icon: "·" };
          const isTripDay = d.date >= today && d.date <= addDays(today, 6);
          return (
            <div
              key={d.date}
              className={`rounded-lg px-1 py-1.5 text-center ${
                d.date === wettest.date && wettest.precip >= 5
                  ? "bg-[#eaf0fe] ring-1 ring-brand/25"
                  : "bg-paper"
              }`}
              title={`${d.date} ${w.label}｜降水 ${d.precip}mm｜最大风速 ${d.windMax}km/h`}
            >
              <div className="font-mono text-[10px] tabular-nums text-ink-faint">
                {Number(d.date.slice(8, 10))}日
              </div>
              <div className="my-0.5 text-[15px] leading-none" aria-hidden>
                {w.icon}
              </div>
              <div className="font-mono text-[10.5px] tabular-nums text-ink-soft">
                {Math.round(d.tMax)}°
                <span className="text-ink-faint">/{Math.round(d.tMin)}°</span>
              </div>
              {d.precip >= 0.5 && (
                <div className="font-mono text-[9.5px] tabular-nums text-brand">
                  {d.precip.toFixed(0)}mm
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
        预报点：{label}
        {demElevation ? `（地形海拔 ${demElevation}m）` : ""}。
        <span className="text-ink-soft"> 这是登山口附近的预报，不是山顶的</span>——
        高原上「沟口下雨、垭口下雪」是常态，垭口日可能低 10℃ 以上。
        {wettest.precip >= 5 && (
          <span className="text-brand">
            {" "}
            其中 {Number(wettest.date.slice(5, 7))}月{Number(wettest.date.slice(8, 10))}日降水{" "}
            {wettest.precip.toFixed(0)}mm，值得留意。
          </span>
        )}
      </p>
    </div>
  );
}
