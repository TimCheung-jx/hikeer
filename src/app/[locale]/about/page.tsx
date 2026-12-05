import type { Metadata } from "next";
import Link from "next/link";

import {
  AlertIcon,
  ArrowUpRightIcon,
  CompassIcon,
  ShieldIcon,
  VerifiedBadgeIcon,
} from "@/components/Icons";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";
import { withLocale } from "@/i18n/config";
import { copy, pickCopy } from "@/i18n/copy";
import { pageLocale, pageMetadata } from "@/i18n/meta";

export const dynamic = "force-dynamic";

const META = copy({
  zh: {
    title: "关于 hikeer",
    description:
      "hikeer 是一款面向徒步者的独立开源路线决策工具：汇集官方通告、实测轨迹与逐日窗口，为每一次启程提供可核验的行前参考。",
  },
  en: {
    title: "About hikeer",
    description:
      "hikeer is an independent, open-source hiking decision tool: official notices, surveyed tracks, and day-by-day access windows you can verify before setting out.",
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
    eyebrow: "关于我们 · ABOUT HIKEER",
    title: "关于 hikeer",
    lead: "山野有期，行止有据。",
    intro1a: "徒步途中最耗费心力的，往往不是漫长的爬升，而是启程前的反复求证：",
    intro1b:
      "这条线眼下能否进入？是否需要提前预约或办理许可？哪几个月会因封山、防火或季风而关闭？",
    intro1c:
      "这些关乎行程成败的答案，散落在官方通告、景区说明、陈年游记与零散轨迹里，彼此出入甚至相互矛盾——同一条山路，有人说封至四月底，有人却称三月早已放行。",
    intro2a: "hikeer 只专注做好一件事：将这些散落的信息梳理清晰，让每个判断都",
    intro2b: "有据可溯",
    intro2c:
      "。打开任意一条路线，展现在眼前的不是泛泛的风景简介，而是一份可逐项核验的行前参考：里程与海拔、逐日节奏、当前准入状态、对应哪一份官方通告，以及最后一次核实的日期。",
    whoTitle: "缘起与作者",
    role: "徒步爱好者 · 独立开发者",
    bio1a:
      "这些年走过不少山路，最磨人的从来不是体能准备，而是行前翻遍各处核对「到底能不能走」。手头找到的信息，常常要么已过时效，要么不见出处，甚至将「无从查证」含糊写成「正常开放」。hikeer 便源于这份切身困扰：",
    bio1b: "先为自己做一件称手的工具，再敞开分享给同路人",
    bio1c: "。",
    bio2:
      "这里没有付费门槛，也不做信息贩卖，更无意装作权威。若它曾帮你省去半小时繁琐检索，或替你避开一次吃闭门羹的奔波，便已不负初衷。",
    rulesTitle: "立站准则",
    principle1Tag: "01",
    principle1Title: "不知为不知，不替数据猜想",
    principle1Body:
      "里程、海拔、许可费用与准入状态，一律以官方或可靠公开来源为准。确无可靠出处时宁可留空或标明「未核实」，绝不凭印象补齐，也不将民间传闻冒充官方口径；由实测轨迹与地形高程推算出的数值，均会单独标明「估算」与置信度，与官方原值泾渭分明。",
    principle2Tag: "02",
    principle2Title: "每条结论，皆可直达原文",
    principle2Body:
      "每一项准入判定、封山窗口与许可细则，都附有原始来源链接与抓取时间。当你对页面结论心存疑虑时，不必轻信转述，点开出处即可亲眼核对原文。",
    principle3Tag: "03",
    principle3Title: "有时效的判断，理应随时间失效",
    principle3Body:
      "山野状况瞬息万变：临时闭园、暴雪阻路、栈道损毁皆有可能。凡超过保鲜期而未重新核实的「正常开放」结论，系统会自动降级为「无法判断」，绝不让陈旧的绿灯继续误导行程。",
    warningTitle: "行前郑重说明",
    warningA: "hikeer 是一项开源个人项目，并非任何官方发布渠道。站内全部判定均基于公开资料结构化整理，",
    warningB: "不能替代你的独立判断，亦不构成通行许可或安全保证",
    warningC: "。山野无常，出发前请务必再次核对当地管理部门最新公告与实时天气，敬畏自然，量力而行。",
    searchTitle: "关于搜索记录与隐私",
    searchA: "当你搜索的路线尚未收录时，系统会记下这条缺失需求，用于规划后续扩库优先级。我们",
    searchB: "仅留存查询词、命中条数与时间戳",
    searchC:
      "，不采集 IP、账号、设备指纹或任何可关联至个人的信息——这里无意了解「是谁在找」，只想听见「大家在找哪条路」。",
    footerA:
      "全站地图、高程与实景照片来源（OpenStreetMap、Copernicus DEM、Wikimedia Commons）均在页脚及各路线「来源与时效」中逐条署名。若你在旅途中发现了出入或疏漏，欢迎随时",
    footerLink: "联系我",
    footerB: "——每一次指正，都在让这份路书更可靠一分。",
  },
  en: {
    eyebrow: "ABOUT HIKEER",
    title: "About hikeer",
    lead: "Every mountain has its season, and every trail its truth.",
    intro1a:
      "Often the hardest part of a trek isn't the climb itself, but the days of uncertainty before you lace up:",
    intro1b:
      " Is the trail actually open right now? Do I need a permit or reservation in advance? Which months close for snow, fire season, or monsoon?",
    intro1c:
      "The answers live scattered across park bulletins, outdated trip reports, and shared GPX tracks—often contradicting one another, with one post claiming a closure through April and another insisting it opened in March.",
    intro2a:
      "hikeer exists to do one thing well: turn those scattered fragments into clear, structured planning intelligence where",
    intro2b: " every answer stays linked to its source",
    intro2c:
      ". Open any route and you won't find vague travel prose, but a verifiable briefing: distance and elevation, day-by-day pacing, current access status, the exact notice behind it, and when it was last checked.",
    whoTitle: "Behind the project",
    role: "Hiker · Independent Developer",
    bio1a:
      "Over years of planning my own treks, the biggest drain was never training—it was piecing together whether a trail was genuinely open. Too much of what I found was stale, unsourced, or quietly dressed up “we don't know” as “good to go.” hikeer grew directly out of that frustration: ",
    bio1b: "build the tool I wished existed, then share it openly",
    bio1c: ".",
    bio2:
      "There is no paywall here, no hidden agenda, and no pretence of official authority. If hikeer saves you half an hour of digging before a trip—or spares you a wasted journey to a closed trailhead—it has done its job.",
    rulesTitle: "Editorial principles",
    principle1Tag: "01",
    principle1Title: "Honest about what we don't know",
    principle1Body:
      "Distance, elevation, permit fees, and access rules come strictly from official or credible public records. When a figure cannot be verified, we leave it blank or mark it unverified rather than guessing. Metrics derived from surveyed tracks and DEM terrain models are clearly tagged as estimates with lower confidence, never blended into official numbers.",
    principle2Tag: "02",
    principle2Title: "Every claim links to the original source",
    principle2Body:
      "Access verdicts, seasonal closures, and permit details all carry direct source links and retrieval dates. You never have to take our word for it—if something looks off, you can open the original bulletin yourself.",
    principle3Tag: "03",
    principle3Title: "Outdated verdicts expire automatically",
    principle3Body:
      "Conditions in the mountains shift quickly: storm damage, sudden closures, washed-out bridges. An “open” verdict that goes unverified past its freshness window automatically steps down to “cannot determine” instead of lingering as a false green light.",
    warningTitle: "Before you head out",
    warningA:
      "hikeer is an independent, open-source project—not an official authority. Every verdict summarizes publicly available records and ",
    warningB: "never replaces your own judgement, local ranger guidance, or an official permit",
    warningC:
      ". Always double-check the latest local notices and weather before setting out. The mountains reward preparation.",
    searchTitle: "Search logs & privacy",
    searchA:
      "When you search for a trail that isn't in our library yet, we log the gap so we know which routes to research next. ",
    searchB: "Only the search term, match count, and timestamp are saved",
    searchC:
      "—no IP addresses, accounts, device fingerprints, or personal identifiers. We never need to know who is searching, only where hikers want to go.",
    footerA:
      "Map, elevation, and photographic sources (OpenStreetMap, Copernicus DEM, Wikimedia Commons) are credited in the footer and inside each route's Sources section. If you spot anything inaccurate or outdated, please",
    footerLink: "get in touch",
    footerB: "—every correction makes this guidebook sharper.",
  },
});

