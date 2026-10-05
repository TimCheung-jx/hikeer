import Link from "next/link";

import { ElevationChart } from "@/components/ElevationChart";
import { RouteMap } from "@/components/RouteMap";
import { WeatherMini, type WeatherDay } from "@/components/WeatherStrip";
import type { Availability } from "@/lib/availability";
import { VERDICT_META } from "@/lib/availability";
import { altShort, ascent, days as fmtDays, km, permitSummary } from "@/lib/display";
import type { Route } from "@/lib/schema";

/**
 * 路线卡片
 * ========
 *
 * 按用户的反馈重做：**从"数据摘要"改成"这条线长什么样"。**
 *
 * ── 信息顺序（这是设计决策，不是随手排的）──
 *
 *   1. 轨迹地图    户外人看一条线，第一件事是在地图上看它的形状
 *   2. 地形剖面    距离和爬升是数字，剖面才是"这条线什么性格"
 *   3. 名称/海拔   一眼判断"这线高不高"
 *   4. 里程·天数   决定"我来不来得及"
 *   5. 装备        决定"我要背什么"
 *   6. 准入一行    压成一句话 + 公告链接。**公告全文不在这里** ——
 *                  两千字的通告会把地图和剖面挤没，那是详情该干的事
 *
 * 没有轨迹时地图位置显式说明原因，而不是留一块空白。
 */

interface Props {
  route: Route;
  openHref: string;
  compareHref: string;
  inCompare: boolean;
  compareDisabled: boolean;
  /** 设置了出发日时传入，卡片顶部显示日期判定 */
  availability?: Availability;
  /** 未来 7 天天气。用户要求天气上卡片，所以在列表页就取好传进来 */
  weather?: WeatherDay[] | null;
  /** 天气锚点名称，用于说明这是哪里的预报 */
  weatherLabel?: string;
}

