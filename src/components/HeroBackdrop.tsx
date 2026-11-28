/**
 * 首页背景
 * ========
 *
 * 一页纸，不是一片天空。
 *
 * 上一版是 DeepSeek 式的四团蓝紫光晕 + 等高线暗纹。光晕本身没问题，
 * 问题是四团叠加之后整屏变成了"科技渐变"，而 PRD §5.7 对视觉的第一条
 * 约束恰恰是**不做旅游广告式的渐变**。等高线 —— 唯一真正属于这个产品的
 * 材料 —— 反而被压在光晕底下，几乎看不见。
 *
 * 所以这一版把主次倒过来：
 *
 *   ① 纸面    整屏就是 --color-paper，只在顶部留一层极薄的冷光，交代"光从上面来"
 *   ② 等高线  真正的地形（梅里外转，50m 等高距），提到 0.07，成为唯一的花纹
 *   ③ 留白    用遮罩把标题与搜索框所在的中间区域压淡，线条只在四周显影
 *   ④ 颗粒    0.02，磨掉等高线的机械感，也让大块浅色不至于太"数字"
 *
 * 中间留白不是偷懒：等高线铺满整屏时，文字压在线条上会读得很累，
 * 而这页只有一句话和一个输入框 —— 让它们落在一块安静的地方，
 * 四周的地形才显得是"装裱"，不是"壁纸"。
 *
 * ⚠ 纹理是**纯装饰**：没有标注、没有比例尺、压到几乎看不见。
 * 谁都不该从这个背景里读出"哪座山在哪"。它只是让页面有山的意思。
 */

import { palette, withAlpha } from "@/lib/palette";

interface Props {
  /** 是否铺等高线纹理 */
  contours?: boolean;
}

/** 中间这块留给文字：遮罩在这里只放行 30% 的线条强度 */
const TEXT_SAFE_AREA =
  "radial-gradient(ellipse 58% 46% at 50% 40%, rgba(0,0,0,0.30) 0%, rgba(0,0,0,0.78) 62%, black 100%)";

export function HeroBackdrop({ contours = true }: Props) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* ① 纸面：从上到下只差 5 个色阶，够交代"光"，不足以变成渐变背景 */}
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, ${palette.brandSoft} 0%, ${palette.paper} 36%, ${palette.paper} 100%)`,
        }}
      />

      {/*
        ② 冷光

        单团，压在标题上方偏外。上一版用了四团（蓝 / 天青 / 靛 / 冷青）
        才"有空气感"，那种做法在深色底上是成立的，在纸上只会显得脏。
      */}
      <div
        className="absolute inset-0"
        style={{
          /*
            令牌里只有一个强调色：原来第二团是一档青蓝（sky-500），
            不在调色板里。按「只有一个强调色」的约束并回品牌蓝，
            两团靠位置、尺寸和透明度区分，不再引入第二种蓝。
          */
          background: [
            `radial-gradient(1200px 640px at 50% -16%, ${withAlpha(palette.brand, 0.12)}, ${withAlpha(palette.brand, 0)} 64%)`,
            `radial-gradient(760px 420px at 84% 0%, ${withAlpha(palette.brand, 0.07)}, ${withAlpha(palette.brand, 0)} 62%)`,
          ].join(","),
        }}
      />

      {/*
        ③ 等高线暗纹

        由 `scripts/make-contour-texture.py` 从产品自己的 DEM 数据生成
        （梅里外转，澜沧江谷底 → 卡瓦格博群峰，高差 4,548m）。
        **这是真实地形，不是随手画的装饰线。**

        用 multiply 混合：图是「白底 + 深线」，白色在 multiply 下不产生任何效果，
        所以只有线条会压深底下的纸面 —— 不需要 alpha 通道，
        也因此能压成调色板 PNG（带 alpha 的细线几乎压不动，2200px 时到过 564KB）。

        不透明度 0.07 比上一版的 0.045 更高，但**只有四周到得了这个数**：
        遮罩把中间压到 30%，文字区的实际强度约 0.02。
        上一版是均匀 0.045 铺满，所以"看得见"和"不抢字"只能二选一；
        现在靠遮罩同时拿到两头。

        数据源见 public/contour-texture.png 顶部的生成脚本说明。
      */}
      {contours && (
        <div
          className="absolute inset-0 opacity-[0.055] mix-blend-multiply sm:opacity-[0.07]"
          style={{
            backgroundImage: "url(/contour-texture.png)",
            backgroundSize: "cover",
            backgroundPosition: "center 40%",
            backgroundRepeat: "no-repeat",
            maskImage: TEXT_SAFE_AREA,
            WebkitMaskImage: TEXT_SAFE_AREA,
          }}
        />
      )}

      {/*
        ④ 颗粒

        噪点没有"形状"，所以不存在尺度问题 —— 它只提供触感、不提供信息。
        这一层是原来的替代方案留下来的：等高线做成了，颗粒仍然有用，
        它能把等高线的机械感磨掉一点。
      */}
      {contours && (
        <div
          className="absolute inset-0 opacity-[0.02] mix-blend-multiply"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E\")",
            backgroundRepeat: "repeat",
          }}
        />
      )}

      {/*
        ⑤ 收边：底部渐隐回纸色。

        底栏（版权 / 数据署名 / 关于）是 ann 档（11px）的小字，
        让它压在等高线上读会发花。渐隐之后底栏落回干净纸面，
        地形只留在"正文以上"这半页。
      */}
      <div
        className="absolute inset-x-0 bottom-0 h-48"
        style={{
          background: `linear-gradient(180deg, ${withAlpha(palette.paper, 0)} 0%, ${palette.paper} 82%)`,
        }}
      />
    </div>
  );
}
