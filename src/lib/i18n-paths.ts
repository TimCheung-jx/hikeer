/**
 * 可翻译字段的判定规则
 * ====================
 *
 * 路线数据是结构化 JSON，**不能也不该整份翻译**：`id` 是主键、`*Url` 是链接、
 * `fetchedAt` 是时间戳、`permit.status` 是枚举值 —— 翻一个就坏一个。
 *
 * 所以这里定义一条唯一规则：**凡是包含中文字符的字符串，都是要翻的文案**
 * （除非它落在下面那张排除表里）。规则本身比"维护一份字段白名单"可靠：
 * 白名单会漏（数据加了新字段没人想起来加进白名单），而"有中文就要翻"
 * 不会漏。反过来，纯英文/数字/日期的值天然被这条规则放过 —— 枚举值
 * `open`、`low`、`CC BY-SA 4.0` 都不会被误翻。
 *
 * 提取脚本（`scripts/i18n-extract.ts`）与运行时（`src/lib/localize.ts`）
 * 共用这里的实现：**提取时用的规则，必须就是运行时用的规则**，
 * 否则会出现"翻好了却没生效"或"生效的没翻"这类最难查的 bug。
 */

/** 中文（含中日韩统一表意文字与常见中文标点）。 */
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/**
 * 排除表：即使含中文也不翻。
 *
 * - `id`：主键，翻了路由就断。
 * - 任何以 `url` 结尾的键（`url` / `thumbUrl` / `pageUrl` / `licenseUrl` /
 *   `sourceUrl` / `statusSourceUrl`）：链接必须原样。
 * - 时间戳：翻日期会让排序与"数据截至"判断失去可比性。
 * - `photos[].author`：人名不翻（译名只增噪音，且英文读者看到拼音也能对应）。
 */
const SKIP_KEYS = new Set(["id", "author"]);
const SKIP_SUFFIX = /(?:url|Url|URL)$/;
const SKIP_DATE_KEYS = new Set([
  "fetchedAt",
  "publishedAt",
  "lastVerifiedAt",
  "verifiedAt",
  "updatedAt",
]);

export type TranslatableField = {
  /** 形如 `permit.requirements.2.note` 的路径。 */
  path: string;
  /** 当前中文原文。 */
  value: string;
};

function isSkippedPath(path: string): boolean {
  const key = path.slice(path.lastIndexOf(".") + 1);
  return SKIP_KEYS.has(key) || SKIP_SUFFIX.test(key) || SKIP_DATE_KEYS.has(key);
}

/**
 * 遍历一份路线数据，列出所有需要翻译的字段。
 *
 * 路径用点号连接（数组用下标），与 `data/i18n/routes/<id>.json` 里的键一一对应。
 * 下标是稳定的：路线数据里数组的顺序是人工维护的，只在追加时变化 ——
 * 万一变了，"源文不一致"检测（见 `check-i18n.ts`）会把受影响的字段标出来，
 * 而不是悄悄用错位的译文。
 */
export function translatableFields(value: unknown, base = ""): TranslatableField[] {
  const out: TranslatableField[] = [];

  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") {
      if (CJK.test(node) && !isSkippedPath(path)) out.push({ path, value: node });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, path ? `${path}.${index}` : String(index)));
      return;
    }
    if (node && typeof node === "object") {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        walk(child, path ? `${path}.${key}` : key);
      }
    }
  };

  walk(value, base);
  return out;
}

/** 按点号路径取值；路径不存在返回 `undefined`。 */
export function getByPath(root: unknown, path: string): unknown {
  let node: unknown = root;
  for (const segment of path.split(".")) {
    if (Array.isArray(node)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) return undefined;
      node = node[index];
      continue;
    }
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return node;
}

/**
 * 按点号路径写值 —— **原地修改**。
 *
 * 只用于 `structuredClone` 出来的副本上：原始路线对象会被多处共享缓存，
 * 就地改会污染别的语言版本。
 */
export function setByPath(root: unknown, path: string, next: string): void {
  const segments = path.split(".");
  let node: unknown = root;
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (Array.isArray(node)) {
      node = node[Number(segments[i])];
      continue;
    }
    if (!node || typeof node !== "object") return;
    node = (node as Record<string, unknown>)[segments[i]];
  }
  const last = segments[segments.length - 1];
  if (Array.isArray(node)) node[Number(last)] = next;
  else if (node && typeof node === "object") (node as Record<string, unknown>)[last] = next;
}
