"use client";

import { useState } from "react";

import { Metric, Tag, type TagTone } from "@/components/Tag";
import { UNKNOWN } from "@/lib/display";
import type { AltitudeDay, Camp } from "@/lib/schema";
import type { TrackPoint } from "@/lib/trackmath";
import { copy } from "@/i18n/copy";
import { useCopy, useNumber } from "@/i18n/client";

/**
 * 每日行程
 * ========
 *
 * 用户的要求很直接：这一块**太占地方**了。旧版每天一张卡，卡里两行文字，
 * 三天就是 450px —— 而一张卡里真正有用的只有五个数字。
 *
 * 现在每天一行（约 40px），行内是「D 徽标 + 当日剖面 + 里程/爬升 + 宿营地 + 标签」：
 *   · 剖面用 `geometry.elevation` 在当日里程区间里取点画出来 ——
 *     这是右栏唯一能"看见"当天形状的地方，比四个数字更直观；
 *   · 点一行 = 选中该天（地图与剖面同步高亮）**并展开当天详情**；
 *     再点一次收起。
 *
 * ── 标签的纪律（没变）──
 * 每个标签都来自已有字段的直接读取或算术，没有一个是推断出来的：
 *   `宿 X`      campName（直接读）
 *   `+1,860m`   上一晚营地 → 今晚营地的净海拔变化（算术）
 *   `宿营/有客栈` camps.hasLodge（直接读）
 *   `全线最高`   当日最高 == 全线最高（直接比）
 * 我们不给一天贴「轻松/艰苦」这种标签 —— 那取决于个人体能和当时的天气。
 */

const COPY = copy({
  zh: {
    empty: "逐日行程尚未核到。",
    gapSummary:
      "{withGaps} / {total} 天的部分字段未核实（共 {count} 项）—— 展开某一天可以看具体缺哪几项。",

    /* 缺字段名。列表顺序固定，汇总与行内详情共用同一份口径 */
    fieldDistance: "里程",
    fieldAscent: "爬升",
    fieldMaxAlt: "当日最高",
    fieldCampAlt: "营地海拔",
    fieldCampName: "营地名",
    listJoin: "、",

    tagLodge: "有客栈",
    tagLodgeTitle: "该晚有住宿点，可轻装",
    tagCamp: "需扎营",
    tagCampTitle: "该晚没有住宿点",
    tagHighPoint: "全线最高 {alt}m",
    tagHighPointTitle: "当日最高海拔等于本线最高点 —— 通常是翻垭口的那天",
    tagNetGain: "净升 {n}m",
    tagNetLoss: "净降 {n}m",
    tagNetTitle: "与前一晚营地相比的净海拔变化",

    nightAt: "宿 ",

    metricDistance: "里程",
    metricTotalAscent: "累计爬升",
    metricDayMax: "当日最高",
    metricCampAlt: "营地海拔",
    metricNetChange: "较前日净变化",
    metricCampWater: "营地水源",
    metricCampCondition: "营地条件",
    metricCampLodge: "营地住宿",
    lodgeYes: "有客栈",
    lodgeNo: "需自扎营",

    missingNoteA: "这一天的",
    missingNoteB: "我们没找到可靠出处，所以留空 —— 不是「零」，是「不知道」。",
  },
  en: {
    empty: "Day-by-day itinerary not verified yet.",
    gapSummary:
      "{withGaps} of {total} days have some unverified fields ({count} in total) — expand a day to see which.",

    fieldDistance: "distance",
    fieldAscent: "ascent",
    fieldMaxAlt: "day's high point",
    fieldCampAlt: "camp elevation",
    fieldCampName: "camp name",
    listJoin: ", ",

    tagLodge: "Lodge",
    tagLodgeTitle: "There's accommodation here — you can go light",
    tagCamp: "Camping",
    tagCampTitle: "No accommodation here",
    tagHighPoint: "Route high {alt} m",
    tagHighPointTitle: "The day's high point equals the route's highest — usually the pass day",
    tagNetGain: "Net gain {n} m",
    tagNetLoss: "Net loss {n} m",
    tagNetTitle: "Net elevation change from the previous night's camp",

    nightAt: "Sleeping at ",

    metricDistance: "Distance",
    metricTotalAscent: "Total ascent",
    metricDayMax: "Day's high",
    metricCampAlt: "Camp elevation",
    metricNetChange: "Net change from previous day",
    metricCampWater: "Camp water",
    metricCampCondition: "Camp conditions",
    metricCampLodge: "Camp lodging",
    lodgeYes: "Lodge available",
    lodgeNo: "Camping required",

    missingNoteA: "We couldn't find a reliable source for the",
    missingNoteB:
      "of this day, so it's left blank — not “zero”, but “unknown”.",
  },
});