export function RouteCard({
  route,
  openHref,
  compareHref,
  inCompare,
  compareDisabled,
  availability,
  weather,
  weatherLabel,
}: Props) {
  const { intensity, location, experience, provenance, geometry } = route;
  const isOpen = route.permit.status === "open";
  const permit = permitSummary(route);
  const gear = experience.gearEssential.slice(0, 5);

  const permitTone =
    permit.tone === "danger"
      ? "text-danger bg-danger-soft"
      : permit.tone === "warn"
        ? "text-warn bg-warn-soft"
        : permit.tone === "ok"
          ? "text-ok bg-ok-soft"
          : "text-ink-faint bg-paper";

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-white shadow-[var(--shadow-card)] transition duration-200 hover:shadow-[var(--shadow-card-lift)]">
      {/* 出发日判定条 —— 设置了日期才出现 */}
      {availability && (
        <div
          className={`flex items-center gap-1.5 border-b px-4 py-1.5 text-[12px] font-medium ${
            availability.verdict === "blocked"
              ? "border-danger/15 bg-danger-soft text-danger"
              : availability.verdict === "unknown"
                ? "border-dashed border-line bg-paper text-ink-faint"
                : availability.verdict === "restricted"
                  ? "border-warn/15 bg-warn-soft text-warn"
                  : "border-[#3f9142]/15 bg-ok-soft text-ok"
          }`}
        >
          <span aria-hidden>{VERDICT_META[availability.verdict].icon}</span>
          <span>{availability.headline}</span>
        </div>
      )}

      {/* 地图是卡片主角 */}
      <div className="p-2.5 pb-0">
        <RouteMap geometry={geometry} name={route.name} height={200} />
      </div>

      <Link href={openHref} className="block px-5 pt-3.5 focus:outline-none">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[17px] font-semibold tracking-tight text-ink">
              {route.name}
            </h3>
            <p className="mt-0.5 truncate text-[12px] text-ink-faint">
              {location.regionGroup} · {location.area}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-mono text-[15px] font-semibold tabular-nums text-ink">
              {altShort(intensity.maxAltitudeM)}
            </div>
            <div className="text-[10px] tracking-wide text-ink-faint">最高海拔</div>
          </div>
        </header>

        {/* 里程 · 天数 · 爬升 —— 数码要能对齐比较，所以用等宽字体 */}
        <div className="mt-2.5 flex items-baseline gap-2.5 font-mono tabular-nums text-ink-soft">
          <span className="text-[16px] font-semibold text-ink">
            {intensity.distanceKm ? `${intensity.distanceKm}` : "—"}
            <span className="ml-0.5 text-[11px] font-normal">km</span>
          </span>
          <span className="text-ink-faint/60">·</span>
          <span className="text-[13px]">{fmtDays(intensity.daysMin, intensity.daysMax)}</span>
          <span className="text-ink-faint/60">·</span>
          <span className="text-[13px]">{ascent(intensity.totalAscentM)}</span>
        </div>
      </Link>

      <div className="mt-auto px-5 pb-4 pt-2.5">
        <ElevationChart
          elevation={geometry.elevation}
          dailyFallback={route.altitudeProfile}
          variant="spark"
          quality={geometry.quality}
        />

        {/* 未来 7 天天气 —— 用户明确要求放到卡片上 */}
        {weather && weather.length > 0 && (
          <div className="mt-2.5 border-t border-line-soft pt-2">
            <WeatherMini days={weather} />
            <p className="mt-1 text-[10px] leading-tight text-ink-faint">
              未来 7 天 · {weatherLabel ?? "轨迹起点"}附近（非山顶）
            </p>
          </div>
        )}

        {gear.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {gear.map((g) => (
              <span
                key={g}
                className="rounded-md bg-paper px-1.5 py-0.5 text-[11px] text-ink-soft"
              >
                {g}
              </span>
            ))}
            {experience.gearEssential.length > gear.length && (
              <span className="px-1 py-0.5 text-[11px] text-ink-faint">
                +{experience.gearEssential.length - gear.length}
              </span>
            )}
          </div>
        )}

        {/* 准入：一句话 + 公告链接。不展开全文 —— 那是详情的事 */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-soft pt-2.5">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium ${permitTone}`}
          >
            <span aria-hidden>{permit.tone === "ok" ? "✓" : permit.tone === "danger" ? "⛔" : permit.tone === "warn" ? "▣" : "?"}</span>
            {permit.text}
          </span>
          {permit.link && (
            <a
              href={permit.link}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 text-[11px] text-ink-faint transition hover:text-brand"
              title="查看官方公告原文"
            >
              公告 ↗
            </a>
          )}
        </div>

        {/* 底部操作 */}
        <div className="mt-2.5 flex items-center justify-between">
          <span className="flex items-center gap-2.5 text-[11px] text-ink-faint">
            <span
              className="inline-block h-1.5 w-1.5 rounded-full"
              style={{
                background:
                  provenance.confidence === "high"
                    ? "#3f9142"
                    : provenance.confidence === "medium"
                      ? "#d4a017"
                      : "#c0392b",
              }}
            />
            可信度{" "}
            {provenance.confidence === "high" ? "高" : provenance.confidence === "medium" ? "中" : "低"}
            <span className="font-mono tabular-nums">{provenance.sources.length} 源</span>
            {provenance.needsReview && <span className="text-warn">⚑ 待核实</span>}
            {!isOpen && geometry.quality === "none" && <span>· 无轨迹</span>}
          </span>

          <span className="flex items-center gap-2">
            {compareDisabled && !inCompare ? (
              <span className="text-[11px] text-ink-faint">对比已满</span>
            ) : (
              <Link
                href={compareHref}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  inCompare ? "bg-brand text-white" : "bg-brand-soft text-brand hover:bg-brand/15"
                }`}
              >
                {inCompare ? "✓ 已加入" : "对比"}
              </Link>
            )}
            <Link
              href={openHref}
              className="rounded-full bg-brand px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-brand/90"
            >
              工作台
            </Link>
          </span>
        </div>
      </div>

    </article>
  );
}
