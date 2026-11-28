"use client";

/**
 * 语言切换
 * ========
 *
 * 一个两段式按钮 `中文 | English`：
 *
 * - 只做**跳转**，不刷新整个页面无关状态 —— 但必须让服务端重新渲染，
 *   所以用 `router.push` + `router.refresh`。
 * - 跳转时**保留当前路径与查询串**：用户在工作台里翻着剖面切语言，
 *   切完还应该在同一条路线的同一个位置，而不是被丢回首页。
 * - 同时写 cookie：下次从任意入口进来，中间件按记住的语言走，
 *   不会因为浏览器语言又把用户拽回去。
 *
 * 无障碍：两个按钮用 `aria-pressed` 表示当前选中，而不是只靠颜色 ——
 * 色弱用户看不出差异；屏幕阅读器也能读出「已选中」。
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

/**
 * 两种语言都用**母语写自己**（中文 / English）—— 这是语言切换的通行做法：
 * 看不懂当前界面语言的人，也能认出自己那一项。文案来自 i18n/config 的
 * LOCALE_LABEL，不要在组件里另写一份。
 */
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
    /* 记住选择：一年内所有入口都按这个语言来。 */
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;

    const { path } = splitLocale(pathname);
    const query = searchParams.toString();
    const target = withLocale(next, path) + (query ? `?${query}` : "");
    startTransition(() => {
      router.push(target);
      /* push 只换 URL；服务端组件需要 refresh 才会用新 locale 重新渲染。 */
      router.refresh();
    });
  };

  return (
    <div
      className={`inline-flex overflow-hidden rounded-full border border-line bg-card ${className ?? ""}`}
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
            className={`px-2.5 py-1 text-ann transition ${
              active
                ? "bg-brand-soft font-medium text-brand"
                : "text-ink-faint hover:text-ink-soft"
            }`}
          >
            {LOCALE_LABEL[option]}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 当前语言：从路径推比从 context 取更稳。
 *
 * 这个按钮本身要能独立工作（比如以后放进邮件模板或独立的错误页），
 * 那种场景里不一定有 `LocaleProvider` 包着。
 */
function useLocaleFromPath(): Locale {
  const pathname = usePathname() ?? "/";
  return splitLocale(pathname).locale;
}
