/**
 * 可用性判定引擎
 * ==============
 *
 * 回答一个问题：**「我 X 月 X 日出发、走 N 天，这条线能不能进？」**
 *
 * ── 两个设计原则 ──
 *
 * ① **五态，而不是是/否。**
 *
 *    open        可以进
 *    advisory    可以进，但有明确且被官方指出的风险（雨季落石、雪崩期）
 *    restricted  可以进，但要先办手续（报备/审批/持证向导/防火通行证）
 *    blocked     不可进入
 *    unknown     **无法判断**
 *
 *    `unknown` 不是兜底，是**一等公民**。我们的数据里大量日期信息本身就是模糊的
 *    （很多线"恢复时间未公告"）。在数据不清时输出一个自信的 yes/no，
 *    正是这个产品最不该犯的错 —— 用户会照着它订机票。
 *
 * ② **基础准入与时段约束分开算，再取更严的那个。**
 *
 *    基础准入   来自 permit.status —— 它描述"这条线在性质上"要不要许可
 *                （forbidden = 法律禁止，与日期无关）
 *    时段约束   来自 windows —— 它描述"某个具体日期段"能不能进
 *                （防火期、暴雪闭园、封山季）
 *
 *    两者维度不同，所以取 max（更严者胜），而不是互相覆盖。
 *
 *    ⚠ 唯一的例外：`seasonal_closed` 与 `temp_closed` **不作为基础**。
 *    它们是"当下状态"，不是"性质" —— 一条线现在是封山期，
 *    不代表 7 月去也不行。这两个状态完全交给 windows 按日期判断。
 *    如果 windows 是空的，结论就是 unknown，而不是拿"现在是封山期"
 *    去回答一个关于七月的提问。
 */

// i18n-allow-bilingual：本文件用 t(locale, zh, en) 并排生成双语句子，不走组件层 copy()。

import { MAX_TRIP_DAYS } from "./urls";
import type { Locale } from "@/i18n/config";
import { palette } from "@/lib/palette";

import type { PermitStatus, Route, TimeSpan, TimeWindow, WindowLevel } from "./schema";

/* ────────────────────────  本地化  ──────────────────────── */

/**
 * 文案本地化。
 *
 * 这个文件生成的是**用户直接读的句子**（判定 headline、依据、无法判断的原因），
 * 所以 locale 必须一路传进来，不能留给组件去拼 —— 组件并不知道这些句子里
 * 哪一段是日期、哪一段是引用、哪一段是公告原文。
 */
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function t(locale: Locale, zh: string, en: string): string {
  return locale === "zh" ? zh : en;
}

/* ────────────────────────  判定等级  ──────────────────────── */

// 已知禁行优先，其余情况下任一天未知都不能断言全程可进。
export const LEVEL = {
  open: 0,
  advisory: 1,
  restricted: 2,
  unknown: 3,
  blocked: 4,
} as const;

export type Verdict = keyof typeof LEVEL;

const WINDOW_NUM: Record<WindowLevel, number> = {
  advisory: LEVEL.advisory,
  restricted: LEVEL.restricted,
  blocked: LEVEL.blocked,
};

const NUM_TO_VERDICT: Record<number, Verdict> = {
  0: "open",
  1: "advisory",
  2: "restricted",
  3: "unknown",
  4: "blocked",
};

/** 基础准入等级。-1 表示"这两个状态完全交给时段判断" */
function baseLevel(status: PermitStatus | null): number {
  switch (status) {
    case "open":
      return LEVEL.open;
    case "managed":
      return LEVEL.restricted;
    case "forbidden":
      return LEVEL.blocked;
    case "seasonal_closed":
    case "temp_closed":
      return -1;
    case null:
      return LEVEL.unknown;
  }
}

/* ────────────────────────  日期运算  ──────────────────────── */

/** 全部用 UTC 做日期运算，避免本地时区把日子算偏一天 */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000,
  );
}

/** 生成闭区间内的每一天。**上限 400 天**，防止误传巨大天数把页面拖死 */
export function dateRange(from: string, to: string): string[] {
  const n = daysBetween(from, to);
  if (n < 0) return [];
  const capped = Math.min(n, 399);
  return Array.from({ length: capped + 1 }, (_, i) => addDays(from, i));
}

export function isValidISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

export const todayISO = (): string => new Date().toISOString().slice(0, 10);

