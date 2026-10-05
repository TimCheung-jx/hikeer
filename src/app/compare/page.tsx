import Link from "next/link";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

import { AltitudeProfile } from "@/components/AltitudeProfile";
import { GateTags } from "@/components/bits";
import { MonthTimeline } from "@/components/MonthTimeline";
import {
  altShort,
  ascent,
  days as fmtDays,
  km,
  shortDate,
  UNKNOWN,
} from "@/lib/display";
import { getAllRoutes, getRouteById } from "@/lib/db";
import {
  CONFIDENCE_LABEL,
  CROWD_LABEL,
  GUIDE_LABEL,
  PERMIT_STATUS_LABEL,
  permitStatusSeverity,
  type Route,
} from "@/lib/schema";

/**
 * 对比视图
 * ========
 *
 * 这是整个工具的收口：前面所有结构化工作的目的，就是让"选哪条"变成
 * 一眼能看完的一张表。
 *
 * 一条最重要的设计纪律（见 docs/PRD.md §5.6）：
 *
 *   **"未核实"必须显式标注，不能留空。**
 *
 * 对比时最危险的事，是把"没数据"误读成"没问题"。所以：
 *   - 未知单元格写「未核实」，不写 "—"，更不写空白
 *   - 有未知值的行会被标出来
 *   - 顶部汇总"这张表里有几处是未知的"
 */

