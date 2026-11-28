import type { ReactNode } from "react";

import { SectionHead } from "@/components/workspace/SectionHead";
import { UNKNOWN } from "@/lib/display";
import type { Route } from "@/lib/schema";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";

/**
 * 怎么去 · 住哪
 * ============
 *
 * 旧版是一张卡里塞五格键值 + 一段交通说明 + 三条住宿 + 脚注 ——
 * 五格键值里"需包车"和"最近机场"是同样的重量，读的人得自己挑。
 *
 * 现在只留四个真正决定行程的格子（机场 / 城市 / 车程 / 自驾），
 * 交通说明只显示**第一句**（通常就是"打车 30 分钟、600-800"那句最有用），
 * 其余（marshrutka、出山搭车、包车）折进 details。
 */

const COPY = copy({
  zh: {
    sectionTitle: "到达与住宿",
    lodgingMeta: "{n} 个可住点",
    tileAirport: "最近机场",
    tileCity: "最近城市",
    tileDrive: "进城车程",
    tileSelfDrive: "可自驾",
    driveHours: "{n} 小时",
    driveOk: "可以",
    driveNo: "不可以",
    expandNote: "展开交通细节",
    lodgingTitle: "起终点附近可住",
    lodgingSource: "OSM 标注 · 无价格与评价",
    lodgingNear: "{at}附近",
    osmView: "在 OpenStreetMap 上查看「{name}」",
    charter: "需包车：",
    charterYes: "需要",
    charterNo: "不需要",
    campsAlong: "　沿线营地 {n} 处",
  },
  en: {
    sectionTitle: "Getting there & lodging",
    lodgingMeta: "{n} places to stay",
    tileAirport: "Nearest airport",
    tileCity: "Nearest city",
    tileDrive: "Drive from city",
    tileSelfDrive: "Self-drive",
    driveHours: "{n} h",
    driveOk: "Yes",
    driveNo: "No",
    expandNote: "Transport details",
    lodgingTitle: "Places to stay near start/end",
    lodgingSource: "OSM data · no prices or ratings",
    lodgingNear: "Near {at}",
    osmView: 'View "{name}" on OpenStreetMap',
    charter: "Charter needed: ",
    charterYes: "Yes",
    charterNo: "No",
    campsAlong: " · {n} camps along the route",
  },
});

const TILE_ICONS: Record<string, ReactNode> = {
  plane: <path d="M2.5 12.5 18 5.5l-3 6-5.5 2 1.5 4.5-2.5-.5-1.5-3-4.5 2Z" />,
  city: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <circle cx="10.5" cy="10.5" r="2" />
    </>
  ),
  clock: (
    <>
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="M10.5 6.5v4.2l2.6 1.6" />
    </>
  ),
  car: (
    <>
      <path d="M3 13.5h15M4.5 13.5v2.2M16.5 13.5v2.2" />
      <path d="M4.8 13.5 6 9.4a1.6 1.6 0 0 1 1.5-1.1h6a1.6 1.6 0 0 1 1.5 1.1l1.2 4.1" />
      <circle cx="7" cy="11.5" r="0.6" />
      <circle cx="14" cy="11.5" r="0.6" />
    </>
  ),
};

function TileIcon({ name }: { name: keyof typeof TILE_ICONS }) {
  return (
    <svg
      viewBox="0 0 21 21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-3.5 w-3.5 text-ink-faint"
    >
      {TILE_ICONS[name]}
    </svg>
  );
}

/** 第一句之后的部分（把交通细节折起来） */
function splitNote(note: string): { first: string; rest: string } {
  const idx = note.search(/[。；]/);
  if (idx === -1) return { first: note, rest: "" };
  return { first: note.slice(0, idx + 1), rest: note.slice(idx + 1).trim() };
}

