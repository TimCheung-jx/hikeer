"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { km } from "@/lib/display";
import { disposeMap, resetLeafletContainer } from "@/lib/leaflet-lifecycle";
import { mapColors, palette } from "@/lib/palette";
import { pointAtKm, trackSegments, type Milestone, type TrackPoint } from "@/lib/trackmath";
import type { Geometry } from "@/lib/schema";
import { copy, pickCopy } from "@/i18n/copy";
import { useCopy, useLocale } from "@/i18n/client";

import "leaflet/dist/leaflet.css";

/**
 * 地图面板（左栏上 65%）
 * =====================
 *
 * 产品规范 §2 要求左侧常驻、保持空间上下文；§3.1 要求与剖面双向联动。
 *
 * ── 图层说明 ──
 *
 * 规范写的是 Topo / Satellite / OSM。实测 **OSM 官方瓦片与 OpenTopoMap
 * 在本机被网络屏蔽**（HTTP 000），所以三档全部落在 **Esri** 上：
 * 地形图 / 卫星影像 / 街道图。同一个域名，可靠性一致。
 *
 * （曾经用 Carto 顶替 OSM 那档，后来发现它需要 API key，见下方注释。）
 */

export type BaseLayer = "topo" | "satellite" | "street";

/**
 * 底图源与降级链
 * ==============
 *
 * ── 为什么需要候选链 ──
 *
 * 之前三档底图各写死一个 URL。Carto 那次证明了这种写法的后果：
 * **服务方一旦改政策（比如要求 API key），地图会静默变成一张占位图** ——
 * 状态码还是 200，页面不报任何错，只有用户看出来满屏水印。
 *
 * ── 一个必须说清的局限 ──
 *
 * 实测这台机器上可用的 6 个源**全部在 Esri 同一个域名下**。
 * 所以这条链能防住**单个地图服务的故障或停服**，
 * **防不住"Esri 整体改政策"** —— 那正是 Carto 那种情形。
 * 要做到那一步需要第二个供应商，但目前免费无 key 的选项里没有可用的。
 *
 * ── 顺序为什么这么排 ──
 *
 * 把 OpenTopoMap / OSM 排在 Esri 前面，尽管它们**在本机被网络屏蔽**。
 * 原因：屏蔽是**这台机器的网络环境**造成的，不是全局 ——
 * 部署到 hikeer.vip 从别的网络访问时，等高线地形图明显优于 Esri 的底图。
 * 本机会在前几次瓦片失败后自动降级到 Esri，两边都拿到最好的结果。
 */
interface TileSource {
  id: string;
  /** 图标层/源名走 COPY，英文页不出现中文服务名 */
  labelKey: string;
  url: string;
  /** 版权行。底图署名的措辞由提供方条款决定，连接词按语言切换 */
  attrKey: string;
  maxZoom: number;
}

const SOURCES: Record<BaseLayer, TileSource[]> = {
  topo: [
    {
      id: "opentopomap",
      labelKey: "srcOpenTopo",
      url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      attrKey: "attrOpenTopo",
      maxZoom: 17,
    },
    {
      id: "esri-topo",
      labelKey: "srcEsriTopo",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
      attrKey: "attrEsriTopo",
      maxZoom: 16,
    },
    {
      id: "esri-natgeo",
      labelKey: "srcEsriNatGeo",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}",
      attrKey: "attrEsriNatGeo",
      maxZoom: 16,
    },
    {
      id: "esri-relief",
      labelKey: "srcEsriRelief",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}",
      attrKey: "attrEsriRelief",
      maxZoom: 13,
    },
  ],
  satellite: [
    {
      id: "esri-imagery",
      labelKey: "srcEsriImagery",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      attrKey: "attrEsriImagery",
      maxZoom: 17,
    },
  ],
  street: [
    {
      id: "osm",
      labelKey: "srcOsm",
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attrKey: "attrOsm",
      maxZoom: 19,
    },
    {
      id: "esri-street",
      labelKey: "srcEsriStreet",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      attrKey: "attrEsriStreet",
      maxZoom: 17,
    },
  ],
};

/** 一个源连续失败多少次就判定它不可用。太小会被偶发超时误伤，太大用户已经看到空白了 */
const FAIL_THRESHOLD = 3;

/**
 * 看门狗：这么多毫秒内**一张瓦片都没加载出来**，就判定该源不可用。
 *
 * 光靠 `tileerror` 不够。实测被网络屏蔽的源不会快速失败 ——
 * 连接会**挂起**，浏览器要等几十秒才超时，期间地图一直是空的。
 * 挂起比快速失败更糟：用户对着空白地图等，不知道发生了什么。
 *
 * 6 秒是按"正常网络下至少能下完一张瓦片"定的。慢网会误伤，
 * 所以判定后只是**降级到下一档**（通常是同一个域名的另一个服务，一样能用），
 * 代价很小；而漏判的代价是用户盯着空白屏。
 */
