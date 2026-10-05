"use client";

import { useMemo, useState } from "react";

import { WMO_ICON, type WeatherDay } from "@/components/WeatherStrip";
import {
  adjustToAltitude,
  altitudeBands,
  LAPSE_RATE_PER_KM,
  RISK_LABEL,
  riskIndicators,
  type AltitudeBand,
  type RiskLevel,
} from "@/lib/weather";
import { WEATHER_SOURCE_LABEL, type WeatherSource } from "@/components/WeatherStrip";
import type { Route } from "@/lib/schema";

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

const RISK_TONE: Record<RiskLevel, string> = {
  ok: "bg-ok-soft text-ok",
  watch: "bg-warn-soft text-warn",
  high: "bg-[#fdece0] text-[#b4531a]",
  critical: "bg-danger-soft text-danger",
};

interface Props {
  route: Route;
  days: WeatherDay[];
  /** 预报来自哪个源。两个源的数值不同，不标出来用户会以为"预报变了" */
  source?: WeatherSource;
  /** Open-Meteo 返回的预报点地形海拔 */
  refAltM: number | null;
  refLabel: string;
}

export function WeatherPanel({ route, days, refAltM, refLabel, source }: Props) {
  const bands = useMemo(() => {
    const b = altitudeBands(route);
    // 没有分层的路线（比如单日线）至少给一个起点
    if (b.length === 0 && refAltM !== null) {
      return [
        { key: "start", label: "起点", altM: refAltM, kind: "start" as const, place: refLabel },
      ];
    }
    return b;
  }, [route, refAltM, refLabel]);

  const [activeKey, setActiveKey] = useState<string>(bands[0]?.key ?? "");
  const active: AltitudeBand | undefined = bands.find((b) => b.key === activeKey) ?? bands[0];

  const adjusted = useMemo(
    () => (active ? adjustToAltitude(days, refAltM, active.altM) : []),
    [days, refAltM, active],
  );
  const risks = useMemo(
    () => (active ? riskIndicators(adjusted, active.altM) : []),
    [adjusted, active],
  );

  if (!active) return null;

  const deltaC = refAltM === null ? 0 : ((active.altM - refAltM) / 1000) * LAPSE_RATE_PER_KM;
  const isExtrapolated = Math.abs(deltaC) > 0.3;
  const wettest = adjusted.reduce((m, d) => (d.precip > m.precip ? d : m), adjusted[0]);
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
              <div className={`text-[11px] ${on ? "text-brand" : "text-ink-faint"}`}>
                {b.label}
                {b.place && <span className="ml-1 opacity-70">{b.place.slice(0, 10)}</span>}
              </div>
              <div
                className={`font-mono text-[12.5px] font-semibold tabular-nums ${
                  on ? "text-brand" : "text-ink-soft"
                }`}
              >
                {b.altM.toLocaleString()} m
              </div>
            </button>
          );
        })}
      </div>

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
              title={`${d.date}｜降水 ${d.precip}mm｜风速 ${d.windMax}km/h｜体感 ${Math.round(d.windChillAdj)}℃`}
            >
              <div className="font-mono text-[10px] tabular-nums text-ink-faint">
                {Number(d.date.slice(8, 10))}日
              </div>
              <div className="my-0.5 text-[15px] leading-none" aria-hidden>
                {icon}
              </div>
              <div className="font-mono text-[10.5px] tabular-nums text-ink-soft">
                {Math.round(d.tMaxAdj)}°
                <span className="text-ink-faint">/{Math.round(d.tMinAdj)}°</span>
              </div>
              {d.precip >= 0.5 && (
                <div className="font-mono text-[9.5px] tabular-nums text-brand">
                  {d.precip.toFixed(0)}mm
                </div>
              )}
              <div className="font-mono text-[9px] tabular-nums text-ink-faint">
                感{Math.round(d.windChillAdj)}°
              </div>
            </div>
          );
        })}
      </div>

      {/* 数据来源说明 —— 实测还是推算，必须一眼分得清 */}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
        预报点：{refLabel}
        {refAltM !== null ? `（地形海拔 ${refAltM.toLocaleString()}m）` : ""}
        {source && <span className="text-ink-faint/80"> · 来源 {WEATHER_SOURCE_LABEL[source]}</span>}
        {isExtrapolated ? (
          <>
            {" "}
            → 已按标准递减率 <span className="font-mono">−{LAPSE_RATE_PER_KM}℃/km</span> 外推到{" "}
            <b className="font-medium text-ink-soft">
              {active.altM.toLocaleString()}m
            </b>
            （{deltaC > 0 ? "低" : "高"} {Math.abs(deltaC).toFixed(1)}℃）。
            <span className="text-warn">
              {" "}
              这是推算值，不是该高度的实测预报
            </span>
            ——真实山地直减率受逆温、坡向、云量影响，可能偏离。降水未做外推。
          </>
        ) : (
          " 这是该高度的预报。"
        )}
      </p>

      {/* 风险指标 */}
      {risks.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-baseline justify-between border-b border-line-soft pb-1.5">
            <h4 className="text-[13px] font-semibold tracking-tight text-ink">
              风险指标 · {active.altM.toLocaleString()}m
            </h4>
            <span className="text-[10.5px] text-ink-faint">由预报推算，非实地观测</span>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {risks.map((r) => (
              <div key={r.key} className="flex items-start gap-2 rounded-lg bg-paper px-2.5 py-2">
                <span
                  className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${RISK_TONE[r.level]}`}
                >
                  {RISK_LABEL[r.level]}
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-ink">{r.label}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-ink-soft">{r.detail}</div>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
            最冷的一天 {Number(coldest.date.slice(5, 7))}月{Number(coldest.date.slice(8, 10))}日
            （最低 {Math.round(coldest.tMinAdj)}℃，体感 {Math.round(coldest.windChillAdj)}℃）
            {wettest.precip >= 1 && (
              <>
                ；降水最多 {Number(wettest.date.slice(5, 7))}月
                {Number(wettest.date.slice(8, 10))}日 {wettest.precip.toFixed(0)}mm
              </>
            )}
            。<b className="font-medium text-ink-soft">这些指标用来决定"多带一件"，不是"要不要去"</b>
            —— 出发前的最终判断请以实地天气与领队意见为准。
          </p>
        </div>
      )}
    </div>
  );
}
