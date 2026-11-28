import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { DEFAULT_LOCALE, withLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";

/**
 * 404。
 *
 * `not-found.tsx` 在 `[locale]` 段里，但 Next 不允许在 not-found 里读 `params` ——
 * 拿不到语言。所以这里固定中英并排显示：404 是极少数页面，双语并列
 * 比「猜错语言再让用户自己切」更省事。
 */

const COPY = copy({
  zh: {
    title: "这条路线不存在",
    body: "可能是链接过期，或者路线已经下线。回路线库看看？",
    back: "回路线库",
  },
  en: {
    title: "This route doesn't exist",
    body: "The link may be stale, or the route was taken down. Browse the library instead?",
    back: "Browse routes",
  },
});

export default function NotFound() {
  const zh = pickCopy("zh", COPY);
  const en = pickCopy("en", COPY);

  return (
    <>
      <SiteHeader routeCount={0} />
      <main className="mx-auto flex max-w-[720px] flex-col gap-6 px-5 py-20 sm:px-8">
        <div>
          <p className="font-mono text-ann uppercase tracking-wide text-ink-faint">404</p>
          <h1 className="mt-2 text-title font-semibold tracking-tight text-ink">{zh("title")}</h1>
          <p className="mt-2 text-body text-ink-soft">{zh("body")}</p>
          <Link
            href={withLocale(DEFAULT_LOCALE, "/?browse=1")}
            className="mt-4 inline-flex rounded-md border border-line bg-card px-3 py-1.5 text-body font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
          >
            {zh("back")}
          </Link>
        </div>
        <div className="border-t border-line pt-6">
          <h2 className="text-sub font-semibold text-ink">{en("title")}</h2>
          <p className="mt-1.5 text-body text-ink-soft">{en("body")}</p>
          <Link
            href={withLocale("en", "/?browse=1")}
            className="mt-3 inline-flex rounded-md border border-line bg-card px-3 py-1.5 text-body font-medium text-ink-soft transition hover:border-brand/40 hover:text-brand"
          >
            {en("back")}
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
