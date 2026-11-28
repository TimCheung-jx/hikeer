/**
 * 对账：实测 vs 情报
 * ==================
 *
 * 这是整个交流功能**唯一真正的价值点**（docs/PRD-community.md §4）。
 *
 * 小红书做不到这件事，因为它没有结构化的库可以和一篇游记对账 ——
 * 它的游记只能被点赞，不能被**验证**。
 *
 * ── 三条纪律 ──
 *
 * ① **实测不产生事实。** 输出永远不是"用户的说法覆盖了官方数据"，
 *    而是"用户的说法让系统知道哪条官方数据该重新核实了"。
 *    所以这里没有任何一个函数会去改路线数据，只产出一个判断。
 *
 * ② **不取平均、不调和。** 这个项目已经定过这条（README：
 *    "卓玛拉垭口 5630/5648/5650 … 我们取一个、把全部口径写进备注，**不取平均** ——
 *    平均值是任何来源都没有的数"）。实测海拔只是**又一个口径**，
 *    和库里的值并列展示，不合并、不修正。
 *
 * ③ **不知道就说不知道。** 库里 `null` 的字段一律报"库里未核实"，
 *    绝不因为用户填了值就把它当成已核实。
 */

import { availabilityFor, verdictMeta, type Verdict } from "@/lib/availability";
import { crowdLabel, type Route } from "@/lib/schema";
import { days as fmtDays, km } from "@/lib/display";
import { copy, pickCopy, type Translator } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";
import { COMPLETED_OUTCOMES, entryOutcomeLabel, type ReportView } from "./schema";

export type DiffKind =
  /** 实测与库一致 */
  | "match"
  /** 实测与库不一致 —— 多半是"多了一个口径"，不一定谁错 */
  | "mismatch"
  /** 库里是 null，无从比较 */
  | "unknown"
  /** 实测与库**直接冲突**，且后果不对称（如封禁期内进入） */
  | "conflict";

export interface DiffItem {
  key: "entry" | "days" | "distance" | "maxAltitude" | "crowd";
  label: string;
  kind: DiffKind;
  actual: string | null;
  intel: string | null;
  note: string;
  /**
   * 是否应触发「这条线的情报该重新核实了」。
   * 只有会改变**别人决策**的差异才置 true ——
   * 海拔差 40m 不影响任何人的行程，不该去打扰复核者。
   */
  triggerReview: boolean;
}

export interface ReconcileResult {
  items: DiffItem[];
  /** 需要人工回头看这条线的情报 */
  triggersReview: boolean;
  /** 有直接冲突（用于在界面上单独强调） */
  hasConflict: boolean;
}

