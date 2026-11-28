import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";
import { withLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";

/**
 * 联系方式
 * ========
 *
 * 给人一个「发现问题之后能立刻做什么」的出口。
 *
 * 为什么不做表单：表单要后端、要防刷、要存数据库，还多一道「填完不知道有没有发出去」。
 * 这个站的核心价值是**出处可核对**，反馈渠道也该是同一个标准 ——
 * 邮箱与主页都是真实可达的，发出去就在对方收件箱里，不需要经过我这一层存储。
 *
 * 三个渠道有分工，不是并列摆着好看：
 *   - 邮箱：数据错误、准入判定有误 → 需要说明细节，只有邮件能承载
 *   - 网站：看其他项目 → timcheung.cn
 *   - GitHub：想直接看代码或提 issue → 个人主页
 */

export const dynamic = "force-dynamic";

/* 页面级 metadata（标题/描述 + hreflang）。中英两份写在一起，漏一个键会编译报错。 */
const META = copy({
  zh: {
    title: "联系方式 · hikeer",
    description:
      "发现 hikeer 的数据错误、页面问题，或想加一条路线——邮件、网站、GitHub 三个渠道。",
  },
  en: {
    title: "Contact · hikeer",
    description:
      "Spotted a data error or a broken page on hikeer, or want a route added? Email, website and GitHub — three ways to reach me.",
  },
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = await pageLocale(params);
  const zh = pickCopy("zh", META);
  const en = pickCopy("en", META);
  return pageMetadata({
    locale,
    path: "/contact",
    title: { zh: zh("title"), en: en("title") },
    description: { zh: zh("description"), en: en("description") },
  });
}

const COPY = copy({
  zh: {
    title: "联系方式",
    introA: "hikeer 是一个人做的，所以没有客服系统、没有工单号。",
    introB: "数据写错、页面出问题、想让我加一条线，直接写邮件就行",
    introC: " —— 每封信我都会看。",
    note1:
      "这个项目的立身之本是「每条信息都能追溯到出处」。所以被指出错误不是负担，是它变好的唯一方式。",
    note2:
      "尤其是准入状态：如果你正好在当地、或看到了比我更新的公告，请一定告诉我。",
    openLabel: "打开 →",
    labelEmail: "邮箱",
    hintEmail: "最可靠。数据写错了、准入判定和官方公告对不上、页面有 bug —— 都发这里。",
    labelSite: "网站",
    hintSite: "我的个人主页，其他在做的东西都放在那边。",
    labelGithub: "GitHub",
    hintGithub:
      "我的主页。项目代码目前是私有仓库，所以看代码可能要等到它公开；急事直接发邮件更快。",
    includeTitle: "反馈数据错误时，顺手带上这三样",
    include1: "哪条路线（页面上的名字或链接就行）",
    include2: "哪个字段不对，你看到的原值是什么",
    include3: "你手上的依据：官方公告链接、现场照片、或你亲自走的时间",
    includeNote:
      "有出处链接的话我会优先处理 —— 这个站判断「改不改」的标准不是我更相信谁，而是谁的依据更硬。",
    footerA: "想先了解这个项目为什么存在、按什么规矩做，可以看",
    footerLink: "关于 hikeer",
    footerB: "。",
  },
  en: {
    title: "Contact · hikeer",
    introA: "hikeer is made by one person, so there is no support desk and no ticket number.",
    introB: "If data is wrong, a page is broken, or you want a route added, just send an email",
    introC: " — I read every one.",
    note1:
      "This project stands on one promise: every piece of information can be traced to a source. Being corrected is therefore not a burden but the only way it gets better.",
    note2:
      "Access status especially: if you are on the ground, or have seen a notice newer than mine, please tell me.",
    openLabel: "Open →",
    labelEmail: "Email",
    hintEmail:
      "The most reliable channel. Wrong data, a verdict that disagrees with an official notice, a bug on the page — send it here.",
    labelSite: "Website",
    hintSite: "My personal site; everything else I am building lives over there.",
    labelGithub: "GitHub",
    hintGithub:
      "My GitHub profile. The code is a private repo for now, so reading it may have to wait until it opens; for anything urgent, email is faster.",
    includeTitle: "When reporting an error, bring these three things",
    include1: "Which route (the name or link on the page is enough)",
    include2: "Which field is wrong, and what value you are seeing",
    include3:
      "What backs it up: an official notice link, on-site photos, or when you walked it yourself",
    includeNote:
      "If there is a source link I will deal with it first — the standard this site uses to decide whether to change something is not who I trust more, but whose evidence is stronger.",
    footerA: "To understand why this project exists and how it works, see",
    footerLink: "About hikeer",
    footerB: ".",
  },
});

const CHANNELS = [
  {
    kind: "email" as const,
    label: "labelEmail",
    value: "timcheung@muse.ai",
    href: "mailto:timcheung@muse.ai",
    hint: "hintEmail",
  },
  {
    kind: "site" as const,
    label: "labelSite",
    value: "timcheung.cn",
    href: "https://timcheung.cn",
    hint: "hintSite",
  },
  {
    kind: "github" as const,
    label: "labelGithub",
    value: "github.com/TimCheung-jx",
    href: "https://github.com/TimCheung-jx",
    hint: "hintGithub",
  },
] as const;

/** 反馈数据错误时，这几样东西能让定位快十倍。写出来是为了让读者一次发对，少来回一轮。 */
const INCLUDE_KEYS = ["include1", "include2", "include3"] as const;

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = await pageLocale(params);
  const t = pickCopy(locale, COPY);
  const routeCount = getAllRoutes().length;

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <SiteHeader routeCount={routeCount} />

      <main className="mx-auto w-full max-w-[720px] flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-aux font-semibold tracking-[0.14em] text-brand uppercase">
          Contact
        </p>
        <h1 className="mt-3 text-title font-bold tracking-tight text-ink">{t("title")}</h1>

        <p className="mt-5 text-body text-ink-soft">
          {t("introA")}
          <span className="text-ink">{t("introB")}</span>
          {t("introC")}
        </p>
        <p className="mt-3 text-body text-ink-faint">
          {t("note1")}
          {t("note2")}
        </p>

        <section className="mt-10 space-y-3">
          {CHANNELS.map((c) => (
            <a
              key={c.kind}
              href={c.href}
              target={c.kind === "email" ? undefined : "_blank"}
              rel={c.kind === "email" ? undefined : "noreferrer"}
              className="group block rounded-lg border border-line bg-card p-5 transition hover:border-brand/40 hover:shadow-card"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-aux font-semibold tracking-[0.1em] text-ink-faint uppercase">
                  {t(c.label)}
                </span>
                <span className="text-ann text-brand opacity-0 transition group-hover:opacity-100">
                  {t("openLabel")}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-sub break-all text-ink transition group-hover:text-brand">
                {c.value}
              </p>
              <p className="mt-2 text-aux text-ink-faint">{t(c.hint)}</p>
            </a>
          ))}
        </section>

        <section className="mt-10 rounded-lg border border-line bg-card p-5">
          <h2 className="text-sub font-semibold text-ink">{t("includeTitle")}</h2>
          <ul className="mt-3 space-y-2">
            {INCLUDE_KEYS.map((w, i) => (
              <li key={w} className="flex gap-2.5 text-body text-ink-soft">
                <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-brand/10 text-ann font-semibold text-brand">
                  {i + 1}
                </span>
                <span>{t(w)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-aux text-ink-faint">{t("includeNote")}</p>
        </section>

        <p className="mt-10 text-aux text-ink-faint">
          {t("footerA")}{" "}
          <Link
            href={withLocale(locale, "/about")}
            className="font-medium text-brand underline-offset-4 hover:underline"
          >
            {t("footerLink")}
          </Link>
          {t("footerB")}
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
