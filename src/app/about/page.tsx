import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";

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

export const metadata: Metadata = {
  title: "关于 hikeer",
  description:
    "hikeer 是一个个人做的徒步路线决策工具：把散在游记、公告、地图里的情报，整理成能直接回答「这条线我现在能不能走」的样子。",
};

export const dynamic = "force-dynamic";

/** 三条原则。这里写的是**实际的做法**，不是口号 —— 每条都能在页面上找到对应的地方。 */
const PRINCIPLES = [
  {
    title: "查不到，就写查不到",
    body: "海拔、里程、许可费用这些字段，官方没有公布的一律留空，不估算、不拿攻略站数字冒充官方。卡片上显示「—」是刻意的：它告诉你这一页确实没有可靠数字。",
  },
  {
    title: "每条结论都能点回原文",
    body: "准入判定、封山时段、许可要求，背后都挂着出处链接和抓取时间。你不同意我的判断时，可以直接去看原始公告，而不是只能信我。",
  },
  {
    title: "过期的结论要过期",
    body: "准入状态是会变的：临时闭园、暴雪封路、桥断了。核实时间超过一定天数的结论会被降级成「未核实」，而不是继续挂在页面上装作有效。",
  },
];

export default function AboutPage() {
  const routeCount = getAllRoutes().length;

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <SiteHeader routeCount={routeCount} />

      <main className="mx-auto w-full max-w-[720px] flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-[11.5px] font-semibold tracking-[0.14em] text-brand uppercase">
          About
        </p>
        <h1 className="mt-3 text-[28px] font-bold tracking-tight text-ink">关于 hikeer</h1>

        <p className="mt-5 text-[14.5px] leading-[1.9] text-ink-soft">
          徒步最难的一步，往往不是走路，而是出发前那几天：
          <span className="text-ink">
            这条线现在到底能不能进？要不要提前预约或办证？几月会因为封山、消防期或季风关掉？
          </span>
          {" "}答案散在官方公告、景区通知、十年前的游记、别人给的 GPX 里，
          而且互相矛盾 —— 同一条线，有人写封到 4 月底，有人说 3 月就开了。
        </p>
        <p className="mt-4 text-[14.5px] leading-[1.9] text-ink-soft">
          hikeer 想做的事只有一件：把这些碎片整理成能直接回答上面那几个问题的样子，
          并且<span className="text-ink">每个答案都留着出处</span>。
          点进任意一条路线，你看到的不是一篇介绍，是一份可以核对的判定：
          总里程多少、每天走到哪、现在是什么状态、依据是哪条公告、什么时候核实的。
        </p>

        <section className="mt-12">
          <h2 className="text-[13px] font-semibold tracking-[0.12em] text-ink-faint uppercase">
            谁做的
          </h2>
          <div className="mt-4 rounded-xl border border-line bg-card p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[17px] font-bold text-brand">
                T
              </div>
              <div>
                <p className="text-[15px] font-semibold text-ink">Tim</p>
                <p className="mt-0.5 text-[12px] text-ink-faint">
                  徒步爱好者 · 独立开发者
                </p>
              </div>
            </div>
            <p className="mt-4 text-[13.5px] leading-[1.9] text-ink-soft">
              这些年自己出去走线，最耗时间的从来不是体能训练，而是行前反复查「到底能不能走」。
              查到的信息要么过期、要么没有出处、要么把「我不知道」写成了「可以走」。
              这个项目就是从这个具体的麻烦里长出来的：
              <span className="text-ink">先给自己做一个顺手的工具，再把它开放出来</span>。
            </p>
            <p className="mt-3 text-[13.5px] leading-[1.9] text-ink-soft">
              所以这里没有商业目标，也没有信息贩卖 —— 不收时间、不截断出处、不假装权威。
              如果它帮你避开了一次白跑，或者让你在出发前少查半小时，它就达到目的了。
            </p>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-[13px] font-semibold tracking-[0.12em] text-ink-faint uppercase">
            这个站按什么规矩做
          </h2>
          <div className="mt-4 space-y-3">
            {PRINCIPLES.map((p) => (
              <div key={p.title} className="rounded-xl border border-line bg-card p-5">
                <p className="text-[13.5px] font-semibold text-ink">{p.title}</p>
                <p className="mt-2 text-[12.5px] leading-[1.85] text-ink-soft">{p.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12 rounded-xl border border-warn/25 bg-warn/[0.045] p-5">
          <p className="text-[13px] font-semibold text-advisory">最后，必须说清楚的一句</p>
          <p className="mt-2 text-[12.5px] leading-[1.85] text-ink-soft">
            这是个个人项目，不是官方渠道。所有判定都基于公开资料整理，
            <span className="text-ink">不能替代你自己的判断，也不能替代当地管理部门的规定</span>。
            出发前请以官方最新公告和实地情况为准。户外有风险，出行需谨慎。
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-[13px] font-semibold tracking-[0.12em] text-ink-faint uppercase">
            关于你的搜索记录
          </h2>
          <p className="mt-3 text-[12.5px] leading-[1.85] text-ink-soft">
            你在搜索框里输入、但库里没有的词会被记下来，用来决定下一条补哪条路线。
            <span className="text-ink">
              只记录查询词、搜到几条、时间
            </span>
            ，不记录 IP、账号、设备或任何能指到某个人的信息 —— 这个站不需要知道是谁在找，
            只需要知道大家在找什么。
          </p>
        </section>

        <p className="mt-12 text-[12.5px] leading-[1.85] text-ink-faint">
          数据来源与许可（OpenStreetMap、Copernicus DEM、Wikimedia Commons）逐条标注在页脚与每条路线的「来源与时效」里。
          发现写错的地方，欢迎{" "}
          <Link href="/contact" className="font-medium text-brand underline-offset-4 hover:underline">
            告诉我
          </Link>
          —— 这个工具的质量，靠的就是被指出错误。
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