/* 对账文案。这里是**服务端**组装、下发给客户端的字符串，所以中文英文都在这一份表里。 */
const COPY = copy({
  zh: {
    labelEntry: "实际准入",
    labelDays: "天数",
    labelDistance: "里程",
    labelMaxAltitude: "实测最高点",
    labelCrowd: "人流量",

    entryNotCompleted: "这次没走成，因此不参与准入对账。",
    entryActualSpan: "{outcome}（{date} 起 {days}）",
    entryBlocked:
      "库里的时间约束判定这 {days} 里存在不可进入的时段，而这次实际进去了。**这不代表用户是错的** —— 官方状态可能已经变了，也可能是执行口径与公告不一致。已标记该线待重新核实。",
    entryUnknown:
      '库里对这段日期本身就判断不了（{reason}），因此谈不上"一致"或"不一致"。',
    entryMatch: "实际进入方式与库里的准入状态不矛盾。",
    noBasis: "无依据",

    daysNoIntel: "库里没有天数数据，这条实测可以作为一种口径记下来。",
    daysMore:
      "实测比库里多 {delta} 天。天数直接影响“我请几天假”，偏差 ≥1 天就该复核 —— 但**不自动改库里的值**。",
    daysFewer:
      "实测比库里少 {delta} 天。天数直接影响“我请几天假”，偏差 ≥1 天就该复核 —— 但**不自动改库里的值**。",
    daysMatch: "落在库里给出的区间内。",

    distanceMissing: "这次没填实测里程。",
    distanceNoIntel: "库里没有里程数据，无法对账 —— 实测值作为补充口径保留。",
    distanceMismatch:
      "相差 {pct}。设备与轨迹口径不同会带来差异，超过 {tol}% 值得复核，但**不取平均** —— 平均值是任何来源都没有的数。",
    distanceMatch: "相差 {pct}，在正常口径差内。",

    altitudeMissing: "这次没填实测最高点。",
    altitudeNoIntel: "库里没有最高海拔数据，实测值作为补充口径保留。",
    altitudeMismatch:
      "相差 {delta} m（{direction}）。同一座垭口在不同来源里差几十米是常态（卓玛拉 5630/5648/5650），**两个口径都保留，不调和**。",
    altitudeHigher: "实测偏高",
    altitudeLower: "实测偏低",
    altitudeMatch: "相差 {delta} m，在正常口径差内。",

    crowdMissing: "这次没填人流量。",
    crowdNoIntel: "库里人流量未核实，实测值作为补充口径保留。",
    crowdMismatch:
      "实测{crowd}，库里记的是{intel}。人流量直接决定营地与马帮要不要预订，是最容易过期的一类信息，值得复核。",
    crowdMatch: "与库里一致。",

    notApplicable: "这次没走完（被劝返或中止），不与库里的完整行程数据对账。",
  },
  en: {
    labelEntry: "Access observed",
    labelDays: "Days",
    labelDistance: "Distance",
    labelMaxAltitude: "Max elevation observed",
    labelCrowd: "Crowd level",

    entryNotCompleted: "This trip did not go through, so it is not reconciled against access status.",
    entryActualSpan: "{outcome} (from {date}, {days})",
    entryBlocked:
      "The library's time constraints mark part of these {days} as closed, yet this trip went in. **That does not mean the user is wrong** — the official status may have changed, or enforcement may not match the notice. This route has been flagged for re-verification.",
    entryUnknown:
      "The library cannot judge these dates at all ({reason}), so neither “match” nor “mismatch” applies.",
    entryMatch: "The way this trip entered does not contradict the library's access status.",
    noBasis: "no basis",

    daysNoIntel: "The library has no day count — this report is kept as one more data point.",
    daysMore:
      "That is {delta} day(s) more than the library. The day count decides how much leave someone books, so a gap of 1 day or more is worth re-checking — but **the stored value is not changed automatically**.",
    daysFewer:
      "That is {delta} day(s) fewer than the library. The day count decides how much leave someone books, so a gap of 1 day or more is worth re-checking — but **the stored value is not changed automatically**.",
    daysMatch: "Falls within the range given in the library.",

    distanceMissing: "No measured distance was entered.",
    distanceNoIntel:
      "The library has no distance, so there is nothing to reconcile — the observed value is kept as another data point.",
    distanceMismatch:
      "A {pct} difference. Device and track conventions differ; above {tol}% is worth re-checking, but **we do not average** — an average is a number no source actually reports.",
    distanceMatch: "A {pct} difference, within normal variation.",

    altitudeMissing: "No observed max elevation was entered.",
    altitudeNoIntel:
      "The library has no max elevation, so the observed value is kept as another data point.",
    altitudeMismatch:
      "A {delta} m difference ({direction}). A few dozen metres between sources for the same pass is normal (Dolma La 5630/5648/5650); **both figures are kept, not reconciled**.",
    altitudeHigher: "observed higher",
    altitudeLower: "observed lower",
    altitudeMatch: "A {delta} m difference, within normal variation.",

    crowdMissing: "No crowd level was entered.",
    crowdNoIntel:
      "The library's crowd level is unverified; the observed value is kept as another data point.",
    crowdMismatch:
      "Observed “{crowd}”, while the library records “{intel}”. Crowd level decides whether campsites and pack animals need booking, and it is one of the fastest-aging facts, so it is worth re-checking.",
    crowdMatch: "Consistent with the library.",

    notApplicable:
      "This trip was not completed (turned back or aborted), so it is not reconciled against the full-itinerary data.",
  },
});

