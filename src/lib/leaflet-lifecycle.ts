/**
 * Leaflet 实例的销毁
 * ==================
 *
 * **每个 map 实例只能 `remove()` 一次。**
 *
 * Leaflet 的 `Map.remove()` 内部有这么一段：
 *
 *     if (this._containerId !== this._container._leaflet_id)
 *       throw new Error('Map container is being reused by another instance');
 *     delete this._container._leaflet_id;
 *
 * 也就是说**第一次 remove 会把容器的 `_leaflet_id` 删掉**，
 * 于是第二次调用必然走进那个 throw。
 *
 * 这个坑很隐蔽：报错信息说的是"容器被另一个实例复用了"，
 * 听起来像是两个地图抢一个 DOM 节点，实际上只是**同一个实例被销毁了两次**。
 * 而且 React 在 StrictMode 下会「挂载 → 清理 → 再挂载」，
 * 所以这个错在开发模式下每次进页面都会出现。
 *
 * 这里把它收成一个函数，并且吞掉"已经移除过"的异常 ——
 * 销毁一个已经销毁的对象不该是个错误，重试也不会有别的结果。
 */
export function disposeMap(map: { remove: () => void } | null | undefined): void {
  if (!map) return;
  try {
    map.remove();
  } catch {
    /* 已经销毁过了。再抛也没有任何可采取的动作 */
  }
}

/**
 * 清掉容器上可能残留的 Leaflet 标记。
 *
 * 万一某次初始化在中途失败（比如动态 import 被中断），容器上会留下
 * `_leaflet_id` 但没有任何实例能去清它 —— 之后 `L.map()` 会直接抛错，
 * 而这个地图就永久性地渲染不出来了。
 */
export function resetLeafletContainer(el: HTMLElement | null): void {
  if (!el) return;
  const node = el as HTMLElement & { _leaflet_id?: number };
  if (node._leaflet_id !== undefined) {
    delete node._leaflet_id;
  }
}
