import {
  VERDICT_HEX,
  verdictMeta,
  type Availability,
  type Verdict,
} from "@/lib/availability";
import {
  confidenceLabel,
  crowdLabel,
  hardGates,
  type Confidence,
  type CrowdLevel,
  type Route,
} from "@/lib/schema";
import type { Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { crowdDots, confidenceColor, difficultyColor, difficultyLabel } from "@/lib/display";

const DIFFICULTY_COPY = copy({
  zh: { unverified: "难度未核实", title: "难度 {n}/5", fallback: "难度 {n}" },
  en: { unverified: "Difficulty unverified", title: "Difficulty {n}/5", fallback: "Difficulty {n}" },
});

/**
 * 显示原子的界面文案。数据层枚举（难度/人流量/可信度/准入状态）
 * 一律走 `@/lib/schema` 的 `*Label(value, locale)`，这里只管框架字。
 */
const COPY = copy({
  zh: {
    gatesUnverified: "门槛未核实",
    crowdTitle: "人流量：",
    crowdUnverifiedTitle: "人流量未核实",
    crowdUnverified: "人流未核实",
    crowdNone: "无人",
    confidence: "可信度",
    needsReviewTitle: "这条路线有字段尚未核实",
    needsReview: "⚑ 待核实",
    unknown: "未核实",
    permitNormalTitle: "准入状态：正常开放",
    permitNormal: "正常开放",
    permitUnknownTitle: "我们没能核实到这条路线当前的准入状态",
    permitUnknown: "状态未核实",
  },
  en: {
    gatesUnverified: "Entry requirements unverified",
    crowdTitle: "Crowd: ",
    crowdUnverifiedTitle: "Crowd level unverified",
    crowdUnverified: "Crowd unverified",
    crowdNone: "No one",
    confidence: "Confidence",
    needsReviewTitle: "Some fields for this route are unverified",
    needsReview: "⚑ Needs review",
    unknown: "Unverified",
    permitNormalTitle: "Access status: open as usual",
    permitNormal: "Open as usual",
    permitUnknownTitle: "We could not verify this route’s current access status",
    permitUnknown: "Status unverified",
  },
});

/**
 * 显示原子
 * ========
 *
 * 三个信号在卡片和详情里都要出现，而且都要遵守同一条纪律：
 * **"未知"必须看起来和"已知的坏消息"不一样。**
 *
 *  - 难度未知 → 灰点，不是红点
 *  - 人流量未知 → 空心点，不是"无人"
 *  - 可信度低 → 红，但"未核实"是另一个标记（⚑）
 */

/* ────────────────────────  分隔点  ──────────────────────── */

export function Sep() {
  return <span className="text-body text-ink-faint/60">·</span>;
}

/* ────────────────────────  难度  ──────────────────────── */

export function DifficultyDots({
  value,
  locale,
  showLabel = true,
}: {
  value: number | null;
  /** 难度名要按语言取（`difficultyLabel`），所以必须传语言进来 */
  locale: Locale;
  showLabel?: boolean;
}) {
  const t = pickCopy(locale, DIFFICULTY_COPY);

  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-ann text-ink-faint">
        <span className="inline-flex gap-[3px]">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full border border-line bg-transparent" />
          ))}
        </span>
        {t("unverified")}
      </span>
    );
  }
  const label = difficultyLabel(value, locale);
  return (
    <span
      className="inline-flex items-center gap-1.5 text-ann"
      title={`${t("title", { n: value })} · ${label ?? ""}`}
    >
      <span className="inline-flex gap-[3px]">
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: i <= value ? difficultyColor(value) : "var(--color-line)" }}
          />
        ))}
      </span>
      <span className="text-ink-soft">{label ?? t("fallback", { n: value })}</span>
    </span>
  );
}

export function DifficultyBar({ value }: { value: number | null }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-line-soft">
      <div
        className="h-full rounded-full transition-all"
        style={{
          width: value === null ? "0%" : `${(value / 5) * 100}%`,
          background: difficultyColor(value),
        }}
      />
    </div>
  );
}

