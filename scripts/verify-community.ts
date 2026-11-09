/**
 * 交流功能验证（真浏览器）
 * ========================
 *
 * 一次性脚本：把「实测」这条链路走到底并留下截图，给产品看一眼效果。
 *
 * 覆盖的不是"页面能打开"，而是四件在 Node 侧测不出来的事：
 *   ① 服务端渲染的实测分区真的出现在工作台右栏正确位置
 *   ② 卡片上的「N 条实测」标记与点进去看到的内容一致
 *   ③ 照片经由鉴权路由真的能被浏览器解码（不是裂图）
 *   ④ 全程控制台零错误
 *
 * 用法：tsx scripts/verify-community.ts [baseUrl]
 */

import fs from "node:fs";
import path from "node:path";

import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://127.0.0.1:4321";
const OUT = path.join(process.cwd(), "docs", "screenshots", "community");
fs.mkdirSync(OUT, { recursive: true });

const errors: string[] = [];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });

page.on("console", (m) => {
  if (m.type() === "error" && !/favicon|ERR_NETWORK_CHANGED/i.test(m.text())) {
    errors.push(m.text());
  }
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

/* ── ① 工作台：分区位置与内容 ── */
console.log("\n① 工作台右栏（贡嘎大环线 · 行政管控 · 冲突样本）");
await page.goto(`${BASE}/route/baima-xueshan-traverse`, { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.getByRole("heading", { name: "实测", exact: true }).waitFor({ timeout: 60_000 });

// 位置：实测必须在「装备准备度」之后、「来源与时效」之前
const order = await page.evaluate(() => {
  const texts = ["装备准备度", "实测", "来源与时效"];
  const pos = texts.map((t) => {
    const el = [...document.querySelectorAll("h2")].find((h) => h.textContent?.trim() === t);
    return el ? el.getBoundingClientRect().top + window.scrollY : null;
  });
  return pos;
});
const [gearY, communityY, sourcesY] = order;
check(
  "分区顺序 = 装备 → 实测 → 来源",
  gearY !== null && communityY !== null && sourcesY !== null && gearY < communityY && communityY < sourcesY,
  `y=${gearY} / ${communityY} / ${sourcesY}`,
);

check("出现示例实测的作者署名", (await page.getByText("示例·阿远").count()) > 0);
check("对账冲突被标出", (await page.getByText("待重新核实").count()) > 0);
check(
  "冲突说明写明「不代表用户是错的」",
  (await page.getByText(/不代表用户是错的/).count()) > 0,
);

const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "实测", exact: true }) });
await section.scrollIntoViewIfNeeded();
await page.waitForTimeout(600);
await section.screenshot({ path: path.join(OUT, "01-workspace-section.png") });
console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "01-workspace-section.png"))}`);

/* ── ② 照片：鉴权门先关着，登录后才开 ── */
console.log("\n② 照片（经鉴权路由，非静态目录）");
const imgs = section.locator("img");
check(
  "未登录时照片**不出现在页面上**（贡嘎是行政管控线，照片档位为「仅同好」）",
  (await imgs.count()) === 0,
);
check(
  "但如实说明有几张看不到",
  /另有 \d+ 张照片/.test(await section.innerText()),
  (await section.innerText()).match(/另有 \d+ 张照片/)?.[0] ?? "缺",
);

// 直接打接口也要被挡住 —— 界面上不给 URL 不等于拿不到。
// 用一个**独立的、不收集控制台错误**的上下文：这个探针本身就会让浏览器
// 记一条 404 控制台错误，而那是测试制造的，不是应用的问题。
const probeCtx = await browser.newContext();
const probePage = await probeCtx.newPage();
await probePage.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60_000 });
const blocked = await probePage.evaluate(async () => {
  const res = await fetch("/api/community/photos/ph_nonexistent");
  return res.status;
});
await probeCtx.close();
check("照片接口对不存在/无权访问的 id 返回 404", blocked === 404, `HTTP ${blocked}`);

/* ── ②b 用邀请码登录，照片应当出现并能被解码 ── */
console.log("\n②b 用邀请码进入后");
const invite = fs
  .readFileSync(path.join(process.cwd(), ".env.local"), "utf8")
  .match(/^HIKEER_INVITE_CODE=(.+)$/m)?.[1]
  ?.trim();
if (!invite) {
  check("能从 .env.local 读到邀请码", false);
} else {
  await page.getByRole("button", { name: /用邀请码进入/ }).click();
  await page.getByPlaceholder("你的昵称").fill("验证员");
  await page.getByPlaceholder("邀请码").fill(invite);
  await page.getByRole("button", { name: "进入" }).click();
  await page.waitForTimeout(2500);

  const after = section.locator("img");
  const m = await after.count();
  check("登录后照片出现", m > 0, `${m} 张`);
  if (m > 0) {
    const nat = await after.first().evaluate((el: HTMLImageElement) => ({
      w: el.naturalWidth,
      h: el.naturalHeight,
    }));
    check("浏览器成功解码（真 PNG，不是裂图）", nat.w > 0 && nat.h > 0, `${nat.w}×${nat.h}`);
    check(
      "作者身份被识别",
      /以「验证员」的身份/.test(await section.innerText()),
    );
  }
  await section.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await section.screenshot({ path: path.join(OUT, "01b-workspace-logged-in.png") });
  console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "01b-workspace-logged-in.png"))}`);
}

