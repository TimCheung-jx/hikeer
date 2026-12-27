/**
 * 筛选契约
 * ========
 *
 * 设计取舍说明：
 *
 * 1. **筛选状态放在 URL searchParams 里，不放在组件 state 里。**
 *    这样"点 chip 实时收敛"是无损的：可以直接分享、可以后退、可以收藏
 *    "我十月能走的 4-7 天高原线"这个视图。也避免了前后端两份筛选逻辑。
 *
 * 2. **月份在数据库里存成 12 位掩码，不存 JSON。**
 *    '"bestMonths":[6,7,8]' 这种 JSON 没法用索引，查询要靠 json_each 或 LIKE。
 *    掩码让"十月能走吗"变成一次按位与，纯 SQL 可算。
 *
 * 3. **筛选在 SQL 里做，不在 JS 里做。**
 *    否则 SQLite 就退化成一个 JSON 文件读取器，白引入了。
 */

// i18n-allow-bilingual：本文件只保留筛选契约（范围/阈值/月份格式），展示文案在组件层 copy()。

import type { Locale } from "../i18n/config";
import { REGION_GROUPS, regionGroupLabel, type Confidence, type CrowdLevel, type RegionGroup } from "./schema";

/* ────────────────────────  天数分段  ──────────────────────── */

/**
 * 只保留区间，**不带展示文案** —— 「3天以内」这类用户可见标签属于界面，
 * 放在 `ChipBar` 的 copy() 里跟着语言走。这里加 label 会让 lib 变成文案仓库。
 */
export const DAY_BUCKETS = {
  short: { min: 1, max: 3 },
  mid: { min: 4, max: 7 },
  long: { min: 8, max: 999 },
} as const;

export type DayBucket = keyof typeof DAY_BUCKETS;

export const ALTITUDE_STEPS = {
  "4000": { min: 4000 },
  "5000": { min: 5000 },
} as const;

export type AltitudeStep = keyof typeof ALTITUDE_STEPS;

/**
 * 「门槛」chip。前两个是硬门槛（决定能不能去），
 * lightpack 其实是后勤（决定要背多少），但用户心智里都是"这条线对我什么要求"，
 * 所以放同一行。
 *
 * 同样只留 key：展示文案（含 hint）在 `ChipBar` 的 copy() 里。
 */
export const NEED_CHIPS = {
  guide: {},
  permit: {},
  lightpack: {},
} as const;

export type NeedChip = keyof typeof NEED_CHIPS;

/* ────────────────────────  筛选对象  ──────────────────────── */

export interface RouteFilter {
  /** 自由文本：匹配路线名 / 别名 / 地区 / 一句话概括 */
  q?: string;
  regions: RegionGroup[];
  days: DayBucket[];
  /** 只要最高海拔 >= 此值 */
  minAltitude?: number;
  /** 我几月有假：任一月份可走即命中 */
  months: number[];
  needs: NeedChip[];
  /** 排除「现在就是去不了」的路线（临时闭园 / 行政管控 / 禁止进入） */
  excludeBlocked: boolean;
  /* ── 以下属于「调整」面板，默认不显示 ── */
  difficulties: number[];
  crowds: CrowdLevel[];
  confidences: Confidence[];
  verifiedOnly: boolean;
}

export const EMPTY_FILTER: RouteFilter = {
  regions: [],
  days: [],
  months: [],
  needs: [],
  excludeBlocked: false,
  difficulties: [],
  crowds: [],
  confidences: [],
  verifiedOnly: false,
};

/**
 * 「现在去不了」的状态集合。
 *
 * 刻意**不含** `seasonal_closed` —— 季节性封山是"挑对月份就能去"，
 * 把它一起排除会让整条线在错误的时间被永久过滤掉。
 * 也**不含** `null` —— 未核实不等于去不了，见下面 buildWhere 里的 SQL 说明。
 */
export const BLOCKED_STATUSES = ["temp_closed", "managed", "forbidden"] as const;

/* ────────────────────────  URL 参数解析  ──────────────────────── */

type ParamBag = Record<string, string | string[] | undefined>;

