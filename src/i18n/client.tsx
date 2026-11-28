"use client";

/**
 * 客户端的语言上下文
 * =================
 *
 * 服务端组件能直接从 `params.locale` 拿到语言，客户端组件拿不到 ——
 * 它们只能靠 React context。Provider 由 `src/app/[locale]/layout.tsx` 挂一次，
 * 整个树都能用。
 *
 * 这里刻意把 `locale` 而不是整份文案传下来：文案是组件自己的事（见 copy.ts），
 * context 只负责回答「现在是什么语言」。
 */

import { createContext, useContext, useMemo, type ReactNode } from "react";

import { DEFAULT_LOCALE, withLocale, type Locale } from "./config";
import { pickCopy, type CopySet, type Translator } from "./copy";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** 客户端组件里的 `t`。`set` 必须是模块级常量，否则每次渲染都会重建函数。 */
export function useCopy<S extends CopySet>(set: S): Translator {
  const locale = useLocale();
  return useMemo(() => pickCopy(locale, set), [locale, set]);
}

/**
 * 客户端组件里给站内链接加语言前缀。
 *
 *   const href = useHref();  href("/plan") → "/plan" 或 "/en/plan"
 */
export function useHref(): (path: string) => string {
  const locale = useLocale();
  return useMemo(() => (path: string) => withLocale(locale, path), [locale]);
}

/** 跨语言的数字格式（客户端版，避免在每个组件里各写一遍 Intl）。 */
export function useNumber(): (n: number, digits?: number) => string {
  const locale = useLocale();
  return useMemo(
    () => (n: number, digits?: number) =>
      new Intl.NumberFormat(locale === "zh" ? "zh-CN" : "en-US", {
        maximumFractionDigits: digits ?? 1,
        minimumFractionDigits: digits ?? 0,
      }).format(n),
    [locale],
  );
}
