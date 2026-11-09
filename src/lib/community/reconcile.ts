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

import { availabilityFor, VERDICT_META, type Verdict } from "@/lib/availability";
import { CROWD_LABEL, type Route } from "@/lib/schema";
import { COMPLETED_OUTCOMES, ENTRY_OUTCOME_LABEL, type ReportView } from "./schema";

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
function entryDiff(route: Route, report: ReportView): DiffItem {
  const completed = COMPLETED_OUTCOMES.includes(report.entryOutcome);

  if (!completed) {
    // 被劝返/中止 —— 不存在"进去了"这个事实，不需要和封禁期对账。
    return {
      key: "entry",
      label: "实际准入",
      kind: "unknown",
      actual: ENTRY_OUTCOME_LABEL[report.entryOutcome],
      intel: null,
      note: "这次没走成，因此不参与准入对账。",
      triggerReview: false,
    };
  }

  const avail = availabilityFor(route, report.startDate, report.daysActual);
  const meta = VERDICT_META[avail.verdict];

  if (avail.verdict === "blocked") {
    return {
      key: "entry",
      label: "实际准入",
      kind: "conflict",
      actual: `${ENTRY_OUTCOME_LABEL[report.entryOutcome]}（${report.startDate} 起 ${report.daysActual} 天）`,
      intel: `${meta.icon} ${meta.label}`,
      note:
        `库里的时间约束判定这 ${report.daysActual} 天里存在不可进入的时段，` +
        `而这次实际进去了。**这不代表用户是错的** —— 官方状态可能已经变了，` +
        `也可能是执行口径与公告不一致。已标记该线待重新核实。`,
      triggerReview: true,
    };
  }

  if (avail.verdict === "unknown") {
    return {
      key: "entry",
      label: "实际准入",
      kind: "unknown",
      actual: ENTRY_OUTCOME_LABEL[report.entryOutcome],
      intel: `${meta.icon} ${meta.label}`,
      note: `库里对这段日期本身就判断不了（${avail.unknownReason ?? "无依据"}），因此谈不上"一致"或"不一致"。`,
      triggerReview: false,
    };
  }

  return {
    key: "entry",
    label: "实际准入",
    kind: "match",
    actual: ENTRY_OUTCOME_LABEL[report.entryOutcome],
    intel: `${meta.icon} ${meta.label}`,
    note: "实际进入方式与库里的准入状态不矛盾。",
    triggerReview: false,
  };
}

function daysDiff(route: Route, report: ReportView): DiffItem {
  const min = route.intensity.daysMin;
  const max = route.intensity.daysMax;
  const actual = report.daysActual;

  if (min === null && max === null) {
    return {
      key: "days",
      label: "天数",
      kind: "unknown",
      actual: `${actual} 天`,
      intel: null,
      note: "库里没有天数数据，这条实测可以作为一种口径记下来。",
      triggerReview: false,
    };
  }

  const lo = min ?? max!;
  const hi = max ?? min!;
  const intelText = lo === hi ? `${lo} 天` : `${lo}–${hi} 天`;

  if (actual < lo || actual > hi) {
    const delta = actual < lo ? lo - actual : actual - hi;
    return {
      key: "days",
      label: "天数",
      kind: "mismatch",
      actual: `${actual} 天`,
      intel: intelText,
      note:
        `实测比库里${actual < lo ? "少" : "多"} ${delta} 天。` +
        `天数直接影响"我请几天假"，偏差 ≥1 天就该复核 —— 但**不自动改库里的值**。`,
      triggerReview: true,
    };
  }

  return {
    key: "days",
    label: "天数",
    kind: "match",
    actual: `${actual} 天`,
    intel: intelText,
    note: "落在库里给出的区间内。",
    triggerReview: false,
  };
}

function distanceDiff(route: Route, report: ReportView): DiffItem {
  const intel = route.intensity.distanceKm;
  const actual = report.distanceActualKm;

  if (actual === null) {
    return {
      key: "distance",
      label: "里程",
      kind: "unknown",
      actual: null,
      intel: intel === null ? null : `${intel} km`,
      note: "这次没填实测里程。",
      triggerReview: false,
    };
  }
  if (intel === null) {
    return {
      key: "distance",
      label: "里程",
      kind: "unknown",
      actual: `${actual} km`,
      intel: null,
      note: "库里没有里程数据，无法对账 —— 实测值作为补充口径保留。",
      triggerReview: false,
    };
  }

  const diff = Math.abs(actual - intel) / intel;
  if (diff > DISTANCE_TOLERANCE) {
    return {
      key: "distance",
      label: "里程",
      kind: "mismatch",
      actual: `${actual} km`,
      intel: `${intel} km`,
      note:
        `相差 ${pct(actual, intel)}。设备与轨迹口径不同会带来差异，` +
        `超过 ${DISTANCE_TOLERANCE * 100}% 值得复核，但**不取平均** —— ` +
        `平均值是任何来源都没有的数。`,
      triggerReview: true,
    };
  }

  return {
    key: "distance",
    label: "里程",
    kind: "match",
    actual: `${actual} km`,
    intel: `${intel} km`,
    note: `相差 ${pct(actual, intel)}，在正常口径差内。`,
    triggerReview: false,
  };
}