/* ────────────────────────  时段覆盖判断  ──────────────────────── */

const md = (iso: string): number => Number(iso.slice(5, 7)) * 100 + Number(iso.slice(8, 10));

/**
 * 每年重复的时段是否覆盖某天。
 * 支持跨年（如 11-01 ~ 次年 05-31）：起 > 止 时判为"跨年区间"。
 */
function annualCovers(span: Extract<TimeSpan, { type: "annual" }>, iso: string): boolean {
  const from = span.fromMonth * 100 + span.fromDay;
  const to = span.toMonth * 100 + span.toDay;
  const cur = md(iso);
  return from <= to ? cur >= from && cur <= to : cur >= from || cur <= to;
}

export function spanCovers(span: TimeSpan, iso: string): boolean {
  if (span.type === "annual") return annualCovers(span, iso);

  if (iso < span.from) return false;
  // to === null 表示「截至最后一次核实仍未结束」，不是"永远"
  if (span.to !== null && iso > span.to) return false;
  return true;
}

/**
 * 开口时段的保鲜期（天）
 * ====================
 *
 * `to: null` 的语义是「**截至最后一次核实**，这个约束仍未结束」。
 * 这句话有保质期 —— 它不是"永远关闭"。
 *
 * 不加这条规则会有一个很荒谬的后果：冈仁波齐 2026-09-26 因暴雪临时闭园，
 * 于是 2027 年、2028 年的任何一天都会被判成"不可进入"。
 * 一次「临时」闭园不可能持续两年，这样报出来的不是谨慎，是错误。
 *
 * 规则：
 *   · 出发日在核实日之后 90 天内  → 该约束仍然生效（blocked 等）
 *   · 超出 90 天                  → 降级为 **unknown**（"无法判断"）
 *
 * 为什么是降级成 unknown 而不是"当作已解除"：
 * 我们确实不知道它有没有恢复。说"可以进"是编，说"不可进"也是编。
 * 唯一诚实的答案是"我们去核实的那天它还关着，但那已经是很久以前了，请自行确认"。
 *
 * 90 天这个数字是权衡：太短会让两三个月后的行程全部变成"未知"，
 * 太长则等于假装一条临时通知能管半年。临时闭园类信息一般以周计变化。
 */
export const OPEN_ENDED_TRUST_DAYS = 90;

/** 某个时段对某一天的作用状态 */
export type SpanState = "applies" | "stale" | "none";

/**
 * 判断时段在某天的有效状态。**这是唯一的口径** ——
 * 卡片、时间轴、对比页都走它，保证三处不会算出不同结论。
 */
export function windowState(route: Route, w: TimeWindow, iso: string): SpanState {
  const span = w.span;

  if (span.type === "annual") {
    return spanCovers(span, iso) ? "applies" : "none";
  }

  if (iso < span.from) return "none";
  if (span.to !== null) return iso <= span.to ? "applies" : "none";

  // 开口时段：距离核实日越远，越不该继续断言它仍然关闭
  const sinceVerified = daysBetween(route.provenance.lastVerifiedAt, iso);
  return sinceVerified <= OPEN_ENDED_TRUST_DAYS ? "applies" : "stale";
}

/**
 * 核实距今多少天。
 *
 * 收拢成一处，是因为这个减法在界面里出现了三遍（卡片、来源区、准入徽标），
 * 而三遍各自用不同的基准（`new Date()` / 字符串日期 / UTC 解析）
 * 迟早会算出不同的天数 —— 这个项目已经为"同一份事实抄两遍"付过代价
 * （docs/PRD.md §9 ②）。所有"核实过期了没有"的判断都走这里。
 */
export function daysSinceVerification(lastVerifiedAt: string, now: number = Date.now()): number {
  const verified = new Date(`${lastVerifiedAt}T00:00:00Z`).getTime();
  if (!Number.isFinite(verified)) return 0;
  return Math.floor((now - verified) / 86_400_000);
}