function many(v: string | string[] | undefined): string[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

/**
 * 从 URL searchParams 解析筛选条件。
 * 非法值一律静默丢弃 —— 用户手改 URL 不应该把页面搞崩。
 */
export function parseFilter(params: ParamBag): RouteFilter {
  /*
    ⚠ 这里**必须用 schema 里的 REGION_GROUPS**，不要再抄一份字面量。
    原先这里硬编码了 ["川西","西藏","云南","其他"] —— 于是加地区时
    schema 改了、这里没改，URL 里 region=华南 会被静默丢弃（点了没反应，且不报错）。
    这正是 docs/PRD.md §9 ② 记的那个坑的又一次复发。
  */
  const normalizeRegion = (value: string) =>
    /^(台湾|臺灣|台灣|taiwan)$/i.test(value) ? "中国台湾" : value;
  const regions = many(params.region).map(normalizeRegion).filter((r): r is RegionGroup =>
    (REGION_GROUPS as readonly string[]).includes(r),
  );

  const days = many(params.days).filter((d): d is DayBucket => d in DAY_BUCKETS);

  const altRaw = many(params.alt)[0];
  const minAltitude =
    altRaw && altRaw in ALTITUDE_STEPS
      ? ALTITUDE_STEPS[altRaw as AltitudeStep].min
      : undefined;

  const months = many(params.month)
    .map((m) => Number.parseInt(m, 10))
    .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12);

  const needs = many(params.need).filter((n): n is NeedChip => n in NEED_CHIPS);

  const difficulties = many(params.diff)
    .map((d) => Number.parseInt(d, 10))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 5);

  const crowds = many(params.crowd).filter((c): c is CrowdLevel =>
    (["none", "few", "moderate", "many", "packed"] as const).includes(c as CrowdLevel),
  );

  const confidences = many(params.conf).filter((c): c is Confidence =>
    (["high", "medium", "low"] as const).includes(c as Confidence),
  );

  const q = many(params.q)[0]?.trim();
  const region = q && REGION_GROUPS.find(
    (r) => r === normalizeRegion(q) || regionGroupLabel(r, "en").toLowerCase() === q.toLowerCase(),
  );

  return {
    q: region ? undefined : q || undefined,
    regions: region ? [region] : regions,
    days,
    minAltitude,
    months,
    needs,
    excludeBlocked: many(params.enterable)[0] === "1",
    difficulties,
    crowds,
    confidences,
    verifiedOnly: many(params.verified)[0] === "1",
  };
}

/** 筛选是否为空（用于决定要不要显示"清除"和空态文案） */
export function isFilterEmpty(f: RouteFilter): boolean {
  return (
    !f.q &&
    f.regions.length === 0 &&
    f.days.length === 0 &&
    f.months.length === 0 &&
    f.needs.length === 0 &&
    !f.excludeBlocked &&
    f.difficulties.length === 0 &&
    f.crowds.length === 0 &&
    f.confidences.length === 0 &&
    !f.verifiedOnly &&
    f.minAltitude === undefined
  );
}

/* ────────────────────────  SQL 条件构造  ──────────────────────── */

export interface SqlWhere {
  clause: string;
  params: (string | number)[];
}

/**
 * 把筛选条件编译成 SQL WHERE 子句。全部走占位符，不做字符串拼接。
 *
 * 月份掩码约定：bit (m-1) 对应 m 月。
 */
