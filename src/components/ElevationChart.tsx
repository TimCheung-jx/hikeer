import { mapColors } from "@/lib/palette";
import type { Waypoint } from "@/lib/schema";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";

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
  locale: Locale;
}

const COPY = copy({
  zh: {
    ariaSpark: "地形剖面，最高 {hi} 米，最低 {lo} 米",
    ariaFull: "地形剖面",
    sampled: "沿轨迹 {n} 点地形采样（Copernicus DEM），最高 {hi}m、最低 {lo}m。",
    official: "这是**官方开放数据**里的测绘轨迹（带官方逐段里程），可信度高于 OSM。",
    relation: "这是实测轨迹沿线的真实地形。",
    routedA: "几何是沿 OSM 实测山径求解的路径，地形采样据此而来；",
    routedB: '"走哪条山径"是求解结果',
    routedC: "，实际路线可能包含未测绘的野径段，里程与爬升以你的实际轨迹为准。",
    waypointsA: " 注意：轨迹是点位之间的直线连线，不是实际路径",
    waypointsB:
      '—— 丘陵地段两者接近，但绕过山脊的弯道会被"拉直"，剖面会偏高。它反映的是这一带的地形量级，不等于当日真实爬升。',
    terrainNote: " 这是地形高程，与手填营地海拔可能有几十米出入。",
    noTerrain: "暂无地形数据",
    noTerrainBody: "既没有 DEM 采样，也没有逐日海拔",
    dailyAria: "逐日海拔剖面",
    dailyLabel: "逐日海拔（非地形采样）",
    dailyNote:
      "这条线还没有 DEM 地形采样，上图按逐日营地 / 当日最高点绘制 —— 看起来会比真实地形平整。",
    dayShort: "D{n}",
  },
  en: {
    ariaSpark: "Terrain profile, high {hi} m, low {lo} m",
    ariaFull: "Terrain profile",
    sampled:
      "Terrain sampled at {n} points along the track (Copernicus DEM), high {hi} m, low {lo} m.",
    official:
      "This is a surveyed track from **official open data** (with official segment distances), more trustworthy than OSM.",
    relation: "This is the real terrain along a surveyed track.",
    routedA: "Geometry is a path solved along surveyed OSM trails, and the terrain sampling follows it; ",
    routedB: "which trail gets taken is a solver result",
    routedC:
      ", so the real route may include unsurveyed sections. Use your own track for distance and ascent.",
    waypointsA: " Note: the track is straight lines between waypoints, not a real path",
    waypointsB:
      ' — close on rolling ground, but switchbacks around ridges get "straightened", so the profile reads high. It reflects the terrain here, not your actual climbing.',
    terrainNote: " This is terrain elevation; hand-entered camp elevations may differ by tens of metres.",
    noTerrain: "No terrain data",
    noTerrainBody: "No DEM samples and no day-by-day elevations",
    dailyAria: "Day-by-day elevation profile",
    dailyLabel: "Day-by-day elevations (not terrain-sampled)",
    dailyNote:
      "This route has no DEM terrain sampling yet; the chart above uses camp and daily high points, so it looks flatter than the real terrain.",
    dayShort: "D{n}",
  },
});

const SPARK = { w: 320, h: 64, padY: 6 };
const FULL = { w: 620, h: 190, padTop: 26, padRight: 14, padBottom: 26, padLeft: 40 };

export function ElevationChart({
  elevation,
  waypoints = [],
  dailyFallback = [],
  variant = "spark",
  className,
  quality,
  locale,
}: Props) {
  const t = pickCopy(locale, COPY);
  const hasDem = elevation.length >= 8;

  /* ── 兜底：用逐日数据画阶梯线，并标注这不是地形采样 ── */
  if (!hasDem) {
    return <DailyFallback days={dailyFallback} variant={variant} className={className} locale={locale} />;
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
        aria-label={t("ariaSpark", { hi, lo })}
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
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={t("ariaFull")}>
        {/* 网格与海拔刻度 */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={padLeft} x2={w - padRight} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} />
            <text
              x={padLeft - 6}
              y={y(v) + 3.5}
              textAnchor="end"
              fontSize={11}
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
          fontSize={11}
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
            fontSize={11}
            fill="var(--color-ink-faint)"
            fontFamily="var(--font-mono)"
          >
            {v}km
          </text>
        ))}
      </svg>

      {/* 点位表：在下面用文字列出，比在图上堆标签清楚 */}
      {waypoints.filter(inRange).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-ann text-ink-faint">
          {waypoints
            .filter(inRange)
            .slice(0, 8)
            .map((w) => (
              <span key={`${w.name}-${w.lat}`} className="inline-flex items-center gap-1">
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{
                    background:
                      w.kind === "summit"
                        ? mapColors.summit
                        : w.kind === "pass"
                          ? mapColors.pass
                          : w.kind === "camp"
                            ? mapColors.camp
                            : mapColors.other,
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

      <p className="mt-2 text-ann text-ink-faint">
        {t("sampled", { n: elevation.length, hi, lo })}
        {quality === "official_gis" ? (
          t("official")
        ) : quality === "osm_relation" ? (
          t("relation")
        ) : quality === "osm_routed" ? (
          <>
            {t("routedA")}
            <span className="text-warn-ink">{t("routedB")}</span>
            {t("routedC")}
          </>
        ) : quality === "osm_waypoints" ? (
          <>
            <span className="text-warn-ink">{t("waypointsA")}</span>
            {t("waypointsB")}
          </>
        ) : (
          t("terrainNote")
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
  locale,
}: {
  days: Props["dailyFallback"];
  variant: "spark" | "full";
  className?: string;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  const pts = (days ?? []).filter((d) => d.campAltM !== null || d.maxAltM !== null);
  if (pts.length < 2) {
    return (
      variant === "spark" ? (
        <div className={`flex h-16 w-full items-center justify-center rounded-md border border-dashed border-line ${className ?? ""}`}>
          <span className="text-ann text-ink-faint">{t("noTerrain")}</span>
        </div>
      ) : (
        <div className={`flex h-40 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line ${className ?? ""}`}>
          <span className="text-sub text-ink-soft">{t("noTerrain")}</span>
          <span className="text-aux text-ink-faint">{t("noTerrainBody")}</span>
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
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={t("dailyAria")}>
        <text x={padLeft} y={14} fontSize={11} fill="var(--color-ink-faint)">
          {t("dailyLabel")}
        </text>
        <path d={`${line} L${w - padLeft},${h} L${padLeft},${h} Z`} fill="var(--color-alt-fill)" />
        <path d={line} fill="none" stroke="var(--color-alt)" strokeWidth={1.6} strokeLinejoin="round" />
        {pts.map((d, i) => (
          <text
            key={d.day}
            x={padLeft + i * stepX}
            y={h - 4}
            textAnchor="middle"
            fontSize={11}
            fill="var(--color-ink-faint)"
          >
            {t("dayShort", { n: d.day })}
          </text>
        ))}
      </svg>
      <p className="mt-2 text-ann text-ink-faint">{t("dailyNote")}</p>
    </div>
  );
}
