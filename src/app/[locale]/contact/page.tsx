import type { Metadata } from "next";
import Link from "next/link";

import { ArrowUpRightIcon, VerifiedBadgeIcon } from "@/components/Icons";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";
import { withLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";

export const dynamic = "force-dynamic";

const META = copy({
  zh: {
    title: "联系方式 · hikeer",
    description:
      "路线数据纠错、准入状态更新或新路线建议——可通过邮件、个人主页或 GitHub 直接联系 hikeer。",
  },
  en: {
    title: "Contact · hikeer",
    description:
      "Data corrections, updated trail notices, or new route suggestions — reach hikeer directly by email, website, or GitHub.",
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
    eyebrow: "联系我们 · CONTACT",
    title: "联系方式",
    lead: "每一封来信，都是让这份路书更可靠的一步。",
    introA: "hikeer 由独立开发者维护，没有繁琐的工单流转，也没有自动回复的客服墙。",
    introB: "无论是路线数据纠错、页面异常，还是希望收录某条心仪的山路，直接来信即可",
    introC: "——每一封邮件我都会认真阅读。",
    note1:
      "这份路书最珍视的，是每一条结论都有据可查；因此，你的指正从来不是打扰，而是让它持续精进的最好方式。",
    note2:
      "特别是各地的实时准入动态——如果你刚刚走完某条线，或看到了比站内更新的官方通告，非常欢迎告诉我。",
    openLabel: "前往",
    labelEmail: "电子邮箱",
    hintEmail:
      "最直接、也最推荐的渠道。数据出入、准入状态变动、页面问题或新路线建议，发到这里最稳妥。",
    labelSite: "个人主页",
    hintSite: "我的个人网站，记录着日常思考与正在打磨的其他独立项目。",
    labelGithub: "GitHub",
    hintGithub:
      "项目已开源（代码 Apache-2.0，数据 CC BY 4.0）。欢迎查阅源码、提交 Issue 或参与改进；若涉及紧急封山纠错，直接发邮件会更快收到回复。",
    includeTitle: "反馈数据纠错时，附带这三项会事半功倍",
    include1: "涉及哪条路线（告知路线名称，或直接附上页面链接即可）",
    include2: "哪项信息有出入，以及页面当前显示的内容",
    include3: "可供核验的依据：最新官方公告链接、现场照片，或你的实际到访日期",
    includeNote:
      "附带官方出处链接的反馈会优先核实与更新——决定是否修订的唯一标尺，不是主观判断，而是哪份依据更确凿、更及时。",
    footerA: "若想进一步了解这个项目的初衷与数据准则，欢迎阅读",
    footerLink: "关于 hikeer",
    footerB: "。",
  },
  en: {
    eyebrow: "CONTACT",
    title: "Get in touch",
    lead: "Every note helps keep this guidebook accurate and honest.",
    introA:
      "hikeer is built and maintained independently—no ticket queues, no automated support desks. ",
    introB:
      "If you spot a data error, run into a bug, or want to suggest a new trail, just drop me an email",
    introC: "—I read every note personally.",
    note1:
      "Everything here rests on verifiable sources, so corrections are never an inconvenience—they are how this guidebook stays trustworthy. ",
    note2:
      "Access conditions matter most of all: if you've just come off a trail or seen a fresher official notice than what's listed here, I'd genuinely love to hear from you.",
    openLabel: "Open",
    labelEmail: "Email",
    hintEmail:
      "The quickest and most reliable way to reach me—for data corrections, updated park notices, site bugs, or new trail requests.",
    labelSite: "Website",
    hintSite: "My personal home on the web, where I share notes and other independent projects.",
    labelGithub: "GitHub",
    hintGithub:
      "hikeer is open source (Apache-2.0 code, CC BY 4.0 data). Feel free to inspect the repository, open an issue, or contribute—though email is still fastest for urgent trail closure updates.",
    includeTitle: "Three details that speed up a correction",
    include1: "The trail in question (its name or a direct link to the route page)",
    include2: "Which field looks off, and what the page currently shows",
    include3:
      "Supporting evidence: a link to the official notice, on-site photos, or the dates you hiked it",
    includeNote:
      "Reports with an official source link go straight to the top of the queue—updates here follow the strongest, freshest evidence.",
    footerA: "Curious about the story and editorial principles behind the site? Read",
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

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-10 sm:px-8 sm:py-16">
        <div className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1 font-mono text-ann font-medium uppercase tracking-wider text-ink-soft shadow-card">
          <span className="h-1.5 w-1.5 rounded-full bg-blaze" aria-hidden />
          <span>{t("eyebrow")}</span>
        </div>

        <h1 className="mt-4 font-display text-display font-normal tracking-tight text-ink">
          {t("title")}
        </h1>
        <p className="mt-2 font-display text-h italic text-brand">{t("lead")}</p>

        <div className="mt-6 space-y-3 text-sub leading-relaxed text-ink-soft">
          <p>
            {t("introA")}
            <strong className="font-medium text-ink">{t("introB")}</strong>
            {t("introC")}
          </p>
          <p className="text-body leading-relaxed text-ink-faint">
            {t("note1")}
            {t("note2")}
          </p>
        </div>

        <section className="mt-10 space-y-3.5">
          {CHANNELS.map((c) => (
            <a
              key={c.kind}
              href={c.href}
              target={c.kind === "email" ? undefined : "_blank"}
              rel={c.kind === "email" ? undefined : "noreferrer"}
              className="card-lift group block rounded-stage border border-line bg-card p-5 shadow-card hover:border-brand/40 sm:p-6"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-ann font-semibold uppercase tracking-widest text-ink-faint">
                  {t(c.label)}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-ann font-semibold text-brand opacity-85 transition group-hover:bg-obsidian group-hover:text-card group-hover:opacity-100">
                  <span>{t("openLabel")}</span>
                  <ArrowUpRightIcon className="btn-arrow-cap size-3" />
                </span>
              </div>
              <p className="mt-2 break-all font-mono text-h font-semibold text-ink transition group-hover:text-brand">
                {c.value}
              </p>
              <p className="mt-2 text-body leading-relaxed text-ink-soft">{t(c.hint)}</p>
            </a>
          ))}
        </section>

        <section className="aurora-ok mt-10 rounded-stage border border-line p-6 shadow-card">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-8 items-center justify-center rounded-full bg-ok-soft text-ok-ink">
              <VerifiedBadgeIcon className="size-4" />
            </span>
            <h2 className="text-sub font-semibold tracking-tight text-ink">
              {t("includeTitle")}
            </h2>
          </div>
          <ul className="mt-4 space-y-2.5">
            {INCLUDE_KEYS.map((w, i) => (
              <li key={w} className="flex items-start gap-3 text-body leading-relaxed text-ink-soft">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-obsidian font-mono text-ann font-semibold text-card">
                  {i + 1}
                </span>
                <span>{t(w)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t border-line-soft pt-3.5 text-aux leading-relaxed text-ink-faint">
            {t("includeNote")}
          </p>
        </section>

        <p className="mt-10 text-aux leading-relaxed text-ink-faint">
          {t("footerA")}{" "}
          <Link
            href={withLocale(locale, "/about")}
            className="inline-flex items-center gap-0.5 font-semibold text-brand underline decoration-brand/30 underline-offset-4 transition hover:decoration-brand"
          >
            <span>{t("footerLink")}</span>
            <ArrowUpRightIcon className="size-3" />
          </Link>
          {t("footerB")}
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
