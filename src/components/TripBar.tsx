import Link from "next/link";

import { addDays, todayISO } from "@/lib/availability";
import { MAX_TRIP_DAYS, setSpanHref, setStartHref, type SearchParams } from "@/lib/urls";

/**
 * 出发日工具条
 * ============
 *
 * 这是「我 X 月 X 日出发、走 N 天，这条线能不能进」的入口。
 *
 * 设计取舍：
 *
 * ① **用原生 `<input type="date">`，不自己做日历组件。**
 *    移动端会唤起系统日期选择器，桌面端也够用；自己写一个只会更差。
 *
 * ② **用 form GET 提交，不做即时联动。**
 *    日期选择器在选的过程中会连续触发 change，即时联动会导致
 *    "选到一半就按半截日期重算"的闪烁。让它提交一次，结果更可控。
 *    其余筛选（chip）依然是即时收敛的 —— 两者交互性质不同。
 *
 * ③ **预设有意义，而不是"昨天/今天/明天"。**
 *    徒步是提前几周规划的事，"本周末""一个月后"才是有用的锚点。
 */

interface Props {
  sp: SearchParams;
  startISO: string | null;
  span: number | null;
  /** 判定结果统计，仅在设置了出发日时显示 */
  summary?: { walkable: number; restricted: number; blocked: number; unknown: number; total: number };
}

/** 下一个周六。今天就是周六则返回今天 */
function nextSaturday(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0=周日
  const delta = dow === 6 ? 0 : (6 - dow + 7) % 7;
  return addDays(iso, delta);
}

export function TripBar({ sp, startISO, span, summary }: Props) {
  const today = todayISO();
  const presets =
    startISO === null
      ? [
          { label: "本周末", value: nextSaturday(today) },
          { label: "两周后", value: addDays(today, 14) },
          { label: "一个月后", value: addDays(today, 30) },
        ]
      : [];

  return (
    <div className="rounded-xl border border-line bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <form action="/" method="get" className="flex flex-wrap items-center gap-2">
          {/* 保留其余筛选条件 */}
          {Object.entries(sp)
            .filter(([k]) => k !== "start" && k !== "span" && k !== "open")
            .flatMap(([key, value]) => {
              const values = Array.isArray(value) ? value : [value];
              return values
                .filter((v): v is string => typeof v === "string" && v !== "")
                .map((v, i) => <input key={`${key}-${i}`} type="hidden" name={key} value={v} />);
            })}

          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-soft">
            <span className="shrink-0">我的出发日</span>
            <input
              type="date"
              name="start"
              defaultValue={startISO ?? ""}
              className="rounded-lg border border-line bg-paper px-2 py-1 font-mono text-[12.5px] tabular-nums text-ink focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/12"
            />
          </label>

          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-soft">
            <span className="shrink-0">走</span>
            <input
              type="number"
              name="span"
              min={1}
              max={MAX_TRIP_DAYS}
              defaultValue={span ?? ""}
              placeholder="按线路"
              className="w-[68px] rounded-lg border border-line bg-paper px-2 py-1 font-mono text-[12.5px] tabular-nums text-ink placeholder:text-ink-faint/70 focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/12"
            />
            <span className="shrink-0">天</span>
          </label>

          <button
            type="submit"
            className="rounded-lg bg-ink px-3 py-1 text-[12.5px] font-medium text-white transition hover:bg-ink/90"
          >
            判定
          </button>
        </form>

        {presets.map((p) => (
          <Link
            key={p.label}
            href={setStartHref(sp, p.value)}
            className="rounded-full border border-line px-2.5 py-1 text-[12px] text-ink-soft transition hover:border-ink-faint/40 hover:text-ink"
          >
            {p.label}
          </Link>
        ))}

        {startISO !== null && (
          <Link
            href={setStartHref(sp, null)}
            className="rounded-full px-2.5 py-1 text-[12px] text-ink-faint transition hover:text-ink"
          >
            清除出发日
          </Link>
        )}

        {summary && (
          <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
            <span className="text-ink-faint">按你的日期判定：</span>
            <Chip n={summary.walkable} label="可进" color="#3f9142" />
            <Chip n={summary.restricted} label="需手续" color="#c2620a" />
            <Chip n={summary.blocked} label="不可进" color="#b3261e" />
            <Chip n={summary.unknown} label="无法判断" color="#c9c6be" />
          </div>
        )}
      </div>

      {startISO === null && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-faint">
          填一个出发日，就能按<b className="font-medium text-ink-soft">具体日期</b>判定每条线能不能进 ——
          月份粒度说不清「11 月 1 日封山，10 月 28 日还能不能走」这种事。
        </p>
      )}
    </div>
  );
}

function Chip({ n, label, color }: { n: number; label: string; color: string }) {
  if (n === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 text-ink-soft">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      {label} <span className="font-mono tabular-nums">{n}</span>
    </span>
  );
}
