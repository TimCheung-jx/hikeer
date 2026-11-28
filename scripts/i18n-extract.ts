/**
 * 提取待翻译字段
 * ==============
 *
 *   pnpm i18n:extract           只报告进度（写盘前先看差多少）
 *   pnpm i18n:extract --write   写 `data/i18n/routes/<id>.json`
 *   pnpm i18n:extract --write --only gr20-corsica,tour-du-mont-blanc
 *
 * 产物是一份"双层"结构：
 *
 *   {
 *     "id": "gr20-corsica",
 *     "updatedAt": "2026-11-26",
 *     "source": { "name": "GR20 科西嘉穿越", ... },   ← 当时的中文原文
 *     "en":     { "name": "GR20 Corsica Traverse", ... } ← 译文
 *   }
 *
 * 为什么要存 `source`：路线数据会继续更新，译文会悄悄过期。运行时
 * 比对 `source[path]` 与当前中文原文，**不一致就回退显示中文** ——
 * 宁可让英文读者看到一句中文，也不能让所有人看到一句错位/过期的英文。
 * 这类"静默错位"是机器翻译最容易出的事故，靠人眼审是看不出���的。
 */

import fs from "node:fs";
import path from "node:path";

import { translatableFields } from "../src/lib/i18n-paths";

const ROOT = process.cwd();
const ROUTES_DIR = path.join(ROOT, "data", "routes");
const OUT_DIR = path.join(ROOT, "data", "i18n", "routes");

type Overlay = {
  id: string;
  updatedAt: string;
  source: Record<string, string>;
  en: Record<string, string>;
};

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function sortKeys(map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const onlyIndex = args.indexOf("--only");
  const only = onlyIndex >= 0 ? new Set(args[onlyIndex + 1]?.split(",").map((s) => s.trim())) : null;

  if (!fs.existsSync(ROUTES_DIR)) {
    console.error(`✗ 找不到 ${ROUTES_DIR}`);
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort();

  let totalFields = 0;
  let totalTranslated = 0;
  let written = 0;
  const pending: { id: string; missing: number }[] = [];

  for (const file of files) {
    const route = readJson<Record<string, unknown>>(path.join(ROUTES_DIR, file));
    const id = String(route.id ?? path.basename(file, ".json"));
    if (only && !only.has(id)) continue;

    const fields = translatableFields(route);
    const outFile = path.join(OUT_DIR, `${id}.json`);
    const previous = fs.existsSync(outFile) ? readJson<Overlay>(outFile) : null;

    const source: Record<string, string> = {};
    const en: Record<string, string> = {};
    for (const { path: fieldPath, value } of fields) {
      source[fieldPath] = value;
      /* 保留已有译文：路径相同且原文没变才沿用。 */
      const kept = previous?.en[fieldPath];
      if (kept && previous?.source[fieldPath] === value) en[fieldPath] = kept;
    }

    totalFields += fields.length;
    totalTranslated += Object.keys(en).length;
    const missing = fields.length - Object.keys(en).length;
    if (missing > 0) pending.push({ id, missing });

    if (write) {
      const next: Overlay = {
        id,
        updatedAt: new Date().toISOString().slice(0, 10),
        source: sortKeys(source),
        en: sortKeys(en),
      };
      const serialized = `${JSON.stringify(next, null, 2)}\n`;
      const existing = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : null;
      if (existing !== serialized) {
        fs.writeFileSync(outFile, serialized);
        written += 1;
      }
    }
  }

  const pct = totalFields === 0 ? 0 : Math.round((totalTranslated / totalFields) * 1000) / 10;
  console.log(
    `${write ? "✓ 已写入" : "· 预览"} ${only ? [...only].length : files.length} 条路线 · 待译字段 ${totalFields} · 已有译文 ${totalTranslated}（${pct}%）`,
  );
  if (write) console.log(`  实际改动文件 ${written} 个 → data/i18n/routes/`);
  if (pending.length > 0) {
    const top = pending.sort((a, b) => b.missing - a.missing).slice(0, 12);
    console.log(`  未完成 ${pending.length} 条，缺口最大的：${top.map((p) => `${p.id}(${p.missing})`).join(" ")}`);
  }
}

main();
