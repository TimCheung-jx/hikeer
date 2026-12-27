/**
 * 卡片封面图
 * ==========
 *
 * 列表卡片上的那张图是首屏里**数量最多、最容易踩坑**的资源，这里统一收口。
 *
 * 1. 本地优先：`scripts/build-card-thumbs.mjs` 会把每条路线的封面下载、转成
 *    `public/cards/<routeId>.webp`（640 宽、30–60 KB）。存在就用它 —— 同源、
 *    可长缓存、国内不用翻墙等 Wikimedia。
 *
 * 2. 远端兜底：没有本地图的路线（新收录、忘了跑脚本）不能显示黑块。
 *    原来是把 URL 里的 `1280px-` 换成 `640px-`，但**原图宽度不够 640 时
 *    Wikimedia 直接回 400**，卡片就只剩一块黑底（线上真实出现过）。
 *    改成走 `Special:Redirect/file/<文件名>?width=640`：由 Wikimedia 自己挑
 *    一个合法宽度再 302 过去，永远不会 400。
 */

import { existsSync } from "node:fs";
import path from "node:path";

const CARD_DIR = path.join(process.cwd(), "public", "cards");

/** 本地缩略图路径；没生成过就返回 null（调用方退到远端） */
export function localCardPhoto(routeId: string): string | null {
  return existsSync(path.join(CARD_DIR, `${routeId}.webp`)) ? `/cards/${routeId}.webp` : null;
}

/**
 * Wikimedia 缩略图 URL → 稳定可用的地址。
 * `.../thumb/d/d2/Machame_Gate.jpg/640px-Machame_Gate.jpg` → 文件名 `Machame_Gate.jpg`
 */
export function robustPhotoUrl(url: string, width = 640): string {
  try {
    const parsed = new URL(url);
    // 已经是本地资源（`/cards/...`）或非 Wikimedia，原样返回
    if (!/\/thumb\//.test(parsed.pathname)) return url;
    const segment = parsed.pathname.split("/").pop() ?? "";
    const fileName = segment.replace(/^\d+px-/, "");
    if (!fileName) return url;
    return `https://commons.wikimedia.org/wiki/Special:Redirect/file/${fileName}?width=${width}`;
  } catch {
    return url;
  }
}

/** 卡片封面最终地址：本地优先，其次稳定的远端地址 */
export function cardCoverUrl(routeId: string, fallback: string): string {
  return localCardPhoto(routeId) ?? robustPhotoUrl(fallback);
}
