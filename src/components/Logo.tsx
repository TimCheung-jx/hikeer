import Link from "next/link";

import { palette } from "@/lib/palette";

/**
 * HIKEER 品牌标识 v3 · Alpine Crest & Tapered Trail
 * =================================================
 *
 * 矢量内联 SVG 标识（徽标 + 定制几何字标）：
 *   - 徽标：深黑曜岩圆角方盾内嵌双峰剪影、透视渐细上升山径与路标橙（Blaze）峰顶信标
 *   - 字标：定制几何无衬线大写 HIKEER，锐利建筑切角与平衡视觉字距，任意像素密度与 PDF 打印零锯齿
 *   - 支持浅底（默认）与深底（tone="light"），悬浮时徽标微抬反馈
 */

const SIZES = {
  /** 纸面 / 空间紧张处（打印页） */
  xs: 22,
  /** 全局顶栏与工作台 */
  sm: 30,
  /** 空状态与独立展示 */
  md: 42,
} as const;

const VIEWBOX_W = 152;
const VIEWBOX_H = 36;

interface Props {
  size?: keyof typeof SIZES;
  /** 是否包在 Link 里回到首页；设为 null 时仅渲染图形 */
  href?: string | null;
  /** dark = 深色字标（浅色底面，默认）；light = 浅色字标（深色底面） */
  tone?: "dark" | "light";
  className?: string;
  label?: string;
}

export function Logo({
  size = "sm",
  href = "/",
  tone = "dark",
  className,
  label = "hikeer",
}: Props) {
  const h = SIZES[size];
  const w = Math.round((h * VIEWBOX_W) / VIEWBOX_H);
  const wordFill = tone === "light" ? palette.card : palette.ink;
  const badgeFill = tone === "light" ? palette.obsidianSoft : palette.obsidian;

  const svg = (
    <svg
      viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
      width={w}
      height={h}
      fill="none"
      role="img"
      aria-label="HIKEER"
      className={`block select-none overflow-visible ${className ?? ""}`}
    >
      {/* ── 徽标：高山双峰 × 透视渐细山径 × 路标橙信标 ── */}
      <g
        className="transition-transform duration-300 group-hover:scale-[1.03]"
        style={{ transformOrigin: "18px 18px" }}
      >
        {/* 黑曜岩圆角方盾 */}
        <rect x="0" y="0" width="36" height="36" rx="10" fill={badgeFill} />

        {/* 次峰：冰川松林绿 */}
        <path
          d="M17.4 27 L24.2 14.6 L30.8 27 Z"
          fill={palette.brandBright}
        />

        {/* 主峰：雪白双面山脊（内嵌透视渐细山径负空间） */}
        <path
          d="M5.6 27 L15.2 9.4 L24.8 27 H15.2 C16.9 24.4 18.8 22.8 18.2 20.1 C17.7 17.8 15.6 17.1 15.2 14.6 C14.5 16.9 15.8 18.2 15.7 19.9 C15.6 21.8 12.6 23.2 10.6 27 Z"
          fill={palette.card}
        />

        {/* 峰顶路标橙信标（Trail Blaze Beacon） */}
        <circle cx="25.6" cy="9.6" r="2.75" fill={palette.blaze} />
      </g>

      {/* ── 定制几何无衬线字标 HIKEER（锐利切角 + 光学字距） ── */}
      <g fill={wordFill}>
        {/* H */}
        <path d="M46.5 9 H49.8 V16.4 H59 V9 H62.3 V27 H59 V19.5 H49.8 V27 H46.5 V9 Z" />

        {/* I */}
        <rect x="67.6" y="9" width="3.3" height="18" />

        {/* K */}
        <path d="M76.2 9 H79.5 V17.1 L87.7 9 H91.9 L83.4 17.5 L92.4 27 H88 L81.1 19.6 L79.5 21.1 V27 H76.2 V9 Z" />

        {/* E */}
        <path d="M96.1 9 H109.4 V12.1 H99.4 V16.4 H107.8 V19.4 H99.4 V23.9 H109.6 V27 H96.1 V9 Z" />

        {/* E */}
        <path d="M114.2 9 H127.5 V12.1 H117.5 V16.4 H125.9 V19.4 H117.5 V23.9 H127.7 V27 H114.2 V9 Z" />

        {/* R */}
        <path d="M132.4 9 H141.7 C145.7 9 148.1 11.2 148.1 14.5 C148.1 17.4 146.2 19.5 142.9 19.9 L148.6 27 H144.6 L139.3 20.1 H135.7 V27 H132.4 V9 Z M135.7 12.1 V17.1 H141.3 C143.4 17.1 144.7 16.1 144.7 14.5 C144.7 13 143.4 12.1 141.3 12.1 H135.7 Z" />
      </g>
    </svg>
  );

  if (!href) return svg;

  return (
    <Link
      href={href}
      aria-label={label}
      className="group inline-flex shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      {svg}
    </Link>
  );
}
