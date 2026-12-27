"use client";

/**
 * Trail Vault · 空间交互路线展台 v3.1（桌面 3D 景深 × 移动手势画廊）
 * =================================================================
 *
 * 桌面端：3D 景深卡片 + 指针跟随微倾斜 + 机械刻度拨盘 + 路线标签
 * 移动端：支持原生左右滑动切图 + 极简文字叠层 + 底部实景照片缩略图胶片条，
 *         让手机端第一眼沉浸在真实雪山与步道光影中。
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ArrowRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MountainIcon,
  VerdictIcon,
} from "@/components/Icons";
import { useCopy } from "@/i18n/client";
import { copy } from "@/i18n/copy";
import { vaultGlows, withAlpha } from "@/lib/palette";

export type VaultGlowKey = keyof typeof vaultGlows;

export interface VaultSlide {
  id: string;
  name: string;
  shortLabel: string;
  regionLabel: string;
  area: string;
  summary: string;
  distanceLabel: string;
  daysLabel: string;
  altitudeLabel: string;
  permitText: string;
  permitTone: "ok" | "advisory" | "restricted" | "danger" | "unknown";
  sourcesCount: number;
  photoUrl: string;
  /** 本地 WebP 的 srcset（存在时优先用；不存在就退回远端缩略图） */
  photoSrcSet?: string;
  photoAuthor: string | null;
  photoLicense: string;
  photoPageUrl: string;
  workbenchHref: string;
  glow: VaultGlowKey;
}

const COPY = copy({
  zh: {
    eyebrow: "实景路线档案 · TRAIL VAULT",
    eyebrowShort: "TRAIL VAULT",
    subtitle: "真实摄影 × 官方准入状态 × 实测高程，拨动下方刻度或点击左右卡片切换路线",
    openWorkbench: "进入决策工作台",
    prev: "上一条路线",
    next: "下一条路线",
    sources: "{n} 条官方/公开源",
    distance: "里程",
    days: "建议天数",
    altitude: "最高海拔",
    photoCredit: "摄影",
    hintKeys: "支持 ← / → 键盘切换",
  },
  en: {
    eyebrow: "LIVE TRAIL ARCHIVE · TRAIL VAULT",
    eyebrowShort: "TRAIL VAULT",
    subtitle:
      "Real field photography, official access verdicts & verified metrics — scrub the dial or click adjacent cards",
    openWorkbench: "Open workbench",
    prev: "Previous route",
    next: "Next route",
    sources: "{n} verified sources",
    distance: "Distance",
    days: "Duration",
    altitude: "Max elev",
    photoCredit: "Photo",
    hintKeys: "Use ← / → keys to browse",
  },
});

const PERMIT_PILL_STYLE: Record<VaultSlide["permitTone"], string> = {
  ok: "border-ok/35 bg-ok/20 text-ok-soft",
  advisory: "border-warn/35 bg-warn/20 text-warn-soft",
  restricted: "border-advisory/40 bg-advisory/25 text-advisory-soft",
  danger: "border-danger/40 bg-danger/25 text-danger-soft",
  unknown: "border-card/20 bg-card/10 text-card/80",
};

const PERMIT_DOT_STYLE: Record<VaultSlide["permitTone"], string> = {
  ok: "bg-ok",
  advisory: "bg-warn",
  restricted: "bg-advisory",
  danger: "bg-danger",
  unknown: "bg-card/50",
};

