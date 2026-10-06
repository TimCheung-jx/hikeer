"use client";

import { useEffect, useRef } from "react";

import { disposeMap, resetLeafletContainer } from "@/lib/leaflet-lifecycle";
import type { Geometry } from "@/lib/schema";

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
 *   osm_waypoints  虚线 —— 由真实点位连成的**示意线**，没有真实路径的弯曲
 *
 * 这条区分是硬要求：把示意图渲染得像真实轨迹，会让人以为我们掌握了精确路径。
 * 虚线 + 图例说明，成本很低，但它决定了用户会不会拿着这张图进山。
 */

interface Props {
  geometry: Geometry;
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
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);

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

      const tiles = L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
        {
          maxZoom: 16,
          attribution:
            '底图 © <a href="https://www.esri.com/">Esri</a>（World Topo Map）· 轨迹 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        },
      ).addTo(map);

      // 瓦片加载失败时明确告诉用户"是底图没加载出来"，而不是让人以为这条线没有轨迹
      let tileErrors = 0;
      tiles.on("tileerror", () => {
        tileErrors += 1;
        if (tileErrors === 3 && holder.current) {
          const warn = document.createElement("div");
          warn.className =
            "pointer-events-none absolute inset-x-0 bottom-0 z-[400] bg-warn-soft/95 px-2 py-1 text-center text-[10.5px] text-warn";
          warn.textContent = "底图瓦片加载失败（网络受限）—— 轨迹仍按真实坐标绘制";
          holder.current.parentElement?.appendChild(warn);
        }
      });

      // 轨迹
      L.polyline(latlngs, {
        color: "#b3261e",
        weight: 3,
        opacity: 0.9,
        /*
         * 只有"点位直线连线"才画虚线。
         * osm_routed 的几何是沿真实山径求解出来的，线本身是真的，
         * 不确定的是"选哪条山径"——那件事由图上文字和剖面说明交代，
         * 用虚线反而会让人以为连坐标都是假的。
         */
        dashArray: geometry.quality === "osm_waypoints" ? "6 5" : undefined,
        lineJoin: "round",
      }).addTo(map);

      // 起终点
      const first = latlngs[0];
      const last = latlngs[latlngs.length - 1];
      L.circleMarker(first, {
        radius: 6,
        color: "#fff",
        weight: 2,
        fillColor: "#3f9142",
        fillOpacity: 1,
      }).addTo(map).bindTooltip("起点", { permanent: false });
      L.circleMarker(last, {
        radius: 6,
        color: "#fff",
        weight: 2,
        fillColor: "#2f6fed",
        fillOpacity: 1,
      }).addTo(map).bindTooltip("终点", { permanent: false });

      // 具名点位
      for (const w of geometry.waypoints) {
        const color =
          w.kind === "summit" ? "#c0392b" : w.kind === "pass" ? "#c2620a" : w.kind === "camp" ? "#7a5c1e" : "#2f6fed";
        L.circleMarker([w.lat, w.lon], {
          radius: 4.5,
          color: "#fff",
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
        console.error("[hikeer] 地图初始化失败：", err);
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
  }, [geometry, showLabels, interactive]);

  /* 没有几何数据时诚实说明，而不是显示一个空地图 */
  if (geometry.track.length < 2) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-paper"
        style={{ height }}
      >
        <span className="text-[12.5px] text-ink-soft">暂无轨迹</span>
        <span className="px-6 text-center text-[11px] leading-relaxed text-ink-faint">
          我们没能在 OpenStreetMap 里找到这条线的轨迹或可用的具名点位
        </span>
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
      <div className="pointer-events-none absolute left-2 top-2 z-[400] rounded-md bg-card/92 px-2 py-1 text-[10px] leading-tight text-ink-soft shadow-sm backdrop-blur">
        <span className="font-medium">{name}</span>
        <span className="ml-1.5 text-ink-faint">
          {geometry.quality === "osm_relation"
            ? "实线 = 测绘轨迹"
            : geometry.quality === "osm_routed"
              ? "实线 = 沿山径求解"
              : "虚线 = 点位示意连线"}
        </span>
      </div>
    </div>
  );
}
