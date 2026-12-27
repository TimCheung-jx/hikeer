import { useState } from "react";
import { AlertIcon, ArrowUpRightIcon, ChevronRightIcon } from "@/components/Icons";
import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";
import styles from "./Workspace.module.css";

// Cumulative guide distances only. These are not verified waypoint coordinates.
export const stageEnds = [10.6, 24.1, 34.3, 47, 57.6, 62.2, 68.4, 78.1, 84.4, 100];
const news = "https://www.hiking.gov.hk/news";
const camps = "https://www.afcd.gov.hk/tc_chi/country/cou_vis/cou_vis_cam/cou_vis_cam_cam/cou_vis_cam_cam.html";
const sections = [
  { key: "first", km: 10.6, hours: 3, url: "https://www.hiking.gov.hk/console/public/uploads/trail/5f7d146153ecb.pdf#page=3" },
  { key: "second", km: 13.5, hours: 5, url: "https://www.hiking.gov.hk/console/public/uploads/others/file/5f698e5436c751c1ee74256aaaa8ac6890119598.pdf" },
] as const;

const COPY = copy({
  zh: {
    warning: "两处路况需在出发前复核",
    detour: "浪茄湾 · M021",
    detourText: "附近改道，请依现场路标绕行。",
    site: "第 9 段 · 荃锦营地",
    siteText: "入口附近空地局部围封。",
    pending: "所选日期的通行情况待确认",
    check: "出发前查看最新安排",
    news: "渔护署公告",
    sources: "公告日期 · 浪茄湾 2025.06.16，荃锦营地 2025.10.03。改道可能影响里程与用时。",
    title: "分段参考",
    list: "待核实清单",
    average: "按 {n} 天走，日均 {km} km。每日起终点和住宿点待核实。",
    intro: "全程共 10 段。逐日行程待核实。",
    missing: "每日里程、爬升与耗时，夜宿地点、供水、补给和下撤交通均需另行确认。请勿将官方分段直接当作每日行程。",
    stops: "北潭涌|浪茄|北潭凹|企岭下|大老山|大埔公路|城门水塘|铅矿坳|荃锦公路|田夫仔|屯门",
    expand: "展开全部 10 段", collapse: "收起路段", approx: "高亮范围按参考里程估算，不能用于导航。",
    first: "北潭涌 → 浪茄",
    second: "浪茄 → 北潭凹",
    hours: "{n} 小时",
    all: "查看渔护署路段索引",
    camp: "计划在荃锦营地过夜？",
    book: "需提前预约营位，出发前另查供水情况。",
    rules: "查看规定",
    exit: "第 1 段结束后离开",
    transport: "可从浪茄返回东坝乘车。请先核实道路管制、班次与末班车时间。",
    traffic: "第 1 段交通说明",
  },
  en: {
    warning: "Check two trail notices before departure",
    detour: "Long Ke Wan · M021",
    detourText: "Follow the signed diversion.",
    site: "Stage 9 · Twisk Campsite",
    siteText: "Part of the open area near the entrance is closed.",
    pending: "Confirm access for your dates",
    check: "Check before departure",
    news: "AFCD notices",
    sources: "Notices dated 16 Jun 2025 for Long Ke Wan and 3 Oct 2025 for Twisk. A diversion may change distances and walking times.",
    title: "Stage guide",
    list: "Checklist",
    average: "{km} km/day over {n} days. Daily endpoints and overnight stops are unverified.",
    intro: "10 stages. Daily itinerary unverified.",
    missing: "Confirm daily distances, climbs, walking times, overnight stops, water, supplies and exits. Official stages do not define a daily itinerary.",
    stops: "Pak Tam Chung|Long Ke|Pak Tam Au|Kei Ling Ha|Tate’s Cairn|Tai Po Road|Shing Mun Reservoir|Lead Mine Pass|Route Twisk|Tin Fu Tsai|Tuen Mun",
    expand: "Show all 10 stages", collapse: "Show fewer", approx: "Highlighted distances are approximate. Not for navigation.",
    first: "Pak Tam Chung → Long Ke",
    second: "Long Ke → Pak Tam Au",
    hours: "{n} h",
    all: "AFCD trail directory",
    camp: "Staying at Twisk Campsite?",
    book: "Book a pitch ahead and check water availability before departure.",
    rules: "Camping rules",
    exit: "Leaving after stage 1",
    transport: "Return from Long Ke to East Dam for transport. Check road restrictions, service days and last departures.",
    traffic: "Stage 1 transport",
  },
});