/* ────────────────────────  硬门槛  ──────────────────────── */

/**
 * 硬门槛标签。这些是"能不能去"的一票否决项，所以用 ⚠ 和警示色，
 * 与普通信息标签明确区分开。
 */
export function GateTags({
  route,
  limit,
  locale,
}: {
  route: Route;
  limit?: number;
  /** 门槛标签按语言取（`hardGates` 内置了四个规则标签的译文） */
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  const gates = hardGates(route, locale);
  if (gates.length === 0) {
    // 注意：完全没门槛和"门槛未知"是两件事
    if (route.permit.required === null && route.permit.guideRequired === null) {
      return <span className="text-ann text-ink-faint">{t("gatesUnverified")}</span>;
    }
    return null;
  }
  const shown = limit ? gates.slice(0, limit) : gates;
  const rest = gates.length - shown.length;

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {shown.map((g) => (
        <span
          key={g}
          className="inline-flex items-center gap-0.5 rounded-full bg-warn-soft px-1.5 py-0.5 text-ann font-medium text-warn-ink"
        >
          <span aria-hidden>⚠</span>
          {g}
        </span>
      ))}
      {rest > 0 && <span className="text-ann text-ink-faint">+{rest}</span>}
    </span>
  );
}

/* ────────────────────────  人流量  ──────────────────────── */

export function CrowdDots({ level, locale }: { level: CrowdLevel | null; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const filled = crowdDots(level);

  if (filled < 0) {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-ann text-ink-faint"
        title={t("crowdUnverifiedTitle")}
      >
        <span className="inline-block h-2 w-2 rounded-full border border-dashed border-ink-faint" />
        {t("crowdUnverified")}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 text-ann"
      title={`${t("crowdTitle")}${level ? crowdLabel(level, locale) : ""}`}
    >
      <span className="inline-flex gap-[3px]">
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: i <= filled ? "var(--color-ink-soft)" : "var(--color-line)",
            }}
          />
        ))}
      </span>
      <span className="text-ink-soft">
        {filled === 0 ? t("crowdNone") : level ? crowdLabel(level, locale) : ""}
      </span>
    </span>
  );
}

/* ────────────────────────  可信度  ──────────────────────── */

/**
 * 可信度徽标。**永远可见，不藏进详情页** ——
 * 你要随时知道自己在看多可靠的信息。
 */
