import Link from "next/link";

import type { Route } from "@/lib/schema";
import { clearHref, MAX_COMPARE, toggleHref, type SearchParams } from "@/lib/urls";

/**
 * 底部对比浮条
 * ============
 *
 * 只在选了至少一条时出现。做成浮条而不是侧边固定区，
 * 是为了让屏幕在"没有对比需求"时保持干净。
 */

interface Props {
  sp: SearchParams;
  selected: Route[];
}

export function CompareBar({ sp, selected }: Props) {
  if (selected.length === 0) return null;

  const ready = selected.length >= 2;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <div className="pointer-events-auto flex max-w-full animate-fade-in items-center gap-3 rounded-full border border-line bg-card/95 py-2 pl-3 pr-2 shadow-[0_8px_32px_-10px_rgba(28,28,26,0.3)] backdrop-blur">
        <span className="shrink-0 text-[12px] text-ink-faint">
          对比 <span className="font-mono tabular-nums text-ink-soft">{selected.length}</span>/
          {MAX_COMPARE}
        </span>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {selected.map((r) => (
            <span
              key={r.id}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-paper py-1 pl-2.5 pr-1 text-[12px] text-ink-soft"
            >
              {r.name}
              <Link
                href={toggleHref(sp, "compare", r.id)}
                className="rounded-full px-1 text-ink-faint transition hover:bg-line hover:text-ink"
                aria-label={`从对比中移除 ${r.name}`}
              >
                ×
              </Link>
            </span>
          ))}
        </div>

        {ready ? (
          <Link
            href={`/compare?${new URLSearchParams(
              selected.map((r) => ["c", r.id] as [string, string]),
            ).toString()}`}
            className="shrink-0 rounded-full bg-ink px-3.5 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-ink/90"
          >
            对比
          </Link>
        ) : (
          <span className="shrink-0 rounded-full bg-line-soft px-3.5 py-1.5 text-[12.5px] text-ink-faint">
            再选 1 条
          </span>
        )}

        <Link
          href={clearHref(sp, "compare")}
          className="shrink-0 rounded-full px-2 py-1 text-[12px] text-ink-faint transition hover:text-ink"
          aria-label="清空对比"
        >
          清空
        </Link>
      </div>
    </div>
  );
}