export const dynamic = "force-dynamic";

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = sp.c;
  const ids = (raw === undefined ? [] : Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 3);

  const routes = ids.map((id) => getRouteById(id)).filter((r): r is Route => r !== null);

  if (routes.length < 2) {
    return (
      <Shell>
        <div className="rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <p className="text-[15px] text-ink-soft">至少需要选 2 条路线才能对比</p>
          <Link
            href="/"
            className="mt-5 inline-block rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white"
          >
            回到列表挑路线
          </Link>
        </div>
      </Shell>
    );
  }

  const rows = buildRows(routes);
  const unknownCount = rows.reduce(
    (acc, r) => acc + r.values.filter((v) => v === null).length,
    0,
  );

  return (
    <Shell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-ink">
            对比 {routes.length} 条路线
          </h1>
          <p className="mt-1 text-[12.5px] text-ink-faint">
            {unknownCount === 0 ? (
              <span className="text-[#3f9142]">✓ 所有字段均已核实</span>
            ) : (
              <span className="text-warn">
                ⚠ 表中有 {unknownCount} 处「未核实」—— 别把没数据当成没问题
              </span>
            )}
          </p>
        </div>
        <Link href="/" className="text-[12.5px] text-brand hover:underline">
          ← 回到列表
        </Link>
      </div>

      {/* 顶部剖面并排 */}
      <div className="mb-6 grid gap-4" style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0,1fr))` }}>
        {routes.map((r) => (
          <div key={r.id} className="rounded-xl border border-line-soft bg-card p-3">
            <Link href={`/?open=${r.id}`} className="text-[13px] font-medium text-ink hover:text-brand">
              {r.name}
            </Link>
            <div className="mt-2">
              <AltitudeProfile
                profile={r.altitudeProfile}
                maxAltitudeM={r.intensity.maxAltitudeM}
                variant="spark"
              />
            </div>
          </div>
        ))}
      </div>

      {/* 月份并排 */}
      <div className="mb-7 grid gap-4" style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0,1fr))` }}>
        {routes.map((r) => (
          <div key={r.id}>
            <div className="mb-1.5 text-[11px] text-ink-faint">{r.name} · 窗口期</div>
            <MonthTimeline
              best={r.season.bestMonths}
              ok={r.season.okMonths}
              closed={r.season.closedMonths}
              variant="full"
            />
          </div>
        ))}
      </div>

      {/* 主对比表 */}
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full min-w-[560px] border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-line">
              <th className="sticky left-0 z-10 w-[104px] bg-card px-4 py-3 text-left text-[11px] font-normal text-ink-faint">
                字段
              </th>
              {routes.map((r) => (
                <th key={r.id} className="px-4 py-3 text-left align-bottom">
                  <Link href={`/?open=${r.id}`} className="text-[13.5px] font-semibold text-ink hover:text-brand">
                    {r.name}
                  </Link>
                  <div className="mt-0.5 text-[11px] font-normal text-ink-faint">
                    {r.location.regionGroup} · {r.trail.type}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row key={row.label} row={row} count={routes.length} />
            ))}
          </tbody>
        </table>
      </div>

      {/* 硬门槛单独强调 */}
      <div className="mt-7">
        <h2 className="mb-3 text-[13px] font-semibold tracking-tight text-ink">硬门槛</h2>
        <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${routes.length}, minmax(0,1fr))` }}>
          {routes.map((r) => (
            <div key={r.id} className="rounded-xl border border-line-soft bg-card px-3.5 py-3">
              <div className="text-[12px] font-medium text-ink">{r.name}</div>
              <div className="mt-2">
                <GateTags route={r} />
              </div>
              {r.permit.note && (
                <p className="mt-2 text-[11.5px] leading-relaxed text-ink-soft">{r.permit.note}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

/* ────────────────────────  行定义  ──────────────────────── */

interface Row {
  group: string;
  label: string;
  /** null = 未核实。绝不用空字符串冒充未知。 */
  values: (string | null)[];
  /** 可选的逐格严重度，用于着色（目前只有「准入状态」行用） */
  severities?: ("ok" | "warn" | "danger" | "unknown")[];
}

type Getter = (r: Route) => string | null;

function buildRows(routes: Route[]): Row[] {
  /*
   * 准入状态单独拎出来做第一行，并且带上逐格严重度用于着色。
   * 对比三条线时，"其中一条现在去不了"应该是扫一眼就看到的，
   * 而不是要在一堆等宽文字里逐行读。
   */
  const statusRow: Row = {
    group: "准入",
    label: "准入状态",
    values: routes.map((r) => (r.permit.status ? PERMIT_STATUS_LABEL[r.permit.status] : null)),
    severities: routes.map((r) => permitStatusSeverity(r.permit.status)),
  };

  const defs: { group: string; label: string; get: Getter }[] = [
    { group: "强度", label: "天数", get: (r) => fmtDays(r.intensity.daysMin, r.intensity.daysMax) },
    { group: "强度", label: "总里程", get: (r) => km(r.intensity.distanceKm) },
    { group: "强度", label: "累计爬升", get: (r) => ascent(r.intensity.totalAscentM) },
    { group: "强度", label: "最高海拔", get: (r) => altShort(r.intensity.maxAltitudeM) },
    {
      group: "强度",
      label: "难度",
      get: (r) => (r.intensity.difficulty === null ? null : `${r.intensity.difficulty}/5`),
    },
    {
      group: "强度",
      label: "建议适应",
      get: (r) =>
        r.intensity.acclimatizationDays === null ? null : `${r.intensity.acclimatizationDays} 天`,
    },

    {
      group: "窗口期",
      label: "最佳月份",
      get: (r) => (r.season.bestMonths.length ? `${r.season.bestMonths.join("、")} 月` : null),
    },
    {
      group: "窗口期",
      label: "封山月份",
      get: (r) => (r.season.closedMonths.length ? `${r.season.closedMonths.join("、")} 月` : null),
    },

    {
      group: "准入",
      label: "许可",
      get: (r) => (r.permit.types.length ? r.permit.types.join("、") : r.permit.required === false ? "无需" : null),
    },
    {
      group: "准入",
      label: "向导",
      get: (r) => (r.permit.guideRequired ? GUIDE_LABEL[r.permit.guideRequired] : null),
    },
    {
      group: "准入",
      label: "马帮",
      get: (r) => (r.permit.horseRequired === null ? null : r.permit.horseRequired ? "必须" : "可自行背负"),
    },

    { group: "交通", label: "最近城市", get: (r) => r.access.nearestCity },
    {
      group: "交通",
      label: "到登山口",
      get: (r) =>
        r.access.driveHoursFromCity === null ? null : `${r.access.driveHoursFromCity} 小时车程`,
    },
    {
      group: "交通",
      label: "可自驾",
      get: (r) => (r.access.selfDriveOk === null ? null : r.access.selfDriveOk ? "可以" : "不可以"),
    },

    {
      group: "后勤",
      label: "能否轻装",
      get: (r) =>
        r.logistics.lightPackPossible === null
          ? null
          : r.logistics.lightPackPossible
            ? "可以"
            : "需全程重装",
    },
    { group: "后勤", label: "补给点", get: (r) => r.logistics.resupplyPoints },
    { group: "后勤", label: "水源", get: (r) => r.logistics.waterSources },

    {
      group: "安全",
      label: "下撤路线",
      get: (r) => (r.safety.escapeRoutes.length ? r.safety.escapeRoutes.join("；") : null),
    },
    { group: "安全", label: "最近医院", get: (r) => r.safety.nearestHospital },
    {
      group: "安全",
      label: "卫星通讯",
      get: (r) =>
        r.safety.satelliteRequired === null ? null : r.safety.satelliteRequired ? "建议携带" : "非必需",
    },
    { group: "安全", label: "手机信号", get: (r) => r.safety.signalCoverage },

    {
      group: "可信度",
      label: "人流量",
      get: (r) => (r.provenance.crowdLevel ? CROWD_LABEL[r.provenance.crowdLevel] : null),
    },
    {
      group: "可信度",
      label: "整体可信度",
      get: (r) => CONFIDENCE_LABEL[r.provenance.confidence],
    },
    {
      group: "可信度",
      label: "来源条数",
      get: (r) => `${r.provenance.sources.length} 条`,
    },
    {
      group: "可信度",
      label: "最近核实",
      get: (r) => shortDate(r.provenance.lastVerifiedAt),
    },
  ];

  return [
    statusRow,
    ...defs.map((d) => ({
      group: d.group,
      label: d.label,
      values: routes.map((r) => {
        const v = d.get(r);
        // 归一化：空串与 UNKNOWN 都算「未核实」
        if (v === null || v === "" || v === UNKNOWN) return null;
        return v;
      }),
    })),
  ];
}

/* ────────────────────────  行渲染  ──────────────────────── */

function Row({ row, count }: { row: Row; count: number }) {
  const known = row.values.filter((v) => v !== null);
  // 全部相同（且都有值）→ 不是差异行
  const allKnownSame = known.length === count && new Set(known).size === 1;
  const hasUnknown = known.length < count;
  const differs = !allKnownSame;

  return (
    <tr className={`border-t border-line-soft ${differs ? "bg-[#fdfcf8]" : ""}`}>
      <th className="sticky left-0 z-10 bg-inherit px-4 py-2.5 text-left align-top font-normal">
        <span className="flex items-center gap-1 text-[11.5px] text-ink-faint">
          {row.label}
          {/* 警告标记放在标签格里，不能单独占一列 —— 否则这一行会比其他行宽一格 */}
          {hasUnknown && (
            <span className="text-warn" title="此行有未核实项">
              ⚠
            </span>
          )}
        </span>
      </th>
      {row.values.map((v, i) => {
        const sev = row.severities?.[i];
        return (
          <td key={i} className="px-4 py-2.5 align-top">
            {v === null ? (
              <span
                className="inline-flex items-center gap-1 text-[12px] italic text-ink-faint/80"
                title="这个字段我们没能核实到可靠出处"
              >
                未核实
              </span>
            ) : sev === "danger" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-danger-soft px-1.5 py-0.5 text-[12px] font-medium text-danger">
                <span aria-hidden>⛔</span>
                {v}
              </span>
            ) : sev === "warn" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-warn-soft px-1.5 py-0.5 text-[12px] font-medium text-warn">
                <span aria-hidden>⚠</span>
                {v}
              </span>
            ) : sev === "ok" ? (
              <span className="inline-flex items-center gap-1 text-[12.5px] text-ink-soft">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok" />
                {v}
              </span>
            ) : (
              <span className="text-[12.5px] leading-snug text-ink-soft">{v}</span>
            )}
          </td>
        );
      })}
    </tr>
  );
}

/* ────────────────────────  外壳  ──────────────────────── */

function Shell({ children }: { children: React.ReactNode }) {
  // Shell 是独立组件，取不到页面作用域的变量 —— 这里自己查一次。
  // 它只是个计数，走的是内存里已加载的文档，没有额外开销。
  const routeCount = getAllRoutes().length;
  return (
    <div className="min-h-screen bg-paper">
      <SiteHeader
        routeCount={routeCount}
        actions={
          <Link
            href="/?browse=1"
            className="text-[12.5px] font-medium text-brand transition hover:underline"
          >
            ← 回到路线库
          </Link>
        }
      />
      <main className="mx-auto max-w-[1180px] px-5 py-7 sm:px-8">{children}</main>
      <SiteFooter />
    </div>
  );
}
