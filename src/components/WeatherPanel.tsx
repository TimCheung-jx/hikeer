"use client";

import { useMemo, useState } from "react";

import {
  WMO_ICON,
  monthDay,
  weatherSourceLabel,
  type WeatherDay,
} from "@/components/WeatherStrip";
import {
  adjustToAltitude,
  altitudeBands,
  LAPSE_RATE_PER_KM,
  riskIndicators,
  riskLevelLabel,
  type AltitudeBand,
  type RiskLevel,
} from "@/lib/weather";
import type { WeatherSource } from "@/components/WeatherStrip";
import type { Route } from "@/lib/schema";
import { useCopy, useLocale, useNumber } from "@/i18n/client";
import { copy } from "@/i18n/copy";

/**
 * 多海拔天气面板
 * ==============
 *
 * 用户的意见很准：原来只有一条登山口的预报，加一句"垭口可能低 10℃"的脚注 ——
 * 那等于没给。**垭口才是决定这天能不能走的地方。**
 *
 * 所以这里做高度切换：起点 / 最高营地 / 最高点。
 * 切换后温度按递减率外推，并给出对应的风险指标。
 *
 * ⚠ 界面上把"实测预报"与"外推"分得很清楚：切换后所有数字都带「推算」标记，
 * 并且写明用的是 −6.5℃/km 的标准递减率。
 * 真实山地的直减率受逆温、坡向、云量影响，可能明显偏离 ——
 * 让用户以为这是垭口的实测预报，会导致错误的装备决策。
 */

/*
 * 语义色只走 globals.css 的 *-soft / *-ink 令牌：
 * 原来 high 档是一对自己调的橙（浅橙底 + 深橙字），和全站色系不是一套，
 * 深浅模式下也不跟着变。现在 watch 与 high 都在 warn 色阶上，
 * 靠文字说明区分严重度，而不是靠自己造一个颜色。
 */
const RISK_TONE: Record<RiskLevel, string> = {
  ok: "bg-ok-soft text-ok-ink",
  watch: "bg-warn-soft text-warn-ink",
  high: "bg-warn-soft text-warn-ink",
  critical: "bg-danger-soft text-danger-ink",
};

const COPY = copy({
  zh: {
    startBand: "起点",
    dayLabel: "{n}日",
    feelsLike: "感{n}°",
    cellTitle: "{date}｜降水 {precip}mm｜风速 {wind}km/h｜体感 {chill}℃",

    extrapolated:
      "已按标准递减率 −{lapse}℃/km 外推到 {alt}m（{dir} {delta}℃）。这是推算值，不是该高度的实测预报。",
    lower: "低",
    higher: "高",

    forecastRange: "预报区间 {from} — {to}（今天起 7 天）",
    notCovered: "· 不覆盖你选的 {start} 出发的行程，出发前 3 天再看一次",
    covered: "· 覆盖你选的 {start} 出发日",

    provenance: "预报点与推算方式",
    forecastPoint: "预报点：{label}",
    terrainAlt: "（地形海拔 {alt}m）",
    source: " · 来源 {source}",
    provenanceExtrapolated:
      "。已按标准递减率 −{lapse}℃/km 外推到 {alt}m（{dir} {delta}℃）—— 真实山地直减率受逆温、坡向、云量影响，可能偏离。降水未做外推。",
    provenanceDirect: "。这是该高度的预报。",

    riskTitle: "风险指标 · {alt}m",
    riskNote: "由预报推算，非实地观测",
    riskCalc: "指标怎么算：最冷 {date}",
    riskCalcWetSuffix: " · 降水最多 {date}",
    riskColdest: "最冷的一天 {date}（最低 {min}℃，体感 {chill}℃）{wet}。",
    riskColdestWet: "；降水最多 {date} {mm}mm",
    riskPurpose: "这些指标用来决定“多带一件”，不是“要不要去”",
    riskPurposeTail: "—— 出发前的最终判断请以实地天气与领队意见为准。",
  },
  en: {
    startBand: "Start",
    dayLabel: "{n}",
    feelsLike: "FL {n}°",
    cellTitle: "{date} | {precip} mm precipitation | wind {wind} km/h | feels like {chill}°C",

    extrapolated:
      "Extrapolated to {alt} m using the standard −{lapse}°C/km lapse rate ({dir} {delta}°C). These are estimates, not a measured forecast for that elevation.",
    lower: "lower by",
    higher: "higher by",

    forecastRange: "Forecast window {from} — {to}",
    notCovered: "· does not cover a trip starting {start} — check again 3 days before you go",
    covered: "· covers your {start} start date",

    provenance: "Forecast point and method",
    forecastPoint: "Forecast point: {label}",
    terrainAlt: " (terrain elevation {alt} m)",
    source: " · Source: {source}",
    provenanceExtrapolated:
      ". Extrapolated to {alt} m using the standard −{lapse}°C/km lapse rate ({dir} {delta}°C) — real mountain lapse rates vary with inversions, aspect and cloud cover, so this may deviate. Precipitation is not extrapolated.",
    provenanceDirect: ". This is the forecast for this elevation.",

    riskTitle: "Risk indicators · {alt} m",
    riskNote: "Derived from the forecast, not observed on site",
    riskCalc: "How these are calculated: coldest {date}",
    riskCalcWetSuffix: " · wettest {date}",
    riskColdest: "Coldest day {date} (low {min}°C, feels like {chill}°C){wet}.",
    riskColdestWet: "; wettest day {date} with {mm} mm",
    riskPurpose: "These indicators decide whether to pack an extra layer, not whether to go",
    riskPurposeTail: " — for the final call, trust on-the-ground weather and your guide.",
  },
});

