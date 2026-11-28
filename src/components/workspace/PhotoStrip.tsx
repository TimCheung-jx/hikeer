"use client";

/**
 * 路线实景照片。
 *
 * **为什么每张图都挂着作者和许可**
 *
 * 图片来自 Wikimedia Commons，绝大多数是 CC 授权 —— 署名是使用条件，
 * 不是礼貌。缩略图上有 title 提示，灯箱里给完整署名 + 可点的协议链接 +
 * 原文件页，三样齐全才算合规展示。这也是本项目「每条信息都能追溯」
 * 的规矩在图片上的延伸：你可以点进任意一张图，看它到底是谁拍的、
 * 按什么协议授权、什么时候采的。
 *
 * **为什么没有照片时不渲染**
 *
 * `photos` 为空表示这条线还没采到可用的实景图（不是「没有风景」）。
 * 渲染一个空画廊、或者放一张占位图，都会让人以为产品坏了或者图片丢了。
 * 干脆不出现 —— 入口在哪由内容自己决定。
 */

import { useCallback, useEffect, useState } from "react";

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

export function PhotoStrip({ photos }: { photos: Photo[] }) {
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
    // 灯箱打开时锁住背景滚动，否则在手机上滑图会带着整页跑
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
      className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
    >
      <SectionHead
        icon="photos"
        title={t("sectionTitle")}
        meta={t("meta", { n: photos.length })}
      />

      <div className="flex snap-x gap-2 overflow-x-auto pb-1">
        {photos.map((p, i) => (
          <button
            key={p.pageUrl}
            type="button"
            onClick={() => setOpenAt(i)}
            title={`${p.title} · ${p.author ?? t("unattributed")} · ${p.license}`}
            className="group relative h-[86px] w-[124px] shrink-0 snap-start overflow-hidden rounded-lg border border-line bg-line-soft"
          >
            {/* 用原生 img 而不是 next/image：图来自 Commons 的 thumb CDN，
                导流优化收益很低，而 next/image 要为这个外部域名配 remotePatterns、
                还要在托管环境跑图片优化，得不偿失 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={p.thumbUrl}
              alt={t("imgAlt", { title: p.title, license: p.license })}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/55 to-transparent px-1.5 pb-1 text-ann text-white/85">
              {p.author ?? p.license}
            </span>
          </button>
        ))}
      </div>

      {current && (
        <div
          className="fixed inset-0 z-[1200] flex flex-col items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          onClick={close}
        >
          <div className="flex max-h-full w-full max-w-[1100px] flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={current.thumbUrl}
              alt={t("imgAlt", { title: current.title, license: current.license })}
              className="max-h-[74vh] w-auto max-w-full rounded-lg object-contain shadow-card-lift"
            />
            <div className="w-full text-center text-aux text-white/70">
              <div className="text-white/90">{current.title}</div>
              <div className="mt-1">
                {current.author ?? t("unattributed")} ·{" "}
                {current.licenseUrl ? (
                  <a
                    href={current.licenseUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline decoration-white/30 hover:text-white"
                  >
                    {current.license}
                  </a>
                ) : (
                  current.license
                )}{" "}
                ·{" "}
                <a
                  href={current.pageUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="underline decoration-white/30 hover:text-white"
                >
                  {t("viewOriginal")}
                </a>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => step(-1)}
                className="rounded-md border border-white/25 px-3 py-1 text-aux text-white/80 hover:bg-white/10"
              >
                {t("prev")}
              </button>
              <span className="text-aux text-white/50">
                {(openAt ?? 0) + 1} / {photos.length}
              </span>
              <button
                type="button"
                onClick={() => step(1)}
                className="rounded-md border border-white/25 px-3 py-1 text-aux text-white/80 hover:bg-white/10"
              >
                {t("next")}
              </button>
              <button
                type="button"
                onClick={close}
                className="rounded-md bg-white/15 px-3 py-1 text-aux text-white/90 hover:bg-white/25"
              >
                {t("close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
