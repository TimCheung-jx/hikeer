import {
  VERDICT_HEX,
  VERDICT_META,
  type Availability,
  type Verdict,
} from "@/lib/availability";
import {
  CONFIDENCE_LABEL,
  CROWD_LABEL,
  hardGates,
  type Confidence,
  type CrowdLevel,
  type Route,
} from "@/lib/schema";
import { crowdDots, confidenceColor, DIFFICULTY_LABEL, difficultyColor } from "@/lib/display";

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
  return <span className="text-ink-faint/60">·</span>;
}

/* ────────────────────────  难度  ──────────────────────── */

export function DifficultyDots({ value, showLabel = true }: { value: number | null; showLabel?: boolean }) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-faint">
        <span className="inline-flex gap-[3px]">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full border border-line bg-transparent" />
          ))}
        </span>
        难度未核实
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[11px]"
      title={`难度 ${value}/5 · ${DIFFICULTY_LABEL[value] ?? ""}`}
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
      <span className="text-ink-soft">
        {DIFFICULTY_LABEL[value] ?? `难度 ${value}`}
      </span>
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
export function GateTags({ route, limit }: { route: Route; limit?: number }) {
  const gates = hardGates(route);
  if (gates.length === 0) {
    // 注意：完全没门槛和"门槛未知"是两件事
    if (route.permit.required === null && route.permit.guideRequired === null) {
      return <span className="text-[11px] text-ink-faint">门槛未核实</span>;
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
          className="inline-flex items-center gap-0.5 rounded-md bg-warn-soft px-1.5 py-0.5 text-[11px] font-medium text-warn"
        >
          <span aria-hidden>⚠</span>
          {g}
        </span>
      ))}
      {rest > 0 && <span className="text-[11px] text-ink-faint">+{rest}</span>}
    </span>
  );
}

/* ────────────────────────  人流量  ──────────────────────── */

export function CrowdDots({ level }: { level: CrowdLevel | null }) {
  const filled = crowdDots(level);

  if (filled < 0) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-faint" title="人流量未核实">
        <span className="inline-block h-2 w-2 rounded-full border border-dashed border-ink-faint" />
        人流未核实
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 text-[11px]"
      title={`人流量：${level ? CROWD_LABEL[level] : ""}`}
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
      <span className="text-ink-soft">{filled === 0 ? "无人" : (level ? CROWD_LABEL[level] : "")}</span>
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
}: {
  level: Confidence;
  needsReview: boolean;
}) {
  const color = confidenceColor(level);
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-faint">
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      可信度 {CONFIDENCE_LABEL[level]}
      {needsReview && (
        <span className="ml-0.5 text-warn" title="这条路线有字段尚未核实">
          ⚑ 待核实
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
export function Unknown({ label = "未核实" }: { label?: string }) {
  return <span className="text-ink-faint/80 italic">{label}</span>;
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
export function VerdictBand({ availability }: { availability: Availability }) {
  const meta = VERDICT_META[availability.verdict];

  const cls =
    meta.tone === "ok"
      ? "border-[#3f9142]/15 bg-ok-soft text-ok"
      : meta.tone === "advisory"
        ? "border-advisory/15 bg-advisory-soft text-advisory"
        : meta.tone === "restricted"
          ? "border-warn/15 bg-warn-soft text-warn"
          : meta.tone === "danger"
            ? "border-danger/15 bg-danger-soft text-danger"
            : "border-dashed border-line bg-paper text-ink-faint";

  return (
    <div className={`border-b px-5 py-2 ${cls}`}>
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="text-[12px]">
          {meta.icon}
        </span>
        <span className="text-[12.5px] font-semibold">{availability.headline}</span>
      </div>
      {availability.reasons[0] && (
        <p className="mt-1 line-clamp-2 text-[11px] leading-snug opacity-85">
          {availability.reasons[0]}
        </p>
      )}
    </div>
  );
}

/** 时间轴上的一天。用同一套配色，保证卡片与时间轴不会给出矛盾印象 */
export function DayCell({ verdict, title }: { verdict: Verdict; title?: string }) {
  return (
    <span
      className="block h-3 flex-1 first:rounded-l-[3px] last:rounded-r-[3px]"
      style={{ background: VERDICT_HEX[VERDICT_META[verdict].tone] }}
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
          ? "border-danger/15 bg-danger-soft text-danger"
          : "border-warn/15 bg-warn-soft text-warn"
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="text-[12px]">
          {isDanger ? "⛔" : "⚠"}
        </span>
        <span className="text-[12.5px] font-semibold">{label}</span>
      </div>
      {note && (
        <p className="mt-1 line-clamp-2 text-[11px] leading-snug opacity-85">{note}</p>
      )}
    </div>
  );
}

/** 正常开放 / 状态未核实 —— 只用一枚小标记，不抢视觉焦点 */
export function PermitStatusInline({ status, label }: { status: string; label: string | null }) {
  if (status === "open") {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-[11px] text-ink-faint"
        title="准入状态：正常开放"
      >
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok" />
        {label ?? "正常开放"}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[11px] text-ink-faint"
      title="我们没能核实到这条路线当前的准入状态"
    >
      <span className="inline-block h-2 w-2 rounded-full border border-dashed border-ink-faint" />
      状态未核实
    </span>
  );
}
