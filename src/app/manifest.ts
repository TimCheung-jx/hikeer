import type { MetadataRoute } from "next";

/**
 * PWA manifest —— 让手机能把这个站"装"成 App
 * ==========================================
 *
 * 手机浏览器打开局域网地址后「添加到主屏幕」，有了 manifest 才会：
 *   · 显示正确名称（hikeer）而不是长标题
 *   · 用我们的图标，而不是网页截图
 *   · `display: standalone` → 打开时**没有浏览器地址栏**，跟原生 App 一样
 *
 * ── 为什么没有 service worker ──
 *
 * 故意不做离线缓存。
 *
 * 这是个**安全相关**的工具：准入状态会变（临时闭园、暴雪封路），
 * 用户看到的必须是刚取回来的数据。离线缓存会让人在山上打开一个
 * 显示「可以进入」的旧页面 —— 而那天可能正好封了。
 *
 * 没有网络时,宁可明确地打不开，也不要给一份可能过期的判定。
 *
 * ── 关于 Android 的 HTTPS 要求 ──
 *
 * Chrome 只在 **HTTPS 或 localhost** 下提供"安装应用"。
 * 局域网走的是 `http://192.168.x.x:4321`，Android 上只会得到书签快捷方式；
 * iOS Safari 宽松些，HTTP 下也能装成独立图标。
 * 想两端都能装，需要给局域网配 HTTPS，或经隧道用 https 域名访问。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "hikeer · 高原徒步决策引擎",
    short_name: "hikeer",
    description:
      "云南 / 川西 / 西藏高海拔徒步路线的准入判定、地形剖面与全链路溯源",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f8fafc",
    theme_color: "#f8fafc",
    lang: "zh-CN",
    categories: ["travel", "health", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // maskable 必须单独提供：Android 会把它裁成圆形，图形得留出安全区
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png", purpose: "any" },
    ],
    shortcuts: [
      { name: "路线库", url: "/?browse=1", description: "浏览全部路线" },
      { name: "全年规划", url: "/plan", description: "按月份看哪些线能走" },
    ],
  };
}
