/**
 * 显示层工具
 * ==========
 *
 * 集中处理一件很容易做错的事：**"未知"怎么显示。**
 *
 * 这个产品里 null 不是 0，也不是空字符串。它意味着"我们没核实到"。
 * 所有格式化函数在拿到 null 时必须返回一个明确的"未知"符号，
 * 绝不能返回 "0" / "-" / "" 让人误读成"没有风险"。
 */

// i18n-allow-bilingual：本文件的双语格式函数直接按 locale 分支返回，不走组件层 copy()。

import { intlLocale, type Locale } from "@/i18n/config";
import { confidenceScale, difficultyScale, palette } from "@/lib/palette";

/** 统一的未知符号。用 — 而不是 0，也不是空白。 */
export const UNKNOWN = "—";

/* ────────────────────────  数值  ──────────────────────── */

export function km(v: number | null): string {
  if (v === null) return UNKNOWN;
  return `${v % 1 === 0 ? v : v.toFixed(1)} km`;
}

export function metres(v: number | null): string {
  if (v === null) return UNKNOWN;
  return `${Math.round(v).toLocaleString("en-US")} m`;
}

/** 累计爬升，带 ↑ 前缀 */
export function ascent(v: number | null): string {
  if (v === null) return UNKNOWN;
  return `↑${Math.round(v).toLocaleString("en-US")} m`;
}

export function altShort(v: number | null): string {
  if (v === null) return UNKNOWN;
  return `${Math.round(v).toLocaleString("en-US")}m`;
}

/**
 * 天数区间。
 *
 * 英文要区分单复数（"1 day" / "5 days"），所以不能简单换个量词 ——
 * 这也是为什么这类函数必须知道语言，而不是让调用方自己拼。
 */
export function days(min: number | null, max: number | null, locale: Locale): string {
  if (min === null && max === null) return UNKNOWN;
  if (min !== null && max !== null) {
    return min === max ? dayCount(min, locale) : `${min}–${max} ${dayUnit(max, locale)}`;
  }
  return dayCount((min ?? max) as number, locale);
}

function dayUnit(n: number, locale: Locale): string {
  if (locale === "zh") return "天";
  return n === 1 ? "day" : "days";
}

function dayCount(n: number, locale: Locale): string {
  return locale === "zh" ? `${n} 天` : `${n} ${dayUnit(n, locale)}`;
}

/* ────────────────────────  难度  ──────────────────────── */

/**
 * 难度色阶：绿 → 黄绿 → 琥珀 → 橙 → 红。null 用中性灰，不占用任何"危险"色。
 *
 * 颜色统一从 palette 取（和 globals.css 的 @theme 同值），
 * 这样圆点、色条、svg 三处引用的是同一套值，不会出现"同一难度两种绿"。
 */
export function difficultyColor(d: number | null): string {
  if (d === null || d < 1 || d > 5) return palette.inkFaint;
  return difficultyScale[Math.round(d) - 1];
}

const DIFFICULTY_LABEL: Record<Locale, Record<number, string>> = {
  zh: { 1: "轻松", 2: "较轻松", 3: "中等", 4: "偏难", 5: "很难" },
  en: { 1: "Easy", 2: "Moderate", 3: "Intermediate", 4: "Hard", 5: "Very hard" },
};

/** 难度名。数字先夹到 1–5，越界/缺失返回 `null`，由调用方决定怎么显示。 */
export function difficultyLabel(d: number | null, locale: Locale): string | null {
  if (d === null || d < 1 || d > 5) return null;
  return DIFFICULTY_LABEL[locale][Math.round(d)];
}

/* ────────────────────────  人流量  ──────────────────────── */

const CROWD_FILLED: Record<string, number> = {
  none: 0,
  few: 1,
  moderate: 3,
  many: 4,
  packed: 5,
};

/** 人流量用 5 个点表示，比写"中等"更快扫读 */
export function crowdDots(level: string | null): number {
  if (level === null) return -1; // -1 = 未知，渲染成空心问号
  return CROWD_FILLED[level] ?? -1;
}

/* ────────────────────────  可信度  ──────────────────────── */

export function confidenceColor(level: string): string {
  if (level === "high") return confidenceScale.high;
  if (level === "medium") return confidenceScale.medium;
  return confidenceScale.low;
}

/* ────────────────────────  日期  ──────────────────────── */

/** 2026-10-05 → 2026.10.05 */
export function shortDate(iso: string | null): string {
  if (!iso) return UNKNOWN;
  return iso.replaceAll("-", ".");
}

/* ────────────────────────  准入摘要  ──────────────────────── */

/**
 * 把一条时间约束压成一行短文案。
 *
 * 用户明确要求：**不要把公告全文堆在卡片上**，说明哪几个月官方封闭即可，
 * 原文给个链接。所以这里只输出"什么时候、什么性质"，理由和依据都不进来。
 */
const MONTHS_EN = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

type Span = {
  type: "annual" | "dates";
  fromMonth?: number;
  fromDay?: number;
  toMonth?: number;
  toDay?: number;
  from?: string;
  to?: string | null;
};

