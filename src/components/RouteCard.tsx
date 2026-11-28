import Link from "next/link";

import { ElevationChart } from "@/components/ElevationChart";
import { RouteMap } from "@/components/RouteMap";
import { WeatherMini, type WeatherDay } from "@/components/WeatherStrip";
import type { Availability } from "@/lib/availability";
import { OPEN_ENDED_TRUST_DAYS, daysSinceVerification, verdictMeta } from "@/lib/availability";
import { altShort, ascent, days as fmtDays, km, permitSummary } from "@/lib/display";
import { copy, pickCopy, type Translator } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";
import { confidenceScale } from "@/lib/palette";
import { confidenceLabel, regionGroupLabel, type Route } from "@/lib/schema";

/**
 * 卡片上的界面文案。数据字段（路线名/地区/装备/天气地点）由页面
 * `localizeRoute` 之后传进来，**不在组件里翻数据**。
 */
const COPY = copy({
  zh: {
    maxAltitude: "最高海拔",
    weatherPrefix: "未来 7 天 · ",
    trailhead: "轨迹起点",
    weatherSuffix: "附近（非山顶）",
    announcementLink: "公告 ↗",
    announcementLinkTitle: "查看官方公告原文",
    confidence: "可信度",
    sources: "{n} 源",
    sourceOne: "{n} 源",
    needsReview: "⚑ 待核实",
    noTrack: "· 无轨迹",
    reportUnit: "条实测",
    reportUnits: "条实测",
    compareFull: "对比已满",
    added: "✓ 已加入",
    compare: "对比",
    workspace: "工作台",
    verifyExpiredTitle:
      "超过 {n} 天未核实：开放状态会被降级为「无法判断」，封禁类状态仍按保守方向取值",
    verifyExpired: "· 核实已过期 {age} 天",
    verifiedAgo: "· {age} 天前核实",
  },
  en: {
    maxAltitude: "Max altitude",
    weatherPrefix: "Next 7 days · ",
    trailhead: "trailhead",
    weatherSuffix: " nearby (not summit)",
    announcementLink: "Official notice ↗",
    announcementLinkTitle: "View the official announcement",
    confidence: "Confidence",
    sources: "{n} sources",
    sourceOne: "{n} source",
    needsReview: "⚑ Needs review",
    noTrack: "· No track",
    reportUnit: "field report",
    reportUnits: "field reports",
    compareFull: "Comparison full",
    added: "✓ Added",
    compare: "Compare",
    workspace: "Workbench",
    verifyExpiredTitle:
      "Unverified for over {n} days: an open status is downgraded to “cannot determine”; closure-type statuses stay conservative",
    verifyExpired: "· Verification expired {age} days ago",
    verifiedAgo: "· Verified {age} days ago",
  },
});

/**
 * 路线卡片
 * ========
 *
 * 按用户的反馈重做：**从"数据摘要"改成"这条线长什么样"。**
 *
 * ── 信息顺序（这是设计决策，不是随手排的）──
 *
 *   1. 轨迹地图    户外人看一条线，第一件事是在地图上看它的形状
 *   2. 地形剖面    距离和爬升是数字，剖面才是"这条线什么性格"
 *   3. 名称/海拔   一眼判断"这线高不高"
 *   4. 里程·天数   决定"我来不来得及"
 *   5. 装备        决定"我要背什么"
 *   6. 准入一行    压成一句话 + 公告链接。**公告全文不在这里** ——
 *                  两千字的通告会把地图和剖面挤没，那是详情该干的事
 *
 * 没有轨迹时地图位置显式说明原因，而不是留一块空白。
 */

interface Props {
  route: Route;
  /** 文案与日期格式都按语言走；调用方（页面）从 params.locale 取 */
  locale: Locale;
  openHref: string;
  compareHref: string;
  inCompare: boolean;
  compareDisabled: boolean;
  /** 设置了出发日时传入，卡片顶部显示日期判定 */
  availability?: Availability;
  /** 未来 7 天天气。用户要求天气上卡片，所以在列表页就取好传进来 */
  weather?: WeatherDay[] | null;
  /** 天气锚点名称，用于说明这是哪里的预报 */
  weatherLabel?: string;
  /**
   * 公开实测条数。只统计**任何人（含未登录）都能读到**的那些，
   * 所以在卡片上出现的数字，点进去一定看得到 —— 见 db.countReportsByRoute。
   */
  reportCount?: number;
}

