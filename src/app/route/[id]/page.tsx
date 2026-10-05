import { notFound } from "next/navigation";

import { PermitRequirements } from "@/components/PermitRequirements";
import { Tag, TagRow } from "@/components/Tag";
import { fetchWeather, weatherAnchor } from "@/components/WeatherStrip";
import { Workspace } from "@/components/workspace/Workspace";
import { KpiGrid, RiskBanner, SourcesCard } from "@/components/workspace/panels";
import { availabilityFor, recommendedWindows } from "@/lib/availability";
import { getRouteById } from "@/lib/db";
import { permitSummary } from "@/lib/display";
import { GUIDE_LABEL, PERMIT_STATUS_LABEL, permitStatusSeverity, type Route } from "@/lib/schema";

/**
 * 路线决策工作台
 * ==============
 *
 * 产品规范 §2：桌面双栏工作台。落地页保持极简（用户明确确认过），
 * **点进某条线才进入这里**。
 *
 * ── 为什么不放在卡片里内联展开 ──
 *
 * 规范要求左栏 "Fixed Viewport, Full-Height Sticky"。全高固定栏需要一个
 * **页面级**的布局容器 —— 卡片网格里的一个格子撑不出全高，而且卡片本身还在滚动。
 * 所以它必须是一个独立页面。
 */

export const dynamic = "force-dynamic";

export default async function RouteWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const route = getRouteById(id);
  if (!route) notFound();

  const rawStart = Array.isArray(sp.start) ? sp.start[0] : sp.start;
  const startISO = rawStart && /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : null;

  const daysNeeded = route.intensity.daysMax ?? route.intensity.daysMin ?? 3;

  /* ── 出发日判定与推荐窗口 ── */
  const availability = startISO ? availabilityFor(route, startISO, daysNeeded) : null;
  const windows =
    availability && availability.verdict === "blocked"
      ? recommendedWindows(route, startISO!, daysNeeded)
      : [];

  /* ── 天气（只在进入工作台时取，列表页不预取） ── */
  const anchor = weatherAnchor(route.geometry);
  const weather = anchor ? await fetchWeather(anchor.lat, anchor.lon) : null;

  /* ── 服务端渲染的右栏面板 ── */
  const riskSlot = (
    <RiskBanner
      route={route}
      availability={availability}
      windows={windows}
      startISO={startISO}
      daysNeeded={daysNeeded}
    />
  );

  const kpiSlot = <KpiGrid route={route} />;

  const policySlot = <PolicySection route={route} />;

  const sourcesSlot = <SourcesCard route={route} />;

  return (
    <Workspace
      route={route}
      startISO={startISO}
      daysNeeded={daysNeeded}
      weather={weather}
      weatherLabel={anchor?.label ?? "轨迹起点"}
      riskSlot={riskSlot}
      kpiSlot={kpiSlot}
      policySlot={policySlot}
      sourcesSlot={sourcesSlot}
    />
  );
}

/* ────────────────────  §3.4 准入与许可  ──────────────────── */

/**
 * 规范 §3.4 要求「键值网格 + 徽标 + 可折叠细节」，取代叙述性文字墙。
 *
 * 这一块直接复用已有的 `PermitRequirements`（它已经是"一项要求一行 + 徽标 +
 * 折叠"的结构），只在外面补一条**总状态行**。
 * 不重写一遍的原因很实际：那块组件的字段映射和"只搬运不推断"的纪律
 * 是跟数据一起长出来的，重写一遍只会丢细节。
 */
function PolicySection({ route }: { route: Route }) {
  const { permit, access, logistics } = route;
  const sev = permitStatusSeverity(permit.status);
  const summary = permitSummary(route);

  const tone =
    sev === "danger" ? "danger" : sev === "warn" ? "warn" : sev === "ok" ? "ok" : "unknown";

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-faint">
          准入与许可
        </h2>
        <TagRow>
          <Tag tone={tone as "danger"} icon={sev === "danger" ? "⛔" : sev === "warn" ? "▣" : "✓"}>
            {permit.status ? PERMIT_STATUS_LABEL[permit.status] : "未核实"}
          </Tag>
          <Tag tone="muted">{summary.text}</Tag>
        </TagRow>
      </div>

      <div className="rounded-lg border border-line bg-white p-3.5 shadow-[var(--shadow-card)]">
        {/* 配套要素的键值网格 */}
        <div className="mb-3 grid grid-cols-2 gap-x-4 gap-y-2 border-b border-line-soft pb-3 sm:grid-cols-3">
          {[
            { k: "向导", v: permit.guideRequired ? GUIDE_LABEL[permit.guideRequired] : null },
            {
              k: "马帮",
              v: permit.horseRequired === null ? null : permit.horseRequired ? "必须" : "可自行背负",
            },
            {
              k: "能否轻装",
              v:
                logistics.lightPackPossible === null
                  ? null
                  : logistics.lightPackPossible
                    ? "可以（马帮/客栈）"
                    : "需全程重装",
            },
            { k: "最近城市", v: access.nearestCity },
            { k: "可自驾", v: access.selfDriveOk === null ? null : access.selfDriveOk ? "可以" : "不可以" },
            {
              k: "到登山口",
              v: access.driveHoursFromCity === null ? null : `${access.driveHoursFromCity} 小时`,
            },
          ].map((f) => (
            <div key={f.k} className="min-w-0">
              <div className="text-[11px] tracking-wide text-ink-faint">{f.k}</div>
              <div className="mt-0.5 truncate text-[12.5px] text-ink-soft">
                {f.v ?? <span className="italic text-ink-faint/80">未核实</span>}
              </div>
            </div>
          ))}
        </div>

        {permit.requirements.length > 0 ? (
          <PermitRequirements items={permit.requirements} />
        ) : (
          permit.how && (
            <p className="text-[12.5px] leading-relaxed text-ink-soft">{permit.how}</p>
          )
        )}

        {/* 长文本一律折叠 —— 这是"文字墙"问题的根治办法 */}
        {(permit.how || permit.statusNote || permit.note) && (
          <div className="mt-3 space-y-1.5 border-t border-line-soft pt-2.5">
            {permit.how && (
              <Fold summary="公告原文摘录（含价格、罚则等未结构化的内容）">
                {permit.how}
              </Fold>
            )}
            {permit.statusNote && (
              <Fold summary="为什么是这个状态 · 依据与时间线">{permit.statusNote}</Fold>
            )}
            {permit.note && <Fold summary="补充说明">{permit.note}</Fold>}
          </div>
        )}
      </div>
    </section>
  );
}

function Fold({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer list-none text-[11.5px] font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
        {summary} <span aria-hidden>▾</span>
      </summary>
      <p className="mt-1.5 whitespace-pre-line rounded-md bg-paper px-2.5 py-2 text-[12px] leading-relaxed text-ink-soft">
        {children}
      </p>
    </details>
  );
}
