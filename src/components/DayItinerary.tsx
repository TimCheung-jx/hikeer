"use client";

import { Disclosure, Metric, Tag, TagRow, type TagTone } from "@/components/Tag";
import { UNKNOWN } from "@/lib/display";
import type { AltitudeDay, Camp } from "@/lib/schema";

/**
 * 每日行程
 * ========
 *
 * 用户要求把这一块从表格重构成「带状态标签、折叠详情」的组件。
 *
 * ── 两个真实问题 ──
 *
 * ① 原来它是一张 `<table>`：六列数字挤在窄屏上要横向滚动，
 *    而户外场景里手机是主要设备。表格适合"横向对比"，但看行程时
 *    人其实是**逐天往下读**的 —— 那就该是卡片列表。
 *
 * ② 更糟的是**同一件事在页面上出现了两遍**：地图上方有一排日按钮，
 *    下面又有一张逐日表格。两处各自维护，点一个不会影响另一个。
 *    现在合并成这一个组件，它同时承担"选择器"和"展示"两个职责。
 *
 * ── 标签的纪律 ──
 *
 * 这里的每个标签都来自**已有字段的直接读取或算术**，没有一个是推断出来的
 * 「难度等级」：
 *   `+1,860m`   上一晚营地 → 今晚营地的净海拔变化（算术）
 *   `宿营/有客栈` camps.hasLodge（直接读）
 *   `全线最高`   当日最高 == 全线最高（直接比）
 *   `部分未核实` 字段为 null（直接读）
 * 我们不给一天贴「轻松/艰苦」这种标签 —— 那取决于个人的体能和当时的天气，
 * 不是数据能回答的。
 */

interface Props {
  days: AltitudeDay[];
  camps: Camp[];
  /** 全线最高海拔，用于识别"垭口日" */
  routeMaxAlt: number | null;
  activeDay: number | null;
  onSelect: (day: number | null) => void;
  /** 地图联动是否可用。不可用时只展示，不做可选态 */
  selectable?: boolean;
}

