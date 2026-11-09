import type { Waypoint } from "@/lib/schema";

/**
 * 地形剖面图
 * ==========
 *
 * 数据来自 Copernicus DEM 沿轨迹的 140 个等距采样点 —— 所以它是**锯齿状**的，
 * 会真实地画出"爬到垭口再下到河谷"的反复起伏。
 *
 * 之前的版本每天只连一个点，画出来是一条平滑曲线，看起来像示意图而不像地形。
 * 真实的山不是那样长的。
 *
 * 没有 DEM 数据时退回用逐日海拔画阶梯线，并明确标注"逐日数据，非地形采样"。
 */

interface Props {
  /** DEM 采样：[{km, altM}] */
  elevation: { km: number; altM: number }[];
  /** 具名点位，用于在剖面上标注营地和垭口 */
  waypoints?: Waypoint[];
  /** 逐日数据，作为 DEM 缺失时的兜底 */
  dailyFallback?: { day: number; campAltM: number | null; maxAltM: number | null; distanceKm?: number | null }[];
  variant?: "spark" | "full";
  className?: string;
  /**
   * 几何数据来源。点位示意连线是**直线**，跨过的可能是实际路径没有的地形，
   * 所以沿它采样出来的剖面要明确标注"未必等于实际徒步路径"。
   */
  quality?: "official_gis" | "osm_relation" | "osm_routed" | "osm_waypoints" | "none";
}

const SPARK = { w: 320, h: 64, padY: 6 };
const FULL = { w: 620, h: 190, padTop: 26, padRight: 14, padBottom: 26, padLeft: 40 };

