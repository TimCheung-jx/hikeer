/**
 * 数据库层
 * =======
 *
 * 用 Node 24 内置的 `node:sqlite`，不引入 better-sqlite3 —— 零原生依赖、零编译。
 *
 * 架构约定（见 docs/PRD.md §3.2）：
 *
 *   data/routes/*.json   ← 权威数据源，人类可读、git 可 diff、AI 可直接产出
 *           │ ingest（zod 校验 + 展平）
 *           ▼
 *   data/hikeer.db       ← 查询索引，随时可删可重建
 *
 * 所以这里**从不写业务逻辑**，只做「读文档 + 按条件筛」。
 * 数据库是缓存，不是真相。删掉它再 ingest 一次应该永远能回到同一状态。
 *
 * 展平策略：标量筛选维度（天数/海拔/难度/许可/月份）落成真实列并建索引；
 * 完整文档同时存进 doc 列。筛选走 SQL，渲染走 doc。
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { buildWhere, monthsToMask, EMPTY_FILTER, type RouteFilter } from "./filter";
import { RouteSchema, type Route } from "./schema";

export const DB_PATH =
  process.env.HIKEER_DB ?? path.join(process.cwd(), "data", "hikeer.db");

/**
 * 数据源目录。
 *
 * 允许用环境变量覆盖，与 `HIKEER_DB` 同理：测试要用临时目录，
 * 否则"自动保鲜"这类行为只能靠手动点页面验证 —— 而那种验证不会进 CI，
 * 下次改动就可能悄悄坏掉。
 */
export const ROUTES_DIR =
  process.env.HIKEER_ROUTES_DIR ?? path.join(process.cwd(), "data", "routes");

/**
 * 建表语句。ingest 与运行时共用，避免两边 schema 漂移。
 *
 * 注意 days_min / days_max 允许为 NULL。天数筛选写成
 * `days_max >= ? AND days_min <= ?`，NULL 比较结果为 NULL 从而被排除 ——
 * 这是**刻意的**：天数未知的路线不应该匹配任何天数筛选。
 * 把"不知道"当成"符合条件"是这个产品最不能犯的错。
 */