const PRINCIPLE_KEYS = [
  { tag: "principle1Tag", title: "principle1Title", body: "principle1Body", icon: "shield" },
  { tag: "principle2Tag", title: "principle2Title", body: "principle2Body", icon: "verified" },
  { tag: "principle3Tag", title: "principle3Title", body: "principle3Body", icon: "compass" },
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

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-10 sm:px-8 sm:py-16">
        <div className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1 font-mono text-ann font-medium uppercase tracking-wider text-ink-soft shadow-card">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />
          <span>{t("eyebrow")}</span>
        </div>

        <h1 className="mt-4 font-display text-display font-normal tracking-tight text-ink">
          {t("title")}
        </h1>
        <p className="mt-2 font-display text-h italic text-brand">{t("lead")}</p>

        <div className="mt-6 space-y-4 text-sub leading-relaxed text-ink-soft">
          <p>
            {t("intro1a")}
            <strong className="font-medium text-ink">{t("intro1b")}</strong>{" "}
            {t("intro1c")}
          </p>
          <p>
            {t("intro2a")}
            <strong className="font-medium text-ink">{t("intro2b")}</strong>
            {t("intro2c")}
          </p>
        </div>

        <section className="mt-12">
          <h2 className="font-mono text-ann font-semibold uppercase tracking-widest text-ink-faint">
            {t("whoTitle")}
          </h2>
          <div className="aurora-neutral mt-4 rounded-stage border border-line p-6 shadow-card sm:p-7">
            <div className="flex items-center gap-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-obsidian font-display text-title text-card shadow-card">
                T
              </div>
              <div>
                <p className="text-h font-semibold tracking-tight text-ink">Tim</p>
                <p className="mt-0.5 text-aux text-ink-faint">{t("role")}</p>
              </div>
            </div>
            <p className="mt-5 text-body leading-relaxed text-ink-soft">
              {t("bio1a")}
              <strong className="font-medium text-ink">{t("bio1b")}</strong>
              {t("bio1c")}
            </p>
            <p className="mt-3 text-body leading-relaxed text-ink-soft">{t("bio2")}</p>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="font-mono text-ann font-semibold uppercase tracking-widest text-ink-faint">
            {t("rulesTitle")}
          </h2>
          <div className="mt-4 space-y-3.5">
            {PRINCIPLE_KEYS.map((p) => (
              <div
                key={p.title}
                className="rounded-stage border border-line bg-card p-5 shadow-card sm:p-6"
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                    {p.icon === "shield" ? (
                      <ShieldIcon className="size-4" />
                    ) : p.icon === "verified" ? (
                      <VerifiedBadgeIcon className="size-4" />
                    ) : (
                      <CompassIcon className="size-4" />
                    )}
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-ann font-semibold text-blaze">
                      {t(p.tag)}
                    </span>
                    <h3 className="text-sub font-semibold tracking-tight text-ink">
                      {t(p.title)}
                    </h3>
                  </div>
                </div>
                <p className="mt-3 text-body leading-relaxed text-ink-soft">{t(p.body)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="aurora-warn mt-12 rounded-stage border border-warn/25 p-6 shadow-card">
          <div className="flex items-center gap-2 text-body font-semibold text-warn-ink">
            <AlertIcon className="size-4" />
            <h2>{t("warningTitle")}</h2>
          </div>
          <p className="mt-2.5 text-body leading-relaxed text-ink-soft">
            {t("warningA")}
            <strong className="font-semibold text-ink">{t("warningB")}</strong>
            {t("warningC")}
          </p>
        </section>

        <section className="mt-12 rounded-stage border border-line bg-card/75 p-6 shadow-card">
          <h2 className="font-mono text-ann font-semibold uppercase tracking-widest text-ink-faint">
            {t("searchTitle")}
          </h2>
          <p className="mt-3 text-body leading-relaxed text-ink-soft">
            {t("searchA")}
            <strong className="font-medium text-ink">{t("searchB")}</strong>
            {t("searchC")}
          </p>
        </section>

        <p className="mt-10 text-aux leading-relaxed text-ink-faint">
          {t("footerA")}{" "}
          <Link
            href={withLocale(locale, "/contact")}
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