export function ElevationChart({
  elevation,
  waypoints = [],
  dailyFallback = [],
  variant = "spark",
  className,
  quality,
}: Props) {
  const hasDem = elevation.length >= 8;

  /* ── 兜底：用逐日数据画阶梯线，并标注这不是地形采样 ── */
  if (!hasDem) {
    return <DailyFallback days={dailyFallback} variant={variant} className={className} />;
  }

  const alts = elevation.map((e) => e.altM);
  const lo = Math.min(...alts);
  const hi = Math.max(...alts);
  const span = Math.max(hi - lo, 200);
  const yMin = lo - span * 0.12;
  const yMax = hi + span * 0.12;
  const totalKm = elevation[elevation.length - 1].km || 1;

  if (variant === "spark") {
    const { w, h, padY } = SPARK;
    const x = (km: number) => (km / totalKm) * w;
    const y = (alt: number) => padY + (1 - (alt - yMin) / (yMax - yMin)) * (h - padY * 2);
    const line = elevation.map((e, i) => `${i === 0 ? "M" : "L"}${x(e.km).toFixed(1)},${y(e.altM).toFixed(1)}`).join(" ");
    const area = `${line} L${w},${h} L0,${h} Z`;
    const peakIdx = alts.indexOf(hi);

    return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className={`h-16 w-full ${className ?? ""}`}
        role="img"
        aria-label={`地形剖面，最高 ${hi} 米，最低 ${lo} 米`}
      >
        <path d={area} fill="var(--color-alt-fill)" />
        <path
          d={line}
          fill="none"
          stroke="var(--color-alt)"
          strokeWidth={1.4}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          cx={x(elevation[peakIdx].km)}
          cy={y(hi)}
          r={3}
          fill="var(--color-brand)"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }

  /* ── 完整剖面 ── */
  const { w, h, padTop, padRight, padBottom, padLeft } = FULL;
  const innerW = w - padLeft - padRight;
  const innerH = h - padTop - padBottom;
  const x = (km: number) => padLeft + (km / totalKm) * innerW;
  const y = (alt: number) => padTop + (1 - (alt - yMin) / (yMax - yMin)) * innerH;

  const line = elevation.map((e, i) => `${i === 0 ? "M" : "L"}${x(e.km).toFixed(1)},${y(e.altM).toFixed(1)}`).join(" ");
  const area = `${line} L${padLeft + innerW},${padTop + innerH} L${padLeft},${padTop + innerH} Z`;

  // 等高线刻度取整百，避免出现 4737m 这种刻度
  const step = span > 2500 ? 1000 : span > 1000 ? 500 : 250;
  const ticks: number[] = [];
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) ticks.push(v);

  const peakIdx = alts.indexOf(hi);
  const lowIdx = alts.indexOf(lo);

  // 里程刻度：按总长切 4~6 段
  const kmStep = totalKm > 120 ? 30 : totalKm > 60 ? 20 : totalKm > 25 ? 10 : 5;
  const kmTicks: number[] = [];
  for (let v = 0; v <= totalKm; v += kmStep) kmTicks.push(v);

  const inRange = (wp: Waypoint) => wp.day !== null || wp.kind === "start" || wp.kind === "end";

  return (
    <div className={className}>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="地形剖面">
        {/* 网格与海拔刻度 */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={padLeft} x2={w - padRight} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} />
            <text
              x={padLeft - 6}
              y={y(v) + 3.5}
              textAnchor="end"
              fontSize={9}
              fill="var(--color-ink-faint)"
              fontFamily="var(--font-mono)"
            >
              {v}
            </text>
          </g>
        ))}

        <path d={area} fill="var(--color-alt-fill)" />
        <path d={line} fill="none" stroke="var(--color-alt)" strokeWidth={1.6} strokeLinejoin="round" />

        {/* 最高点 / 最低点 */}
        <circle cx={x(elevation[peakIdx].km)} cy={y(hi)} r={3.5} fill="var(--color-brand)" />
        <text
          x={x(elevation[peakIdx].km)}
          y={y(hi) - 8}
          textAnchor="middle"
          fontSize={10}
          fontWeight={600}
          fill="var(--color-brand)"
          fontFamily="var(--font-mono)"
        >
          {hi}m
        </text>
        <circle cx={x(elevation[lowIdx].km)} cy={y(lo)} r={3} fill="var(--color-ink-faint)" />

        {/* 里程刻度 */}
        {kmTicks.map((v) => (
          <text
            key={v}
            x={x(v)}
            y={h - padBottom + 14}
            textAnchor={v === 0 ? "start" : "middle"}
            fontSize={9}
            fill="var(--color-ink-faint)"
            fontFamily="var(--font-mono)"
          >
            {v}km
          </text>
        ))}
      </svg>

      {/* 点位表：在下面用文字列出，比在图上堆标签清楚 */}
      {waypoints.filter(inRange).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-faint">
          {waypoints
            .filter(inRange)
            .slice(0, 8)
            .map((w) => (
              <span key={`${w.name}-${w.lat}`} className="inline-flex items-center gap-1">
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{
                    background:
                      w.kind === "summit" ? "#c0392b" : w.kind === "pass" ? "#c2620a" : w.kind === "camp" ? "#7a5c1e" : "#2f6fed",
                  }}
                />
                {w.name}
                {w.altitudeM ? (
                  <span className="font-mono tabular-nums">{w.altitudeM}m</span>
                ) : null}
              </span>
            ))}
        </div>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
        沿轨迹 {elevation.length} 点地形采样（Copernicus DEM），最高 {hi}m、最低 {lo}m。
        {quality === "official_gis" ? (
          "这是**官方开放数据**里的测绘轨迹（带官方逐段里程），可信度高于 OSM。"
        ) : quality === "osm_relation" ? (
          "这是实测轨迹沿线的真实地形。"
        ) : quality === "osm_routed" ? (
          <>
            {" "}
            几何是沿 OSM 实测山径求解的路径，地形采样据此而来；
            <span className="text-warn">但"走哪条山径"是求解结果</span>
            ，实际路线可能包含未测绘的野径段，里程与爬升以你的实际轨迹为准。
          </>
        ) : quality === "osm_waypoints" ? (
          <>
            <span className="text-warn">
              {" "}
              注意：轨迹是点位之间的直线连线，不是实际路径
            </span>
            —— 丘陵地段两者接近，但绕过山脊的弯道会被"拉直"，剖面会偏高。它反映的是这一带的地形量级，不等于当日真实爬升。
          </>
        ) : (
          " 这是地形高程，与手填营地海拔可能有几十米出入。"
        )}
      </p>
    </div>
  );
}

