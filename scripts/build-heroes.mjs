/**
 * 生成落地页的本地实景图
 * =========================
 *
 * 落地页原来直接吃 Wikimedia 的 1280px JPEG：7 张图合计 2.9 MB，
 * 而且 `thumb.wikimedia.org` 在国内网络下**时快时慢、偶发不可达**。
 * 首屏最大的那一块等待就来自这里。
 *
 * 这个脚本把 7 张示例路线的首图下载下来，转成本地 WebP 三档尺寸：
 *
 *   public/heroes/<routeId>-640.webp   手机 1x
 *   public/heroes/<routeId>-960.webp   桌面 1x
 *   public/heroes/<routeId>-1280.webp  桌面 2x
 *
 * 生成物进仓库（合计约 400 KB），部署时跟静态资源一起走，
 * 首屏图片变成同源、可长缓存、可 srcset —— 不再依赖境外图片 CDN。
 *
 * 用法：node scripts/build-heroes.mjs
 * 依赖：curl、cwebp（brew install webp）
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "heroes");

const ROUTES = [
  "tour-du-mont-blanc",
  "torres-del-paine-w",
  "everest-base-camp",
  "kumano-kodo-nakahechi",
  "camino-frances",
  "maclehose-trail",
  "kailash-kora",
];

const SIZES = [
  { width: 640, quality: 60 },
  { width: 960, quality: 62 },
  { width: 1280, quality: 64 },
];

function sourceUrl(routeId) {
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "data/routes", `${routeId}.json`), "utf8"));
  const photo = doc.photos?.[0];
  if (!photo?.thumbUrl) throw new Error(`${routeId}: 没有照片`);
  // Wikimedia 的缩略图 URL 里带宽度，直接换成我们要的源尺寸；utm 参数一律丢掉
  const url = new URL(photo.thumbUrl);
  url.search = "";
  url.pathname = url.pathname.replace(/\/\d+px-/, "/1280px-");
  return url.toString();
}

fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hikeer-heroes-"));

let total = 0;
for (const id of ROUTES) {
  const url = sourceUrl(id);
  const jpg = path.join(tmp, `${id}.jpg`);
  execFileSync("curl", ["-sfL", "--max-time", "90", "-o", jpg, url]);
  const srcBytes = fs.statSync(jpg).size;

  const written = [];
  for (const { width, quality } of SIZES) {
    const out = path.join(OUT, `${id}-${width}.webp`);
    execFileSync("cwebp", ["-quiet", "-m", "6", "-sharp_yuv", "-q", String(quality), "-resize", String(width), "0", jpg, "-o", out]);
    const bytes = fs.statSync(out).size;
    total += bytes;
    written.push(`${width}w=${Math.round(bytes / 1024)}KB`);
  }
  console.log(`${id.padEnd(26)} ${Math.round(srcBytes / 1024)}KB → ${written.join(" ")}`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n共 ${ROUTES.length} 张，合计 ${Math.round(total / 1024)} KB → public/heroes/`);