/** 里程容差：GPS 表与 OSM 轨迹的差异到这个量级是正常的。 */
const DISTANCE_TOLERANCE = 0.1;

/** 海拔容差：不同 DEM / 不同手表之间几十米的分歧是常态。 */
const ALTITUDE_TOLERANCE_M = 30;

function pct(a: number, b: number): string {
  const d = ((a - b) / b) * 100;
  return `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}%`;
}

/**
 * 判定"这次实测有没有落到库里标为不可进入的日期上"。
 *
 * 走 `availabilityFor` —— 和卡片色带、详情页时间轴、/plan 是**同一个函数**。
 * 另写一份判断就会出现"实测页说能进、卡片说不能进"这种自相矛盾，
 * 而这个项目已经为"同一份事实两份实现"付过代价（docs/PRD.md §9 ②）。
 */
function entryDiff(route: Route, report: ReportView, locale: Locale, t: Translator): DiffItem {
  const completed = COMPLETED_OUTCOMES.includes(report.entryOutcome);
  const outcome = entryOutcomeLabel(report.entryOutcome, locale);

  if (!completed) {
    // 被劝返/中止 —— 不存在"进去了"这个事实，不需要和封禁期对账。
    return {
      key: "entry",
      label: t("labelEntry"),
      kind: "unknown",
      actual: outcome,
      intel: null,
      note: t("entryNotCompleted"),
      triggerReview: false,
    };
  }

  const avail = availabilityFor(route, report.startDate, report.daysActual, locale);
  const meta = verdictMeta(avail.verdict, locale);
  const daysText = fmtDays(report.daysActual, report.daysActual, locale);

  if (avail.verdict === "blocked") {
    return {
      key: "entry",
      label: t("labelEntry"),
      kind: "conflict",
      actual: t("entryActualSpan", {
        outcome,
        date: report.startDate,
        days: daysText,
      }),
      intel: `${meta.icon} ${meta.label}`,
      note: t("entryBlocked", { days: daysText }),
      triggerReview: true,
    };
  }

  if (avail.verdict === "unknown") {
    return {
      key: "entry",
      label: t("labelEntry"),
      kind: "unknown",
      actual: outcome,
      intel: `${meta.icon} ${meta.label}`,
      note: t("entryUnknown", { reason: avail.unknownReason ?? t("noBasis") }),
      triggerReview: false,
    };
  }

  return {
    key: "entry",
    label: t("labelEntry"),
    kind: "match",
    actual: outcome,
    intel: `${meta.icon} ${meta.label}`,
    note: t("entryMatch"),
    triggerReview: false,
  };
}

function daysDiff(route: Route, report: ReportView, locale: Locale, t: Translator): DiffItem {
  const min = route.intensity.daysMin;
  const max = route.intensity.daysMax;
  const actual = report.daysActual;
  const actualText = fmtDays(actual, actual, locale);

  if (min === null && max === null) {
    return {
      key: "days",
      label: t("labelDays"),
      kind: "unknown",
      actual: actualText,
      intel: null,
      note: t("daysNoIntel"),
      triggerReview: false,
    };
  }

  const lo = min ?? max!;
  const hi = max ?? min!;
  const intelText = fmtDays(lo, hi, locale);

  if (actual < lo || actual > hi) {
    const delta = actual < lo ? lo - actual : actual - hi;
    return {
      key: "days",
      label: t("labelDays"),
      kind: "mismatch",
      actual: actualText,
      intel: intelText,
      note: t(actual < lo ? "daysFewer" : "daysMore", { delta }),
      triggerReview: true,
    };
  }

  return {
    key: "days",
    label: t("labelDays"),
    kind: "match",
    actual: actualText,
    intel: intelText,
    note: t("daysMatch"),
    triggerReview: false,
  };
}

