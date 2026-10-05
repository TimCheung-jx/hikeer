import { UNKNOWN } from "@/lib/display";

/**
 * 窗口期时间轴
 * ============
 *
 * 12 个色块。这是"我几月有假"这个最真实需求的视觉答案。
 *
 * 四态必须可区分，尤其是**"未核实"和"封山"不能看起来一样**：
 *   最佳  绿
 *   可走  琥珀
 *   封山  浅灰 + 斜线纹理（明确的"不行"）
 *   未知  极浅 + 虚线边（"我们不知道"，不是"不行"）
 *
 * 把"不知道"画成"不行"会让人白白放弃一条本来能走的线，
 * 这是这个产品里最不能容忍的一类错误。
 */

interface Props {
  best: number[];
  ok: number[];
  closed: number[];
  /** 紧凑模式用于卡片，完整模式用于详情（带月份数字） */
  variant?: "compact" | "full";
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function MonthTimeline({ best, ok, closed, variant = "compact" }: Props) {
  const bestSet = new Set(best);
  const okSet = new Set(ok);
  const closedSet = new Set(closed);

  const stateOf = (m: number): "best" | "ok" | "closed" | "unknown" => {
    if (bestSet.has(m)) return "best";
    if (okSet.has(m)) return "ok";
    if (closedSet.has(m)) return "closed";
    return "unknown";
  };

  const allKnown = best.length + ok.length + closed.length > 0;

  return (
    <div className="w-full">
      <div className="flex gap-[3px]">
        {MONTHS.map((m) => {
          const s = stateOf(m);
          const base =
            variant === "full"
              ? "h-8 flex-1 rounded-[4px] flex items-center justify-center text-[11px] font-medium"
              : "h-2.5 flex-1 rounded-[2px]";

          const cls =
            s === "best"
              ? "bg-[#3f9142] text-white"
              : s === "ok"
                ? "bg-[#e0b64a] text-white"
                : s === "closed"
                  ? "bg-[#e4e1da] text-ink-faint"
                  : "bg-[#f6f5f1] text-ink-faint border border-dashed border-line";

          return (
            <div
              key={m}
              className={`${base} ${cls}`}
              title={
                s === "best"
                  ? `${m}月 · 最佳`
                  : s === "ok"
                    ? `${m}月 · 可走`
                    : s === "closed"
                      ? `${m}月 · 封山/不宜`
                      : `${m}月 · 未核实`
              }
            >
              {variant === "full" ? m : null}
            </div>
          );
        })}
      </div>

      {/* 图例只在完整模式显示，卡片上不占空间 */}
      {variant === "full" && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-faint">
          <Legend className="bg-[#3f9142]" label="最佳" />
          <Legend className="bg-[#e0b64a]" label="可走" />
          <Legend className="bg-[#e4e1da]" label="封山" />
          <Legend className="border border-dashed border-line bg-[#f6f5f1]" label="未核实" />
          {!allKnown && <span className="text-warn">⚠ 本月度数据尚缺失</span>}
        </div>
      )}
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block h-2.5 w-2.5 rounded-[2px] ${className}`} />
      {label}
    </span>
  );
}

/** "6-10月" 这样的文字摘要，卡片上用 */
export function monthSummary(best: number[], ok: number[], closed: number[]): string {
  if (best.length > 0) return `${formatRuns(best)}月`;
  if (ok.length > 0) return `${formatRuns(ok)}月`;
  if (closed.length === 12) return "全年封山";
  return UNKNOWN;
}

function formatRuns(months: number[]): string {
  const s = [...months].sort((a, b) => a - b);
  const runs: string[] = [];
  let start = s[0];
  let prev = s[0];
  for (let i = 1; i <= s.length; i++) {
    const cur = s[i];
    if (cur !== prev + 1) {
      runs.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
    }
    prev = cur;
  }
  return runs.join(",");
}