export function buildWhere(f: RouteFilter): SqlWhere {
  const conds: string[] = [];
  const params: (string | number)[] = [];

  if (f.q) {
    // search_blob 是小写拼接的 name|aliases|province|area|summary
    conds.push("search_blob LIKE ?");
    params.push(`%${f.q.toLowerCase()}%`);
  }

  if (f.regions.length > 0) {
    conds.push(`region_group IN (${f.regions.map(() => "?").join(",")})`);
    params.push(...f.regions);
  }

  if (f.days.length > 0) {
    // 区间重叠：路线的 [days_min, days_max] 与任一选中分段有交集即命中。
    // 分段之间是「或」，单个分段内部的两个条件是「与」。
    const parts = f.days.map(() => "(days_max >= ? AND days_min <= ?)");
    for (const d of f.days) {
      const { min, max } = DAY_BUCKETS[d];
      params.push(min, max);
    }
    conds.push(parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`);
  }

  if (f.minAltitude !== undefined) {
    conds.push("max_altitude_m >= ?");
    params.push(f.minAltitude);
  }

  if (f.months.length > 0) {
    // 任一选中月份可走即命中：该月可行(最佳或可走) 且 不在封山月。
    // 月与月之间是「或」（我十月或十一月有假），单月内部是「与」。
    const parts = f.months.map(
      () => "(((best_months_mask | ok_months_mask) & ?) != 0 AND (closed_months_mask & ?) = 0)",
    );
    for (const m of f.months) {
      const mask = 1 << (m - 1);
      params.push(mask, mask);
    }
    conds.push(parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`);
  }

  for (const need of f.needs) {
    if (need === "guide") {
      conds.push("guide_required = 'required'");
    } else if (need === "permit") {
      conds.push("permit_required = 1");
    } else if (need === "lightpack") {
      conds.push("light_pack_possible = 1");
    }
  }

  if (f.excludeBlocked) {
    /*
     * ⚠ 这里有个 SQL 三值逻辑的坑，必须显式处理：
     *
     *   `permit_status NOT IN ('temp_closed', ...)` 在 permit_status 为 NULL 时
     *   结果是 NULL 而不是 TRUE，于是**该行会被 WHERE 排除掉**。
     *
     * 但「未核实」不等于「去不了」。把没核实过状态的线路悄悄藏起来，
     * 正是这个产品最不该做的事——那等于用沉默暗示"它没问题"。
     * 所以必须显式放行 NULL。
     */
    conds.push(
      `(permit_status IS NULL OR permit_status NOT IN (${BLOCKED_STATUSES.map(() => "?").join(",")}))`,
    );
    params.push(...BLOCKED_STATUSES);
  }

  if (f.difficulties.length > 0) {
    conds.push(`difficulty IN (${f.difficulties.map(() => "?").join(",")})`);
    params.push(...f.difficulties);
  }

  if (f.crowds.length > 0) {
    conds.push(`crowd_level IN (${f.crowds.map(() => "?").join(",")})`);
    params.push(...f.crowds);
  }

  if (f.confidences.length > 0) {
    conds.push(`confidence IN (${f.confidences.map(() => "?").join(",")})`);
    params.push(...f.confidences);
  }

  if (f.verifiedOnly) {
    conds.push("needs_review = 0");
  }

  return {
    clause: conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "",
    params,
  };
}

/* ────────────────────────  月份掩码工具  ──────────────────────── */

export function monthsToMask(months: number[]): number {
  return months.reduce((acc, m) => acc | (1 << (m - 1)), 0);
}

export function maskToMonths(mask: number): number[] {
  const out: number[] = [];
  for (let m = 1; m <= 12; m++) if (mask & (1 << (m - 1))) out.push(m);
  return out;
}

/** 英文月份缩写。与 `availability.ts` / `display.ts` 的同类数组保持一致的 BCP 47 习惯。 */
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 连续的月份压成区间：[1,2,5,6] → [[1,2],[5,6]] */
function monthRuns(months: number[]): [number, number][] {
  const sorted = [...months].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur !== prev + 1) {
      runs.push([start, prev]);
      start = cur;
    }
    prev = cur;
  }
  return runs;
}

/**
 * 把月份数组压成展示文本。
 *
 * zh：`6-10月` / `1,3,5月` —— 与旧 `formatMonths` 完全一致（脚本测试依赖这个格式）。
 * en：`Jun–Oct` / `Jan, Mar, May`
 */
export function monthsLabel(months: number[], locale: Locale): string {
  if (months.length === 0) return "—";
  const runs = monthRuns(months);
  if (locale === "zh") {
    return `${runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(",")}月`;
  }
  return runs
    .map(([a, b]) => (a === b ? MONTHS_EN[a - 1] : `${MONTHS_EN[a - 1]}–${MONTHS_EN[b - 1]}`))
    .join(", ");
}

/**
 * @deprecated 用 `monthsLabel(months, locale)`。
 *
 * 保留是因为 `scripts/test.ts:215-217` 直接 import 它断言中文格式；
 * scripts/** 不可改，而 tsconfig 把 scripts 也纳入 tsc。行为与旧实现完全一致。
 */
export function formatMonths(months: number[]): string {
  return monthsLabel(months, "zh");
}
