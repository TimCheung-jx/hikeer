/**
 * sitemap.xml
 * ===========
 *
 * 只列真正的可索引页面：中文（无前缀）与英文（/en）的首页 + 每条路线详情。
 * 带筛选参数的列表页不进 sitemap —— 那是组合维度，不是内容。
 */

import type { MetadataRoute } from "next";

import { getAllRoutes } from "@/lib/db";

const BASE = "https://hikeer.vip";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = getAllRoutes();
  const now = new Date();

  const pages: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${BASE}/en`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
  ];

  for (const route of routes) {
    pages.push({
      url: `${BASE}/route/${route.id}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.7,
    });
    pages.push({
      url: `${BASE}/en/route/${route.id}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.6,
    });
  }

  return pages;
}
