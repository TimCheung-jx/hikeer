/**
 * 语义色板（JS 侧）
 * ================
 *
 * 与 `globals.css` 的 `@theme` 一一对应，供 SVG / Canvas / Leaflet / Print 使用。
 * CI（`pnpm check:tokens`）保证 `src/` 中所有裸 `#hex` 只存在于本文件与 globals.css。
 */

/** 与 globals.css `@theme` 中的 `--color-*` 完全一致的基色 */
export const palette = {
  paper: "#f7f5ef",
  paperDeep: "#efece3",
  card: "#ffffff",
  line: "#e2dfd5",
  lineSoft: "#eeece4",

  atlasShade: "#041b18de",
  obsidian: "#111915",
  obsidianSoft: "#1b2822",
  obsidianLine: "#2a3a32",

  ink: "#122119",
  inkSoft: "#31443a",
  inkFaint: "#5c6e63",

  brand: "#146c4b",
  brandBright: "#1c8c62",
  brandSoft: "#e4f4ec",

  blaze: "#e85525",
  blazeSoft: "#fff0e9",
  blazeInk: "#b53a12",

  sage: "#c7d4ae",
  sageSoft: "#eef3e4",

  warn: "#d47108",
  warnInk: "#924b04",
  warnSoft: "#fef4e2",

  danger: "#d93829",
  dangerInk: "#9c2216",
  dangerSoft: "#feeceb",

  ok: "#168a5b",
  okInk: "#0f6240",
  okSoft: "#e4f6ee",

  advisory: "#a85b0a",
  advisoryInk: "#763e05",
  advisorySoft: "#fdf2e0",

  alt: "#6e8074",
  altFill: "#dce7df",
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

/** 难度 1–5 的色阶：绿 → 苔绿 → 琥珀 → 路标橙 → 红 */
export const difficultyScale = [
  palette.okInk, // 1 轻松
  "#4a7c18", // 2 较轻松
  palette.warnInk, // 3 中等
  palette.blazeInk, // 4 偏难
  palette.dangerInk, // 5 很难
] as const;

/** 可信度三档 —— 高=绿、中=琥珀、低=红 */
export const confidenceScale = {
  high: palette.okInk,
  medium: palette.warnInk,
  low: palette.dangerInk,
} as const;

/** 坡度四档色带（剖面、地图、图例三处唯一来源） */
export const slopeColors = {
  flat: "#8d9e92", // 平缓 ≤8°
  gentle: palette.ok, // 8–15°
  steep: palette.warn, // 15–25°
  verySteep: palette.danger, // >25°
} as const;

/** 地图路线、点位、起终点配色 */
export const mapColors = {
  route: palette.brand,
  routeHalo: palette.card,
  start: palette.okInk,
  end: palette.brand,
  summit: palette.danger,
  pass: palette.warn,
  camp: palette.advisory,
  other: palette.inkFaint,
  cursor: palette.blaze,
} as const;

/** 展台环境光色板（按路线气质自适应切换，灵感源自 The Vault） */
export const vaultGlows = {
  alpine: "#26a674",
  glacier: "#2b8cc4",
  amber: "#e87e25",
  blaze: "#e85525",
  cedar: "#6ea14e",
  crimson: "#d94638",
} as const;

/** 打印色板（纸面纯白底 + 高对比油墨） */
export const printPalette = {
  ink: "#111827",
  inkSoft: "#374151",
  inkFaint: "#6b7280",
  line: "#d1d5db",
  lineSoft: "#e5e7eb",
  paper: "#ffffff",
  brand: "#146c4b",
  brandSoft: "#e4f4ec",
  danger: "#9c2216",
  warn: "#924b04",
} as const;