export function TrailVaultShowcase({ slides }: { slides: VaultSlide[] }) {
  const t = useCopy(COPY);
  const [active, setActive] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const stageRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);

  const count = slides.length;
  const current = slides[active];

  const step = useCallback(
    (delta: number) => {
      if (count === 0) return;
      setActive((i) => (i + delta + count) % count);
    },
    [count],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  if (!current) return null;

  const glowHex = vaultGlows[current.glow];

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 5.5,
      ry: (px - 0.5) * 7,
      gx: px * 100,
      gy: py * 100,
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const dx = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) >= 36) {
      step(dx < 0 ? 1 : -1);
    }
  };

  const prevIdx = (active - 1 + count) % count;
  const nextIdx = (active + 1) % count;

  return (
    <section
      aria-label={t("eyebrow")}
      className="relative mx-auto w-full max-w-[1260px] overflow-hidden rounded-stage border border-obsidian-line bg-obsidian px-3 pb-4 pt-4 text-card shadow-vault sm:px-8 sm:pb-8 sm:pt-8"
    >
      {/* 动态环境背光 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-all duration-700"
        style={{
          background: [
            `radial-gradient(72% 62% at 50% 42%, ${withAlpha(glowHex, 0.28)}, ${withAlpha(glowHex, 0)} 72%)`,
            `radial-gradient(45% 45% at 15% 15%, ${withAlpha(glowHex, 0.14)}, ${withAlpha(glowHex, 0)} 70%)`,
          ].join(","),
        }}
      />

      {/* 背景等高线 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-screen"
        style={{
          backgroundImage: "url(/contour-texture.png)",
          backgroundSize: "cover",
          backgroundPosition: "center",
          filter: "invert(1)",
        }}
      />

      {/* 顶部 HUD 栏：移动端精简为进度编号 + 切换箭钮 */}
      <div className="relative z-30 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 font-mono text-ann font-medium uppercase tracking-widest text-sage">
            <span
              className="inline-block h-2 w-2 rounded-full transition-colors duration-500"
              style={{ background: glowHex }}
            />
            <span className="sm:hidden">{t("eyebrowShort")}</span>
            <span className="hidden sm:inline">{t("eyebrow")}</span>
            <span className="text-card/40">·</span>
            <span className="tabular-nums text-card/80">
              {String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
            </span>
          </div>
          <p className="mt-1 hidden text-aux text-card/60 sm:block">{t("subtitle")}</p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="hidden font-mono text-ann text-card/40 lg:inline">{t("hintKeys")}</span>
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={t("prev")}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-card/15 bg-card/10 text-card/85 transition-all duration-200 hover:border-card/35 hover:bg-card/20 active:scale-95 sm:size-9"
          >
            <ChevronLeftIcon className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={t("next")}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-card/15 bg-card/10 text-card/85 transition-all duration-200 hover:border-card/35 hover:bg-card/20 active:scale-95 sm:size-9"
          >
            <ChevronRightIcon className="size-4" />
          </button>
        </div>
      </div>

      {/* 中部 3D 景深 / 手势滑动舞台 */}
      <div
        className="relative z-10 mt-3.5 h-[368px] sm:mt-6 sm:h-[470px]"
        style={{ perspective: "1400px" }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* 左侧景深预览卡（桌面端） */}
        {count > 2 && (
          <button
            type="button"
            onClick={() => setActive(prevIdx)}
            aria-label={slides[prevIdx].name}
            className="group absolute left-0 top-1/2 hidden h-[340px] w-[34%] -translate-y-1/2 cursor-pointer overflow-hidden rounded-stage border border-card/15 bg-obsidian-soft text-left opacity-55 transition-all duration-500 hover:opacity-80 lg:block"
            style={{
              transform: "translateY(-50%) translateX(-6%) scale(0.88) rotateY(14deg)",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={slides[prevIdx].photoUrl}
              srcSet={slides[prevIdx].photoSrcSet}
              sizes="34vw"
              alt={slides[prevIdx].name}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover brightness-75 transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-obsidian via-obsidian/35 to-transparent" />
            <div className="absolute inset-x-4 bottom-4">
              <div className="font-mono text-ann text-card/60">{slides[prevIdx].regionLabel}</div>
              <div className="mt-0.5 truncate text-sub font-semibold text-card">
                {slides[prevIdx].shortLabel}
              </div>
            </div>
          </button>
        )}

        {/* 右侧景深预览卡（桌面端） */}
        {count > 2 && (
          <button
            type="button"
            onClick={() => setActive(nextIdx)}
            aria-label={slides[nextIdx].name}
            className="group absolute right-0 top-1/2 hidden h-[340px] w-[34%] -translate-y-1/2 cursor-pointer overflow-hidden rounded-stage border border-card/15 bg-obsidian-soft text-left opacity-55 transition-all duration-500 hover:opacity-80 lg:block"
            style={{
              transform: "translateY(-50%) translateX(6%) scale(0.88) rotateY(-14deg)",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={slides[nextIdx].photoUrl}
              srcSet={slides[nextIdx].photoSrcSet}
              sizes="34vw"
              alt={slides[nextIdx].name}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover brightness-75 transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-obsidian via-obsidian/35 to-transparent" />
            <div className="absolute inset-x-4 bottom-4">
              <div className="font-mono text-ann text-card/60">{slides[nextIdx].regionLabel}</div>
              <div className="mt-0.5 truncate text-sub font-semibold text-card">
                {slides[nextIdx].shortLabel}
              </div>
            </div>
          </button>
        )}

        {/* 中央主焦点卡 */}
        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          className="relative z-20 mx-auto h-full w-full max-w-[780px] overflow-hidden rounded-stage border border-card/20 bg-obsidian-soft shadow-vault transition-transform duration-300"
          style={{
            transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
            transformStyle: "preserve-3d",
          }}
        >
          {/* 实景大图 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={current.id}
            src={current.photoUrl}
            srcSet={current.photoSrcSet}
            sizes="(min-width: 780px) 780px, 100vw"
            alt={current.name}
            fetchPriority="high"
            decoding="async"
            className="h-full w-full animate-fade-in object-cover"
          />

          {/* 指针跟随高光（桌面） */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 hidden transition-opacity duration-300 sm:block"
            style={{
              background: `radial-gradient(420px circle at ${tilt.gx}% ${tilt.gy}%, rgb(255 255 255 / 0.14), transparent 60%)`,
            }}
          />

          {/* 顶部悬浮徽标：状态 + 地区 */}
          <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-obsidian/75 via-obsidian/25 to-transparent p-3 sm:p-5">
            <span
              className={`glass-dark inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-ann font-semibold sm:px-3 sm:text-aux ${PERMIT_PILL_STYLE[current.permitTone]}`}
            >
              <VerdictIcon tone={current.permitTone} className="size-3.5" />
              <span>{current.permitText}</span>
            </span>

            <span className="glass-dark inline-flex items-center gap-1.5 rounded-full border border-card/15 px-2.5 py-1 font-mono text-ann text-card/90 sm:px-3">
              <MountainIcon className="size-3.5 text-sage" />
              <span>{current.regionLabel}</span>
              <span className="hidden text-card/35 sm:inline">·</span>
              <span className="hidden sm:inline">
                {t("sources", { n: current.sourcesCount })}
              </span>
            </span>
          </div>

          {/* 底部磨砂玻璃信息卡片（移动端减字留图：只留路线名 + 3组关键数字 + 橙色箭头钮） */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-obsidian via-obsidian/75 to-transparent p-3 pt-14 sm:p-6 sm:pt-16">
            <div className="glass-dark rounded-lg border border-card/15 p-3.5 sm:p-5">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <div className="hidden font-mono text-ann uppercase tracking-wider text-sage sm:block">
                    {current.area}
                  </div>
                  <h3 className="truncate font-display text-title font-normal tracking-tight text-card sm:mt-1 sm:text-kpi">
                    {current.name}
                  </h3>
                  <p className="mt-1 hidden line-clamp-2 text-aux leading-relaxed text-card/75 sm:block">
                    {current.summary}
                  </p>
                  {/* 移动端紧凑数字徽章 */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-ann tabular-nums text-card/85 sm:hidden">
                    <span className="font-semibold text-card">{current.distanceLabel}</span>
                    <span className="text-card/35">·</span>
                    <span>{current.daysLabel}</span>
                    <span className="text-card/35">·</span>
                    <span className="font-semibold text-sage">{current.altitudeLabel}</span>
                  </div>
                </div>

                {/* 移动端：圆形橙色箭头按钮；桌面端：完整胶囊按钮 */}
                <Link
                  href={current.workbenchHref}
                  prefetch={false}
                  aria-label={t("openWorkbench")}
                  className="group inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-blaze text-card shadow-card transition-all duration-200 hover:bg-sage hover:text-obsidian active:scale-95 sm:h-auto sm:w-auto sm:gap-2.5 sm:bg-card sm:py-1.5 sm:pl-4 sm:pr-1.5 sm:text-body sm:font-semibold sm:text-obsidian"
                >
                  <span className="hidden sm:inline">{t("openWorkbench")}</span>
                  <span className="btn-arrow-cap inline-flex size-7 items-center justify-center rounded-full sm:bg-blaze sm:text-card">
                    <ArrowRightIcon className="size-4 sm:size-3.5" />
                  </span>
                </Link>
              </div>

              {/* 桌面端遥测底栏 + CC 署名 */}
              <div className="mt-3.5 hidden flex-wrap items-center justify-between gap-3 border-t border-card/12 pt-3 sm:flex">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono tabular-nums">
                  <div>
                    <span className="text-ann text-card/50">{t("distance")} </span>
                    <span className="text-body font-semibold text-card">
                      {current.distanceLabel}
                    </span>
                  </div>
                  <div>
                    <span className="text-ann text-card/50">{t("days")} </span>
                    <span className="text-body font-semibold text-card">{current.daysLabel}</span>
                  </div>
                  <div>
                    <span className="text-ann text-card/50">{t("altitude")} </span>
                    <span className="text-body font-semibold text-sage">
                      {current.altitudeLabel}
                    </span>
                  </div>
                </div>

                <a
                  href={current.photoPageUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="truncate text-ann text-card/50 transition hover:text-card/90"
                >
                  {t("photoCredit")}: {current.photoAuthor ?? "Wikimedia Commons"} ·{" "}
                  {current.photoLicense}
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 移动端：实景摄影胶片缩略图条（看图选线，几乎零文字） */}
      <div className="relative z-30 mt-3 sm:hidden">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto px-0.5 py-1">
          {slides.map((s, i) => {
            const isSelected = i === active;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActive(i)}
                aria-label={s.shortLabel}
                aria-pressed={isSelected}
                className={`relative h-12 w-16 shrink-0 cursor-pointer overflow-hidden rounded-md border-2 transition-all duration-200 ${
                  isSelected
                    ? "scale-105 border-blaze opacity-100 shadow-card"
                    : "border-card/15 opacity-60 hover:opacity-90"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={s.photoUrl}
                  srcSet={s.photoSrcSet}
                  sizes="64px"
                  alt={s.shortLabel}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                <span
                  className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ring-1 ring-obsidian ${PERMIT_DOT_STYLE[s.permitTone]}`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* 桌面端：精密机械刻度拨盘 + 路线标签 */}
      <div className="relative z-30 mt-6 hidden sm:block">
        <div className="relative mx-auto max-w-[900px] px-2">
          <div className="relative h-6 w-full">
            <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-card/15" />
            <div className="flex h-full items-center justify-between">
              {Array.from({ length: count * 4 - 3 }).map((_, idx) => {
                const isMajor = idx % 4 === 0;
                const slideIndex = idx / 4;
                const isCurrent = isMajor && slideIndex === active;
                return (
                  <span
                    key={idx}
                    className={`block rounded-full transition-all duration-300 ${
                      isCurrent
                        ? "h-5 w-1 bg-blaze"
                        : isMajor
                          ? "h-3 w-0.5 bg-card/45"
                          : "h-1.5 w-px bg-card/20"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            {slides.map((s, i) => {
              const isSelected = i === active;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActive(i)}
                  aria-pressed={isSelected}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-aux font-medium transition-all duration-200 ${
                    isSelected
                      ? "border-card/35 bg-card text-obsidian shadow-card"
                      : "border-card/15 bg-card/5 text-card/75 hover:border-card/30 hover:bg-card/15 hover:text-card"
                  }`}
                >
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${PERMIT_DOT_STYLE[s.permitTone]}`}
                  />
                  <span>{s.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
