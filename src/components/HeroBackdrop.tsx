/**
 * 首页背景
 * ========
 *
 * 参考 DeepSeek 首页的质感：**柔和的径向光晕叠在浅底上**，
 * 颜色有层次但不抢内容。再叠一层真实地形等高线暗纹 —— 这是这个产品
 * 相对通用模板最不一样的地方：纹路是从我们自己采的 DEM 数据来的。
 *
 * 四层结构：
 *
 *   ① 基底    浅色纵向渐变，给页面一个"光从上面来"的底
 *   ② 光晕    四团低饱和径向渐变（品牌蓝 / 天青 / 靛 / 冷青）
 *   ③ 等高线  真实地形（梅里外转，高差 4,548m），multiply 混合
 *   ④ 颗粒    极淡噪点，把等高线的机械感磨掉一点
 *
 * ── 关于那两版失败的尝试 ──
 *
 * 第一版拉满宽度：DEM 网格只有 22×26，一个单元被放大到 26px，
 * 山体变成几百像素的抽象色块。
 *
 * 第二版缩小平铺：出现瓷砖接缝。
 *
 * 两次我都归因于"数据分辨率不够"，**这个判断是错的**。真正的数字是：
 * 原始网格相邻格平均高差 417m，而我用了 200m 等高距 ——
 * 等于每个格子摊不到一条线，抽出来当然是一块块色斑。
 *
 * 修正只需两步：双三次插值 8 倍让格差降到 ~50m，再把等高距设成 50m。
 * 教训是**我调错了参数，却去怀疑数据**。
 *
 * ⚠ 纹理是**纯装饰**：没有标注、没有比例尺、压到几乎看不见。
 * 谁都不该从这个背景里读出"哪座山在哪"。它只是让页面有山的意思。
 */

interface Props {
  /** 是否铺等高线纹理 */
  contours?: boolean;
}

export function HeroBackdrop({ contours = true }: Props) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* ① 基底：给页面一个"光从上面来"的底 */}
      <div className="absolute inset-0 bg-[linear-gradient(178deg,#eef4fd_0%,#f4f8fd_28%,#f8fafc_62%,#eef2f8_100%)]" />

      {/* ② 光晕 */}
      <div
        className="absolute inset-0"
        style={{
          /*
           * 四团光晕，色相错开。
           *
           * 单团渐变会像一块污渍；三团以上错开才有"空气感"。
           * 不透明度按 0.14~0.30 —— 再低就白得像没做，再高就开始压正文。
           */
          background: [
            // 正上方：主光，托住标题
            "radial-gradient(1250px 760px at 50% -18%, rgba(37,99,235,0.30), rgba(37,99,235,0) 66%)",
            // 右上：天青，制造色相偏移，避免整屏一个蓝
            "radial-gradient(950px 620px at 92% 2%, rgba(14,165,233,0.24), rgba(14,165,233,0) 68%)",
            // 左侧：偏靛，把左边压住，避免视觉重心全在中间
            "radial-gradient(880px 700px at 2% 30%, rgba(99,102,241,0.20), rgba(99,102,241,0) 70%)",
            // 右下：冷青收边，给画面一个方向感
            "radial-gradient(820px 560px at 96% 86%, rgba(56,189,248,0.16), rgba(56,189,248,0) 70%)",
          ].join(","),
        }}
      />

      {/*
        ③ 等高线暗纹

        由 `scripts/make-contour-texture.py` 从产品自己的 DEM 数据生成
        （梅里外转，澜沧江谷底 → 卡瓦格博群峰，高差 4,548m）。
        **这是真实地形，不是随手画的装饰线。**

        用 multiply 混合：图是「白底 + 深线」，白色在 multiply 下不产生任何效果，
        所以只有线条会压深底下的渐变 —— 不需要 alpha 通道，
        也因此能压成调色板 PNG（带 alpha 的细线几乎压不动，2200px 时到过 564KB）。

        数据源见 public/contour-texture.png 顶部的生成脚本说明。
      */}
      {contours && (
        <div
          /*
           * 不透明度 0.045。
           *
           * 一开始用了 0.085，实测下来**纹理太抢**：背景区域的灰度标准差 5.36、
           * 极差 27，读者的视线会先落到纹路上而不是标题上。
           *
           * 逐档实测（同区域灰度统计 + 肉眼对比）：
           *   0.085  σ 5.36  明显，抢内容
           *   0.06   σ 3.98  仍偏强
           *   0.045  σ 3.28  能看出有地形，但不拉走视线  ← 取这档
           *   0.03   σ 2.71  接近消失，"有质感"这件事传达不到
           *
           * 判据是"要隐约可见" —— 既不能被忽略，也不能被注意。
           */
          className="absolute inset-0 opacity-[0.045] mix-blend-multiply"
          style={{
            backgroundImage: "url(/contour-texture.png)",
            backgroundSize: "cover",
            backgroundPosition: "center 42%",
            backgroundRepeat: "no-repeat",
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
          className="absolute inset-0 opacity-[0.025] mix-blend-multiply"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E\")",
            backgroundRepeat: "repeat",
          }}
        />
      )}

      {/* 底部渐隐，让背景自然收进页面底色 */}
      <div className="absolute inset-x-0 bottom-0 h-40 bg-[linear-gradient(180deg,rgba(248,250,252,0)_0%,#f8fafc_85%)]" />
    </div>
  );
}
