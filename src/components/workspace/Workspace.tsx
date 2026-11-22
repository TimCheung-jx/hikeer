"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { DayItinerary } from "@/components/DayItinerary";
import { WeatherPanel } from "@/components/WeatherPanel";
import type { WeatherDay, WeatherSource } from "@/components/WeatherStrip";
import { Logo } from "@/components/Logo";
import { SiteFooter } from "@/components/SiteFooter";
import { GearPanel } from "@/components/workspace/GearPanel";
import { MapPane, type BaseLayer } from "@/components/workspace/MapPane";
import { PhotoStrip } from "@/components/workspace/PhotoStrip";
import { ProfilePane } from "@/components/workspace/ProfilePane";
import { buildMilestones, buildTrackProfile } from "@/lib/trackmath";
import type { Route } from "@/lib/schema";

/**
 * 双栏决策工作台
 * ==============
 *
 * 产品规范 §2 的布局：左侧空间、右侧决策，两侧共享一个 `activeKm` / `activeDay`。
 *
 * ── 为什么左侧必须常驻 ──
 *
 * 规范的原话是"without loss of spatial context"。这条是整个设计的立足点：
 * 在单栏页面里向下滚到"装备清单"时，地图早就滚出屏幕了 ——
 * 于是"这条线的哪一段要冰爪"这个问题就没法在同一个视野里回答。
 * 左栏固定之后，右侧滚到任何一块，地图和剖面都还在。
 *
 * ── 断点 ──
 *
 * 规范写明「最小 1440px、标准 1920px」。所以双栏从 `xl`（1280px）起启用，
 * 更窄的视口退回纵向堆叠 —— 在 1024px 上硬挤两栏，两边都会变得没法看。
 */
interface Props {
  route: Route;
  startISO: string | null;
  daysNeeded: number;
  weather: { days: WeatherDay[]; demElevation: number | null; source: WeatherSource } | null;
  weatherLabel: string;
  /**
   * 这条路线在几何里到底有没有可用坐标。
   *
   * 之前把「没有坐标」和「有坐标但天气源挂了」两件事合并成一句话，
   * 于是 TMB 明明有 318 点轨迹，页面却写「这条线还没有坐标数据」——
   * 把外部服务偶发失败说成产品缺数据，是错的。
   */
  weatherHasCoord: boolean;
  /** 服务端渲染好的右侧面板 */
  riskSlot: ReactNode;
  kpiSlot: ReactNode;
  policySlot: ReactNode;
  sourcesSlot: ReactNode;
  /** 实测分区。插在装备之后、来源之前 —— 位置理由见 CommunitySection 的注释 */
  communitySlot?: ReactNode;
}