interface Props {
  route: Route;
  days: WeatherDay[];
  /** 预报来自哪个源。两个源的数值不同，不标出来用户会以为"预报变了" */
  source?: WeatherSource;
  /** Open-Meteo 返回的预报点地形海拔 */
  refAltM: number | null;
  refLabel: string;
  /** 用户选的出发日（可能为空）。用来判断这 7 天预报是否覆盖到行程 */
  tripStartISO?: string | null;
}

export function WeatherPanel({ route, days, refAltM, refLabel, source, tripStartISO }: Props) {
  const t = useCopy(COPY);
  const locale = useLocale();
  const fmt = useNumber();

  const bands = useMemo(() => {
    const b = altitudeBands(route, locale);
    // 没有分层的路线（比如单日线）至少给一个起点
    if (b.length === 0 && refAltM !== null) {
      return [
        {
          key: "start",
          label: t("startBand"),
          altM: refAltM,
          kind: "start" as const,
          place: refLabel,
        },
      ];
    }
    return b;
    // t 随 locale 重建，依赖 locale 即可覆盖文案变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, locale, refAltM, refLabel]);

  const [activeKey, setActiveKey] = useState<string>(bands[0]?.key ?? "");
  const active: AltitudeBand | undefined = bands.find((b) => b.key === activeKey) ?? bands[0];

  const adjusted = useMemo(
    () => (active ? adjustToAltitude(days, refAltM, active.altM) : []),
    [days, refAltM, active],
  );
  const risks = active ? riskIndicators(adjusted, active.altM, locale) : [];

  if (!active) return null;

  const deltaC = refAltM === null ? 0 : ((active.altM - refAltM) / 1000) * LAPSE_RATE_PER_KM;
  const isExtrapolated = Math.abs(deltaC) > 0.3;
  const dirLabel = deltaC > 0 ? t("lower") : t("higher");
  const delta = Math.abs(deltaC).toFixed(1);
  const wettest = adjusted.reduce((m, d) => (d.precip > m.precip ? d : m), adjusted[0]);
  /*
    预报只有 7 天。选了 2027 年出发日却看到"27 日多云"是最容易误读的一种：
    数字是真的，但它不是那天。所以把预报区间写出来，并明确说明不覆盖。
  */
  const firstDate = adjusted[0]?.date ?? null;
  const lastDate = adjusted.at(-1)?.date ?? null;
  const tripCovered =
    tripStartISO && firstDate && lastDate
      ? tripStartISO >= firstDate && tripStartISO <= lastDate
      : null;
  const coldest = adjusted.reduce((m, d) => (d.tMinAdj < m.tMinAdj ? d : m), adjusted[0]);

  return (
    <div>
      {/* 高度切换 */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {bands.map((b) => {
          const on = b.key === active.key;
          return (
            <button
              key={b.key}
              type="button"
              onClick={() => setActiveKey(b.key)}
              className={`rounded-lg border px-2.5 py-1.5 text-left transition ${
                on ? "border-brand bg-brand-soft" : "border-line bg-card hover:border-ink-faint/40"
              }`}
            >
              <div className={`text-ann ${on ? "text-brand" : "text-ink-faint"}`}>
                {b.label}
                {b.place && <span className="ml-1 opacity-70">{b.place.slice(0, 10)}</span>}
              </div>
              <div
                className={`font-mono text-aux font-semibold tabular-nums ${
                  on ? "text-brand" : "text-ink-soft"
                }`}
              >
                {fmt(b.altM)} m
              </div>
            </button>
          );
        })}
      </div>

      {firstDate && lastDate && (
        <p className="mb-2 text-ann leading-snug text-ink-faint">
          {t("forecastRange", { from: firstDate.slice(5), to: lastDate.slice(5) })}
          {tripStartISO && tripCovered === false && (
            <span className="ml-1 font-medium text-warn-ink">
              {t("notCovered", { start: tripStartISO })}
            </span>
          )}
          {tripStartISO && tripCovered === true && (
            <span className="ml-1 text-ok-ink">{t("covered", { start: tripStartISO.slice(5) })}</span>
          )}
        </p>
      )}

      {/* 7 天预报 */}
      <div className="grid grid-cols-7 gap-1">
        {adjusted.map((d) => {
          const icon = WMO_ICON(d.code);
          return (
            <div
              key={d.date}
              className={`rounded-lg px-1 py-1.5 text-center ${
                d.precip >= 1 ? "bg-brand-soft/60" : "bg-paper"
              }`}
              title={t("cellTitle", {
                date: d.date,
                precip: d.precip,
                wind: d.windMax,
                chill: Math.round(d.windChillAdj),
              })}
            >
              <div className="font-mono text-ann tabular-nums text-ink-faint">
                {t("dayLabel", { n: Number(d.date.slice(8, 10)) })}
              </div>
              <div className="my-0.5 text-sub leading-none" aria-hidden>
                {icon}
              </div>
              <div className="font-mono text-ann tabular-nums text-ink-soft">
                {Math.round(d.tMaxAdj)}°
                <span className="text-ink-faint">/{Math.round(d.tMinAdj)}°</span>
              </div>
              {d.precip >= 0.5 && (
                <div className="font-mono text-ann tabular-nums text-brand">
                  {d.precip.toFixed(0)}mm
                </div>
              )}
              <div className="font-mono text-ann tabular-nums text-ink-faint">
                {t("feelsLike", { n: Math.round(d.windChillAdj) })}
              </div>
            </div>
          );
        })}
      </div>

      {/*
        数据来源与推算方式。
        这段原来是常驻正文（5 行灰字），大多数时候读的人只需要知道
        "这是推算值，不是实测"这一句 —— 所以只把警告留在外面，
        完整口径（预报点、来源、递减率、逆温/坡向的影响）折进 details。
      */}
      {isExtrapolated && (
        <p className="mt-2 text-ann leading-relaxed text-warn-ink">
          {t("extrapolated", {
            alt: fmt(active.altM),
            dir: dirLabel,
            delta,
            lapse: LAPSE_RATE_PER_KM,
          })}
        </p>
      )}

      <details className="mt-1.5 text-ann text-ink-faint">
        <summary className="cursor-pointer list-none font-medium transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
          {t("provenance")} <span aria-hidden>▾</span>
        </summary>
        <p className="mt-1 leading-relaxed">
          {t("forecastPoint", { label: refLabel })}
          {refAltM !== null ? t("terrainAlt", { alt: fmt(refAltM) }) : ""}
          {source && (
            <span className="text-ink-faint/80">
              {t("source", { source: weatherSourceLabel(source, locale) })}
            </span>
          )}
          {isExtrapolated
            ? t("provenanceExtrapolated", {
                alt: fmt(active.altM),
                dir: dirLabel,
                delta,
                lapse: LAPSE_RATE_PER_KM,
              })
            : t("provenanceDirect")}
        </p>
      </details>

      {/* 风险指标 */}
      {risks.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-baseline justify-between border-b border-line-soft pb-1.5">
            <h4 className="text-body font-semibold tracking-tight text-ink">
              {t("riskTitle", { alt: fmt(active.altM) })}
            </h4>
            <span className="text-ann text-ink-faint">{t("riskNote")}</span>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {risks.map((r) => (
              <div key={r.key} className="flex items-start gap-2 rounded-lg bg-paper px-2.5 py-2">
                <span
                  className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-ann font-semibold ${RISK_TONE[r.level]}`}
                >
                  {riskLevelLabel(r.level, locale)}
                </span>
                <div className="min-w-0">
                  <div className="text-aux font-medium text-ink">{r.label}</div>
                  <div className="mt-0.5 text-ann leading-snug text-ink-soft">{r.detail}</div>
                </div>
              </div>
            ))}
          </div>

          <details className="mt-2 text-ann text-ink-faint">
            <summary className="cursor-pointer list-none font-medium transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
              {t("riskCalc", { date: monthDay(coldest.date, locale) })}
              {wettest.precip >= 1 &&
                t("riskCalcWetSuffix", { date: monthDay(wettest.date, locale) })}
              <span aria-hidden> ▾</span>
            </summary>
            <p className="mt-1 leading-relaxed">
              {t("riskColdest", {
                date: monthDay(coldest.date, locale),
                min: Math.round(coldest.tMinAdj),
                chill: Math.round(coldest.windChillAdj),
                wet:
                  wettest.precip >= 1
                    ? t("riskColdestWet", {
                        date: monthDay(wettest.date, locale),
                        mm: wettest.precip.toFixed(0),
                      })
                    : "",
              })}
              <b className="font-medium text-ink-soft">{t("riskPurpose")}</b>
              {t("riskPurposeTail")}
            </p>
          </details>
        </div>
      )}
    </div>
  );
}