export function RouteCard({
  route,
  locale,
  openHref,
  compareHref,
  inCompare,
  compareDisabled,
  availability,
  weather,
  weatherLabel,
  reportCount = 0,
}: Props) {
  const { intensity, location, experience, provenance, geometry } = route;
  const t = pickCopy(locale, COPY);
  const isOpen = route.permit.status === "open";
  const permit = permitSummary(route, locale);
  const gear = experience.gearEssential.slice(0, 5);

  const permitTone =
    permit.tone === "danger"
      ? "text-danger-ink bg-danger-soft"
      : permit.tone === "warn"
        ? "text-warn-ink bg-warn-soft"
        : permit.tone === "ok"
          ? "text-ok-ink bg-ok-soft"
          : "text-ink-faint bg-paper";

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-lg border border-line bg-card shadow-card transition duration-200 hover:shadow-card-lift">
      {/*
        整卡可点：地图、剖面、留白处都算点击目标。
        用一层覆盖式链接而不是把 <article> 换成 <a> —— 卡片里还有「对比」「公告」
        这类独立链接与按钮，嵌套 <a> 不合法，覆盖层能同时满足「整卡可点」和
        「内部控件各自可点」。
      */}
      <Link
        href={openHref}
        prefetch={false}
        aria-label={route.name}
        className="absolute inset-0 z-[1] rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      />
      {/* 出发日判定条 —— 设置了日期才出现 */}
      {availability && (
        <div
          className={`flex items-center gap-1.5 border-b px-4 py-1.5 text-aux font-medium ${
            availability.verdict === "blocked"
              ? "border-danger/15 bg-danger-soft text-danger-ink"
              : availability.verdict === "unknown"
                ? "border-dashed border-line bg-paper text-ink-faint"
                : availability.verdict === "restricted"
                  ? "border-advisory/15 bg-advisory-soft text-advisory-ink"
                  : "border-ok/15 bg-ok-soft text-ok-ink"
          }`}
        >
          <span aria-hidden>{verdictMeta(availability.verdict, locale).icon}</span>
          <span>{availability.headline}</span>
        </div>
      )}

      {/* 地图是卡片主角 */}
      <div className="p-2.5 pb-0">
        <RouteMap geometry={geometry} name={route.name} height={200} />
      </div>

      <Link href={openHref} prefetch={false} className="relative z-[2] block px-5 pt-3.5 focus:outline-none">
        <header className="flex min-h-16 items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-h font-semibold tracking-tight text-ink">
              {route.name}
            </h3>
            <p className="mt-0.5 line-clamp-2 text-aux text-ink-faint">
              {regionGroupLabel(location.regionGroup, locale)} · {location.area}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-mono text-sub font-semibold tabular-nums text-ink">
              {altShort(intensity.maxAltitudeM)}
            </div>
            <div className="text-ann tracking-wide text-ink-faint">{t("maxAltitude")}</div>
          </div>
        </header>

        {/* 里程 · 天数 · 爬升 —— 数码要能对齐比较，所以用等宽字体 */}
        <div className="mt-2.5 flex items-baseline gap-2.5 font-mono tabular-nums text-ink-soft">
          <span className="text-h font-semibold text-ink">
            {intensity.distanceKm ? `${intensity.distanceKm}` : "—"}
            <span className="ml-0.5 text-ann font-normal">km</span>
          </span>
          <span className="text-body text-ink-faint/60">·</span>
          <span className="text-body">{fmtDays(intensity.daysMin, intensity.daysMax, locale)}</span>
          <span className="text-body text-ink-faint/60">·</span>
          <span className="text-body">{ascent(intensity.totalAscentM)}</span>
        </div>
      </Link>

      <div className="mt-auto px-5 pb-4 pt-2.5">
        <ElevationChart
          elevation={geometry.elevation}
          dailyFallback={route.altitudeProfile}
          variant="spark"
          quality={geometry.quality}
          locale={locale}
        />

        {/* 未来 7 天天气 —— 用户明确要求放到卡片上 */}
        {weather && weather.length > 0 && (
          <div className="mt-2.5 border-t border-line-soft pt-2">
            <WeatherMini days={weather} locale={locale} />
            <p className="mt-1 text-ann text-ink-faint">
              {t("weatherPrefix")}
              {weatherLabel ?? t("trailhead")}
              {t("weatherSuffix")}
            </p>
          </div>
        )}

        {gear.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {gear.map((g) => (
              <span
                key={g}
                className="rounded-full bg-paper px-1.5 py-0.5 text-ann text-ink-soft"
              >
                {g}
              </span>
            ))}
            {experience.gearEssential.length > gear.length && (
              <span className="px-1 py-0.5 text-ann text-ink-faint">
                +{experience.gearEssential.length - gear.length}
              </span>
            )}
          </div>
        )}

        {/* 准入：一句话 + 公告链接。不展开全文 —— 那是详情的事 */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-soft pt-2.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-aux font-medium ${permitTone}`}
          >
            <span aria-hidden>{permit.tone === "ok" ? "✓" : permit.tone === "danger" ? "⛔" : permit.tone === "warn" ? "▣" : "?"}</span>
            {permit.text}
          </span>
          {permit.link && (
            <a
              href={permit.link}
              target="_blank"
              rel="noopener noreferrer"
              className="relative z-[2] shrink-0 text-ann text-ink-faint transition hover:text-brand"
              title={t("announcementLinkTitle")}
            >
              {t("announcementLink")}
            </a>
          )}
        </div>

        {/* 底部操作 */}
        {/*
          窄屏（390px）上这一行原来会挤坏：左边一串短信息按文本节点断行，
          变成「可信度 / 高 / · / 8 / 源」竖着排队；右边两个胶囊按钮被挤到
          容器外，「工作台」只露一半。改法：整行允许换行，左边按条目 wrap，
          右边按钮 shrink-0 永不压缩；空间不足时按钮整体落到下一行右对齐。
        */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-ann text-ink-faint">
            <span
              className="inline-block h-1.5 w-1.5 rounded-full"
              style={{ background: confidenceScale[provenance.confidence] }}
            />
            <span className="whitespace-nowrap">
              {t("confidence")} {confidenceLabel(provenance.confidence, locale)}
            </span>
            <span className="whitespace-nowrap font-mono tabular-nums">
              {t(provenance.sources.length === 1 ? "sourceOne" : "sources", {
                n: String(provenance.sources.length),
              })}
            </span>
            {/*
              「可信度」是抓取当时的判断，不是永久属性 —— 必须把它的年龄一起露出来。

              尤其是 `open` 状态：超过 90 天未核实，判定会降级成「无法判断」。
              如果卡片上只写「可信度 中 13 源」，用户会以为"可以进"，
              进工作台才看到"无法判断"，那看起来像 bug 而不像纪律。
              把年龄放在这里，降级就有了可见的原因。
            */}
            <VerifyAge lastVerifiedAt={provenance.lastVerifiedAt} t={t} />
            {provenance.needsReview && (
              <span className="whitespace-nowrap text-warn-ink">{t("needsReview")}</span>
            )}
            {!isOpen && geometry.quality === "none" && <span>{t("noTrack")}</span>}

            {/*
              实测条数。**刻意用中性灰底，不用可信度那套红黄绿。**
              两者若长得像，用户就分不清"这条线情报可靠"和"有人在下面聊过"——
              而"实测不入情报层"正是这个功能的立身之本。
            */}
            {reportCount > 0 && (
              <>
                <span className="text-ink-faint/40" aria-hidden>
                  |
                </span>
                <span className="rounded-full bg-paper px-1.5 py-0.5 font-medium text-ink-soft">
                  <span className="font-mono tabular-nums">{reportCount}</span>{" "}
                  {reportCount === 1 ? t("reportUnit") : t("reportUnits")}
                </span>
              </>
            )}
          </span>

          <span className="ml-auto flex shrink-0 items-center gap-2">
            {compareDisabled && !inCompare ? (
              <span className="text-ann text-ink-faint">{t("compareFull")}</span>
            ) : (
              <Link
                href={compareHref}
                className={`relative z-[2] whitespace-nowrap rounded-full px-2.5 py-1 text-ann font-medium transition ${
                  inCompare ? "bg-brand text-white" : "bg-brand-soft text-brand hover:bg-brand/15"
                }`}
              >
                {inCompare ? t("added") : t("compare")}
              </Link>
            )}
            <Link
              href={openHref}
              prefetch={false}
              className="relative z-[2] whitespace-nowrap rounded-full bg-brand px-2.5 py-1 text-ann font-medium text-white transition hover:bg-brand/90"
            >
              {t("workspace")}
            </Link>
          </span>
        </div>
      </div>

    </article>
  );
}

/**
 * 核实年龄。
 *
 * 为什么必须显示：判定引擎里 `open` 状态有 90 天保鲜期，过期后结论从
 * 「可以进入」降级为「无法判断」。如果卡片上只写「可信度 中」，
 * 用户会以为这条线现在能进，进工作台却看到"无法判断"——那看起来像 bug。
 * 把年龄露出来，那个降级就有了可见的原因。
 *
 * 阈值复用 availability.ts 的 `OPEN_ENDED_TRUST_DAYS`，**不另设一个数** ——
 * 两处各写一个 90，改的时候必然只改一处。
 */
function VerifyAge({ lastVerifiedAt, t }: { lastVerifiedAt: string; t: Translator }) {
  const age = daysSinceVerification(lastVerifiedAt);
  if (age < 0) return null;

  if (age > OPEN_ENDED_TRUST_DAYS) {
    return (
      <span
        className="text-warn-ink"
        title={t("verifyExpiredTitle", { n: String(OPEN_ENDED_TRUST_DAYS) })}
      >
        {t("verifyExpired", { age: String(age) })}
      </span>
    );
  }
  return <span className="text-ink-faint/80">{t("verifiedAgo", { age: String(age) })}</span>;
}
