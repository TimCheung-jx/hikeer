/**
 * 首页背景 v3 · 暖石纸面 × 真实等高线 × 晨光微晕
 * ==============================================
 *
 * 保留真实梅里外转 50m 等高线纹理（public/contour-texture.png），
 * 叠加 Traced 风格的自然植物鼠尾草与晨光暖橙极薄光晕，
 * 让首屏既清爽透气又有鲜活的户外晨雾层次感。
 */

import { palette, withAlpha } from "@/lib/palette";

interface Props {
  contours?: boolean;
}

const TEXT_SAFE_AREA =
  "radial-gradient(ellipse 62% 48% at 50% 30%, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.72) 60%, black 100%)";

export function HeroBackdrop({ contours = true }: Props) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* ① 纸面基调 */}
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, ${palette.sageSoft} 0%, ${palette.paper} 34%, ${palette.paper} 100%)`,
        }}
      />

      {/* ② 自然晨光双晕：左上方冰川松绿 + 右上方极淡暖橙晨曦 */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            `radial-gradient(1080px 560px at 22% -10%, ${withAlpha(palette.brandBright, 0.14)}, ${withAlpha(palette.brandBright, 0)} 62%)`,
            `radial-gradient(840px 460px at 84% -6%, ${withAlpha(palette.blaze, 0.1)}, ${withAlpha(palette.blaze, 0)} 60%)`,
            `radial-gradient(700px 400px at 50% 18%, ${withAlpha(palette.sage, 0.24)}, ${withAlpha(palette.sage, 0)} 68%)`,
          ].join(","),
        }}
      />

      {/* ③ 真实梅里外转等高线暗纹 */}
      {contours && (
        <div
          className="absolute inset-0 opacity-[0.06] mix-blend-multiply sm:opacity-[0.08]"
          style={{
            backgroundImage: "url(/contour-texture.png)",
            backgroundSize: "cover",
            backgroundPosition: "center 35%",
            backgroundRepeat: "no-repeat",
            maskImage: TEXT_SAFE_AREA,
            WebkitMaskImage: TEXT_SAFE_AREA,
          }}
        />
      )}

      {/* ④ 细微纸面颗粒 */}
      {contours && (
        <div
          className="absolute inset-0 opacity-[0.025] mix-blend-multiply"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E\")",
            backgroundRepeat: "repeat",
          }}
        />
      )}

      {/* ⑤ 底部收边回纸色 */}
      <div
        className="absolute inset-x-0 bottom-0 h-56"
        style={{
          background: `linear-gradient(180deg, ${withAlpha(palette.paper, 0)} 0%, ${palette.paper} 85%)`,
        }}
      />
    </div>
  );
}
