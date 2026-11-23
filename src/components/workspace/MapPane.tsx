"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { disposeMap, resetLeafletContainer } from "@/lib/leaflet-lifecycle";
import { pointAtKm, type Milestone, type TrackPoint } from "@/lib/trackmath";
import type { Geometry } from "@/lib/schema";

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
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
}

const SOURCES: Record<BaseLayer, TileSource[]> = {
  topo: [
    {
      id: "opentopomap",
      label: "OpenTopoMap",
      url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      attribution:
        '© <a href="https://opentopomap.org">OpenTopoMap</a> · 数据 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 17,
    },
    {
      id: "esri-topo",
      label: "Esri 地形图",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
      attribution: '© <a href="https://www.esri.com/">Esri</a> World Topo Map',
      maxZoom: 16,
    },
    {
      id: "esri-natgeo",
      label: "Esri NatGeo",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}",
      attribution: '© <a href="https://www.esri.com/">Esri</a> National Geographic',
      maxZoom: 16,
    },
    {
      id: "esri-relief",
      label: "Esri 地貌晕渲",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}",
      attribution: '© <a href="https://www.esri.com/">Esri</a> Shaded Relief',
      maxZoom: 13,
    },
  ],
  satellite: [
    {
      id: "esri-imagery",
      label: "Esri 卫星影像",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      attribution: '© <a href="https://www.esri.com/">Esri</a> World Imagery',
      maxZoom: 17,
    },
  ],
  street: [
    {
      id: "osm",
      label: "OpenStreetMap",
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    },
    {
      id: "esri-street",
      label: "Esri 街道图",
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      attribution: '© <a href="https://www.esri.com/">Esri</a> World Street Map',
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

/** 图层名。和"源名"是两回事 —— 一档图层下面可能挂着好几个候选源 */
const LAYER_LABEL: Record<BaseLayer, string> = {
  topo: "地形图",
  satellite: "卫星影像",
  street: "街道图",
};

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
}: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const tileRef = useRef<import("leaflet").TileLayer | null>(null);
  /** 我们自己加到 attributionControl 上的那一条，用于换源时精确移除 */
  const appliedAttrRef = useRef<string | null>(null);
  const cursorRef = useRef<import("leaflet").CircleMarker | null>(null);
  const dayLayerRef = useRef<import("leaflet").Polyline | null>(null);
  const baseLayerRef = useRef<import("leaflet").Polyline | null>(null);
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
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);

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


  const latlngs = useMemo(
    () => profile.map((p) => [p.lat, p.lon] as [number, number]),
    [profile],
  );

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

        // 底轨：常驻，代表全线
        baseLayerRef.current = L.polyline(latlngs, {
          color: "#2563eb",
          weight: 3,
          opacity: 0.85,
          dashArray: geometry.quality === "osm_waypoints" ? "6 5" : undefined,
          lineJoin: "round",
        }).addTo(map);

        // 高亮层（选中那天）
        dayLayerRef.current = L.polyline([], {
          color: "#dc2626",
          weight: 6,
          opacity: 0.95,
          lineCap: "round",
        }).addTo(map);

        // 同步游标。class 是给测试和样式用的 —— 地图上圆点太多，没 class 分不清
        cursorRef.current = L.circleMarker(latlngs[0], {
          radius: 7,
          color: "#fff",
          weight: 3,
          fillColor: "#dc2626",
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
              ? "#dc2626"
              : w.kind === "pass"
                ? "#d97706"
                : w.kind === "camp"
                  ? "#7c2d12"
                  : "#2563eb";
          L.circleMarker([w.lat, w.lon], {
            radius: 5,
            color: "#fff",
            weight: 1.5,
            fillColor: color,
            fillOpacity: 1,
          })
            .addTo(poi)
            .bindTooltip(
              `${w.name}${m.ele ? ` · ${Math.round(m.ele)}m` : ""}` +
                (m.offTrackKm > 3 ? `（距轨迹约 ${m.offTrackKm.toFixed(0)}km）` : ""),
              { direction: "top", className: "hikeer-tip" },
            );
        }

        map.fitBounds(L.latLngBounds(latlngs), { padding: [24, 24] });
        readyRef.current = true;
        setMapReady(true);
      } catch (err) {
        console.error("[hikeer] 地图初始化失败：", err);
      }
    })();

    return () => {
      disposed = true;
      disposeMap(mapRef.current);
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latlngs]);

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
    if (appliedAttrRef.current !== source.attribution) {
      if (appliedAttrRef.current) {
        map.attributionControl.removeAttribution(appliedAttrRef.current);
      }
      map.attributionControl.addAttribution(source.attribution);
      appliedAttrRef.current = source.attribution;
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
    const onError = () => {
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
    setFallbackNote(activeIdx > 0 && !allFailed ? `底图已降级为 ${source.label}` : null);

    return () => {
      t.off("tileload", onLoad);
      t.off("tileerror", onError);
      clearTimeout(watchdog);
    };
  }, [mapReady, layer, source.url, source.maxZoom, source.attribution, source.label, source.id, activeIdx, allFailed]);

  /* ── 联动：游标跟随里程 ── */
  useEffect(() => {
    if (!cursorRef.current || activeKm === null) return;
    const p = pointAtKm(profile, activeKm);
    if (p) cursorRef.current.setLatLng([p.lat, p.lon]);
  }, [activeKm, profile]);

  /* ── 联动：选中某天时高亮该段，其余淡出 ── */
  useEffect(() => {
    if (!dayLayerRef.current || !baseLayerRef.current) return;

    if (activeDay === null) {
      dayLayerRef.current.setLatLngs([]);
      baseLayerRef.current.setStyle({ opacity: 0.85, weight: 3 });
      return;
    }

    const seg = profile.filter((p) => p.dayId === activeDay).map((p) => [p.lat, p.lon] as [number, number]);
    dayLayerRef.current.setLatLngs(seg);
    // 规范 §3.1：非激活日淡到 0.25
    baseLayerRef.current.setStyle({ opacity: 0.25, weight: 2 });
  }, [activeDay, profile]);

  const activePoint = activeKm !== null ? pointAtKm(profile, activeKm) : null;

  /*
   * `isolate` 不能去掉：Leaflet 内部面板自带 z-index（pane 400 / control 800），
   * 而地图容器默认不创建层叠上下文 —— 它们会逃到根层叠上下文，
   * 盖住 sticky 头栏（z-30）和 TripBar（z-10）。
   */
  return (
    <div className="relative isolate h-full w-full overflow-hidden rounded-lg border border-line bg-white">
      <div ref={holder} className="h-full w-full" />

      {/* 图层切换 */}
      <div className="absolute right-2.5 top-2.5 z-[400] flex overflow-hidden rounded-lg border border-line bg-white/95 shadow-[var(--shadow-card)] backdrop-blur">
        {(Object.keys(SOURCES) as BaseLayer[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onLayerChange(k)}
            className={`px-2.5 py-1.5 text-[11.5px] font-medium transition ${
              layer === k ? "bg-brand text-white" : "text-ink-faint hover:bg-paper hover:text-ink"
            }`}
          >
            {LAYER_LABEL[k]}
          </button>
        ))}
      </div>

      {/*
        左上：路线名 + 几何来源 + 缩放按钮，**同一个纵向 flex 列**。

        为什么放在一列里：这两样以前各自绝对定位，结果完全叠在一起
        （Leaflet 的 zoom 控件和我方名牌都在 top-left 10px 处）。
        放进同一个 normal-flow 列之后，名牌换行变高也好、字体变化也好，
        下面的按钮会自动跟着走 —— 结构上不可能重叠，不需要猜偏移量。

        宽度上限留出右上角图层切换器的位置（约 177px），否则长路线名会压过去。
      */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 z-[400] flex max-w-[calc(100%-13rem)] flex-col items-start gap-1.5">
        <div
          data-map-overlay="name"
          className="rounded-lg border border-line bg-white/95 px-2.5 py-1.5 shadow-[var(--shadow-card)] backdrop-blur"
        >
          <div className="truncate text-[12px] font-semibold text-ink">{routeName}</div>
          <div className="text-[10px] text-ink-faint">
            {/*
              ⚠ 最后一档必须区分「点位示意」与「完全没有轨迹」。
              原先是二元判断，quality=none 会落进"点位示意连线"——
              而那时地图上根本没有线，等于告诉用户"有一条示意线"。
            */}
            {geometry.quality === "official_gis"
              ? "官方开放数据轨迹"
              : geometry.quality === "osm_relation"
                ? "实测测绘轨迹"
                : geometry.quality === "osm_routed"
                  ? "沿实测山径求解"
                  : geometry.quality === "osm_waypoints"
                    ? "点位示意连线（非实际路径）"
                    : "无轨迹数据"}
          </div>
        </div>

        {/* 只有地图就绪后按钮才有意义 */}
        {mapReady && (
          <div
            data-map-overlay="zoom"
            className="pointer-events-auto flex flex-col overflow-hidden rounded-lg border border-line bg-white/95 shadow-[var(--shadow-card)] backdrop-blur"
          >
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="放大"
              title="放大"
              className="flex h-8 w-8 items-center justify-center text-[17px] font-medium leading-none text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              +
            </button>
            <span className="mx-1.5 h-px bg-line" aria-hidden />
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="缩小"
              title="缩小"
              className="flex h-8 w-8 items-center justify-center text-[17px] font-medium leading-none text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              −
            </button>
          </div>
        )}
      </div>

      {/*
        非 OSM 来源的轨迹必须在地图上署名。

        `geometry.attribution` 这个字段一直存在，但此前**没有任何地方渲染它** ——
        等于许可要求写了却没人执行。官方开放数据（香港渔护署 / CSDI）尤其不能漏，
        它的开放许可本来就以"注明出处"为前提。
        OSM 来源不用重复：Leaflet 的 attribution 控件已经署了 OpenStreetMap。
      */}
      {geometry.quality === "official_gis" && geometry.attribution && (
        <div className="pointer-events-none absolute bottom-2.5 left-1/2 z-[400] max-w-[92%] -translate-x-1/2 truncate rounded bg-white/85 px-2 py-0.5 text-[10px] text-ink-faint shadow-sm backdrop-blur">
          {geometry.attribution}
        </div>
      )}

      {/*
        降级提示。
        静默换源会让人以为"这个地图本来就长这样"；而底图变了意味着
        地形细节、路网密度都变了，用户有权知道自己在看什么。
      */}
      {fallbackNote && !allFailed && (
        <div className="absolute bottom-2.5 right-2.5 z-[400] flex items-center gap-2 rounded-lg border border-warn/30 bg-warn-soft/95 px-2.5 py-1.5 text-[10.5px] text-warn shadow-[var(--shadow-card)] backdrop-blur">
          <span aria-hidden>⚠</span>
          {fallbackNote}
          <span className="text-warn/70">（原底图源不可达）</span>
        </div>
      )}

      {/*
        全部候选源都失败时**明说**，而不是留一张空地图。
        空白地图会让人以为"这条线没有轨迹" —— 那是完全错误的结论。
      */}
      {allFailed && (
        <div className="absolute inset-x-4 top-1/2 z-[400] -translate-y-1/2 rounded-lg border border-danger/30 bg-danger-soft/95 px-4 py-3 text-center shadow-[var(--shadow-card-lift)] backdrop-blur">
          <p className="text-[12.5px] font-semibold text-danger">底图加载失败</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
            {chain.length} 个底图源都连不上（网络受限或服务方变更）。
            <b className="font-medium text-ink">轨迹本身仍按真实坐标绘制</b>
            ，只是没有底图参照。
          </p>
        </div>
      )}

      {/* 读数角标 */}
      {activeKm !== null && activePoint && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] rounded-lg bg-ink/90 px-3 py-1.5 font-mono text-[11.5px] tabular-nums text-white shadow-lg">
          <div className="flex items-baseline gap-3">
            <span>
              <span className="text-white/55">里程 </span>
              {activeKm.toFixed(1)} km
            </span>
            {activeEle !== null && (
              <span>
                <span className="text-white/55">海拔 </span>
                {Math.round(activeEle)} m
              </span>
            )}
            {activePoint.grade !== null && (
              <span>
                <span className="text-white/55">坡度 </span>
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
