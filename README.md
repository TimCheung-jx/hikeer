# hikeer · 徒步路线决策引擎

[中文](README.md) · [English](README.en.md)

[![License: Apache-2.0](https://img.shields.io/badge/code-Apache--2.0-blue.svg)](LICENSE)
[![Data: CC BY 4.0](https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by/4.0/)

> 线上地址：<https://hikeer.vip>（中英双语，HTTPS）

不是"哪条线更美"，而是回答**「这条线现在能不能进、我出发那天能不能进、凭什么」**。

把散落在官方公告、游记、OSM 里的徒步情报，变成**可筛选、可对比、可回溯出处、中英双语**的结构化路线数据。

- 路线库：**106 条**路线 / **18 个地区** / **1,027 条来源**
- 双语：中文（根路径）+ English（`/en`），UI 与数据 100% 覆盖
- 每条结论都能点回原文：来源标题、链接、发布时间、抓取时间、置信度

> 状态：个人项目，持续维护中，**代码 Apache-2.0、数据 CC BY 4.0 开源**（衍生作品需保留署名，见 [许可与署名](#许可与署名)）。数据以官方公告为准，页面不构成通行许可。

---

## 一眼看全貌

| 中文首页 | English landing |
|---|---|
| ![中文首页](docs/screenshots/readme/landing-zh.jpg) | ![English landing](docs/screenshots/readme/landing-en.jpg) |

| 路线工作台（中文） | Route workbench (English) |
|---|---|
| ![路线工作台](docs/screenshots/readme/route-zh.jpg) | ![Route workbench](docs/screenshots/readme/route-en.jpg) |

| 全年规划：哪个月哪条线能走 | 打印版路书（PDF 排版） |
|---|---|
| ![全年规划](docs/screenshots/readme/plan-zh.jpg) | ![打印版路书](docs/screenshots/readme/print-zh.jpg) |

<p align="center"><img src="docs/screenshots/readme/mobile.jpg" width="300" alt="移动端"></p>

---

## 它回答的三个问题

### 1. 现在能不能进

准入判定只认**官方原文**，查不到就如实说不知道。五态各自对应一个动作：

| 判定 | 含义 | 你该做什么 |
|---|---|---|
| ✓ 可以进入 | 买票就能进 | 订票 |
| ⚠ 可进 · 有风险 | 官方点明了风险（雨季落石、雪崩期、结冰） | 防天气 / 地形 |
| ▣ 可进 · 需手续 | 报备、审批、持证向导、通行证、门票 | 跑手续 |
| ⛔ 不可进入 | 官方禁止，或落在封山期 | 改期或换线 |
| **? 无法判断** | **我们不知道** | **自己去查** |

「无法判断」是最重要的一态：数据里日期信息大量模糊（"恢复时间未公告"），此时输出一个自信的是/否，
用户就会照着它订机票。宁可说不知道。

### 2. 我出发那天能不能去

顶栏填出发日 + 天数，得到**逐日判定**：整段行程哪几天能进、哪几天踩在封闭期里、
哪几天状态未知（未知不再被"禁行"掩盖，也不会反过来掩盖禁行）。

- 逐日判定最多覆盖 **60 天**；长线（如 Via Alpina 116–150 天）会明确写「这次只核对了前 60 天」，
  并指路分段核对，而不是假装算完了。
- 天气是**未来 7 天预报**，不在预订范围内时直接说「不覆盖你选的 X 出发的行程」，不硬凑。

### 3. 凭什么

每条路线都有 `provenance`：来源数组（标题 / 链接 / 类型 / 发布时间 / 抓取时间）、
综述、最后核实日、整体置信度、以及**逐字段置信度**。页面上：

- 估算字段标「估算」，并写明差在哪（例如「官方 50 km · 图示轨迹 44.4 km（差 11%）」）
- 来源超过 180 天未核实会提示过期；「正常开放」长期未核实时会被降级为「无法判断」
- 免责声明固定可见：这是公开信息的结构化整理，不是官方发布，也不构成通行许可

---

## 数据规模（2026-11-28）

| 维度 | 数量 |
|---|---|
| 路线 | 106 条（云南 6 · 欧洲 30 · 北美 16 · 南亚 10 · 大洋洲 8 · 南美 7 · 日本 6 · 川西 4 · 非洲 3 · 韩国 3 · 台湾 3 · 东南亚 3 · 华南 2 · 中东 1 · 西北 1 · 华北 1 · 西藏 1 · 其他 1） |
| 准入状态 | 正常开放 87 · 行政管控 5 · 季节性关闭 5 · 临时关闭 3 · 禁止进入 6 |
| 来源 | 1,027 条（官方公告 / 官方 GIS / OSM / 游记） |
| 实景照片 | 536 张（Wikimedia Commons / 开放数据） |
| 几何质量 | 官方 GIS 20 · OSM 关系 18 · OSM 求解 16 · 点位示意 52 |
| 英文覆盖层 | 106 个文件 / 11,002 个字段全译 |

**几何不硬拼**：52 条路线在 OSM 上没有被测绘的完整轨迹，页面就只画点位示意线（或干脆不画），
并标注「点位示意连线（非实际路径）」；里程/爬升不做几何派生，改用来源引用的数字并标「估算」。
宁可不给剖面，也不给一个会被当成路线去导航的假轨迹。

---

## 功能

**路线库与筛选**
- 按地区、天数、最高海拔、月份、准入状态筛选；索引从 SQLite 读取，随数据自动重建
- 搜索有记忆：搜不到的词会进入扩库清单

**路线工作台（桌面双栏 / 移动端单列）**
- 左：地形图（OSM 测绘轨迹 + 陡缓配色、卫星/街道切换）与高程剖面联动，点一天同时高亮该段
- 右：判定卡 → 关键数字 → 季节与窗口 → 实景 → 逐日行程 → 天气与风险 → 准入与许可 → 到达与住宿 → 装备准备度 → 用户实测 → 来源与时效
- 吸顶索引：一键跳到任意板块，随滚动高亮当前区块

**其他页面**
- `/plan` 全年规划：12 / 24 个月色带，一眼看出哪个月哪条线能走
- `/compare` 对比最多 4 条路线（准入、强度、窗口、许可、信号…）
- `/print/[id]` 打印版路书：按纸面排版，无交互控件，直接 Cmd+P 存 PDF
- `/api/routes/[id]/gpx` 导出 GPX：按几何断点分段；点位示意线只导航点并注明「非实际轨迹」
- 中英双语切换保留当前查询串；英文页顶部固定「机器翻译，以中文原文为准」提示
- PWA：按语言生成 manifest，可安装

---

## 数据纪律（这个项目最重要的部分）

1. **准入只认官方原文。** 找不到就写 `null` / 未知，不推测，不"看起来应该能进"。
2. **禁止 ≠ 不知。** 一个禁行日 + 一个未知日，结论是"禁行"，同时把未知日列出来。
3. **几何分级。** `official_gis` / `osm_relation` / `osm_routed` / `osm_waypoints`；
   只有前三种派生里程、爬升、最高海拔，示意线一律不做派生。
4. **数字要能追溯。** 查不到来源的数字就是 `null`；估算值必须写清估算口径。
5. **来源有时效。** 每条来源带 `fetchedAt`，超期提示；开放状态超期会降级。
6. **双语以中文为原文。** 英文是覆盖层译文，`check:i18n` 保证不漏、不陈、不孤儿。

---

## 技术栈

| 层 | 选择 |
|---|---|
| 框架 | Next.js 16（App Router · Turbopack）· React 19 |
| 语言 | TypeScript strict |
| 样式 | Tailwind v4 `@theme` 设计令牌（8 档字号 · 语义色 · 单一阴影） |
| 地图 | Leaflet + OpenTopoMap / Esri World Imagery |
| 数据校验 | zod（路线 schema 110+ 字段） |
| 索引 | `node:sqlite`（Node 24 内置，零原生依赖） |
| 测试/校验 | `node:test`（152 用例）+ 4 个数据/文案校验脚本 |
| 包管理 | pnpm |

## 目录结构

```
src/
  app/[locale]/          页面（zh 在根路径，en 在 /en）：home / plan / compare / route/[id] / print / about / contact
  app/api/               GPX 导出、社区实测 API
  components/            列表、卡片、时间轴、徽章等
  components/workspace/  工作台：地图、剖面、判定卡、准入卡、逐日行程、吸顶索引……
  i18n/                  语言配置、copy({zh,en}) 编译期校验、客户端 locale/链接工具
  lib/                   数据层：schema、availability（逐日判定）、display、trackmath、weather、gear、community
  middleware.ts          中文默认 rewrite 到 /zh，英文 301 到 /en
data/
  routes/*.json          权威数据源（人类可读、git 可 diff、AI 可直接产出）
  i18n/routes/*.json     英文覆盖层（source 为中文快照，en 为译文）
  hikeer.db              可重建的查询索引（已 gitignore）
research/                采集阶段的知识层与调研原始记录
scripts/                 ingest / 几何采集 / 指标派生 / 校验 / 测试
docs/                    PRD、数据与设计记录、截图
```

## 数据管道

```
research/knowledge/*.json ──┐
                            ├─ apply-knowledge ─► data/routes/*.json ─► ingest ─► data/hikeer.db ─► 页面
官方公告 / OSM / DEM ───────┘        ▲                     │
                                    │                     └─ i18n:extract ─► data/i18n/routes/*.json
                              derive-metrics（只对可信几何派生里程/爬升/海拔）
```

## 本地运行

需要 Node 24+（`node:sqlite`）与 pnpm。

```bash
pnpm install
pnpm ingest          # data/routes/*.json → data/hikeer.db
pnpm dev             # http://localhost:3000 （中文）/ http://localhost:3000/en
```

生产模式：

```bash
pnpm build
pnpm serve           # http://127.0.0.1:4321
pnpm serve:watch     # 监听 src/ 自动重建、构建成功才切换，失败保留旧版本
```

### 校验与测试

```bash
pnpm typecheck        # tsc --noEmit
pnpm test             # 152 个用例：情报层 / 社区 / 新鲜度 / GPX
pnpm check            # typecheck + 数据 schema + 几何口径 + 设计令牌
pnpm check:i18n       # 英文覆盖层：漏译 / 过期 / 孤儿 / 英文值残留中文
pnpm check:i18n:ui    # 组件里硬编码中文（只允许出现在 copy({zh,en}) 内）
pnpm check:i18n:pages # 真浏览器抓 /en 页面，正文/属性/标题里的中文
pnpm check:geometry   # 几何覆盖率、断点、剖面一致性
pnpm check:tokens     # 设计令牌：禁止裸 hex、任意字号、任意阴影
```

这些脚本不是摆设：CI 前它们必须全绿，改数据或文案时先跑它们，比人眼靠谱。

## 双语实现

- 中文留在根路径（middleware 内部 rewrite 到 `/zh/...`），英文 301 到 `/en/...`，语言选择写 cookie
- UI 文案写在组件内的 `copy({ zh, en })`：`en` 的键集合由 `zh` 推导，**漏翻直接编译报错**
- 数据译文走覆盖层：`data/i18n/routes/*.json` 里 `source` 是中文快照、`en` 是译文，
  `i18n:extract` 生成骨架，`check:i18n` 校验漏译 / 过期 / 孤儿
- 英文页固定挂一条「机器翻译」提示，并链接回中文原文

## 设计与交互

- **高山草甸**配色：纸 `#f6f7f2`、卡片纯白、描边 `#e2e6da`、主色 `#2f6b4f`（品牌绿），
  四态语义色（ok / warn / danger / advisory）全部走 `*-ink` 文本色保证 AA 对比度
- 8 档字号、统一 8px 圆角、单一阴影；禁用任意 hex / 任意字号（`check:tokens` 守着）
- 右栏卡片化：同类信息合并成一张卡（关键数字 4 列、季节 12 色块、逐日单行 + 迷你剖面、风险 2×2），
  长文本收进折叠区；改版后右栏高度从 3184px 降到 2662px
- 地图与剖面共享同一把公里尺，点一天两边同时高亮
- 键盘可操作、`aria-current` 标注当前板块、`prefers-reduced-motion` 下只保留透明度过渡

## 当前限制

- 英文是机器翻译 + 人工校对，**以中文原文为准**；专有名词偶尔有历史拼写需要继续统一
- 52 条路线的几何是点位示意，没有真实轨迹；北段类路线甚至不画线（不误导导航）
- 社区实测功能默认关闭（需邀请码），照片上传含 EXIF 剥离
- 数据是人工整理 + 脚本校验，仍可能滞后于官方公告；出发前请再看一次官方原文

## 文档索引

- [产品方案 PRD](docs/PRD.md)
- [双语改造完成记录](docs/双语改造完成记录-2026-11-28.md) · [i18n 接口约定](docs/i18n-接口约定-2026-11-26.md) · [翻译规范](docs/翻译规范-2026-11-26.md)
- [设计令牌迁移](docs/设计令牌迁移-2026-11-25.md) · [右栏卡片化方案](docs/design/方案-右栏卡片化.md) · [配色方案](docs/design/配色方案.md)
- [QA 修复记录](docs/QA修复记录-2026-11-28.md) · [质检报告](docs/质检报告-2026-11-24.md)
- [数据修订记录](docs/数据修订-2026-11-25.md) · [新增梅里东坡](docs/数据新增-梅里东坡-2026-11-28.md)
- [许可与署名（白话版）](docs/许可与署名.md)

## 数据来源与致谢

- 轨迹与点位：[OpenStreetMap contributors](https://www.openstreetmap.org/copyright)（ODbL）及各地官方开放数据（香港渔护署 CSDI 等）
- 地形：Open-Meteo / Copernicus DEM（CC-BY）
- 底图：OpenTopoMap（CC-BY-SA）、Esri World Imagery
- 实景照片：Wikimedia Commons（逐张署名）
- 准入与许可：以文末来源列表中的官方公告原文为准

## 许可与署名

- **代码**：[Apache License 2.0](LICENSE)。分发衍生作品时须保留 [NOTICE](NOTICE) 中的署名（作者 Tim Cheung、项目名 hikeer、链接 https://hikeer.vip）。
- **路线数据与译文**（`data/` 及 `data/i18n/`）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。引用须署名「hikeer（https://hikeer.vip）」并注明是否修改；上游数据（OpenStreetMap、政府公告、气象与高程服务）各自许可不变。
- **署名要求（人话版）**：任何基于 hikeer 开发、修改或分发的项目，都要在文档或其「关于 / 致谢」页带上：

  > © 2026 Tim Cheung · hikeer（https://hikeer.vip）

  并链接到 https://hikeer.vip。去掉署名或改名冒充原创，不属于本许可授予的权利。
- 若想引用数据，请连同来源链接与抓取日期一起引用。

---

<sub>English version: [README.en.md](README.en.md) — hikeer is a bilingual (zh / en) hiking-route decision engine. For 106 routes it answers three questions — can I enter now, can I enter on my start date, and on what evidence. Access verdicts come only from official notices; when the data is unclear the verdict is explicitly "cannot determine". Geometry is graded, and distances/elevation are derived only from trusted geometry; schematic routes are labelled as such. Data is human-curated, machine-checked (schema, geometry, i18n, design-token audits) and fully traceable to sources.</sub>