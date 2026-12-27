import { mappedDays } from "@/lib/daily";
import Link from "next/link";

import { ElevationChart } from "@/components/ElevationChart";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CompareIcon,
  VerdictIcon,
} from "@/components/Icons";
import { RouteVisualHeader } from "@/components/RouteVisualHeader";
import { cardCoverUrl } from "@/lib/card-photo";
import { previewGeometry } from "@/lib/geometry-preview";
import { WeatherMini, type WeatherDay } from "@/components/WeatherStrip";
import type { Availability } from "@/lib/availability";
import { OPEN_ENDED_TRUST_DAYS, daysSinceVerification, verdictMeta } from "@/lib/availability";
import { altShort, ascent, days as fmtDays, permitSummary } from "@/lib/display";
import { copy, pickCopy, type Translator } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";
import { confidenceScale } from "@/lib/palette";
import { confidenceLabel, regionGroupLabel, type Route } from "@/lib/schema";

const COPY = copy({
  zh: {
    maxAltitude: "最高海拔",
    weatherPrefix: "未来 7 天 · ",
    trailhead: "轨迹起点",
    weatherSuffix: "附近（非山顶）",
    announcementLink: "官方公告",
    announcementLinkTitle: "查看官方公告原文",
    confidence: "可信度",
    sources: "{n} 源",
    sourceOne: "{n} 源",
    needsReview: "待核实",
    noTrack: "· 无轨迹",
    reportUnit: "条实测",
    reportUnits: "条实测",
    compareFull: "对比已满",
    added: "已加入",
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
    announcementLink: "Notice",
    announcementLinkTitle: "View the official announcement",
    confidence: "Confidence",
    sources: "{n} sources",
    sourceOne: "{n} source",
    needsReview: "Needs review",
    noTrack: "· No track",
    reportUnit: "field report",
    reportUnits: "field reports",
    compareFull: "Comparison full",
    added: "Added",
    compare: "Compare",
    workspace: "Workbench",
    verifyExpiredTitle:
      "Unverified for over {n} days: an open status is downgraded to “cannot determine”; closure-type statuses stay conservative",
    verifyExpired: "· Verification expired {age} days ago",
    verifiedAgo: "· Verified {age} days ago",
  },
});

interface Props {
  route: Route;
  locale: Locale;
  openHref: string;
  compareHref: string;
  inCompare: boolean;
  compareDisabled: boolean;
  availability?: Availability;
  weather?: WeatherDay[] | null;
  weatherLabel?: string;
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
  const gear = experience.gearEssential.slice(0, 4);
  const regionName = regionGroupLabel(location.regionGroup, locale);
  const altitudeText = altShort(intensity.maxAltitudeM);

  const permitTone =
    permit.tone === "danger"
      ? "text-danger-ink bg-danger-soft border-danger/20"
      : permit.tone === "warn"
        ? "text-warn-ink bg-warn-soft border-warn/20"
        : permit.tone === "ok"
          ? "text-ok-ink bg-ok-soft border-ok/20"
          : "text-ink-faint bg-paper border-line";

  const permitIconTone: "ok" | "restricted" | "danger" | "unknown" =
    permit.tone === "ok"
      ? "ok"
      : permit.tone === "danger"
        ? "danger"
        : permit.tone === "warn"
          ? "restricted"
          : "unknown";

