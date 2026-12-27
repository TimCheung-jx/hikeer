/**
 * 生成列表卡片的本地缩略图
 * =========================
 *
 * 两件事同时解决：
 *
 * 1. **黑图 bug**：data 里 `photos[0].thumbUrl` 有一批是 `thumb.wikimedia.org/.../640px-`
 *    这种"宽度桶"，而原图比 640 宽不了多少时 Wikimedia 直接回 **400**。
 *    卡片于是只显示一块黑底 + 摄影者名字（线上实测出现）。
 *    这里统一走 `Special:Redirect/file/<文件名>?width=640`，由 Wikimedia 自己
 *    挑一个合法宽度，再用 `-L` 跟到真实文件 —— 不会再 400。
 *
 * 2. **国内访问慢**：卡片图原先直连境外 CDN，`thumb.wikimedia.org` 在国内时快时慢、
 *    偶发不可达。转成本地 WebP 后跟静态资源一起发，同源、可长缓存。
 *
 * 生成物：public/cards/<routeId>.webp（640 宽，约 30–60 KB，106 张合计 ~4 MB）
 *
 * 用法：node scripts/build-card-thumbs.mjs [起始索引] [结束索引]
 * 依赖：curl、cwebp。Wikimedia 对密集请求会 429，脚本内置 1.5s 间隔与两次重试。
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "cards");
const WIDTH = 640;
const QUALITY = 58;
const DELAY_MS = 1500;

const files = fs.readdirSync(path.join(ROOT, "data/routes")).filter((f) => f.endsWith(".json")).sort();
const from = Number(process.argv[2] ?? 0);
const to = Number(process.argv[3] ?? files.length);

fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hikeer-cards-"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function download(url, dest) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const r = execFileSync("curl", ["-sL", "-o", dest, "-w", "%{http_code}", "--max-time", "60", url], {
      encoding: "utf8",
    }).trim();
    if (r === "200" && fs.existsSync(dest) && fs.statSync(dest).size > 5000) return true;
    if (r === "429") sleep(8000);
  }
  return false;
}

let done = 0;
let skipped = 0;
let total = 0;

for (const file of files.slice(from, to)) {
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "data/routes", file), "utf8"));
  const id = doc.id;
  const out = path.join(OUT, `${id}.webp`);
  if (fs.existsSync(out)) {
    skipped += 1;
    continue;
  }
  const photo = (doc.photos ?? [])[0];
  const name = photo?.pageUrl?.split("/wiki/")[1] ?? photo?.pageUrl?.rsplit?.("/", 1)?.[1];
  if (!name) {
    console.log(`${id.padEnd(28)} 跳过：没有图片来源`);
    skipped += 1;
    continue;
  }
  const jpg = path.join(tmp, `${id}.jpg`);
  const ok = download(
    `https://commons.wikimedia.org/wiki/Special:Redirect/file/${name}?width=${WIDTH}`,
    jpg,
  );
  if (!ok) {
    console.log(`${id.padEnd(28)} 失败：下载不到`);
    skipped += 1;
    await sleep(DELAY_MS);
    continue;
  }
  execFileSync("cwebp", ["-quiet", "-m", "6", "-sharp_yuv", "-q", String(QUALITY), "-resize", String(WIDTH), "0", jpg, "-o", out]);
  const bytes = fs.statSync(out).size;
  total += bytes;
  done += 1;
  console.log(`${id.padEnd(28)} ${Math.round(bytes / 1024)}KB`);
  await sleep(DELAY_MS);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n新增 ${done} 张，跳过 ${skipped} 张，合计 ${Math.round(total / 1024)} KB → public/cards/`);
