type Point = [number, number];

/** 在等距锚点之间保留转弯。只选源点，不能插值；调用方已保留每段首尾。 */
export function retainBends(points: Point[], anchors: number[], km: number): number[] {
  if (points.length === anchors.length) return anchors;
  if (points.length < 2) return anchors;
  // 长距离路线适当放宽横向误差，避免几万点拖慢手机地图。
  const tolerance = Math.max(5, Math.min(15, km / 40));
  const result = [anchors[0]];
  for (let i = 1; i < anchors.length; i++) {
    const ends = [anchors[i]];
    while (ends.length) {
      const start = result[result.length - 1];
      const end = ends.pop()!;
      const [lat, lon] = points[start];
      const scale = Math.cos(lat * Math.PI / 180);
      const dx = (points[end][1] - lon) * scale;
      const dy = points[end][0] - lat;
      const length2 = dx * dx + dy * dy;
      // 长直段也保留约每公里一个原始点。
      let worst = (tolerance / 111000) ** 2;
      let split = -1;
      for (let j = start + 1; j < end; j++) {
        const x = (points[j][1] - lon) * scale;
        const y = points[j][0] - lat;
        const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
        const error = (x - t * dx) ** 2 + (y - t * dy) ** 2;
        if (error > worst) {
          worst = error;
          split = j;
        }
      }
      if (split < 0 && end > start + 1 && length2 > (1 / 111) ** 2) split = Math.floor((start + end) / 2);
      if (split < 0) result.push(end);
      else ends.push(end, split);
    }
  }
  return result;
}

/** 等距采样容易漏掉狭窄山峰，保留文件中实际记录的最高和最低位置。 */
export function retainExtremes(ele: (number | null)[], indices: number[]): number[] {
  let low = -1;
  let high = -1;
  ele.forEach((h, i) => {
    if (h === null || !Number.isFinite(h)) return;
    if (low < 0 || h < ele[low]!) low = i;
    if (high < 0 || h > ele[high]!) high = i;
  });
  return low < 0 ? indices : [...new Set([...indices, low, high])].sort((a, b) => a - b);
}
