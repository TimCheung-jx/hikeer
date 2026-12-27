"use client";

import { copy } from "@/i18n/copy";
import Link from "next/link";
import { useRef, useState } from "react";
import { LocaleSwitch } from "@/components/LocaleSwitch";
import { Logo } from "@/components/Logo";
import { useHref, useCopy } from "@/i18n/client";
import { metres } from "@/lib/display";
import { palette } from "@/lib/palette";
import s from "./Atlas.module.css";

type Trail = {
  id: string; name: string; region: string; search: string; stats: string;
  daysMin: number | null; daysMax: number | null; totalAscentM: number | null;
  verified: string; sources: number; records: number; gaps: string; suspended: boolean;
  image: string; credit?: { url: string; label: string };
};

const COPY = copy({
  zh: {
    matchCount: "匹配 {n} 条路线",
    skip: "跳到主内容",
    library: "路线库",
    workspace: "路线工作台",
    review: "行前核对",
    all: "全部路线",
    mottoStart: "循此苦旅，",
    mottoEnd: "以达繁星。",
    intro: "从山海步道到雪山营地，按天数和爬升选路线。",
    cover: "百内国家公园",
    where: "想去哪里",
    query: "路线、地区或山名",
    duration: "能走几天",
    anyDays: "不限天数",
    oneDay: "1 天",
    short: "2–3 天",
    medium: "4–7 天",
    long: "8 天以上",
    ascent: "累计爬升",
    anyAscent: "不限爬升",
    find: "查找路线",
    featured: "山野选集",
    viewAll: "查看全部",
    checkDates: "参考行程仅供筛选，出发前请核实开放情况。",
    retry: "换个地名，或放宽天数和爬升限制。",
    suspended: "行程已停用",
    more: "查看更多",
    planner: "全年窗口矩阵",
    disclaimer: "本站内容仅供参考，不构成通行许可。户外有风险，出行需谨慎。出发前请核实开放情况、天气和手续。",
    overview: "路线速览",
    close: "关闭",
    paused: "行程已停用，请查阅准入说明。",
    unknown: "待核实",
    verified: "路线档案核实记录 ",
    records: "逐日记录 ",
    sources: "参考来源 ",
    missing: "需补充资料　",
    checkAccess: "开放情况需另查当年公告。",
    enter: "进入路线工作台",
  },
  en: {
    matchCount: "{n} trails",
    skip: "Skip to main content",
    library: "Library",
    workspace: "Workspace",
    review: "Trip review",
    all: "All trails",
    mottoStart: "Per aspera",
    mottoEnd: "ad astra.",
    intro: "From coastal paths to alpine camps, find a trail by time and ascent.",
    cover: "Torres del Paine",
    where: "Where to?",
    query: "Trail, region or peak",
    duration: "Duration",
    anyDays: "Any duration",
    oneDay: "1 day",
    short: "2–3 days",
    medium: "4–7 days",
    long: "8+ days",
    ascent: "Total ascent",
    anyAscent: "Any ascent",
    find: "Find trails",
    featured: "Featured trails",
    viewAll: "View all",
    checkDates: "Check access for your dates before departure.",
    retry: "Try another place or loosen the filters.",
    suspended: "Itinerary suspended",
    more: "More trails",
    planner: "Annual planner",
    disclaimer: "For reference only. Check access, weather and permits before departure.",
    overview: "Trail overview",
    close: "Close",
    paused: "Itinerary suspended. Check access notices.",
    unknown: "Unknown",
    verified: "Last reviewed ",
    records: "Daily records ",
    sources: "Sources ",
    missing: "Missing records · ",
    checkAccess: "Check current access notices.",
    enter: "Open workspace",
  },
});

