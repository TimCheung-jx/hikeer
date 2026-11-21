import { notFound } from "next/navigation";

import { PermitRequirements } from "@/components/PermitRequirements";
import { Tag, TagRow } from "@/components/Tag";
import { fetchWeather, weatherAnchor } from "@/components/WeatherStrip";
import { CommunitySection } from "@/components/community/CommunitySection";
import { Workspace } from "@/components/workspace/Workspace";
import { KpiGrid, RiskBanner, SourcesCard } from "@/components/workspace/panels";
import {
  OPEN_ENDED_TRUST_DAYS,
  availabilityFor,
  daysSinceVerification,
  recommendedWindows,
} from "@/lib/availability";
import { buildCommunityView } from "@/lib/community/view";
import { getRouteById } from "@/lib/db";
import { permitSummary, shortDate } from "@/lib/display";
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
      key="risk"
      route={route}
      availability={availability}
      windows={windows}
      startISO={startISO}
      daysNeeded={daysNeeded}
    />
  );

  const kpiSlot = <KpiGrid key="kpi" route={route} />;

  const policySlot = <PolicySection key="policy" route={route} />;

  const sourcesSlot = <SourcesCard key="sources" route={route} />;

  /*
    实测分区。`buildCommunityView` 内部已经做完鉴权 ——
    交给客户端组件的数据，都是"这个访客有权看到的东西"。
  */
  const community = await buildCommunityView(route);
  const communitySlot = <CommunitySection key="community" routeId={route.id} data={community} />;

  return (
    <Workspace
      route={route}
      startISO={startISO}
      daysNeeded={daysNeeded}
      weather={weather}
      weatherLabel={anchor?.label ?? "轨迹起点"}
      weatherHasCoord={anchor !== null}
      riskSlot={riskSlot}
      kpiSlot={kpiSlot}
      policySlot={policySlot}
      sourcesSlot={sourcesSlot}
      communitySlot={communitySlot}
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

  /*
    「正常开放」过期后不能继续挂绿勾。

    这一条是界面一致性，不是新逻辑：判定引擎已经把开放状态做了 90 天保鲜期，
    顶部横幅会报「无法判断」，而这里若还显示一个绿色 ✓ 正常开放，
    页面自己就自相矛盾了 —— 用户会挑那个绿的相信。

    这与 PRD §9 ③ 记录的那个 bug 同一形态：`statusNeedsAttention(null)`
    曾把「未核实」渲染成红色警告，方向相反但性质一样 ——
    **状态过期与状态成立必须是两种视觉**。
  */
  const verifiedAge = daysSinceVerification(route.provenance.lastVerifiedAt);
  const openExpired = permit.status === "open" && verifiedAge > OPEN_ENDED_TRUST_DAYS;

  const tone = openExpired
    ? "unknown"
    : sev === "danger"
      ? "danger"
      : sev === "warn"
        ? "warn"
        : sev === "ok"
          ? "ok"
          : "unknown";

  const icon = openExpired ? "?" : sev === "danger" ? "⛔" : sev === "warn" ? "▣" : "✓";

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-faint">
          准入与许可
        </h2>
        <TagRow>
          <Tag tone={tone as "danger"} icon={icon}>
            {permit.status ? PERMIT_STATUS_LABEL[permit.status] : "未核实"}
            {openExpired && <span className="ml-1">（核实已过期）</span>}
          </Tag>
          <Tag tone="muted">{summary.text}</Tag>
        </TagRow>
      </div>

      <div className="rounded-lg border border-line bg-white p-3.5 shadow-[var(--shadow-card)]">
        <StatusBasis route={route} />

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

/**
 * 准入状态的依据链
 * ================
 *
 * v1.4 新增 `permit.statusSourceUrl` 之前，"为什么是这个状态"只存在于
 * `statusNote` 那一段自由文本里 —— 读者读得到，但点不回去，程序也读不到。
 * 现在状态本身带上了一条可点击、可核实的出处。
 *
 * ── 为什么必须允许"未关联" ──
 *
 * 15 条里 2 条故意没有关联（贡嘎是"综合判断"，哈巴的报备要求"未见公告原文"）。
 * 如果为了整齐而给它俩硬指一条，那个链接就是**假的可核查入口** ——
 * 看起来有出处、点开却是别的公告。所以未关联时如实显示，
 * 并说明为什么这两类情况关联不了。
 */
function StatusBasis({ route }: { route: Route }) {
  const { permit } = route;
  const url = permit.statusSourceUrl;
  const src = url ? route.provenance.sources.find((s) => s.url === url) : undefined;

  if (!permit.status) return null;

  if (!src) {
    return (
      <p className="mb-3 border-b border-line-soft pb-2.5 text-[11.5px] leading-relaxed text-ink-faint">
        <span className="mr-1" aria-hidden>
          ○
        </span>
        状态依据未关联到单一条来源 —— 这个判断由多条公告综合得出，
        或依据本身只是转述而未见原文。
        <span className="text-ink-soft">完整依据见下方「为什么是这个状态」。</span>
      </p>
    );
  }

  const age = src.publishedAt ? daysSinceVerification(src.publishedAt) : null;

  return (
    <p className="mb-3 flex flex-wrap items-baseline gap-x-1.5 border-b border-line-soft pb-2.5 text-[11.5px] leading-relaxed text-ink-faint">
      <span aria-hidden>◆</span>
      <span>状态依据：</span>
      <a
        href={src.url}
        target="_blank"
        rel="noopener noreferrer"
        className="max-w-full truncate font-medium text-brand hover:underline"
        title={src.title}
      >
        {src.title}
      </a>
      {src.publishedAt ? (
        <span className="whitespace-nowrap">
          · 发布于 {shortDate(src.publishedAt)}
          {age !== null && age >= 0 && <span className="text-ink-faint/80">（{age} 天前）</span>}
        </span>
      ) : (
        <span className="whitespace-nowrap">· 发布时间未标注</span>
      )}
    </p>
  );
}
