"use client";

import { useEffect, useRef, useState } from "react";

import { disposeMap, resetLeafletContainer } from "@/lib/leaflet-lifecycle";
import { mapColors } from "@/lib/palette";
import type { MapGeometry } from "@/lib/geometry-preview";
import { copy } from "@/i18n/copy";
import { useCopy } from "@/i18n/client";

// CSS 静态导入没问题；Leaflet 的 JS 必须动态导入，
// 因为它在模块加载期会碰 window，服务端预渲染时会炸。
import "leaflet/dist/leaflet.css";

/**
 * 路线地图
 * ========
 *
 * 户外人看一条线，第一件事是在地图上看它长什么样。这是卡片的主角。
 *
 * ── 底图 ──
 *
 * 用 **Esri World Topo Map**（地形图）而不是普通街道图 ——
 * 徒步者需要看的是地形起伏、垭口位置、沟谷走向，街道图对这些毫无帮助。
 * 两者都免 key、免注册。
 *
 * ── 轨迹可信度必须画出来 ──
 *
 *   osm_relation   实线 —— 别人真实测绘走过的路径
 *   osm_waypoints  实线 + 文案「点位示意连线（非实际路径）」—— 由真实点位连成的示意线
 *
 * 这条区分是硬要求：把示意图渲染得像真实轨迹，会让人以为我们掌握了精确路径。
 * 以前用虚线区分，但 1.5px 蓝虚线在等高线底图上几乎看不见（质检报告 2.6）——
 * 改成白 halo + 3px 实线保证可见，可信度改由图例文字承担。
 */

const COPY = copy({
  zh: {
    attribution:
      '底图 © <a href="https://www.esri.com/">Esri</a>（World Topo Map）· 轨迹 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    attrPanelA: "底图 © ",
    attrPanelB: "（World Topo Map）· 轨迹 © ",
    attrPanelC: " contributors",
    startPoint: "起点",
    endPoint: "终点",
    legendSurveyed: "实线 = 测绘轨迹",
    legendRouted: "实线 = 沿山径求解",
    legendWaypoints: "实线 = 点位示意连线（非实际路径）",
    legendTrack: "实线 = 轨迹",
    breakNote: "· {n} 处断点未连线",
    breakNoteTitle:
      "OSM 数据分片顺序错乱造成的拼接跳跃；断点两边不是路，地图上按段绘制、不连线。",
    attrCollapse: "收起地图署名",
    attrExpand: "展开地图署名与版权",
    attrTitle: "地图署名与版权",
    tileError: "底图瓦片加载失败（网络受限）—— 轨迹仍按真实坐标绘制",
    emptyTitle: "暂无轨迹",
    emptyBody: "我们没能在 OpenStreetMap 里找到这条线的轨迹或可用的具名点位",
  },
  en: {
    attribution:
      'Basemap © <a href="https://www.esri.com/">Esri</a> (World Topo Map) · Track © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    attrPanelA: "Basemap © ",
    attrPanelB: " (World Topo Map) · Track © ",
    attrPanelC: " contributors",
    startPoint: "Start",
    endPoint: "End",
    legendSurveyed: "Solid line = surveyed track",
    legendRouted: "Solid line = routed along trails",
    legendWaypoints: "Solid line = waypoint sketch (not a real path)",
    legendTrack: "Solid line = track",
    breakNote: "· {n} gaps not connected",
    breakNoteTitle:
      "Spliced jumps from out-of-order OSM data; there is no path between the ends, so the map draws segments separately.",
    attrCollapse: "Hide map attribution",
    attrExpand: "Show map attribution and credits",
    attrTitle: "Map attribution & credits",
    tileError: "Basemap tiles failed to load (network restricted) — the track is still drawn from real coordinates",
    emptyTitle: "No track yet",
    emptyBody: "We couldn't find a track or usable named waypoints for this route in OpenStreetMap",
  },
});

interface Props {
  geometry: MapGeometry;
  name: string;
  /** 卡片里用紧凑高度，展开后用大高度 */
  height?: number;
  /** 是否显示点位标签（卡片里太挤就不显示） */
  showLabels?: boolean;
  /** 是否允许缩放拖动（卡片里禁用，避免误触） */
  interactive?: boolean;
}

