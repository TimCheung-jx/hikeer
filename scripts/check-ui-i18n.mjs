#!/usr/bin/env node
/**
 * 界面文案中英化自检
 * ==================
 *
 *   node scripts/check-ui-i18n.mjs src/components/RouteCard.tsx ...
 *   node scripts/check-ui-i18n.mjs --strict <files…>   # 有违规就 exit 1
 *
 * 规则只有一条：**用户可见的中文必须出现在 `copy({ zh: { … } })` 块里**。
 * 注释、`//`、`/* *\/` 里的中文一律放过（代码注释保持中文）。
 *
 * 判定办法：把源码里的注释抹掉 → 找出含中文的字符串字面量 →
 * 如果它所在的字符区间落在某个 `copy({` … `})` 的 zh 分支内，算合格；
 * 否则报违规（行号 + 片段）。
 *
 * 例外：文件里带 `i18n-allow-bilingual` 字样时整份跳过 —— 这是给
 * `src/lib/**` 这类"双语在同一个函数里并排写"的库层用的
 * （形如 `t(locale, "中文", "English")`），它们的结构不是 copy()，
 * 用本脚本的规则判会全是误报。加了这个标记的文件由人 + 类型系统保证。
 */
import fs from "node:fs";

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const args = process.argv.slice(2);

/**
 * 允许清单：文件 → 理由。只收「中文不会出现在页面上」的文件
 * （内部运营页、服务端日志与入库错误）。UI 组件一律不许进表。
 */
const ALLOWLIST_FILE = new URL("./i18n-allowlist.json", import.meta.url);
let allowlist = {};
try {
  allowlist = JSON.parse(fs.readFileSync(ALLOWLIST_FILE, "utf8")).files ?? {};
} catch {
  allowlist = {};
}
const strict = args.includes("--strict");
let files = args.filter((a) => !a.startsWith("--"));

/** 不传文件时扫全仓 `src/**`（`--strict` 进 CI 用这个形态）。 */
if (files.length === 0) {
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const full = `${dir}/${d.name}`;
      if (d.isDirectory()) return walk(full);
      return /\.(ts|tsx)$/.test(d.name) ? [full] : [];
    });
  files = walk("src");
}

function stripComments(src) {
  // 用等长空格替换注释，保持偏移量不变
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, p1) => p1 + " ".repeat(m.length - p1.length));
}

/**
 * 找出所有 `pageMetadata({ … })` 的字符区间。
 *
 * 页面 metadata 的标题/描述天然是 `{ zh, en }` 成对的（见 src/i18n/meta.ts），
 * 页面是服务端组件、用不了 copy()。把整个调用区间算作"合格区间"。
 */
function metadataBlocks(src) {
  const ranges = [];
  const re = /\bpageMetadata\(/g;
  let m;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = src.indexOf("(", m.index);
    let quote = null;
    for (; i < src.length; i += 1) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\") i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") depth += 1;
      else if (ch === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    ranges.push([m.index, i + 1]);
  }
  return ranges;
}

/** 找出所有 `copy({` 的字符区间（粗略但够用：括号配对 + 跳过字符串） */
function copyBlocks(src) {
  const ranges = [];
  const re = /\bcopy\(\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index;
    let depth = 0;
    let i = src.indexOf("{", m.index);
    let quote = null;
    for (; i < src.length; i += 1) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\") i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    ranges.push([start, i + 1]);
  }
  return ranges;
}