export function compactWindow(span: Span, locale: Locale): string {
  if (span.type === "dates" && span.from && span.to) {
    return [span.from, span.to].join(" – ").replaceAll("-", ".");
  }
  if (locale === "en") return compactWindowEn(span);

  const m = (n: number) => `${n}月`;
  if (span.type === "annual") {
    const fm = span.fromMonth!;
    const tm = span.toMonth!;
    // 1 号 / 15 号这种整日子不写，只有非整日才写出来
    const fd = span.fromDay === 1 ? "" : `${span.fromDay}日`;
    const td = span.toDay === 1 ? "" : `${span.toDay}日`;
    const cross = fm > tm;
    return `${m(fm)}${fd}–${cross ? "次年" : ""}${m(tm)}${td}`;
  }
  const from = span.from ?? "";
  const fm = `${Number(from.slice(5, 7))}月${Number(from.slice(8, 10))}日`;
  if (span.to === null || span.to === undefined) return `${fm} 起（未公告恢复）`;
  const to = span.to;
  const tm = `${Number(to.slice(5, 7))}月${Number(to.slice(8, 10))}日`;
  return `${fm}–${tm}`;
}

function compactWindowEn(span: Span): string {
  const md = (month: number, day: number) => `${MONTHS_EN[month - 1]} ${day}`;
  if (span.type === "annual") {
    const fm = span.fromMonth!;
    const tm = span.toMonth!;
    const fd = span.fromDay === 1 ? "" : ` ${span.fromDay}`;
    const td = span.toDay === 1 ? "" : ` ${span.toDay}`;
    const cross = fm > tm;
    return `${MONTHS_EN[fm - 1]}${fd} – ${cross ? "next year " : ""}${MONTHS_EN[tm - 1]}${td}`;
  }
  const from = span.from ?? "";
  const start = md(Number(from.slice(5, 7)), Number(from.slice(8, 10)));
  if (span.to === null || span.to === undefined) return `from ${start} (end not announced)`;
  const to = span.to;
  return `${start} – ${md(Number(to.slice(5, 7)), Number(to.slice(8, 10)))}`;
}

/**
 * 卡片上的准入摘要行：一句话说清"现在能不能去、什么时候不行、依据在哪"。
 *
 * 返回 `link` 时，UI 只显示一个"公告 ↗"，不展示全文 —— 这是刻意的，
 * 两千字的公告堆在卡片上会把地图和剖面挤没。
 */
export function permitSummary(route: {
  permit: {
    itinerarySuspended?: boolean;
    statusSourceUrl?: string | null;
    status: string | null;
    types: string[];
    guideRequired: string | null;
  };
  windows: { level: string; span: Span; sourceUrl: string | null }[];
}, locale: Locale): { tone: "ok" | "warn" | "danger" | "unknown"; text: string; link: string | null } {
  const s = route.permit.status;

  // 最严的时段：优先展示"不可进入"的窗口，因为那才是一票否决的信息
  const blocked = route.windows.filter((w) => w.level === "blocked");
  const restricted = route.windows.filter((w) => w.level === "restricted");
  const key = blocked[0] ?? restricted[0];

  const zh = locale === "zh";
  if (s === "forbidden") {
    return {
      tone: "danger",
      text: zh ? "官方禁止进入" : "Entry prohibited",
      link: blocked[0]?.sourceUrl ?? null,
    };
  }
  if (route.permit.itinerarySuspended) {
    return {
      tone: "danger",
      text: zh ? "原行程暂停 · 含禁入支线" : "Itinerary suspended · prohibited section",
      link: route.permit.statusSourceUrl ?? null,
    };
  }
  if (s === "temp_closed") {
    return {
      tone: "danger",
      text: key
        ? zh
          ? `闭园 ${compactWindow(key.span, locale)}`
          : `Closed ${compactWindow(key.span, locale)}`
        : zh
          ? "临时闭园"
          : "Temporarily closed",
      link: key?.sourceUrl ?? null,
    };
  }
  if (blocked.length > 0) {
    return {
      tone: "danger",
      text: zh
        ? `${compactWindow(blocked[0].span, locale)} 封山`
        : `Closed ${compactWindow(blocked[0].span, locale)}`,
      link: blocked[0].sourceUrl,
    };
  }
  if (s === "seasonal_closed") {
    return { tone: "warn", text: zh ? "季节性封山" : "Seasonally closed", link: null };
  }
  if (s === "managed" || restricted.length > 0) {
    const what = route.permit.types[0] ?? (zh ? "需报备/审批" : "permit required");
    return {
      tone: "warn",
      text: zh ? `需手续 · ${what}` : `Permit required · ${what}`,
      link: restricted[0]?.sourceUrl ?? null,
    };
  }
  if (s === "open") {
    return { tone: "ok", text: zh ? "正常开放" : "Open", link: null };
  }
  return { tone: "unknown", text: zh ? "准入状态未核实" : "Access unverified", link: null };
}


/**
 * ISO 时间 → 「2026.10.19 23:47」（本机时区）。
 *
 * 为什么需要它：数据可能一天内更新多次，只显示日期的话
 * "数据更新于 2026.10.19" 这一行**根本分不清是今天早上还是刚才** ——
 * 而那正是判断"我看到的是不是最新数据"的唯一线索。
 *
 * 只在服务端组件里用（服务端时区即本机时区），因此不存在 hydration 不一致。
 */
export function shortDateTime(iso: string | null, locale: Locale): string {
  if (!iso) return UNKNOWN;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return UNKNOWN;

  if (locale === "en") {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  }

  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}`
  );
}


