import type { ReactNode } from "react";

import { ArrowRightIcon, SearchIcon } from "@/components/Icons";
import { SearchAutofocus } from "@/components/SearchAutofocus";
import { withLocale, type Locale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

/**
 * 统一搜索容器 v3.1（桌面 + 移动统一单行浮岛）
 * ============================================
 *
 * 移动端收成单行紧凑浮岛（左侧图标 + 输入框 + 右侧路标橙圆钮），
 * 省去多行占位与重复标签，把首屏空间留给山野实景画廊。
 */

const COPY = copy({
  zh: {
    formLabel: "搜索徒步路线",
    where: "目的地 / 路线名",
    placeholder: "搜索路线或地区，如环勃朗峰、雨崩…",
    submit: "查询路线",
    submitShort: "查询",
  },
  en: {
    formLabel: "Search hiking routes",
    where: "Destination or trail",
    placeholder: "Trail or region, e.g. Mont Blanc, Yubeng…",
    submit: "Search trails",
    submitShort: "Search",
  },
});

interface Props {
  defaultQuery?: string;
  preserved?: Record<string, string | string[] | undefined>;
  extra?: ReactNode;
  locale: Locale;
}

export function OmniSearch({ defaultQuery = "", preserved = {}, extra, locale }: Props) {
  const t = pickCopy(locale, COPY);

  return (
    <form
      action={withLocale(locale, "/")}
      method="get"
      className="w-full"
      role="search"
      aria-label={t("formLabel")}
    >
      <SearchAutofocus />
      {Object.entries(preserved)
        .filter(([k]) => k !== "q" && k !== "start" && k !== "open" && k !== "browse")
        .flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v])
            .filter((x): x is string => typeof x === "string" && x !== "")
            .map((x, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={x} />),
        )}

      <div className="flex items-center gap-2 overflow-hidden rounded-full border border-line bg-card p-1.5 pl-2.5 shadow-float transition-all duration-300 focus-within:border-brand/45 focus-within:ring-4 focus-within:ring-brand/10 sm:p-2 sm:pl-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 py-0.5 sm:gap-3.5 sm:py-1.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand sm:size-10">
            <SearchIcon className="size-4" />
          </span>
          <label className="min-w-0 flex-1 text-left">
            <span className="mb-0.5 hidden font-mono text-ann font-medium uppercase tracking-wider text-ink-faint sm:block">
              {t("where")}
            </span>
            <input
              type="search"
              name="q"
              defaultValue={defaultQuery}
              placeholder={t("placeholder")}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="w-full bg-transparent text-body font-medium text-ink placeholder:font-normal placeholder:text-ink-faint/75 focus:outline-none sm:text-sub"
            />
          </label>
        </div>

        {extra}

        <div className="shrink-0 sm:pl-1">
          <button
            type="submit"
            aria-label={t("submit")}
            className="group inline-flex size-10 cursor-pointer items-center justify-center rounded-full bg-blaze text-card shadow-card transition-all duration-200 hover:bg-brand active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:h-12 sm:w-auto sm:gap-3 sm:bg-obsidian sm:py-2 sm:pl-6 sm:pr-2 sm:text-body sm:font-semibold"
          >
            <span className="hidden sm:inline">{t("submit")}</span>
            <span className="btn-arrow-cap inline-flex size-8 items-center justify-center rounded-full sm:bg-blaze sm:text-card">
              <ArrowRightIcon className="size-4" />
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}