export function RouteMap({
  geometry,
  name,
  height = 240,
  showLabels = false,
  interactive = false,
}: Props) {
  const t = useCopy(COPY);
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  /** 署名默认收起（常驻署名会占掉卡片地图的高度），点「©」展开 */
  const [attrOpen, setAttrOpen] = useState(false);
  /** 瓦片失败的提示改成 React 状态渲染，避免直接 appendChild 到 DOM 后随组件卸载失控 */
  const [tileError, setTileError] = useState(false);
  /** 轨迹断点数（OSM 分片拼接跳跃），>0 时在图例里注明「未连线」 */
  const breakCount = geometry.breaks?.length ?? 0;

  useEffect(() => {
    if (!holder.current) return;
    if (geometry.track.length < 2) return;

    let disposed = false;
    let map: import("leaflet").Map | null = null;

    (async () => {
      try {
      const L = (await import("leaflet")).default;
      if (disposed || !holder.current) return;

      // 同一容器被 React 复用时先清空残留，否则 L.map() 会因 _leaflet_id 已存在而抛错
      resetLeafletContainer(holder.current);

      const latlngs = geometry.track.map(([lat, lon]) => [lat, lon] as [number, number]);

      /*
       * 断点：geometry.breaks 是「后一个点在 track 里的下标」。
       * 那些点之间不是路，是 OSM 分片顺序错乱造成的拼接跳跃（GR11 有一处
       * 一步 432km 跳到地中海边）。分段画，断点之间不连线 ——
       * 连起来就是替数据编一条不存在的路。
       */
      const breakSet = new Set(geometry.breaks ?? []);
      const segments: [number, number][][] = [];
      {
        let cur: [number, number][] = [];
        latlngs.forEach((pt, i) => {
          if (breakSet.has(i) && cur.length > 0) {
            segments.push(cur);
            cur = [];
          }
          cur.push(pt);
        });
        if (cur.length > 0) segments.push(cur);
      }

      map = L.map(holder.current, {
        zoomControl: interactive,
        attributionControl: true,
        dragging: interactive,
        scrollWheelZoom: false,
        doubleClickZoom: interactive,
        boxZoom: interactive,
        keyboard: interactive,
        touchZoom: interactive,
      });

      /*
       * 署名收进右下角「©」按钮：先隐藏 Leaflet 自带的 attribution 控件，
       * 展开时显示我们自己渲染的面板（内容与这里保持一致）。
       */
      const attrControl = map.attributionControl?.getContainer?.();
      if (attrControl) attrControl.style.display = "none";

      const tiles = L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
        {
          maxZoom: 16,
          attribution: t("attribution"),
        },
      ).addTo(map);

      /*
       * 瓦片加载失败时明确告诉用户"是底图没加载出来"，而不是让人以为这条线没有轨迹；
       * 同时把失败的瓦片图藏掉（露出容器 paper 底色），避免一格一格的空洞灰块。
       */
      setTileError(false);
      let tileErrors = 0;
      tiles.on("tileerror", (e: { tile?: HTMLImageElement }) => {
        if (e.tile) e.tile.style.visibility = "hidden";
        tileErrors += 1;
        if (tileErrors === 3) setTileError(true);
      });

      /*
       * 轨迹：白色 halo + 品牌色实线，两层叠着画。
       *
       * 之前的 3px 深红实线在 Esri 地形图/等高线底图上对比不足，
       * 点位示意路线还叠了虚线，远看直接消失。halo 是地图标注的通行做法：
       * 先画比路线每侧宽 2px 的白线，彩色线永远有对比底色。
       */
      for (const pts of segments) {
        if (pts.length < 2) continue;
        L.polyline(pts, {
          color: mapColors.routeHalo,
          weight: 7,
          opacity: 0.9,
          lineJoin: "round",
          lineCap: "round",
        }).addTo(map);
        L.polyline(pts, {
          color: mapColors.route,
          weight: 3,
          opacity: 0.9,
          lineJoin: "round",
          lineCap: "round",
        }).addTo(map);
      }

      // 起终点
      const first = latlngs[0];
      const last = latlngs[latlngs.length - 1];
      L.circleMarker(first, {
        radius: 6,
        color: mapColors.routeHalo,
        weight: 2,
        fillColor: mapColors.start,
        fillOpacity: 1,
      }).addTo(map).bindTooltip(t("startPoint"), { permanent: false });
      L.circleMarker(last, {
        radius: 6,
        color: mapColors.routeHalo,
        weight: 2,
        fillColor: mapColors.end,
        fillOpacity: 1,
      }).addTo(map).bindTooltip(t("endPoint"), { permanent: false });

      // 具名点位
      for (const w of geometry.waypoints) {
        const color =
          w.kind === "summit"
            ? mapColors.summit
            : w.kind === "pass"
              ? mapColors.pass
              : w.kind === "camp"
                ? mapColors.camp
                : mapColors.other;
        L.circleMarker([w.lat, w.lon], {
          radius: 4.5,
          color: mapColors.routeHalo,
          weight: 1.5,
          fillColor: color,
          fillOpacity: 1,
        })
          .addTo(map)
          .bindTooltip(
            `${w.name}${w.altitudeM ? ` · ${w.altitudeM}m` : ""}${w.day ? ` · D${w.day}` : ""}`,
            { permanent: showLabels, direction: "top", className: "hikeer-tip" },
          );
      }

      map.fitBounds(L.latLngBounds(latlngs), { padding: [18, 18] });

      /*
       * 建完之后才发现"已经被取消"的情况必须处理：
       * 动态 import 是异步的，await 期间组件可能已经卸载。
       * 这时如果直接留着这个实例，它会挂在一个已经不在文档里的容器上，永远不会被销毁。
       */
      if (disposed) {
        disposeMap(map);
        return;
      }
      mapRef.current = map;
      } catch (err) {
        // 静默失败的客户端组件最难查 —— 页面看起来"就是没渲染"，没有任何线索。
        // 这里至少把原因打到控制台。
        console.error("[hikeer] map init failed:", err);
      }
    })();

    return () => {
      disposed = true;
      /*
       * ⚠ 只销毁一次。
       *
       * 之前这里既 remove 了 mapRef.current、又 remove 了局部变量 map，
       * 而它们是**同一个实例** —— 第二次必然抛
       * "Map container is being reused by another instance"。
       * 那个报错说的是"容器被复用"，看着像两个地图抢一个节点，
       * 实际上只是同一个对象被销毁了两次。
       */
      const instance = mapRef.current ?? map;
      mapRef.current = null;
      map = null;
      disposeMap(instance);
    };
  }, [geometry, showLabels, interactive, t]);

  /* 没有几何数据时诚实说明，而不是显示一个空地图 */
  if (geometry.track.length < 2) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-paper"
        style={{ height }}
      >
        <span className="text-body text-ink-soft">{t("emptyTitle")}</span>
        <span className="px-6 text-center text-ann text-ink-faint">{t("emptyBody")}</span>
      </div>
    );
  }

  /*
   * ⚠ `isolate` 不能去掉。
   *
   * Leaflet 内部面板自带 z-index（pane 400、control 800），而地图容器
   * 默认 z-index:auto、不创建层叠上下文 —— 这些面板会**逃到根层叠上下文**，
   * 盖住 sticky 头栏（z-30）和 TripBar（z-10）。
   *
   * 症状：滚动列表时卡片里的地图和署名压到顶部吸顶栏上面，看起来像"页面花了"。
   * 实测 elementFromPoint(200,45)（本该是头栏）返回的是
   * leaflet-control-attribution（z=800）。
   */
  return (
    <div className="relative isolate overflow-hidden rounded-lg border border-line" style={{ height }}>
      <div ref={holder} className="h-full w-full bg-paper" />
      <div className="pointer-events-none absolute left-2 top-2 z-[400] rounded-md bg-card/92 px-2 py-1 text-ann text-ink-soft shadow-card backdrop-blur">
        <span className="font-medium">{name}</span>
        <span className="ml-1.5 text-ink-faint">
          {geometry.quality === "osm_relation"
            ? t("legendSurveyed")
            : geometry.quality === "osm_routed"
              ? t("legendRouted")
              : geometry.quality === "osm_waypoints"
                ? t("legendWaypoints")
                : t("legendTrack")}
        </span>
        {breakCount > 0 && (
          <span
            className="ml-1.5 text-ink-faint"
            title={t("breakNoteTitle")}
          >
            {t("breakNote", { n: breakCount })}
          </span>
        )}
      </div>

      {/*
        署名收进右下角「©」：默认不占地方，点开才显示完整署名。
        Leaflet 自带的 attribution 控件已在初始化时 display:none ——
        这里渲染的是同一份文案，两者不会同时出现。
      */}
      <div className="absolute bottom-2 right-2 z-[900]">
        <button
          type="button"
          onClick={() => setAttrOpen((v) => !v)}
          aria-expanded={attrOpen}
          aria-controls="hikeer-routemap-attribution"
          aria-label={attrOpen ? t("attrCollapse") : t("attrExpand")}
          title={t("attrTitle")}
          className="flex h-5 min-w-5 items-center justify-center rounded-md border border-line bg-card/92 px-1 text-ann font-medium text-ink-soft shadow-card backdrop-blur transition hover:bg-paper hover:text-ink"
        >
          ©
        </button>
        {attrOpen && (
          <div
            id="hikeer-routemap-attribution"
            className="absolute bottom-7 right-0 w-60 rounded-lg border border-line bg-card/95 px-2 py-1.5 text-ann text-ink-faint shadow-card-lift backdrop-blur"
          >
            {t("attrPanelA")}
            <a href="https://www.esri.com/" target="_blank" rel="noreferrer noopener" className="text-ink-soft underline-offset-2 hover:underline">
              Esri
            </a>
            {t("attrPanelB")}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer noopener"
              className="text-ink-soft underline-offset-2 hover:underline"
            >
              OpenStreetMap
            </a>
            {t("attrPanelC")}
            {geometry.quality === "official_gis" && geometry.attribution && (
              <div className="mt-1 border-t border-line-soft pt-1">{geometry.attribution}</div>
            )}
          </div>
        )}
      </div>

      {tileError && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[400] bg-warn-soft/95 px-2 py-1 pr-9 text-center text-ann text-warn-ink">
          {t("tileError")}
        </div>
      )}
    </div>
  );
}