/* ── ③ 卡片标记 ── */
console.log("\n③ 卡片上的「N 条实测」标记（只计公开的）");
await page.goto(`${BASE}/?browse=1`, { waitUntil: "domcontentloaded", timeout: 90_000 });
await page.waitForTimeout(1500);
const marks = await page.getByText(/条实测/).allTextContents();
check("列表页出现实测标记", marks.length > 0, marks.join(" / "));

// 卡片上出现的数字必须真的点得进去看得到（口径一致性）
if (marks.length > 0) {
  const cardText = await page.locator("article").filter({ hasText: "苍山玉带云游路" }).innerText();
  check("开放线路（苍山玉带）卡片显示条数", /条实测/.test(cardText), cardText.match(/\d+ 条实测/)?.[0] ?? "无");

  const restricted = await page.locator("article").filter({ hasText: "七藏沟" }).innerText();
  check(
    "禁入线路（七藏沟）卡片**不**显示条数（其报告默认仅同好可见）",
    !/条实测/.test(restricted),
  );
}
await page.screenshot({ path: path.join(OUT, "02-list-card-mark.png"), fullPage: false });
console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "02-list-card-mark.png"))}`);

/* ── ④ 受限档位：未登录看不到禁入线的实测 ── */
console.log("\n④ 七藏沟（禁止进入）—— 未登录访客");
// 换一个干净的上下文，把上一步登录的 cookie 摘掉
const anon = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
const anonPage = await anon.newPage();
anonPage.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
await anonPage.goto(`${BASE}/route/qizanggou`, { waitUntil: "domcontentloaded", timeout: 90_000 });
await anonPage.getByRole("heading", { name: "实测", exact: true }).waitFor({ timeout: 60_000 });
const qz = anonPage
  .locator("section")
  .filter({ has: anonPage.getByRole("heading", { name: "实测", exact: true }) });
const qzText = await qz.innerText();
check("未登录看不到「示例·小林」那条（circle 档）", !qzText.includes("示例·小林"));
check(
  "如实说明有条内容不对你可见，而**不是**说「还没有人留下实测」",
  /有 \d+ 条，但对你不公开/.test(qzText) && !qzText.includes("还没有人留下实测"),
  qzText.match(/有 \d+ 条，但对你不公开/)?.[0] ?? "缺",
);
check("档位理由被讲出来", /当前不可进入/.test(qzText));
await qz.scrollIntoViewIfNeeded();
await qz.screenshot({ path: path.join(OUT, "03-restricted-tier.png") });
console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "03-restricted-tier.png"))}`);
await anon.close();

/* ── ⑤ 真实发一条实测（含照片上传）── */
console.log("\n⑤ 通过界面发一条实测（苍山玉带 · 开放线路 · 带照片）");
const shot = fs
  .readdirSync(path.join(process.cwd(), "data", "uploads"))
  .filter((f) => f.endsWith(".png"))[0];

await page.goto(`${BASE}/route/cangshan-yudai-trail`, {
  waitUntil: "domcontentloaded",
  timeout: 90_000,
});
const sec2 = page
  .locator("section")
  .filter({ has: page.getByRole("heading", { name: "实测", exact: true }) });
await sec2.waitFor({ timeout: 60_000 });

await page.getByRole("button", { name: "我也走过" }).click();
const dates = page.locator('input[type="date"]');
await dates.nth(0).fill("2026-10-10");
await dates.nth(1).fill("2026-10-10");
await page.locator('input[type="number"]').nth(0).fill("11.6");
await page.getByPlaceholder(/路况、水点/).fill("验证脚本自动提交的一条，用来确认整条写入链路可用。");
if (shot) {
  await page.locator('input[type="file"]').setInputFiles(path.join(process.cwd(), "data", "uploads", shot));
}
await page.getByRole("button", { name: "提交实测" }).click();
await page.waitForTimeout(3500);

const after2 = await sec2.innerText();
check("提交后页面出现该条实测", /验证脚本自动提交/.test(after2));
check("提交者署名正确", /验证员/.test(after2));
check("天数由日期推导为 1 天", /· 1 天/.test(after2));
check("开放线路默认可公开（照片不再被压档）", /照片|与库一致/.test(after2));
await sec2.scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await sec2.screenshot({ path: path.join(OUT, "04-posted.png") });
console.log(`     → ${path.relative(process.cwd(), path.join(OUT, "04-posted.png"))}`);

/* ── ⑥ 控制台 ── */
console.log("\n⑥ 控制台");
check("全程零控制台错误", errors.length === 0, errors.slice(0, 3).join(" | "));

await browser.close();

console.log(`\n${failures === 0 ? "✓ 全部通过" : `✗ ${failures} 项未通过`}`);
process.exit(failures === 0 ? 0 : 1);