export function TrailNotice({ locale, dated }: { locale: Locale; dated: boolean }) {
  const t = pickCopy(locale, COPY);
  return (
    <section id="route-notice" className={styles.notice}>
      <h2><AlertIcon className="size-5" />{t("warning")}</h2>
      <p><b>{t("detour")}</b> {t("detourText")}</p>
      <p><b>{t("site")}</b> {t("siteText")}</p>
      <div>
        {t(dated ? "pending" : "check")}
        <a href={news} target="_blank" rel="noopener noreferrer">{t("news")} <ArrowUpRightIcon className="size-4" /></a>
      </div>
    </section>
  );
}

export function StageGuide({ locale, span, onCheck, active, select }: { active: number | null; select: (stage: number | null) => void; locale: Locale; span: number; onCheck: () => void }) {
  const t = pickCopy(locale, COPY);
  const [expanded, setExpanded] = useState(false);
  const stops = t("stops").split("|");
  return (
    <section id="sec-days" className={styles.stages}>
      <div className="flex items-center justify-between">
        <h2>{t("title")}</h2>
        <button type="button" onClick={onCheck}>{t("list")} <ChevronRightIcon className="size-4" /></button>
      </div>
      <p>{span ? t("average", { n: span, km: Number((100 / span).toFixed(1)) }) : t("intro")}</p>
      {stageEnds.slice(0, expanded ? 10 : 2).map((end, i) => {
        const selected = active === i + 1;
        const source = sections[i];
        return (
          <div key={end}>
            <button className={styles.leg} aria-expanded={selected} onClick={() => select(selected ? null : i + 1)}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <strong>{stops[i]} → {stops[i + 1]}</strong>
              {source && <small>{source.km} km · {t("hours", { n: source.hours })}</small>}
              <ChevronRightIcon className={selected ? "size-4 rotate-90" : "size-4"} />
            </button>
            {selected && <div className="py-2 text-aux">{t("approx")} <a className="text-brand" href={source?.url ?? "https://www.hiking.gov.hk/trail"} target="_blank" rel="noopener noreferrer">{t("all")} ↗</a></div>}
          </div>
        );
      })}
      <button aria-expanded={expanded} className="py-3" onClick={() => {
        if (expanded && active && active > 2) select(null);
        setExpanded(!expanded);
      }}>{t(expanded ? "collapse" : "expand")} <ChevronRightIcon className={expanded ? "size-4 -rotate-90" : "size-4 rotate-90"} /></button>
      <a className={styles.camp} href={camps} target="_blank" rel="noopener noreferrer">
        <strong>{t("camp")}</strong>{t("book")} <b>{t("rules")} ↗</b>
      </a>
      <a href="https://www.hiking.gov.hk/trail" target="_blank" rel="noopener noreferrer">{t("all")} ↗</a>
    </section>
  );
}

export function StageChecklist({ locale }: { locale: Locale }) {
  const t = pickCopy(locale, COPY);
  return <><p>{t("missing")}</p><p className="mt-3">{t("sources")}</p></>;
}

export function StageExit({ locale }: { locale: Locale }) {
  const t = pickCopy(locale, COPY);
  return (
    <div>
      <h3>{t("exit")}</h3>
      <p>{t("transport")}</p>
      <a href="https://www.hiking.gov.hk/trail/info/id/VFFUbFFNOXNXTHNWU2FqT09UTjlOZz09" target="_blank" rel="noopener noreferrer">{t("traffic")} ↗</a>
    </div>
  );
}
