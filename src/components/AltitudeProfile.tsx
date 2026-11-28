import { UNKNOWN } from "@/lib/display";
import { palette } from "@/lib/palette";
import type { AltitudeDay } from "@/lib/schema";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";

/**
 * 海拔剖面
 * ========
 *
 * 这是整个界面最重要的一块图形。高原徒步的核心问题不是"多长"，
 * 而是"我第几天会到多高、中间有没有适应日"。
 *
 * 两种画法：
 *   spark — 卡片上的缩略剪影，只传达"这线什么性格"（一路平缓 / 锯齿状反复升降 / 一个尖峰）
 *   full  — 详情里的完整剖面，带海拔刻度、逐日标记、最高点标注
 *
 * 数据缺失时**不画假线**，而是画一条虚线并明确写「剖面待核实」。
 * 一条编出来的漂亮曲线比空白危险得多。
 */

const COPY = copy({
  zh: {
    ariaSpark: "海拔剖面，最高 {alt} 米，共 {n} 天",
    ariaFull: "海拔剖面，共 {n} 天",
    pending: "海拔剖面待核实",
    pendingKnown: "已知最高海拔 {alt}m，但逐日数据尚未核到",
    pendingUnknown: "逐日海拔尚未核到",
  },
  en: {
    ariaSpark: "Elevation profile, high point {alt} m, {n} days",
    ariaFull: "Elevation profile, {n} days",
    pending: "Elevation profile pending verification",
    pendingKnown: "Highest known elevation {alt} m, but day-by-day data is not verified yet",
    pendingUnknown: "Day-by-day elevations not verified yet",
  },
});

const SPARK = { w: 240, h: 56, padY: 6 };
const FULL = { w: 560, h: 170, padTop: 22, padBottom: 26, padX: 34 };

interface Props {
  profile: AltitudeDay[];
  maxAltitudeM: number | null;
  variant?: "spark" | "full";
  locale: Locale;
}

/** 取每日的代表性高点与睡眠点 */
function series(profile: AltitudeDay[]) {
  const days: number[] = [];
  const peak: number[] = [];
  const camp: (number | null)[] = [];

  for (const d of profile) {
    const top = d.maxAltM ?? d.campAltM;
    if (top === null) continue;
    days.push(d.day);
    peak.push(top);
    camp.push(d.campAltM);
  }
  return { days, peak, camp };
}

/**
 * 计算纵轴范围。至少保留 200m 跨度，否则一条平坦的线会被放大成悬崖，
 * 视觉上误导"这线很陡"。
 */
function extent(values: number[]): [number, number] {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(hi - lo, 200);
  const air = span * 0.2;
  return [lo - air, hi + air];
}

export function AltitudeProfile({ profile, maxAltitudeM, variant = "spark", locale }: Props) {
  const t = pickCopy(locale, COPY);
  const { days, peak, camp } = series(profile);

  /* ── 数据不足：画虚线 + 明确说明，不编造曲线 ── */
  if (days.length < 2) {
    return <NoProfile variant={variant} maxAltitudeM={maxAltitudeM} locale={locale} />;
  }

  const [lo, hi] = extent(peak);
  const n = peak.length;

  if (variant === "spark") {
    const { w, h, padY } = SPARK;
    const x = (i: number) => (i / (n - 1)) * w;
    const y = (v: number) => padY + (1 - (v - lo) / (hi - lo)) * (h - padY * 2);

    const line = peak.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const area = `${line} L${w},${h} L0,${h} Z`;

    // 睡眠海拔用更小的点心表示。脊线与睡眠线的落差 = 每天要翻的垭口高度
    const campPts = camp
      .map((v, i) => (v === null ? null : { cx: x(i), cy: y(v) }))
      .filter((p): p is { cx: number; cy: number } => p !== null);

    return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="h-14 w-full"
        role="img"
        aria-label={t("ariaSpark", { alt: maxAltitudeM ?? UNKNOWN, n })}
      >
        <path d={area} fill="var(--color-alt-fill)" />
        <path
          d={line}
          fill="none"
          stroke="var(--color-alt)"
          strokeWidth={1.5}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {campPts.map((p, i) => (
          <circle key={i} cx={p.cx} cy={p.cy} r={2} fill={palette.card} stroke="var(--color-alt)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    );
  }

  /* ── 完整剖面 ── */
  const { w, h, padTop, padBottom, padX } = FULL;
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;
  const x = (i: number) => padX + (i / (n - 1)) * innerW;
  const y = (v: number) => padTop + (1 - (v - lo) / (hi - lo)) * innerH;

  const line = peak.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${padX + innerW},${padTop + innerH} L${padX},${padTop + innerH} Z`;

  const campSegs: { x: number; y: number }[] = [];
  camp.forEach((v, i) => {
    if (v !== null) campSegs.push({ x: x(i), y: y(v) });
  });
  const campLine = campSegs.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  // 网格线取整千，避免出现 4237m 这种刻度
  const step = hi - lo > 2500 ? 1000 : hi - lo > 1200 ? 500 : 250;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);

  const peakIdx = peak.indexOf(Math.max(...peak));

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={t("ariaFull", { n })}>
      {/* 海拔刻度 + 横向网格 */}
      {ticks.map((v) => (
        <g key={v}>
          <line
            x1={padX}
            x2={w - padX}
            y1={y(v)}
            y2={y(v)}
            stroke="var(--color-line)"
            strokeWidth={1}
          />
          <text
            x={padX - 6}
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
      <path
        d={line}
        fill="none"
        stroke="var(--color-alt)"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {campLine && (
        <path
          d={campLine}
          fill="none"
          stroke={palette.card}
          strokeWidth={2}
          strokeLinejoin="round"
          opacity={0.9}
        />
      )}
      {campSegs.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={3} fill={palette.card} stroke="var(--color-alt)" strokeWidth={1.5} />
      ))}

      {/* 最高点标注 */}
      <circle cx={x(peakIdx)} cy={y(peak[peakIdx])} r={4} fill="var(--color-brand)" />
      <text
        x={x(peakIdx)}
        y={y(peak[peakIdx]) - 9}
        textAnchor="middle"
        fontSize={11}
        fontWeight={600}
        fill="var(--color-brand)"
        fontFamily="var(--font-mono)"
      >
        {Math.round(peak[peakIdx]).toLocaleString("en-US")}m
      </text>

      {/* 逐日标记 */}
      {days.map((d, i) => (
        <text
          key={d}
          x={x(i)}
          y={h - padBottom + 15}
          textAnchor="middle"
          fontSize={11}
          fill="var(--color-ink-faint)"
        >
          D{d}
        </text>
      ))}
    </svg>
  );
}

/** 没有剖面数据时的诚实画法 */
function NoProfile({
  variant,
  maxAltitudeM,
  locale,
}: {
  variant: "spark" | "full";
  maxAltitudeM: number | null;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  if (variant === "spark") {
    return (
      <div className="flex h-14 w-full items-center justify-center rounded-md border border-dashed border-line">
        <span className="text-ann text-ink-faint">{t("pending")}</span>
      </div>
    );
  }
  return (
    <div className="flex h-40 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line">
      <span className="text-body text-ink-soft">{t("pending")}</span>
      <span className="text-aux text-ink-faint">
        {maxAltitudeM !== null
          ? t("pendingKnown", { alt: maxAltitudeM.toLocaleString("en-US") })
          : t("pendingUnknown")}
      </span>
    </div>
  );
}