/** 这一天缺哪些字段。返回文案键而不是中文，渲染时才按语言取 */
function missingFields(d: AltitudeDay): string[] {
  const missing: string[] = [];
  if (d.distanceKm === null) missing.push("fieldDistance");
  if (d.ascentM === null) missing.push("fieldAscent");
  if (d.maxAltM === null) missing.push("fieldMaxAlt");
  if (d.campAltM === null) missing.push("fieldCampAlt");
  if (d.campName === null) missing.push("fieldCampName");
  return missing;
}

interface Props {
  days: AltitudeDay[];
  camps: Camp[];
  /** 全线最高海拔，用于识别"垭口日" */
  routeMaxAlt: number | null;
  activeDay: number | null;
  onSelect: (day: number | null) => void;
  /** 地图联动是否可用。不可用时只展示，不做可选态 */
  selectable?: boolean;
  /** 沿里程轴的地形剖面（与 dayRanges 同一根里程轴） */
  profile?: TrackPoint[];
  /** 每日里程区间（累计里程，km） */
  dayRanges?: { day: number; from: number; to: number }[];
}

const SPARK_W = 56;
const SPARK_H = 24;
const SPARK_PAD = 2.5;
const SPARK_MAX_POINTS = 40;

/**
 * 当日剖面的折线路径。
 *
 * 只取落在当日里程区间内的采样点（端点各放宽 0.05km，避免边界点落空），
 * 再把 ele 归一化到 24px 高的画布里。点数超过 40 就等距抽稀 ——
 * 56px 宽的图上 40 个点已经比像素还密，再多只是浪费。
 */
function sparkPaths(
  profile: TrackPoint[] | undefined,
  from: number,
  to: number,
): { line: string; area: string } | null {
  if (!profile || profile.length < 2 || !(to > from)) return null;

  const within = profile.filter((p) => p.dist >= from - 0.05 && p.dist <= to + 0.05);
  const step = Math.max(1, Math.ceil(within.length / SPARK_MAX_POINTS));
  const sampled = within.filter((_, i) => i % step === 0 || i === within.length - 1);
  if (sampled.length < 2) return null;

  const ees = sampled.map((p) => p.ele).filter((e): e is number => e !== null);
  if (ees.length < 2) return null;

  const min = Math.min(...ees);
  const max = Math.max(...ees);
  const span = max - min || 1;

  const coords = sampled.map((p) => {
    const x = ((p.dist - from) / (to - from)) * SPARK_W;
    const ele = p.ele ?? min;
    const y = SPARK_H - SPARK_PAD - ((ele - min) / span) * (SPARK_H - SPARK_PAD * 2);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });

  const line = `M ${coords.join(" L ")}`;
  const area = `${line} L ${SPARK_W} ${SPARK_H} L 0 ${SPARK_H} Z`;
  return { line, area };
}

/**
 * 把营地水源说明压成一个短标签。
 *
 * 取第一个逗号 / 句号 / 括号前的短句（「无可靠水源，需自带」→「无可靠水源」），
 * 仍超长就截断加省略号。原则：标签本身要能回答「能不能在这里补水」，
 * 而不是只标一个「水源」再让用户去猜。
 */
