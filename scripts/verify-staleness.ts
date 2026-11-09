/**
 * 开放状态保鲜期 —— 真浏览器验证
 * ==============================
 *
 * 这一改动的风险不在逻辑（单测已覆盖），而在**用户看不出发生了什么**：
 * 一条昨天还显示「✓ 可以进入」的线，今天突然变「无法判断」，
 * 如果界面上没有说明，它看起来就像坏了。
 *
 * 所以这里验证的是"降级是否可见、可解释"，以及反向的东西：
 * 保守结论有没有被误伤。
 *
 * 用法：tsx scripts/verify-staleness.ts [baseUrl]
 */

import fs from "node:fs";
import path from "node:path";

import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://127.0.0.1:4321";
const OUT = path.join(process.cwd(), "docs", "screenshots", "staleness");
fs.mkdirSync(OUT, { recursive: true });

const errors: string[] = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on("console", (m) => {
  if (m.type() === "error" && !/favicon|ERR_NETWORK_CHANGED/i.test(m.text())) errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

let fails = 0;
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) fails++;
};

/* ── ① 远期：open 状态过期 → 无法判断，且给出原因 ── */
console.log("\n① 苍山玉带（正常开放）· 出发日 2027-09-10（超出 90 天保鲜期）");
await page.goto(`${BASE}/route/cangshan-yudai-trail?start=2027-09-10`, {
  waitUntil: "domcontentloaded",
  timeout: 90_000,
});
await page.waitForTimeout(1200);
const body = await page.locator("body").innerText();
check("判定为「无法判断」", body.includes("无法判断"));
check(
  "说明了为什么：开放状态已过期",
  /最后一次核实「正常开放」是在 2026-10-05/.test(body),
);
check("说清了距出发日多少天", /\d{3} 天（超过 90 天）/.test(body));
check("没有仍显示「✓ 可进」的判定头", !/9 月 10 日\s*可以进入/.test(body));

await page.screenshot({ path: path.join(OUT, "01-verdict-expired.png") });
console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "01-verdict-expired.png"))}`);

/* ── ② 近端：保内日期仍然给出正面结论 ── */
console.log("\n② 同一条线 · 出发日 2026-10-25（保鲜期内）");
await page.goto(`${BASE}/route/cangshan-yudai-trail?start=2026-10-25`, {
  waitUntil: "domcontentloaded",
  timeout: 90_000,
});
await page.waitForTimeout(1000);
const body2 = await page.locator("body").innerText();
check("未误伤：保鲜期内仍给出可进结论", /有风险|可以进入/.test(body2), (body2.match(/10 月 25 日\s*\S+/) ?? ["?"])[0]);
check("未误伤：不再报「无法判断」为唯一结论", !/开放状态可能已经变化/.test(body2));

/* ── ③ 来源区把核实年龄与后果讲出来 ── */
console.log("\n③ 来源与时效区");
const srcSection = page.locator("section").filter({ hasText: "来源与时效" }).first();
const srcText = await srcSection.innerText();
check(
  "显示核实年龄",
  // shortDate 渲染成 2026.10.05（点分隔），不是 ISO 的连字符
  /最近核实\s*[\d.\-]+（\d+ 天前）/.test(srcText),
  (srcText.match(/（\d+ 天前）/) ?? ["?"])[0],
);

/* ── ④ 卡片上的核实年龄标记 ── */
console.log("\n④ 列表卡片");
await page.goto(`${BASE}/?browse=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.waitForTimeout(2000);
const cards = await page.locator("article").allInnerTexts();
check("卡片显示核实年龄", cards.some((c) => /天前核实|核实已过期/.test(c)));
const openCard = cards.find((c) => c.includes("苍山玉带云游路")) ?? "";
check("开放线路卡片带核实年龄", /天前核实|核实已过期/.test(openCard), (openCard.match(/·\s*\d+ 天前核实|核实已过期\s*\d+ 天/) ?? ["?"])[0]);

/* ── ⑤ 保守结论没有被误伤 ── */
console.log("\n⑤ 保守结论不受影响（这是改动最该守住的一侧）");
await page.goto(`${BASE}/route/qizanggou`, { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.waitForTimeout(900);
const qz = await page.locator("body").innerText();
check("七藏沟（禁止进入）仍判「不可进入」", qz.includes("不可进入"));
check("没被降级成「无法判断」", !/最后一次核实「正常开放」/.test(qz));

await page.goto(`${BASE}/route/yubeng`, { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.waitForTimeout(900);
const yb = await page.locator("body").innerText();
check("雨崩（行政管控）仍至少「需手续」", /需手续/.test(yb));

/* ── ⑥ 控制台 ── */
console.log("\n⑥ 控制台");
check("零控制台错误", errors.length === 0, errors.slice(0, 3).join(" | "));

await browser.close();
console.log(`\n${fails === 0 ? "✓ 全部通过" : `✗ ${fails} 项未通过`}`);
process.exit(fails === 0 ? 0 : 1);
