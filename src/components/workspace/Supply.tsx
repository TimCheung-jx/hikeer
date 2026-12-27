import { copy, pickCopy } from "@/i18n/copy";
import type { Locale } from "@/i18n/config";
import type { Route } from "@/lib/schema";
import { StageExit } from "./MacLehose";
import styles from "./Workspace.module.css";

const COPY = copy({
  zh: {
    dataMarker: "本库|本庫", verify: "待核实清单", sources: "数据说明", towns: "沿途城镇补给", sparse: "补给稀缺段",
    townsList: "西贡|沙田|荃湾|屯门", reach: "城镇可能需要绕行，请提前确认往返交通与营业时间。",
    carry: "旱季营地可能缺水，出发前备足饮水。荃锦营地有水源设施，供水及可饮用性需另查。",
    reservoir: "第 1 段万宜水库沿线补给少，出发前备好饮水和路餐。",
    water: "饮水与水源", food: "沿途补给", exit: "下撤与接驳", other: "其他下撤点",
    signal: "通讯覆盖", rescue: "救援与医疗", unknown: "待核实",
    note: "水源记录不代表可直接饮用，出发前请确认供水情况。",
    camp: "营地与夜宿", day: "第 {n} 天", waterAtCamp: "营地用水",
  },
  en: {
    dataMarker: "our database|this database", verify: "Checklist", sources: "Data notes", towns: "Resupply towns", sparse: "Limited resupply",
    townsList: "Sai Kung|Sha Tin|Tsuen Wan|Tuen Mun", reach: "Check detours, transport and opening hours.",
    carry: "Carry enough water in dry weather. Verify supply and treatment at Twisk Campsite.",
    reservoir: "Few supplies near High Island Reservoir on stage 1. Pack food and water.",
    water: "Drinking water", food: "Resupply", exit: "Exits and transport", other: "Other exits",
    signal: "Signal coverage", rescue: "Rescue and medical care", unknown: "Unverified",
    note: "A listed source does not guarantee potable water. Check availability before departure.",
    camp: "Overnight stops", day: "Day {n}", waterAtCamp: "Camp water",
  },
});

export function Supply({ route, locale }: { route: Route; locale: Locale }) {
  const t = pickCopy(locale, COPY);
  const { logistics, safety } = route;
  const mac = route.id === "maclehose-trail";
  const exits = safety.escapeRoutes.filter(exit => exit.trim());
  const missing = [
    !logistics.waterSources && t("water"), !logistics.resupplyPoints && t("food"),
    !exits.length && t(mac ? "other" : "exit"), !logistics.camps.length && t("camp"),
    !safety.signalCoverage && t("signal"), !safety.rescueNote && !safety.nearestHospital && t("rescue"),
  ].filter(Boolean);
  const notes: string[] = [];
  const dataNote = new RegExp(t("dataMarker"), "i");
  function bullets(text?: string | null) {
    const lines = text?.split(/(?<=[。；])|(?<=\.)\s+(?=[A-Z])|\n|(?=[①-⑩])/u)
      .map(line => line.trim().replace(/\*\*/g, ""))
      .filter(line => {
        if (dataNote.test(line)) { notes.push(line); return false; }
        return !!line;
      });
    return lines?.length ? <ul>{lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : null;
  }
  const water = bullets(logistics.waterSources);
  const food = bullets(logistics.resupplyPoints);
  const retreats = exits.map(bullets).filter(Boolean);
  return (
    <section id="sec-supply" className={styles.supply}>
      {(water || mac) && <div><h3>{t("water")}</h3>
        {mac ? <p>{t("carry")}</p> : water}
        <p>{t("note")}</p>
      </div>}
      {mac ? <>
        <div><h3>{t("towns")}</h3>
          <div className="my-2 flex flex-wrap gap-2">{t("townsList").split("|").map(city =>
            <span key={city} className="rounded-md bg-brand-soft px-2 text-brand">{city}</span>)}</div>
          <p>{t("reach")}</p>
        </div>
        <div><h3>{t("sparse")}</h3><p>{t("reservoir")}</p></div>
        <StageExit locale={locale} />
      </> : food && <div><h3>{t("food")}</h3>{food}</div>}
      {retreats.length > 0 && <div><h3>{t(mac ? "other" : "exit")}</h3>
        {retreats.map((list, i) => <div key={i}>{list}</div>)}
      </div>}
      {logistics.camps.length > 0 && <div>
        <h3>{t("camp")}</h3>
        {logistics.camps.map((camp, i) => (
          <details key={i}>
            <summary>{camp.day && t("day", { n: camp.day })} {camp.name}</summary>
            {bullets(camp.condition)}
            <p>{t("waterAtCamp")} · {camp.water || t("unknown")}</p>
          </details>
        ))}
      </div>}
      {safety.signalCoverage && <details><summary>{t("signal")}</summary>{bullets(safety.signalCoverage)}</details>}
      {(safety.rescueNote || safety.nearestHospital) && <div>
        <h3>{t("rescue")}</h3>{bullets(safety.rescueNote)}{bullets(safety.nearestHospital)}
      </div>}
      {!!missing.length && <details><summary>{t("verify")}</summary>
        <ul>{missing.map(label => <li key={String(label)}>{label}</li>)}</ul>
      </details>}
      {(notes.length > 0 || mac) && <details><summary>{t("sources")}</summary>
        {mac && <>{water}{food}</>}
        <ul>{notes.map((line, i) => <li key={i}>{line}</li>)}</ul>
      </details>}
    </section>
  );
}