function distanceDiff(route: Route, report: ReportView, locale: Locale, t: Translator): DiffItem {
  const intel = route.intensity.distanceKm;
  const actual = report.distanceActualKm;

  if (actual === null) {
    return {
      key: "distance",
      label: t("labelDistance"),
      kind: "unknown",
      actual: null,
      intel: intel === null ? null : km(intel),
      note: t("distanceMissing"),
      triggerReview: false,
    };
  }
  if (intel === null) {
    return {
      key: "distance",
      label: t("labelDistance"),
      kind: "unknown",
      actual: km(actual),
      intel: null,
      note: t("distanceNoIntel"),
      triggerReview: false,
    };
  }

  const diff = Math.abs(actual - intel) / intel;
  if (diff > DISTANCE_TOLERANCE) {
    return {
      key: "distance",
      label: t("labelDistance"),
      kind: "mismatch",
      actual: km(actual),
      intel: km(intel),
      note: t("distanceMismatch", {
        pct: pct(actual, intel),
        tol: DISTANCE_TOLERANCE * 100,
      }),
      triggerReview: true,
    };
  }

  return {
    key: "distance",
    label: t("labelDistance"),
    kind: "match",
    actual: km(actual),
    intel: km(intel),
    note: t("distanceMatch", { pct: pct(actual, intel) }),
    triggerReview: false,
  };
}

function altitudeDiff(route: Route, report: ReportView, locale: Locale, t: Translator): DiffItem {
  const intel = route.intensity.maxAltitudeM;
  const actual = report.maxAltitudeActualM;

  if (actual === null) {
    return {
      key: "maxAltitude",
      label: t("labelMaxAltitude"),
      kind: "unknown",
      actual: null,
      intel: intel === null ? null : `${intel} m`,
      note: t("altitudeMissing"),
      triggerReview: false,
    };
  }
  if (intel === null) {
    return {
      key: "maxAltitude",
      label: t("labelMaxAltitude"),
      kind: "unknown",
      actual: `${actual} m`,
      intel: null,
      note: t("altitudeNoIntel"),
      triggerReview: false,
    };
  }

  const delta = actual - intel;
  if (Math.abs(delta) > ALTITUDE_TOLERANCE_M) {
    return {
      key: "maxAltitude",
      label: t("labelMaxAltitude"),
      kind: "mismatch",
      actual: `${actual} m`,
      intel: `${intel} m`,
      note: t("altitudeMismatch", {
        delta: Math.abs(delta),
        direction: t(delta > 0 ? "altitudeHigher" : "altitudeLower"),
      }),
      // 海拔口径分歧不改变任何人的行程决策，不去打扰复核者
      triggerReview: false,
    };
  }

  return {
    key: "maxAltitude",
    label: t("labelMaxAltitude"),
    kind: "match",
    actual: `${actual} m`,
    intel: `${intel} m`,
    note: t("altitudeMatch", { delta: Math.abs(delta) }),
    triggerReview: false,
  };
}