const HANG_TIMEOUT_MS = 6000;

/**
 * 界面文案。图层名与"源名"是两回事 —— 一档图层下面可能挂着好几个候选源，
 * 所以源名单独一套键（`src*`），降级提示里读的是源名。
 */
const COPY = copy({
  zh: {
    "layer.topo": "地形图",
    "layer.satellite": "卫星影像",
    "layer.street": "街道图",

    srcOpenTopo: "OpenTopoMap",
    srcEsriTopo: "Esri 地形图",
    srcEsriNatGeo: "Esri NatGeo",
    srcEsriRelief: "Esri 地貌晕渲",
    srcEsriImagery: "Esri 卫星影像",
    srcOsm: "OpenStreetMap",
    srcEsriStreet: "Esri 街道图",

    fallbackNote: "底图已降级为 {source}",
    fallbackSuffix: "（原底图源不可达）",

    qualityOfficial: "官方开放数据轨迹",
    qualityOsmRelation: "实测测绘轨迹",
    qualityOsmRouted: "沿实测山径求解",
    qualityWaypoints: "点位示意连线（非实际路径）",
    qualityNone: "无轨迹数据",

    nameDetailsExpand: "展开图源与里程",
    nameDetailsCollapse: "收起图源与里程",

    trackGap: "图示轨迹 {track} · 官方 {official}",
    trackGapTitle:
      "轨迹是等距抽稀到 400 点的简化折线，弦长会比真实路线短；KPI 里的总里程仍用官方/声明值。",
    breakNote: "轨迹 {n} 处不连续 · 断点未连线",
    breakNoteTitle:
      "OSM 数据分片顺序错乱造成的拼接跳跃，断点两边不是连着的路；地图上按段绘制，断点之间不连线。",

    zoomIn: "放大",
    zoomOut: "缩小",
    attrCollapse: "收起地图署名",
    attrExpand: "展开地图署名与版权",
    attrTitle: "地图署名与版权",

    allFailedTitle: "底图加载失败",
    allFailedA: "{n} 个底图源都连不上（网络受限或服务方变更）。",
    allFailedB: "轨迹本身仍按真实坐标绘制",
    allFailedC: "，只是没有底图参照。",

    readKm: "里程 ",
    readAlt: "海拔 ",
    readGrade: "坡度 ",

    offTrack: "（距轨迹约 {km}km）",
  },
  en: {
    "layer.topo": "Terrain",
    "layer.satellite": "Satellite",
    "layer.street": "Streets",

    srcOpenTopo: "OpenTopoMap",
    srcEsriTopo: "Esri Topo",
    srcEsriNatGeo: "Esri NatGeo",
    srcEsriRelief: "Esri Shaded Relief",
    srcEsriImagery: "Esri Imagery",
    srcOsm: "OpenStreetMap",
    srcEsriStreet: "Esri Streets",

    fallbackNote: "Basemap switched to {source}",
    fallbackSuffix: "(original basemap unreachable)",

    qualityOfficial: "Officially published track",
    qualityOsmRelation: "Surveyed track",
    qualityOsmRouted: "Routed along surveyed trails",
    qualityWaypoints: "Waypoint sketch (not a real path)",
    qualityNone: "No track data",

    nameDetailsExpand: "Show source and distance",
    nameDetailsCollapse: "Hide source and distance",

    trackGap: "Mapped track {track} · official {official}",
    trackGapTitle:
      "The track is a simplified polyline thinned to 400 points, so its chord length runs shorter than the real route; key numbers still use the official/stated distance.",
    breakNote: "{n} breaks in the track · not connected",
    breakNoteTitle:
      "Jumps caused by unordered OSM fragments — the two sides of a break aren't a continuous path, so the map draws each segment separately.",

    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    attrCollapse: "Hide map attribution",
    attrExpand: "Show map attribution and credits",
    attrTitle: "Map attribution & credits",

    allFailedTitle: "Basemap failed to load",
    allFailedA:
      "None of the {n} basemap sources could be reached (network restrictions or a provider change).",
    allFailedB: "The track itself is still drawn from real coordinates",
    allFailedC: ", just without a basemap underneath.",

    readKm: "Dist ",
    readAlt: "Elev ",
    readGrade: "Grade ",

    offTrack: " (~{km} km from the track)",
  },
});

/**
 * 底图版权行。
 *
 * 措辞由各家条款决定，提供方名与链接一字不动；只有连接词（「数据 ©」）
 * 随界面语言切换 —— 英文页上一条中文版权行同样是失职。
 */
/** 图层键 → 文案键（直接拼字符串 t(`layer.${k}`) 会丢掉字面量键类型） */
const LAYER_KEY: Record<BaseLayer, "layer.topo" | "layer.satellite" | "layer.street"> = {
  topo: "layer.topo",
  satellite: "layer.satellite",
  street: "layer.street",
};

