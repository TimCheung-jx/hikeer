/**
 * 语义色板（JS 侧）
 * ================
 *
 * 为什么需要这个文件：颜色本来只该写在 `globals.css` 的 `@theme` 里，
 * 用 `bg-* / text-* / border-*` 类使用。但有三类地方**拿不到 Tailwind 类**：
 *
 *   1. SVG / Canvas 的 `fill` `stroke` `stop-color`
 *   2. Leaflet 的 polyline / circleMarker 参数（JS 配置，不是 DOM 样式）
 *   3. 打印样式表里的内联样式（`@media print` 覆盖不了 JS 计算的颜色）
 *
 * 这些地方以前各自写裸 hex，于是全站出现了两套色系（旧的暖绿 `#3f9142`、
 * 旧黄 `#e0b64a` 和新的 slate/emerald 并存）。现在**所有 JS 侧颜色只允许
 * 从这里取**，值必须与 `globals.css` 的 `@theme` 一一对应。
 *
 * 约定：
 *   · 填充 / 边框 / 图形面积 → 用基色（obj 里的 `brand` `ok` `warn` …）
 *   · 文字 → 用 `*-ink` 那组（对比度达标，见 globals.css 注释）
 *   · 需要透明度时用 `withAlpha()`，不要手写 `#rrggbbaa` 或 `rgba()`
 *
 * CI 会 grep `src/` 与 `scripts/` 里的裸 `#hex`，只放行本文件与 globals.css。
 */

/** 与 globals.css `@theme` 中的 `--color-*` 完全一致的基色 */
export const palette = {
  paper: "#f6f7f2",
  card: "#ffffff",
  line: "#e2e6da",
  lineSoft: "#eef1e7",

  ink: "#16241c",
  inkSoft: "#33453a",
  inkFaint: "#5f7165",

  brand: "#2f6b4f",
  brandSoft: "#e9f2eb",

  warn: "#a8681a",
  warnInk: "#8a5510",
  warnSoft: "#fdf3e2",

  danger: "#b23a2c",
  dangerInk: "#8f2b1f",
  dangerSoft: "#fceceb",

  ok: "#2f7d57",
  okInk: "#1f6042",
  okSoft: "#eaf4ee",

  advisory: "#8f6c1c",
  advisoryInk: "#6b4f10",
  advisorySoft: "#fbf5df",

  alt: "#7c8a7f",
  altFill: "#dfe5da",
} as const;

/**
 * 把基色加透明度。输入必须是 palette 里的 hex（6 位），
 * 输出 `rgb(r g b / a)` —— 现代 CSS 语法，Leaflet 与 SVG 都认。
 */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = Number.parseInt(h.slice(0, 2), 16);
  const g = Number.parseInt(h.slice(2, 4), 16);
  const b = Number.parseInt(h.slice(4, 6), 16);
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/**
 * 难度 1–5 的色阶：绿 → 黄绿 → 琥珀 → 橙 → 红。
 *
 * 全部取深色档（而非 `ok` / `warn` 那种填充色），因为难度点在 UI 里
 * 既是圆点又出现在文字旁边，同一套值两处都能用，不用记两套映射。
 * 中性灰用于「难度未核实」—— 未知不占用任何"危险"色相。
 */
export const difficultyScale = [
  palette.okInk, // 1 轻松
  "#4d7c0f", // 2 较轻松  lime-700
  palette.warnInk, // 3 中等
  "#c2410c", // 4 偏难    orange-700
  palette.dangerInk, // 5 很难
] as const;

/** 可信度三档 —— 与难度色阶同一套语义：高=绿、中=琥珀、低=红 */
export const confidenceScale = {
  high: palette.okInk,
  medium: palette.warnInk,
  low: palette.dangerInk,
} as const;

/**
 * 坡度四档色带。
 *
 * 报告指出地图图例只有 4 档、色带却有 6 色 —— 图例和色带必须同一套。
 * 这里就是唯一来源：剖面坡度带、地图色带、图例三处都引用它。
 * 阈值（°）写在 `src/lib/trackmath.ts` 的 SLOPE_BANDS，颜色写这里，
 * 避免"改颜色时漏改图例"。
 */
export const slopeColors = {
  flat: "#9aa79b", // 灰绿  ≤8°
  gentle: palette.ok, // 8–15°
  steep: palette.warn, // 15–25°
  verySteep: palette.danger, // >25°
} as const;

/**
 * 具体来源的署名色（地图路线、点位、起终点）。
 * 这些颜色表达"这是什么"，不表达"好坏"，所以不和状态色复用。
 */
export const mapColors = {
  route: palette.brand,
  routeHalo: palette.card,
  start: palette.okInk,
  end: palette.brand,
  summit: palette.danger,
  pass: palette.warn,
  camp: palette.advisory,
  other: palette.inkFaint,
  cursor: palette.brand,
} as const;

/**
 * 打印色板。
 *
 * 屏幕上可以靠底色区分层级，纸上只有油墨：纸色一律白，靠 1px 线与
 * 灰阶分层。**不要**把屏幕色板直接拿去打印 —— `paper` 的 #f6f7f2
 * 印出来是一块脏灰，`warnSoft` 更是一整片色块。
 */
export const printPalette = {
  ink: "#111827",
  inkSoft: "#374151",
  inkFaint: "#6b7280",
  line: "#d1d5db",
  lineSoft: "#e5e7eb",
  paper: "#ffffff",
  brand: "#245c43",
  brandSoft: "#e2efe7",
  danger: "#8f2b1f",
  warn: "#7d4d0e",
} as const;
