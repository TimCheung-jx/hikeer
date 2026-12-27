"use client";

import { useState } from "react";
import Link from "next/link";

import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import type { Facets } from "@/lib/facets";
import { REGION_GROUPS, regionGroupLabel, type RegionGroup } from "@/lib/schema";
import { clearHref, toggleHref, type SearchParams } from "@/lib/urls";

const COPY = copy({
  zh: { regionAria: "地区", all: "全部地区", more: "更多地区", less: "收起地区" },
  en: { regionAria: "Region", all: "All regions", more: "More regions", less: "Show less" },
});

interface Props {
  sp: SearchParams;
  facets: Facets;
  locale: Locale;
}

export function RegionPills({ sp, facets, locale }: Props) {
  const t = pickCopy(locale, COPY);
  const [expanded, setExpanded] = useState(false);
  const raw = sp.region;
  const active = new Set(raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]);
  const isAll = active.size === 0;

  return (
    <nav className="flex flex-wrap items-center gap-1.5" aria-label={t("regionAria")}>
      <Link
        href={withLocale(locale, clearHref(sp, "region"))}
        className={pill(isAll)}
        aria-current={isAll ? "page" : undefined}
      >
        {t("all")}
        <Count n={facets.total} active={isAll} />
      </Link>

      {REGION_GROUPS.some((r) => !active.has(r) && facets.regions[r] > 0) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="order-1 ml-auto min-h-8 px-1 text-aux font-medium text-brand sm:hidden"
        >
          {expanded ? t("less") : t("more")} <span aria-hidden>{expanded ? "⌃" : "⌄"}</span>
        </button>
      )}

      {REGION_GROUPS.map((r) => {
        const on = active.has(r);
        const n = facets.regions[r as RegionGroup] ?? 0;
        if (n === 0 && !on) return null;

        return (
          <Link
            key={r}
            href={withLocale(locale, toggleHref(sp, "region", r))}
            className={`${pill(on)} ${on ? "" : expanded ? "order-2 sm:order-none" : "max-sm:hidden"}`}
            aria-pressed={on}
          >
            {regionGroupLabel(r as RegionGroup, locale)}
            <Count n={n} active={on} />
          </Link>
        );
      })}
    </nav>
  );
}

function pill(on: boolean, disabled = false): string {
  const base =
    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-aux font-medium transition-all duration-150 select-none";
  if (disabled) return `${base} cursor-not-allowed text-ink-faint/50`;
  if (on) return `${base} bg-obsidian text-card shadow-card`;
  return `${base} bg-paper text-ink-soft hover:bg-brand-soft hover:text-brand`;
}

function Count({ n, active }: { n: number; active: boolean }) {
  return (
    <span
      className={`font-mono text-ann tabular-nums ${active ? "text-sage" : "text-ink-faint"}`}
    >
      {n}
    </span>
  );
}