function altitudeDiff(route: Route, report: ReportView): DiffItem {
  const intel = route.intensity.maxAltitudeM;
  const actual = report.maxAltitudeActualM;

  if (actual === null) {
    return {
      key: "maxAltitude",
      label: "实测最高点",
      kind: "unknown",
      actual: null,
      intel: intel === null ? null : `${intel} m`,
      note: "这次没填实测最高点。",
      triggerReview: false,
    };
  }
  if (intel === null) {
    return {
      key: "maxAltitude",
      label: "实测最高点",
      kind: "unknown",
      actual: `${actual} m`,
      intel: null,
      note: "库里没有最高海拔数据，实测值作为补充口径保留。",
      triggerReview: false,
    };
  }

  const delta = actual - intel;
  if (Math.abs(delta) > ALTITUDE_TOLERANCE_M) {
    return {
      key: "maxAltitude",
      label: "实测最高点",
      kind: "mismatch",
      actual: `${actual} m`,
      intel: `${intel} m`,
      note:
        `相差 ${Math.abs(delta)} m（${delta > 0 ? "实测偏高" : "实测偏低"}）。` +
        `同一座垭口在不同来源里差几十米是常态（卓玛拉 5630/5648/5650），` +
        `**两个口径都保留，不调和**。`,
      // 海拔口径分歧不改变任何人的行程决策，不去打扰复核者
      triggerReview: false,
    };
  }

  return {
    key: "maxAltitude",
    label: "实测最高点",
    kind: "match",
    actual: `${actual} m`,
    intel: `${intel} m`,
    note: `相差 ${Math.abs(delta)} m，在正常口径差内。`,
    triggerReview: false,
  };
}

function crowdDiff(route: Route, report: ReportView): DiffItem {
  const intel = route.provenance.crowdLevel;
  const actual = report.crowdObserved;

  if (actual === null) {
    return {
      key: "crowd",
      label: "人流量",
      kind: "unknown",
      actual: null,
      intel: intel === null ? null : CROWD_LABEL[intel],
      note: "这次没填人流量。",
      triggerReview: false,
    };
  }
  if (intel === null) {
    return {
      key: "crowd",
      label: "人流量",
      kind: "unknown",
      actual: CROWD_LABEL[actual],
      intel: null,
      note: "库里人流量未核实，实测值作为补充口径保留。",
      triggerReview: false,
    };
  }

  if (intel !== actual) {
    return {
      key: "crowd",
      label: "人流量",
      kind: "mismatch",
      actual: CROWD_LABEL[actual],
      intel: CROWD_LABEL[intel],
      note:
        `实测${CROWD_LABEL[actual]}，库里记的是${CROWD_LABEL[intel]}。` +
        `人流量直接决定营地与马帮要不要预订，是最容易过期的一类信息，值得复核。`,
      triggerReview: true,
    };
  }

  return {
    key: "crowd",
    label: "人流量",
    kind: "match",
    actual: CROWD_LABEL[actual],
    intel: CROWD_LABEL[intel],
    note: "与库里一致。",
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
const NOT_APPLICABLE_NOTE = "这次没走完（被劝返或中止），不与库里的完整行程数据对账。";

function notApplicable(
  key: DiffItem["key"],
  label: string,
  actual: string | null,
  intel: string | null,
): DiffItem {
  return { key, label, kind: "unknown", actual, intel, note: NOT_APPLICABLE_NOTE, triggerReview: false };
}

/** 把一条实测和它所属路线的情报对一遍账。 */
export function reconcile(route: Route, report: ReportView): ReconcileResult {
  const completed = COMPLETED_OUTCOMES.includes(report.entryOutcome);

  const items: DiffItem[] = completed
    ? [
        entryDiff(route, report),
        daysDiff(route, report),
        distanceDiff(route, report),
        altitudeDiff(route, report),
        crowdDiff(route, report),
      ]
    : [
        entryDiff(route, report),
        notApplicable("days", "天数", `${report.daysActual} 天`, null),
        notApplicable(
          "distance",
          "里程",
          report.distanceActualKm === null ? null : `${report.distanceActualKm} km`,
          null,
        ),
        notApplicable(
          "maxAltitude",
          "实测最高点",
          report.maxAltitudeActualM === null ? null : `${report.maxAltitudeActualM} m`,
          null,
        ),
        notApplicable("crowd", "人流量", report.crowdObserved ? CROWD_LABEL[report.crowdObserved] : null, null),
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