/**
 * 「正常开放」这个结论本身有没有过期。
 *
 * ── 为什么必须有这一条 ──
 *
 * 在那 90 天保鲜期之前，它只作用于 `windows` 里**没有结束日期的时段**，
 * 而 `permit.status` 是不带日期的 —— 于是 `open` 成了一个**永不过期**的结论：
 * 一条 2026 年核实为"正常开放"的线，到 2029 年仍然报「✓ 可以进入」，
 * 不管它在这期间有没有被封闭。
 *
 * ── 为什么只让 `open` 过期 ──
 *
 * 15 条里只有 `managed` / `forbidden` / `open` 会直接参与定级：
 *   · managed / forbidden 过期后给出的仍然是"需手续/别去" —— 保守方向，错得安全
 *   · **open 过期后给出的却是"可以进"** —— 这正是产品自己划定的危险方向：
 *     "误判「能去」的代价是罚款、救援费自担、事故无保障；
 *      误判「不能去」只是少去一个地方"（docs/PRD.md §11）
 *
 * 所以判据不是"状态旧不旧"，而是**旧了之后会往哪边错**。
 * 让 managed/forbidden 跟着变成"无法判断"反而会削弱一条本来成立的法律禁令
 * —— 那正是"法律层面的禁入不会被过期通告削弱"那条规则要防的。
 *
 * ── 顺带说明这条规则的边界 ──
 *
 * 它**只**在其它一切都说"可以进"时才生效：如果同一天有 blocked 时段命中，
 * 结论仍然是 blocked；如果常设门槛把它抬到"需手续"，也轮不到它。
 * 也就是说这个保鲜期只会把「可以进」降级成「无法判断」，
 * 绝不会把一个更严重的结论说轻。
 */
export function openStatusStale(route: Route, iso: string): boolean {
  if (route.permit.status !== "open") return false;
  return daysBetween(route.provenance.lastVerifiedAt, iso) > OPEN_ENDED_TRUST_DAYS;
}

/* ────────────────────────  单日判定  ──────────────────────── */

/**
 * 常设门槛底线 —— 与日期无关的那部分准入要求。
 *
 * 只要需要许可/证件/强制向导，**无论哪一天都至少是「需手续」**。
 * 不加这条会有一个隐蔽的错：冈仁波齐在非封山季没有时段冲突，
 * 就会被报成"可以进入" —— 但它要边防证，不可能"买票就进"。
 * "当天没有时段冲突" ≠ "没有任何门槛"，这是两件事。
 */
export function evergreenFloor(route: Route): number {
  const p = route.permit;
  if (p.required === true || p.types.length > 0 || p.guideRequired === "required") {
    return LEVEL.restricted;
  }
  return LEVEL.open;
}

export interface DayVerdict {
  date: string;
  verdict: Verdict;
  /** 当日生效的时段约束 */
  hits: TimeWindow[];
  /**
   * 已过保鲜期的开口时段命中。它们**不参与定级**，
   * 但会把结论从"可进"降级为"无法判断" —— 见 OPEN_ENDED_TRUST_DAYS。
   */
  staleHits: TimeWindow[];
  /** 这个结论是"算出来的"还是"我们不知道" */
  unknownReason: string | null;
}

/**
 * 单日判定。时间轴、逐日着色、卡片都走这个函数 ——
 * 它是唯一的事实来源，保证三处不会算出不同结论。
 *
 * ── 三档信号，按"能不能推翻结论"排序 ──
 *
 *   ① 确定等级 definite = max(基础准入, 常设门槛底线, 生效时段)
 *      这三者都是**有依据的断言**，直接定级。
 *
 *   ② 过期时段 stales = 「截至核实日仍关闭，但那次核实已经太久」
 *      它**不能直接定级** —— 说它还在关是编，说它开了也是编。
 *      只有当它的等级**严格高于**确定等级时，才把结论拉成「无法判断」。
 *
 *      这条规则同时解决了两个真实的反例：
 *        · 白马雪山：法律层面禁入（基础 blocked）不会被一条过期的
 *          道路封闭通告削弱成"不知道" —— 两者等级相同，仍是 blocked
 *        · 贡嘎 2027 年：防火期 restricted 命中，而封闭令已过保鲜期。
 *          被封禁的可能性高于确定等级 → 正确报"无法判断"
 *
 *   ③ unknown 状态：准入未核实，或季节性闭园但完全没有时段数据
 */
