"use client";

/**
 * 路线实景照片与玻璃灯箱 v3
 * =========================
 *
 * 完整保留每张 Wikimedia Commons 照片的 CC 署名、协议链接与原图入口；
 * 放大缩略图比例与悬浮景深，灯箱升级为黑曜岩毛玻璃 + 顺滑缩放动画。
 */

import { useCallback, useEffect, useState } from "react";

import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "@/components/Icons";
import { SectionHead } from "@/components/workspace/SectionHead";
import type { Photo } from "@/lib/schema";
import { copy } from "@/i18n/copy";
import { useCopy } from "@/i18n/client";

const COPY = copy({
  zh: {
    sectionTitle: "实景",
    meta: "{n} 张，来自 Wikimedia Commons",
    imgAlt: "{title}（{license}）",
    unattributed: "未署名",
    viewOriginal: "在 Commons 查看原图",
    prev: "上一张",
    next: "下一张",
    close: "关闭",
  },
  en: {
    sectionTitle: "Photos",
    meta: "{n} photos from Wikimedia Commons",
    imgAlt: "{title} ({license})",
    unattributed: "Unattributed",
    viewOriginal: "View original on Commons",
    prev: "Previous",
    next: "Next",
    close: "Close",
  },
});

export function PhotoStrip({ photos, mobileCover }: { photos: Photo[]; mobileCover?: string }) {
  const t = useCopy(COPY);
  const [openAt, setOpenAt] = useState<number | null>(null);

  const close = useCallback(() => setOpenAt(null), []);
  const step = useCallback(
    (d: number) => {
      setOpenAt((i) => {
        if (i === null) return i;
        return (i + d + photos.length) % photos.length;
      });
    },
    [photos.length],
  );

  useEffect(() => {
    if (openAt === null) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [openAt, close, step]);

  if (photos.length === 0) return null;

  const current = openAt === null ? null : photos[openAt];

  return (
    <section
      id="sec-photos"
      className="scroll-mt-12 rounded-lg border border-line bg-card p-4 shadow-card"
    >
      <SectionHead
        icon="photos"
        title={t("sectionTitle")}
        meta={t("meta", { n: photos.length })}
      />

      <div className="no-scrollbar flex snap-x gap-2.5 overflow-x-auto pb-1">
        {photos.map((p, i) => (
          <button
            key={p.pageUrl}
            type="button"
            onClick={() => setOpenAt(i)}
            title={`${p.title} · ${p.author ?? t("unattributed")} · ${p.license}`}
            className="group relative h-[146px] w-[224px] shrink-0 cursor-pointer snap-start overflow-hidden rounded-lg border border-line bg-obsidian-soft shadow-card transition-all duration-300 hover:border-brand/50 hover:shadow-card-lift sm:h-[108px] sm:w-[164px]"
          >
            <picture className="contents">
              {i === 0 && mobileCover && <source media="(max-width: 899px)" srcSet={mobileCover} />}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.thumbUrl}
                alt={t("imgAlt", { title: p.title, license: p.license })}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            </picture>
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-obsidian/70 via-transparent to-transparent" />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate px-2 pb-1.5 text-left text-ann font-medium text-card/90">
              {p.author ?? p.license}
            </span>
          </button>
        ))}
      </div>

      {current && (
        <div
          className="fixed inset-0 z-[1200] flex animate-fade-in flex-col items-center justify-center bg-obsidian/90 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          onClick={close}
        >
          <div
            className="animate-lightbox flex max-h-full w-full max-w-[1120px] flex-col items-center gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative flex w-full items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={current.thumbUrl}
                alt={t("imgAlt", { title: current.title, license: current.license })}
                className="max-h-[72vh] w-auto max-w-full rounded-stage border border-card/15 object-contain shadow-vault"
              />
            </div>

            <div className="glass-dark flex w-full max-w-[780px] flex-col items-center gap-3 rounded-stage border border-card/15 px-5 py-4 text-center text-aux text-card/75 sm:flex-row sm:justify-between sm:text-left">
              <div className="min-w-0">
                <div className="truncate text-body font-semibold text-card">{current.title}</div>
                <div className="mt-0.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-ann sm:justify-start">
                  <span>{current.author ?? t("unattributed")}</span>
                  <span className="text-card/35">·</span>
                  {current.licenseUrl ? (
                    <a
                      href={current.licenseUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="underline decoration-card/30 hover:text-sage"
                    >
                      {current.license}
                    </a>
                  ) : (
                    <span>{current.license}</span>
                  )}
                  <span className="text-card/35">·</span>
                  <a
                    href={current.pageUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-0.5 text-sage hover:underline"
                  >
                    <span>{t("viewOriginal")}</span>
                    <ArrowUpRightIcon className="size-3" />
                  </a>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label={t("prev")}
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-card/20 bg-card/10 text-card transition hover:bg-card/20"
                >
                  <ChevronLeftIcon className="size-4" />
                </button>
                <span className="min-w-[44px] text-center font-mono text-ann tabular-nums text-card/70">
                  {(openAt ?? 0) + 1} / {photos.length}
                </span>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label={t("next")}
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-card/20 bg-card/10 text-card transition hover:bg-card/20"
                >
                  <ChevronRightIcon className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={close}
                  aria-label={t("close")}
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full bg-blaze text-card transition hover:bg-blaze/90"
                >
                  <CloseIcon className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
