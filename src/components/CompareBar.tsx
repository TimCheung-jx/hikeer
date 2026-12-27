import Link from "next/link";

import { ArrowRightIcon, CloseIcon, CompareIcon } from "@/components/Icons";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import type { Route } from "@/lib/schema";
import { clearHref, MAX_COMPARE, toggleHref, toSearchParams, type SearchParams } from "@/lib/urls";

const COPY = copy({
  zh: {
    heading: "路线对比",
    remove: "从对比中移除 {name}",
    compareCta: "开始对比",
    pickMore: "再选 1 条",
    clearAria: "清空对比",
    clear: "清空",
  },
  en: {
    heading: "Compare",
    remove: "Remove {name} from comparison",
    compareCta: "Compare now",
    pickMore: "Select 1 more",
    clearAria: "Clear comparison",
    clear: "Clear",
  },
});

interface Props {
  sp: SearchParams;
  selected: Route[];
  locale: Locale;
}

export function CompareBar({ sp, selected, locale }: Props) {
  const t = pickCopy(locale, COPY);
  if (selected.length === 0) return null;

  const ready = selected.length >= 2;
  const query = toSearchParams(sp);
  query.delete("compare");
  query.delete("c");
  for (const route of selected) query.append("c", route.id);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
      <div className="glass-dark pointer-events-auto flex max-w-full animate-fade-in items-center gap-3 rounded-full border border-card/20 py-2 pl-4 pr-2 text-card shadow-vault">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-aux text-card/70">
          <CompareIcon className="size-3.5 text-sage" />
          <span>{t("heading")}</span>
          <span className="font-mono font-semibold tabular-nums text-card">
            {selected.length}
          </span>
          <span className="text-card/40">/{MAX_COMPARE}</span>
        </span>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {selected.map((r) => (
            <span
              key={r.id}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-card/15 bg-card/10 py-1 pl-2.5 pr-1 text-aux text-card"
            >
              <span className="max-w-[140px] truncate">{r.name}</span>
              <Link
                href={withLocale(locale, toggleHref(sp, "compare", r.id))}
                className="inline-flex size-5 items-center justify-center rounded-full text-card/70 transition hover:bg-card/20 hover:text-card"
                aria-label={t("remove", { name: r.name })}
              >
                <CloseIcon className="size-3" />
              </Link>
            </span>
          ))}
        </div>

        {ready ? (
          <Link
            href={withLocale(locale, `/compare?${query}`)}
            className="group inline-flex shrink-0 items-center gap-1.5 rounded-full bg-blaze py-1.5 pl-4 pr-2.5 text-body font-semibold text-card shadow-card transition hover:bg-brand"
          >
            <span>{t("compareCta")}</span>
            <ArrowRightIcon className="btn-arrow-cap size-3.5" />
          </Link>
        ) : (
          <span className="shrink-0 rounded-full bg-card/10 px-3.5 py-1.5 text-aux text-card/60">
            {t("pickMore")}
          </span>
        )}

        <Link
          href={withLocale(locale, clearHref(sp, "compare"))}
          className="shrink-0 rounded-full px-2.5 py-1 text-aux text-card/65 transition hover:text-card"
          aria-label={t("clearAria")}
        >
          {t("clear")}
        </Link>
      </div>
    </div>
  );
}
