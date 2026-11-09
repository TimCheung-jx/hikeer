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

export function days(min: number | null, max: number | null): string {
  if (min === null && max === null) return UNKNOWN;
  if (min !== null && max !== null) return min === max ? `${min} 天` : `${min}-${max} 天`;
  return `${min ?? max} 天`;
}

/* ────────────────────────  难度  ──────────────────────── */

/** 难度色阶：绿 → 黄 → 橙 → 红。null 用中性灰，不占用任何"危险"色。 */
export function difficultyColor(d: number | null): string {
  switch (d) {
    case 1:
      return "#3f9142";
    case 2:
      return "#7aa83f";
    case 3:
      return "#d4a017";
    case 4:
      return "#d97706";
    case 5:
      return "#c0392b";
    default:
      return "var(--color-ink-faint)";
  }
}

export const DIFFICULTY_LABEL: Record<number, string> = {
  1: "轻松",
  2: "较轻松",
  3: "中等",
  4: "偏难",
  5: "很难",
};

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
  switch (level) {
    case "high":
      return "#3f9142";
    case "medium":
      return "#d4a017";
    default:
      return "#c0392b";
  }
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
export function compactWindow(span: {
  type: "annual" | "dates";
  fromMonth?: number;
  fromDay?: number;
  toMonth?: number;
  toDay?: number;
  from?: string;
  to?: string | null;
}): string {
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

/**
 * 卡片上的准入摘要行：一句话说清"现在能不能去、什么时候不行、依据在哪"。
 *
 * 返回 `link` 时，UI 只显示一个"公告 ↗"，不展示全文 —— 这是刻意的，
 * 两千字的公告堆在卡片上会把地图和剖面挤没。
 */
export function permitSummary(route: {
  permit: {
    status: string | null;
    types: string[];
    guideRequired: string | null;
  };
  windows: { level: string; span: Parameters<typeof compactWindow>[0]; sourceUrl: string | null }[];
}): { tone: "ok" | "warn" | "danger" | "unknown"; text: string; link: string | null } {
  const s = route.permit.status;

  // 最严的时段：优先展示"不可进入"的窗口，因为那才是一票否决的信息
  const blocked = route.windows.filter((w) => w.level === "blocked");
  const restricted = route.windows.filter((w) => w.level === "restricted");
  const key = blocked[0] ?? restricted[0];

  if (s === "forbidden") {
    return { tone: "danger", text: "官方禁止进入", link: blocked[0]?.sourceUrl ?? null };
  }
  if (s === "temp_closed") {
    return { tone: "danger", text: key ? `闭园 ${compactWindow(key.span)}` : "临时闭园", link: key?.sourceUrl ?? null };
  }
  if (blocked.length > 0) {
    return { tone: "danger", text: `${compactWindow(blocked[0].span)} 封山`, link: blocked[0].sourceUrl };
  }
  if (s === "seasonal_closed") {
    return { tone: "warn", text: "季节性封山", link: null };
  }
  if (s === "managed" || restricted.length > 0) {
    const what = route.permit.types[0] ?? "需报备/审批";
    return {
      tone: "warn",
      text: `需手续 · ${what}`,
      link: restricted[0]?.sourceUrl ?? null,
    };
  }
  if (s === "open") {
    return { tone: "ok", text: "正常开放", link: null };
  }
  return { tone: "unknown", text: "准入状态未核实", link: null };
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
export function shortDateTime(iso: string | null): string {
  if (!iso) return UNKNOWN;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return UNKNOWN;

  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}`
  );
}


