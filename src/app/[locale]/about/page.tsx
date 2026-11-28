import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";
import { withLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";

/**
 * 关于
 * ====
 *
 * 说明「这是谁做的、为什么做、按什么规矩做」。
 *
 * 为什么值得单独开一页，而不是塞进首页脚注：
 * 这个工具的每一个判断（能不能进、要不要许可、几月封山）都掺了人的取舍。
 * 用户有权知道取舍背后的立场 —— 尤其是当我的结论和某篇游记不一样的时候。
 * 藏在一句「仅供参考」里是不够的。
 *
 * ⚠ 这一页不写任何无法兑现的承诺：没有「实时监测」，没有「官方合作」。
 * 这是个人项目，能保证的只有「每条信息标出处、查不到就写查不到」。
 */

export const dynamic = "force-dynamic";

/* 页面级 metadata（标题/描述 + hreflang）。中英两份写在一起，漏一个键会编译报错。 */
const META = copy({
  zh: {
    title: "关于 hikeer",
    description:
      "hikeer 是一个个人做的徒步路线决策工具：把散在游记、公告、地图里的情报，整理成能直接回答「这条线我现在能不能走」的样子。",
  },
  en: {
    title: "About hikeer",
    description:
      "hikeer is a personal hiking route decision tool: it turns intelligence scattered across trip reports, official notices and maps into something that directly answers “can I hike this route right now?”",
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
    path: "/about",
    title: { zh: zh("title"), en: en("title") },
    description: { zh: zh("description"), en: en("description") },
  });
}

const COPY = copy({
  zh: {
    title: "关于 hikeer",
    intro1a: "徒步最难的一步，往往不是走路，而是出发前那几天：",
    intro1b: "这条线现在到底能不能进？要不要提前预约或办证？几月会因为封山、消防期或季风关掉？",
    intro1c:
      "答案散在官方公告、景区通知、十年前的游记、别人给的 GPX 里，而且互相矛盾 —— 同一条线，有人写封到 4 月底，有人说 3 月就开了。",
    intro2a: "hikeer 想做的事只有一件：把这些碎片整理成能直接回答上面那几个问题的样子，并且",
    intro2b: "每个答案都留着出处",
    intro2c:
      "。点进任意一条路线，你看到的不是一篇介绍，是一份可以核对的判定：总里程多少、每天走到哪、现在是什么状态、依据是哪条公告、什么时候核实的。",
    whoTitle: "谁做的",
    role: "徒步爱好者 · 独立开发者",
    bio1a: "这些年自己出去走线，最耗时间的从来不是体能训练，而是行前反复查「到底能不能走」。查到的信息要么过期、要么没有出处、要么把「我不知道」写成了「可以走」。这个项目就是从这个具体的麻烦里长出来的：",
    bio1b: "先给自己做一个顺手的工具，再把它开放出来",
    bio1c: "。",
    bio2:
      "所以这里没有商业目标，也没有信息贩卖 —— 不收时间、不截断出处、不假装权威。如果它帮你避开了一次白跑，或者让你在出发前少查半小时，它就达到目的了。",
    rulesTitle: "这个站按什么规矩做",
    principle1Title: "查不到，就写查不到",
    principle1Body:
      "海拔、里程、许可费用这些字段，官方没有公布的就不假装有：原始值只取官方或权威来源，查不到就留空、不估算、不拿攻略站数字冒充官方；由官方轨迹与 DEM 推导出的几何值（里程、累计升降）会单独标注为「派生」并降为低置信，不和原始值混在一起。卡片上显示「—」是刻意的：它告诉你这一页确实没有可靠数字。",
    principle2Title: "每条结论都能点回原文",
    principle2Body:
      "准入判定、封山时段、许可要求，背后都挂着出处链接和抓取时间。你不同意我的判断时，可以直接去看原始公告，而不是只能信我。",
    principle3Title: "过期的结论要过期",
    principle3Body:
      "准入状态是会变的：临时闭园、暴雪封路、桥断了。核实时间超过一定天数的结论会被降级成「未核实」，而不是继续挂在页面上装作有效。",
    warningTitle: "最后，必须说清楚的一句",
    warningA: "这是个个人项目，不是官方渠道。所有判定都基于公开资料整理，",
    warningB: "不能替代你自己的判断，也不能替代当地管理部门的规定",
    warningC: "。出发前请以官方最新公告和实地情况为准。户外有风险，出行需谨慎。",
    searchTitle: "关于你的搜索记录",
    searchA: "你在搜索框里输入、但库里没有的词会被记下来，用来决定下一条补哪条路线。",
    searchB: "只记录查询词、搜到几条、时间",
    searchC:
      "，不记录 IP、账号、设备或任何能指到某个人的信息 —— 这个站不需要知道是谁在找，只需要知道大家在找什么。",
    footerA:
      "数据来源与许可（OpenStreetMap、Copernicus DEM、Wikimedia Commons）逐条标注在页脚与每条路线的「来源与时效」里。发现写错的地方，欢迎",
    footerLink: "告诉我",
    footerB: "—— 这个工具的质量，靠的就是被指出错误。",
  },
  en: {
    title: "About hikeer",
    intro1a:
      "The hardest part of hiking is usually not the walking but the few days before you set out:",
    intro1b:
      "Can I actually enter this trail right now? Do I need to book ahead or get a permit? Which months does it close for snow, fire risk or monsoon?",
    intro1c:
      "The answers are scattered across official notices, park announcements, decade-old trip reports and someone else's GPX — and they contradict each other. One person says a route is closed until the end of April; another says it opened in March.",
    intro2a:
      "hikeer does one thing: it turns those fragments into something that answers those questions directly, and it",
    intro2b: "keeps the source attached to every answer",
    intro2c:
      ". Open any route and what you get is not an introduction but a verdict you can check: total distance, where each day ends, what the current status is, which notice it is based on, and when it was last verified.",
    whoTitle: "Who made this",
    role: "Hiker · independent developer",
    bio1a:
      "Over the years I have spent more time before a trip checking whether a route is actually walkable than training for it. What I found was either out of date, unsourced, or quietly turned “I don't know” into “it's open”. This project grew out of that specific annoyance:",
    bio1b: "build a handy tool for myself first, then open it up",
    bio1c: ".",
    bio2:
      "So there is no business model here and no selling of information: no paywall, no truncated sources, no pretending to be an authority. If it saves you one wasted trip, or half an hour of searching before you leave, it has done its job.",
    rulesTitle: "How this site works",
    principle1Title: "If we can't find it, we say so",
    principle1Body:
      "For fields like elevation, distance and permit fees, we do not pretend to have what the official sources have not published: original values come only from official or authoritative sources, and a missing value is left blank — never estimated, never borrowed from a blog and passed off as official. Geometric values derived from official tracks and DEM data (distance, total ascent/descent) are labelled “derived” and downgraded to low confidence instead of being mixed in with original values. A “—” on a card is deliberate: it tells you this page really has no reliable number.",
    principle2Title: "Every conclusion links back to its source",
    principle2Body:
      "Access verdicts, closure periods and permit requirements all carry a source link and a fetch timestamp. When you disagree with a verdict you can read the original notice yourself instead of having to trust me.",
    principle3Title: "Stale conclusions expire",
    principle3Body:
      "Access status changes: temporary closures, roads blocked by heavy snow, a bridge washed out. A conclusion verified more than a set number of days ago is downgraded to “unverified” rather than left on the page pretending to still be valid.",
    warningTitle: "One last thing, stated plainly",
    warningA:
      "This is a personal project, not an official channel. Every verdict is a summary of public information and",
    warningB:
      "cannot replace your own judgement or the rules of the local authority",
    warningC:
      ". Before you set out, check the latest official notice and local conditions. The outdoors carries risk — go prepared.",
    searchTitle: "About your search history",
    searchA:
      "Terms you type into the search box that are not in the library are recorded, so we know which route to add next.",
    searchB: "Only the query, the number of hits and the time are stored",
    searchC:
      " — no IP, account, device or anything else that points to a person. This site does not need to know who is searching, only what people are looking for.",
    footerA:
      "Data sources and licences (OpenStreetMap, Copernicus DEM, Wikimedia Commons) are credited in the footer and in each route's “Sources and freshness” section. If you spot an error, please",
    footerLink: "tell me",
    footerB: " — being corrected is how this tool gets better.",
  },
});

/** 三条原则。这里写的是**实际的做法**，不是口号 —— 每条都能在页面上找到对应的地方。 */
const PRINCIPLE_KEYS = [
  { title: "principle1Title", body: "principle1Body" },
  { title: "principle2Title", body: "principle2Body" },
  { title: "principle3Title", body: "principle3Body" },
] as const;

export default async function AboutPage({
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
          About
        </p>
        <h1 className="mt-3 text-title font-bold tracking-tight text-ink">{t("title")}</h1>

        <p className="mt-5 text-body text-ink-soft">
          {t("intro1a")}
          <span className="text-ink">{t("intro1b")}</span>
          {" "}{t("intro1c")}
        </p>
        <p className="mt-4 text-body text-ink-soft">
          {t("intro2a")}
          <span className="text-ink">{t("intro2b")}</span>
          {t("intro2c")}
        </p>

        <section className="mt-12">
          <h2 className="text-aux font-semibold tracking-[0.12em] text-ink-faint uppercase">
            {t("whoTitle")}
          </h2>
          <div className="mt-4 rounded-lg border border-line bg-card p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand/10 text-h font-bold text-brand">
                T
              </div>
              <div>
                <p className="text-sub font-semibold text-ink">Tim</p>
                <p className="mt-0.5 text-aux text-ink-faint">
                  {t("role")}
                </p>
              </div>
            </div>
            <p className="mt-4 text-body text-ink-soft">
              {t("bio1a")}
              <span className="text-ink">{t("bio1b")}</span>
              {t("bio1c")}
            </p>
            <p className="mt-3 text-body text-ink-soft">
              {t("bio2")}
            </p>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-aux font-semibold tracking-[0.12em] text-ink-faint uppercase">
            {t("rulesTitle")}
          </h2>
          <div className="mt-4 space-y-3">
            {PRINCIPLE_KEYS.map((p) => (
              <div key={p.title} className="rounded-lg border border-line bg-card p-5">
                <p className="text-sub font-semibold text-ink">{t(p.title)}</p>
                <p className="mt-2 text-body text-ink-soft">{t(p.body)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12 rounded-lg border border-warn/25 bg-warn-soft p-5">
          <p className="text-body font-semibold text-warn-ink">{t("warningTitle")}</p>
          <p className="mt-2 text-body text-ink-soft">
            {t("warningA")}
            <span className="text-ink">{t("warningB")}</span>
            {t("warningC")}
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-aux font-semibold tracking-[0.12em] text-ink-faint uppercase">
            {t("searchTitle")}
          </h2>
          <p className="mt-3 text-body text-ink-soft">
            {t("searchA")}
            <span className="text-ink">{t("searchB")}</span>
            {t("searchC")}
          </p>
        </section>

        <p className="mt-12 text-aux text-ink-faint">
          {t("footerA")}{" "}
          <Link
            href={withLocale(locale, "/contact")}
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
