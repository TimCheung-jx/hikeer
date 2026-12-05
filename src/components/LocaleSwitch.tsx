"use client";

/**
 * 语言切换（分段胶囊控件）
 * ======================
 *
 * 切换语言时保留当前路径与查询串并写入 cookie。
 */

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import {
  LOCALES,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_LABEL,
  splitLocale,
  withLocale,
  type Locale,
} from "@/i18n/config";

import { copy } from "@/i18n/copy";
import { useCopy } from "@/i18n/client";

const COPY = copy({
  zh: { group: "切换语言" },
  en: { group: "Switch language" },
});

export function LocaleSwitch({ className }: { className?: string }) {
  const t = useCopy(COPY);
  const locale = useLocaleFromPath();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const switchTo = (next: Locale) => {
    if (next === locale || pending) return;
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;

    const { path } = splitLocale(pathname);
    const query = searchParams.toString();
    const target = withLocale(next, path) + (query ? `?${query}` : "");
    startTransition(() => {
      router.push(target);
      router.refresh();
    });
  };

  return (
    <div
      className={`inline-flex items-center rounded-full border border-line bg-paper-deep/90 p-0.5 ${className ?? ""}`}
      role="group"
      aria-label={t("group")}
    >
      {LOCALES.map((option) => {
        const active = option === locale;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            aria-label={LOCALE_LABEL[option]}
            title={LOCALE_LABEL[option]}
            onClick={() => switchTo(option)}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-ann font-medium transition-all duration-200 ${
              active
                ? "bg-obsidian text-card shadow-card"
                : "text-ink-faint hover:text-ink"
            }`}
          >
            {LOCALE_LABEL[option]}
          </button>
        );
      })}
    </div>
  );
}

function useLocaleFromPath(): Locale {
  const pathname = usePathname() ?? "/";
  return splitLocale(pathname).locale;
}
