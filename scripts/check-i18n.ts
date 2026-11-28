/**
 * 译文一致性检查
 * ==============
 *
 *   pnpm check:i18n            报告问题（不阻断）
 *   pnpm check:i18n --strict   有问题就 exit 1（CI 用）
 *
 * 检查四件事，都是"机器翻译 + 数据会更新"这个组合必然产生的坑：
 *
 * 1. **漏译**：中文原文有值，英文没有 → 英文页面会看到中文（可接受，但不能不知道）。
 * 2. **过期**：中文原文改过了，译文还是旧的 → 运行时已回退中文，这里量化欠账。
 * 3. **多余**：译文里的路径在当前数据里不存在 → 数据删了字段，译文成了孤儿。
 * 4. **没翻干净**：英文值里仍有中文字符 → 一定是漏翻或半截翻。
 *
 * 第 1、2、3 类是"欠账"，属于数据维护节奏问题；第 4 类是硬错误。
 */

import fs from "node:fs";
import path from "node:path";

import { translatableFields } from "../src/lib/i18n-paths";

const ROOT = process.cwd();
const ROUTES_DIR = path.join(ROOT, "data", "routes");
const I18N_DIR = path.join(ROOT, "data", "i18n", "routes");

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

type Overlay = { source: Record<string, string>; en: Record<string, string> };

function main() {
  const strict = process.argv.includes("--strict");
  const files = fs.existsSync(ROUTES_DIR)
    ? fs.readdirSync(ROUTES_DIR).filter((f) => f.endsWith(".json")).sort()
    : [];

  let missing = 0;
  let stale = 0;
  let orphan = 0;
  const untranslated: string[] = [];
  const noOverlay: string[] = [];

  for (const file of files) {
    const route = JSON.parse(fs.readFileSync(path.join(ROUTES_DIR, file), "utf8")) as Record<string, unknown>;
    const id = String(route.id ?? path.basename(file, ".json"));
    const fields = translatableFields(route);
    const overlayFile = path.join(I18N_DIR, `${id}.json`);

    if (!fs.existsSync(overlayFile)) {
      if (fields.length > 0) noOverlay.push(id);
      missing += fields.length;
      continue;
    }

    const overlay = JSON.parse(fs.readFileSync(overlayFile, "utf8")) as Overlay;
    const live = new Map(fields.map((f) => [f.path, f.value]));

    for (const [fieldPath, zh] of live) {
      const en = overlay.en[fieldPath];
      if (!en) {
        missing += 1;
        continue;
      }
      if (overlay.source[fieldPath] !== zh) {
        stale += 1;
        continue;
      }
      if (CJK.test(en)) untranslated.push(`${id}: ${fieldPath}`);
    }
    for (const fieldPath of Object.keys(overlay.en)) {
      if (!live.has(fieldPath)) orphan += 1;
    }
  }

  const total = [...untranslated];
  console.log(
    `· 双语数据：路线 ${files.length} 条 · 漏译 ${missing} 段 · 过期 ${stale} 段 · 孤儿 ${orphan} 段 · 未翻干净 ${total.length} 段`,
  );
  if (noOverlay.length > 0) {
    console.log(`  缺译文文件 ${noOverlay.length} 条：${noOverlay.slice(0, 8).join(", ")}${noOverlay.length > 8 ? " …" : ""}`);
  }
  for (const line of total.slice(0, 12)) console.log(`  ✗ 仍有中文：${line}`);

  if (strict && total.length > 0) {
    console.error(`\n✗ ${total.length} 段英文里还留着中文`);
    process.exit(1);
  }
}

main();
