"use client";

import { useCallback, useMemo, useRef } from "react";

import {
  SLOPE_COLOR,
  SLOPE_LABEL,
  slopeBand,
  type Milestone,
  type TrackPoint,
} from "@/lib/trackmath";

/**
 * 海拔剖面（左栏下 35%）
 * =====================
 *
 * 产品规范 §3.1：
 *   - 渐变填充的面积曲线 + 里程碑标注
 *   - 悬停输出「里程 / 当前海拔 / 坡度」
 *   - 悬停即驱动地图定位点（MAP_MARKER_MOVE）
 *
 * ── 坡度用"热力带"而不是给曲线染色 ──
 *
 * 把曲线按坡度染色会毁掉海拔本身的读法 —— 海拔和坡度是两个维度，
 * 挤在同一条线上会互相干扰。所以海拔走曲线，坡度走曲线**下方一条独立的窄带**。
 * 眼睛扫一眼带子就知道哪几段是硬爬升。
 */

const W = 1000;
const H = 240;
const PAD_TOP = 28;
const PAD_BOTTOM = 46;
const PAD_LEFT = 52;
const PAD_RIGHT = 16;

interface Props {
  profile: TrackPoint[];
  milestones: Milestone[];
  activeKm: number | null;
  activeDay: number | null;
  dayRanges: { day: number; from: number; to: number }[];
  onHover: (km: number | null) => void;
}

