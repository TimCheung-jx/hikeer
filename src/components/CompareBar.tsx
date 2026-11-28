import Link from "next/link";

import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import type { Route } from "@/lib/schema";
import { clearHref, MAX_COMPARE, toggleHref, type SearchParams } from "@/lib/urls";

/**
 * 底部对比浮条
 * ============
 *
 * 只在选了至少一条时出现。做成浮条而不是侧边固定区，
 * 是为了让屏幕在"没有对比需求"时保持干净。
 */

const COPY = copy({
  zh: {
    heading: "对比",
    remove: "从对比中移除 {name}",
    compareCta: "对比",
    pickMore: "再选 1 条",
    clearAria: "清空对比",
    clear: "清空",
  },
  en: {
    heading: "Compare",
    remove: "Remove {name} from comparison",
    compareCta: "Compare",
    pickMore: "Select 1 more",
    clearAria: "Clear comparison",
    clear: "Clear",
  },
});

interface Props {
  sp: SearchParams;
  selected: Route[];
  /** 界面文案按语言走；页面从 params.locale 取 */
  locale: Locale;
}

export function CompareBar({ sp, selected, locale }: Props) {
  const t = pickCopy(locale, COPY);
  if (selected.length === 0) return null;

  const ready = selected.length >= 2;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <div className="pointer-events-auto flex max-w-full animate-fade-in items-center gap-3 rounded-full border border-line bg-card/95 py-2 pl-3 pr-2 shadow-card-lift backdrop-blur">
        <span className="shrink-0 text-aux text-ink-faint">
          {t("heading")}{" "}
          <span className="font-mono tabular-nums text-ink-soft">{selected.length}</span>/
          {MAX_COMPARE}
        </span>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {selected.map((r) => (
            <span
              key={r.id}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-paper py-1 pl-2.5 pr-1 text-aux text-ink-soft"
            >
              {r.name}
              <Link
                href={withLocale(locale, toggleHref(sp, "compare", r.id))}
                className="rounded-full px-1 text-ink-faint transition hover:bg-line hover:text-ink"
                aria-label={t("remove", { name: r.name })}
              >
                ×
              </Link>
            </span>
          ))}
        </div>

        {ready ? (
          <Link
            href={withLocale(
              locale,
              `/compare?${new URLSearchParams(
                selected.map((r) => ["c", r.id] as [string, string]),
              ).toString()}`,
            )}
            className="shrink-0 rounded-full bg-ink px-3.5 py-1.5 text-body font-medium text-white transition hover:bg-ink/90"
          >
            {t("compareCta")}
          </Link>
        ) : (
          <span className="shrink-0 rounded-full bg-line-soft px-3.5 py-1.5 text-body text-ink-faint">
            {t("pickMore")}
          </span>
        )}

        <Link
          href={withLocale(locale, clearHref(sp, "compare"))}
          className="shrink-0 rounded-full px-2 py-1 text-aux text-ink-faint transition hover:text-ink"
          aria-label={t("clearAria")}
        >
          {t("clear")}
        </Link>
      </div>
    </div>
  );
}
