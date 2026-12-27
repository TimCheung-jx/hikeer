/**
 * 卡片地图的精简几何
 * ==================
 *
 * 列表页把路线交给客户端组件画地图，但**整份几何远超地图所需**：
 * 一份 geometry 里有轨迹（≤400 点）、沿轨迹高程采样、三维地形网格
 * （nx×ny 个高程值）、OSM 对象 id、来源列表…… 106 条路线叠加起来，
 * 光序列化进 RSC payload 就有 3 MB 以上，HTML 变成 5 MB —— 这是
 * 打开慢的头号原因。
 *
 * 地图实际只用到 quality / track / waypoints / breaks / attribution，
 * 而且卡片高度只有 200px 上下，400 个点的轨迹在屏幕上一个像素里
 * 挤着三四个点，纯属浪费。
 *
 * 所以这里按「断点分段 + 每段重采样」返回一份够画的地图数据：
 *
 *   - 断点必须保留：断点两边不是路，画成实线就是编一条不存在的路
 *   - 分段重采样后再算断点下标，保证拆分位置仍然对得上
 *   - 其他字段一律不带，别让它们跟着过网络
 */

import type { Geometry } from "./schema";

/** 地图只需要这几项 —— 让类型系统帮忙挡住"顺手多传一个字段" */
export type MapGeometry = Pick<
  Geometry,
  "quality" | "track" | "waypoints" | "breaks" | "attribution"
>;

/** 每一段最多保留多少点。200px 高的卡片，60 点已经比像素还密 */
const POINTS_PER_SEGMENT = 40;
/** 总点数上限，防止断点特别多时又铺满 */
const MAX_POINTS = 220;

export function previewGeometry(geometry: Geometry): MapGeometry {
  const breaks = (geometry.breaks ?? []).filter((b) => b > 0 && b < geometry.track.length);
  const cuts = [0, ...breaks, geometry.track.length];

  const track: [number, number][] = [];
  const nextBreaks: number[] = [];

  for (let s = 0; s < cuts.length - 1; s += 1) {
    const start = cuts[s];
    const end = cuts[s + 1];
    const length = end - start;
    if (length <= 0) continue;

    const step = Math.max(1, Math.ceil(length / POINTS_PER_SEGMENT));
    if (s > 0) nextBreaks.push(track.length);
    for (let i = start; i < end; i += step) {
      const point = geometry.track[i];
      if (point) track.push(point);
    }
    // 段尾一定要留：否则轨迹比真实走向短一截
    const last = geometry.track[end - 1];
    if (last && track[track.length - 1] !== last) track.push(last);
  }

  /* 总量封顶：按等步长抽稀，断点按抽稀后的位置重新映射 */
  if (track.length > MAX_POINTS) {
    const stride = Math.ceil(track.length / MAX_POINTS);
    const keptIndex = new Map<number, number>();
    const kept: [number, number][] = [];
    for (let i = 0; i < track.length; i += stride) {
      keptIndex.set(i, kept.length);
      kept.push(track[i]);
    }
    const remapped = nextBreaks
      .map((b) => {
        for (let i = b; i < track.length; i += 1) {
          const mapped = keptIndex.get(i);
          if (mapped !== undefined) return mapped;
        }
        return -1;
      })
      .filter((b) => b > 0);
    return {
      quality: geometry.quality,
      track: kept,
      waypoints: geometry.waypoints,
      breaks: remapped.length > 0 ? remapped : null,
      attribution: geometry.attribution,
    };
  }

  return {
    quality: geometry.quality,
    track,
    waypoints: geometry.waypoints,
    breaks: nextBreaks.length > 0 ? nextBreaks : null,
    attribution: geometry.attribution,
  };
}