export function ProfilePane({
  profile,
  milestones,
  activeKm,
  activeDay,
  dayRanges,
  onHover,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);

  const geom = useMemo(() => {
    const pts = profile.filter((p) => p.ele !== null);
    /*
     * 原来门槛是 8 个点，不足就整块画「没有 DEM 采样，无法绘制地形剖面」。
     * 那些「点位示意连线」的路线（玉山 7 点、劳加维格 4 点、京那巴鲁 4 点、
     * 林贾尼 3 点、四垭口 5 点）因此整块空白 —— 可它们其实是有高程的，
     * 只是采样点少：4 个点画出来的折线依然能看出「先升后降」。
     *
     * 改成 ≥2 就画，但标记 `sparse`，在图例旁明确写「点位估算剖面」。
     * 空着不给信息，画出来又不说清楚，两种都不对；画出来并说明来源才对。
     */
    if (pts.length < 2) return null;

    const total = profile[profile.length - 1].dist;
    const alts = pts.map((p) => p.ele!);
    const lo = Math.min(...alts);
    const hi = Math.max(...alts);
    const span = Math.max(hi - lo, 200);
    const yMin = lo - span * 0.12;
    const yMax = hi + span * 0.12;
    const innerW = W - PAD_LEFT - PAD_RIGHT;
    const innerH = H - PAD_TOP - PAD_BOTTOM;

    /*
     * ⚠ 坐标必须取整到 2 位小数。
     *
     * 之前直接把完整浮点写进 SVG 属性，结果服务端渲染出
     * `x="419.05042041316165"` 而客户端算出 `419.0504204131618` ——
     * 两个 double 的最后几位不同，React 判定 hydration 失败并整棵子树重绘。
     *
     * 而且这些精度本来就没有意义：亚像素在屏幕上不可见，
     * 白白让 HTML 变大。**凡是写进 DOM 属性的浮点，都该按显示精度截断。**
     */
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const x = (km: number) => r2(PAD_LEFT + (km / total) * innerW);
    const y = (alt: number) => r2(PAD_TOP + (1 - (alt - yMin) / (yMax - yMin)) * innerH);

    const line = pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.dist).toFixed(1)},${y(p.ele!).toFixed(1)}`)
      .join(" ");
    const area = `${line} L${PAD_LEFT + innerW},${PAD_TOP + innerH} L${PAD_LEFT},${PAD_TOP + innerH} Z`;

    /*
     * ⚠ 刻度循环**必须带容差**，否则会触发水合失败。
     *
     * `total` 是浮点计算的结果（`trackTotal × (routeTotal / trackTotal)`），
     * 数学上恰好等于路线里程，浮点上不一定。实测雨崩：
     *
     *     服务端 total = 50
     *     客户端 total = 49.99999999999999
     *
     * 原因是 **Node 和 Chrome 的 V8 对 `Math.sin/cos` 的实现有末位差异**
     * （ECMAScript 不要求这些函数正确舍入），haversine 累加 400 个点后
     * 把这点差异放大到 1e-14 量级。
     *
     * 后果不是"少一个刻度"这么简单：`50 <= total` 在服务端为真、客户端为假，
     * 两边 SVG 元素数量不同，**React 判定 hydration 失败并重绘整棵子树**。
     *
     * 容差取 1e-6 km = 1 毫米，远小于任何真实的里程差别，
     * 又远大于浮点噪声（1e-14）。**凡是拿计算出来的浮点做边界比较，都要这样。**
     */
    const EPS = 1e-6;

    // 等高线刻度
    const step = span > 2500 ? 1000 : span > 1000 ? 500 : 250;
    const ticks: number[] = [];
    for (let v = Math.ceil(yMin / step) * step; v <= yMax + EPS; v += step) ticks.push(v);

    // 里程刻度
    const kmStep = total > 120 ? 30 : total > 60 ? 20 : total > 25 ? 10 : 5;
    const kmTicks: number[] = [];
    for (let v = 0; v <= total + EPS; v += kmStep) kmTicks.push(v);

    return {
      pts,
      total,
      lo,
      hi,
      x,
      y,
      line,
      area,
      ticks,
      kmTicks,
      innerW,
      innerH,
      sparse: pts.length < 8,
    };
  }, [profile]);

  const scrub = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || !geom) return;
      const rect = svg.getBoundingClientRect();
      const ratio = Math.max(0, Math.min((clientX - rect.left) / rect.width, 1));
      // 反解：视口比例 → viewBox 坐标 → 里程
      const vbX = ratio * W;
      const innerW = W - PAD_LEFT - PAD_RIGHT;
      const km = Math.max(0, Math.min(((vbX - PAD_LEFT) / innerW) * geom.total, geom.total));
      onHover(km);
    },
    [geom, onHover],
  );

  if (!geom) {
    return (
      <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-line bg-white">
        <span className="text-[12.5px] text-ink-faint">没有 DEM 采样，无法绘制地形剖面</span>
      </div>
    );
  }

  const { pts, total, x, y, line, area, ticks, kmTicks, innerH } = geom;
  const bandY = PAD_TOP + innerH + 6;
  const bandH = 12;

  // 每个里程碑在轨迹上的对应点，用来把圆点钉在曲线上
  const profileOrdered = milestones.map((m) =>
    pts.reduce(
      (best, pt) => (Math.abs(pt.dist - m.dist) < Math.abs(best.dist - m.dist) ? pt : best),
      pts[0],
    ),
  );

  const activePoint =
    activeKm !== null
      ? pts.reduce((m, p) => (Math.abs(p.dist - activeKm) < Math.abs(m.dist - activeKm) ? p : m), pts[0])
      : null;

  return (
    <div className="flex h-full w-full flex-col">
      {/*
        坡度图例放在**正常流**里，而不是绝对定位压在图上。
        之前它固定在右下角，正好压住 km 刻度 —— 两个图层抢同一块地方，
        无论怎么调位置都会在某个屏幕尺寸下撞上。用 flex 分行才是根治。
      */}
      <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="text-[11px] font-medium text-ink-faint">
          坡度
          <span className="ml-1.5 font-normal text-ink-faint/80">
            每格一天，颜色表示该段的陡缓
          </span>
          {geom.sparse && (
            <span
              className="ml-2 rounded-[3px] bg-warn/10 px-1.5 py-[1px] font-normal text-warn"
              title={`只有 ${geom.pts.length} 个高程采样点，是沿点位连线采的，不是实测剖面`}
            >
              点位估算剖面 · {geom.pts.length} 个高程点
            </span>
          )}
        </span>
        <div className="flex items-center gap-2.5 text-[10px] text-ink-faint">
          {(Object.keys(SLOPE_LABEL) as (keyof typeof SLOPE_LABEL)[]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2 w-2.5 rounded-[1px]"
                style={{ background: SLOPE_COLOR[k] }}
              />
              {SLOPE_LABEL[k]}
            </span>
          ))}
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-full w-full cursor-crosshair touch-none select-none"
        onMouseMove={(e) => scrub(e.clientX)}
        onMouseLeave={() => onHover(null)}
        role="img"
        aria-label="地形剖面，可拖动联动地图"
      >
        <defs>
          <linearGradient id="hikeer-elev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* 海拔网格 */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_LEFT} x2={W - PAD_RIGHT} y1={y(v)} y2={y(v)} stroke="#e2e8f0" strokeWidth={1} />
            <text
              x={PAD_LEFT - 7}
              y={y(v) + 3.5}
              textAnchor="end"
              fontSize={10}
              fill="#64748b"
              fontFamily="var(--font-mono)"
            >
              {v}
            </text>
          </g>
        ))}

        {/* 选中那天的里程区间 */}
        {activeDay !== null &&
          (() => {
            const r = dayRanges.find((d) => d.day === activeDay);
            if (!r) return null;
            return (
              <rect
                x={x(r.from)}
                y={PAD_TOP - 6}
                width={Math.max(Math.round((x(r.to) - x(r.from)) * 100) / 100, 1.5)}
                height={innerH + 12}
                fill="#2563eb"
                opacity={0.1}
              />
            );
          })()}

        {/* 渐变面积 + 曲线 */}
        <path d={area} fill="url(#hikeer-elev)" />
        <path d={line} fill="none" stroke="#2563eb" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />

        {/* 坡度热力带 */}
        {pts.map((p, i) => {
          const next = pts[i + 1];
          if (!next) return null;
          const band = slopeBand(p.grade);
          const w = Math.max(Math.round((x(next.dist) - x(p.dist)) * 100) / 100, 0.6);
          return (
            <rect
              /*
               * ⚠ 不能只用 dist 当 key。
               *
               * 轨迹里如果有**重复坐标点**（OSM way 在路口复用节点时很常见），
               * 两个点的 dist 完全相同 → key 冲突 → React 报
               * "Encountered two children with the same key"。
               * 崎藏沟的轨迹就会触发。
               */
              key={`${i}-${p.dist}`}
              x={x(p.dist)}
              y={bandY}
              width={w}
              height={bandH}
              fill={SLOPE_COLOR[band]}
              opacity={activeDay !== null && p.dayId !== activeDay ? 0.25 : 0.85}
            />
          );
        })}
        {/* 里程刻度 */}
        {kmTicks.map((v) => (
          <text
            key={v}
            x={x(v)}
            y={H - 12}
            textAnchor={v === 0 ? "start" : "middle"}
            fontSize={10}
            fill="#64748b"
            fontFamily="var(--font-mono)"
          >
            {v}km
          </text>
        ))}

        {/* 里程碑 */}
        {milestones.map((m, i) => {
          /*
           * ⚠ 圆点必须落在**曲线上**，不能用里程碑自带的海拔。
           *
           * 营地海拔是核实过的（冈仁波齐止热寺 5,060m），而 DEM 在轨迹上那一公里
           * 只有约 4,780m —— 差两百多米。拿核实海拔去定位，圆点会悬在曲线外面，
           * 而剖面上一个不在线上的点，读者只会以为图画错了。
           *
           * 所以圆点用**轨迹高程**定位（保证在线上），名字与海拔放在标签里。
           * 两者的差异是我们一直在标注的东西（DEM vs 手填），不该在这里再制造一次混淆。
           */
          const onCurve = profileOrdered[i]?.ele ?? null;
          if (onCurve === null) return null;
          const cx = x(m.dist);
          const cy = y(onCurve);

          /*
           * 标签上下交替，避免相邻两个挤在一起。
           * 但交替不能死板 —— 末尾的里程碑往往在全程最低处（出山那一段），
           * 往下标就会掉进坡度带和里程刻度里。所以碰到边界就翻到另一侧。
           */
          const wantAbove = i % 2 === 0;
          const above = wantAbove
            ? cy - 30 >= PAD_TOP // 上方放得下
            : cy + 38 > bandY - 2 // 下方放得下（bandY 是坡度带顶边）
              ? true
              : false;
          const dim = activeDay !== null && m.dayId !== null && m.dayId !== activeDay;
          // key 带上下标：同名同距离的两个里程碑并不违反数据约束
          return (
            <g key={`${i}-${m.name}-${m.dist}`} opacity={dim ? 0.3 : 1}>
              <line
                x1={cx}
                x2={cx}
                y1={cy}
                y2={cy + (above ? -22 : 22)}
                stroke="#94a3b8"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle cx={cx} cy={cy} r={4} fill="#ffffff" stroke="#2563eb" strokeWidth={2} />
              {/*
                两端的里程碑要改锚点：居中会让半个标签跑到画布外被裁掉，
                而首尾两个里程碑（"洛绒牛场""卡斯村"）正好都贴着端点。
              */}
              <text
                x={cx}
                y={cy + (above ? -26 : 34)}
                textAnchor={cx < 70 ? "start" : cx > W - 70 ? "end" : "middle"}
                fontSize={10}
                fill="#334155"
                fontWeight={500}
              >
                {m.name.replace(/[（(].*?[)）]/g, "").slice(0, 9)}
              </text>
            </g>
          );
        })}

        {/* 最高点标注 */}
        <circle cx={x(pts.reduce((m, p) => (p.ele! > m.ele! ? p : m), pts[0]).dist)} cy={y(geom.hi)} r={4} fill="#dc2626" />
        <text
          x={x(pts.reduce((m, p) => (p.ele! > m.ele! ? p : m), pts[0]).dist) + 8}
          y={y(geom.hi) + 4}
          fontSize={11}
          fontWeight={600}
          fill="#dc2626"
          fontFamily="var(--font-mono)"
        >
          {geom.hi}m
        </text>

        {/* 游标 */}
        {activeKm !== null && (
          <line
            x1={x(activeKm)}
            x2={x(activeKm)}
            y1={PAD_TOP - 6}
            y2={bandY + bandH}
            stroke="#dc2626"
            strokeWidth={1.5}
          />
        )}
      </svg>

      {/* 悬停读数浮层（HTML，不受 preserveAspectRatio 拉伸影响） */}
      {activePoint && activeKm !== null && (
        <div
          /* 夹在 6%~94%：贴边时居中的浮层会溢出容器 */
          className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line bg-white px-2.5 py-1.5 shadow-[var(--shadow-card-lift)]"
          style={{ left: `${Math.min(94, Math.max(6, (x(activeKm) / W) * 100))}%` }}
        >
          <div className="flex items-baseline gap-2.5 font-mono text-[11.5px] tabular-nums">
            <span className="font-semibold text-ink">{activeKm.toFixed(1)} km</span>
            {activePoint.ele !== null && (
              <span className="text-ink-soft">{Math.round(activePoint.ele)} m</span>
            )}
            {activePoint.grade !== null && (
              <span style={{ color: SLOPE_COLOR[slopeBand(activePoint.grade)] }}>
                {activePoint.grade > 0 ? "+" : ""}
                {activePoint.grade.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      )}

      </div>
    </div>
  );
}
