#!/usr/bin/env node
// i18n-allow-bilingual：开发脚本，中文只出现在注释、允许清单与终端输出里。
/**
 * 双语页面审计（英文页里还有多少中文）
 * ======================================
 *
 * 用途：验收"英文页不该出现中文"。用 Playwright 打开一组页面，把**渲染后的**
 * 文本节点、`aria-label`/`title`/`alt`/`placeholder` 属性、`<title>` 抓出来，
 * 统计中文字符块（连续 CJK 算一块）。
 *
 *   node scripts/audit-i18n.mjs                # 打表，不失败
 *   node scripts/audit-i18n.mjs --strict       # 有中文就 exit 1（验收用）
 *   node scripts/audit-i18n.mjs --base http://127.0.0.1:4321 --width 390
 *
 * 允许清单（有意保留中文的地方）：
 *   · 语言切换按钮上的「中文」——语言切换器用母语写自己，是通行做法；
 *   · 路线名称等**数据**在覆盖层缺译时会回退中文（见 src/lib/localize.ts 的逐字段回退）。
 *     这一部分单独按页面报出来，方便判断"是 UI 没翻"还是"数据还没译"。
 */

import { chromium } from "playwright";

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const baseIdx = args.indexOf("--base");
const base = baseIdx >= 0 ? args[baseIdx + 1] : "http://127.0.0.1:4321";
const widthIdx = args.indexOf("--width");
const width = widthIdx >= 0 ? Number(args[widthIdx + 1]) : 1440;

/** 默认要审计的英文页。带 `?start=2026-11-28` 的页面才走"判定"分支 */
const PATHS = [
  "/en",
  "/en/?browse=1",
  "/en/plan",
  "/en/about",
  "/en/contact",
  "/en/compare?c=ala-kul,abel-tasman-coast-track",
  "/en/route/ala-kul?start=2026-11-28",
  "/en/route/wusun-gudao?start=2026-11-28",
  "/en/route/gr20-corsica",
  "/en/print/ala-kul?start=2026-11-28",
];

const CJK = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/g;

/** 有意保留中文的内容（语言切换器、机器翻译提示里的「中文版」链接等） */
const ALLOW = new Set(["中文", "中文版"]);

function count(text) {
  const hits = (text.match(CJK) ?? []).map((s) => s.trim()).filter((s) => s && !ALLOW.has(s));
  return hits;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width, height: 960 } });
const page = await ctx.newPage();

let failed = 0;

for (const path of PATHS) {
  const res = await page.goto(base + path, { waitUntil: "load", timeout: 90_000 });
  await page.waitForTimeout(400);

  const { text, attrs, title } = await page.evaluate(() => {
    const ATTRS = ["aria-label", "title", "alt", "placeholder"];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const el = n.parentElement;
      if (!el) continue;
      const tag = el.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") continue;
      texts.push(n.nodeValue ?? "");
    }
    const attrs = [];
    for (const el of document.body.querySelectorAll("*")) {
      for (const a of ATTRS) {
        const v = el.getAttribute(a);
        if (v) attrs.push(`${a}=${v}`);
      }
    }
    return { text: texts.join("\n"), attrs: attrs.join("\n"), title: document.title };
  });

  const textHits = count(text);
  const attrHits = count(attrs);
  const titleHits = count(title);
  const total = textHits.length + attrHits.length + titleHits.length;

  const status = res?.status() ?? 0;
  const bad = total > 0 || status !== 200;
  if (bad) failed += 1;

  console.log(
    `${bad ? "✗" : "✓"} ${path}  [${status}]  正文 ${textHits.length} · 属性 ${attrHits.length} · 标题 ${titleHits.length}`,
  );
  if (bad) {
    for (const s of [...new Set([...titleHits, ...attrHits, ...textHits])].slice(0, 12)) {
      console.log(`    · ${s.slice(0, 60)}`);
    }
  }
}

await browser.close();

console.log(`\n审计 ${PATHS.length} 个页面，${failed} 个不通过${strict ? "（--strict）" : ""}`);
if (strict && failed > 0) process.exit(1);