export function verdictOnDate(route: Route, iso: string, locale: Locale = "zh"): DayVerdict {
  const hits: TimeWindow[] = [];
  const staleHits: TimeWindow[] = [];
  for (const w of route.windows) {
    const st = windowState(route, w, iso);
    if (st === "applies") hits.push(w);
    else if (st === "stale") staleHits.push(w);
  }

  const hitNum = hits.reduce((m, w) => Math.max(m, WINDOW_NUM[w.level]), -1);
  const base = baseLevel(route.permit.status);
  const floor = evergreenFloor(route);

  if (route.permit.itinerarySuspended && base !== LEVEL.blocked && hitNum !== LEVEL.blocked) {
    return { date: iso, verdict: "unknown", hits, staleHits, unknownReason: route.trail.summary };
  }

  /* ③-A 季节性封山 / 临时闭园，且完全没有时段数据 → 不知道 */
  if (base < 0 && route.windows.length === 0) {
    return {
      date: iso,
      verdict: "unknown",
      hits,
      staleHits,
      unknownReason:
        route.permit.status === "temp_closed"
          ? t(
              locale,
              "这条线当前处于临时闭园状态，但我们没有可结构化的时段数据，无法判断你选的日期",
              "This route is temporarily closed, but we have no structured date data, so we cannot judge the dates you picked.",
            )
          : t(
              locale,
              "这条线有季节性封山，但我们没有可结构化的时段数据，无法判断你选的日期",
              "This route has a closed season, but we have no structured date data, so we cannot judge the dates you picked.",
            ),
    };
  }

  /* ① 确定等级 */
  const definite =
    base < 0
      ? Math.max(LEVEL.open, floor, hitNum) // 状态只描述当下，由时段与门槛决定
      : Math.max(base, floor, hitNum);

  /* ② 过期时段能否推翻它 */
  const staleMax = staleHits.reduce((m, w) => Math.max(m, WINDOW_NUM[w.level]), -1);
  if (staleMax > definite) {
    const ref = route.provenance.lastVerifiedAt;
    const gap = daysBetween(ref, iso);
    return {
      date: iso,
      verdict: "unknown",
      hits,
      staleHits,
      unknownReason: t(
        locale,
        `这条线在最后一次核实（${ref}）时仍处于关闭或管控状态，` +
          `到 ${iso} 已有 ${gap} 天（超过 ${OPEN_ENDED_TRUST_DAYS} 天），` +
          `我们无法判断是否已经恢复开放`,
        `At the last verification (${ref}) this route was still closed or restricted. ` +
          `That was ${gap} days before ${iso} (over ${OPEN_ENDED_TRUST_DAYS} days), ` +
          `so we cannot tell whether access has resumed.`,
      ),
    };
  }

  /*
    ④ 「可以进」这个结论本身也会过期。

    放在最后：只有在①②③都没有给出更严重的结论、
    且常设门槛也没有把它抬到「需手续」时，才轮到这里。
    因此这个保鲜期**只会把 open 降级成 unknown**，
    不可能把任何一个更严重的结论说轻。
  */
  if (definite === LEVEL.open && openStatusStale(route, iso)) {
    const ref = route.provenance.lastVerifiedAt;
    const gap = daysBetween(ref, iso);
    return {
      date: iso,
      verdict: "unknown",
      hits,
      staleHits,
      unknownReason: t(
        locale,
        `这条线最后一次核实「正常开放」是在 ${ref}，` +
          `到 ${iso} 已有 ${gap} 天（超过 ${OPEN_ENDED_TRUST_DAYS} 天）。` +
          `开放状态可能已经变化，我们不知道它现在是否仍然开放`,
        `“Open” was last verified on ${ref}, ${gap} days before ${iso} ` +
          `(over ${OPEN_ENDED_TRUST_DAYS} days). The status may have changed since, ` +
          `and we do not know whether it is still open.`,
      ),
    };
  }

  return {
    date: iso,
    verdict: NUM_TO_VERDICT[definite],
    hits,
    staleHits,
    unknownReason:
      definite === LEVEL.unknown
        ? t(locale, "这条线的准入状态尚未核实", "The access status of this route has not been verified.")
        : null,
  };
}

/* ────────────────────────  区间判定  ──────────────────────── */

export interface WindowHit {
  window: TimeWindow;
  /** 行程区间内被这个约束覆盖了几天 */
  coveredDays: number;
  /** 覆盖的起止（用于显示"10-28 起生效"） */
  coveredFrom: string;
  coveredTo: string;
}

