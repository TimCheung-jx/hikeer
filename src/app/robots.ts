/**
 * robots.txt
 * ==========
 *
 * 之前站点没有 robots.txt（一路 404），爬虫只能自由枚举。
 * 结果是 GPTBot 在 `/?compare=a&compare=b&compare=c&need=...` 这种**组合维度**上
 * 无限展开：每个组合都是一个全新 URL、一次完整 SSR。这些页面语义上几乎等价于
 * 列表页首页，爬它对谁都没好处，却能把 2C2G 的机器压到 load 2。
 *
 * 这里把带查询参数的视图全部挡在爬虫之外（页面本身不禁止索引 `/` 与 `/route/*`），
 * 用户和搜索引擎该看的东西一个不少。
 */

import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/*?compare=", "/*?browse=", "/*?q=", "/*?region=", "/*?month=", "/api/", "/admin"],
      },
    ],
    sitemap: "https://hikeer.vip/sitemap.xml",
    host: "https://hikeer.vip",
  };
}
