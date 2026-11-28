import Link from "next/link";

/**
 * 产品标识
 * ========
 *
 * 原图是 1536×1536 的白底 JPEG，LOGO 只占中间一条。
 * 已经过两步处理（见 `scripts/` 之外的构建步骤，产物在 `public/logo.png`）：
 *
 *   ① **裁掉四周留白** —— 1536×1536 → 1232×296
 *   ② **白底转透明** —— 不能简单抠白色，那会把蓝色的饱和度一起吃掉。
 *      用「从白底反解 alpha」的方式（un-premultiply）：
 *          alpha = 1 − min(r,g,b)/255
 *          color = (pixel − 255·(1−alpha)) / alpha
 *      这样黑色仍是纯黑、蓝色仍是饱和蓝，边缘保留抗锯齿。
 *
 * ⚠ 这是**黑色 LOGO**，深色背景上会融进去。当前所有界面都是浅底
 * （slate-50 / 白），所以没问题；将来若加深色主题，需要另出一版反白图。
 */

const RATIO = 1232 / 296; // 裁剪后的原始宽高比

const SIZES = {
  /** 纸面 / 空间紧张处 */
  xs: 18,
  /** 全局顶栏。规范 §3.1 指定 28px */
  sm: 28,
  /** 空状态等需要强调的地方 */
  md: 40,
} as const;

interface Props {
  size?: keyof typeof SIZES;
  /** 是否包在 Link 里回到首页。顶栏里要，落地页首屏不要 */
  href?: string | null;
  className?: string;
  /**
   * 链接的无障碍名称。默认只有品牌名（语言中性）；
   * 顶栏传「hikeer 首页 / hikeer home」，屏幕阅读器才知道这是回首页。
   */
  label?: string;
}

export function Logo({ size = "sm", href = "/", className, label = "hikeer" }: Props) {
  const h = SIZES[size];
  const w = Math.round(h * RATIO);

  const img = (
    <img
      src="/logo.png"
      alt="hikeer"
      width={w}
      height={h}
      /* 高度固定、宽度自适应：视觉重量由高度控制，宽高比交给图片自己 */
      style={{ height: h, width: "auto" }}
      className={`block select-none ${className ?? ""}`}
      draggable={false}
    />
  );

  if (!href) return img;

  return (
    <Link href={href} aria-label={label} className="inline-flex shrink-0 items-center">
      {img}
    </Link>
  );
}
