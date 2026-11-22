import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { getAllRoutes } from "@/lib/db";
import { missingQueries, popularQueries, searchLogTotal } from "@/lib/search-log";

/**
 * 路线需求面板
 * ============
 *
 * 给站主看的：用户在搜什么、什么没搜到。
 * 「搜了但没有」这一栏就是下一次扩库的候选清单。
 *
 * ── 为什么用邀请码当门闩，而不是做一个登录系统 ──
 *
 * 这个站只有一个作者，做一套账号体系（注册、会话、找回密码、越权测试）
 * 为了一个只给一个人看的页面，成本远大于收益。
 * 复用已有的 `HIKEER_INVITE_CODE` 已经足够挡住陌生人：
 * 它不在页面上、不进仓库、只通过环境变量注入。
 *
 * ── 没配邀请码时返回 404 而不是「未授权」──
 *
 * 没配置 = 这个功能不存在。返回 401 等于告诉全世界「这里有个后台，只是你没钥匙」。
 */

export const metadata: Metadata = {
  title: "路线需求 · hikeer",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Row({ rank, text, count, lastAt }: { rank: number; text: string; count: number; lastAt: string }) {
  return (
    <li className="flex items-baseline gap-3 border-b border-line-soft py-2 last:border-b-0">
      <span className="w-6 shrink-0 text-right font-mono text-[11px] tabular-nums text-ink-faint">
        {rank}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink" title={text}>
        {text}
      </span>
      <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink-soft">{count} 次</span>
      <span className="w-[110px] shrink-0 text-right text-[10.5px] tabular-nums text-ink-faint">
        {when(lastAt)}
      </span>
    </li>
  );
}

export default async function AdminRequestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const key = process.env.HIKEER_INVITE_CODE?.trim();
  // 没配邀请码 → 这个页面不存在
  if (!key) notFound();
  if (first(sp.key) !== key) notFound();

  const routeCount = getAllRoutes().length;
  const total = searchLogTotal();
  const missing = missingQueries();
  const popular = popularQueries();

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <SiteHeader routeCount={routeCount} />

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-10 sm:px-8">
        <p className="text-[11.5px] font-semibold tracking-[0.14em] text-brand uppercase">
          Demand
        </p>
        <h1 className="mt-2 text-[24px] font-bold tracking-tight text-ink">路线需求</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink-faint">
          用户在搜索框里输入过的词。只记录<strong className="text-ink-soft">查询词、命中数、时间</strong>，
          不含 IP、账号、设备信息。
        </p>

        <div className="mt-5 flex flex-wrap gap-3 text-[12px] text-ink-faint">
          <span className="rounded-full border border-line bg-card px-3 py-1">
            累计记录 <strong className="font-mono tabular-nums text-ink">{total}</strong> 次
          </span>
          <span className="rounded-full border border-line bg-card px-3 py-1">
            没搜到的词 <strong className="font-mono tabular-nums text-ink">{missing.length}</strong> 个
          </span>
          <span className="rounded-full border border-line bg-card px-3 py-1">
            库内路线 <strong className="font-mono tabular-nums text-ink">{routeCount}</strong> 条
          </span>
        </div>

        <section className="mt-8">
          <h2 className="text-[13px] font-semibold tracking-[0.12em] text-ink-faint uppercase">
            搜了，但库里没有
          </h2>
          <p className="mt-1 text-[11.5px] text-ink-faint">
            下面这些词搜出来 0 条 —— 这是下一次扩库最该先看的一栏。
          </p>
          {missing.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-[12.5px] text-ink-faint">
              还没有「搜了没搜到」的记录。
            </p>
          ) : (
            <ul className="mt-3 rounded-xl border border-line bg-card px-4 py-1">
              {missing.map((d, i) => (
                <Row key={d.norm} rank={i + 1} text={d.sample} count={d.count} lastAt={d.lastAt} />
              ))}
            </ul>
          )}
        </section>

        <section className="mt-8">
          <h2 className="text-[13px] font-semibold tracking-[0.12em] text-ink-faint uppercase">
            搜得最多的词
          </h2>
          <p className="mt-1 text-[11.5px] text-ink-faint">
            不管有没有命中。命中多的词如果内容还很薄，说明这条线的深度值得补。
          </p>
          {popular.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-[12.5px] text-ink-faint">
              还没有搜索记录。去首页搜一次就会出现在这里。
            </p>
          ) : (
            <ul className="mt-3 rounded-xl border border-line bg-card px-4 py-1">
              {popular.map((d, i) => (
                <Row key={d.norm} rank={i + 1} text={d.sample} count={d.count} lastAt={d.lastAt} />
              ))}
            </ul>
          )}
        </section>

        <p className="mt-8 text-[11.5px] leading-relaxed text-ink-faint">
          想验证记录是否生效：首页搜一个库里没有的词，等十秒刷新这页。
          同一查询词在 60 秒内重复提交只记一次，避免刷新页面把一条记录刷成十条。
        </p>
      </main>

      <SiteFooter />
    </div>
  );
}
