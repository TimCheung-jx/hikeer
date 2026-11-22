import Link from "next/link";
import { notFound } from "next/navigation";

import { Logo } from "@/components/Logo";
import { availabilityFor, VERDICT_META } from "@/lib/availability";
import { getRouteById } from "@/lib/db";
import { altShort, metres, permitSummary, shortDate, UNKNOWN } from "@/lib/display";
import { GUIDE_LABEL, PERMIT_STATUS_LABEL } from "@/lib/schema";

/**
 * 打印 / 存为 PDF 版
 * ==================
 *
 * 用户要「离线 PDF 攻略」。做真正的 PDF 生成要引一个渲染器，
 * 而**浏览器自带的打印到 PDF** 质量更好、还不用装依赖 ——
 * 所以这一页不做 PDF，只做一版**专门为纸面排版优化的指南**，
 * 用户按 ⌘P 就是 PDF。
 *
 * 纸面排版的关键约束（和屏幕完全相反）：
 *   ① 地图不能依赖网络瓦片 —— 打印时瓦片常常加载不出来，
 *      所以这里画**矢量轨迹示意图**，不引 Leaflet
 *   ② 不能有交互控件 —— 勾选框、折叠、按钮全部换成静态文字
 *   ③ 一页放得下核心信息 —— 分区紧凑，去掉所有留白装饰
 */

export const dynamic = "force-dynamic";

