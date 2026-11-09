/**
 * 地图覆盖层布局回归
 * ==================
 *
 * 这个文件测的是**只有真浏览器量得出来**的东西：绝对定位的覆盖层会不会互相压住。
 *
 * 起因是一个真实 bug：Leaflet 自带的缩放控件固定钉在 top-left 10px，
 * 而路线名牌也在同一处 —— 两者完全叠在一起（实测都在 x=21 / y=77），
 * 缩放按钮盖住了路线名。单测、typecheck、构建全绿，只有截图能看见。
 *
 * 修法不是"调个间距"，而是把名牌与缩放按钮放进**同一个纵向 flex 列**，
 * 让它们结构上不可能重叠。所以这里要断言的是几何关系，不是某个 class 名：
 *   ① 各覆盖层两两不相交（三种视口宽度下都要成立）
 *   ② 缩放按钮真的能改变地图层级
 *
 * 用法：pnpm tsx scripts/verify-map.ts [baseUrl]
 */

import fs from "node:fs";
import path from "node:path";

import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://127.0.0.1:4321";
const OUT = path.join(process.cwd(), "docs", "screenshots", "mapfix");

/** 在页面里量几何关系。写成字符串是因为 evaluate 里的 esbuild 辅助函数会炸。 */
const MEASURE = `
(function () {
  function rect(el) {
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
  }
  function overlap(a, b) {
    if (!a || !b) return false;
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  var name = document.querySelector('[data-map-overlay="name"]');
  var zoom = document.querySelector('[data-map-overlay="zoom"]');
  var switcher = null;
  var divs = [].slice.call(document.querySelectorAll('div'));
  for (var j = 0; j < divs.length; j++) {
    var c = divs[j].className;
    if (typeof c === 'string' && c.indexOf('absolute right-2.5 top-2.5') >= 0) { switcher = divs[j]; break; }
  }
  var nr = rect(name), zr = rect(zoom), sr = rect(switcher);
  return {
    name: nr, zoom: zr, switcher: sr,
    leafletZoom: rect(document.querySelector('.leaflet-control-zoom')),
    nameZoomOverlap: overlap(nr, zr),
    zoomSwitcherOverlap: overlap(zr, sr),
    nameSwitcherOverlap: overlap(nr, sr)
  };
})()
`;

/** 当前地图上所有瓦片的 z 层（去重、升序）。只看第一个瓦片会读到过期的旧层。 */
const TILE_LEVELS = `
(function () {
  var seen = {};
  var out = [];
  var tiles = document.querySelectorAll('.leaflet-tile');
  for (var i = 0; i < tiles.length; i++) {
    var s = tiles[i].getAttribute('src') || '';
    var m = s.match(/\\/(\\d+)\\/\\d+\\/\\d+\\.(png|jpg)/);
    if (m && !seen[m[1]]) { seen[m[1]] = 1; out.push(Number(m[1])); }
  }
  out.sort(function (a, b) { return a - b; });
  return out;
})()
`;

/**
 * 等地图上的瓦片层级稳定下来再断言。
 *
 * 为什么必须等：Leaflet 在缩放动画期间会把旧层级的瓦片留在 DOM 里（淡出中），
 * 直接取"最大 z"会读到正在消失的旧层 —— 实测出现过 14 → 14 的假失败。
 * 做法：连续两次采样一致才算稳定。
 */
async function stableLevels(page: import("playwright").Page): Promise<number[]> {
  let prev: number[] = [];
  for (let i = 0; i < 20; i++) {
    const cur = (await page.evaluate(TILE_LEVELS)) as number[];
    if (cur.length > 0 && cur.join(",") === prev.join(",")) return cur;
    prev = cur;
    await page.waitForTimeout(300);
  }
  return prev;
}

let fails = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) fails++;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();

  for (const vp of [
    { width: 1600, height: 1000 },
    { width: 1100, height: 900 },
    { width: 420, height: 800 },
  ]) {
    const page = await browser.newPage({ viewport: vp });
    const errs: string[] = [];
    page.on("pageerror", (e) => errs.push(e.message));

    await page.goto(`${BASE}/route/cangshan-yudai-trail`, {
      waitUntil: "domcontentloaded",
      timeout: 90_000,
    });
    await page.waitForSelector(".leaflet-container", { timeout: 60_000 });
    await page.waitForTimeout(2_500);

    const m = (await page.evaluate(MEASURE)) as Record<string, unknown>;
    console.log(`\n视口 ${vp.width}×${vp.height}`);
    console.log("    ", JSON.stringify({ name: m.name, zoom: m.zoom, switcher: m.switcher }));

    check("Leaflet 自带缩放控件已让位", m.leafletZoom === null);
    check("路线名牌与缩放按钮不相交", m.nameZoomOverlap === false);
    check("缩放按钮与图层切换器不相交", m.zoomSwitcherOverlap === false);
    check("路线名牌与图层切换器不相交", m.nameSwitcherOverlap === false);
    check("无页面 JS 异常", errs.length === 0, errs.slice(0, 2).join(" | "));

    if (vp.width === 1600) {
      const before = await stableLevels(page);
      await page.getByRole("button", { name: "放大" }).click();
      const after = await stableLevels(page);
      const maxBefore = before.at(-1) ?? -1;
      const maxAfter = after.at(-1) ?? -1;
      check(
        "点「放大」真的提高了地图层级",
        maxAfter > maxBefore,
        `z ${maxBefore} → ${maxAfter}`,
      );

      await page.getByRole("button", { name: "缩小" }).click();
      const back = await stableLevels(page);
      const maxBack = back.at(-1) ?? -1;
      check("点「缩小」能降回原层级", maxBack < maxAfter, `z ${maxAfter} → ${maxBack}`);

      await page.locator(".leaflet-container").screenshot({ path: path.join(OUT, "01-workspace.png") });
      console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "01-workspace.png"))}`);
    }
    await page.close();
  }

  await browser.close();
  console.log(`\n${fails === 0 ? "✓ 全部通过" : `✗ ${fails} 项未通过`}`);
  process.exit(fails === 0 ? 0 : 1);
})();
