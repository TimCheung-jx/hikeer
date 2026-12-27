import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Next.js 默认只信任 `localhost`，来自 `127.0.0.1` 的请求会被判定为跨域并**拒绝加载开发资源**
   * （HMR、客户端 chunk）。症状很隐蔽：SSR 的 HTML 一切正常，但所有客户端组件都不工作 ——
   * 地图空白、折叠不动，看起来像"代码写错了"。
   *
   * 这台机器上两者都存在（DSH 用 127.0.0.1），所以显式放行。
   */
  allowedDevOrigins: ["127.0.0.1", "localhost"],

  /**
   * 构建目录可覆盖。
   *
   * 用途是让 e2e 用独立的目录：开发者的 dev server 占着 `.next` 时，
   * e2e 再起一个 dev server 会**两个进程抢同一个构建目录**，
   * 结果是全部测试一起失败 —— 看起来像应用坏了，实际是环境冲突。
   * 实测踩过一次，排查花了不少时间。
   */
  distDir: process.env.NEXT_DIST_DIR || ".next",

  /**
   * 本地图片的缓存头。
   *
   * `public/` 下的文件 Next 默认给 `Cache-Control: public, max-age=0`，也就是
   * 每次访问都要发一次条件请求 —— 卡片一屏十几张，就白白多出十几条 RTT。
   * 这些图（`scripts/build-*.mjs` 生成）改动时跟着代码一起发布，给一天缓存够用。
   */
  async headers() {
    const imageCache = "public, max-age=86400, stale-while-revalidate=604800";
    return [
      { source: "/cards/:path*", headers: [{ key: "Cache-Control", value: imageCache }] },
      { source: "/heroes/:path*", headers: [{ key: "Cache-Control", value: imageCache }] },
    ];
  },

  // node:sqlite 是 Node 内置模块，无需 externalize
  serverExternalPackages: [],
};

export default nextConfig;