const ATTR_COPY = copy({
  zh: {
    attrOpenTopo:
      '© <a href="https://opentopomap.org">OpenTopoMap</a> · 数据 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    attrEsriTopo: '© <a href="https://www.esri.com/">Esri</a> World Topo Map',
    attrEsriNatGeo: '© <a href="https://www.esri.com/">Esri</a> National Geographic',
    attrEsriRelief: '© <a href="https://www.esri.com/">Esri</a> Shaded Relief',
    attrEsriImagery: '© <a href="https://www.esri.com/">Esri</a> World Imagery',
    attrOsm:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    attrEsriStreet: '© <a href="https://www.esri.com/">Esri</a> World Street Map',
  },
  en: {
    attrOpenTopo:
      '© <a href="https://opentopomap.org">OpenTopoMap</a> · Data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    attrEsriTopo: '© <a href="https://www.esri.com/">Esri</a> World Topo Map',
    attrEsriNatGeo: '© <a href="https://www.esri.com/">Esri</a> National Geographic',
    attrEsriRelief: '© <a href="https://www.esri.com/">Esri</a> Shaded Relief',
    attrEsriImagery: '© <a href="https://www.esri.com/">Esri</a> World Imagery',
    attrOsm:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    attrEsriStreet: '© <a href="https://www.esri.com/">Esri</a> World Street Map',
  },
});

interface Props {
  geometry: Geometry;
  profile: TrackPoint[];
  milestones: Milestone[];
  activeKm: number | null;
  activeDay: number | null;
  layer: BaseLayer;
  onLayerChange: (l: BaseLayer) => void;
  /** 当前里程对应的高程，显示在角标上 */
  activeEle: number | null;
  routeName: string;
  /** 官方/声明里程；与 geometry.lengthKm 差 >8% 时在图上注明「图示轨迹有多长」 */
  distanceKm: number | null;
}