/* ────────────────────────  兜底  ──────────────────────── */

function DailyFallback({
  days,
  variant,
  className,
}: {
  days: Props["dailyFallback"];
  variant: "spark" | "full";
  className?: string;
}) {
  const pts = (days ?? []).filter((d) => d.campAltM !== null || d.maxAltM !== null);
  if (pts.length < 2) {
    return (
      variant === "spark" ? (
        <div className={`flex h-16 w-full items-center justify-center rounded-md border border-dashed border-line ${className ?? ""}`}>
          <span className="text-[11px] text-ink-faint">暂无地形数据</span>
        </div>
      ) : (
        <div className={`flex h-40 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line ${className ?? ""}`}>
          <span className="text-sm text-ink-soft">暂无地形数据</span>
          <span className="text-xs text-ink-faint">既没有 DEM 采样，也没有逐日海拔</span>
        </div>
      )
    );
  }

  const alts = pts.flatMap((d) => [d.campAltM, d.maxAltM].filter((v): v is number => v !== null));
  const lo = Math.min(...alts);
  const hi = Math.max(...alts);
  const pad = Math.max((hi - lo) * 0.15, 100);
  const y = (v: number, height: number) => 6 + (1 - (v - (lo - pad)) / (hi + pad - (lo - pad))) * (height - 12);

  if (variant === "spark") {
    const w = 320;
    const h = 64;
    const step = w / (pts.length - 1);
    // 每天两个点：当日最高 → 当晚营地。
    // 这比"每天一个点"多一倍的起伏，也比连成一条平滑线诚实。
    const poly: number[][] = [];
    pts.forEach((d, i) => {
      const cx = i * step;
      if (d.maxAltM !== null) poly.push([cx - step * 0.28, y(d.maxAltM, h)]);
      if (d.campAltM !== null) poly.push([cx + step * 0.28, y(d.campAltM, h)]);
    });
    const line = poly.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    return (
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={`h-16 w-full ${className ?? ""}`}>
        <path d={`${line} L${w},${h} L0,${h} Z`} fill="var(--color-alt-fill)" />
        <path d={line} fill="none" stroke="var(--color-alt)" strokeWidth={1.4} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }

  const w = 620;
  const h = 190;
  const padLeft = 8;
  const innerW = w - padLeft * 2;
  const stepX = innerW / (pts.length - 1);
  // 每天两个点：当日最高 → 当晚营地。比"每天一个点"多一倍起伏，也比平滑线诚实
  const poly: number[][] = [];
  pts.forEach((d, i) => {
    const cx = padLeft + i * stepX;
    if (d.maxAltM !== null) poly.push([cx - stepX * 0.28, y(d.maxAltM, h)]);
    if (d.campAltM !== null) poly.push([cx + stepX * 0.28, y(d.campAltM, h)]);
  });
  const line = poly.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

  return (
    <div className={className}>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="逐日海拔剖面">
        <text x={padLeft} y={14} fontSize={10} fill="var(--color-ink-faint)">
          逐日海拔（非地形采样）
        </text>
        <path d={`${line} L${w - padLeft},${h} L${padLeft},${h} Z`} fill="var(--color-alt-fill)" />
        <path d={line} fill="none" stroke="var(--color-alt)" strokeWidth={1.6} strokeLinejoin="round" />
        {pts.map((d, i) => (
          <text
            key={d.day}
            x={padLeft + i * stepX}
            y={h - 4}
            textAnchor="middle"
            fontSize={9}
            fill="var(--color-ink-faint)"
          >
            D{d.day}
          </text>
        ))}
      </svg>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
        这条线还没有 DEM 地形采样，上图按逐日营地 / 当日最高点绘制 —— 看起来会比真实地形平整。
      </p>
    </div>
  );
}