export function ConfidenceBadge({
  level,
  needsReview,
  locale,
}: {
  level: Confidence;
  needsReview: boolean;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  const color = confidenceColor(level);
  return (
    <span className="inline-flex items-center gap-1.5 text-ann text-ink-faint">
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {t("confidence")} {confidenceLabel(level, locale)}
      {needsReview && (
        <span className="ml-0.5 text-warn-ink" title={t("needsReviewTitle")}>
          {t("needsReview")}
        </span>
      )}
    </span>
  );
}

/* ────────────────────────  未知值  ──────────────────────── */

/**
 * 未知值的统一渲染。刻意不用 "—" 而用小字"未核实"，
 * 因为在信息密集的界面里一个破折号很容易被眼睛跳过。
 */
export function Unknown({ label, locale }: { label?: string; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  return <span className="text-ink-faint/80 italic">{label ?? t("unknown")}</span>;
}

/* ────────────────────────  出发日判定  ──────────────────────── */

/**
 * 判定色带
 * ========
 *
 * 五态五色，因为它们要驱动五种完全不同的行动：
 *
 *   ✓ 可以进入        绿    —— 订票就行
 *   ⚠ 可进 · 有风险    琥珀  —— 要防天气/地形
 *   ▣ 可进 · 需手续    橙    —— 要跑审批/找向导
 *   ⛔ 不可进入        红    —— 改期或换线
 *   ?  无法判断        灰虚  —— **自己去查**
 *
 * 最后一档是刻意设计成"看起来就不确定"的：虚线边、灰、问号。
 * 它绝不能长得像绿色 —— 那会让人把"我们没数据"读成"没问题"。
 */
export function VerdictBand({ availability, locale }: { availability: Availability; locale: Locale }) {
  const meta = verdictMeta(availability.verdict, locale);

  const cls =
    meta.tone === "ok"
      ? "border-ok/15 bg-ok-soft text-ok-ink"
      : meta.tone === "advisory"
        ? "border-warn/15 bg-warn-soft text-warn-ink"
        : meta.tone === "restricted"
          ? "border-advisory/15 bg-advisory-soft text-advisory-ink"
          : meta.tone === "danger"
            ? "border-danger/15 bg-danger-soft text-danger-ink"
            : "border-dashed border-line bg-paper text-ink-faint";

  return (
    <div className={`border-b px-5 py-2 ${cls}`}>
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="text-aux">
          {meta.icon}
        </span>
        <span className="text-body font-semibold">{availability.headline}</span>
      </div>
      {availability.reasons[0] && (
        <p className="mt-1 line-clamp-2 text-ann opacity-85">
          {availability.reasons[0]}
        </p>
      )}
    </div>
  );
}

/** 时间轴上的一天。用同一套配色，保证卡片与时间轴不会给出矛盾印象 */
export function DayCell({
  verdict,
  title,
  locale,
}: {
  verdict: Verdict;
  title?: string;
  /** 五态色带要跟语言无关，但取 tone 的映射函数需要语言 */
  locale: Locale;
}) {
  return (
    <span
      className="block h-3 flex-1 first:rounded-l-[2px] last:rounded-r-[2px]"
      style={{ background: VERDICT_HEX[verdictMeta(verdict, locale).tone] }}
      title={title}
    />
  );
}

/* ────────────────────────  准入状态  ──────────────────────── */


/**
 * 准入状态是「能不能去」的第一道门，所以它在卡片上是一级信号。
 *
 * 三种视觉强度，刻意不统一 —— 统一就等于没有重点：
 *
 *   danger  整条色带，卡片最顶部，红底            → 现在就是去不了
 *   warn    整条色带，琥珀底                      → 挑对月份还能去
 *   ok      只是一枚小绿点，融进其他信号里        → 正常，不需要占用注意力
 *   unknown 一枚虚线小标记「状态未核实」          → 我们不知道
 *
 * 关于 unknown：**绝不能把它渲染成"正常开放"**。
 * 把"我们不知道"显示成"没问题"，是这个产品里最危险的一类错误。
 */

export function PermitStatusBand({
  label,
  note,
  severity,
}: {
  label: string;
  note: string | null;
  severity: "warn" | "danger";
}) {
  const isDanger = severity === "danger";
  return (
    <div
      className={`border-b px-5 py-2 ${
        isDanger
          ? "border-danger/15 bg-danger-soft text-danger-ink"
          : "border-warn/15 bg-warn-soft text-warn-ink"
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="text-aux">
          {isDanger ? "⛔" : "⚠"}
        </span>
        <span className="text-body font-semibold">{label}</span>
      </div>
      {note && (
        <p className="mt-1 line-clamp-2 text-ann opacity-85">{note}</p>
      )}
    </div>
  );
}

/** 正常开放 / 状态未核实 —— 只用一枚小标记，不抢视觉焦点 */
export function PermitStatusInline({
  status,
  label,
  locale,
}: {
  status: string;
  label: string | null;
  locale: Locale;
}) {
  const t = pickCopy(locale, COPY);
  if (status === "open") {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-ann text-ink-faint"
        title={t("permitNormalTitle")}
      >
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok" />
        {label ?? t("permitNormal")}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 text-ann text-ink-faint"
      title={t("permitUnknownTitle")}
    >
      <span className="inline-block h-2 w-2 rounded-full border border-dashed border-ink-faint" />
      {t("permitUnknown")}
    </span>
  );
}