export function MapPane({
  geometry,
  profile,
  milestones,
  activeKm,
  activeDay,
  layer,
  onLayerChange,
  activeEle,
  routeName,
  distanceKm,
}: Props) {
  const t = useCopy(COPY);
  const locale = useLocale();
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const tileRef = useRef<import("leaflet").TileLayer | null>(null);
  /** 我们自己加到 attributionControl 上的那一条，用于换源时精确移除 */
  const appliedAttrRef = useRef<string | null>(null);
  const cursorRef = useRef<import("leaflet").CircleMarker | null>(null);
  /**
   * 白色 halo：先画粗白线再画彩色细线，路线在任何底图上都不会被背景吞掉。
   *
   * 存**数组**而不是单条：轨迹在 geometry.breaks 处是断开的（OSM 分片顺序错乱），
   * 一段一条 polyline —— 断点之间不是路，连起来就是替数据编一条不存在的路。
   */
  const baseHaloRef = useRef<import("leaflet").Polyline[]>([]);
  const baseLayerRef = useRef<import("leaflet").Polyline[]>([]);
  /** 选中某天的高亮层：段数随断点变化，由下面的 effect 清空后逐段重画 */
  const dayGroupRef = useRef<import("leaflet").LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  /** 轨迹来源署名（geometry.attribution），与底图源的署名分开记，换源时互不影响 */
  const geometryAttrRef = useRef<string | null>(null);
  const readyRef = useRef(false);

  /*
   * ⚠ 这个状态是必需的，不是多余的。
   *
   * 地图的初始化是**异步**的（动态 import leaflet），而换源 effect 在挂载时就跑了 ——
   * 那时 tileRef.current 还是 null，直接 early return。
   * 等地图建好时，effect 的依赖没有变化，**它不会重跑** ——
   * 于是看门狗和失败监听从来没挂上，整条降级链是死的。
   *
   * 用一个状态在"地图建好了"这个时刻改变依赖，换来一次真正的执行。
   */
  const [mapReady, setMapReady] = useState(false);

  /*
   * 降级状态。
   *
   * `idx` 每一档各自记 —— 用户在街道图降级到 Esri 之后，切回地形图时
   * 不该被街道图的失败牵连。
   * `failed` 按源 id 记，全局共享：同一个源在别处失败过，这里就不必再试一遍。
   */
  const [idx, setIdx] = useState<Record<BaseLayer, number>>({ topo: 0, satellite: 0, street: 0 });
  const [failed, setFailed] = useState<string[]>([]);
  const errCountRef = useRef(0);
  /** 记住"降级到了哪个源"而不是记住一句话 —— 文案要跟着语言走 */
  const [fallbackSrc, setFallbackSrc] = useState<TileSource | null>(null);
  /** 署名默认收起 —— 常驻一条署名会吃掉 10–15% 的地图高度，还换行不齐 */
  const [attrOpen, setAttrOpen] = useState(false);
  /** 移动端名牌下的三行细节默认收起（地图太矮，见名牌处注释） */
  const [nameOpen, setNameOpen] = useState(false);

  /**
   * 当前生效的底图源：从候选链里挑第一个没失败过的。
   *
   * 全失败时退回链尾（最后一档）—— 那时地图肯定出不来图，
   * 但至少署名是对的，而且下面的提示条会说明情况。
   */
  const chain = SOURCES[layer];
  const usable = chain.findIndex((c) => !failed.includes(c.id));
  const activeIdx = usable >= 0 ? usable : chain.length - 1;
  const source = chain[Math.min(activeIdx, chain.length - 1)];
  const allFailed = usable < 0;
  /** 当前源的版权行（按语言取）—— 换源时 add/remove 用的就是这一条 */
  const attribution = pickCopy(locale, ATTR_COPY)(source.attrKey);

  /*
   * 图示轨迹 vs 官方里程。
   *
   * geometry.track 是原始折线等距抽稀到 400 点的结果，弦长系统性偏短
   * （GR10：官方 926km、图上 629km）。差得明显时要在图上说清楚，
   * 否则用户会把「图上量出来的 629km」当成路线真实长度。
   */
  const trackLengthKm = geometry.lengthKm;
  const trackGap =
    distanceKm !== null &&
    distanceKm > 0 &&
    trackLengthKm !== null &&
    Math.abs(trackLengthKm - distanceKm) / distanceKm > 0.08;

  const latlngs = useMemo(
    () => profile.map((p) => [p.lat, p.lon] as [number, number]),
    [profile],
  );

  /**
   * 轨迹按断点切段。
   *
   * geometry.breaks 是「后一个点在 track 里的下标」，那些点之间不是路，而是
   * OSM 分片拼接时的跳跃（GR11 有一处一步跳 432km 到地中海边）。地图必须分段画：
   * 画成一条实线等于替数据编了一条横穿国土的路。
   */
  const segments = useMemo(
    () => trackSegments(profile).map((seg) => seg.map((p) => [p.lat, p.lon] as [number, number])),
    [profile],
  );
  const breakCount = geometry.breaks?.length ?? 0;

  /* ── 初始化 ── */
  useEffect(() => {
    if (!holder.current || latlngs.length < 2 || mapRef.current) return;
    let disposed = false;

    (async () => {
      try {
        const L = (await import("leaflet")).default;
        if (disposed || !holder.current) return;

        // 残留标记会让 L.map() 直接抛错，先清掉
        resetLeafletContainer(holder.current);

        const map = L.map(holder.current, {
          /*
            缩放按钮**不用 Leaflet 自带的**。

            自带的会被钉在 top-left 的 10px 处，而那里正好是路线名牌的位置 ——
            两者曾经完全叠在一起（实测：都在 x=21 / y=77）。更麻烦的是它的尺寸
            由 Leaflet 的 CSS 决定，改名牌位置就得赌它多高，换个字体就错位。

            改成自己渲染（见下面 render 里的纵向布局），把名牌和按钮放进同一个
            flex 列：**结构上就不可能再重叠**，也不依赖任何魔数间距。
          */
          zoomControl: false,
          scrollWheelZoom: true, // 桌面端可以滚轮缩放，符合仪表盘预期
          attributionControl: true,
        });
        // import 是异步的，await 期间可能已经卸载 —— 这时不能把实例留在文档外
        if (disposed) {
          disposeMap(map);
          return;
        }
        mapRef.current = map;
        // 瓦片失败时我们把瓦片图本身藏掉，露出的就是这层底色 —— 不能是 Leaflet 默认的灰
        map.getContainer().style.background = palette.paper;

        /*
         * ⚠ attribution 留空，**完全由下面的换源 effect 管理**。
         *
         * 不能让 Leaflet 自动加：attributionControl 内部是**引用计数**，
         * 初始化时它加一次、effect 再加一次就变成计数 2，
         * 之后切源只减 1 —— 旧署名会一直留在图上，越积越多。
         * 实测切三次之后地图右下角同时挂着三个源的署名。
         */
        const tile = L.tileLayer(SOURCES[layer][0].url, {
          maxZoom: SOURCES[layer][0].maxZoom,
          attribution: "",
        }).addTo(map);
        tileRef.current = tile;

        // （瓦片失败与挂起的检测统一放在下面的换源 effect 里，避免两处重复计数）

        /*
         * 底轨：白色 halo + 彩色实线，两层叠着画。
         *
         * 之前是一条 3px 半透明蓝线（点位示意路线还用了虚线），在 OpenTopoMap 的
         * 等高线底图里几乎看不见 —— 质检报告 2.6 的原话。白 halo 是地图标注的
         * 通行做法：先铺一条比路线每侧宽 2px 的白线，彩色线永远有对比底色。
         */
        baseHaloRef.current = [];
        baseLayerRef.current = [];
        for (const pts of segments) {
          if (pts.length < 2) continue;
          baseHaloRef.current.push(
            L.polyline(pts, {
              color: mapColors.routeHalo,
              weight: 7,
              opacity: 0.9,
              lineJoin: "round",
              lineCap: "round",
            }).addTo(map),
          );
          baseLayerRef.current.push(
            L.polyline(pts, {
              color: mapColors.route,
              weight: 3,
              opacity: 0.9,
              lineJoin: "round",
              lineCap: "round",
            }).addTo(map),
          );
        }
        // 按天高亮由下面「选中某天」的 effect 逐段重画，这里留 leaflet 引用与容器
        leafletRef.current = L;
        dayGroupRef.current = L.layerGroup().addTo(map);

        /*
         * 高亮层（选中那天）：同样是 halo + 彩线，但更粗、完全不透明。
         * 其余段会淡到 0.25，所以厚度与对比都不需要靠「换个颜色」来制造 ——
         * 颜色继续用路线品牌色，不引入新的语义色。
         */
        // 高亮层的段数随断点变化，不在这里建，见「选中某天」的 effect

        // 同步游标。class 是给测试和样式用的 —— 地图上圆点太多，没 class 分不清
        cursorRef.current = L.circleMarker(latlngs[0], {
          radius: 7,
          color: mapColors.routeHalo,
          weight: 3,
          fillColor: mapColors.cursor,
          fillOpacity: 1,
          className: "hikeer-cursor",
        }).addTo(map);

        // POI
        const poi = L.layerGroup().addTo(map);
        for (const m of milestones) {
          const w = geometry.waypoints.find((x) => x.name === m.name);
          if (!w) continue;
          const color =
            w.kind === "summit"
              ? mapColors.summit
              : w.kind === "pass"
                ? mapColors.pass
                : w.kind === "camp"
                  ? mapColors.camp
                  : mapColors.other;
          L.circleMarker([w.lat, w.lon], {
            radius: 5,
            color: mapColors.routeHalo,
            weight: 1.5,
            fillColor: color,
            fillOpacity: 1,
          })
            .addTo(poi)
            .bindTooltip(
              `${w.name}${m.ele ? ` · ${Math.round(m.ele)}m` : ""}` +
                (m.offTrackKm > 3 ? t("offTrack", { km: m.offTrackKm.toFixed(0) }) : ""),
              { direction: "top", className: "hikeer-tip" },
            );
        }

        /*
         * 轨迹来源署名（官方开放数据许可要求注明出处）。
         * 与底图源署名分开记：换底图时只 remove 底图那一条，不会把轨迹来源也删掉。
         */
        if (geometry.quality === "official_gis" && geometry.attribution) {
          map.attributionControl.addAttribution(geometry.attribution);
          geometryAttrRef.current = geometry.attribution;
        }

        map.fitBounds(L.latLngBounds(latlngs), { padding: [24, 24] });
        readyRef.current = true;
        setMapReady(true);
      } catch (err) {
        console.error("[hikeer] map init failed:", err);
      }
    })();

    return () => {
      disposed = true;
      disposeMap(mapRef.current);
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latlngs, segments]);

  /* ── 图层切换：只换瓦片，不重建地图 ──
     重建会让视野、缩放全部归零，用户每切一次图就要重新找位置 */
  useEffect(() => {
    const map = mapRef.current;
    const t = tileRef.current;
    if (!map || !t) return;

    /*
     * 署名必须跟着换。
     *
     * Leaflet 的 `setUrl()` **不碰 attribution** —— 换源后地图右下角
     * 会继续显示上一个源的署名。这不是装饰问题：OSM 的 ODbL、Esri 的使用条款
     * 都要求署名与实际使用的数据一致，署名错了等同于没署名。
     */
    if (appliedAttrRef.current !== attribution) {
      if (appliedAttrRef.current) {
        map.attributionControl.removeAttribution(appliedAttrRef.current);
      }
      map.attributionControl.addAttribution(attribution);
      appliedAttrRef.current = attribution;
    }

    t.setUrl(source.url);
    t.options.maxZoom = source.maxZoom;
    // 换源后必须重画，否则旧瓦片会留在画布上
    t.redraw();

    /*
     * 两条失败通路，缺一不可：
     *
     *   tileerror   连接被拒 / 404 / DNS 失败 —— 快速失败
     *   看门狗      连接挂起，一张都没下下来 —— 慢速失败
     *
     * 只做前者的话，被屏蔽的源会让地图空几十秒（浏览器超时），
     * 期间用户完全不知道在等什么。
     */
    let okLoads = 0;

    /*
     * ⚠ 不能拿 `tileload` 直接当"加载成功"。
     *
     * Leaflet 的 `_tileReady(coords, err, tile)` 在**失败时也会 fire tileload** ——
     * 它的语义是"这张瓦片处理完了"，不是"加载成功了"：
     *
     *     if (err) { this.fire('tileerror', ...); }
     *     ...
     *     this.fire('tileload', ...);   // ← 失败路径同样会走到这里
     *
     * 实测被屏蔽的源：12 张瓦片全部失败，却收到 12 次 tileload，
     * 看门狗因此认为一切正常，整条降级链形同虚设。
     *
     * 判断真实加载成功的可靠依据是**图片自身的尺寸**：
     * 加载失败时 naturalWidth 为 0。
     */
    const onLoad = (e: { tile?: HTMLImageElement }) => {
      if (e.tile && e.tile.naturalWidth > 0) {
        okLoads += 1;
        errCountRef.current = 0;
      }
    };
    const onError = (e: { tile?: HTMLImageElement }) => {
      /*
       * 单张瓦片失败时先把这张图藏掉。
       *
       * 不藏的话 Leaflet 会留一个破图/灰块，GR20 的地图上就是一格一格的空洞。
       * 藏掉后露出的是容器的 paper 底色（见初始化里的 getContainer().style.background），
       * 视觉上等于「这一格暂时没图」，而不是「这条路线断了」。
       *
       * 不用 errorTileUrl：透明占位图会被 naturalWidth 统计成"加载成功"，
       * 看门狗因此永远不会降级。
       */
      if (e.tile) e.tile.style.visibility = "hidden";
      errCountRef.current += 1;
      if (errCountRef.current >= FAIL_THRESHOLD) {
        errCountRef.current = 0;
        setFailed((prev) => (prev.includes(source.id) ? prev : [...prev, source.id]));
      }
    };
    t.on("tileload", onLoad);
    t.on("tileerror", onError);

    const watchdog = setTimeout(() => {
      if (okLoads === 0) {
        setFailed((prev) => (prev.includes(source.id) ? prev : [...prev, source.id]));
      }
    }, HANG_TIMEOUT_MS);

    // 降级时告诉用户发生了什么 —— 静默换源会让人以为"地图就长这样"
    setFallbackSrc(activeIdx > 0 && !allFailed ? source : null);

    return () => {
      t.off("tileload", onLoad);
      t.off("tileerror", onError);
      clearTimeout(watchdog);
    };
  }, [
    mapReady,
    layer,
    source.url,
    source.maxZoom,
    attribution,
    source.labelKey,
    source.id,
    activeIdx,
    allFailed,
  ]);

  /*
   * 署名收起 / 展开。
   *
   * 保留 Leaflet 的 attributionControl（换源时的 removeAttribution/addAttribution
   * 逻辑在上一段 effect 里，是唯一正确的署名来源），只是默认把它 display:none，
   * 点右下角「©」才显示 —— 常驻一条署名会占掉地图 10–15% 的高度且换行不齐。
   * 键盘：按钮是原生 <button>，带 aria-expanded / aria-controls。
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const control = map.attributionControl?.getContainer?.();
    if (!control) return;
    control.id = "hikeer-map-attribution";
    control.style.display = attrOpen ? "block" : "none";
    control.style.right = "0.625rem";
    control.style.bottom = "3.5rem"; // 让开右下角的 © 按钮
    control.style.maxWidth = "min(92%, 34rem)";
    control.style.whiteSpace = "normal";
  }, [mapReady, attrOpen, attribution]);

  /* ── 联动：游标跟随里程 ── */
  useEffect(() => {
    if (!cursorRef.current || activeKm === null) return;
    const p = pointAtKm(profile, activeKm);
    if (p) cursorRef.current.setLatLng([p.lat, p.lon]);
  }, [activeKm, profile]);

  /* ── 联动：选中某天时高亮该段，其余淡出 ── */
  useEffect(() => {
    const group = dayGroupRef.current;
    const L = leafletRef.current;
    if (!group || !L || baseLayerRef.current.length === 0) return;

    group.clearLayers();

    if (activeDay === null) {
      for (const l of baseLayerRef.current) l.setStyle({ opacity: 0.9, weight: 3 });
      for (const l of baseHaloRef.current) l.setStyle({ opacity: 0.9, weight: 7 });
      return;
    }

    /*
     * 高亮段也要按断点切：一天的里程区间如果跨过断点，直接用 filter 连起来
     * 会在地图上补出一段不存在的路。相邻点下标不连续同样要断开。
     */
    const segs: [number, number][][] = [];
    let cur: [number, number][] = [];
    let prevIdx = -2;
    profile.forEach((p, i) => {
      if (p.dayId !== activeDay) return;
      if ((i !== prevIdx + 1 || p.breakBefore) && cur.length > 0) {
        segs.push(cur);
        cur = [];
      }
      cur.push([p.lat, p.lon]);
      prevIdx = i;
    });
    if (cur.length > 0) segs.push(cur);

    for (const pts of segs) {
      if (pts.length < 2) continue;
      L.polyline(pts, { color: mapColors.routeHalo, weight: 10, opacity: 1, lineCap: "round" }).addTo(group);
      L.polyline(pts, { color: mapColors.cursor, weight: 6, opacity: 1, lineCap: "round" }).addTo(group);
    }
    // 规范 §3.1：非激活日淡到 0.25；halo 一起淡，否则白线还是会抢视线
    for (const l of baseLayerRef.current) l.setStyle({ opacity: 0.25, weight: 2 });
    for (const l of baseHaloRef.current) l.setStyle({ opacity: 0.15, weight: 5 });
  }, [activeDay, profile, mapReady]);

  const activePoint = activeKm !== null ? pointAtKm(profile, activeKm) : null;

  /*
   * `isolate` 不能去掉：Leaflet 内部面板自带 z-index（pane 400 / control 800），
   * 而地图容器默认不创建层叠上下文 —— 它们会逃到根层叠上下文，
   * 盖住 sticky 头栏（z-30）和 TripBar（z-10）。
   */
  const layerSwitcher = (
    <div className="flex overflow-hidden rounded-lg border border-line bg-card/95 shadow-card backdrop-blur">
      {(Object.keys(SOURCES) as BaseLayer[]).map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => onLayerChange(k)}
          className={`px-2 py-1 text-ann font-medium transition sm:px-2.5 sm:py-1.5 sm:text-aux ${
            layer === k ? "bg-brand text-white" : "text-ink-faint hover:bg-paper hover:text-ink"
          }`}
        >
          {t(LAYER_KEY[k])}
        </button>
      ))}
    </div>
  );

  return (
    <div className="relative isolate h-full w-full overflow-hidden rounded-lg border border-line bg-card">
      <div ref={holder} className="h-full w-full" />

      {/*
        图层切换。
        桌面放在右上角；移动端不能放右上 —— 390px 宽时它和左上角名牌必然重叠，
        实测名牌被压掉一截、最小的那个图层按钮被完全盖住。
        移动端于是把它挪进左上角那一列（名牌下方），按钮也更紧凑。
      */}
      <div className="absolute right-2.5 top-2.5 z-[400] hidden sm:block">{layerSwitcher}</div>

      {/*
        左上：路线名 + 几何来源 + 缩放按钮，**同一个纵向 flex 列**。

        为什么放在一列里：这两样以前各自绝对定位，结果完全叠在一起
        （Leaflet 的 zoom 控件和我方名牌都在 top-left 10px 处）。
        放进同一个 normal-flow 列之后，名牌换行变高也好、字体变化也好，
        下面的按钮会自动跟着走 —— 结构上不可能重叠，不需要猜偏移量。

        宽度上限留出右上角图层切换器的位置（约 177px），否则长路线名会压过去。
      */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 z-[400] flex max-w-[calc(100%-9rem)] flex-col items-start gap-1.5 sm:max-w-[calc(100%-13rem)]">
        <div
          data-map-overlay="name"
          className="pointer-events-auto rounded-lg border border-line bg-card/95 px-2.5 py-1.5 shadow-card backdrop-blur sm:pointer-events-none"
        >
          {/*
            移动端默认只显示路线名：地图高度只有 46vh，名字下面那三行（图源、
            里程口径、断点）会把地图吃掉五分之一。
            想看细节点右侧小箭头，展开后各行的含义与桌面端完全一致。
          */}
          <div className="flex items-start gap-1.5">
            <div className="min-w-0 truncate text-body font-semibold text-ink">{routeName}</div>
            <button
              type="button"
              onClick={() => setNameOpen((v) => !v)}
              aria-expanded={nameOpen}
              aria-label={nameOpen ? t("nameDetailsCollapse") : t("nameDetailsExpand")}
              title={nameOpen ? t("nameDetailsCollapse") : t("nameDetailsExpand")}
              className="-mr-1 -mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-faint transition hover:bg-paper hover:text-ink sm:hidden"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className={`h-3 w-3 transition-transform ${nameOpen ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
            </button>
          </div>
          <div className={nameOpen ? "block" : "hidden sm:block"}>
          <div className="text-ann text-ink-faint">
            {/*
              ⚠ 最后一档必须区分「点位示意」与「完全没有轨迹」。
              原先是二元判断，quality=none 会落进"点位示意连线"——
              而那时地图上根本没有线，等于告诉用户"有一条示意线"。
            */}
            {geometry.quality === "official_gis"
              ? t("qualityOfficial")
              : geometry.quality === "osm_relation"
                ? t("qualityOsmRelation")
                : geometry.quality === "osm_routed"
                  ? t("qualityOsmRouted")
                  : geometry.quality === "osm_waypoints"
                    ? t("qualityWaypoints")
                    : t("qualityNone")}
          </div>
          {/*
            图示轨迹长度 vs 官方里程。
            轨迹是等距抽稀到 400 点的简化折线，弦长系统性偏短（GR10：官方 926km / 图上 629km）。
            差得明显时单独写一行，不把两个数揉成一个。
          */}
          {trackGap && trackLengthKm !== null && distanceKm !== null && (
            <div className="text-ann text-ink-faint" title={t("trackGapTitle")}>
              {t("trackGap", { track: km(trackLengthKm), official: km(distanceKm) })}
            </div>
          )}
          {breakCount > 0 && (
            <div className="text-ann text-ink-faint" title={t("breakNoteTitle")}>
              {t("breakNote", { n: breakCount })}
            </div>
          )}
          </div>
        </div>

        <div className="pointer-events-auto sm:hidden">{layerSwitcher}</div>

        {/* 只有地图就绪后按钮才有意义 */}
        {mapReady && (
          <div
            data-map-overlay="zoom"
            className="pointer-events-auto flex flex-col overflow-hidden rounded-lg border border-line bg-card/95 shadow-card backdrop-blur"
          >
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label={t("zoomIn")}
              title={t("zoomIn")}
              className="flex h-8 w-8 items-center justify-center text-h font-medium leading-none text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              +
            </button>
            <span className="mx-1.5 h-px bg-line" aria-hidden />
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label={t("zoomOut")}
              title={t("zoomOut")}
              className="flex h-8 w-8 items-center justify-center text-h font-medium leading-none text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              −
            </button>
          </div>
        )}
      </div>

      {/*
        署名收进右下角「©」按钮，点开才显示。

        之前是一条常驻署名（底图 © 一行、轨迹来源又一行），
        在地图高度 46vh 的布局里吃掉 10–15%，而且换行不齐。
        署名内容仍然来自 Leaflet 的 attributionControl（换源时由上面的 effect
        精确 add/remove），这里只控制它的 display，不另起一套文案 ——
        两套文案迟早会对不上。
      */}
      <div className="absolute bottom-2.5 right-2.5 z-[900]">
        <button
          type="button"
          onClick={() => setAttrOpen((v) => !v)}
          aria-expanded={attrOpen}
          aria-controls="hikeer-map-attribution"
          aria-label={attrOpen ? t("attrCollapse") : t("attrExpand")}
          title={t("attrTitle")}
          className="flex h-7 min-w-7 items-center justify-center rounded-md border border-line bg-card/95 px-1.5 text-ann font-medium text-ink-soft shadow-card backdrop-blur transition hover:bg-paper hover:text-ink"
        >
          ©
        </button>
      </div>

      {/*
        降级提示。
        静默换源会让人以为"这个地图本来就长这样"；而底图变了意味着
        地形细节、路网密度都变了，用户有权知道自己在看什么。
      */}
      {fallbackSrc && !allFailed && (
        <div className="absolute bottom-11 right-2.5 z-[400] flex items-center gap-2 rounded-lg border border-warn/30 bg-warn-soft/95 px-2.5 py-1.5 text-ann text-warn-ink shadow-card backdrop-blur">
          <span aria-hidden>⚠</span>
          {t("fallbackNote", { source: t(fallbackSrc.labelKey) })}
          <span className="text-warn-ink/70">{t("fallbackSuffix")}</span>
        </div>
      )}

      {/*
        全部候选源都失败时**明说**，而不是留一张空地图。
        空白地图会让人以为"这条线没有轨迹" —— 那是完全错误的结论。
      */}
      {allFailed && (
        <div className="absolute inset-x-4 top-1/2 z-[400] -translate-y-1/2 rounded-lg border border-danger/30 bg-danger-soft/95 px-4 py-3 text-center shadow-card-lift backdrop-blur">
          <p className="text-body font-semibold text-danger-ink">{t("allFailedTitle")}</p>
          <p className="mt-1 text-aux text-ink-soft">
            {t("allFailedA", { n: chain.length })}
            <b className="font-medium text-ink">{t("allFailedB")}</b>
            {t("allFailedC")}
          </p>
        </div>
      )}

      {/* 读数角标 */}
      {activeKm !== null && activePoint && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] rounded-lg bg-ink/90 px-3 py-1.5 font-mono text-aux tabular-nums text-white shadow-card-lift">
          <div className="flex items-baseline gap-3">
            <span>
              <span className="text-white/55">{t("readKm")}</span>
              {activeKm.toFixed(1)} km
            </span>
            {activeEle !== null && (
              <span>
                <span className="text-white/55">{t("readAlt")}</span>
                {Math.round(activeEle)} m
              </span>
            )}
            {activePoint.grade !== null && (
              <span>
                <span className="text-white/55">{t("readGrade")}</span>
                {activePoint.grade > 0 ? "+" : ""}
                {activePoint.grade.toFixed(1)}%
              </span>
            )}
            {activePoint.dayId !== null && (
              <span className="text-white/55">D{activePoint.dayId}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
