/**
 * 文案（copy）机制
 * ================
 *
 * 这个站的中英文案**不集中放一个大字典**，而是写在用它的组件里：
 *
 *   const COPY = copy({
 *     zh: { title: "徒步路线情报", count: "共 {n} 条" },
 *     en: { title: "Hiking Route Intelligence", count: "{n} routes" },
 *   });
 *
 *   const t = pickCopy(locale, COPY);            // 服务端组件
 *   const t = useCopy(COPY);                      // 客户端组件
 *   t("count", { n: 12 })
 *
 * 为什么不用集中字典：
 *
 * 1. 文案和它出现的界面放在一起，改一句话不用跳文件，也不会改完忘了删旧键；
 * 2. 中英两份在同一个 `copy({...})` 里，**漏翻会直接编译报错**（en 的键集合由 zh 推导），
 *    而不是运行时退回中文；
 * 3. 拆分工作不会互相踩：每个人只改自己组件的文件，没有共享大字典要合并。
 *
 * 代价是通用词会重复（「关于」「联系方式」在页头和页脚各一份）。这类词放在
 * 下面的 `SHARED` 里，组件用自己的键覆盖它 —— 查找顺序是「本组件 → SHARED → 键名」。
 */

import type { Locale } from "./config";

export type CopyDict = Record<string, string>;

export type CopySet = { zh: CopyDict; en: CopyDict };

/**
 * 声明一份双语文案。
 *
 * `en` 的键集合由 `zh` 推导：少一个键、拼错一个键，TypeScript 都会报错 ——
 * 这是我们要的效果（英文页里冒出中文比翻译得生硬更糟）。
 */
export function copy<const Z extends CopyDict>(set: {
  zh: Z;
  en: { [K in keyof Z]: string };
}): { zh: Z; en: { [K in keyof Z]: string } } {
  return set;
}

/**
 * 全站通用词。只在组件没有自己的同名键时才用到，所以不必每个组件都写一遍。
 *
 * 只放**真正通用**的词：状态词、单位、常见动作。带语境的句子请不要塞进来 ——
 * 那些句子换个位置语调就变了，应该在各自的 COPY 里写。
 */
export const SHARED = copy({
  zh: {
    "shared.unknown": "—",
    "shared.loading": "加载中…",
    "shared.about": "关于",
    "shared.contact": "联系方式",
    "shared.close": "关闭",
    "shared.retry": "重试",
    "shared.more": "更多",
    "shared.all": "全部",
    "shared.none": "无",
    "shared.yes": "是",
    "shared.no": "否",
    "shared.km": "公里",
    "shared.m": "米",
    "shared.day": "天",
    "shared.copy": "复制",
    "shared.copied": "已复制",
    "shared.back": "返回",
    "shared.print": "打印",
  },
  en: {
    "shared.unknown": "—",
    "shared.loading": "Loading…",
    "shared.about": "About",
    "shared.contact": "Contact",
    "shared.close": "Close",
    "shared.retry": "Retry",
    "shared.more": "More",
    "shared.all": "All",
    "shared.none": "None",
    "shared.yes": "Yes",
    "shared.no": "No",
    "shared.km": "km",
    "shared.m": "m",
    "shared.day": "days",
    "shared.copy": "Copy",
    "shared.copied": "Copied",
    "shared.back": "Back",
    "shared.print": "Print",
  },
});

export type Translator = (key: string, vars?: Record<string, string | number>) => string;

/** `{n}` / `{name}` 占位符替换。没有变量时原样返回，不做任何格式化。 */
export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/**
 * 取一个绑定语言的翻译函数（服务端组件直接用；客户端走 `useCopy`）。
 *
 * 查找顺序：本组件 zh/en → SHARED → 键名本身。
 * 最后那一步是刻意的：漏翻时页面上会出现 `home.title` 这样的键名，
 * 在开发时一眼可见，比悄悄显示中文更容易发现。
 */
export function pickCopy<S extends CopySet>(locale: Locale, set: S): Translator {
  const own: CopyDict = set[locale];
  const shared: CopyDict = SHARED[locale];
  return (key, vars) => interpolate(own[key] ?? shared[key] ?? key, vars);
}

/** 数字格式：英文千分位，中文也一样（两边都用 1,234 形式更易读）。 */
export function formatNumber(locale: Locale, n: number, digits?: number): string {
  return new Intl.NumberFormat(locale === "zh" ? "zh-CN" : "en-US", {
    maximumFractionDigits: digits ?? 1,
    minimumFractionDigits: digits ?? 0,
  }).format(n);
}