/** zh 分支在 copy 块内的区间（从 `zh:` 到下一个顶层 `en:` 之前） */
function zhRanges(src, blocks) {
  const out = [];
  for (const [s, e] of blocks) {
    const seg = src.slice(s, e);
    /*
     * 用**词边界**匹配 `zh:` / `en:`，不能 indexOf("en:")。
     * 反例：`open: "…"` 里的 `en:` 是 "op|en:" 的子串 —— 旧实现会把它当成
     * en 分支起点，于是 zh 区间提前截断、后面全部 zh 键被误报（真实踩过）。
     */
    const zhAt = seg.search(/(^|[\s,{])zh\s*:/);
    const enAt = seg.search(/(^|[\s,{])en\s*:/);
    if (zhAt === -1) continue;
    const zhStart = s + zhAt;
    const zhEnd = enAt > zhAt ? s + enAt : e;
    out.push([zhStart, zhEnd]);
  }
  return out;
}

function inside(pos, ranges) {
  return ranges.some(([s, e]) => pos >= s && pos < e);
}

let violations = 0;
let checked = 0;
let skipped = 0;
for (const file of files) {
  if (!fs.existsSync(file)) {
    console.log(`✗ 找不到 ${file}`);
    violations += 1;
    continue;
  }
  if (allowlist[file]) {
    skipped += 1;
    console.log(`✓ ${file}（按允许清单跳过：${allowlist[file]}）`);
    continue;
  }
  const raw = fs.readFileSync(file, "utf8");
  // 库层文件：双语在同一个函数里并排写（t(locale, zh, en)），不走 copy() 结构
  if (raw.includes("i18n-allow-bilingual")) {
    skipped += 1;
    console.log(`✓ ${file}（库层双语，按 i18n-allow-bilingual 跳过）`);
    continue;
  }
  const blanked = stripComments(raw);
  const blocks = copyBlocks(blanked);
  const zh = [...zhRanges(blanked, blocks), ...metadataBlocks(blanked)];
  const lines = raw.split("\n");
  const hits = [];
  /** 字符串字面量区间（跳过转义） */
  const stringSpans = [];
  for (let i = 0; i < blanked.length; i += 1) {
    const ch = blanked[i];
    if (ch !== '"' && ch !== "'" && ch !== "`") continue;
    let j = i + 1;
    while (j < blanked.length) {
      if (blanked[j] === "\\") { j += 2; continue; }
      if (blanked[j] === ch) break;
      j += 1;
    }
    stringSpans.push([i, j + 1, blanked.slice(i + 1, j)]);
    i = j;
  }
  const inStrings = (pos) => stringSpans.find(([s, e]) => pos >= s && pos < e);
  // ① 字符串里的中文（必须落在 copy zh 块内）
  for (const [s, , value] of stringSpans) {
    if (!CJK.test(value) || inside(s, zh)) continue;
    const lineNo = blanked.slice(0, s).split("\n").length;
    hits.push({ line: lineNo, text: lines[lineNo - 1]?.trim().slice(0, 100) ?? value.slice(0, 60) });
  }
  // ② JSX 正文里的中文（不在字符串、不在注释、不在 copy zh 块）
  for (let i = 0; i < blanked.length; i += 1) {
    if (!CJK.test(blanked[i])) continue;
    if (inStrings(i) || inside(i, zh)) continue;
    const lineNo = blanked.slice(0, i).split("\n").length;
    hits.push({ line: lineNo, text: `(JSX 文本) ${lines[lineNo - 1]?.trim().slice(0, 100)}` });
  }
  // 同一行同一类问题只报一次（JSX 正文按字符命中会重复）
  const seen = new Set();
  const deduped = [];
  for (const h of hits.sort((a, b) => a.line - b.line)) {
    const k = `${h.line}|${h.text}`;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(h);
  }
  hits.length = 0;
  hits.push(...deduped);
  checked += 1;
  if (hits.length) {
    violations += hits.length;
    console.log(`\n${file} (${hits.length} 处):`);
    for (const h of hits.slice(0, 20)) console.log(`  ${h.line}: ${h.text}`);
    if (hits.length > 20) console.log(`  … 另外 ${hits.length - 20} 处`);
  } else {
    console.log(`✓ ${file}`);
  }
}
console.log(
  `\n检查 ${checked} 个文件，违规 ${violations} 处` +
    (skipped ? `（另有 ${skipped} 个库层文件按 i18n-allow-bilingual 跳过）` : ""),
);
if (strict && violations > 0) process.exit(1);
