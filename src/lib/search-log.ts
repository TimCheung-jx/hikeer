/**
 * 路线需求记录
 * ============
 *
 * 用户搜了、但库里没有的路线，是最直接的「下一条该补哪条」清单。
 * 比任何市场调研都准：他已经走到搜索框前面了。
 *
 * ── 为什么存在 community.db 而不是 hikeer.db ──
 *
 * `hikeer.db` 是**可重建索引** —— 删掉再 `pnpm ingest` 一次，应该永远回到同一状态。
 * 搜索记录是随时间累积的用户数据，混进那个库，下次有人按文档删库重建就全没了。
 * 所以和实测、照片一样，落在 `community.db`。
 *
 * ── 存什么、不存什么 ──
 *
 * 只存三样：**查询词、命中数、时间**。
 *
 * 不存 IP、不存 User-Agent、不存 referer、不存任何能指到某个人的东西。
 * 这个功能的目的只是「知道大家在找什么线」，不需要知道是谁在找。
 * 少存一个字段，就少一件将来要解释的事。
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH =
  process.env.HIKEER_COMMUNITY_DB ?? path.join(process.cwd(), "data", "community.db");

const DDL = `
CREATE TABLE IF NOT EXISTS search_queries (
  id         TEXT PRIMARY KEY,
  query      TEXT NOT NULL,
  norm       TEXT NOT NULL,
  hits       INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_queries_norm ON search_queries(norm, created_at);
`;

const CONN_KEY = Symbol.for("hikeer.search-log.db");
type GlobalWithConn = typeof globalThis & { [CONN_KEY]?: DatabaseSync };

function conn(): DatabaseSync {
  const g = globalThis as GlobalWithConn;
  if (!g[CONN_KEY]) {
    fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(DB_PATH), { recursive: true });
    const db = new DatabaseSync(DB_PATH);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec(DDL);
    g[CONN_KEY] = db;
  }
  return g[CONN_KEY];
}

/** 库能不能用。**永远不抛** —— 记录失败不该影响用户搜索。 */
export function searchLogReady(): boolean {
  try {
    conn().prepare("SELECT 1 FROM search_queries LIMIT 1").get();
    return true;
  } catch {
    return false;
  }
}

/** 归一化：小写、压空白。用于把「环勃朗峰」「 环勃朗峰 」算成同一条需求 */
export function normalizeQuery(q: string): string {
  return q.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * 记一次搜索。返回是否真的写入了。
 *
 * ── 为什么要有「60 秒内同词同结果不重复记」──
 *
 * 没有用户身份就做不了精确去重，但**完全不去重的代价更高**：
 * 刷新页面、浏览器回退、开发时的双次挂载，都会把一条记录刷成十条，
 * 让「有多少人在找这条线」这个唯一的信号失真。
 *
 * 所以这里退一步做「同词同命中数，60 秒内只记一次」。代价是一个人在一分钟内
 * 搜两次只算一次 —— 我们本来也不需要区分这个。
 */
export function recordSearch(query: string, hits: number): boolean {
  const q = query.trim();
  if (q.length === 0 || q.length > 60) return false;
  if (!Number.isFinite(hits) || hits < 0) return false;

  try {
    const db = conn();
    const norm = normalizeQuery(q);
    const cutoff = new Date(Date.now() - 60_000).toISOString();
    const dup = db
      .prepare(
        "SELECT 1 AS hit FROM search_queries WHERE norm = ? AND hits = ? AND created_at > ? LIMIT 1",
      )
      .get(norm, Math.trunc(hits), cutoff) as { hit?: number } | undefined;
    if (dup?.hit) return false;

    db.prepare(
      "INSERT INTO search_queries (id, query, norm, hits, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(
      `sq_${crypto.randomBytes(9).toString("base64url")}`,
      q,
      norm,
      Math.trunc(hits),
      new Date().toISOString(),
    );
    return true;
  } catch {
    // 记录是附属功能：库写不进去，搜索照常返回结果，不抛给用户
    return false;
  }
}

export interface QueryDemand {
  /** 归一化后的查询词 */
  norm: string;
  /** 一条原始写法，用来展示（大小写、空格保留原样） */
  sample: string;
  /** 被搜了几次 */
  count: number;
  /** 最近一次的时间 */
  lastAt: string;
}

const DEMAND_SQL = (where: string) => `
  SELECT norm,
         MIN(query)  AS sample,
         COUNT(*)    AS count,
         MAX(created_at) AS last_at
  FROM search_queries
  ${where}
  GROUP BY norm
  ORDER BY count DESC, last_at DESC
  LIMIT ?
`;

function toDemand(rows: unknown[]): QueryDemand[] {
  return (rows as { norm: string; sample: string; count: number; last_at: string }[]).map((r) => ({
    norm: r.norm,
    sample: r.sample,
    count: Number(r.count),
    lastAt: r.last_at,
  }));
}

/** 搜了但一条都没搜到 —— 这就是待补路线清单 */
export function missingQueries(limit = 60): QueryDemand[] {
  try {
    return toDemand(conn().prepare(DEMAND_SQL("WHERE hits = 0")).all(limit));
  } catch {
    return [];
  }
}

/** 搜得最多的词（不管有没有命中）。用来判断哪些线已经够热、值得先补细节 */
export function popularQueries(limit = 60): QueryDemand[] {
  try {
    return toDemand(conn().prepare(DEMAND_SQL("")).all(limit));
  } catch {
    return [];
  }
}

/** 总记录数，用来在页面上判断「这个功能到底有没有在跑」 */
export function searchLogTotal(): number {
  try {
    const r = conn().prepare("SELECT COUNT(*) AS n FROM search_queries").get() as
      | { n?: number }
      | undefined;
    return Number(r?.n ?? 0);
  } catch {
    return 0;
  }
}