export default async function PrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const route = getRouteById(id);
  if (!route) notFound();

  const raw = Array.isArray(sp.start) ? sp.start[0] : sp.start;
  const startISO = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;

  const daysNeeded = route.intensity.daysMax ?? route.intensity.daysMin ?? 3;
  const availability = startISO ? availabilityFor(route, startISO, daysNeeded) : null;
  const summary = permitSummary(route);
  const g = route.geometry;

  // 矢量轨迹图：把经纬度投到 0..1 的方框里。
  // 只做等距圆柱投影 —— 对一条几十公里的线，形变可以忽略。
  const lats = g.track.map((p) => p[0]);
  const lons = g.track.map((p) => p[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const spanLat = maxLat - minLat || 0.001;
  const spanLon = maxLon - minLon || 0.001;
  const span = Math.max(spanLat, spanLon);
  const padLat = (span - spanLat) / 2;
  const padLon = (span - spanLon) / 2;
  const W = 460;
  const H = 300;
  const px = (lon: number) => ((lon - minLon + padLon) / span) * W;
  const py = (lat: number) => H - ((lat - minLat + padLat) / span) * H;
  const trackPath =
    g.track.length >= 2
      ? g.track.map(([la, lo], i) => `${i === 0 ? "M" : "L"}${px(lo).toFixed(1)},${py(la).toFixed(1)}`).join(" ")
      : null;

  return (
    <div className="mx-auto max-w-[820px] bg-white px-8 py-8 print:px-0 print:py-0">
      {/* 屏幕上的操作条，打印时消失 */}
      <div className="mb-6 flex items-center gap-3 print:hidden">
        <Link href={`/?open=${route.id}`} className="text-[12.5px] text-brand hover:underline">
          ← 回到页面
        </Link>
        <span className="text-[12.5px] text-ink-faint">
          按 ⌘P / Ctrl+P 存为 PDF。这一页已按纸面排版：不含交互控件与在线地图。
        </span>
      </div>

      {/* ── 页眉 ── */}
      <header className="border-b-2 border-ink pb-3">
        {/*
          纸面上也要有产品标识。LOGO 是黑白的，打印出来正好。
          这里**不**放"生成于今天"—— 那会在渲染路径里引入 new Date()，
          而页脚已经有「核实于」的日期，对读者更有意义：它说的是这份情报多新，
          不是这张纸什么时候打出来的。
        */}
        <div className="mb-2">
          <Logo size="xs" href={null} />
        </div>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">{route.name}</h1>
        <p className="mt-1 text-[12px] text-ink-soft">
          {route.location.regionGroup} · {route.location.area} · {route.trail.type}
          {startISO && ` · 计划出发 ${startISO}`}
        </p>
      </header>

      {/* ── 出发日判定 ── */}
      {availability && (
        <div
          className={`mt-4 rounded border px-3 py-2 ${
            availability.verdict === "blocked"
              ? "border-danger/40 bg-danger-soft/50"
              : "border-line bg-paper"
          }`}
        >
          <div className="text-[13px] font-semibold text-ink">
            {VERDICT_META[availability.verdict].icon} 出发日判定：{availability.headline}
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">{availability.reasons.join("；")}</p>
        </div>
      )}

      {/* ── 关键数字 ── */}
      <div className="mt-4 grid grid-cols-4 gap-3 border-y border-line py-3">
        {[
          { label: "里程", value: route.intensity.distanceKm !== null ? `${route.intensity.distanceKm} km` : UNKNOWN },
          {
            label: "天数",
            value:
              route.intensity.daysMin && route.intensity.daysMax
                ? `${route.intensity.daysMin}–${route.intensity.daysMax} 天`
                : UNKNOWN,
          },
          { label: "累计爬升", value: metres(route.intensity.totalAscentM) },
          { label: "最高海拔", value: altShort(route.intensity.maxAltitudeM) },
        ].map((s) => (
          <div key={s.label}>
            <div className="text-[10.5px] text-ink-faint">{s.label}</div>
            <div className="font-mono text-[15px] font-semibold tabular-nums text-ink">{s.value}</div>
          </div>
        ))}
      </div>

      {/* ── 轨迹 + 剖面 ── */}
      <section className="mt-4">
        <h2 className="mb-2 text-[13px] font-semibold text-ink">轨迹与地形</h2>
        <div className="flex gap-4">
          {trackPath ? (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-[220px] w-[340px] shrink-0 rounded border border-line"
              role="img"
              aria-label="轨迹示意图"
            >
              <rect width={W} height={H} fill="#faf9f6" />
              <path
                d={trackPath}
                fill="none"
                stroke="#b3261e"
                strokeWidth={2}
                strokeDasharray={g.quality === "osm_waypoints" ? "6 5" : undefined}
                strokeLinejoin="round"
              />
              {g.waypoints.map((w) => (
                <g key={`${w.name}-${w.lat}`}>
                  <circle
                    cx={px(w.lon)}
                    cy={py(w.lat)}
                    r={3.5}
                    fill={w.kind === "summit" ? "#c0392b" : w.kind === "pass" ? "#c2620a" : "#2f6fed"}
                    stroke="#fff"
                    strokeWidth={1}
                  />
                  <text x={px(w.lon) + 5} y={py(w.lat) + 3} fontSize={9} fill="#3a3a36">
                    {w.name.slice(0, 7)}
                  </text>
                </g>
              ))}
            </svg>
          ) : (
            <div className="flex h-[220px] w-[340px] shrink-0 items-center justify-center rounded border border-dashed border-line text-[11px] text-ink-faint">
              无轨迹数据
            </div>
          )}

          {g.elevation.length >= 8 ? (
            <svg viewBox="0 0 340 220" className="h-[220px] flex-1" role="img" aria-label="地形剖面">
              {(() => {
                const alts = g.elevation.map((e) => e.altM);
                const lo = Math.min(...alts);
                const hi = Math.max(...alts);
                const maxKm = g.elevation[g.elevation.length - 1].km || 1;
                const y = (a: number) => 200 - ((a - lo) / Math.max(hi - lo, 1)) * 175;
                const x = (km: number) => (km / maxKm) * 330 + 5;
                const line = g.elevation
                  .map((e, i) => `${i === 0 ? "M" : "L"}${x(e.km).toFixed(1)},${y(e.altM).toFixed(1)}`)
                  .join(" ");
                return (
                  <>
                    <path d={`${line} L340,205 L5,205 Z`} fill="#e8eef2" />
                    <path d={line} fill="none" stroke="#4a6b7c" strokeWidth={1.4} />
                    <text x={5} y={12} fontSize={9} fill="#8a8a84">
                      最高 {hi}m / 最低 {lo}m
                    </text>
                    <text x={5} y={216} fontSize={9} fill="#8a8a84">
                      0km
                    </text>
                    <text x={300} y={216} fontSize={9} fill="#8a8a84">
                      {maxKm.toFixed(0)}km
                    </text>
                  </>
                );
              })()}
            </svg>
          ) : (
            <div className="flex h-[220px] flex-1 items-center justify-center rounded border border-dashed border-line text-[11px] text-ink-faint">
              无地形数据
            </div>
          )}
        </div>
        <p className="mt-1.5 text-[10.5px] text-ink-faint">
          {g.quality === "osm_relation"
            ? "轨迹为 OpenStreetMap 实测测绘路线。"
            : g.quality === "osm_routed"
              ? "轨迹为沿 OSM 已测绘山径求解的路径，实际走法可能不同。"
              : "轨迹为点位之间的直线连线，仅供定位参考，切勿据此导航。"}
          {" "}地形高程为 Copernicus DEM 采样。
        </p>
      </section>

      {/* ── 逐日行程 ── */}
      {route.altitudeProfile.length > 0 && (
        <section className="mt-4">
          <h2 className="mb-2 text-[13px] font-semibold text-ink">逐日行程</h2>
          <table className="w-full border-collapse text-[11.5px]">
            <thead>
              <tr className="border-b border-line text-left text-[10.5px] text-ink-faint">
                <th className="py-1 pr-2 font-normal">天</th>
                <th className="py-1 pr-2 text-right font-normal">里程</th>
                <th className="py-1 pr-2 text-right font-normal">爬升</th>
                <th className="py-1 pr-2 text-right font-normal">当日最高</th>
                <th className="py-1 pr-2 text-right font-normal">营地海拔</th>
                <th className="py-1 font-normal">营地</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {route.altitudeProfile.map((d) => (
                <tr key={d.day} className="border-b border-line-soft">
                  <td className="py-1 pr-2 text-ink-faint">D{d.day}</td>
                  <td className="py-1 pr-2 text-right">{d.distanceKm ?? UNKNOWN}</td>
                  <td className="py-1 pr-2 text-right">{d.ascentM !== null ? `${d.ascentM}m` : UNKNOWN}</td>
                  <td className="py-1 pr-2 text-right">{altShort(d.maxAltM)}</td>
                  <td className="py-1 pr-2 text-right font-semibold">{altShort(d.campAltM)}</td>
                  <td className="py-1 font-sans">{d.campName ?? "未核实"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* ── 准入 ── */}
      <section className="mt-4">
        <h2 className="mb-2 text-[13px] font-semibold text-ink">
          准入与许可
          <span className="ml-2 text-[11px] font-normal text-ink-faint">
            {route.permit.status ? PERMIT_STATUS_LABEL[route.permit.status] : "未核实"}
          </span>
        </h2>

        {route.permit.requirements.length > 0 ? (
          <table className="w-full border-collapse text-[11.5px]">
            <tbody>
              {route.permit.requirements.map((r, i) => (
                <tr key={`${r.name}-${i}`} className="border-b border-line-soft align-top">
                  <td className="w-[130px] py-1.5 pr-3 font-medium text-ink">
                    {r.name}
                    {r.mandatory === true && <span className="ml-1 text-danger">必须</span>}
                    {r.free === true && <span className="ml-1 text-ok">免费</span>}
                  </td>
                  <td className="py-1.5 text-ink-soft">
                    {[
                      r.where && `地点：${r.where}`,
                      r.cost && `费用：${r.cost}`,
                      r.leadTime && `耗时：${r.leadTime}`,
                      r.materials.length > 0 && `材料：${r.materials.join("、")}`,
                      r.ageLimit && `限制：${r.ageLimit}`,
                    ]
                      .filter(Boolean)
                      .join("　")}
                    {r.note && <div className="mt-0.5 text-[10.5px] text-ink-faint">{r.note}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[11.5px] leading-relaxed text-ink-soft">{route.permit.how ?? "未核实。"}</p>
        )}

        <p className="mt-1.5 text-[11px] font-medium text-ink">{summary.text}</p>
      </section>

      {/* ── 装备 ── */}
      <section className="mt-4">
        <h2 className="mb-2 text-[13px] font-semibold text-ink">装备清单</h2>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5">
          {route.experience.gearEssential.map((item) => (
            <li key={item} className="flex gap-1.5 text-[11.5px] text-ink-soft">
              <span aria-hidden>☐</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── 安全 ── */}
      <section className="mt-4">
        <h2 className="mb-2 text-[13px] font-semibold text-ink">下撤与通讯</h2>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11.5px]">
          <div>
            <span className="text-ink-faint">下撤路线：</span>
            <span className="text-ink-soft">
              {route.safety.escapeRoutes.length > 0 ? route.safety.escapeRoutes.join("；") : "未核实"}
            </span>
          </div>
          <div>
            <span className="text-ink-faint">最近医院：</span>
            <span className="text-ink-soft">{route.safety.nearestHospital ?? "未核实"}</span>
          </div>
          <div>
            <span className="text-ink-faint">卫星通讯：</span>
            <span className="text-ink-soft">
              {route.safety.satelliteRequired === null
                ? "未核实"
                : route.safety.satelliteRequired
                  ? "建议携带"
                  : "非必需"}
            </span>
          </div>
          <div>
            <span className="text-ink-faint">手机信号：</span>
            <span className="text-ink-soft">{route.safety.signalCoverage ?? "未核实"}</span>
          </div>
          <div>
            <span className="text-ink-faint">向导：</span>
            <span className="text-ink-soft">
              {route.permit.guideRequired ? GUIDE_LABEL[route.permit.guideRequired] : "未核实"}
            </span>
          </div>
          <div>
            <span className="text-ink-faint">最近城市：</span>
            <span className="text-ink-soft">{route.access.nearestCity ?? "未核实"}</span>
          </div>
          <div>
            <span className="text-ink-faint">最近机场：</span>
            <span className="text-ink-soft">{route.access.nearestAirport ?? "未核实"}</span>
          </div>
        </div>

        {/*
          纸面上最该保留的两块：怎么到登山口、前一晚能住哪。
          山里没信号，手机上的页面打不开，这两行是这份纸真正被用上的地方。
        */}
        {route.access.note && (
          <p className="mt-1.5 text-[10px] leading-snug text-ink-soft">
            <span className="text-ink-faint">地面交通：</span>
            {route.access.note}
          </p>
        )}
        {route.access.lodging.length > 0 && (
          <p className="mt-1 text-[10px] leading-snug text-ink-soft">
            <span className="text-ink-faint">起终点附近可住（OSM 标注，无价格与评价）：</span>
            {route.access.lodging
              .slice(0, 4)
              .map((l) => `${l.at} ${l.distanceKm.toFixed(1)}km ${l.name}（${l.kind}）`)
              .join("；")}
          </p>
        )}
      </section>

      {/* ── 来源 ── */}
      <section className="mt-4 border-t border-line pt-2">
        <h2 className="mb-1.5 text-[11px] font-semibold text-ink">
          来源（{route.provenance.sources.length} 条 · 核实于 {shortDate(route.provenance.lastVerifiedAt)}）
        </h2>
        <ol className="space-y-0.5 text-[10px] text-ink-faint">
          {route.provenance.sources.map((s, i) => (
            <li key={i} className="leading-snug">
              [{i + 1}] {s.site} · {s.title} · {s.url}
            </li>
          ))}
        </ol>
      </section>

      <p className="mt-4 border-t border-line pt-2 text-[10px] leading-relaxed text-ink-faint">
        hikeer · 本页信息来自公开来源并逐条可回溯。标「未核实」的字段表示我们没能找到可靠出处，
        请勿理解为「没问题」。准入状态会变化，出发前请再查一次官方公告。
        轨迹与点位 © OpenStreetMap contributors（ODbL），地形高程 © Open-Meteo / Copernicus DEM。
      </p>
    </div>
  );
}
