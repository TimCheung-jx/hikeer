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

  // node:sqlite 是 Node 内置模块，无需 externalize
  serverExternalPackages: [],
};

export default nextConfig;
