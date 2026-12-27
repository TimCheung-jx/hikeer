import { copy } from "@/i18n/copy";
import { partialDays } from "@/lib/daily";
import { useState } from "react";
import { useCopy } from "@/i18n/client";
import { km, metres } from "@/lib/display";
import type { Route } from "@/lib/schema";
import styles from "./Workspace.module.css";

const COPY = copy({
  zh: {
    dayLabel: "第 {n} 天",
    checkAccess: "已核对所选日期的公告与准入手续",
    checkFood: "已确认饮水、补给和夜宿安排",
    checkReturn: "已确认下撤路线和返程交通",
    unknown: "待核实",
    official: "官方 GIS 轨迹",
    relation: "OSM 路线",
    routed: "OSM 路网推算",
    waypoint: "点位示意连线",
    noTrack: "暂无轨迹",
    sample: "参考行程",
    partial: "逐日负荷（部分记录）",
    daily: "逐日负荷",
    sources: "来源",
    reviewed: "核实记录",
    effort: "行程强度",
    maxHeight: "档案最高海拔",
    dailyHigh: " · 逐日最高 ",
    ascent: "累计爬升估算",
    technical: "技术要求",
    gear: "需核实路况与装备",
    sampleHigh: "剖面采样最高值为 ",
    sampleOnly: "，仅代表采样点。",
    plan: "行程拆分",
    sleep: "住宿 ",
    noDistance: "里程与爬升未记录",
    stages: "官方划分为 10 段，每段不等于一天。",
    noDays: "暂无逐日记录，请核实每日终点、耗时和夜宿安排。",
    before: "出发前逐项确认",
    checkNote: "仅记录本次勾选，不改变准入判定。",
    supplies: "查看补给与下撤",
  },
  en: {
    dayLabel: "Day {n}",
    checkAccess: "Checked notices and permits for my dates",
    checkFood: "Confirmed water, supplies and accommodation",
    checkReturn: "Checked exits and return transport",
    unknown: "Unverified",
    official: "Official GIS track",
    relation: "OSM route",
    routed: "Routed on OSM",
    waypoint: "Waypoint sketch",
    noTrack: "No track",
    sample: "Sample itinerary",
    partial: "Day by day (partial)",
    daily: "Day by day",
    sources: "Sources",
    reviewed: "reviewed",
    effort: "Effort",
    maxHeight: "Recorded high point",
    dailyHigh: " · Daily high ",
    ascent: "Estimated ascent",
    technical: "Technical demands",
    gear: "Check terrain and gear",
    sampleHigh: "Profile sample maximum: ",
    sampleOnly: " (sampled points only).",
    plan: "Daily plan",
    sleep: "Sleep at ",
    noDistance: "No distance or ascent logged",
    stages: "The 10 official stages are not daily itineraries. ",
    noDays: "No daily records. Check stops, timings and overnight arrangements.",
    before: "Before departure",
    checkNote: "Checks apply to this trip only and do not change access status.",
    supplies: "Supplies and exits",
  },
});

export function TripReview({ route, title, peak, open }: {
  route: Route; title: string; peak: number | null;
  open: (panel: "sources" | "supply") => void;
}) {
  const t = useCopy(COPY);
  const [checked, setChecked] = useState([false, false, false]);
  const { maxAltitudeM, totalAscentM } = route.intensity;
  const unknown = t("unknown");
  const source = {
    official_gis: t("official"),
    osm_relation: t("relation"),
    osm_routed: t("routed"),
    osm_waypoints: t("waypoint"),
    none: t("noTrack"),
  }[route.geometry.quality];
  const checks = [t("checkAccess"), t("checkFood"), t("checkReturn")];
  const rows = route.altitudeProfile;
  const dailyHigh = Math.max(...rows.map(d => d.maxAltM ?? 0));
  const conflict = maxAltitudeM != null && dailyHigh > maxAltitudeM;
  const dailyTitle = route.exampleItinerary
    ? t("sample")
    : partialDays(route) ? t("partial") : t("daily");
  const row = (label: string, value: string) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>;
  return <section className={styles.review}>
    <h2>{title}<button onClick={() => open("sources")}>{t("sources")} →</button></h2>
    <small>{route.provenance.lastVerifiedAt.replaceAll("-", ".")} {t("reviewed")} · {source}</small>
    <h3>{t("effort")}</h3>
    <dl>
      {row(t("maxHeight"), maxAltitudeM == null ? unknown : conflict
        ? metres(maxAltitudeM) + t("dailyHigh") + metres(dailyHigh) + " · " + unknown
        : metres(maxAltitudeM))}
      {row(t("ascent"), totalAscentM == null ? unknown : metres(totalAscentM))}
      {row(t("technical"), t("gear"))}
    </dl>
    {peak != null && Math.round(peak) !== maxAltitudeM && <small>
      {t("sampleHigh")}{metres(peak)}
      {t("sampleOnly")}
    </small>}
    <h3>{rows.length ? dailyTitle : t("plan")}</h3>
    {rows.length ? <dl>{rows.map(d => {
      const label = t("dayLabel", { n: d.day }) + (d.campName ? " · " + d.campName : "");
      const facts = [d.distanceKm != null && km(d.distanceKm), d.ascentM != null && "↑ " + metres(d.ascentM),
        d.campAltM != null && t("sleep") + metres(d.campAltM)].filter(Boolean);
      return row(label, facts.join(" · ") || t("noDistance"));
    })}</dl> : <p>
      {route.id === "maclehose-trail" && t("stages")}
      {t("noDays")}
    </p>}
    <fieldset>
      <h3>{t("before")}<small aria-live="polite">{checked.filter(Boolean).length} / 3</small></h3>
      {checks.map((label, i) => <label key={label}><input type="checkbox" checked={checked[i]}
        onChange={() => setChecked(prev => prev.map((value, j) => j === i ? !value : value))}/>{label}</label>)}
      <small>{t("checkNote")}</small>
    </fieldset>
    <button onClick={() => open("supply")}>{t("supplies")} →</button>
  </section>;
}
