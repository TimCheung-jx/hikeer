"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { altShort } from "@/lib/display";
import { mapColors, palette } from "@/lib/palette";
import type { ProfileQuality } from "@/lib/schema";
import { SLOPE_COLOR, slopeBand, slopeLabel, type SlopeBand, type Milestone, type TrackPoint } from "@/lib/trackmath";
import { copy } from "@/i18n/copy";
import { useCopy, useLocale } from "@/i18n/client";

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

const COPY = copy({
  zh: {
    emptyNoProfile: "无可用剖面（未附地形数据）",
    emptyNoDem: "没有 DEM 采样，无法绘制地形剖面",
    slope: "坡度",
    slopeHint: "按距离展示沿途坡度",
    slopeUnknown: "采样不足，坡度待核",
    schematicBadge: "示意剖面 · 非实测地形",
    schematicPoints: "（{n} 个高程点）",
    schematicTitle: "剖面由点位高程或简化轨迹生成，不是实测地形，不能据此判断最高点",
    sparseBadge: "点位估算剖面 · {n} 个高程点",
    sparseTitle: "只有 {n} 个高程采样点，沿点位连线采集",
    ariaSchematic: "示意地形剖面，可拖动联动地图",
    ariaSurveyed: "地形剖面，可拖动联动地图",
  },
  en: {
    emptyNoProfile: "No usable profile (no terrain data attached)",
    emptyNoDem: "No DEM samples, so a terrain profile can't be drawn",
    slope: "Slope",
    slopeHint: "Grade by distance",
    slopeUnknown: "Grade unavailable",
    schematicBadge: "Schematic profile · not surveyed terrain",
    schematicPoints: " ({n} elevation points)",
    schematicTitle:
      "This profile is generated from waypoint elevations or a simplified track — not surveyed terrain, so don't read the high point off it",
    sparseBadge: "Waypoint-estimated profile · {n} elevation points",
    sparseTitle: "Only {n} elevation samples, taken along the waypoint line",
    ariaSchematic: "Schematic terrain profile, draggable to move the map",
    ariaSurveyed: "Terrain profile, draggable to move the map",
  },
});

const SLOPE_BANDS: SlopeBand[] = ["flat", "gentle", "steep", "very_steep"];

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
  /**
   * 剖面质量（geometry.profileQuality）。
   * surveyed = 实测地形；schematic = 示意（点位连线/简化轨迹）；none = 无可用剖面。
   * 字段缺失按 schematic 兜底 —— 宁可说「示意」，也不能把示意当实测地形宣称。
   */
  quality?: ProfileQuality | null;
  onHover: (km: number | null) => void;
}