function crowdDiff(route: Route, report: ReportView, locale: Locale, t: Translator): DiffItem {
  const intel = route.provenance.crowdLevel;
  const actual = report.crowdObserved;

  if (actual === null) {
    return {
      key: "crowd",
      label: t("labelCrowd"),
      kind: "unknown",
      actual: null,
      intel: intel === null ? null : crowdLabel(intel, locale),
      note: t("crowdMissing"),
      triggerReview: false,
    };
  }
  if (intel === null) {
    return {
      key: "crowd",
      label: t("labelCrowd"),
      kind: "unknown",
      actual: crowdLabel(actual, locale),
      intel: null,
      note: t("crowdNoIntel"),
      triggerReview: false,
    };
  }

  if (intel !== actual) {
    return {
      key: "crowd",
      label: t("labelCrowd"),
      kind: "mismatch",
      actual: crowdLabel(actual, locale),
      intel: crowdLabel(intel, locale),
      note: t("crowdMismatch", {
        crowd: crowdLabel(actual, locale),
        intel: crowdLabel(intel, locale),
      }),
      triggerReview: true,
    };
  }

  return {
    key: "crowd",
    label: t("labelCrowd"),
    kind: "match",
    actual: crowdLabel(actual, locale),
    intel: crowdLabel(intel, locale),
    note: t("crowdMatch"),
    triggerReview: false,
  };
}

/**
 * 没走成的行程（被劝返 / 中止）不与库里的**完整行程数据**对账。
 *
 * ── 这是一个真实的假阳性，不是假想的 ──
 *
 * 写演示数据时撞到的：一条「到了沟口被劝返」的实测，起止日期是同一天，
 * 于是 `daysDiff` 拿 1 天去比库里的 4 天，判定"不一致、该线待核实"——
 * **把一个和窗口期毫无关系的原因，变成了对这条线情报的质疑。**
 *
 * 天数、里程、最高点、人流量这四项描述的都是"完整走完一趟"，
 * 没走完就没有可比的量。此时正确的结果是"无从对账"，而不是"不一致"。
 */
function notApplicable(
  key: DiffItem["key"],
  label: string,
  actual: string | null,
  intel: string | null,
  t: Translator,
): DiffItem {
  return {
    key,
    label,
    kind: "unknown",
    actual,
    intel,
    note: t("notApplicable"),
    triggerReview: false,
  };
}

/** 把一条实测和它所属路线的情报对一遍账。 */
export function reconcile(route: Route, report: ReportView, locale: Locale = "zh"): ReconcileResult {
  const t = pickCopy(locale, COPY);
  const completed = COMPLETED_OUTCOMES.includes(report.entryOutcome);

  const items: DiffItem[] = completed
    ? [
        entryDiff(route, report, locale, t),
        daysDiff(route, report, locale, t),
        distanceDiff(route, report, locale, t),
        altitudeDiff(route, report, locale, t),
        crowdDiff(route, report, locale, t),
      ]
    : [
        entryDiff(route, report, locale, t),
        notApplicable(
          "days",
          t("labelDays"),
          fmtDays(report.daysActual, report.daysActual, locale),
          null,
          t,
        ),
        notApplicable(
          "distance",
          t("labelDistance"),
          report.distanceActualKm === null ? null : km(report.distanceActualKm),
          null,
          t,
        ),
        notApplicable(
          "maxAltitude",
          t("labelMaxAltitude"),
          report.maxAltitudeActualM === null ? null : `${report.maxAltitudeActualM} m`,
          null,
          t,
        ),
        notApplicable(
          "crowd",
          t("labelCrowd"),
          report.crowdObserved ? crowdLabel(report.crowdObserved, locale) : null,
          null,
          t,
        ),
      ];

  return {
    items,
    triggersReview: items.some((i) => i.triggerReview),
    hasConflict: items.some((i) => i.kind === "conflict"),
  };
}

/** 只给界面用：把判定档位映射到现有色板。刻意不复用可信度的配色。 */
export const DIFF_TONE: Record<DiffKind, { tone: "ok" | "warn" | "danger" | "unknown"; icon: string }> =
  {
    match: { tone: "ok", icon: "✓" },
    mismatch: { tone: "warn", icon: "≠" },
    unknown: { tone: "unknown", icon: "?" },
    conflict: { tone: "danger", icon: "⚠" },
  };

/** 供测试与调试：某个判定是不是"不可进入"。 */
export function isBlockedVerdict(v: Verdict): boolean {
  return v === "blocked";
}