export function Workspace({
  route,
  startISO,
  daysNeeded,
  weather,
  weatherLabel,
  weatherHasCoord,
  riskSlot,
  kpiSlot,
  policySlot,
  sourcesSlot,
  communitySlot,
}: Props) {
  const [activeKm, setActiveKm] = useState<number | null>(null);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const [layer, setLayer] = useState<BaseLayer>("topo");

  const profile = useMemo(
    () => buildTrackProfile(route.geometry, route.altitudeProfile),
    [route.geometry, route.altitudeProfile],
  );
  const milestones = useMemo(
    () => buildMilestones(route.geometry.waypoints, profile, route.altitudeProfile),
    [route.geometry.waypoints, profile, route.altitudeProfile],
  );

  const dayRanges = useMemo(() => {
    let acc = 0;
    return route.altitudeProfile
      .filter((d) => d.distanceKm !== null)
      .map((d) => {
        const from = acc;
        acc += d.distanceKm ?? 0;
        return { day: d.day, from, to: acc };
      });
  }, [route.altitudeProfile]);

  const activeEle = useMemo(() => {
    if (activeKm === null || profile.length === 0) return null;
    let best = profile[0];
    let bd = Infinity;
    for (const p of profile) {
      const d = Math.abs(p.dist - activeKm);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best.ele;
  }, [activeKm, profile]);

  const selectDay = (day: number | null) => {
    setActiveDay(day);
    if (day !== null) {
      const r = dayRanges.find((x) => x.day === day);
      if (r) setActiveKm((r.from + r.to) / 2);
    }
  };

  return (
    /*
       * ⚠ 固定一屏只在 xl（≥1280）成立。
       *
       * 原来无条件 `h-screen overflow-hidden`，在手机上就把地图+剖面
       * 钉死在顶部（实测 iPhone 390×844：左栏占 515px，右栏只剩 59px），
       * 而右栏有 3774px 内容要塞进这 59px 里滚 —— 根本没法用。
       *
       * 移动端改回**正常文档流 + 整页滚动**：地图 → 剖面 → 内容依次排下去，
       * 手指滑动就是滚页面，不存在"有的冻结有的滑动"。
       */
      <div className="flex min-h-screen flex-col bg-paper xl:h-screen xl:overflow-hidden">
      {/* ─────────── 全局顶栏（规范 §2） ─────────── */}
      <header className="shrink-0 border-b border-line bg-white">
        <div className="flex items-center gap-3 px-5 py-2.5">
          <Logo size="sm" />

          <span className="hidden shrink-0 truncate text-[13px] text-ink-faint lg:inline">
            {route.location.regionGroup} · {route.name}
          </span>

          <form action="/" method="get" className="ml-2 min-w-0 flex-1">
            <input
              type="search"
              name="q"
              placeholder="搜路线或地区…"
              aria-label="搜索路线"
              className="w-full max-w-[320px] rounded-md border border-line bg-paper px-3 py-1.5 text-[13px] text-ink placeholder:text-ink-faint focus:border-brand focus:bg-white focus:outline-none"
            />
          </form>

          <form action={`/route/${route.id}`} method="get" className="flex shrink-0 items-center gap-1.5">
            <label className="flex items-center gap-1.5 text-[12px] text-ink-faint">
              出发日
              <input
                type="date"
                name="start"
                defaultValue={startISO ?? ""}
                className="rounded-md border border-line bg-paper px-2 py-1.5 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus:bg-white focus:outline-none"
              />
            </label>
            <button
              type="submit"
              className="rounded-md bg-ink px-2.5 py-1.5 text-[12px] font-medium text-white transition hover:bg-ink/90"
            >
              判定
            </button>
          </form>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Link
              href={`/route/${route.id}`}
              className="hidden text-[12px] text-ink-faint transition hover:text-ink xl:inline"
            >
              清除出发日
            </Link>
            <a
              href={`/api/routes/${route.id}/gpx`}
              className="rounded-md border border-line px-2.5 py-1.5 text-[12px] font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
            >
              导出 GPX
            </a>
            <Link
              href={`/print/${route.id}${startISO ? `?start=${startISO}` : ""}`}
              className="rounded-md border border-line px-2.5 py-1.5 text-[12px] font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
            >
              打印 PDF
            </Link>
          </div>
        </div>
      </header>

      {/* ─────────── 双栏 ─────────── */}
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        {/* 左栏：空间上下文，常驻不滚 */}
        <div className="flex shrink-0 flex-col gap-2.5 border-b border-line p-2.5 xl:h-full xl:min-h-0 xl:w-[55%] xl:border-b-0 xl:border-r">
          <div className="h-[46vh] min-h-[260px] shrink-0 xl:h-auto xl:min-h-0 xl:flex-[65]">
            <MapPane
              geometry={route.geometry}
              profile={profile}
              milestones={milestones}
              activeKm={activeKm}
              activeDay={activeDay}
              layer={layer}
              onLayerChange={setLayer}
              activeEle={activeEle}
              routeName={route.name}
            />
          </div>
          <div className="h-[26vh] min-h-[190px] shrink-0 xl:h-auto xl:min-h-0 xl:flex-[35]">
            <ProfilePane
              profile={profile}
              milestones={milestones}
              activeKm={activeKm}
              activeDay={activeDay}
              dayRanges={dayRanges}
              onHover={setActiveKm}
            />
          </div>
        </div>

        {/* 右栏：决策内容，独立滚动 */}
        {/*
            右栏：内部滚动**只在 xl**。
            移动端交给整页滚动 —— 否则又变成"上面的固定、下面的在小框里滚"。
          */}
        <div className="space-y-3 p-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          {riskSlot}
          {kpiSlot}

          {/*
            长距离路线的单位提醒。

            用「天」当规划单位，对 20 天以内的线是对的；但 Via Alpina 是 116–150 天、
            GR10 是 45–60 天 —— 这类线几乎没人一次走完，都是分段走。
            界面上的「推荐耗时」「出发日窗口」全部按全程算，不说清楚会让人
            误以为这站不切实际（或者真的想请三个月假）。

            正式的分段模型（sections[]）需要逐段里程与宿营点，属于后续工作；
            在那之前先如实说明「这里的口径是全程」，而不是把它藏起来。
          */}
          {route.intensity.daysMin !== null && route.intensity.daysMin >= 20 && (
            <p className="rounded-lg border border-line bg-white/60 px-3 py-2 text-[11.5px] leading-relaxed text-ink-faint shadow-[var(--shadow-card)]">
              <b className="font-medium text-ink-soft">长距离路线：</b>
              全程 {route.intensity.daysMin}
              {route.intensity.daysMax !== null && route.intensity.daysMax !== route.intensity.daysMin
                ? `–${route.intensity.daysMax}`
                : ""}{" "}
              天。这里的天数与推荐窗口都按<b className="font-medium text-ink-soft">全程</b>计算 ——
              多数人是分段走的，按你实际要走的区间重新估天数更准。
            </p>
          )}

          {/* 实景照片：放在 KPI 之后、逐日分段之前。
              做计划的人先看数字（多远、多高、几天），紧接着想确认
              「这条线到底长什么样」——风景是决定去不去的直接依据，
              但不能盖过准入判定，所以不放在整栏最顶上。 */}
          <PhotoStrip photos={route.photos} />

          {/* §3.1 逐日分段矩阵 */}
          <section>
            <SectionTitle
              title="逐日分段"
              hint={
                activeDay === null
                  ? "点一天，地图与剖面同时高亮该段"
                  : `D${activeDay} 已高亮 · 其余段淡出`
              }
              action={
                activeDay !== null ? (
                  <button
                    type="button"
                    onClick={() => setActiveDay(null)}
                    className="text-[11.5px] text-brand hover:underline"
                  >
                    取消
                  </button>
                ) : undefined
              }
            />
            <DayItinerary
              days={route.altitudeProfile}
              camps={route.logistics.camps}
              routeMaxAlt={route.intensity.maxAltitudeM}
              activeDay={activeDay}
              onSelect={selectDay}
            />
          </section>

          {/* §3.5 多海拔微气候 */}
          <section>
            <SectionTitle
              title="多海拔微气候"
              hint={weather ? undefined : weatherHasCoord ? "暂时取不到" : "无坐标"}
            />
            {weather ? (
              <WeatherPanel
                route={route}
                days={weather.days}
                refAltM={weather.demElevation}
                refLabel={weatherLabel}
                source={weather.source}
              />
            ) : (
              <p className="rounded-lg border border-dashed border-line bg-white px-3 py-2.5 text-[12.5px] text-ink-faint">
                {weatherHasCoord
                  ? "天气数据源暂时没有响应，刷新页面或稍后再试。路线本身的数据不受影响。"
                  : "这条线还没有坐标数据，无法取天气。"}
              </p>
            )}
          </section>

          {/* §3.4 准入 */}
          {policySlot}

          {/* §3.7 到达与住宿 —
              放在准入之后、装备之前：先把「能不能进」说清楚，再讲怎么去、住哪。
              这个位置也是用户排行程时的自然顺序：定下能去 → 查机票 → 订前一晚的房。 */}
          <section>
            <SectionTitle
              title="到达与住宿"
              hint={route.access.lodging.length > 0 ? `${route.access.lodging.length} 个可住点` : undefined}
            />
            <div className="rounded-lg border border-line bg-white p-3.5 shadow-[var(--shadow-card)]">
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {[
                  { k: "最近机场", v: route.access.nearestAirport },
                  { k: "最近城市", v: route.access.nearestCity },
                  {
                    k: "进城车程",
                    v:
                      route.access.driveHoursFromCity === null
                        ? null
                        : `${route.access.driveHoursFromCity} 小时`,
                  },
                  {
                    k: "可自驾",
                    v:
                      route.access.selfDriveOk === null
                        ? null
                        : route.access.selfDriveOk
                          ? "可以"
                          : "不可以",
                  },
                  {
                    k: "需包车",
                    v:
                      route.access.charterNeeded === null
                        ? null
                        : route.access.charterNeeded
                          ? "需要"
                          : "不需要",
                  },
                ].map((f) => (
                  <div key={f.k} className="min-w-0">
                    <div className="text-[11px] tracking-wide text-ink-faint">{f.k}</div>
                    <div className="mt-0.5 truncate text-[12.5px] text-ink-soft" title={f.v ?? ""}>
                      {f.v ?? <span className="italic text-ink-faint/80">未核实</span>}
                    </div>
                  </div>
                ))}
              </div>

              {/*
                地面交通的真实说法放这里，而不是塞进上面的键值格。
                研究收上来的是「JR 纪伊田边站 2 号站台 6:16 发车、¥970」这种句子，
                压成一个「有巴士」的标签等于把最有用的信息扔掉。
              */}
              {route.access.note && (
                <p className="mt-3 border-t border-line-soft pt-2.5 text-[12.5px] leading-relaxed text-ink-soft">
                  {route.access.note}
                </p>
              )}

              {route.access.lodging.length > 0 && (
                <div className="mt-3 border-t border-line-soft pt-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[11.5px] font-medium text-ink-faint">起终点附近可住</p>
                    <p className="text-[10.5px] text-ink-faint/80">OSM 标注 · 无价格与评价</p>
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {route.access.lodging.map((l) => (
                      <li key={`${l.name}-${l.at}-${l.url}`} className="flex items-baseline gap-2 text-[12px]">
                        <span className="w-8 shrink-0 text-[10.5px] text-ink-faint">{l.at}</span>
                        <span className="w-14 shrink-0 text-right font-mono tabular-nums text-[11px] text-ink-faint">
                          {l.distanceKm.toFixed(1)}km
                        </span>
                        <span className="shrink-0 rounded border border-line px-1 text-[10.5px] text-ink-faint">
                          {l.kind}
                        </span>
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="min-w-0 truncate text-ink-soft underline-offset-2 hover:text-brand hover:underline"
                          title={`在 OpenStreetMap 上查看「${l.name}」`}
                        >
                          {l.name}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>

          {/* §3.6 装备 */}
          <section>
            <SectionTitle title="装备准备度" hint={`${route.experience.gearEssential.length} 项`} />
            <GearPanel routeId={route.id} routeName={route.name} items={route.experience.gearEssential} />
          </section>

          {/*
            实测 —— **必须**排在有出处的硬情报之后。
            若提到「准入与许可」上面，读者会先读到"我 10 月 15 号进去了"、
            后读到"这条线当前禁止进入"；顺序反过来，结论就反过来了。
          */}
          {communitySlot}

          {/* §3.7 来源 */}
          {sourcesSlot}
        </div>
      </div>

      {/*
        常驻底栏，**不放在右栏的滚动内容里**。
        用户最可能截图分享的就是这一页 —— 页脚要是跟着右栏滚走了，
        截图里就永远看不到域名和来源署名，而那正是最该出现的场合。
      */}
      <SiteFooter variant="bar" />
    </div>
  );
}

function SectionTitle({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-faint">{title}</h2>
      <span className="flex items-center gap-2 text-[11.5px] text-ink-faint">
        {hint}
        {action}
      </span>
    </div>
  );
}