export function ProfilePane({
  profile,
  milestones,
  activeKm,
  activeDay,
  dayRanges,
  quality,
  onHover,
}: Props) {
  const t = useCopy(COPY);
  const locale = useLocale();
  const svgRef = useRef<SVGSVGElement>(null);
  // 随容器改变坐标轴尺寸，避免手机弹窗把原本的千像素剖面和标签一起压缩。
  const [{ W, H }, setSize] = useState({ W: 640, H: 180 });
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ W: Math.round(width), H: Math.max(148, Math.round(height)) });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [profile]);
  /** 拖动/悬停时的本地位移：先在本组件内画准，再节流通知父组件（地图与右栏高亮） */
  const [localKm, setLocalKm] = useState<number | null>(null);
  const pendingKmRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastEmitRef = useRef(0);
  const draggingRef = useRef(false);

  /*
   * 字段缺失一律按 schematic 兜底：新契约还没回填到的路线（data 里目前没有
   * profileQuality）不能让 UI 继续把它当实测地形画 —— 那是质检报告 1.7 的原话。
   */
  const effectiveQuality: ProfileQuality =
    quality === "surveyed" || quality === "none" ? quality : "schematic";
  const schematic = effectiveQuality === "schematic";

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
     * 接入新契约之后，`total` 就是里程轴本身（distanceKm / profileKm / 逐日合计 /
     * 轨迹弦长 之一），由 buildTrackProfile 把轨迹一次性等比拉伸到轴上：
     * `total = trackTotal × (axisKm / trackTotal)`，数学上恰好等于轴长，
     * 浮点上仍可能差最后几位。实测雨崩：
     *
     *     服务端 total = 50
     *     客户端 total = 49.99999999999999
     *
     * 原因是 **Node 和 Chrome 的 V8 对 `Math.sin/cos` 的实现有末位差异**
     * （ECMAScript 不要求这些函数正确舍入），服务端/客户端累加出的
     * `trackTotal` 末位不同，乘回同一个 axisKm 后仍留下 1e-14 量级残差。
     *
     * 后果不是"少一个刻度"这么简单：`50 <= total` 在服务端为真、客户端为假，
     * 两边 SVG 元素数量不同，**React 判定 hydration 失败并重绘整棵子树**。
     *
     * 容差取 1e-6 km = 1 毫米，远小于任何真实的里程差别，
     * 又远大于浮点噪声（1e-14）。**凡是拿计算出来的浮点做边界比较，都要这样。**
     */
    const EPS = 1e-6;

    // 等高线刻度
    const step = Math.max(250, Math.ceil((yMax - yMin) / (innerH / 24) / 250) * 250);
    const ticks: number[] = [];
    for (let v = Math.ceil(yMin / step) * step; v <= yMax + EPS; v += step) ticks.push(v);

    // 里程刻度
    const baseStep = total > 120 ? 30 : total > 60 ? 20 : total > 25 ? 10 : 5;
    const kmStep = baseStep * Math.max(1, Math.ceil(total / baseStep / Math.max(1, Math.floor(innerW / 50))));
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
  }, [profile, W, H]);

  /**
   * 把屏幕横坐标换算成里程。
   *
   * 手指拖动时**每帧只做一次重绘**：指针事件在手机上会以 60–120Hz 密集触发，
   * 每次都 setState 会让整棵工作台（地图 + 右栏）跟着重算，手指一动就掉帧、
   * 看起来像"卡住"。这里先把位移画在本地 state（只重绘本组件），
   * 再按 ~12fps 节流通知父组件去更新地图游标与右栏高亮。
   */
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
      pendingKmRef.current = km;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const next = pendingKmRef.current;
        if (next === null) return;
        setLocalKm(next);
        const now = performance.now();
        // 拖动中 ~90ms 一次，够地图跟着走，也不抢主线程
        if (!draggingRef.current || now - lastEmitRef.current >= 90) {
          lastEmitRef.current = now;
          onHover(next);
        }
      });
    },
    [geom, onHover, W],
  );

  const endScrub = useCallback(() => {
    draggingRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    // 收尾补发最后一次位置，保证地图游标停在手指最后停留处
    const last = pendingKmRef.current;
    if (last !== null) onHover(last);
    setLocalKm(null);
  }, [onHover]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  /*
   * 没有剖面可画时，不画地形面积图，也不编造「最高点」。
   * "none" 与「剖面点不够」都落到这里：只给点位高程，或明说无可用剖面。
   */
  if (!geom || effectiveQuality === "none") {
    const points = milestones.filter((m) => m.ele !== null);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-card px-3 py-2 text-center">
        <span className="text-body text-ink-faint">
          {effectiveQuality === "none" ? t("emptyNoProfile") : t("emptyNoDem")}
        </span>
        {points.length > 0 && (
          <ul className="flex max-w-full flex-wrap justify-center gap-x-3 gap-y-1 text-ann text-ink-soft">
            {points.slice(0, 8).map((m) => (
              <li key={`${m.name}-${m.dist}`} className="whitespace-nowrap">
                {m.name.replace(/[（(].*?[)）]/g, "").slice(0, 9)} {altShort(m.ele!)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const { pts, total, x, y, line, area, ticks, kmTicks, innerH } = geom;
  const peakX = x(pts.reduce((m, p) => (p.ele! > m.ele! ? p : m), pts[0]).dist);
  const bandY = PAD_TOP + innerH + 6;
  const bandH = 16;
  // Use distance-weighted absolute grades so climbs and descents cannot cancel out.
  const bandCount = Math.max(1, Math.floor(geom.innerW / 5));
  const bins = Array.from({ length: bandCount }, () => ({ sum: 0, length: 0 }));
  const stepKm = geom.total / bandCount;
  for (let i = 1; i < pts.length; i++) {
    const point = pts[i - 1];
    if (point.grade === null || pts[i].breakBefore || !stepKm) continue;
    const stop = pts[i].dist;
    for (let j = Math.max(0, Math.floor(point.dist / stepKm)); j < bandCount && j * stepKm < stop; j++) {
      const len = Math.min(stop, (j + 1) * stepKm) - Math.max(point.dist, j * stepKm);
      bins[j].length += len;
      bins[j].sum += Math.abs(point.grade) * len;
    }
  }
  const selected = dayRanges.find(d => d.day === activeDay);
  // 同一营地可能同时是前一天终点和次日起点。为峰值和已显示的地名预留空间。
  const labelBoxes = schematic ? [] : [{
    left: peakX > W - 60 ? peakX - 55 : peakX,
    right: peakX > W - 60 ? peakX : peakX + 55,
    baseline: y(geom.hi) + 4,
  }];

  // 每个里程碑在轨迹上的对应点，用来把圆点钉在曲线上
  const profileOrdered = milestones.map((m) =>
    pts.reduce(
      (best, pt) => (Math.abs(pt.dist - m.dist) < Math.abs(best.dist - m.dist) ? pt : best),
      pts[0],
    ),
  );

  // 优先用本地拖动位置：父组件的 activeKm 有节流延迟，直接用会看到"慢半拍"
  const displayKm = localKm ?? activeKm;

  const activePoint =
    displayKm !== null
      ? pts.reduce((m, p) => (Math.abs(p.dist - displayKm) < Math.abs(m.dist - displayKm) ? p : m), pts[0])
      : null;

  return (
    <div className="flex h-full w-full flex-col">
      {/*
        坡度图例放在**正常流**里，而不是绝对定位压在图上。
        之前它固定在右下角，正好压住 km 刻度 —— 两个图层抢同一块地方，
        无论怎么调位置都会在某个屏幕尺寸下撞上。用 flex 分行才是根治。
      */}
      <div className="mb-1 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="text-ann font-medium text-ink-faint">
          {t("slope")}
          <span className="ml-1.5 font-normal text-ink-faint/80">{t(bins.some(b => b.length > 0) ? "slopeHint" : "slopeUnknown")}</span>
          {schematic ? (
            <span
              className="ml-2 rounded-[2px] bg-warn-soft px-1.5 py-px font-normal text-warn-ink"
              title={t("schematicTitle")}
            >
              {t("schematicBadge")}
              {geom.sparse ? t("schematicPoints", { n: geom.pts.length }) : ""}
            </span>
          ) : geom.sparse ? (
            <span
              className="ml-2 rounded-[2px] bg-warn-soft px-1.5 py-px font-normal text-warn-ink"
              title={t("sparseTitle", { n: geom.pts.length })}
            >
              {t("sparseBadge", { n: geom.pts.length })}
            </span>
          ) : null}
        </span>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-ann text-ink-faint lg:flex lg:flex-wrap">
          {SLOPE_BANDS.map((k) => (
            <span key={k} className="inline-flex whitespace-nowrap items-center gap-1">
              <span
                className="inline-block h-2 w-2.5 rounded-[2px]"
                style={{ background: SLOPE_COLOR[k] }}
              />
              {slopeLabel(k, locale)}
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
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          scrub(e.clientX);
        }}
        onPointerMove={(e) => {
          // 触摸只在按住时定位（否则页面滚动时会乱画），鼠标则始终跟随悬停
          if (draggingRef.current || e.pointerType === "mouse") scrub(e.clientX);
        }}
        onPointerUp={endScrub}
        onPointerCancel={endScrub}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse" && !draggingRef.current) {
            setLocalKm(null);
            pendingKmRef.current = null;
            onHover(null);
          }
        }}
        role="img"
        aria-label={schematic ? t("ariaSchematic") : t("ariaSurveyed")}
      >
        <defs>
          <linearGradient id="hikeer-elev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.brand} stopOpacity="0.28" />
            <stop offset="100%" stopColor={palette.brand} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* 海拔网格 */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_LEFT} x2={W - PAD_RIGHT} y1={y(v)} y2={y(v)} stroke={palette.line} strokeWidth={1} />
            <text
              x={PAD_LEFT - 7}
              y={y(v) + 3.5}
              textAnchor="end"
              fontSize={11}
              fill={palette.inkFaint}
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
                fill={palette.brand}
                opacity={0.1}
              />
            );
          })()}

        {/* 渐变面积 + 曲线 */}
        <path d={area} fill="url(#hikeer-elev)" />
        <path d={line} fill="none" stroke={palette.brand} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />

        {/* 坡度热力带 */}
        {bins.map(({sum, length}, i) => (
          <rect key={i} data-slope-band="" x={x(i * stepKm)} y={bandY}
            width={geom.innerW / bandCount + .2} height={bandH}
            fill={length > 0 ? SLOPE_COLOR[slopeBand(sum / length)] : "none"}
            opacity={selected && (i * stepKm >= selected.to || (i + 1) * stepKm <= selected.from) ? .25 : .9} />
        ))}
        {/* 里程刻度 */}
        {kmTicks.map((v) => (
          <text
            key={v}
            x={x(v)}
            y={H - 12}
            textAnchor={v === 0 ? "start" : x(v) > W - 30 ? "end" : "middle"}
            fontSize={11}
            fill={palette.inkFaint}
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
          const label = m.name.replace(/[（(].*?[)）]/g, "").slice(0, 9);
          const width = label.length * 12;
          const anchor = cx < 70 ? "start" : cx > W - 70 ? "end" : "middle";
          const left = cx - (anchor === "start" ? 0 : anchor === "end" ? width : width / 2);
          const right = left + width;
          const baseline = cy + (above ? -26 : 34);
          if (baseline + 5 >= bandY || baseline < 12 || labelBoxes.some((box) =>
            Math.abs(box.baseline - baseline) < 16 && left < box.right + 4 && right > box.left - 4
          )) {
            return <circle key={i} cx={cx} cy={cy} r={3} fill={palette.brand}><title>{m.name}</title></circle>;
          }
          labelBoxes.push({ left, right, baseline });
          const dim = activeDay !== null && m.dayId !== null && m.dayId !== activeDay;
          // key 带上下标：同名同距离的两个里程碑并不违反数据约束
          return (
            <g key={`${i}-${m.name}-${m.dist}`} opacity={dim ? 0.3 : 1}>
              <line
                x1={cx}
                x2={cx}
                y1={cy}
                y2={cy + (above ? -22 : 22)}
                stroke={palette.inkFaint}
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle cx={cx} cy={cy} r={4} fill={palette.card} stroke={palette.brand} strokeWidth={2} />
              {/*
                两端的里程碑要改锚点：居中会让半个标签跑到画布外被裁掉，
                而首尾两个里程碑（"洛绒牛场""卡斯村"）正好都贴着端点。
              */}
              <text
                x={cx}
                y={baseline}
                textAnchor={anchor}
                fontSize={11}
                fill={palette.inkSoft}
                fontWeight={500}
              >
                {label}
              </text>
            </g>
          );
        })}

        {/*
          最高点标注只在实测剖面出现。
          示意剖面（点位连线 / 简化轨迹）采样稀疏，标出来的「最高点」只是
          采样点的最大值，不是地形峰顶 —— 质检报告 1.4 的 34/104 就是这么来的。
        */}
        {!schematic && (
          <>
            <circle cx={peakX} cy={y(geom.hi)} r={4} fill={palette.danger} />
            <text
              x={peakX + (peakX > W - 60 ? -8 : 8)}
              textAnchor={peakX > W - 60 ? "end" : "start"}
              y={y(geom.hi) + 4}
              fontSize={11}
              fontWeight={600}
              fill={palette.danger}
              fontFamily="var(--font-mono)"
            >
              {geom.hi}m
            </text>
          </>
        )}

        {/* 游标 */}
        {displayKm !== null && (
          <line
            x1={x(displayKm)}
            x2={x(displayKm)}
            y1={PAD_TOP - 6}
            y2={bandY + bandH}
            stroke={mapColors.cursor}
            strokeWidth={1.5}
          />
        )}
      </svg>

      {/* 悬停读数浮层（HTML，不受 preserveAspectRatio 拉伸影响） */}
      {activePoint && displayKm !== null && (
        <div
          /*
            贴边时不能一律居中：浮层有 200 多 px 宽，位于 90% 处时右半边会溢出容器
            （手机上尤其明显，读数会被切掉）。按位置切换锚点 —— 靠右时右对齐，
            靠左时左对齐，中间才居中；夹取范围也收窄到 2%~98%。
          */
          className={`pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-lg border border-line bg-card px-2.5 py-1.5 shadow-card-lift ${
            (x(displayKm) / W) * 100 > 62
              ? "-translate-x-full"
              : (x(displayKm) / W) * 100 < 30
                ? ""
                : "-translate-x-1/2"
          }`}
          style={{ left: `${Math.min(98, Math.max(2, (x(displayKm) / W) * 100))}%` }}
        >
          <div className="flex items-baseline gap-2.5 font-mono text-aux tabular-nums">
            <span className="font-semibold text-ink">{displayKm.toFixed(1)} km</span>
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