export function DayItinerary({
  days,
  camps,
  routeMaxAlt,
  activeDay,
  onSelect,
  selectable = true,
}: Props) {
  if (days.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-faint">
        逐日行程尚未核到。
      </p>
    );
  }

  const campOf = (name: string | null, day: number): Camp | undefined =>
    camps.find((c) => c.name === name) ?? camps.find((c) => c.day === day);

  return (
    <div className="space-y-2">
      {days.map((d, i) => {
        const prev = i > 0 ? days[i - 1] : null;
        const camp = campOf(d.campName, d.day);
        const on = activeDay === d.day;

        // 净海拔变化：昨晚营地 → 今晚营地。任一端缺失就不算，不猜
        const netM =
          d.campAltM !== null && prev?.campAltM != null ? d.campAltM - prev.campAltM : null;

        const tags: { text: string; tone: TagTone; title: string }[] = [];

        // 营地类型 —— 直接读 camps
        if (camp?.hasLodge === true) {
          tags.push({ text: "有客栈", tone: "ok", title: "该晚有住宿点，可轻装" });
        } else if (camp?.hasLodge === false) {
          tags.push({ text: "需扎营", tone: "muted", title: "该晚没有住宿点" });
        }
        if (camp?.water) {
          tags.push({ text: "水源", tone: "muted", title: camp.water });
        }

        // 全线最高点所在的那天
        const isHighPoint =
          d.maxAltM !== null && routeMaxAlt !== null && d.maxAltM >= routeMaxAlt;
        if (isHighPoint) {
          tags.push({
            text: `全线最高 ${d.maxAltM!.toLocaleString()}m`,
            tone: "danger",
            title: "当日最高海拔等于本线最高点 —— 通常是翻垭口的那天",
          });
        }
        if (netM !== null && Math.abs(netM) >= 500) {
          tags.push({
            text: `净${netM > 0 ? "升" : "降"} ${Math.abs(netM).toLocaleString()}m`,
            tone: netM > 0 ? "warn" : "muted",
            title: "与前一晚营地相比的净海拔变化",
          });
        }

        // 资料缺口要显式标出，而不是留个「—」让人以为不重要
        const missing: string[] = [];
        if (d.distanceKm === null) missing.push("里程");
        if (d.ascentM === null) missing.push("爬升");
        if (d.campAltM === null) missing.push("营地海拔");
        if (d.campName === null) missing.push("营地名");
        if (missing.length > 0) {
          tags.push({
            text: `${missing.length} 项未核实`,
            tone: "unknown",
            title: `以下字段没有找到可靠出处：${missing.join("、")}`,
          });
        }

        return (
          <div
            key={d.day}
            className={`overflow-hidden rounded-xl border bg-card transition ${
              on ? "border-brand ring-1 ring-brand/25" : "border-line"
            }`}
          >
            {/* 标题行：点它选中该天（地图与剖面同步高亮） */}
            <button
              type="button"
              disabled={!selectable}
              onClick={() => selectable && onSelect(on ? null : d.day)}
              className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-left transition ${
                selectable ? "cursor-pointer hover:bg-paper" : "cursor-default"
              }`}
            >
              <span
                className={`shrink-0 font-mono text-[13px] font-semibold ${
                  on ? "text-brand" : "text-ink"
                }`}
              >
                D{d.day}
              </span>

              {/* 四个核心数字。未核实的显示「—」但保留位位，避免列错位 */}
              <span className="flex items-baseline gap-2.5 font-mono text-[12px] tabular-nums text-ink-soft">
                <span>
                  {d.distanceKm === null ? UNKNOWN : `${d.distanceKm}`}
                  <span className="ml-0.5 text-[10px] text-ink-faint">km</span>
                </span>
                <span>
                  ↑{d.ascentM === null ? UNKNOWN : d.ascentM.toLocaleString()}
                  <span className="ml-0.5 text-[10px] text-ink-faint">m</span>
                </span>
                <span className="text-ink-faint">
                  最高{" "}
                  <span className="text-ink-soft">
                    {d.maxAltM === null ? UNKNOWN : d.maxAltM.toLocaleString()}
                  </span>
                </span>
                <span className="text-ink-faint">
                  营地{" "}
                  <span className="font-semibold text-ink">
                    {d.campAltM === null ? UNKNOWN : d.campAltM.toLocaleString()}
                  </span>
                </span>
              </span>

              <TagRow>
                {tags.map((t) => (
                  <Tag key={t.text} tone={t.tone} title={t.title}>
                    {t.text}
                  </Tag>
                ))}
              </TagRow>

              {selectable && (
                <span className="ml-auto shrink-0 text-[10.5px] text-ink-faint">
                  {on ? "已选中 · 地图已高亮" : "点这行看地图"}
                </span>
              )}
            </button>

            {/* 营地名一行 */}
            {d.campName && (
              <div className="border-t border-line-soft px-3 py-1.5 text-[12px] text-ink-soft">
                宿 <span className="font-medium text-ink">{d.campName}</span>
              </div>
            )}

            {/* 折叠详情 */}
            <div className="border-t border-line-soft px-3 py-1.5">
              <Disclosure summary="当日详情">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-4">
                  <Metric label="里程" value={d.distanceKm === null ? null : `${d.distanceKm} km`} />
                  <Metric
                    label="累计爬升"
                    value={d.ascentM === null ? null : `${d.ascentM.toLocaleString()} m`}
                  />
                  <Metric
                    label="当日最高"
                    value={d.maxAltM === null ? null : `${d.maxAltM.toLocaleString()} m`}
                  />
                  <Metric
                    label="营地海拔"
                    value={d.campAltM === null ? null : `${d.campAltM.toLocaleString()} m`}
                    strong
                  />
                  <Metric
                    label="较前日净变化"
                    value={
                      netM === null
                        ? null
                        : `${netM > 0 ? "+" : "−"}${Math.abs(netM).toLocaleString()} m`
                    }
                  />
                  <Metric label="营地水源" value={camp?.water ?? null} />
                  <Metric label="营地条件" value={camp?.condition ?? null} />
                  <Metric
                    label="营地住宿"
                    value={camp?.hasLodge === null || camp?.hasLodge === undefined
                      ? null
                      : camp.hasLodge
                        ? "有客栈"
                        : "需自扎营"}
                  />
                </div>

                {d.note && (
                  <p className="mt-3 rounded-lg bg-paper px-3 py-2 text-[12px] leading-relaxed text-ink-soft">
                    {d.note}
                  </p>
                )}

                {missing.length > 0 && (
                  <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
                    这一天的 <b className="font-medium text-ink-soft">{missing.join("、")}</b>{" "}
                    我们没找到可靠出处，所以留空 —— 不是「零」，是「不知道」。
                  </p>
                )}
              </Disclosure>
            </div>
          </div>
        );
      })}
    </div>
  );
}
