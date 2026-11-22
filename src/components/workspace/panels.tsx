import Link from "next/link";

import type { Availability, RecommendedWindow } from "@/lib/availability";
import { OPEN_ENDED_TRUST_DAYS, VERDICT_META, daysSinceVerification } from "@/lib/availability";
import { shortDate } from "@/lib/display";
import { SourceList } from "@/components/SourceList";
import type { Route } from "@/lib/schema";

/**
 * 右栏的非交互面板
 * ================
 *
 * 规范 §3.2 风险横幅 / §3.3 KPI 网格 / §3.7 来源卡。
 * 这三块没有交互，留在服务端渲染 —— 没必要为了统一而把整页变成客户端组件。
 */

/* ────────────────────  §3.2 风险横幅  ──────────────────── */

/**
 * 规范指定的样式：红底 `#FEF2F2`、红实边 `#EF4444`、AlertTriangle 图标、
 * **写明原因**、并给出`建议穿越窗口`。
 *
 * 这里最要紧的是"写明原因"那条。只显示"已闭园"而不说为什么，
 * 用户没法判断这是"今年特殊情况"还是"年年如此" —— 前者要改期，后者要改月份。
 */
export function RiskBanner({
  route,
  availability,
  windows,
  startISO,
  daysNeeded,
}: {
  route: Route;
  availability: Availability | null;
  windows: RecommendedWindow[];
  startISO: string | null;
  daysNeeded: number;
}) {
  if (!availability) return null;

  const v = availability.verdict;
  const tone =
    v === "blocked"
      ? { bg: "bg-danger-soft", border: "border-danger/40", text: "text-danger", icon: "⚠" }
      : v === "restricted"
        ? { bg: "bg-warn-soft", border: "border-warn/40", text: "text-warn", icon: "▣" }
        : v === "unknown"
          ? { bg: "bg-paper", border: "border-line", text: "text-ink-faint", icon: "?" }
          : { bg: "bg-ok-soft", border: "border-ok/40", text: "text-ok", icon: "✓" };

  return (
    <section className={`rounded-lg border-2 ${tone.border} ${tone.bg} px-4 py-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-[17px] leading-none ${tone.text}`} aria-hidden>
          {tone.icon}
        </span>
        <h2 className={`text-[16px] font-bold tracking-tight ${tone.text}`}>
          {VERDICT_META[v].label}
        </h2>
        <span className="text-[13px] text-ink-soft">
          {startISO} 起 {daysNeeded} 天
        </span>
      </div>

      <p className="mt-2 text-[13px] font-medium leading-relaxed text-ink">{availability.headline}</p>

      {/*
        规范 §3.4 的核心意见就是"别做文字墙"，所以横幅里也不能堆长段落。
        首条理由完整显示（它通常就是直接原因），其余折进 details ——
        横幅的职责是让人**立刻知道能不能去**，逐条依据属于右栏下方该细看的地方。
      */}
      {availability.reasons.length > 0 && (
        <div className="mt-1.5">
          <p className="line-clamp-3 text-[12.5px] leading-relaxed text-ink-soft">
            {availability.reasons[0]}
          </p>
          {availability.reasons.length > 1 && (
            <details className="mt-1">
              <summary className="cursor-pointer list-none text-[11.5px] font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
                其余 {availability.reasons.length - 1} 条判定依据 ▾
              </summary>
              <ul className="mt-1.5 space-y-1">
                {availability.reasons.slice(1).map((r, i) => (
                  <li key={i} className="text-[12px] leading-relaxed text-ink-soft">
                    {r}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* 建议窗口 —— 只告诉人"不能去"是没用的，得回答"那我什么时候能去" */}
      {windows.length > 0 && (
        <div className="mt-3 rounded-lg border border-line bg-white px-3 py-2.5">
          <div className="mb-1.5 text-[12px] font-semibold text-ink">建议穿越窗口</div>
          <div className="flex flex-wrap gap-2">
            {windows.map((w) => (
              <Link
                key={w.start}
                href={`/route/${route.id}?start=${w.start}`}
                className="rounded-md border border-line px-2.5 py-1.5 text-[12px] transition hover:border-brand/40 hover:bg-brand-soft"
                title={`把出发日改成 ${w.start}`}
              >
                <span className="font-mono tabular-nums text-ink">
                  {w.start.slice(0, 4)} {w.start.slice(5).replace("-", "/")} –{" "}
                  {w.end.slice(5).replace("-", "/")}
                </span>
                <span className="ml-1.5 text-ink-faint">{w.days} 天可走</span>
                <span
                  className={`ml-1.5 ${
                    w.verdict === "open" || w.verdict === "advisory" ? "text-ok" : "text-warn"
                  }`}
                >
                  {VERDICT_META[w.verdict].label}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/* ────────────────────  §3.3 KPI 网格  ──────────────────── */

/**
 * 规范要求 4 列扁平卡片。第 4 张带 `极高海拔·需防高反` 标签 ——
 * 这个标签只在海拔真的到了那个量级时才出现，不是每张卡都挂。
 */
export function KpiGrid({ route }: { route: Route }) {
  const { intensity } = route;

  /**
   * 这个数字是不是「估出来的」。
   *
   * `provenance.fieldConfidence` 里标 low 的字段，一直只存在于 JSON 里 ——
   * 界面上看不出来。但里程、爬升、最高海拔这三个数现在有一部分是
   * 由几何沿轨迹取 DEM 派生出来的（见 scripts/derive-metrics.ts），
   * 和一个从官方公告上抄下来的数字长得一模一样。
   * 数字越像，越要说清楚它是怎么来的。
   */
  const estimated = (field: string) => route.provenance.fieldConfidence?.[field] === "low";
  const ESTIMATE_TITLE =
    "这个数字不是来源直接公布的原值，而是由几何数据估算或来自第三方口径。具体依据见「来源与时效」。";

  const kpis: {
    label: string;
    value: string;
    unit?: string;
    from: string;
    tag?: { text: string; tone: string };
  }[] = [
    {
      label: "总里程",
      value: intensity.distanceKm === null ? "—" : `${intensity.distanceKm}`,
      unit: "km",
      from: "intensity.distanceKm",
    },
    {
      label: "推荐耗时",
      value:
        intensity.daysMin && intensity.daysMax
          ? `${intensity.daysMin} – ${intensity.daysMax}`
          : "—",
      unit: "天",
      from: "intensity.daysMax",
    },
    {
      label: "累计爬升",
      value: intensity.totalAscentM === null ? "—" : `+${intensity.totalAscentM.toLocaleString()}`,
      unit: "m",
      from: "intensity.totalAscentM",
    },
    {
      label: "最高海拔",
      value: intensity.maxAltitudeM === null ? "—" : intensity.maxAltitudeM.toLocaleString(),
      unit: "m",
      from: "intensity.maxAltitudeM",
      tag:
        intensity.maxAltitudeM !== null && intensity.maxAltitudeM >= 5000
          ? { text: "极高海拔 · 需防高反", tone: "bg-danger-soft text-danger" }
          : intensity.maxAltitudeM !== null && intensity.maxAltitudeM >= 4000
            ? { text: "高海拔 · 注意适应", tone: "bg-warn-soft text-warn" }
            : undefined,
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {kpis.map((k) => (
        <div
          key={k.label}
          className="rounded-lg border border-line bg-white px-3 py-2.5 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center gap-1 text-[12px] text-ink-faint">
            <span>{k.label}</span>
            {estimated(k.from) && k.value !== "—" && (
              <span
                title={ESTIMATE_TITLE}
                className="cursor-help rounded bg-line-soft px-1 py-px text-[9.5px] font-medium leading-[1.4] text-ink-faint"
              >
                估算
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="font-mono text-[24px] font-bold leading-none tracking-tight tabular-nums text-ink">
              {k.value}
            </span>
            {k.unit && <span className="text-[12px] text-ink-faint">{k.unit}</span>}
          </div>
          {k.tag && (
            <span className={`mt-1.5 inline-block rounded px-1.5 py-0.5 text-[10.5px] font-medium ${k.tag.tone}`}>
              {k.tag.text}
            </span>
          )}
        </div>
      ))}
    </section>
  );
}

/* ────────────────────  §3.7 来源卡  ──────────────────── */

/**
 * 规范要求「来源新鲜度与免责声明」。
 *
 * 「新鲜度」不是列一串链接就完事 —— 这一层的价值在于让人看出
 * **哪条信息是新的、哪条可能已经过期**。所以每条来源都标出抓取日期，
 * 并把超过 180 天的单独提示。
 */
/**
 * 字段路径 → 给人看的名字。
 *
 * `fieldConfidence` 里存的是 `intensity.totalAscentM` 这种路径，
 * 直接铺到界面上没人看得懂；但「哪些字段我们没把握」这件事本身很重要 ——
 * 它是这个站唯一诚实的自我评价渠道。
 */
const FIELD_LABEL: Record<string, string> = {
  "intensity.distanceKm": "里程",
  "intensity.totalAscentM": "累计爬升",
  "intensity.totalDescentM": "累计下降",
  "intensity.maxAltitudeM": "最高海拔",
  "intensity.daysMin": "最少天数",
  "intensity.daysMax": "最多天数",
  "intensity.difficulty": "难度",
  "permit.status": "准入状态",
  "permit.requirements": "许可要求",
  "season.bestMonths": "最佳月份",
  "logistics.camps": "逐日营地",
  "logistics.lightPackPossible": "能否轻装",
  "access.lodging": "起终点住宿",
  "safety.signalCoverage": "信号覆盖",
};

export function SourcesCard({ route }: { route: Route }) {
  const { provenance } = route;
  const staleAfterDays = 180;
  const today = new Date();

  const ageDays = (iso: string) =>
    Math.floor((today.getTime() - new Date(iso).getTime()) / 86_400_000);

  const staleCount = provenance.sources.filter((s) => ageDays(s.fetchedAt) > staleAfterDays).length;
  const verifyAge = daysSinceVerification(provenance.lastVerifiedAt);

  return (
    <section className="rounded-lg border border-line bg-white p-3.5 shadow-[var(--shadow-card)]">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-faint">
          来源与时效
        </h2>
        <span className="text-[12px] text-ink-faint">
          共 {provenance.sources.length} 条 · 最近核实 {shortDate(provenance.lastVerifiedAt)}
          <span className={verifyAge > OPEN_ENDED_TRUST_DAYS ? "text-warn" : ""}>
            （{verifyAge} 天前）
          </span>
        </span>
      </div>

      {/*
        核实年龄直接决定判定能断言到多远。
        超过保鲜期后，标为「正常开放」的线会被降级成「无法判断」——
        这个后果用户看不见原因就会当成 bug，所以在这里说清楚。
      */}
      {verifyAge > OPEN_ENDED_TRUST_DAYS && (
        <p className="mb-2 rounded-md border border-warn/25 bg-warn-soft px-2.5 py-1.5 text-[11.5px] leading-relaxed text-warn">
          核实已超过 {OPEN_ENDED_TRUST_DAYS} 天。
          标为「正常开放」的路线，超出这个期限后的日期会被判为
          <b className="font-medium">「无法判断」</b> —— 开放状态可能已经变化。
          封禁 / 管控类状态不受影响，仍按保守方向取值。
        </p>
      )}

      {/*
        只展开最新 3 条，其余折叠。
        一条线动辄二三十条来源，全铺开会把右栏淹掉 —— 而用户看这一块
        通常只想确认"最近官方说了什么"，不是要读完整书目。
        排序依据见 SourceList 的注释：按原文发布时间，不是抓取时间。
      */}
      <SourceList sources={provenance.sources} collapsedAfter={3} />

      {/*
        低置信字段清单。
        这些字段的值来自估算、第三方口径或我们的推断，不是官方原文 ——
        以前它们只存在于 JSON 里，界面上看不出来。
        不罗列全部字段，只列「我们明确知道自己没把握」的那部分。
      */}
      {(() => {
        const low = Object.entries(provenance.fieldConfidence ?? {})
          .filter(([, v]) => v === "low")
          .map(([k]) => FIELD_LABEL[k] ?? k);
        if (low.length === 0) return null;
        return (
          <p className="mb-2 rounded-md bg-line-soft px-2.5 py-1.5 text-[11.5px] leading-relaxed text-ink-soft">
            <b className="font-medium">置信度低：</b>
            {low.join("、")} —— 这些值来自估算或第三方口径，不是来源直接公布的原值。
          </p>
        );
      })()}

      <div className="mt-3 space-y-1.5 border-t border-line-soft pt-2.5 text-[11.5px] leading-relaxed text-ink-faint">
        {staleCount > 0 && (
          <p className="text-warn">
            其中 {staleCount} 条抓取已超过 {staleAfterDays} 天，可能在页面加载后发生了变化。
          </p>
        )}
        <p>
          <b className="font-medium text-ink-soft">免责：</b>
          本页所有判定基于公开来源的结构化整理，不是官方发布，也不构成通行许可。
          标「未核实」的字段表示我们没能找到可靠出处 —— <b className="font-medium text-ink-soft">请勿理解为「没问题」</b>。
          准入状态会变化，出发前请再查一次官方公告。
        </p>
        {/*
          轨迹说明。
          `geometry.note` 里写的是「这条线是怎么来的、和我们标的里程差多少」，
          以前没有任何界面展示它 —— 等于把最重要的免责说明藏在了 JSON 里。
          尤其像汤加里罗这种「官方已改线、但 OSM 还是旧环线」的情况，
          不看这句话会以为地图就是现行路线。
        */}
        {route.geometry.note && (
          <p>
            <b className="font-medium text-ink-soft">轨迹：</b>
            {route.geometry.note}
          </p>
        )}
        <p>
          轨迹与点位 © OpenStreetMap contributors（ODbL）；地形高程 © Open-Meteo / Copernicus DEM；
          地图底图 © Esri。
        </p>
      </div>
    </section>
  );
}