function waterChip(text: string): string {
  const head = text.split(/[，,。；;（(：:]/)[0]?.trim() || text;
  return head.length > 12 ? `${head.slice(0, 12)}…` : head;
}

export function DayItinerary({
  days,
  camps,
  routeMaxAlt,
  activeDay,
  onSelect,
  selectable = true,
  profile,
  dayRanges,
}: Props) {
  const t = useCopy(COPY);
  const fmt = useNumber();
  const [openDay, setOpenDay] = useState<number | null>(null);

  if (days.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-2.5 text-aux leading-relaxed text-ink-faint">
        {t("empty")}
      </p>
    );
  }

  const campOf = (name: string | null, day: number): Camp | undefined =>
    camps.find((c) => c.name === name) ?? camps.find((c) => c.day === day);

  const rangeOf = (day: number) => dayRanges?.find((r) => r.day === day);

  /*
   * 缺口统计**只在列表顶部说一次**。
   * 旧版每一行都挂一个「N 项未核实」，四天就出现四遍同样的红字 ——
   * 一个总数加一句指路更清楚。
   */
  const missingByDay = days.map(missingFields);
  const daysWithMissing = missingByDay.filter((m) => m.length > 0).length;
  const totalMissing = missingByDay.reduce((n, m) => n + m.length, 0);

  return (
    <div>
      {daysWithMissing > 0 && (
        <p className="mb-1.5 text-ann leading-relaxed text-ink-faint">
          {t("gapSummary", {
            withGaps: daysWithMissing,
            total: days.length,
            count: totalMissing,
          })}
        </p>
      )}

      <div className="divide-y divide-line-soft">
        {days.map((d, i) => {
          const prev = i > 0 ? days[i - 1] : null;
          const camp = campOf(d.campName, d.day);
          const on = activeDay === d.day;
          const open = openDay === d.day;
          const range = rangeOf(d.day);
          const spark = range ? sparkPaths(profile, range.from, range.to) : null;

          // 净海拔变化：昨晚营地 → 今晚营地。任一端缺失就不算，不猜
          const netM =
            d.campAltM !== null && prev?.campAltM != null ? d.campAltM - prev.campAltM : null;

          const tags: { text: string; tone: TagTone; title: string }[] = [];
          if (camp?.hasLodge === true) {
            tags.push({ text: t("tagLodge"), tone: "ok", title: t("tagLodgeTitle") });
          } else if (camp?.hasLodge === false) {
            tags.push({ text: t("tagCamp"), tone: "muted", title: t("tagCampTitle") });
          }
          if (camp?.water) {
            /*
              旧版这里固定显示「水源」二字，只把原文塞进 title ——
              手机上标题没有 hover，于是「无可靠水源，需自带」
              「无水，需背夫携带」也会被读成「这里有水」。
              现在直接把原文的首句压进标签，完整句子留在 title 和当日详情里。
            */
            tags.push({ text: waterChip(camp.water), tone: "muted", title: camp.water });
          }
          const isHighPoint = d.maxAltM !== null && routeMaxAlt !== null && d.maxAltM >= routeMaxAlt;
          if (isHighPoint) {
            tags.push({
              text: t("tagHighPoint", { alt: fmt(d.maxAltM!) }),
              tone: "danger",
              title: t("tagHighPointTitle"),
            });
          }
          if (netM !== null && Math.abs(netM) >= 500) {
            tags.push({
              text: netM > 0
                ? t("tagNetGain", { n: fmt(Math.abs(netM)) })
                : t("tagNetLoss", { n: fmt(Math.abs(netM)) }),
              tone: netM > 0 ? "warn" : "muted",
              title: t("tagNetTitle"),
            });
          }

          const missing = missingByDay[i];

          return (
            <div key={d.day} className={on ? "bg-brand-soft/40" : ""}>
              {/* 行：点它 = 选中该天（地图与剖面同步高亮）+ 展开当天详情 */}
              <button
                type="button"
                disabled={!selectable}
                onClick={() => {
                  if (!selectable) return;
                  onSelect(on ? null : d.day);
                  setOpenDay(open ? null : d.day);
                }}
                aria-expanded={open}
                className={`flex w-full items-center gap-2.5 py-2 pl-1.5 pr-1 text-left transition ${
                  selectable ? "cursor-pointer hover:bg-paper" : "cursor-default"
                }`}
              >
                <span
                  className={`w-6 shrink-0 rounded-md py-0.5 text-center font-mono text-ann font-semibold transition ${
                    on ? "bg-brand text-white" : "bg-line-soft text-ink-soft"
                  }`}
                >
                  D{d.day}
                </span>

                {/* 当日剖面。没有几何数据时留白，不画假折线 */}
                <svg
                  width={SPARK_W}
                  height={SPARK_H}
                  viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
                  className="hidden shrink-0 sm:block"
                  aria-hidden="true"
                >
                  {spark ? (
                    <>
                      <path d={spark.area} fill="currentColor" className="text-brand/10" />
                      <path
                        d={spark.line}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.2"
                        strokeLinejoin="round"
                        className={on ? "text-brand" : "text-brand/60"}
                      />
                    </>
                  ) : (
                    <line
                      x1="2"
                      y1={SPARK_H - 4}
                      x2={SPARK_W - 2}
                      y2={SPARK_H - 4}
                      stroke="currentColor"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                      className="text-line"
                    />
                  )}
                </svg>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono text-aux tabular-nums text-ink-soft">
                    <span>
                      <b className="text-body font-semibold text-ink">
                        {d.distanceKm === null ? UNKNOWN : `${d.distanceKm}`}
                      </b>
                      <span className="ml-0.5 text-ann text-ink-faint">km</span>
                    </span>
                    <span>
                      ↑
                      <b className="font-semibold text-ink-soft">
                        {d.ascentM === null ? UNKNOWN : fmt(d.ascentM)}
                      </b>
                      <span className="ml-0.5 text-ann text-ink-faint">m</span>
                    </span>
                    {d.campName && (
                      <span className="min-w-0 truncate font-sans text-ann text-ink-faint">
                        {t("nightAt")}
                        <b className="font-medium text-ink-soft">{d.campName}</b>
                        {d.campAltM !== null && (
                          <span className="ml-1 font-mono tabular-nums">
                            {fmt(d.campAltM)}m
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  {tags.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {tags.map((tag) => (
                        <Tag key={tag.text} tone={tag.tone} title={tag.title} dense>
                          {tag.text}
                        </Tag>
                      ))}
                    </div>
                  )}
                </div>

                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`shrink-0 text-ink-faint transition-transform duration-200 ${open ? "rotate-180" : ""}`}
                >
                  <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
                </svg>
              </button>

              {/* 展开的当天详情：保留原来的 8 个字段 + 备注 + 缺口说明 */}
              {open && (
                <div className="pb-2.5 pl-1.5 pr-1">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md bg-paper px-2.5 py-2 sm:grid-cols-4">
                    <Metric
                      emptyLabel={t("unverified")}
                      label={t("metricDistance")}
                      value={d.distanceKm === null ? null : `${d.distanceKm} km`}
                    />
                    <Metric
                      emptyLabel={t("unverified")}
                      label={t("metricTotalAscent")}
                      value={d.ascentM === null ? null : `${fmt(d.ascentM)} m`}
                    />
                    <Metric
                      emptyLabel={t("unverified")}
                      label={t("metricDayMax")}
                      value={d.maxAltM === null ? null : `${fmt(d.maxAltM)} m`}
                    />
                    <Metric
                      emptyLabel={t("unverified")}
                      label={t("metricCampAlt")}
                      value={d.campAltM === null ? null : `${fmt(d.campAltM)} m`}
                      strong
                    />
                    <Metric
                      emptyLabel={t("unverified")}
                      label={t("metricNetChange")}
                      value={
                        netM === null
                          ? null
                          : `${netM > 0 ? "+" : "−"}${fmt(Math.abs(netM))} m`
                      }
                    />
                    <Metric emptyLabel={t("unverified")} label={t("metricCampWater")} value={camp?.water ?? null} />
                    <Metric emptyLabel={t("unverified")} label={t("metricCampCondition")} value={camp?.condition ?? null} />
                    <Metric
                      emptyLabel={t("unverified")}
                      label={t("metricCampLodge")}
                      value={
                        camp?.hasLodge === null || camp?.hasLodge === undefined
                          ? null
                          : camp.hasLodge
                            ? t("lodgeYes")
                            : t("lodgeNo")
                      }
                    />
                  </div>

                  {d.note && (
                    <p className="mt-2 rounded-md bg-paper px-2.5 py-1.5 text-aux leading-relaxed text-ink-soft">
                      {d.note}
                    </p>
                  )}

                  {missing.length > 0 && (
                    <p className="mt-1.5 text-ann leading-relaxed text-ink-faint">
                      {t("missingNoteA")}{" "}
                      <b className="font-medium text-ink-soft">
                        {missing.map((k) => t(k)).join(t("listJoin"))}
                      </b>{" "}
                      {t("missingNoteB")}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