export const DDL = `
CREATE TABLE IF NOT EXISTS routes (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  region_group        TEXT NOT NULL,
  province            TEXT NOT NULL,
  area                TEXT NOT NULL,
  trail_type          TEXT NOT NULL,
  summary             TEXT NOT NULL DEFAULT '',

  -- 强度与海拔（筛选用）
  days_min            INTEGER,
  days_max            INTEGER,
  distance_km         REAL,
  total_ascent_m      INTEGER,
  max_altitude_m      INTEGER,
  difficulty          INTEGER,
  acclimatization_days INTEGER,

  -- 窗口期：12 位掩码，bit(m-1) 对应 m 月
  best_months_mask    INTEGER NOT NULL DEFAULT 0,
  ok_months_mask      INTEGER NOT NULL DEFAULT 0,
  closed_months_mask  INTEGER NOT NULL DEFAULT 0,

  -- 准入与后勤（硬门槛筛选用）
  permit_required     INTEGER,
  permit_types        TEXT NOT NULL DEFAULT '|',
  permit_status       TEXT,
  guide_required      TEXT,
  light_pack_possible INTEGER,

  -- 可信度
  crowd_level         TEXT,
  confidence          TEXT NOT NULL,
  needs_review        INTEGER NOT NULL DEFAULT 0,
  last_verified_at    TEXT NOT NULL,
  source_count        INTEGER NOT NULL DEFAULT 0,

  -- 自由文本检索（小写拼接）
  search_blob         TEXT NOT NULL DEFAULT '',

  -- 完整文档
  doc                 TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_routes_region  ON routes(region_group);
CREATE INDEX IF NOT EXISTS idx_routes_alt     ON routes(max_altitude_m);
CREATE INDEX IF NOT EXISTS idx_routes_days    ON routes(days_min, days_max);
CREATE INDEX IF NOT EXISTS idx_routes_diff    ON routes(difficulty);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/* ────────────────────────  连接  ──────────────────────── */

/** 仅供 ingest 使用的可写连接 */
export function openWritable(): DatabaseSync {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(DDL);
  return db;
}

/**
 * 数据库是否已就绪。应用在 ingest 之前不应该崩，而应该给出提示。
 *
 * 刻意不用 fs.existsSync 判断：DB_PATH 含环境变量回退，路径无法被静态分析，
 * Turbopack 会因此认为"这个文件系统访问依赖运行时值"，进而把整个项目
 * 都打进服务端产物。改成"直接尝试连接、失败就捕获"，既等价又让打包器安心。
 */
export function dbReady(): boolean {
  try {
    readOnly().prepare("SELECT 1 FROM routes LIMIT 1").get();
    return true;
  } catch {
    return false;
  }
}

let roConn: DatabaseSync | null = null;

/** 只读连接。构造失败（例如库文件还不存在）时不会缓存，下次调用会重试。 */
function readOnly(): DatabaseSync {
  if (!roConn) {
    roConn = new DatabaseSync(DB_PATH, { readOnly: true });
  }
  return roConn;
}

/* ────────────────────────  展平：Route → 一行  ──────────────────────── */

export interface RouteRow {
  id: string;
  name: string;
  region_group: string;
  province: string;
  area: string;
  trail_type: string;
  summary: string;
  days_min: number | null;
  days_max: number | null;
  distance_km: number | null;
  total_ascent_m: number | null;
  max_altitude_m: number | null;
  difficulty: number | null;
  acclimatization_days: number | null;
  best_months_mask: number;
  ok_months_mask: number;
  closed_months_mask: number;
  permit_required: number | null;
  permit_types: string;
  permit_status: string | null;
  guide_required: string | null;
  light_pack_possible: number | null;
  crowd_level: string | null;
  confidence: string;
  needs_review: number;
  last_verified_at: string;
  source_count: number;
  search_blob: string;
  doc: string;
}

/**
 * 入库列顺序。INSERT 的占位符与之一一对应，**只在这里定义一次**。
 *
 * 为什么必须收拢到一处：
 * 这份清单曾经在 ingest.ts 和 test.ts 里各有一份。加 permit_status 时
 * 只改了 ingest 那份，测试库建表时该列全是 NULL —— 而测试依然全绿，
 * 因为它没有断言这个字段。**同一份事实抄两遍，早晚会不一致。**
 *
 * 下面两行类型断言是编译期护栏：RouteRow 新增了字段却没同步到
 * ROUTE_COLUMNS 时，`pnpm typecheck` 会直接报错，
 * 而不是等到运行时才发现某一列永远是 NULL。
 */
export const ROUTE_COLUMNS = [
  "id",
  "name",
  "region_group",
  "province",
  "area",
  "trail_type",
  "summary",
  "days_min",
  "days_max",
  "distance_km",
  "total_ascent_m",
  "max_altitude_m",
  "difficulty",
  "acclimatization_days",
  "best_months_mask",
  "ok_months_mask",
  "closed_months_mask",
  "permit_required",
  "permit_types",
  "permit_status",
  "guide_required",
  "light_pack_possible",
  "crowd_level",
  "confidence",
  "needs_review",
  "last_verified_at",
  "source_count",
  "search_blob",
  "doc",
] as const satisfies readonly (keyof RouteRow)[];

type _MissingColumn = Exclude<keyof RouteRow, (typeof ROUTE_COLUMNS)[number]>;
type _AssertExhaustive<T extends never> = T;
/** 若这一行报错，说明 RouteRow 里有字段没被 ROUTE_COLUMNS 覆盖 */
type _ColumnsCoverAllFields = _AssertExhaustive<_MissingColumn>;

export const INSERT_ROUTE_SQL = `
INSERT INTO routes (${ROUTE_COLUMNS.join(", ")})
VALUES (${ROUTE_COLUMNS.map(() => "?").join(", ")})
`;

/** 布尔三态 → SQLite 整数。null 保持 null，不要折叠成 0。 */
function tri(v: boolean | null): number | null {
  return v === null ? null : v ? 1 : 0;
}

/**
 * permit_types 用 `|` 包裹拼接，方便 SQL 用 LIKE '%|边防证|%' 精确匹配，
 * 避免"进山证"误命中"山证"这类子串错误。
 */
function joinTypes(types: string[]): string {
  return types.length === 0 ? "|" : `|${types.join("|")}|`;
}

export function toRow(route: Route): RouteRow {
  const blob = [
    route.name,
    ...route.aliases,
    route.location.province,
    route.location.area,
    route.trail.summary,
    ...route.experience.highlights,
  ]
    .join(" ")
    .toLowerCase();

  return {
    id: route.id,
    name: route.name,
    region_group: route.location.regionGroup,
    province: route.location.province,
    area: route.location.area,
    trail_type: route.trail.type,
    summary: route.trail.summary,
    days_min: route.intensity.daysMin,
    days_max: route.intensity.daysMax,
    distance_km: route.intensity.distanceKm,
    total_ascent_m: route.intensity.totalAscentM,
    max_altitude_m: route.intensity.maxAltitudeM,
    difficulty: route.intensity.difficulty,
    acclimatization_days: route.intensity.acclimatizationDays,
    best_months_mask: monthsToMask(route.season.bestMonths),
    ok_months_mask: monthsToMask(route.season.okMonths),
    closed_months_mask: monthsToMask(route.season.closedMonths),
    permit_required: tri(route.permit.required),
    permit_types: joinTypes(route.permit.types),
    permit_status: route.permit.status,
    guide_required: route.permit.guideRequired,
    light_pack_possible: tri(route.logistics.lightPackPossible),
    crowd_level: route.provenance.crowdLevel,
    confidence: route.provenance.confidence,
    needs_review: route.provenance.needsReview ? 1 : 0,
    last_verified_at: route.provenance.lastVerifiedAt,
    source_count: route.provenance.sources.length,
    search_blob: blob,
    doc: JSON.stringify(route),
  };
}

/* ────────────────────────  查询  ──────────────────────── */

/**
 * 从 doc 列还原完整路线。
 *
 * 这里**重新跑一遍 zod 校验**而不是直接 JSON.parse 后强转：
 * 万一代码里 schema 改了而数据没重新 ingest，会在这里立刻炸出来，
 * 而不是以 undefined 的形式静默漏到界面上。
 */
function fromDoc(doc: string, id: string): Route {
  const parsed = RouteSchema.safeParse(JSON.parse(doc));
  if (!parsed.success) {
    throw new Error(
      `路线 "${id}" 的库内数据不符合当前 schema，请重新运行 pnpm ingest。\n` +
        parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n"),
    );
  }
  return parsed.data;
}

/** 按筛选条件查询。数据量小，一次全取 doc，排序在 SQL 里做。 */
export function queryRoutes(filter: RouteFilter): Route[] {
  if (!dbReady()) return [];
  const { clause, params } = buildWhere(filter);
  const sql = `
    SELECT id, doc FROM routes
    ${clause}
    ORDER BY
      -- 信息更可靠的排前面；同可信度下海拔高的排前面（高原用户更关心）
      CASE confidence WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
      COALESCE(max_altitude_m, 0) DESC,
      name ASC
  `;
  const rows = readOnly().prepare(sql).all(...(params as never[])) as {
    id: string;
    doc: string;
  }[];
  return rows.map((r) => fromDoc(r.doc, r.id));
}

/**
 * 取全部路线。用于计算 chip 命中数与「调整」面板的选项。
 *
 * ⚠ 这里必须复用 EMPTY_FILTER 而不是手写对象字面量：
 * 手写的话，每次往 RouteFilter 加字段都会漏掉这一处（已经发生过两次）。
 */
export function getAllRoutes(): Route[] {
  return queryRoutes(EMPTY_FILTER);
}

export function getRouteById(id: string): Route | null {
  if (!dbReady()) return null;
  const row = readOnly()
    .prepare("SELECT doc FROM routes WHERE id = ?")
    .get(id) as { doc: string } | undefined;
  return row ? fromDoc(row.doc, id) : null;
}

/** 库的元信息，用于页面底部显示"数据更新于" */
export function getMeta(key: string): string | null {
  if (!dbReady()) return null;
  try {
    const row = readOnly().prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  } catch {
    return null;
  }
}