export function AccessCard({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { access } = route;
  const { first, rest } = access.note ? splitNote(access.note) : { first: "", rest: "" };

  const tiles: { k: string; v: string | null; icon: keyof typeof TILE_ICONS }[] = [
    { k: t("tileAirport"), v: access.nearestAirport, icon: "plane" },
    { k: t("tileCity"), v: access.nearestCity, icon: "city" },
    {
      k: t("tileDrive"),
      v:
        access.driveHoursFromCity === null
          ? null
          : t("driveHours", { n: access.driveHoursFromCity }),
      icon: "clock",
    },
    {
      k: t("tileSelfDrive"),
      v:
        access.selfDriveOk === null
          ? null
          : access.selfDriveOk
            ? t("driveOk")
            : t("driveNo"),
      icon: "car",
    },
  ];

  return (
    <section
      id="sec-access"
      className="scroll-mt-12 rounded-lg border border-line bg-card p-3.5 shadow-card"
    >
      <SectionHead
        icon="access"
        title={t("sectionTitle")}
        meta={
          access.lodging.length > 0 ? t("lodgingMeta", { n: access.lodging.length }) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.k} className="min-w-0 rounded-md border border-line-soft px-2.5 py-1.5">
            <div className="flex items-center gap-1 text-ann text-ink-faint">
              <TileIcon name={tile.icon} />
              <span className="truncate">{tile.k}</span>
            </div>
            <div
              className={`mt-0.5 truncate text-body font-semibold ${
                tile.v === null ? "italic text-ink-faint/80" : "text-ink"
              }`}
              title={tile.v ?? undefined}
            >
              {tile.v ?? UNKNOWN}
            </div>
          </div>
        ))}
      </div>

      {first && (
        <div className="mt-2 text-body leading-snug text-ink-soft">
          {first}
          {rest && (
            <details className="mt-1 inline">
              <summary className="cursor-pointer list-none text-ann font-medium text-ink-faint transition hover:text-ink-soft [&::-webkit-details-marker]:hidden">
                {t("expandNote")} <span aria-hidden>▾</span>
              </summary>
              <span className="mt-1.5 block text-aux leading-relaxed text-ink-soft">{rest}</span>
            </details>
          )}
        </div>
      )}

      {access.lodging.length > 0 && (
        <div className="mt-2.5 border-t border-line-soft pt-2">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-aux font-medium text-ink-faint">{t("lodgingTitle")}</p>
            <p className="text-ann text-ink-faint/80">{t("lodgingSource")}</p>
          </div>
          <ul className="mt-1 space-y-1">
            {access.lodging.map((l) => (
              <li
                key={`${l.name}-${l.at}-${l.url}`}
                className="flex items-baseline gap-2 text-aux"
              >
                <span
                  className="w-8 shrink-0 text-ann text-ink-faint"
                  // `l.at` 是可翻译的数据字段（起点/Start），标题只补一个「附近」，
                  // 不按数据值分支 —— 否则英文覆盖层把值译成 Start 后判断就失效了。
                  title={t("lodgingNear", {
                    at: locale === "en" ? l.at.toLowerCase() : l.at,
                  })}
                >
                  {l.at}
                </span>
                <span className="w-12 shrink-0 text-right font-mono tabular-nums text-ann text-ink-faint">
                  {l.distanceKm.toFixed(1)}km
                </span>
                <span className="shrink-0 rounded-full border border-line px-1 text-ann text-ink-faint">
                  {l.kind}
                </span>
                <a
                  href={l.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="min-w-0 truncate text-ink-soft underline-offset-2 hover:text-brand hover:underline"
                  title={t("osmView", { name: l.name })}
                >
                  {l.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 需包车：放到底部一行，与住宿脚注同级 —— 它是"落地之后怎么走"的细节，
          不该和"最近机场"抢同一行的重量 */}
      {access.charterNeeded !== null && (
        <p className="mt-2 border-t border-line-soft pt-2 text-ann text-ink-faint">
          {t("charter")}
          <b className="font-medium text-ink-soft">
            {access.charterNeeded ? t("charterYes") : t("charterNo")}
          </b>
          {route.logistics.camps.length > 0 &&
            t("campsAlong", { n: route.logistics.camps.length })}
        </p>
      )}

      {tiles.every((tile) => tile.v === null) && !first && (
        <p className="mt-2 text-body text-ink-faint">{UNKNOWN}</p>
      )}
    </section>
  );
}