export interface Availability {
  verdict: Verdict;
  /** 行程区间 [from, to] */
  from: string;
  to: string;
  days: number;
  hits: WindowHit[];
  /** 区间内命中的、但已过保鲜期的开口时段（结论因此变成「无法判断」） */
  staleHits: WindowHit[];
  headline: string;
  /** 逐条说明为什么是这个结论 */
  reasons: string[];
  /** unknown 时的具体原因 */
  unknownReason: string | null;
  /** 区间内每天被哪个约束覆盖 */
  perDay: DayVerdict[];
}

/** 把逐日命中汇总成区间命中 */
function aggregate(perDay: DayVerdict[], pick: (d: DayVerdict) => TimeWindow[]): WindowHit[] {
  const map = new Map<TimeWindow, WindowHit>();
  for (const d of perDay) {
    for (const w of pick(d)) {
      const prev = map.get(w);
      if (prev) {
        prev.coveredDays += 1;
        prev.coveredFrom = d.date < prev.coveredFrom ? d.date : prev.coveredFrom;
        prev.coveredTo = d.date > prev.coveredTo ? d.date : prev.coveredTo;
      } else {
        map.set(w, { window: w, coveredDays: 1, coveredFrom: d.date, coveredTo: d.date });
      }
    }
  }
  return [...map.values()].sort((a, b) => b.coveredDays - a.coveredDays);
}

/**
 * 行程区间判定。
 *
 * 取**最严的那一天**，而不是平均值 —— 一个 5 天行程里只要有一天
 * 落在禁入期，整个行程就是不可行的。把人放进山里再遇到闭园是最糟的结果。
 */
export function availabilityFor(
  route: Route,
  startISO: string,
  days: number,
  locale: Locale = "zh",
): Availability {
  const n = Math.max(1, Math.min(Math.round(days) || 1, MAX_TRIP_DAYS));
  const to = addDays(startISO, n - 1);
  const dates = Array.from({ length: n }, (_, i) => addDays(startISO, i));
  const perDay = dates.map((d) => verdictOnDate(route, d, locale));

  const unknownDays = perDay.filter((d) => d.verdict === "unknown").map((d) => d.date);
  const worstNum = perDay.reduce((m, d) => Math.max(m, LEVEL[d.verdict]), 0);
  const verdict = NUM_TO_VERDICT[worstNum];

  const hits = aggregate(perDay, (d) => d.hits);
  const staleHits = aggregate(perDay, (d) => d.staleHits);

  const unknownReason = perDay.find((d) => d.unknownReason)?.unknownReason ?? null;

  const { headline, reasons } = explain(route, verdict, hits, staleHits, unknownReason, {
    from: startISO,
    to,
    n,
    locale,
    unknownDays,
  });

  return {
    verdict,
    from: startISO,
    to,
    days: n,
    hits,
    staleHits,
    headline,
    reasons,
    unknownReason,
    perDay,
  };
}

/* ────────────────────────  文案  ──────────────────────── */