  return (
    <article className="card-lift group relative flex flex-col overflow-hidden rounded-stage border border-line bg-card shadow-card hover:border-brand/35">
      {/* 整卡可点覆盖层 */}
      <Link
        href={openHref}
        prefetch={false}
        aria-label={route.name}
        className="absolute inset-0 z-[1] rounded-stage focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      />

      {/* 出发日判定色带 */}
      {availability && (
        <div
          className={`flex items-center gap-2 border-b px-4 py-2 text-aux font-semibold ${
            availability.verdict === "blocked"
              ? "border-danger/15 bg-danger-soft text-danger-ink"
              : availability.verdict === "unknown"
                ? "border-dashed border-line bg-paper text-ink-faint"
                : availability.verdict === "restricted"
                  ? "border-advisory/15 bg-advisory-soft text-advisory-ink"
                  : "border-ok/15 bg-ok-soft text-ok-ink"
          }`}
        >
          <VerdictIcon
            tone={verdictMeta(availability.verdict, locale).tone}
            className="size-3.5"
          />
          <span className="truncate">{availability.headline}</span>
        </div>
      )}

      {/* 视觉区：实景摄影 × 地形图切换 */}
      <RouteVisualHeader
        geometry={previewGeometry(geometry)}
        photos={route.photos.slice(0, 1).map((photo) => ({
          ...photo,
          thumbUrl: cardCoverUrl(route.id, photo.thumbUrl),
        }))}
        name={route.name}
        regionLabel={regionName}
        altitudeLabel={altitudeText}
      />

      {/* 路线名称 + 关键遥测数字 */}
      <Link
        href={openHref}
        prefetch={false}
        className="relative z-[2] block px-5 pt-4 focus:outline-none"
      >
        <header className="flex min-h-14 items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-h font-semibold tracking-tight text-ink transition-colors group-hover:text-brand">
              {route.name}
            </h3>
            <p className="mt-0.5 line-clamp-1 text-aux text-ink-faint">
              {regionName} · {location.area}
            </p>
          </div>
          {route.photos.length === 0 && (
            <div className="shrink-0 text-right">
              <div className="font-mono text-sub font-semibold tabular-nums text-ink">
                {altitudeText}
              </div>
              <div className="text-ann tracking-wide text-ink-faint">{t("maxAltitude")}</div>
            </div>
          )}
        </header>

        {/* 里程 · 天数 · 爬升 */}
        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 font-mono tabular-nums text-ink-soft">
          <span className="text-h font-semibold text-ink">
            {intensity.distanceKm ? `${intensity.distanceKm}` : "—"}
            <span className="ml-0.5 text-ann font-normal text-ink-faint">km</span>
          </span>
          <span className="text-body text-ink-faint/45">·</span>
          <span className="text-body font-medium">
            {fmtDays(intensity.daysMin, intensity.daysMax, locale)}
          </span>
          <span className="text-body text-ink-faint/45">·</span>
          <span className="text-body font-medium">{ascent(intensity.totalAscentM)}</span>
        </div>
      </Link>

      {/* 海拔火花线 + 天气 + 装备 + 准入 + 操作 */}
      <div className="mt-auto px-5 pb-4 pt-3">
        <ElevationChart
          elevation={geometry.elevation}
          dailyFallback={mappedDays(route)}
          variant="spark"
          quality={geometry.quality}
          locale={locale}
        />

        {weather && weather.length > 0 && (
          <div className="mt-3 border-t border-line-soft pt-2.5">
            <WeatherMini days={weather} locale={locale} />
            <p className="mt-1 hidden text-ann text-ink-faint sm:block">
              {t("weatherPrefix")}
              {weatherLabel ?? t("trailhead")}
              {t("weatherSuffix")}
            </p>
          </div>
        )}

        {gear.length > 0 && (
          <div className="mt-3 hidden flex-wrap gap-1.5 sm:flex">
            {gear.map((g) => (
              <span
                key={g}
                className="rounded-full border border-line-soft bg-paper px-2 py-0.5 text-ann font-medium text-ink-soft"
              >
                {g}
              </span>
            ))}
            {experience.gearEssential.length > gear.length && (
              <span className="px-1 py-0.5 font-mono text-ann text-ink-faint">
                +{experience.gearEssential.length - gear.length}
              </span>
            )}
          </div>
        )}

        {/* 准入行 */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line-soft pt-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-aux font-semibold ${permitTone}`}
          >
            <VerdictIcon tone={permitIconTone} className="size-3.5" />
            <span className="truncate">{permit.text}</span>
          </span>
          {permit.link && (
            <a
              href={permit.link}
              target="_blank"
              rel="noopener noreferrer"
              className="relative z-[2] inline-flex shrink-0 items-center gap-0.5 text-ann font-medium text-ink-faint transition hover:text-brand"
              title={t("announcementLinkTitle")}
            >
              <span>{t("announcementLink")}</span>
              <ArrowUpRightIcon className="size-3" />
            </a>
          )}
        </div>

        {/* 底部来源 + 行动按钮 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-ann text-ink-faint">
            <span
              className="inline-block h-1.5 w-1.5 rounded-full"
              style={{ background: confidenceScale[provenance.confidence] }}
            />
            <span className="hidden whitespace-nowrap sm:inline">
              {t("confidence")} {confidenceLabel(provenance.confidence, locale)}
            </span>
            <span className="whitespace-nowrap font-mono tabular-nums">
              {t(provenance.sources.length === 1 ? "sourceOne" : "sources", {
                n: String(provenance.sources.length),
              })}
            </span>
            <span className="hidden sm:inline">
              <VerifyAge lastVerifiedAt={provenance.lastVerifiedAt} t={t} />
            </span>
            {provenance.needsReview && (
              <span className="whitespace-nowrap rounded-full bg-warn-soft px-1.5 py-0.5 font-medium text-warn-ink">
                {t("needsReview")}
              </span>
            )}
            {!isOpen && geometry.quality === "none" && <span>{t("noTrack")}</span>}

            {reportCount > 0 && (
              <>
                <span className="text-ink-faint/35" aria-hidden>
                  |
                </span>
                <span className="rounded-full bg-paper-deep px-2 py-0.5 font-medium text-ink-soft">
                  <span className="font-mono tabular-nums">{reportCount}</span>{" "}
                  {reportCount === 1 ? t("reportUnit") : t("reportUnits")}
                </span>
              </>
            )}
          </span>

          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {compareDisabled && !inCompare ? (
              <span className="text-ann text-ink-faint">{t("compareFull")}</span>
            ) : (
              <Link
                href={compareHref}
                className={`relative z-[2] inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-ann font-semibold transition ${
                  inCompare
                    ? "border-brand bg-brand text-card"
                    : "border-line bg-paper text-ink-soft hover:border-brand/40 hover:bg-brand-soft hover:text-brand"
                }`}
              >
                {inCompare ? (
                  <CheckIcon className="size-3" />
                ) : (
                  <CompareIcon className="size-3" />
                )}
                <span>{inCompare ? t("added") : t("compare")}</span>
              </Link>
            )}
            <Link
              href={openHref}
              prefetch={false}
              className="relative z-[2] inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-obsidian px-3 py-1 text-ann font-semibold text-card transition hover:bg-brand"
            >
              <span>{t("workspace")}</span>
              <ArrowRightIcon className="btn-arrow-cap size-3 text-sage" />
            </Link>
          </span>
        </div>
      </div>
    </article>
  );
}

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
