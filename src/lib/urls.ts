/**
 * URL 状态工具
 * ============
 *
 * 本项目的一条架构决策：**所有界面状态都放在 URL 里**，不进组件 state。
 *
 *   ?region=西藏&days=mid&month=10&need=guide&open=kailash-kora
 *
 * 带来的好处：
 *   - chip 就是一个 <Link>，不需要任何客户端状态管理
 *   - 筛选结果可分享、可收藏、可后退。"我十月能走的 4-7 天高原线"是一个 URL
 *   - 服务端渲染即可，没有 hydration 不一致的风险
 *   - 筛选逻辑只有一份（在 filter.ts 里编译成 SQL）
 */

export type SearchParams = Record<string, string | string[] | undefined>;

export function toSearchParams(sp: SearchParams): URLSearchParams {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== "") usp.append(key, item);
    }
  }
  return usp;
}

/** URLSearchParams → 可读的查询串（带 ?，空则返回空串） */
export function toQuery(usp: URLSearchParams): string {
  const s = usp.toString();
  return s ? `/?${s}` : "/";
}

/** 多值参数的开关：已有则移除，没有则加上 */
export function toggleHref(sp: SearchParams, key: string, value: string): string {
  const usp = toSearchParams(sp);
  const current = usp.getAll(key);
  usp.delete(key);
  const next = current.includes(value)
    ? current.filter((v) => v !== value)
    : [...current, value];
  for (const v of next) usp.append(key, v);
  return toQuery(usp);
}

/** 单值参数：设为 null 表示清除 */
export function setHref(sp: SearchParams, key: string, value: string | null): string {
  const usp = toSearchParams(sp);
  usp.delete(key);
  if (value !== null) usp.set(key, value);
  return toQuery(usp);
}

/** 移除一个参数的全部取值 */
export function clearHref(sp: SearchParams, ...keys: string[]): string {
  const usp = toSearchParams(sp);
  for (const k of keys) usp.delete(k);
  return toQuery(usp);
}

/**
 * 生成"打开某条路线详情"的链接。
 * 详情不跳页，只是同一个 URL 上多一个 open 参数 —— 于是返回键能正常关掉它。
 */
export function withOpen(sp: SearchParams, id: string | null): string {
  return setHref(sp, "open", id);
}

/** 打开路线详情的 href（不含其他状态变更） */
export function openHref(sp: SearchParams, id: string): string {
  return withOpen(sp, id);
}

export function isOpen(sp: SearchParams, id: string): boolean {
  const v = sp.open;
  return (Array.isArray(v) ? v[0] : v) === id;
}

/* ── 对比：最多 3 条 ── */

export const MAX_COMPARE = 3;

export function compareList(sp: SearchParams): string[] {
  const raw = sp.compare;
  const arr = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  // 允许 "a,b,c" 与 "compare=a&compare=b" 两种写法
  return arr
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);
}

/* ── 出发日与行程天数 ── */

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * 出发日。非法或未设置都返回 null。
 *
 * 参数名刻意用 `start` 而不是 `date` —— 后者太泛，
 * 而且这个参数的含义是"我打算哪天出发"，不是"某条路的日期"。
 */
export function tripStart(sp: SearchParams): string | null {
  const v = first(sp.start);
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  // 严格校验：2026-02-30 这种要被挡掉
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== v) return null;
  return v;
}

/** 行程天数上限。覆盖路线库最长的 Via Dinarica 行程 */
export const MAX_TRIP_DAYS = 160;

/**
 * 行程天数。未设置或非法时返回 fallback（调用方传该路线自身的天数）。
 *
 * 参数名用 `span` 而不是 `days` —— 后者已经被"天数区间筛选"（1-3/4-7/8+）占用了，
 * 复用会造成两个语义撞在一个参数上。
 */
export function tripSpan(sp: SearchParams, fallback: number): number {
  const v = Number.parseInt(first(sp.span) ?? "", 10);
  if (!Number.isInteger(v) || v < 1) return fallback;
  return Math.min(v, MAX_TRIP_DAYS);
}

/** 跨页只传已选择的行程条件，未指定天数时仍由各路线自行计算。 */
export function tripQuery(startISO: string | null, span: number | null): string {
  const usp = new URLSearchParams();
  if (startISO) usp.set("start", startISO);
  if (span) usp.set("span", String(span));
  return usp.size ? `?${usp}` : "";
}

export function setStartHref(sp: SearchParams, iso: string | null): string {
  const usp = toSearchParams(sp);
  usp.delete("start");
  if (iso) usp.set("start", iso);
  // 换出发日时清掉 open，避免详情面板停在一条已经不在列表里的线上
  if (iso === null) usp.delete("span");
  return toQuery(usp);
}

export function setSpanHref(sp: SearchParams, n: number | null): string {
  const usp = toSearchParams(sp);
  usp.delete("span");
  if (n !== null) usp.set("span", String(n));
  return toQuery(usp);
}