function fmt(iso: string, locale: Locale): string {
  if (locale === "en") {
    return `${MONTHS_EN[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
  }
  return `${Number(iso.slice(5, 7))} 月 ${Number(iso.slice(8, 10))} 日`;
}

/**
 * 带年份的日期。**`dates` 型时段必须用这个。**
 *
 * 只用「月 日」会出大问题：哈巴雪山有一条 `dates 2025-10-21 → 2026-07-02`
 * 的一次性封山，渲染成「10 月 21 日 — 7 月 2 日」看起来**完全像一个跨年年度时段**，
 * 用户会以为每年都这样封。年份不是装饰，它区分的是"一次性事件"和"年度制度"。
 */
function fmtFull(iso: string, locale: Locale): string {
  if (locale === "en") return `${fmt(iso, locale)}, ${iso.slice(0, 4)}`;
  return `${iso.slice(0, 4)} 年 ${fmt(iso, locale)}`;
}

function spanText(span: TimeSpan, locale: Locale): string {
  if (span.type === "annual") {
    return t(
      locale,
      `每年 ${span.fromMonth} 月 ${span.fromDay} 日起至 ${span.toMonth} 月 ${span.toDay} 日`,
      `every year from ${MONTHS_EN[span.fromMonth! - 1]} ${span.fromDay} to ${MONTHS_EN[span.toMonth! - 1]} ${span.toDay}`,
    );
  }
  if (span.to === null) {
    return t(
      locale,
      `${fmtFull(span.from!, locale)} 起，恢复时间未公告`,
      `from ${fmtFull(span.from!, locale)} (reopening not announced)`,
    );
  }
  if (span.from === span.to) return fmtFull(span.from!, locale);
  return `${fmtFull(span.from!, locale)} — ${fmtFull(span.to, locale)}`;
}

function explain(
  route: Route,
  verdict: Verdict,
  hits: WindowHit[],
  staleHits: WindowHit[],
  unknownReason: string | null,
  trip: { from: string; to: string; n: number; locale: Locale; unknownDays: string[] },
): { headline: string; reasons: string[] } {
  const locale = trip.locale;
  const range =
    trip.n === 1
      ? fmt(trip.from, locale)
      : `${fmt(trip.from, locale)} — ${fmt(trip.to, locale)}`;
  const reasons: string[] = [];

  for (const h of hits) {
    const w = h.window;
    const covered =
      h.coveredDays === trip.n
        ? t(locale, "整个行程", "The whole trip")
        : t(
            locale,
            `行程中的 ${h.coveredDays} 天（${fmt(h.coveredFrom, locale)} 起）`,
            `${h.coveredDays} day(s) of the trip (from ${fmt(h.coveredFrom, locale)})`,
          );
    reasons.push(
      t(
        locale,
        `${covered}落在「${spanText(w.span, locale)}」内：${w.reason}`,
        `${covered} falls within "${spanText(w.span, locale)}": ${w.reason}`,
      ),
    );
  }

  const { unknownDays } = trip;
  if (verdict === "unknown" && unknownReason) reasons.unshift(unknownReason);
  if (unknownDays.length > 0 && unknownDays.length < trip.n) {
    const first = unknownDays[0];
    const last = unknownDays[unknownDays.length - 1];
    const shown = first !== last && daysBetween(first, last) === unknownDays.length - 1
      ? `${fmt(first, locale)} — ${fmt(last, locale)}`
      : unknownDays.map((d) => fmt(d, locale)).join(locale === "zh" ? "、" : ", ");
    const note = t(
      locale,
      `${shown} 的准入状态未知，需向管理方确认。`,
      `Access is unverified for ${shown}. Check with the route authority.`,
    );
    if (verdict === "blocked") reasons.push(note);
    else reasons.unshift(note);
  }

  if (verdict === "unknown") {
    for (const h of staleHits) {
      reasons.push(
        t(
          locale,
          `相关记录：「${spanText(h.window.span, locale)}」—— ${h.window.reason}（核实于 ${route.provenance.lastVerifiedAt}）`,
          `Related record: "${spanText(h.window.span, locale)}" — ${h.window.reason} (verified ${route.provenance.lastVerifiedAt})`,
        ),
      );
    }
    if (route.permit.how && (route.permit.status === "managed" || evergreenFloor(route) === LEVEL.restricted || hits.some(h => h.window.level === "restricted"))) {
      reasons.push(t(locale, `手续：${route.permit.how}`, `Permit: ${route.permit.how}`));
    }
    reasons.push(
      t(
        locale,
        "这不等于「没问题」——请向官方确认后再定行程。",
        "This does not mean the route is fine — confirm with the official source before booking.",
      ),
    );
    const headline = trip.n === 1
      ? t(locale, `${range} 无法判断`, `${range}: cannot determine`)
      : t(locale, `${trip.n} 天中有 ${unknownDays.length} 天待核实`, `Access unverified for ${unknownDays.length} of ${trip.n} days`);
    return { headline, reasons };
  }

  if (verdict === "blocked") {
    /* 法律禁令与「这段时间封山」是两件事：前者整条线任何时候都不能走，
       写「这段日期」会让人以为换个日子就行。 */
    if (route.permit.status === "forbidden") {
      return {
        headline: t(locale, "这条线路禁止进入（与日期无关）", "This route is closed to entry (regardless of dates)"),
        reasons: [
          ...reasons,
          t(
            locale,
            "官方通告把整条线路列为禁止进入，不是季节性封山：换日期也不改变结论，旧游记里的走法不代表现在允许。",
            "The official notice closes the whole route to entry — this is not a seasonal closure, so changing dates does not help, and older trip reports do not mean it is allowed now.",
          ),
        ],
      };
    }
    return {
      headline: t(locale, "这段日期不可进入", "These dates are not accessible"),
      reasons: [
        ...reasons,
        t(
          locale,
          "即使只有部分日期冲突，也应调整行程 —— 进山后再遇闭园是最糟的情况。",
          "Even a partial overlap means the trip should be moved — walking in and finding the gate closed is the worst case.",
        ),
      ],
    };
  }

  if (verdict === "restricted") {
    if (reasons.length === 0) {
      reasons.push(
        route.permit.status === "managed"
          ? t(
              locale,
              "这条线属于行政管控：需要报备/审批或持证向导，不是买票就能进。",
              "This route is under administrative control: it needs registration/approval or a licensed guide — a ticket alone is not enough.",
            )
          : t(locale, "这条线需要额外手续才能进入。", "This route requires extra paperwork to enter."),
      );
    }
    if (route.permit.how) {
      reasons.push(t(locale, `手续：${route.permit.how}`, `Permit: ${route.permit.how}`));
    }
    return {
      headline: t(locale, `${range} 可以进，但要先办手续`, `${range}: accessible, with a permit`),
      reasons,
    };
  }

  if (verdict === "advisory") {
    return {
      headline: t(locale, `${range} 可以进，但有明确风险`, `${range}: accessible, with known hazards`),
      reasons,
    };
  }

  // open：还要说明"这个结论的把握有多大"
  const notes: string[] = [...reasons];
  if (route.windows.length === 0) {
    notes.push(
      t(
        locale,
        "⚠ 这条线没有结构化的时段数据，「可进入」仅表示我们没查到冲突，不代表已验证。",
        "⚠ This route has no structured season data. “Accessible” only means we found no conflicting closure — it is not verified.",
      ),
    );
  }
  if (route.permit.types.length === 0 && route.permit.required !== true) {
    notes.push(
      t(
        locale,
        "官方无特殊准入要求，按正常流程进入即可。",
        "No special access requirement is published; enter as you normally would.",
      ),
    );
  }
  return { headline: t(locale, `${range} 可以进入`, `${range}: accessible`), reasons: notes };
}

/* ────────────────────────  展示元数据  ──────────────────────── */

export interface VerdictMeta {
  label: string;
  short: string;
  icon: string;
  /** 用于色带/色块的 CSS 颜色变量名 */
  tone: "ok" | "advisory" | "restricted" | "danger" | "unknown";
}

const VERDICT_META_I18N: Record<Locale, Record<Verdict, VerdictMeta>> = {
  zh: {
    open: { label: "可以进入", short: "可进", icon: "✓", tone: "ok" },
    advisory: { label: "可进 · 有风险", short: "有风险", icon: "⚠", tone: "advisory" },
    restricted: { label: "可进 · 需手续", short: "需手续", icon: "▣", tone: "restricted" },
    blocked: { label: "不可进入", short: "不可进", icon: "⛔", tone: "danger" },
    unknown: { label: "无法判断", short: "未知", icon: "?", tone: "unknown" },
  },
  en: {
    open: { label: "Accessible", short: "Open", icon: "✓", tone: "ok" },
    advisory: { label: "Accessible · hazards", short: "Hazards", icon: "⚠", tone: "advisory" },
    restricted: { label: "Accessible · permit needed", short: "Permit needed", icon: "▣", tone: "restricted" },
    blocked: { label: "Not accessible", short: "Closed", icon: "⛔", tone: "danger" },
    unknown: { label: "Cannot determine", short: "Unknown", icon: "?", tone: "unknown" },
  },
};

export function verdictMeta(verdict: Verdict, locale: Locale): VerdictMeta {
  return VERDICT_META_I18N[locale][verdict];
}

/** @deprecated 用 `verdictMeta(verdict, locale)`；保留到所有调用方迁移完。 */
export const VERDICT_META: Record<Verdict, VerdictMeta> = VERDICT_META_I18N.zh;

/**
 * 五态对应的填充色（逐日色带 / 图例 / 时间轴共用）。
 *
 * 只用于**填充与圆点**，不要拿去当文字色 —— 文字一律走 globals.css 的
 * `*-ink` 令牌（对比度达标）。这里的值是 palette 的 JS 版，与 @theme 同源。
 */
export const VERDICT_HEX: Record<VerdictMeta["tone"], string> = {
  ok: palette.ok,
  advisory: palette.warn,
  restricted: palette.advisory,
  danger: palette.danger,
  unknown: palette.line,
};

/* ────────────────────────  推荐窗口  ──────────────────────── */

export interface RecommendedWindow {
  /** 扫描边界和未知日期不是封山公告。 */
  endsBeforeClosure: boolean;
  start: string;
  end: string;
  /** 这段窗口里最差的一天决定整体性质 */
  verdict: Verdict;
  days: number;
}

/**
 * 往前扫，找出下一个能走的窗口。
 *
 * 用户反馈里很关键的一点：判定"不可进入"之后就没下文了 ——
 * 只告诉人"不能去"是没用的，得回答"那我什么时候能去"。
 *
 * 做法：从 `fromISO` 起逐日判定，把连续的"能走"日（open / advisory / restricted）
 * 连成窗口；窗口长度达到行程所需天数才算数。最多向前看 24 个月 ——
 * 再往后官方公告本身就不存在了，扫出来也是空的。
 *
 * ⚠ `unknown` 不算能走。把它算进去等于用"我们不知道"冒充"没问题"。
 */
/**
 * 判定一条路线「需要一个多长的窗口」。
 *
 * ── 为什么需要这个函数 ──
 * 原来三个页面各自写 `daysMax ?? daysMin ?? 3`，那个 3 是个凭空数字：
 * 一条 340 km 的长线如果天数没核实到，会被按「3 天」去判，
 * 于是任何 3 天的好天气窗口都会被推荐给它 —— 比不推荐更糟，
 * 因为它看起来像系统已经算过了。
 *
 * 现在的兜底顺序：
 *   ① 官方/来源给出的天数上限（最保守，能装下慢的队伍）
 *   ② 天数下限
 *   ③ 按里程与难度估：难度越高日行进越短（爬升和路况吃掉的不是距离）
 *   ④ 什么都不知道时取 1 —— 这是唯一不假设任何行程长度的取值
 *
 * 收拢成一处，是因为它现在出现在路线页、打印页、列表页三处，
 * 三处各写一遍迟早会算出不同的窗口长度（这个项目为「同一份事实抄两遍」
 * 付过代价，见 docs/PRD.md §9 ②）。
 */
export function daysNeededFor(route: Route): number {
  const { daysMax, daysMin, distanceKm, difficulty } = route.intensity;
  if (daysMax !== null) return daysMax;
  if (daysMin !== null) return daysMin;
  if (distanceKm !== null && distanceKm > 0) {
    // 日均里程：难度 1–2 的长线多是平缓步道，3 中等，4–5 是高原/技术段
    const kmPerDay = difficulty === null ? 18 : difficulty >= 4 ? 12 : difficulty >= 3 ? 16 : 22;
    return Math.max(1, Math.round(distanceKm / kmPerDay));
  }
  return 1;
}

export function recommendedWindows(
  route: Route,
  fromISO: string,
  daysNeeded: number,
  locale: Locale = "zh",
  count = 3,
  horizonDays = 730,
): RecommendedWindow[] {
  const WALKABLE: Verdict[] = ["open", "advisory", "restricted"];
  const out: RecommendedWindow[] = [];

  let runStart: string | null = null;
  let runVerdict: Verdict = "open";
  let runDays = 0;

  for (let i = 0; i < horizonDays; i++) {
    const iso = addDays(fromISO, i);
    const v = verdictOnDate(route, iso, locale).verdict;

    if (WALKABLE.includes(v)) {
      if (runStart === null) {
        runStart = iso;
        runVerdict = v;
        runDays = 0;
      }
      // 窗口性质取最差的一天："有 3 天需手续"比"有 3 天自由进"更该被说出来
      if (LEVEL[v] > LEVEL[runVerdict]) runVerdict = v;
      runDays += 1;
      continue;
    }

    if (runStart !== null) {
      // 窗口要够放下整个行程，否则对用户没有意义
      if (runDays >= daysNeeded) {
        out.push({
          start: runStart,
          end: addDays(iso, -1),
          endsBeforeClosure: v === "blocked",
          verdict: runVerdict,
          days: runDays,
        });
        if (out.length >= count) return out;
      }
      runStart = null;
      runVerdict = "open";
      runDays = 0;
    }
  }

  // 收尾：窗口一直开到扫描边界
  if (runStart !== null && runDays >= daysNeeded && out.length < count) {
    out.push({
      start: runStart,
      end: addDays(fromISO, horizonDays - 1),
      endsBeforeClosure: false,
      verdict: runVerdict,
      days: runDays,
    });
  }

  return out;
}
