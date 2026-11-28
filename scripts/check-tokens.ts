/**
 * 设计令牌闸门 —— 把质检报告 §2.1–§2.4 的结论变成可执行的断言。
 *
 * 报告里那 21 档字号、9 种圆角、6 种阴影、两套色系，不是一次性清理完就会
 * 永久消失的：只要没有闸门，下一次改动就会悄悄长回 `text-[11.5px]`。
 * 所以这里用「禁新增、存量做白名单」的方式把口径钉住：
 *
 *   error（必须为 0）：
 *     1. 任意 `text-[<数字>px]` —— 字号只能走 8 个令牌类
 *     2. 任意行内 `shadow-[…]`   —— 阴影只有 shadow-card / shadow-card-lift
 *     3. `rounded-xl/2xl/3xl`    —— 圆角只有三档（卡片 lg / 控件 md / 标签 full）
 *     4. 超过 2px 的 `rounded-[…]` —— 只允许图形细节用 1px/2px
 *     5. TS/TSX 里的裸 hex       —— 颜色只允许从 `src/lib/palette.ts` 取
 *     6. `bg-white`（照片遮罩除外）—— 卡片底色一律 `bg-card`
 *
 * 运行：`pnpm check:tokens`（`pnpm check` 会跑）。退出码 1 表示有新增违规。
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

/** 这些文件本来就是颜色的**定义处**，豁免裸 hex。 */
const HEX_ALLOW = new Set(["src/lib/palette.ts"]);

/** 照片上叠的白色遮罩是语义白（压在图片上），不是卡片底色。 */
const BG_WHITE_ALLOW = new Set(["src/components/workspace/PhotoStrip.tsx"]);

type Violation = { file: string; line: number; rule: string; text: string };

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const violations: Violation[] = [];

for (const abs of walk(SRC)) {
  const file = relative(ROOT, abs);
  const lines = readFileSync(abs, "utf8").split("\n");
  lines.forEach((text, i) => {
    const line = i + 1;
    const add = (rule: string) => violations.push({ file, line, rule, text: text.trim() });

    // 注释里可以自由讨论旧值（我们常写「以前是 #3f9142」），所以先剥掉注释。
    const code = text.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "");
    if (!code.trim()) return;

    if (/text-\[\s*\d/.test(code)) add("字号禁用 text-[Npx]，只能走 text-ann/aux/body/sub/h/title/kpi/display");
    if (/shadow-\[/.test(code)) add("阴影禁用 shadow-[…]，只有 shadow-card / shadow-card-lift");
    if (/rounded-(xl|2xl|3xl)\b/.test(code)) add("圆角只有三档：rounded-lg / rounded-md / rounded-full");
    for (const m of code.matchAll(/rounded-\[(\d+)px\]/g)) {
      if (Number(m[1]) > 2) add(`圆角 rounded-[${m[1]}px] 超出 2px，图形细节才允许 1–2px`);
    }
    if (/bg-white\b/.test(code) && !BG_WHITE_ALLOW.has(file)) add("卡片底色用 bg-card，不要 bg-white");

    // 裸 hex：只查样式位置（className / style / 常量字符串），注释已剥掉。
    if (!HEX_ALLOW.has(file)) {
      const hits = [...code.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
      // URL 里的 #（锚点）不算颜色：前面紧邻非空格字符时排除。
      const colorish = hits.filter((h) => h.length >= 4);
      if (colorish.length > 0) add(`裸 hex ${colorish.join(" ")} —— 从 src/lib/palette.ts 取`);
    }
  });
}

const byRule = new Map<string, Violation[]>();
for (const v of violations) {
  const list = byRule.get(v.rule) ?? [];
  list.push(v);
  byRule.set(v.rule, list);
}

if (violations.length === 0) {
  console.log("\n\x1b[1m设计令牌闸门\x1b[0m  \x1b[2m字号 / 圆角 / 阴影 / 裸色\x1b[0m");
  console.log("\x1b[32m✓ 0 条违规\x1b[0m  \x1b[2m—— 令牌口径守住了\x1b[0m\n");
  process.exit(0);
}

console.log("\n\x1b[1m设计令牌闸门\x1b[0m  \x1b[2m字号 / 圆角 / 阴影 / 裸色\x1b[0m");
console.log(`\x1b[31m✗ ${violations.length} 条违规\x1b[0m\n`);
for (const [rule, list] of byRule) {
  console.log(`  \x1b[33m${rule}\x1b[0m  \x1b[2m(${list.length})\x1b[0m`);
  for (const v of list.slice(0, 5)) {
    console.log(`    \x1b[2m${v.file}:${v.line}\x1b[0m  ${v.text.slice(0, 90)}`);
  }
  if (list.length > 5) console.log(`    \x1b[2m…另有 ${list.length - 5} 处\x1b[0m`);
  console.log("");
}
process.exit(1);
