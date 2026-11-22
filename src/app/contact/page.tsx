import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";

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

export const metadata: Metadata = {
  title: "联系方式 · hikeer",
  description:
    "发现 hikeer 的数据错误、页面问题，或想加一条路线——邮件、网站、GitHub 三个渠道。",
};

export const dynamic = "force-dynamic";

const CHANNELS = [
  {
    kind: "email" as const,
    label: "邮箱",
    value: "timailab@proton.me",
    href: "mailto:timailab@proton.me",
    hint: "最可靠。数据写错了、准入判定和官方公告对不上、页面有 bug —— 都发这里。",
  },
  {
    kind: "site" as const,
    label: "网站",
    value: "timcheung.cn",
    href: "https://timcheung.cn",
    hint: "我的个人主页，其他在做的东西都放在那边。",
  },
  {
    kind: "github" as const,
    label: "GitHub",
    value: "github.com/TimCheung-jx",
    href: "https://github.com/TimCheung-jx",
    hint: "我的主页。项目代码目前是私有仓库，所以看代码可能要等到它公开；急事直接发邮件更快。",
  },
];

/** 反馈数据错误时，这几样东西能让定位快十倍。写出来是为了让读者一次发对，少来回一轮。 */
const WHAT_TO_INCLUDE = [
  "哪条路线（页面上的名字或链接就行）",
  "哪个字段不对，你看到的原值是什么",
  "你手上的依据：官方公告链接、现场照片、或你亲自走的时间",
];

export default function ContactPage() {
  const routeCount = getAllRoutes().length;

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <SiteHeader routeCount={routeCount} />

      <main className="mx-auto w-full max-w-[720px] flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-[11.5px] font-semibold tracking-[0.14em] text-brand uppercase">
          Contact
        </p>
        <h1 className="mt-3 text-[28px] font-bold tracking-tight text-ink">联系方式</h1>

        <p className="mt-5 text-[14.5px] leading-[1.9] text-ink-soft">
          hikeer 是一个人做的，所以没有客服系统、没有工单号。
          <span className="text-ink">数据写错、页面出问题、想让我加一条线，直接写邮件就行</span>
          —— 每封信我都会看。
        </p>
        <p className="mt-3 text-[12.5px] leading-[1.85] text-ink-faint">
          这个项目的立身之本是「每条信息都能追溯到出处」。所以被指出错误不是负担，是它变好的唯一方式。
          尤其是准入状态：如果你正好在当地、或看到了比我更新的公告，请一定告诉我。
        </p>

        <section className="mt-10 space-y-3">
          {CHANNELS.map((c) => (
            <a
              key={c.kind}
              href={c.href}
              target={c.kind === "email" ? undefined : "_blank"}
              rel={c.kind === "email" ? undefined : "noreferrer"}
              className="group block rounded-xl border border-line bg-card p-5 transition hover:border-brand/40 hover:shadow-card"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[11.5px] font-semibold tracking-[0.1em] text-ink-faint uppercase">
                  {c.label}
                </span>
                <span className="text-[11px] text-brand opacity-0 transition group-hover:opacity-100">
                  打开 →
                </span>
              </div>
              <p className="mt-1.5 font-mono text-[15px] break-all text-ink transition group-hover:text-brand">
                {c.value}
              </p>
              <p className="mt-2 text-[12px] leading-[1.8] text-ink-faint">{c.hint}</p>
            </a>
          ))}
        </section>

        <section className="mt-10 rounded-xl border border-line bg-card p-5">
          <h2 className="text-[13px] font-semibold text-ink">反馈数据错误时，顺手带上这三样</h2>
          <ul className="mt-3 space-y-2">
            {WHAT_TO_INCLUDE.map((w, i) => (
              <li key={w} className="flex gap-2.5 text-[12.5px] leading-[1.8] text-ink-soft">
                <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-brand/10 text-[10.5px] font-semibold text-brand">
                  {i + 1}
                </span>
                <span>{w}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11.5px] leading-[1.8] text-ink-faint">
            有出处链接的话我会优先处理 —— 这个站判断「改不改」的标准不是我更相信谁，
            而是谁的依据更硬。
          </p>
        </section>

        <p className="mt-10 text-[12.5px] leading-[1.85] text-ink-faint">
          想先了解这个项目为什么存在、按什么规矩做，可以看{" "}
          <Link href="/about" className="font-medium text-brand underline-offset-4 hover:underline">
            关于 hikeer
          </Link>
          。
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
