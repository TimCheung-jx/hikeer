/**
 * 页脚
 * ====
 *
 * 两行：一行版权，一行**数据来源致谢**。
 *
 * 致谢不是可选的客气话 —— 轨迹与点位来自 OpenStreetMap，ODbL 许可**要求署名**；
 * 地形高程来自 Open-Meteo（CC-BY）同样要求。这不是装饰，是使用这些数据的条件。
 *
 * ── 为什么有两个变体 ──
 *
 * `full`  常规页面（落地页 / 规划 / 对比）：两行，左版权右来源。
 *
 * `bar`   工作台专用：单行、更矮。
 *         工作台是 `h-screen` + `overflow-hidden` 的双栏布局，
 *         而且**用户最可能在那里截图分享一条路线的判定结果** ——
 *         页脚要是藏在右栏滚动内容的底部，截图里就永远看不到它，
 *         而那恰恰是最需要带上域名和署名的场景。所以做成常驻的底栏。
 *
 * ⚠ 年份用 `new Date()`。这**在服务端组件里是安全的** ——
 * App Router 不会在客户端重新执行服务端组件，不存在两端渲染不一致的问题。
 */

/*
  归属文案必须覆盖两种轨迹来源（v1.7）。

  原先只写 "© OpenStreetMap contributors" —— 香港两条线的轨迹其实来自
  渔护署的官方开放数据，统一署 OSM 既错标版权、也抹掉了真正该署名的发布机构。
  逐条的真实出处写在 `geometry.sources` 里，地图上另有专门署名条。
*/
import Link from "next/link";

const DATA_CREDIT =
  "轨迹与点位 © OpenStreetMap contributors（ODbL）或官方开放数据（香港渔护署 / CSDI，逐条标注） · 地形高程 © Open-Meteo / Copernicus DEM";

export function SiteFooter({ variant = "full" }: { variant?: "full" | "bar" }) {
  const year = new Date().getFullYear();

  if (variant === "bar") {
    return (
      <footer className="shrink-0 border-t border-line bg-white px-5 py-1.5">
        <div className="flex items-center justify-between gap-4 text-[10.5px] text-ink-faint">
          <p className="shrink-0">
            © {year}{" "}
            <a
              href="https://hikeer.vip"
              className="font-medium text-ink-soft transition hover:text-brand"
            >
              hikeer.vip
            </a>
            {" · "}
            <Link href="/about" className="transition hover:text-brand">
              关于
            </Link>
            {" · "}
            <Link href="/contact" className="transition hover:text-brand">
              联系方式
            </Link>
          </p>
          <p className="truncate text-right">{DATA_CREDIT} · 底图 © Esri</p>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-line/60 px-5 py-4 sm:px-8">
      <div className="mx-auto flex max-w-[1320px] flex-col items-center justify-between gap-2 text-center text-[11px] leading-relaxed text-ink-faint sm:flex-row sm:text-left">
        <p className="shrink-0">
          © {year}{" "}
          <a
            href="https://hikeer.vip"
            className="font-medium text-ink-soft transition hover:text-brand"
          >
            hikeer.vip
          </a>{" "}
          · 保留所有权利
        </p>
        <p className="flex shrink-0 gap-3">
          <Link href="/about" className="transition hover:text-brand">
            关于 hikeer
          </Link>
          <Link href="/contact" className="transition hover:text-brand">
            联系方式
          </Link>
        </p>
        <p>
          {DATA_CREDIT} · 底图 © Esri
        </p>
      </div>
    </footer>
  );
}
