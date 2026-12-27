"use client";

/**
 * 路线卡片视觉头（实景摄影 × 地形图一键切换）
 * ============================================
 *
 * 有实景摄影时默认呈现真实山地照片（附 CC 署名、地区与海拔毛玻璃胶囊），
 * 点击右下角悬浮胶囊可在原位丝滑切换为实时交互地形图；
 * 无照片的路线直接呈现地形图。
 */

import { useState } from "react";

import { CameraIcon, MapIcon, MountainIcon } from "@/components/Icons";
import { RouteMap } from "@/components/RouteMap";
import { useCopy } from "@/i18n/client";
import { copy } from "@/i18n/copy";
import type { MapGeometry } from "@/lib/geometry-preview";
import type { Photo } from "@/lib/schema";

const COPY = copy({
  zh: {
    photo: "实景",
    map: "地图",
    toggleAria: "切换实景与地图视图",
    altBadge: "最高海拔",
  },
  en: {
    photo: "Photo",
    map: "Map",
    toggleAria: "Toggle photo and map view",
    altBadge: "Max elev",
  },
});

interface Props {
  geometry: MapGeometry;
  photos: Photo[];
  name: string;
  regionLabel: string;
  altitudeLabel: string;
}

export function RouteVisualHeader({
  geometry,
  photos,
  name,
  regionLabel,
  altitudeLabel,
}: Props) {
  const t = useCopy(COPY);
  const hasPhoto = photos.length > 0;
  const [mode, setMode] = useState<"photo" | "map">(hasPhoto ? "photo" : "map");
  const cover = photos[0];

  if (!hasPhoto) {
    return (
      <div className="relative p-2.5 pb-0">
        <RouteMap geometry={geometry} name={name} height={206} />
      </div>
    );
  }

  return (
    <div className="relative p-2 pb-0 sm:p-2.5 sm:pb-0">
      <div className="relative h-[226px] w-full overflow-hidden rounded-lg bg-obsidian-soft sm:h-[206px]">
        {mode === "photo" && cover ? (
          <div className="relative h-full w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cover.thumbUrl}
              alt={cover.title || name}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-obsidian/75 via-obsidian/10 to-obsidian/35" />

            {/* 顶部浮标：地区 + 最高海拔 */}
            <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
              <span className="glass-dark inline-flex items-center gap-1 rounded-full border border-card/15 px-2.5 py-0.5 text-ann font-medium text-card">
                <MountainIcon className="size-3 text-sage" />
                <span>{regionLabel}</span>
              </span>
              <span
                className="glass-dark rounded-full border border-card/15 px-2.5 py-0.5 font-mono text-ann font-semibold tabular-nums text-sage"
                title={t("altBadge")}
              >
                {altitudeLabel}
              </span>
            </div>

            {/* 左下角 CC 署名 */}
            <span className="pointer-events-none absolute bottom-2.5 left-2.5 max-w-[54%] truncate rounded-full bg-obsidian/55 px-2 py-0.5 text-ann text-card/75 backdrop-blur-sm">
              {cover.author ?? cover.license}
            </span>
          </div>
        ) : (
          <div className="relative z-[3] h-full w-full">
            <RouteMap geometry={geometry} name={name} height={206} />
          </div>
        )}

        {/* 实景 / 地图 毛玻璃切换开关：地图模式下停靠右上角，避开 Leaflet 右下角署名 */}
        <div
          role="group"
          aria-label={t("toggleAria")}
          className={`glass-dark absolute right-2.5 z-[4] inline-flex items-center rounded-full border border-card/20 p-0.5 shadow-card transition-all ${
            mode === "map" ? "top-2.5" : "bottom-2.5"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMode("photo");
            }}
            aria-pressed={mode === "photo"}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-ann font-medium transition ${
              mode === "photo"
                ? "bg-card text-obsidian"
                : "text-card/80 hover:text-card"
            }`}
          >
            <CameraIcon className="size-3" />
            <span>{t("photo")}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMode("map");
            }}
            aria-pressed={mode === "map"}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-ann font-medium transition ${
              mode === "map"
                ? "bg-card text-obsidian"
                : "text-card/80 hover:text-card"
            }`}
          >
            <MapIcon className="size-3" />
            <span>{t("map")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
