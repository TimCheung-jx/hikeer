# data/gpx/

外部下载的轨迹文件（GPX / GeoJSON / KML），作为 `geometry.track` 的来源。

## 为什么单独放

之前所有轨迹都是采集脚本按 OSM 关系或途经点求出来的。对长距离步道这条路走不通 ——
OSM 上它们通常被拆成十几段互不相连的 way，求解器只能走最短可通行的路网，
于是抄近道，画出来的线比实际短 30–45%，**而地图上看不出问题**。

这里的文件是官方或开放数据渠道直接拿到的整条线，比我们自己拼的可靠。

## 入库规则

1. 必须有明确来源 URL 与许可（官方发布 / CC / ODbL / 公有领域）。
2. 保存原始文件，不手工编辑。
3. 导入时把文件名记为 `<route-id>.<ext>`，用 `scripts/import-gpx.ts` 转换。
4. 转换后在 `geometry.note` 里写明来源与许可。

## 已入库来源

| 文件 | 来源 | 许可 | 说明 |
|---|---|---|---|
| `gr10-pyrenees.gpx` | OSM superroute [relation/7411272](https://www.openstreetmap.org/relation/7411272)（FFRP 维护，9 个分段关系） | ODbL 1.0 | 按节点连通性串成一条线；1 处 1.2 km 断点，2 个 trkseg。926 km。官方 FFRandonnée 页面称"约 1,100 km 含变线"，主线路常引作 900 km |
| `gr11-pyrenees.gpx` | OSM superroute [relation/8865914](https://www.openstreetmap.org/relation/8865914)（Senda Pirenaica，37 个分段） | ODbL 1.0 | 4 个 trkseg；主线 Cap de Creus→(43.1458,-1.5174) 771.7 km 连续，末段 31.6 km 至 Cape Higuer 缺 ~20 km 连接段。合计 804 km |
| `via-alpina-red-1.gpx` | OSM superroute [relation/1665395](https://www.openstreetmap.org/relation/1665395)（R1–R161 阶段关系，剔除 3 条 alternative） | ODbL 1.0 | 40 个 trkseg，way 全部覆盖无重复，189,789 点。官方 viaalpina.com 称 Red Trail "about 1,500 miles"（≈2,414 km） |
| `via-dinarica.gpx` | 官方平台 [trail.viadinarica.com](https://trail.viadinarica.com/en/download.tour.gpx?i=17291189&playlist=1&project=oar-via-dinarica)（Outdooractive 白标，White Trail 全线单文件） | 官方发布，未标注 CC（署名 Via Dinarica BiH） | 单 trkseg，55,838 点，1,260 km。注意：White Trail 主线约 1,260 km，2,000 km 指的是白/蓝/绿三条线合计 |