export function Atlas({ trails }: { trails: Trail[] }) {
  const t = useCopy(COPY);
  const href = useHref();
  const finder = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const results = useRef<HTMLElement>(null);
  const [matches, setMatches] = useState<Trail[] | null>(null);
  const [limit, setLimit] = useState(8);
  const [trail, setTrail] = useState(trails[0]);
  const cover = trails.find(r => r.id === "torres-del-paine-w");
  const featured = trails.find(r => !r.suspended);
  const preview = (r: Trail) => {
    setTrail(r);
    dialog.current?.showModal();
  };
  const list = matches ?? trails.slice(0, 4);
  const all = () => {
    finder.current?.reset();
    setMatches(trails);
    setLimit(8);
    results.current?.scrollIntoView();
  };

  return <div className={s.atlas}>
    <a className="sr-only focus:not-sr-only focus:absolute focus:z-50" href="#main">{t("skip")}</a>
    <header>
      <Logo size="sm" href={href("/")} />
      <nav>
        <Link href={href("/?browse=1")}>{t("library")}</Link>
        {featured && <>
          <Link href={href("/route/" + featured.id)}>{t("workspace")}</Link>
          <Link href={href("/route/" + featured.id + "?review=1#route-tabs")}>{t("review")}</Link>
        </>}
      </nav>
      <LocaleSwitch />
      <button className={s.action} onClick={all}>{t("all")} →</button>
    </header>
    <section className={s.scene}>
      <div>
        <div className={s.eyebrow}>Hikeer　/　Trail Atlas</div>
        <h1>{t("mottoStart")}<br/><span>{t("mottoEnd")}</span></h1>
        <p>{t("intro")}</p>
      </div>
      {cover && <button className={s.by} onClick={() => preview(cover)}>{t("cover")} →</button>}
    </section>
    <form role="search" ref={finder} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const query = String(data.get("q")).trim().toLowerCase();
      const [min, max] = String(data.get("days")).split("-").map(Number);
      const climb = Number(data.get("climb"));
      setMatches(trails.filter(r => r.search.includes(query)
        && (!min || (r.daysMin != null && (!max || r.daysMin <= max) && (r.daysMax ?? r.daysMin) >= min))
        && (!climb || (r.totalAscentM != null && r.totalAscentM <= climb))));
      setLimit(8);
      results.current?.scrollIntoView();
    }}>
      <label>{t("where")}
        <input type="search" name="q" placeholder={t("query")} />
      </label>
      <label>{t("duration")}
        <select name="days">
          <option value="">{t("anyDays")}</option>
          <option value="1-1">{t("oneDay")}</option>
          <option value="2-3">{t("short")}</option>
          <option value="4-7">{t("medium")}</option>
          <option value="8">{t("long")}</option>
        </select>
      </label>
      <label>{t("ascent")}
        <select name="climb">
          <option value="">{t("anyAscent")}</option>
          {[1000, 3000, 6000].map(n => <option key={n} value={n}>≤ {metres(n)}</option>)}
        </select>
      </label>
      <button type="submit" className={s.action}>{t("find")}　→</button>
    </form>
    <main ref={results} id="main" tabIndex={-1}>
      <div className={s.row}>
        <h2 aria-live="polite">{matches ? (t("matchCount", { n: list.length })) : t("featured")}</h2>
        <button className={s.all} onClick={all}>{t("viewAll")} →</button>
      </div>
      {matches && <p className={s.muted}>{list.length
        ? t("checkDates")
        : t("retry")}</p>}
      <div className={s.grid}>
        {list.slice(0, limit).map(r => <button className={s.card} key={r.id} onClick={() => preview(r)}
          style={{ backgroundImage: `linear-gradient(transparent 20%,${palette.atlasShade}),url("${r.image}")` }}>
          <i aria-hidden>→</i><small>{r.region}</small>
          <strong>{r.name.replace(/\s*[（(]([^()（）]+)[）)]$/, "").trim() || r.name}</strong>
          <span>{r.suspended ? t("suspended") : r.stats}</span>
        </button>)}
      </div>
      {list.length > limit && <button className={s.more} onClick={() => setLimit(limit + 8)}>{t("more")} ↓</button>}
    </main>
    <section className={s.notes}>
      <Link href={href("/?browse=1")}>{t("library")}</Link>　<Link href={href("/plan")}>{t("planner")}</Link>
      <p>{t("disclaimer")}</p>
      {cover?.credit && <a href={cover.credit.url} target="_blank" rel="noopener noreferrer">{cover.credit.label} ↗</a>}
    </section>
    <dialog ref={dialog} aria-labelledby="overview">
      <div className={s.row}><b>{t("overview")}</b>
        <button onClick={() => dialog.current?.close()}>{t("close")} ×</button></div>
      <h2 id="overview">{trail.name}</h2>
      {trail.image && <img alt="" src={trail.image}/>}
      {trail.credit && <small><a href={trail.credit.url} target="_blank" rel="noopener noreferrer">{trail.credit.label} ↗</a></small>}
      {trail.suspended ? <p>{t("paused")}</p> :
        <div className={s.stats}>{trail.stats}　↑ {trail.totalAscentM == null ? t("unknown") : metres(trail.totalAscentM)}</div>}
      <p>{t("verified")}{trail.verified}</p>
      <p>{t("records")}{trail.records} · {t("sources")}{trail.sources}</p>
      <p>{trail.gaps ? t("missing") + trail.gaps : t("checkAccess")}</p>
      <Link className={s.action} href={href("/route/" + trail.id)}>{t("enter")} →</Link>
    </dialog>
  </div>;
}
